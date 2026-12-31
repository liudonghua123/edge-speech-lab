// 两个引擎在主线程这一侧的门面：起 Worker、下载并缓存模型、把消息变成 Promise。
import {
  MILI,
  MILI_BASES,
  TINYASR_EXTRAS,
  TINYASR_MODEL_BASES,
  TINYASR_MODELS,
  TINYASR_WASM,
  TINYASR_WASM_BASES,
  absoluteBases,
  urlsFor,
} from "./models.js";
import { fetchFirst, gunzip } from "./util.js";
import { rest, rested } from "./reading.js";

const RELAXED_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0,
  65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11]);

/** 这台设备、这个浏览器的能力。 */
export const env = {
  relaxedSimd: WebAssembly.validate(RELAXED_PROBE),
  isolated: self.crossOriginIsolated === true,
  secure: self.isSecureContext === true,
  cores: navigator.hardwareConcurrency || 1,
  get threads() {
    return this.isolated && typeof SharedArrayBuffer === "function" ? Math.min(4, this.cores) : 1;
  },
};

// Vite 只对「字面量 URL」的 new Worker / new URL 做静态打包，所以这里必须写死。
// asr-helper.js 特殊：它是运行时经消息传 URL 再 new Worker 的辅助线程，Vite 无法分析，
// 因此放在 public/engine/ 下，用 baseURI 解析（兼容 GitHub Pages 子路径与本地 dev）。
const helperUrl = new URL("/engine/asr-helper.js", document.baseURI).href;

/**
 * 取一个模型文件：优先 gzip 版（页面里解包），没有就取明文。bases 必须是绝对地址。
 * @returns {Promise<ArrayBuffer>} 解包后的字节
 */
async function fetchModelFile(bases, name, onProgress) {
  const names = name.endsWith(".gz") ? [name] : [`${name}.gz`, name];
  const { buf } = await fetchFirst(names.flatMap((n) => urlsFor(bases, n)), { onProgress });
  return gunzip(buf);
}

/* ---------------------------------- mili-tts ---------------------------------- */

export class TtsEngine {
  constructor() {
    this.worker = new Worker(new URL("./tts-worker.js", import.meta.url), { type: "module" });
    this.seq = 0;
    this.runs = new Map();
    this.ready = null;
    this.info = null;
    this.onStatus = () => {};
    this.worker.onmessage = ({ data }) => this.#route(data);
    this.worker.onerror = (e) => this.onStatus({ level: "error", text: `TTS Worker 出错：${e.message || "无法启动"}` });
  }

  init() {
    this.ready ??= new Promise((resolve, reject) => {
      this.#ready = {
        resolve: (value) => {
          this.#ready = null;
          resolve(value);
        },
        reject: (error) => {
          this.#ready = null;
          reject(error);
        },
      };
      this.worker.postMessage({ type: "init", bases: absoluteBases(MILI_BASES) });
    }).catch((error) => {
      this.ready = null;
      throw error;
    });
    return this.ready;
  }

  #ready = null;

  #route(data) {
    if (data.type === "progress") return this.onStatus({ level: "busy", text: "正在下载 mili-tts 模型", done: data.done });
    if (data.type === "ready") {
      this.info = data;
      this.#ready?.resolve(data);
      return this.onStatus({ level: "ok", text: `mili-tts 就绪（${data.relaxed ? "relaxed SIMD" : "SIMD"}，${data.sampleRate} Hz）` });
    }
    if (data.type === "fetch") {
      return this.onStatus({ level: "busy", text: "正在下载这个声音", done: data.done });
    }
    if (data.type === "error") {
      if (!data.id) return this.#ready?.reject(new Error(data.message));
      const run = this.runs.get(data.id);
      if (!run) return;
      this.runs.delete(data.id);
      run.reject(new Error(data.message));
      return;
    }
    const run = this.runs.get(data.id);
    if (!run) return;
    if (data.type === "read") {
      run.sentences = data.sentences;
      run.onRead?.(data.sentences);
      if (run.readOnly) {
        this.runs.delete(data.id);
        run.resolve(data.sentences);
      }
    } else if (data.type === "audio") {
      const sentence = run.sentences[data.index];
      const gap = rest(run.text, sentence, run.sentences[data.index + 1]);
      const audio = rested(data.audio, gap, this.info.sampleRate, this.info.hop);
      const part = { index: data.index, audio, raw: data.audio, durations: data.durations, f0: data.f0, took: data.took, gap };
      run.parts[data.index] = part;
      run.took += data.took;
      run.made += data.audio.length;
      run.onSentence?.(part);
    } else if (data.type === "done") {
      this.runs.delete(data.id);
      const audio = concat(run.parts.map((p) => p.audio));
      run.resolve({
        sentences: run.sentences,
        parts: run.parts,
        audio,
        took: run.took,
        made: run.made,
        seconds: audio.length / this.info.sampleRate,
        sampleRate: this.info.sampleRate,
      });
    }
  }

  /** 合成一段文字。onRead 拿到读法，onSentence 拿到每一句的音频（边合成边播）。 */
  speak({ text, voice = 0, speed = 1, pitch = 0, seed = 0, wantF0 = true, onRead, onSentence }) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.runs.set(id, { id, text, parts: [], sentences: [], took: 0, made: 0, onRead, onSentence, resolve, reject });
      this.worker.postMessage({ type: "speak", id, text, voice, speed, pitch, seed, wantF0 });
    });
  }

  /** 只看读法，不出声。 */
  read(text) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.runs.set(id, { id, text, readOnly: true, parts: [], sentences: [], took: 0, made: 0, resolve, reject });
      this.worker.postMessage({ type: "read", id, text });
    });
  }

  stop() {
    this.worker.postMessage({ type: "stop" });
  }
}

