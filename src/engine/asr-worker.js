// tinyasr 的识别 Worker：一个模型文件一个 tinyasr_models，一段录音一个 session / file。
// 流式识别、整段重解码、Silero VAD、句末判定、分段全在库里；这里只搬字节和 JSON。
// 接口见 docs.html「浏览器里用 tinyasr」一节。
import { helperCount, instantiate, mem, memoryBuffer, str } from "./asr-engine.js";

let x = null; // wasm 导出
let vad = null;
let para = null;
let S = 0; // 当前 session
let M = 0; // 当前模型
const models = {}; // 文件名 → tinyasr_models 指针

function put(b) {
  const p = x.tinyasr_alloc(b.length);
  mem().set(b, p);
  return [p, b.length];
}
function cstr(s) {
  return put(new TextEncoder().encode(`${s}\0`));
}
function free([p, n]) {
  x.tinyasr_dealloc(p, n);
}
function withPcm(a, f) {
  const p = x.tinyasr_alloc(a.length * 4);
  new Float32Array(memoryBuffer(), p, a.length).set(a);
  try {
    return f(p);
  } finally {
    x.tinyasr_dealloc(p, a.length * 4);
  }
}

function load(file, buf) {
  if (models[file]) return;
  const a = put(new Uint8Array(buf));
  const v = put(vad);
  const err = x.tinyasr_alloc(256);
  const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
  free(a);
  free(v);
  const e = str(err);
  x.tinyasr_dealloc(err, 256);
  if (!m) throw new Error(e || `模型加载失败：${file}`);
  if (para) {
    const pb = put(para);
    const pe = x.tinyasr_alloc(256);
    x.tinyasr_set_para(m, pb[0], pb[1], pe, 256);
    free(pb);
    x.tinyasr_dealloc(pe, 256);
  }
  if (helperCount()) x.tinyasr_set_parallel_for(m, x.tinyasr_web_parallel_for(), 0, helperCount() + 1);
  const langs = [];
  for (let i = 0, n = x.tinyasr_lang_count(m); i < n; i++) langs.push(str(x.tinyasr_lang(m, i)));
  models[file] = m;
  return langs;
}

function create(make, lang) {
  const l = cstr(lang || "");
  const err = x.tinyasr_alloc(512);
  mem()[err] = 0;
  const p = make(l[0], err, 512);
  const e = str(err);
  free(l);
  x.tinyasr_dealloc(err, 512);
  if (!p) throw new Error(e || "无法开始识别");
  return p;
}

const newSession = (lang, beam) =>
  create((l, err, n) => x.tinyasr_session_new(M, l, x.tinyasr_clock(), beam, 0, err, n), lang);

/** 上下文偏置：标题 / 简介 / 媒体说明里的专有名词更容易被写对。score ≤ 0 用默认 1.5。 */
function setContext(target, c) {
  if (!target || !c) return;
  const t = cstr(c.title || "");
  const d = cstr(c.description || "");
  const cap = cstr(c.caption || "");
  target(t[0], d[0], cap[0], c.score ?? 1.5);
  free(t);
  free(d);
  free(cap);
}

function stop() {
  if (!S) return;
  postMessage({ type: "events", ev: JSON.parse(str(x.tinyasr_session_finish(S))) });
  x.tinyasr_session_free(S);
  S = 0;
}

onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === "init") {
      vad = new Uint8Array(m.vad);
      para = m.para ? new Uint8Array(m.para) : null;
      x = await instantiate(m, "tinyasr", m.helperUrl);
      postMessage({ type: "ready", threads: helperCount() + 1, version: x.tinyasr_version?.() ?? null });
    } else if (m.type === "model") {
      const t = performance.now();
      const langs = load(m.file, m.buf);
      postMessage({ type: "loaded", file: m.file, ms: performance.now() - t, langs });
    } else if (m.type === "start") {
      stop();
      M = models[m.file];
      S = newSession(m.lang, m.beam ?? 1);
      setContext((a, b, c, d) => x.tinyasr_session_set_context(S, a, b, c, d), m.context);
    } else if (m.type === "context") {
      setContext((a, b, c, d) => x.tinyasr_session_set_context(S, a, b, c, d), m.context);
    } else if (m.type === "replay") {
      // 语种换了：丢掉旧 session，用新语言把已录的音频重放一遍
      if (S) {
        x.tinyasr_session_free(S);
        S = 0;
      }
      M = models[m.file];
      S = newSession(m.lang, m.beam ?? 1);
      setContext((a, b, c, d) => x.tinyasr_session_set_context(S, a, b, c, d), m.context);
      const events = [];
      for (const chunk of m.chunks) events.push(...JSON.parse(str(withPcm(chunk, (p) => x.tinyasr_session_push(S, p, chunk.length)))));
      postMessage({ type: "events", reset: true, ev: events });
      if (m.finish) stop();
    } else if (m.type === "audio") {
      if (S) postMessage({ type: "events", ev: JSON.parse(str(withPcm(m.x, (p) => x.tinyasr_session_push(S, p, m.x.length)))) });
    } else if (m.type === "stop") {
      stop();
      postMessage({ type: "stopped" });
    } else if (m.type === "file") {
      stop();
      const t = performance.now();
      const totalSec = m.x.length / 16000;
      const f = create((l, err, n) => x.tinyasr_file_new(models[m.file], l, m.beam ?? 4, err, n), m.lang);
      setContext((a, b, c, d) => x.tinyasr_file_set_context(f, a, b, c, d), m.context);
      const drain = () => {
        for (let r; (r = x.tinyasr_file_next(f)); ) {
          postMessage({ type: "events", ev: [{ type: "commit", words: JSON.parse(str(r)) }] });
          postMessage({
            type: "progress",
            done: totalSec > 0 ? Math.min(1, x.tinyasr_file_position(f) / totalSec) : 1,
            lang: str(x.tinyasr_file_lang(f)),
          });
        }
      };
      for (let off = 0; off < m.x.length; off += 80000) {
        const chunk = m.x.subarray(off, Math.min(off + 80000, m.x.length));
        withPcm(chunk, (p) => x.tinyasr_file_push(f, p, chunk.length));
        drain();
      }
      x.tinyasr_file_finish(f);
      drain();
      const lang = str(x.tinyasr_file_lang(f));
      x.tinyasr_file_free(f);
      const ms = performance.now() - t;
      postMessage({ type: "filedone", rtf: totalSec > 0 ? ms / 1000 / totalSec : 0, ms, seconds: totalSec, lang });
    }
  } catch (err) {
    postMessage({ type: "error", text: String((err && err.stack) || err) });
  }
};
