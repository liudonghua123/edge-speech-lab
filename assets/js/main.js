// 入口：环境探测、标签页路由、三个面板的懒加载。
import { AsrEngine, LidEngine, TtsEngine, env } from "./engines.js";
import { initAsr } from "./asr-panel.js";
import { initLoop } from "./loop-panel.js";
import { initTts } from "./tts-panel.js";

const $ = (id) => document.getElementById(id);
const engines = { tts: null, asr: null, lid: null };
const inited = {};

const lab = {
  env,
  lastSpeech: null,
  tts: () => (engines.tts ??= new TtsEngine()),
  asr: () => (engines.asr ??= new AsrEngine()),
  lid: () => (engines.lid ??= new LidEngine()),
  goto,
};

function goto(view, payload) {
  if (!document.getElementById(`view-${view}`)) view = "overview";
  for (const button of document.querySelectorAll("#tabs button")) button.classList.toggle("on", button.dataset.view === view);
  for (const section of document.querySelectorAll(".view")) section.classList.toggle("on", section.id === `view-${view}`);
  if (location.hash !== `#${view}`) history.replaceState(null, "", `#${view}`);
  if (!inited[view]) {
    inited[view] = true;
    if (view === "tts") initTts(lab, $);
    else if (view === "asr") initAsr(lab, $);
    else if (view === "loop") initLoop(lab, $);
  }
  if (view === "loop" && payload) lab.onGotoLoop?.(payload);
  window.scrollTo({ top: 0, behavior: "instant" });
}

for (const button of document.querySelectorAll("#tabs button")) button.onclick = () => goto(button.dataset.view);
for (const button of document.querySelectorAll("[data-goto]")) button.onclick = () => goto(button.dataset.goto);
window.addEventListener("hashchange", () => goto(location.hash.slice(1)));

/* ---------------- 环境 ---------------- */
function renderEnv() {
  const chips = [
    { text: env.relaxedSimd ? "relaxed SIMD" : "SIMD128", cls: env.relaxedSimd ? "ok" : "warn", tip: "WebAssembly 的向量指令支持" },
    { text: env.isolated ? `跨源隔离 · ${env.threads} 线程` : "未隔离 · 单线程", cls: env.isolated ? "ok" : "warn", tip: "多线程识别需要 COOP/COEP" },
    { text: env.secure ? "安全上下文" : "非安全上下文", cls: env.secure ? "ok" : "warn", tip: "麦克风、Cache Storage、Service Worker 需要 https 或 localhost" },
    { text: `${env.cores} 核`, cls: "", tip: "navigator.hardwareConcurrency" },
  ];
  const html = chips.map((c) => `<span class="chip ${c.cls}" title="${c.tip}">${c.text}</span>`).join("");
  $("env").innerHTML = html;
  $("envbox").innerHTML =
    html +
    `<span class="chip">WASM ${typeof WebAssembly === "object" ? "可用" : "不可用"}</span>` +
    `<span class="chip">${"caches" in globalThis ? "模型可缓存" : "模型不缓存"}</span>` +
    `<span class="chip">${"AudioWorklet" in globalThis ? "AudioWorklet 可用" : "AudioWorklet 不可用"}</span>`;
}
renderEnv();

/* ---------------- 跨源隔离（静态托管没有 COOP/COEP 头时用 Service Worker 补） ---------------- */
if (!env.isolated && env.secure && "serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      let tried = false;
      try {
        tried = sessionStorage.getItem("lab.coi") === "1";
        sessionStorage.setItem("lab.coi", "1");
      } catch { /* 无痕模式 */ }
      if (!tried) location.reload();
    })
    .catch(() => { /* 没有 Service Worker 就单线程跑 */ });
}

goto(location.hash.slice(1) || "overview");

// 冒烟测试：?autotest=1
if (new URLSearchParams(location.search).has("autotest")) {
  import("./autotest.js").then((m) => m.autotest(lab, $));
}
