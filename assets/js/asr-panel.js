// ASR 识别台：麦克风流式识别、文件转写、语种自动判定、逐词时间戳回放、导出 TXT / SRT。
import { TINYASR_MODELS, langLabel } from "./models.js";
import { decodeFile, escapeHtml, fmtMs, fmtTimes, wavBlob } from "./util.js";

const LID_AT = [[1, 0.85], [2, 0.75], [5, 0.6], [10, 0.6], [20, 0.6]]; // 听到这么多秒语音后判一次语种，以及需要的把握

/** 语种 → 用哪个模型识别（按语言主代码）。 */
const MODEL_OF = {};
TINYASR_MODELS.forEach((model, index) => {
  for (const lang of model.langs) {
    const base = lang.split("-")[0].toLowerCase();
    if (!(base in MODEL_OF)) MODEL_OF[base] = index;
  }
});

export function initAsr(lab, $) {
  const asr = lab.asr();
  const el = {
    mic: $("asr-mic"), file: $("asr-file"), model: $("asr-model"), lang: $("asr-lang"), auto: $("asr-auto"),
    beam: $("asr-beam"), clear: $("asr-clear"), status: $("asr-status"), lid: $("asr-lid"), player: $("asr-player"),
    out: $("asr-out"), saveWav: $("asr-save-wav"), exportTxt: $("asr-export-txt"), exportSrt: $("asr-export-srt"),
    ctxTitle: $("asr-ctx-title"), ctxDesc: $("asr-ctx-desc"), ctxScore: $("asr-ctx-score"),
  };
  let ready = false;
  let recording = null; // { stream, ctx, rec }
  let recAudio = [];
  let paras = [[]]; // 已定稿的词，按段落
  let open = [];
  let tail = [];
  let paraSrc = [null];
  let follow = true;
  let lastWords = [];

  const setStatus = (html, level = "") => {
    el.status.innerHTML = html;
    el.status.className = `status ${level}`;
  };
  asr.onStatus = (s) => {
    if (s.level === "busy" && typeof s.done === "number") setStatus(`${escapeHtml(s.text)} ${Math.floor(s.done * 100)}%`);
    else setStatus(escapeHtml(s.text), s.level === "error" ? "error" : "");
  };

  /* ---------------- 模型与语言 ---------------- */
  for (const [i, model] of TINYASR_MODELS.entries()) {
    el.model.insertAdjacentHTML("beforeend", `<option value="${i}">${escapeHtml(model.name)}${model.local ? "（已内置）" : `（${model.mb} MB）`}</option>`);
  }
  el.model.value = "0";
  const modelOf = () => TINYASR_MODELS[Number(el.model.value)];
  const fillLangs = () => {
    const model = modelOf();
    const keep = el.lang.value;
    el.lang.innerHTML = model.langs.map((l) => `<option value="${l}">${escapeHtml(langLabel(l))}</option>`).join("");
    el.lang.value = model.langs.includes(keep) ? keep : model.langs[0];
  };
  el.model.onchange = () => {
    fillLangs();
    el.lang.disabled = false;
  };
  fillLangs();

  const context = () => {
    const title = el.ctxTitle.value.trim();
    const description = el.ctxDesc.value.trim();
    return title || description ? { title, description, score: Number(el.ctxScore.value) || 1.5 } : null;
  };
  for (const input of [el.ctxTitle, el.ctxDesc, el.ctxScore]) {
    input.onchange = () => recording && asr.setContext(context());
  }

  /* ---------------- 渲染 ---------------- */
  const spans = (words, pi) =>
    words
      .map((w, i) => {
        if (w.text === "\n" || w.text === "\n\n") return w.text;
        const text = escapeHtml(w.text);
        const space = i && !w.join ? " " : "";
        return pi !== undefined && paraSrc[pi]
          ? `${space}<span class="w click" data-t="${Number(w.start ?? 0).toFixed(2)}" data-p="${pi}">${text}</span>`
          : `${space}${text}`;
      })
      .join("");

  const frozenEl = document.createElement("span");
  const openEl = document.createElement("span");
  const tailEl = document.createElement("span");
  tailEl.className = "tail";

  function show() {
    if (!paras.flat().length && !open.length && !tail.length) {
      el.out.innerHTML = '<span class="empty">转写结果会出现在这里。可以点录音，也可以把音频或视频文件拖到页面上。</span>';
      return;
    }
    if (!el.out.contains(frozenEl)) {
      el.out.innerHTML = "";
      el.out.append(frozenEl, openEl, tailEl);
    }
    frozenEl.innerHTML = paras.map((p, i) => (p.length ? spans(p, i) : null)).filter((x) => x !== null).join("\n\n");
    openEl.innerHTML = (paras.flat().length && open.length && !open[0].join ? " " : "") + spans(open);
    tailEl.innerHTML = tail.length ? ((paras.flat().length || open.length) && !tail[0].join ? " " : "") + spans(tail) : "";
    if (follow) el.out.scrollTop = el.out.scrollHeight;
    lastWords = paras.flat();
    el.exportTxt.disabled = el.exportSrt.disabled = !lastWords.length;
  }
  el.out.addEventListener("scroll", () => {
    follow = el.out.scrollTop + el.out.clientHeight >= el.out.scrollHeight - 40;
  });

  function clearText() {
    for (const url of paraSrc) if (url && url.startsWith("blob:") && url !== el.player.src) URL.revokeObjectURL(url);
    paras = [[]];
    paraSrc = [null];
    open = [];
    tail = [];
    el.lid.hidden = true;
    show();
  }

  function onEvents(events, reset) {
    if (reset) {
      paras[paras.length - 1].length = 0;
      open = [];
      tail = [];
    }
    for (const e of events) {
      if (e.type === "commit") {
        paras[paras.length - 1].push(...e.words);
        open = [];
        tail = [];
      } else if (e.type === "replace") {
        const current = paras[paras.length - 1];
        current.splice(0, current.length, ...e.words);
        open = [];
        tail = [];
      } else if (e.type === "partial") {
        open = e.open ?? [];
        tail = e.tail ?? [];
      } else if (e.type === "eou") {
        el.lid.hidden = false;
        el.lid.textContent = `句末判定：${e.at?.toFixed?.(2) ?? "?"} 秒处，${e.p > 0.5 ? "这句话结束了" : "话没说完"}（p=${e.p?.toFixed?.(2)}）`;
      }
    }
    show();
  }
  asr.onEvents = onEvents;

  /* ---------------- 语种判定 ---------------- */
  const speechOnly = (a) => {
    const hop = 480;
    const frames = Math.floor(a.length / hop);
    if (!frames) return a.subarray(0, 0);
    const db = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      let e = 0;
      for (let i = f * hop; i < (f + 1) * hop; i++) e += a[i] * a[i];
      db[f] = 10 * Math.log10(e / hop + 1e-12);
    }
    const floor = [...db].sort((x, y) => x - y)[Math.floor(frames * 0.1)];
    const threshold = Math.max(floor + 12, -55);
    const pad = Math.round(0.2 / 0.03);
    const keep = new Uint8Array(frames);
    for (let f = 0; f < frames; f++) {
      if (db[f] > threshold) for (let g = Math.max(0, f - pad); g <= Math.min(frames - 1, f + pad); g++) keep[g] = 1;
    }
    const out = new Float32Array(keep.reduce((sum, k) => sum + k, 0) * hop);
    let o = 0;
    for (let f = 0; f < frames; f++) {
      if (keep[f]) {
        out.set(a.subarray(f * hop, (f + 1) * hop), o);
        o += hop;
      }
    }
    return out;
  };

  function showLid(result, seconds, minP) {
    el.lid.hidden = false;
    el.lid.textContent =
      `tinylid 听了 ${seconds.toFixed(1)} 秒语音：` +
      result.top.map((t) => `${t.lang} ${Math.round(t.p * 100)}%`).join(" · ") +
      (result.p >= minP && result.lang !== "other" ? "" : `（没把握，需要 ${Math.round(minP * 100)}%）`);
  }

  async function verdict(x, seconds, minP) {
    const speech = speechOnly(x);
    if (speech.length < seconds * 16000) return undefined;
    const result = await lab.lid().detect(speech.slice(0, seconds * 16000));
    if (!result) return null;
    showLid(result, seconds, minP);
    result.sure = result.p >= minP && result.lang !== "other";
    return result;
  }

  /** 识别时用哪个模型、哪种语言：自动判语种时用 tinylid 的结论，否则用下拉框。 */
  async function pickFor(audio, fallbackIndex) {
    const seconds = speechOnly(audio).length / 16000;
    if (!el.auto.checked || seconds < 0.5) return { index: fallbackIndex, lang: TINYASR_MODELS[fallbackIndex].langs[0], detected: null };
    let result = null;
    for (const [sec, minP] of [[Math.min(30, seconds), 0.6], ...[...LID_AT].reverse()]) {
      if (sec < 0.5) continue;
      result = await verdict(audio, sec, minP);
      if (result?.sure) break;
    }
    if (result?.sure && result.lang in MODEL_OF) {
      const index = MODEL_OF[result.lang];
      const model = TINYASR_MODELS[index];
      const lang = model.langs.find((l) => l.split("-")[0].toLowerCase() === result.lang) ?? model.langs[0];
      return { index, lang, detected: result };
    }
    return { index: fallbackIndex, lang: TINYASR_MODELS[fallbackIndex].langs[0], detected: result };
  }

  /* ---------------- 录音 ---------------- */
  async function openMic(onChunk) {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const ctx = new AudioContext();
    const source = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("p",P)`;
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
    const node = new AudioWorkletNode(ctx, "p");
    node.port.onmessage = (ev) => onChunk(ev.data);
    ctx.createMediaStreamSource(stream).connect(node);
    if (ctx.state === "suspended") await ctx.resume();
    return { stream, ctx };
  }

  const closeMic = (m) => {
    m.stream.getTracks().forEach((t) => t.stop());
    m.ctx.close();
  };

  async function startMic() {
    await ensureReady();
    recAudio = [];
    if (paras[paras.length - 1].length) {
      paras.push([]);
      paraSrc.push(null);
    }
    const fallback = Number(el.model.value);
    const rec = { file: TINYASR_MODELS[fallback].file, lang: TINYASR_MODELS[fallback].langs[0], step: 0, busy: false, confirmed: false };
    let peak = 0;
    const onChunk = (x) => {
      for (const v of x) peak = Math.max(peak, Math.abs(v));
      recAudio.push(x.slice());
      asr.pushAudio(x);
      if (el.auto.checked) autoStep(rec);
    };
    try {
      setStatus(`正在准备模型 ${escapeHtml(TINYASR_MODELS[fallback].name)}…`);
      await asr.ensureModel(rec.file);
      const opened = await openMic(onChunk);
      recording = { ...opened, rec };
      asr.startSession({ file: rec.file, lang: rec.lang, beam: Number(el.beam.value), context: context() });
      el.mic.textContent = "■ 停止";
      el.mic.classList.add("on");
      setStatus(`正在听…（${escapeHtml(langLabel(rec.lang))}${el.auto.checked ? "，同时判语种" : ""}）`);
      setTimeout(() => {
        if (recording?.rec === rec && peak < 0.001) {
          setStatus("麦克风没有声音：可能选错了输入设备，或被系统静音。", "error");
        }
      }, 2500);
    } catch (error) {
      setStatus(`麦克风打不开：${escapeHtml(error.message)}`, "error");
    }
  }

  async function autoStep(rec) {
    if (rec.busy || rec.step >= LID_AT.length) return;
    const [seconds, minP] = LID_AT[rec.step];
    const n = recAudio.reduce((sum, c) => sum + c.length, 0);
    if (n < seconds * 16000) return;
    rec.busy = true;
    const x = new Float32Array(n);
    let k = 0;
    for (const c of recAudio) {
      x.set(c, k);
      k += c.length;
    }
    const result = await verdict(x, seconds, minP);
    rec.busy = false;
    if (result === undefined) return;
    rec.step++;
    if (!result?.sure || !(result.lang in MODEL_OF)) return;
    const base = result.lang;
    if (base === rec.lang.split("-")[0].toLowerCase()) {
      rec.confirmed = true;
      return;
    }
    if (rec.confirmed && result.p < 0.8) return;
    const index = MODEL_OF[base];
    const model = TINYASR_MODELS[index];
    const lang = model.langs.find((l) => l.split("-")[0].toLowerCase() === base) ?? model.langs[0];
    setStatus(`听起来是${escapeHtml(langLabel(lang))}（${Math.round(result.p * 100)}%），切换模型${model.local ? "" : "并下载"}…`);
    try {
      await asr.ensureModel(model.file);
    } catch (error) {
      setStatus(`模型下载失败，继续用${escapeHtml(langLabel(rec.lang))}：${escapeHtml(error.message)}`, "error");
      return;
    }
    if (recording?.rec !== rec) return;
    rec.confirmed = true;
    rec.file = model.file;
    rec.lang = lang;
    asr.replay({ file: model.file, lang, beam: Number(el.beam.value), context: context(), chunks: recAudio.map((c) => c.slice()), finish: false });
    setStatus(`正在听…（${escapeHtml(langLabel(lang))}，已判定 ${Math.round(result.p * 100)}%）`);
  }

  async function stopMic() {
    const current = recording;
    recording = null;
    closeMic(current);
    await asr.stopSession();
    el.mic.textContent = "● 录音";
    el.mic.classList.remove("on");
    setStatus("已停止。点任意一个词可以从那里回放。", "ok");
    if (recAudio.length) {
      const pi = paras.length - 1;
      paraSrc[pi] = URL.createObjectURL(wavBlob(recAudio, 16000));
      el.player.src = paraSrc[pi];
      el.player.hidden = false;
      el.player.dataset.p = String(pi);
      el.saveWav.hidden = false;
      show();
    }
  }

  el.mic.onclick = () => (recording ? stopMic() : startMic());

  /* ---------------- 文件 ---------------- */
  async function transcribeFile(file) {
    await ensureReady();
    if (recording) await stopMic();
    clearText();
    el.saveWav.hidden = true;
    setStatus(`正在解码 ${escapeHtml(file.name)}…`);
    let audio;
    try {
      ({ audio } = await decodeFile(file));
    } catch (error) {
      return setStatus(`这个文件解不开：${escapeHtml(error.message)}`, "error");
    }
    el.player.src = URL.createObjectURL(file);
    el.player.hidden = false;
    el.player.dataset.p = "0";
    paraSrc[0] = el.player.src;

    const picked = await pickFor(audio, Number(el.model.value));
    const model = TINYASR_MODELS[picked.index];
    if (picked.detected?.sure) setStatus(`判定为${escapeHtml(langLabel(picked.lang))}（${Math.round(picked.detected.p * 100)}%），正在准备模型…`);
    try {
      await asr.ensureModel(model.file);
    } catch (error) {
      return setStatus(`模型下载失败：${escapeHtml(error.message)}`, "error");
    }
    setStatus("正在转写…");
    try {
      const result = await asr.transcribe(audio, {
        file: model.file,
        lang: picked.lang,
        beam: Number(el.beam.value),
        context: context(),
        onEvents,
        onProgress: (done) => setStatus(`正在转写… ${Math.floor(done * 100)}%`),
      });
      setStatus(
        `完成（${escapeHtml(langLabel(result.lang))}）：${result.seconds.toFixed(1)} 秒音频用了 ${fmtMs(result.ms)}，是实时的 ${fmtTimes(result.seconds, result.ms)}。点任意一个词可以回放。`,
        "ok",
      );
    } catch (error) {
      setStatus(`转写失败：${escapeHtml(error.message)}`, "error");
    }
  }

  el.file.onchange = () => el.file.files[0] && transcribeFile(el.file.files[0]);
  document.addEventListener("dragover", (ev) => ev.preventDefault());
  document.addEventListener("drop", (ev) => {
    if (!el.out.closest(".view").classList.contains("on")) return;
    ev.preventDefault();
    ev.dataTransfer.files[0] && transcribeFile(ev.dataTransfer.files[0]);
  });

  /* ---------------- 回放与导出 ---------------- */
  el.out.addEventListener("click", (ev) => {
    const word = ev.target.closest(".w.click");
    if (!word) return;
    const t = Number(word.dataset.t);
    if (el.player.dataset.p !== word.dataset.p) {
      el.player.src = paraSrc[Number(word.dataset.p)];
      el.player.dataset.p = word.dataset.p;
      el.player.addEventListener("loadedmetadata", () => {
        el.player.currentTime = t;
        el.player.play();
      }, { once: true });
    } else {
      el.player.currentTime = t;
      el.player.play();
    }
  });
  el.player.addEventListener("timeupdate", () => {
    const t = el.player.currentTime;
    let current = null;
    for (const w of el.out.querySelectorAll(".w.click")) {
      w.classList.remove("now");
      if (w.dataset.p === el.player.dataset.p && Number(w.dataset.t) <= t) current = w;
    }
    current?.classList.add("now");
  });

  const plainText = () =>
    paras
      .map((p) => p.map((w, i) => (i && !w.join ? " " : "") + w.text).join(""))
      .join("\n\n")
      .trim();

  function srt() {
    const cues = [];
    let current = null;
    for (const w of paras.flat()) {
      if (w.text === "\n" || w.text === "\n\n") {
        current = null;
        continue;
      }
      const gap = current && w.start - current.end > 0.7;
      if (!current || gap || /[。？！.?!…]$/.test(current.text)) {
        current = { start: w.start ?? 0, end: w.end ?? w.start ?? 0, text: w.text };
        cues.push(current);
      } else {
        current.text += (w.join ? "" : " ") + w.text;
        current.end = w.end ?? current.end;
      }
    }
    const stamp = (t) => {
      const ms = Math.max(0, Math.round(t * 1000));
      const pad = (n, l = 2) => String(n).padStart(l, "0");
      return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
    };
    return cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join("\n");
  }

  const download = (text, name, type) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  el.exportTxt.onclick = () => download(plainText(), "tinyasr.txt", "text/plain;charset=utf-8");
  el.exportSrt.onclick = () => download(srt(), "tinyasr.srt", "text/plain;charset=utf-8");
  el.saveWav.onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(wavBlob(recAudio, 16000));
    a.download = `tinyasr-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.wav`;
    a.click();
  };
  el.clear.onclick = clearText;

  /* ---------------- 启动 ---------------- */
  async function ensureReady() {
    if (ready) return;
    const info = await asr.init();
    ready = true;
    for (const control of [el.mic, el.file, el.model, el.lang, el.clear]) control.disabled = false;
    setStatus(`识别引擎就绪（${info.threads} 线程${info.version ? `，tinyasr v${info.version}` : ""}）。选一个模型开始；首次使用会下载模型。`, "ok");
    if (el.auto.checked) {
      lab.lid().init().then(
        () => {},
        (error) => setStatus(`语种识别不可用（${escapeHtml(error.message)}），请手动选语言。`, "error"),
      );
    }
  }

  ensureReady().catch((error) => setStatus(`识别引擎启动失败：${escapeHtml(error.message)}`, "error"));
}
