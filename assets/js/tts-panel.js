// TTS 合成台：输入文字 → mili-tts 合成 → 逐字拼音 / 时长 / 音高可视化 + 播放。
import { cells, loudness } from "./reading.js";
import { escapeHtml, fmtMs, fmtTimes, wavBlob } from "./util.js";

const FRAMES_A_GRAIN = 3; // 每个「米粒」= 3 帧（约 32 ms）

export function initTts(lab, $) {
  const tts = lab.tts();
  const el = {
    text: $("tts-text"), samples: $("tts-samples"), speed: $("tts-speed"), speedOut: $("tts-speed-out"),
    pitch: $("tts-pitch"), pitchOut: $("tts-pitch-out"), seed: $("tts-seed"),
    speak: $("tts-speak"), stop: $("tts-stop"), read: $("tts-read"), save: $("tts-save"), toLoop: $("tts-to-loop"),
    status: $("tts-status"), reading: $("tts-reading"), wave: $("tts-wave"), f0: $("tts-f0"), stats: $("tts-stats"),
  };
  let ctx = null;
  let run = null;
  let ready = false;

  const setStatus = (text, level = "") => {
    el.status.textContent = text;
    el.status.className = `status ${level}`;
  };
  tts.onStatus = (s) => {
    if (s.level === "busy" && typeof s.done === "number") setStatus(`${s.text} ${Math.floor(s.done * 100)}%`, "busy");
    else setStatus(s.text, s.level === "error" ? "error" : s.level === "ok" ? "ok" : "");
  };

  const voice = () => Number(document.querySelector('input[name="tts-voice"]:checked')?.value ?? 0);
  const params = () => ({
    text: el.text.value.trim(),
    voice: voice(),
    speed: Number(el.speed.value),
    pitch: Number(el.pitch.value),
    seed: Number(el.seed.value) || 0,
  });

  for (const [input, out, print] of [
    [el.speed, el.speedOut, (v) => `${v.toFixed(1)}×`],
    [el.pitch, el.pitchOut, (v) => (v ? `${v > 0 ? "+" : "−"}${Math.abs(v)} 半音` : "原声")],
  ]) {
    const update = () => (out.textContent = print(Number(input.value)));
    input.oninput = update;
    update();
  }

  for (const button of el.samples.querySelectorAll("button")) {
    button.onclick = () => {
      el.text.value = button.textContent;
      if (run) stop();
      speak();
    };
  }

  async function ensureReady() {
    if (ready) return;
    setStatus("正在加载 mili-tts（首次约 11 MB）…");
    const info = await tts.init();
    ready = true;
    el.speak.disabled = false;
    el.read.disabled = false;
    setStatus(`模型就绪：${info.voices.map((v) => v.label).join("、")}，${info.sampleRate} Hz，合成全在本机完成。`, "ok");
  }

  /* ---------------- 读音视图 ---------------- */
  function showSentences(text, sentences) {
    el.reading.replaceChildren();
    run.lines = sentences.map((sentence) => {
      const line = document.createElement("p");
      const parts = cells(text, sentence).map((cell) => {
        const box = document.createElement("span");
        box.className = cell.pinyin.length ? "cell" : "cell mark";
        const [pinyin, grains, text_] = ["i", "b", "span"].map((tag) => document.createElement(tag));
        pinyin.textContent = cell.pinyin.join(" ");
        text_.textContent = cell.text;
        box.append(pinyin, grains, text_);
        line.append(box);
        return { ...cell, box, grains };
      });
      el.reading.append(line);
      return { parts, grains: [], from: 0, to: 0 };
    });
  }

  function fillGrains(line, part, audio, durations, hop) {
    const loud = loudness(audio, hop * FRAMES_A_GRAIN);
    const until = [0];
    for (const d of durations) until.push(until.at(-1) + d);
    line.grains = [];
    let next = 0;
    for (const cell of line.parts) {
      const end = until[cell.tokens[1]] / FRAMES_A_GRAIN;
      cell.from = next;
      for (; next < Math.min(end, loud.length); next++) {
        const grain = document.createElement("s");
        grain.style.height = `${Math.round(6 + loud[next] * 16)}px`;
        cell.grains.append(grain);
        line.grains.push(grain);
      }
      cell.to = next;
    }
    part.f0 = part.f0 ?? null;
  }

  /* ---------------- 播放 ---------------- */
  function play(line, audio, sampleRate) {
    const buffer = ctx.createBuffer(1, audio.length, sampleRate);
    buffer.copyToChannel(audio, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    line.start = Math.max(ctx.currentTime + 0.05, run.end);
    line.seconds = buffer.duration;
    run.end = line.start + buffer.duration;
    source.start(line.start);
    run.sources.push(source);
    if (!run.drawing) {
      run.drawing = true;
      requestAnimationFrame(draw);
    }
  }

  function draw() {
    if (!run) return;
    const now = ctx.currentTime - (ctx.outputLatency || 0);
    for (const line of run.lines) {
      if (line.start === undefined) break;
      const at = Math.floor(((now - line.start) * run.sampleRate) / run.hop / FRAMES_A_GRAIN);
      for (; (line.said ??= 0) <= at && line.said < line.grains.length; line.said++) line.grains[line.said].className = "said";
      for (const cell of line.parts) {
        cell.box.classList.toggle("now", at >= cell.from && at < cell.to && now < line.start + line.seconds);
      }
    }
    if (run.complete && now > run.end) return finish();
    requestAnimationFrame(draw);
  }

  function finish() {
    for (const source of run?.sources ?? []) {
      try {
        source.stop();
      } catch { /* 已经结束 */ }
    }
    for (const box of el.reading.querySelectorAll(".cell.now")) box.classList.remove("now");
    tts.stop();
    run = null;
    el.speak.textContent = "读出来";
    el.stop.disabled = true;
  }

  function stop() {
    finish();
    setStatus("已停止。", "");
  }

  /* ---------------- 图表 ---------------- */
  function drawWave(parts, sampleRate, hop) {
    const canvas = el.wave;
    const { ctx: c, width, height } = setupCanvas(canvas);
    c.clearRect(0, 0, width, height);
    const total = parts.reduce((sum, p) => sum + p.audio.length, 0);
    if (!total) return;
    const mid = height / 2;
    let at = 0;
    parts.forEach((part, i) => {
      const x0 = (at / total) * width;
      const x1 = ((at + part.audio.length) / total) * width;
      c.fillStyle = i % 2 ? "rgba(127,127,127,.08)" : "transparent";
      c.fillRect(x0, 0, x1 - x0, height);
      c.fillStyle = getComputedStyle(document.body).getPropertyValue("--tts").trim() || "#1c6b4a";
      const step = Math.max(1, Math.floor(part.audio.length / Math.max(1, x1 - x0)));
      for (let x = Math.floor(x0); x < x1; x++) {
        const from = Math.floor(((x - x0) / (x1 - x0)) * part.audio.length);
        let peak = 0;
        for (let k = 0; k < step && from + k < part.audio.length; k++) peak = Math.max(peak, Math.abs(part.audio[from + k]));
        const h = Math.max(1, peak * mid * 0.92);
        c.fillRect(x, mid - h, 1, h * 2);
      }
      at += part.audio.length;
    });
  }

  function drawF0(parts, sampleRate, hop) {
    const canvas = el.f0;
    const { ctx: c, width, height } = setupCanvas(canvas);
    c.clearRect(0, 0, width, height);
    const total = parts.reduce((sum, p) => sum + p.audio.length, 0);
    const voiced = parts.flatMap((p) => (p.f0 ? [...p.f0].filter((v) => v > 0) : []));
    if (!total || !voiced.length) {
      c.fillStyle = getComputedStyle(document.body).getPropertyValue("--muted").trim();
      c.font = "12px system-ui";
      c.fillText("这次合成没有返回音高（点「读出来」后会画出来）", 12, height / 2);
      return;
    }
    const lo = Math.floor(Math.min(...voiced) / 10) * 10;
    const hi = Math.ceil(Math.max(...voiced) / 10) * 10;
    const pad = 14;
    const y = (v) => height - pad - ((v - lo) / Math.max(1, hi - lo)) * (height - pad * 2);
    c.strokeStyle = "rgba(127,127,127,.25)";
    c.fillStyle = getComputedStyle(document.body).getPropertyValue("--muted").trim();
    c.font = "11px ui-monospace, monospace";
    for (const v of [lo, Math.round((lo + hi) / 2), hi]) {
      c.beginPath();
      c.moveTo(0, y(v));
      c.lineTo(width, y(v));
      c.stroke();
      c.fillText(`${v} Hz`, 4, y(v) - 3);
    }
    c.fillStyle = getComputedStyle(document.body).getPropertyValue("--asr").trim() || "#2f6fde";
    let at = 0;
    for (const part of parts) {
      if (part.f0) {
        const frames = part.f0.length;
        for (let f = 0; f < frames; f++) {
          const v = part.f0[f];
          if (v <= 0) continue;
          const x = ((at + (f / frames) * part.audio.length) / total) * width;
          c.fillRect(x, y(v) - 1.5, Math.max(1.5, (part.audio.length / frames / total) * width), 3);
        }
      }
      at += part.audio.length;
    }
  }

  function setupCanvas(canvas) {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = canvas.clientWidth || canvas.width;
    const height = canvas.clientHeight || canvas.height;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const c = canvas.getContext("2d");
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { ctx: c, width, height };
  }

  function showStats(result) {
    const tokens = result.sentences.reduce((sum, s) => sum + s.symbols.length, 0);
    const frames = result.parts.reduce((sum, p) => sum + p.durations.reduce((a, b) => a + b, 0), 0);
    const rows = [
      ["句数", String(result.sentences.length)],
      ["符号（音素/停顿）", String(tokens)],
      ["帧数", String(frames)],
      ["音频时长", `${result.seconds.toFixed(2)} s`],
      ["合成耗时", fmtMs(result.took)],
      ["实时倍数", fmtTimes(result.made / result.sampleRate, result.took)],
      ["采样率", `${result.sampleRate} Hz`],
    ];
    el.stats.innerHTML = rows.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("");
  }

  /* ---------------- 动作 ---------------- */
  async function speak() {
    const p = params();
    if (!p.text) return el.text.focus();
    if (run) return stop();
    await ensureReady();
    ctx ??= new AudioContext();
    ctx.resume().catch(() => {}); // 不阻塞：没有声音设备或被自动播放策略拦住时，照样合成并出图
    el.reading.replaceChildren();
    el.stats.innerHTML = "";
    el.save.hidden = true;
    el.speak.textContent = "停止";
    el.stop.disabled = false;
    setStatus("正在合成…");
    run = { lines: [], sources: [], end: 0, drawing: false, complete: false, sampleRate: tts.info.sampleRate, hop: tts.info.hop };
    try {
      const result = await tts.speak({
        ...p,
        wantF0: true,
        onRead: (sentences) => showSentences(p.text, sentences),
        onSentence: (part) => {
          if (!run) return;
          const line = run.lines[part.index];
          fillGrains(line, part, part.audio, part.durations, run.hop);
          play(line, part.audio, run.sampleRate);
        },
      });
      if (!run) return;
      run.complete = true;
      drawWave(result.parts, result.sampleRate, run.hop);
      drawF0(result.parts, result.sampleRate, run.hop);
      showStats(result);
      if (el.save.href) URL.revokeObjectURL(el.save.href);
      el.save.href = URL.createObjectURL(wavBlob(result.audio, result.sampleRate));
      el.save.hidden = false;
      lab.lastSpeech = { audio: result.audio, sampleRate: result.sampleRate, text: p.text };
      setStatus(
        `${result.seconds.toFixed(1)} 秒的声音，合成用了 ${fmtMs(result.took)}，是实时的 ${fmtTimes(result.made / result.sampleRate, result.took)}。`,
        "ok",
      );
    } catch (error) {
      run = null;
      el.speak.textContent = "读出来";
      el.stop.disabled = true;
      setStatus(`没读出来：${error.message}`, "error");
    }
  }

  async function readOnly() {
    const p = params();
    if (!p.text) return el.text.focus();
    await ensureReady();
    setStatus("正在分析读音…");
    try {
      const sentences = await tts.read(p.text);
      run = { lines: [], sources: [], end: 0, drawing: false, complete: false, sampleRate: tts.info.sampleRate, hop: tts.info.hop };
      showSentences(p.text, sentences);
      run = null;
      if (!sentences.length) setStatus("这段文字里没有可以读的内容。", "error");
      else setStatus(`共 ${sentences.length} 句，下面是每个字的读音（拼音与停顿由前端决定）。`, "ok");
    } catch (error) {
      setStatus(`分析失败：${error.message}`, "error");
    }
  }

  el.speak.onclick = speak;
  el.stop.onclick = stop;
  el.read.onclick = readOnly;
  el.toLoop.onclick = () => lab.goto("loop", { text: el.text.value.trim() });
  el.speak.disabled = true;
  el.read.disabled = true;
  ensureReady().catch((error) => setStatus(`模型加载失败：${error.message}`, "error"));
}
