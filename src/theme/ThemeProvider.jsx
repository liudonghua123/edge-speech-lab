// 主题：Astryx neutralTheme + 亮/暗 mode；跟随系统 + 手动覆盖，localStorage 持久化。
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";

const STORE_KEY = "edge-voice-lab.theme";

function initialMode() {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved === "light" || saved === "dark" || saved === "system") return saved;
  } catch {
    /* 隐私模式 */
  }
  return "system";
}

const Ctx = createContext(null);

export function ThemeProvider({ children }) {
  const [mode, setMode] = useState(initialMode);
  const [resolved, setResolved] = useState(() =>
    mode === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : mode,
  );

  useEffect(() => {
    if (mode !== "system") {
      setResolved(mode);
      return;
    }
    const query = matchMedia("(prefers-color-scheme: dark)");
    const update = () => setResolved(query.matches ? "dark" : "light");
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [mode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, mode);
    } catch {
      /* 无所谓 */
    }
  }, [mode]);

  const change = useCallback((next) => setMode(next), []);

  const value = useMemo(() => ({ mode, resolved, change }), [mode, resolved, change]);

  return (
    <Ctx.Provider value={value}>
      <Theme theme={neutralTheme} mode={resolved}>
        {children}
      </Theme>
    </Ctx.Provider>
  );
}

export function useThemeMode() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useThemeMode must be used inside ThemeProvider");
  return ctx;
}
