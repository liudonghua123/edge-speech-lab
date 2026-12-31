// 闭环评测：mili-tts 合成 → 重采样 16 kHz → tinyasr 识别 → 与原文逐字对齐算 CER。
import { TINYASR_MODELS, langLabel } from "./models.js";
import { align, escapeHtml, fmtMs, fmtTimes, normalizeText, to16k, wavBlob } from "./util.js";

export const SETS = {
  everyday: {
    name: "日常句子",
    lines: [
      "你好，欢迎使用中文语音合成。",
      "今天天气不错，我们去公园走走吧。",
      "请在会议开始前把材料发到群里。",
      "这家餐厅的招牌菜是红烧肉和清蒸鱼。",
      "地铁三号线明天早上六点开始运营。",
      "帮我把空调温度调到二十六度。",
      "孩子的家长会改到下周三下午。",
      "谢谢你的帮助，问题已经解决了。",
    ],
  },
  polyphone: {
    name: "多音字",
    lines: [
      "一行人去中国银行，行长出来迎接。",
      "吉他弹得真好，掌声响了很久。",
      "重要的事情说三遍：不要，不要，不要。",
      "他重新开始工作，我们在朝阳公园重逢。",
      "这个模型的重量只有五兆，却能读出四声。",
      "会计说这笔账要重新核算一遍。",
      "船长说船长的女儿今天过生日。",
      "天气转凉了，记得把窗户关上。",
    ],
  },
  hard: {
    name: "重复与绕口令",
    lines: [
      "红凤凰，粉凤凰，红粉凤凰，花凤凰。",
      "四是四，十是十，十四是十四，四十是四十。",
      "妈妈骑马，马慢，妈妈骂马。",
      "吃葡萄不吐葡萄皮，不吃葡萄倒吐葡萄皮。",
      "门口有四辆四轮大马车，你爱拉哪两辆拉哪两辆。",
      "黑化肥发灰会挥发，灰化肥挥发会发黑。",
    ],
  },
};

