// i18n：zh / en，localStorage 持久化，首帧无闪烁（main.jsx 里在渲染前先定 html lang）。
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { en, zh } from "./dict.js";

export const LANGS = ["zh", "en"];
const STORE_KEY = "edge-voice-lab.lang";
const DICTS = { en, zh };

function initialLang() {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved && saved in DICTS) return saved;
  } catch {
    /* 隐私模式 */
  }
  return navigator.language?.toLowerCase().startsWith("zh") ? "zh" : "en";
}

const Ctx = createContext(null);

export function I18nProvider({ children }) {
  const [lang, setLang] = useState(initialLang);

  const t = useCallback(
    (key, vars) => {
      let text = DICTS[lang]?.[key] ?? DICTS.en[key] ?? key;
      if (vars) {
        for (const [name, value] of Object.entries(vars)) {
          text = text.replaceAll(`{${name}}`, String(value));
        }
      }
      return text;
    },
    [lang],
  );

  const change = useCallback((next) => {
    if (!(next in DICTS)) return;
    setLang(next);
    try {
      localStorage.setItem(STORE_KEY, next);
    } catch {
      /* 无所谓 */
    }
    document.documentElement.lang = next === "zh" ? "zh-Hans" : "en";
  }, []);

  const value = useMemo(() => ({ lang, t, change }), [lang, t, change]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useI18n must be used inside I18nProvider");
  return ctx;
}

/** 同名键的渲染期回退。 */
export const both = { en, zh };