function concat(parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Float32Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/* ---------------------------------- tinyasr ---------------------------------- */

export class AsrEngine {
  constructor() {
    this.worker = new Worker(new URL("./asr-worker.js", import.meta.url), { type: "module" });
    this.seq = 0;
    this.pending = new Map(); // id → {resolve, reject, onEvents, onProgress}
    this.loaded = new Map(); // file → Promise<langs>
    this.info = null;
    this.onEvents = () => {};
    this.onStatus = () => {};
    this.worker.onmessage = ({ data }) => this.#route(data);
    this.worker.onerror = (e) => this.onStatus({ level: "error", text: `ASR Worker 出错：${e.message || "无法启动"}` });
  }

  /** 装载 wasm、VAD 与分段模型；重复调用只跑一次。 */
  init() {
    this.ready ??= this.#start().catch((error) => {
      this.ready = null;
      throw error;
    });
    return this.ready;
  }

  async #start() {
    const bases = absoluteBases(TINYASR_WASM_BASES);
    const modelBases = absoluteBases(TINYASR_MODEL_BASES);
    const pick = async (name) => {
      const { buf } = await fetchFirst(urlsFor(bases, name));
      return WebAssembly.validate(buf) ? buf : null;
    };
    const [plain, relaxed, vad, para, mtPlain, mtRelaxed] = await Promise.all([
      pick(TINYASR_WASM.plain),
      pick(TINYASR_WASM.relaxed),
      fetchModelFile(modelBases, TINYASR_EXTRAS.vad.name),
      fetchModelFile(modelBases, TINYASR_EXTRAS.para.name).catch(() => null),
      env.threads > 1 ? pick(TINYASR_WASM.mtPlain).catch(() => null) : null,
      env.threads > 1 ? pick(TINYASR_WASM.mtRelaxed).catch(() => null) : null,
    ]);
    const wasm = relaxed ?? plain;
    const mt = mtRelaxed ?? mtPlain;
    if (!wasm) throw new Error("tinyasr 的 WebAssembly 不可用");
    this.info = await new Promise((resolve, reject) => {
      this.#ready = {
        resolve: (value) => {
          this.#ready = null;
          resolve(value);
        },
        reject: (error) => {
          this.#ready = null;
          reject(error);
        },
      };
      const transfer = [wasm, vad];
      if (para) transfer.push(para);
      if (mt) transfer.push(mt);
      this.worker.postMessage(
        { type: "init", wasm, mt, threads: env.threads, helperUrl, vad, para },
        transfer,
      );
    });
    return this.info;
  }

  #ready = null;

  /** 下载并装载一个识别模型；同一个文件只装一次。 */
  ensureModel(file, onProgress) {
    if (this.loaded.has(file)) return this.loaded.get(file);
    const model = TINYASR_MODELS.find((m) => m.file === file);
    const promise = (async () => {
      this.onStatus({ level: "busy", text: `正在下载模型 ${model?.name ?? file}`, done: 0 });
      const buf = await fetchModelFile(absoluteBases(TINYASR_MODEL_BASES), file, (got, total) =>
        this.onStatus({ level: "busy", text: `正在下载模型 ${model?.name ?? file}`, done: total ? got / total : 0 }),
      );
      this.onStatus({ level: "busy", text: `正在装载模型 ${model?.name ?? file}…` });
      return new Promise((resolve, reject) => {
        this.pending.set(`model:${file}`, { resolve, reject });
        this.worker.postMessage({ type: "model", file, buf }, [buf]);
      });
    })().catch((error) => {
      this.loaded.delete(file);
      throw error;
    });
    this.loaded.set(file, promise);
    return promise;
  }

  #route(data) {
    if (data.type === "ready") return this.#ready?.resolve(data);
    if (data.type === "loaded") return this.pending.get(`model:${data.file}`)?.resolve(data.langs);
    if (data.type === "error") {
      if (this.#ready) return this.#ready.reject(new Error(data.text));
      for (const [key, p] of this.pending) {
        if (String(key).startsWith("model:")) {
          this.pending.delete(key);
          p.reject(new Error(data.text));
        }
      }
      return this.onStatus({ level: "error", text: data.text });
    }
    if (data.type === "events") {
      const run = this.pending.get(this.currentFileRun);
      if (run?.onEvents) run.onEvents(data.ev, data.reset);
      else this.onEvents(data.ev, data.reset);
      return;
    }
    const run = this.pending.get(this.currentFileRun);
    if (!run) return;
    if (data.type === "progress") run.onProgress?.(data.done, data.lang);
    else if (data.type === "filedone") {
      this.pending.delete(this.currentFileRun);
      run.resolve(data);
    } else if (data.type === "stopped") {
      this.pending.delete(this.currentFileRun);
      run.resolve(data);
    }
  }

  /** 整段音频（16 kHz 单声道 float）走文件模式：只有全上下文一遍，准确率最高，内存恒定。 */
  transcribe(audio, { file, lang, beam = 4, context, onEvents, onProgress }) {
    const id = `file:${++this.seq}`;
    this.currentFileRun = id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onEvents, onProgress });
      this.worker.postMessage({ type: "file", file, x: audio, lang, beam, context }, [audio.buffer]);
    });
  }

  startSession({ file, lang, beam = 1, context }) {
    this.worker.postMessage({ type: "start", file, lang, beam, context });
  }

  pushAudio(x) {
    this.worker.postMessage({ type: "audio", x }, [x.buffer]);
  }

  setContext(context) {
    this.worker.postMessage({ type: "context", context });
  }

  /** 换语言后把已录的音频重放进新 session。 */
  replay({ file, lang, beam = 1, context, chunks, finish }) {
    this.worker.postMessage({ type: "replay", file, lang, beam, context, chunks, finish });
  }

  stopSession() {
    const id = `stop:${++this.seq}`;
    this.currentFileRun = id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ type: "stop" });
    });
  }
}

