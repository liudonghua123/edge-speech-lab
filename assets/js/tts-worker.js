// mili-tts 的 Web Worker：中文前端（zh_frontend）+ mili-yomi-zh + 声音模型，全部在一个 WebAssembly 模块里。
// 文字不出这台设备。接口见 docs.html「浏览器里用 mili-tts」一节。
import { MILI } from "./models.js";
import { fetchFirst } from "./util.js";

// 只含一条 relaxed SIMD 指令的模块：能通过校验的浏览器才用 relaxed 版（结果相同，更快）。
const relaxed = WebAssembly.validate(
  new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0,
    65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11]),
);

let mili = null;
let module = null;
let bases = [];
let current = 0; // 正在合成的那次请求；新请求或 stop 会让它作废
let chosen = ""; // 正在下载的声音文件
const models = new Map(); // 文件名 → 已加载模型在 wasm 里的序号，或加载中的 Promise

const download = (file, received) =>
  fetchFirst(bases.map((base) => new URL(file.name, base).href), { onProgress: (got, total) => received(got, total || file.size) }).then(
    (r) => new Uint8Array(r.buf),
  );

async function init(nextBases) {
  bases = nextBases;
  const build = relaxed ? MILI.builds.relaxed : MILI.builds.simd;
  const wanted = [build.wasm, MILI.yomi, MILI.voices[0].file];
  const total = wanted.reduce((sum, file) => sum + file.size, 0);
  const got = wanted.map(() => 0);
  const [code, yomi, voice] = await Promise.all(
    wanted.map((file, i) =>
      download(file, (length) => {
        got[i] = length;
        postMessage({ type: "progress", done: got.reduce((a, b) => a + b, 0) / total });
      }),
    ),
  );
  module = await import(new URL(build.glue, bases[0]).href);
  await module.default({ module_or_path: code });
  mili = new module.Mili();
  mili.load_yomi(yomi);
  models.set(MILI.voices[0].file.name, add(voice));
  postMessage({
    type: "ready",
    relaxed,
    sampleRate: mili.sample_rate(),
    hop: mili.hop(),
    voices: MILI.voices.map(({ voice: name, label, gender }) => ({ voice: name, label, gender })),
  });
}

/** 把一个声音文件交给 wasm（先 reserve 出空间，再让 chibi-tts 读走），返回它在已加载模型里的序号。 */
function add(bytes) {
  const at = module.reserve(bytes.length);
  new Uint8Array(module.wasm_memory().buffer, at, bytes.length).set(bytes);
  const model = mili.load_voice();
  mili.speak(["<bos>", "a", "<eos>"], new Uint8Array([0, 1, 0]), model, 0, 1, 0, 0).free(); // 预热，第一次按下不卡
  return model;
}

/** 某个声音在 wasm 里的序号；第一次选中它时才下载。 */
function model(file) {
  if (!models.has(file.name)) {
    const received = (length, total) =>
      chosen === file.name && postMessage({ type: "fetch", file: file.name, done: length / (total || file.size) });
    received(0, file.size);
    models.set(
      file.name,
      download(file, received)
        .then(add)
        .catch((error) => {
          models.delete(file.name);
          throw error;
        }),
    );
  }
  return models.get(file.name);
}

/** 只做前端分析：这句话怎么读（拼音、停顿、每句的符号序列），不出声。 */
function read(text) {
  return JSON.parse(mili.read(text));
}

async function speak({ id, text, voice = 0, speed = 1, pitch = 0, seed = 0, wantF0 = true }) {
  current = id;
  const { file, who } = MILI.voices[voice] ?? MILI.voices[0];
  chosen = file.name;
  const place = await model(file);
  if (current !== id) return;
  const sentences = read(text);
  postMessage({ type: "read", id, sentences });
  let took = 0;
  let made = 0;
  for (const [index, sentence] of sentences.entries()) {
    const start = performance.now();
    const speech = mili.speak(sentence.symbols, Uint8Array.from(sentence.tones), place, who, speed, (pitch * Math.LN2) / 12, seed);
    const audio = speech.audio();
    const durations = speech.durations();
    const f0 = wantF0 ? speech.f0() : null;
    speech.free();
    const ms = performance.now() - start;
    took += ms;
    made += audio.length;
    const transfer = [audio.buffer, durations.buffer];
    if (f0) transfer.push(f0.buffer);
    postMessage({ type: "audio", id, index, audio, durations, f0, took: ms, total: { took, made } }, transfer);
    await new Promise((resolve) => setTimeout(resolve)); // 让更新的请求插进来
    if (current !== id) return;
  }
  postMessage({ type: "done", id, took, made });
}

const failed = (id) => (error) => postMessage({ type: "error", id, message: error?.message ?? String(error) });

onmessage = ({ data }) => {
  if (data.type === "init") init(data.bases).catch(failed(0));
  else if (data.type === "speak") speak(data).catch(failed(data.id));
  else if (data.type === "read") {
    try {
      postMessage({ type: "read", id: data.id, sentences: read(data.text) });
    } catch (error) {
      failed(data.id)(error);
    }
  } else if (data.type === "stop") current = 0;
};
