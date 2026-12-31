import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "./i18n/I18nProvider.jsx";
import { ThemeProvider } from "./theme/ThemeProvider.jsx";
import { LabProvider } from "./views/LabProvider.jsx";
import { App } from "./views/App.jsx";
import "./styles.js";

// 首帧就把 html lang 定下来，避免闪烁。
const savedLang = (() => {
  try {
    return localStorage.getItem("edge-voice-lab.lang");
  } catch {
    return null;
  }
})();
const lang = savedLang ?? (navigator.language?.toLowerCase().startsWith("zh") ? "zh" : "en");
document.documentElement.lang = lang === "zh" ? "zh-Hans" : "en";

// 渲染前先按存储恢复主题，避免亮/暗闪烁。
const savedTheme = (() => {
  try {
    return localStorage.getItem("edge-voice-lab.theme");
  } catch {
    return null;
  }
})();
if (savedTheme === "dark" || (savedTheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)) {
  document.documentElement.setAttribute("data-theme", "dark");
}

// 静态托管（GitHub Pages 等）没有 COOP/COEP 头时，用 Service Worker 补齐再刷新一次。
// 没有跨源隔离就没有 SharedArrayBuffer，多线程识别会退回单线程。
if (!self.crossOriginIsolated && self.isSecureContext && "serviceWorker" in navigator) {
  navigator.serviceWorker
    .register(new URL("sw.js", document.baseURI).href)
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

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <I18nProvider>
      <ThemeProvider>
        <LabProvider>
          <App />
        </LabProvider>
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
);