/* ---------------------------------- tinylid ---------------------------------- */

export class LidEngine {
  constructor() {
    this.worker = new Worker(new URL("./lid-worker.js", import.meta.url), { type: "module" });
    this.seq = 0;
    this.waiting = new Map();
    this.langs = null;
    this.worker.onmessage = ({ data }) => {
      if (data.type === "ready") {
        this.langs = data.langs;
        this.#ready?.resolve(data);
      } else if (data.type === "probs") {
        const resolve = this.waiting.get(data.id);
        this.waiting.delete(data.id);
        resolve?.(data.probs);
      } else if (data.type === "error") {
        this.#ready?.reject(new Error(data.text));
      }
    };
    this.worker.onerror = () => this.#ready?.reject(new Error("tinylid Worker 无法启动"));
  }

  #ready = null;

  /** 装载 wasm 与 tinylid 模型；重复调用只跑一次。 */
  init() {
    this.ready ??= this.#start().catch((error) => {
      this.ready = null;
      throw error;
    });
    return this.ready;
  }

  async #start() {
    const bases = absoluteBases(TINYASR_WASM_BASES);
    const pick = async (name) => {
      const { buf } = await fetchFirst(urlsFor(bases, name));
      return WebAssembly.validate(buf) ? buf : null;
    };
    const [plain, relaxed, model, mtPlain, mtRelaxed] = await Promise.all([
      pick(TINYASR_WASM.plain),
      pick(TINYASR_WASM.relaxed),
      fetchModelFile(absoluteBases(TINYASR_MODEL_BASES), TINYASR_EXTRAS.lid.name),
      env.threads > 1 ? pick(TINYASR_WASM.mtPlain).catch(() => null) : null,
      env.threads > 1 ? pick(TINYASR_WASM.mtRelaxed).catch(() => null) : null,
    ]);
    const wasm = relaxed ?? plain;
    const mt = mtRelaxed ?? mtPlain;
    if (!wasm) throw new Error("tinyasr 的 WebAssembly 不可用");
    return new Promise((resolve, reject) => {
      this.#ready = {
        resolve: (value) => {
          this.#ready = null;
          resolve(value);
        },
        reject: (error) => {
          this.#ready = null;
          reject(error);
        },
      };
      const transfer = [wasm, model];
      if (mt) transfer.push(mt);
      this.worker.postMessage(
        { type: "init", wasm, mt, threads: env.threads, helperUrl, model },
        transfer,
      );
    });
  }

  /** 16 kHz 音频 → 最可能的语言与前几名概率。 */
  detect(x) {
    if (!this.langs) return Promise.resolve(null);
    const id = ++this.seq;
    return new Promise((resolve) => {
      this.waiting.set(id, (probs) => {
        if (!probs) return resolve(null);
        const top = [...probs].map((p, i) => ({ lang: this.langs[i], p })).sort((a, b) => b.p - a.p).slice(0, 5);
        resolve({ lang: top[0].lang, p: top[0].p, top });
      });
      this.worker.postMessage({ type: "predict", id, x }, [x.buffer]);
    });
  }
}

export { MILI, TINYASR_MODELS };