export function initLoop(lab, $) {
  const tts = lab.tts();
  const asr = lab.asr();
  const el = {
    set: $("loop-set"), model: $("loop-model"), lang: $("loop-lang"), beam: $("loop-beam"),
    speed: $("loop-speed"), speedOut: $("loop-speed-out"), pitch: $("loop-pitch"), pitchOut: $("loop-pitch-out"),
    keep: $("loop-keep"), ignoreNumbers: $("loop-ignore-numbers"), customWrap: $("loop-custom-wrap"), custom: $("loop-custom"),
    run: $("loop-run"), stop: $("loop-stop"), export: $("loop-export"), status: $("loop-status"),
    summary: $("loop-summary"), chartWrap: $("loop-chart-wrap"), chart: $("loop-chart"),
    table: $("loop-table"), tbody: $("loop-table").querySelector("tbody"),
  };
  let rows = [];
  let stopRequested = false;
  let running = false;

  const setStatus = (text, level = "") => {
    el.status.textContent = text;
    el.status.className = `status ${level}`;
  };

  for (const [i, model] of TINYASR_MODELS.entries()) {
    el.model.insertAdjacentHTML("beforeend", `<option value="${i}">${escapeHtml(model.name)}${model.local ? "（已内置）" : `（${model.mb} MB）`}</option>`);
  }
  el.model.value = "0";
  const fillLangs = () => {
    const model = TINYASR_MODELS[Number(el.model.value)];
    el.lang.innerHTML = model.langs.map((l) => `<option value="${l}">${escapeHtml(langLabel(l))}</option>`).join("");
  };
  el.model.onchange = fillLangs;
  fillLangs();

  for (const [input, out, print] of [
    [el.speed, el.speedOut, (v) => `${v.toFixed(1)}×`],
    [el.pitch, el.pitchOut, (v) => (v ? `${v > 0 ? "+" : "−"}${Math.abs(v)} 半音` : "原声")],
  ]) {
    const update = () => (out.textContent = print(Number(input.value)));
    input.oninput = update;
    update();
  }

  const lines = () => {
    if (el.set.value === "custom") {
      return el.custom.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    }
    return SETS[el.set.value].lines;
  };
  el.set.onchange = () => {
    el.customWrap.hidden = el.set.value !== "custom";
  };

  const voice = () => Number(document.querySelector('input[name="loop-voice"]:checked')?.value ?? 0);

  /** 识别结果里的词 → 一整段文字（按 join 规则拼）。 */
  const wordsToText = (words) =>
    words
      .filter((w) => w.text !== "\n" && w.text !== "\n\n")
      .map((w, i) => (i && !w.join ? " " : "") + w.text)
      .join("");

  function diffHtml(ops) {
    return ops
      .map((op) => {
        if (op.op === "=") return escapeHtml(op.ref);
        if (op.op === "+") return `<ins>${escapeHtml(op.hyp)}</ins>`;
        return op.hyp === undefined
          ? `<del>${escapeHtml(op.ref)}</del>`
          : `<del>${escapeHtml(op.ref)}</del><ins>${escapeHtml(op.hyp)}</ins>`;
      })
      .join("");
  }

  const NUMERAL = /[\d一二三四五六七八九十百千万亿零两〇]/;

  function renderRow(row, index) {
    const tr = document.createElement("tr");
    const cer = row.chars ? row.errors / row.chars : 0;
    const note = row.numberMismatch ? ' <span class="hint">（数字写法不同）</span>' : "";
    tr.innerHTML = `
      <td class="num">${index + 1}</td>
      <td>${escapeHtml(row.ref)}</td>
      <td>${row.hyp ? diffHtml(row.ops) + note : '<span class="hint">—</span>'}</td>
      <td class="num ${row.errors ? "bad" : "ok"}">${row.errors}</td>
      <td class="cer ${row.errors ? "bad" : "ok"}">${(cer * 100).toFixed(1)}%</td>
      <td class="num">${row.synthMs ? fmtMs(row.synthMs) : "—"}</td>
      <td class="num">${row.asrMs ? fmtMs(row.asrMs) : "—"}</td>
      <td>${row.url ? `<audio controls preload="none" src="${row.url}"></audio>` : "—"}</td>`;
    el.tbody.append(tr);
    return tr;
  }

  function renderSummary() {
    const done = rows.filter((r) => r.hyp);
    if (!done.length) return;
    const chars = done.reduce((sum, r) => sum + r.chars, 0);
    const errors = done.reduce((sum, r) => sum + r.errors, 0);
    const audioSec = done.reduce((sum, r) => sum + r.seconds, 0);
    const synthMs = done.reduce((sum, r) => sum + r.synthMs, 0);
    const asrMs = done.reduce((sum, r) => sum + r.asrMs, 0);
    const cer = chars ? errors / chars : 0;
    const numeric = done.filter((r) => r.numberMismatch).length;
    el.summary.hidden = false;
    el.summary.innerHTML = [
      ["句数", `${done.length} / ${rows.length}`],
      ["总字数", String(chars)],
      ["错字", String(errors), errors ? "bad" : "good"],
      ["字错误率 CER", `${(cer * 100).toFixed(2)}%`, cer > 0.05 ? "bad" : "good"],
      ["数字写法不同", `${numeric} 句`],
      ["合成速度", fmtTimes(audioSec, synthMs)],
      ["识别速度", fmtTimes(audioSec, asrMs)],
      ["音频总长", `${audioSec.toFixed(1)} s`],
    ]
      .map(([k, v, cls]) => `<div class="${cls ?? ""}"><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`)
      .join("");

    el.chartWrap.hidden = false;
    const max = Math.max(0.1, ...done.map((r) => (r.chars ? r.errors / r.chars : 0)));
    el.chart.innerHTML =
      '<div class="bars">' +
      done
        .map((r, i) => {
          const value = r.chars ? r.errors / r.chars : 0;
          return `<div class="row"><span>#${i + 1}</span><div class="track"><div class="fill ${value ? "" : "zero"}" style="width:${Math.round((value / max) * 100)}%"></div></div><span class="val">${(value * 100).toFixed(1)}%</span></div>`;
        })
        .join("") +
      "</div>";
    el.export.disabled = false;
  }

  async function run() {
    if (running) return;
    const sentences = lines();
    if (!sentences.length) return setStatus("先写几句要评测的文字。", "error");
    running = true;
    stopRequested = false;
    rows = [];
    el.tbody.innerHTML = "";
    el.summary.hidden = true;
    el.chartWrap.hidden = true;
    el.table.hidden = false;
    el.export.disabled = true;
    el.run.disabled = true;
    el.stop.disabled = false;

    const model = TINYASR_MODELS[Number(el.model.value)];
    const lang = el.lang.value;
    const beam = Number(el.beam.value);
    try {
      setStatus("正在加载两个引擎…");
      await tts.init();
      await asr.init();
      await asr.ensureModel(model.file);
      for (const [index, text] of sentences.entries()) {
        if (stopRequested) break;
        setStatus(`第 ${index + 1} / ${sentences.length} 句：合成中…`);
        const row = { ref: text, hyp: "", errors: 0, chars: 0, synthMs: 0, asrMs: 0, seconds: 0, ops: [], url: null };
        rows.push(row);
        const tr = renderRow(row, index);
        tr.classList.add("running");

        const speech = await tts.speak({
          text,
          voice: voice(),
          speed: Number(el.speed.value),
          pitch: Number(el.pitch.value),
          wantF0: false,
        });
        row.synthMs = speech.took;
        row.seconds = speech.made / speech.sampleRate;
        if (el.keep.checked) row.url = URL.createObjectURL(wavBlob(speech.audio, speech.sampleRate));

        setStatus(`第 ${index + 1} / ${sentences.length} 句：识别中…`);
        const audio16 = await to16k(speech.audio, speech.sampleRate);
        const words = [];
        const result = await asr.transcribe(audio16, {
          file: model.file,
          lang,
          beam,
          onEvents: (events) => {
            for (const e of events) if (e.type === "commit" || e.type === "replace") words.push(...e.words);
          },
        });
        row.asrMs = result.ms;
        row.hyp = wordsToText(words);

        const ignore = el.ignoreNumbers.checked;
        const clean = (s) => {
          const chars = [...normalizeText(s)];
          return ignore ? chars.filter((c) => !NUMERAL.test(c)) : chars;
        };
        const refNorm = clean(text);
        const hypNorm = clean(row.hyp);
        row.numberMismatch = /\d/.test(normalizeText(row.hyp)) && !/\d/.test(normalizeText(text));
        const { distance, ops } = align(refNorm, hypNorm);
        row.errors = distance;
        row.chars = refNorm.length;
        row.ops = ops;
        const fresh = renderRow(row, index);
        tr.replaceWith(fresh);
      }
      renderSummary();
      setStatus(stopRequested ? "已停止。" : "评测完成。红色是识别多出来的字，删除线是漏掉的字。", "ok");
    } catch (error) {
      setStatus(`评测失败：${error.message}`, "error");
    } finally {
      running = false;
      el.run.disabled = false;
      el.stop.disabled = true;
    }
  }

  el.run.onclick = run;
  el.stop.onclick = () => {
    stopRequested = true;
    setStatus("正在停止（等当前这一句跑完）…");
  };
  el.export.onclick = () => {
    const head = "index,reference,hypothesis,chars,errors,cer,synth_ms,asr_ms,audio_s";
    const body = rows
      .filter((r) => r.hyp)
      .map((r, i) =>
        [
          i + 1,
          `"${r.ref.replace(/"/g, '""')}"`,
          `"${r.hyp.replace(/"/g, '""')}"`,
          r.chars,
          r.errors,
          r.chars ? (r.errors / r.chars).toFixed(4) : "",
          Math.round(r.synthMs),
          Math.round(r.asrMs),
          r.seconds.toFixed(2),
        ].join(","),
      )
      .join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`\ufeff${head}\n${body}\n`], { type: "text/csv;charset=utf-8" }));
    a.download = "loop-eval.csv";
    a.click();
  };

  /** 从合成台跳过来时，把文字带进自定义测试集。 */
  lab.onGotoLoop = ({ text }) => {
    if (!text) return;
    el.set.value = "custom";
    el.customWrap.hidden = false;
    el.custom.value = text;
  };
}
