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
