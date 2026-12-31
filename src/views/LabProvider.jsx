// 全局实验室上下文：引擎单例 + 路由 + 环境信息。
import { createContext, useContext, useMemo, useState, useCallback, useEffect } from "react";
import { AsrEngine, LidEngine, TtsEngine, env } from "../engine/engines.js";

const Ctx = createContext(null);

export const VIEWS = ["overview", "tts", "asr", "loop", "docs"];

function initialView() {
  const hash = location.hash.slice(1);
  return VIEWS.includes(hash) ? hash : "overview";
}

export function LabProvider({ children }) {
  const [view, setView] = useState(initialView);
  const [loopPreset, setLoopPreset] = useState(null);

  const goto = useCallback((next, payload) => {
    if (!VIEWS.includes(next)) next = "overview";
    setView(next);
    if (next === "loop" && payload) setLoopPreset(payload);
    history.replaceState(null, "", `#${next}`);
  }, []);

  useEffect(() => {
    const onHash = () => {
      const hash = location.hash.slice(1);
      if (VIEWS.includes(hash)) setView(hash);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const engines = useMemo(
    () => ({
      env,
      tts: () => new TtsEngine(),
      asr: () => new AsrEngine(),
      lid: () => new LidEngine(),
    }),
    [],
  );

  // 引擎单例：懒创建，一次只有一份。
  const [singletons] = useState(() => ({
    tts: null,
    asr: null,
    lid: null,
    getTts() {
      return (this.tts ??= engines.tts());
    },
    getAsr() {
      return (this.asr ??= engines.asr());
    },
    getLid() {
      return (this.lid ??= engines.lid());
    },
    lastSpeech: null,
  }));

  const value = useMemo(
    () => ({ view, goto, loopPreset, lab: singletons, env }),
    [view, goto, loopPreset, singletons],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLab() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useLab must be used inside LabProvider");
  return ctx;
}
