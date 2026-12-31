// tinyasr 的 WebAssembly 装载器：单线程直接实例化；浏览器支持 SharedArrayBuffer 且页面已跨源隔离时，
// 用多线程构建 + 若干辅助 Worker 分摊矩阵乘等大步骤（任意线程数结果逐位相同）。
// 逻辑取自 dkaraush/tinyasr 的 web/index.html（Apache-2.0），这里拆成独立模块，供识别 Worker 与语种识别 Worker 共用。

const SPIN = 2000; // 辅助线程每步之间先自旋这么多次再睡眠（下一步通常几微秒内就到）

let MEM = null; // wasm 线性内存
let H = 0; // 辅助线程数
let ctl = null; // 步骤控制块：step, n, next task, helpers done, task, ctx
let runTask = null;

export const mem = () => new Uint8Array(MEM.buffer);
export const memoryBuffer = () => MEM.buffer;
export const helperCount = () => H;

/** 读 wasm 里的 C 字符串。 */
export function str(p) {
  if (!p) return null;
  const m = mem();
  let e = p;
  while (m[e]) e++;
  return new TextDecoder().decode(m.slice(p, e));
}

/** 页面提供的 parallel-for：把 n 个任务分给辅助线程和本线程，全部跑完才返回。 */
function parallelFor(n, task, ctx) {
  ctl[1] = n;
  ctl[4] = task;
  ctl[5] = ctx;
  Atomics.store(ctl, 2, 0);
  Atomics.store(ctl, 3, 0);
  Atomics.add(ctl, 0, 1);
  Atomics.notify(ctl, 0);
  for (;;) {
    const i = Atomics.add(ctl, 2, 1);
    if (i >= n) break;
    runTask(task, ctx, i);
  }
  // 每个辅助线程每步报到一次（都在第一步之前启动）；全部到齐后 ctx 才不再被使用
  for (let k = 0, done; (done = Atomics.load(ctl, 3)) < H; k++) if (k > SPIN) Atomics.wait(ctl, 3, done, 1);
}

/**
 * @param {{wasm: ArrayBuffer, mt?: ArrayBuffer|null, threads?: number}} m  wasm：单线程构建；mt：多线程构建（可缺）
 * @param {string} name  引擎前缀（"tinyasr"）
 * @param {string} helperUrl  辅助线程脚本的绝对地址
 */
export async function instantiate(m, name, helperUrl) {
  const now = () => performance.now() / 1000;
  if (m.mt && m.threads > 1 && self.crossOriginIsolated && typeof SharedArrayBuffer === "function") {
    const helpers = [];
    let src;
    let timeout;
    try {
      MEM = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true });
      ctl = new Int32Array(new SharedArrayBuffer(64));
      const mod = new WebAssembly.Module(m.mt);
      const ex = new WebAssembly.Instance(mod, { env: { memory: MEM, now, parallel_for: parallelFor } }).exports;
      runTask = ex[`${name}_web_task`];
      if (!runTask) throw new Error("这不是多线程构建");
      const STACK = 1 << 20;
      const alloc = ex[`${name}_alloc`];
      src = helperUrl;
      await new Promise((resolve, reject) => {
        let up = 0;
        timeout = setTimeout(() => reject(new Error("辅助线程启动超时")), 10000);
        for (let k = 1; k < m.threads; k++) {
          const w = new Worker(src);
          helpers.push(w);
          w.onerror = w.onmessageerror = (e) => {
            e.preventDefault();
            reject(e);
          };
          w.onmessage = () => {
            if (++up === m.threads - 1) resolve();
          };
          w.postMessage({ mod, name, memory: MEM, ctl, top: alloc(STACK) + STACK, tls: alloc(ex.__tls_size.value), spin: SPIN });
        }
      });
      H = helpers.length;
      for (const w of helpers) w.onerror = w.onmessageerror = w.onmessage = null;
      return ex;
    } catch (err) {
      helpers.forEach((w) => w.terminate());
      runTask = null;
      H = 0;
      console.warn(`${name}：退回单线程`, err);
    } finally {
      clearTimeout(timeout);
    }
  }
  const ex = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), { env: { now } }).exports;
  MEM = ex.memory;
  return ex;
}
