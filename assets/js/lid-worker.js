// tinylid（语种识别）Worker：和识别器用同一份 WebAssembly，单独一个实例，可以和实时识别同时跑。
import { helperCount, instantiate, mem, memoryBuffer, str } from "./asr-engine.js";

let ex = null;
let handle = 0;
let n = 0;

onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === "init") {
      ex = await instantiate(m, "tinyasr", m.helperUrl);
      const b = new Uint8Array(m.model);
      const p = ex.tinylid_alloc(b.length);
      mem().set(b, p);
      handle = ex.tinylid_load(p, b.length);
      ex.tinylid_dealloc(p, b.length);
      if (!handle) throw new Error("tinylid 模型无效");
      if (helperCount()) ex.tinylid_set_parallel_for(handle, ex.tinyasr_web_parallel_for(), 0, helperCount() + 1);
      n = ex.tinylid_num_languages(handle);
      const langs = [];
      for (let i = 0; i < n; i++) langs.push(str(ex.tinylid_language(handle, i)));
      postMessage({ type: "ready", langs, threads: helperCount() + 1 });
    } else if (m.type === "predict") {
      const a = ex.tinylid_alloc(m.x.length * 4);
      const o = ex.tinylid_alloc(n * 4);
      new Float32Array(memoryBuffer(), a, m.x.length).set(m.x);
      const predict = helperCount() ? ex.tinylid_predict_parallel : ex.tinylid_predict;
      const rc = predict(handle, a, m.x.length, 16000, 0, o);
      const probs = new Float32Array(memoryBuffer(), o, n).slice();
      ex.tinylid_dealloc(a, m.x.length * 4);
      ex.tinylid_dealloc(o, n * 4);
      postMessage({ type: "probs", id: m.id, probs: rc === 0 ? probs : null });
    }
  } catch (err) {
    postMessage({ type: "error", text: String((err && err.stack) || err) });
  }
};
