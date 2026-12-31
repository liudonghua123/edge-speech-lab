// 自检：加载两个引擎，合成一句话，再让识别器听回来，逐项报告。
import { AsrEngine, LidEngine, TtsEngine, env } from "./engines.js";
import { TINYASR_MODELS } from "./models.js";
import { align, fmtMs, fmtTimes, normalizeText, to16k } from "./util.js";

const out = document.getElementById("log");
const button = document.getElementById("run");
const log = (line = "") => {
  out.value += `${line}\n`;
  out.scrollTop = out.scrollHeight;
};

const TEXT = "一行人去中国银行，行长出来迎接。";

async function run() {
  button.disabled = true;
  out.value = "";
  const problems = [];
  log(`环境：relaxed SIMD ${env.relaxedSimd ? "是" : "否"}，跨源隔离 ${env.isolated ? "是" : "否"}，线程 ${env.threads}，安全上下文 ${env.secure ? "是" : "否"}`);
  log();

  /* 1. mili-tts */
  const tts = new TtsEngine();
  let speech;
  try {
    const t = performance.now();
    const info = await tts.init();
    log(`① mili-tts 就绪：${info.voices.map((v) => v.label).join("、")}，${info.sampleRate} Hz，帧长 ${info.hop}，加载 ${fmtMs(performance.now() - t)}`);
    const t2 = performance.now();
    speech = await tts.speak({ text: TEXT, voice: 0, speed: 1, pitch: 0, wantF0: true });
    const f0 = speech.parts[0]?.f0 ? [...speech.parts[0].f0].filter((v) => v > 0) : [];
    log(`   合成「${TEXT}」`);
    log(`   ${speech.seconds.toFixed(2)} 秒音频，合成 ${fmtMs(speech.took)}，实时 ${fmtTimes(speech.made / speech.sampleRate, speech.took)}，句数 ${speech.sentences.length}，音高帧 ${f0.length}`);
    if (speech.sentences[0]?.pinyin) log(`   读音：${speech.sentences[0].pinyin.join(" ")}`);
  } catch (error) {
    problems.push(`mili-tts：${error.message}`);
    log(`✗ mili-tts 失败：${error.message}`);
  }

  /* 2. tinyasr */
  const asr = new AsrEngine();
  try {
    const t = performance.now();
    const info = await asr.init();
    log(`② tinyasr 就绪：${info.threads} 线程${info.version ? `，v${info.version}` : ""}，加载 ${fmtMs(performance.now() - t)}`);
    const model = TINYASR_MODELS[0];
    const t2 = performance.now();
    const langs = await asr.ensureModel(model.file);
    log(`   模型 ${model.file} 装载完成：语言 ${(langs ?? []).join(" / ")}，${fmtMs(performance.now() - t2)}`);

    if (speech) {
      const audio16 = await to16k(speech.audio, speech.sampleRate);
      const words = [];
      const result = await asr.transcribe(audio16, {
        file: model.file,
        lang: model.langs[0],
        beam: 4,
        onEvents: (events) => {
          for (const e of events) if (e.type === "commit" || e.type === "replace") words.push(...e.words);
        },
      });
      const hyp = words.map((w, i) => (i && !w.join ? " " : "") + w.text).join("");
      const ref = [...normalizeText(TEXT)];
      const { distance } = align(ref, [...normalizeText(hyp)]);
      log(`③ 识别结果：「${hyp}」`);
      log(`   ${result.seconds.toFixed(2)} 秒音频，识别 ${fmtMs(result.ms)}，实时 ${fmtTimes(result.seconds, result.ms)}`);
      log(`   字错误率 ${((distance / ref.length) * 100).toFixed(1)}%（${distance} / ${ref.length}），词数 ${words.length}，带时间戳 ${words[0]?.start !== undefined ? "是" : "否"}`);
      if (distance > ref.length * 0.3) problems.push("识别结果与原文相差较大");
    }
  } catch (error) {
    problems.push(`tinyasr：${error.message}`);
    log(`✗ tinyasr 失败：${error.message}`);
  }

  /* 3. tinylid */
  try {
    const lid = new LidEngine();
    const t = performance.now();
    const info = await lid.init();
    log(`④ tinylid 就绪：${info.langs.length} 个语种，加载 ${fmtMs(performance.now() - t)}`);
    if (speech) {
      const audio16 = await to16k(speech.audio, speech.sampleRate);
      const r = await lid.detect(audio16);
      log(`   语种判定：${r ? r.top.map((x) => `${x.lang} ${Math.round(x.p * 100)}%`).join(" · ") : "无结果"}`);
    }
  } catch (error) {
    problems.push(`tinylid：${error.message}`);
    log(`✗ tinylid 失败：${error.message}`);
  }

  log();
  log(problems.length ? `自检发现问题：\n- ${problems.join("\n- ")}` : "自检通过：两个引擎都能在这台设备上跑通闭环。");
  button.disabled = false;
}

button.onclick = run;
run();
