// 把 mili-tts 前端给出的一句话（symbols / tones / pinyin / symbol_spans）变成「字 + 拼音 + 帧区间」的格子。
// 思路与 kevinzhow/mili-tts 的 web/site/reading.js 一致（Apache-2.0），这里按本项目的界面需要重写。

const MARKS = { a: "āáǎà", e: "ēéǐè", i: "īíǐì", o: "ōóǒò", u: "ūúǔù", ü: "ǖǘǚǜ" };

/** hang2 → háng；ü 写作 v。 */
export function marked(syllable) {
  const tone = Number(syllable.at(-1));
  const letters = [...syllable.slice(0, -1).replace("v", "ü")];
  if (!(tone >= 1 && tone <= 4)) return letters.join("");
  const vowels = letters.flatMap((letter, i) => (letter in MARKS ? [i] : []));
  const place = vowels.find((i) => "ae".includes(letters[i])) ?? (letters.join("").includes("ou") ? letters.indexOf("o") : vowels.at(-1));
  if (place !== undefined) letters[place] = MARKS[letters[place]][tone - 1];
  return letters.join("");
}

/**
 * 一句话的格子：{text, pinyin: [...], tokens: [first, last + 1]}。
 * 一个字读成几个音节时仍是一个格子；停顿与句首句尾归给前一个格子。
 */
export function cells(text, { symbols, tones, pinyin, symbol_spans: spans }) {
  const out = [];
  let syllable = 0;
  let previous = null;
  for (const [i, span] of spans.entries()) {
    if (!span) {
      if (out.length) out.at(-1).tokens[1] = i + 1;
      continue;
    }
    const key = `${span.utf16_start}-${span.utf16_end}`;
    if (key !== previous) out.push({ text: text.slice(span.utf16_start, span.utf16_end), pinyin: [], tokens: [out.length ? i : 0, i + 1] });
    out.at(-1).tokens[1] = i + 1;
    if (tones[i]) out.at(-1).pinyin.push(marked(pinyin[syllable++]));
    previous = key;
  }
  if (out.length) out.at(-1).tokens[1] = symbols.length;
  return out;
}

/**
 * 两句之间的静音（秒）。每句单独合成，模型给的句尾约 0.1 秒；
 * 句号后补 0.5 秒、逗号后补 0.25 秒、换行后补 0.75 秒。
 */
export function rest(text, { symbols, symbol_spans: spans }, next) {
  const ends = spans.findLast(Boolean)?.utf16_end;
  const begins = next?.symbol_spans.find(Boolean)?.utf16_start;
  if (begins === undefined) return 0;
  if (/[\n\r]/.test(text.slice(ends, begins))) return 0.75;
  const mark = symbols.at(-2);
  return /^[.!?…]$/.test(mark) ? 0.5 : /^[,;]$/.test(mark) ? 0.25 : 0;
}

/** 给一句的音频补上尾部静音（整帧），让句子之间的间隔自然。 */
export function rested(audio, seconds, sampleRate, hop) {
  if (!seconds) return audio;
  const size = sampleRate / 100;
  const loud = loudness(audio, size);
  const last = loud.findLastIndex((v) => v > 0.04);
  const frames = Math.ceil(((last + 1) * size + seconds * sampleRate - audio.length) / hop);
  if (frames <= 0) return audio;
  const out = new Float32Array(audio.length + frames * hop);
  out.set(audio);
  return out;
}

/** 每 size 个采样的响度（0..1），用来画「米粒」和波形。 */
export function loudness(audio, size) {
  const out = [];
  for (let at = 0; at < audio.length; at += size) {
    const end = Math.min(audio.length, at + size);
    let sum = 0;
    for (let i = at; i < end; i++) sum += audio[i] * audio[i];
    out.push(Math.min(1, Math.sqrt(sum / (end - at)) * 4));
  }
  return out;
}
