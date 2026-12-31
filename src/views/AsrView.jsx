// ASR 识别台（React 版）：麦克风流式 + 文件转写 + 语种判定 + 时间戳回放 + 导出。
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Card } from "@astryxdesign/core/Card";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Slider } from "@astryxdesign/core/Slider";
import { Switch } from "@astryxdesign/core/Switch";
import { TINYASR_MODELS, langLabel } from "../engine/models.js";
import { decodeFile, fmtMs, fmtTimes, wavBlob } from "../engine/util.js";
import { useI18n } from "../i18n/I18nProvider.jsx";
import { useLab } from "./LabProvider.jsx";

const LID_AT = [[1, 0.85], [2, 0.75], [5, 0.6], [10, 0.6], [20, 0.6]];

const MODEL_OF = {};
TINYASR_MODELS.forEach((model, index) => {
  for (const lang of model.langs) {
    const base = lang.split("-")[0].toLowerCase();
    if (!(base in MODEL_OF)) MODEL_OF[base] = index;
  }
});

const WORKLET_SRC = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("p",P)`;

function WordSpan({ word, paraId, srcId, onSeek, highlight }) {
  const text = word.text;
  if (text === "\n" || text === "\n\n") return <span>{text}</span>;
  const space = word.join ? "" : " ";
  return (
    <>
      {space}
      <span
        className={`evl-w${highlight ? " now" : ""}`}
        data-t={Number(word.start ?? 0).toFixed(2)}
        data-p={paraId}
        onClick={() => onSeek?.(srcId, Number(word.start ?? 0))}
      >
        {text}
      </span>
    </>
  );
}

export function AsrView() {
  const { t } = useI18n();
  const { lab } = useLab();
  const asr = lab.getAsr();
  const lid = lab.getLid();

  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState({ text: t("common.loading"), level: "busy" });
  const [modelIndex, setModelIndex] = useState("0");
  const [lang, setLang] = useState(TINYASR_MODELS[0].langs[0]);
  const [auto, setAuto] = useState(false);
  const [beam, setBeam] = useState(1);
  const [recording, setRecording] = useState(false);
  const [paras, setParas] = useState([]); // [{words:[], srcId, url?}]
  const [open, setOpen] = useState([]);
  const [tail, setTail] = useState([]);
  const [lidLine, setLidLine] = useState(null);
  const [nowPlaying, setNowPlaying] = useState(null); // {srcId, t}
  const [hasAudio, setHasAudio] = useState(false);

  const stateRef = useRef({});
  const audioRef = useRef(null);
  const playerRef = useRef(null);

  useEffect(() => {
    asr.onStatus = (s) => {
      if (s.level === "busy" && typeof s.done === "number") {
        setStatus({ text: `${s.text} ${Math.floor(s.done * 100)}%`, level: "busy" });
      } else setStatus({ text: s.text, level: s.level });
    };
    asr
      .init()
      .then((info) => {
        setReady(true);
        setStatus({
          text: `${t("common.ok")} — ${info.threads} ${t("env.threads", { n: "" }).replace("{n} ", "")}${info.version ? `, tinyasr v${info.version}` : ""}`,
          level: "ok",
        });
      })
      .catch((error) => setStatus({ text: `${t("common.error")}: ${error.message}`, level: "error" }));
  }, [asr]);

  const model = TINYASR_MODELS[Number(modelIndex)];
  useEffect(() => {
    if (!model.langs.includes(lang)) setLang(model.langs[0]);
  }, [modelIndex]);

  /* ------------ 转写状态机（对齐旧版 paras/open/tail） ------------ */
  const applyEvents = useCallback((events, reset) => {
    const st = stateRef.current;
    if (reset) {
      st.para = [];
      setOpen([]);
      setTail([]);
    }
    for (const e of events) {
      if (e.type === "commit") {
        st.para.push(...e.words);
        setOpen([]);
        setTail([]);
      } else if (e.type === "replace") {
        st.para = [...e.words];
        setOpen([]);
        setTail([]);
      } else if (e.type === "partial") {
        setOpen(e.open ?? []);
        setTail(e.tail ?? []);
      } else if (e.type === "eou") {
        setLidLine(
          t("asr.eou", {
            t: e.at?.toFixed?.(2) ?? "?",
            sure: e.p > 0.5 ? t("asr.eouYes") : t("asr.eouNo"),
          }),
        );
      }
    }
    setParas((prev) => {
      const next = prev.length ? [...prev] : [{ words: [], srcId: null }];
      next[next.length - 1] = { ...next[next.length - 1], words: [...st.para] };
      return next;
    });
  }, [t]);

  useEffect(() => {
    asr.onEvents = (ev, reset) => applyEvents(ev, reset);
  }, [asr, applyEvents]);

  /* ------------ 语种判定 ------------ */
  const speechOnly = (a) => {
    const hop = 480;
    const frames = Math.floor(a.length / hop);
    if (!frames) return a.subarray(0, 0);
    const db = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      let e = 0;
      for (let i = f * hop; i < (f + 1) * hop; i++) e += a[i] * a[i];
      db[f] = 10 * Math.log10(e / hop + 1e-12);
    }
    const floor = [...db].sort((x, y) => x - y)[Math.floor(frames * 0.1)];
    const threshold = Math.max(floor + 12, -55);
    const pad = Math.round(0.2 / 0.03);
    const keep = new Uint8Array(frames);
    for (let f = 0; f < frames; f++) {
      if (db[f] > threshold)
        for (let g = Math.max(0, f - pad); g <= Math.min(frames - 1, f + pad); g++) keep[g] = 1;
    }
    const out = new Float32Array(keep.reduce((sum, k) => sum + k, 0) * hop);
    let o = 0;
    for (let f = 0; f < frames; f++) {
      if (keep[f]) {
        out.set(a.subarray(f * hop, (f + 1) * hop), o);
        o += hop;
      }
    }
    return out;
  };

  const verdict = async (x, seconds, minP) => {
    const speech = speechOnly(x);
    if (speech.length < seconds * 16000) return undefined;
    const result = await lid.detect(speech.slice(0, seconds * 16000));
    if (!result) return null;
    setLidLine(
      t("asr.lidLine", {
        sec: seconds.toFixed(1),
        top: result.top.map((tt) => `${tt.lang} ${Math.round(tt.p * 100)}%`).join(" · "),
      }) + (result.p >= minP && result.lang !== "other" ? "" : t("asr.lidUnsure", { p: Math.round(minP * 100) })),
    );
    result.sure = result.p >= minP && result.lang !== "other";
    return result;
  };

  /* ------------ 录音 ------------ */
  const recAudioRef = useRef([]);
  const recordingRef = useRef(null);

  const openMic = async (onChunk) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const ctx = new AudioContext();
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET_SRC], { type: "text/javascript" })));
    const node = new AudioWorkletNode(ctx, "p");
    node.port.onmessage = (ev) => onChunk(ev.data);
    ctx.createMediaStreamSource(stream).connect(node);
    if (ctx.state === "suspended") await ctx.resume();
    return { stream, ctx };
  };

  const startMic = async () => {
    recAudioRef.current = [];
    const fallback = Number(modelIndex);
    const rec = {
      file: TINYASR_MODELS[fallback].file,
      lang: TINYASR_MODELS[fallback].langs[0],
      step: 0,
      busy: false,
      confirmed: false,
    };
    let peak = 0;
    const onChunk = (x) => {
      for (const v of x) peak = Math.max(peak, Math.abs(v));
      recAudioRef.current.push(x.slice());
      asr.pushAudio(x);
      if (auto) autoStep(rec);
    };
    try {
      setStatus({ text: t("asr.statusInit", { name: TINYASR_MODELS[fallback].name }), level: "busy" });
      await asr.ensureModel(rec.file);
      const opened = await openMic(onChunk);
      recordingRef.current = { ...opened, rec };
      setRecording(true);
      asr.startSession({ file: rec.file, lang: rec.lang, beam, context: null });
      setStatus({
        text: t("asr.statusListening", { lang: langLabel(rec.lang), auto: auto ? ", on ID" : "" }),
        level: "busy",
      });
      setTimeout(() => {
        if (recordingRef.current?.rec === rec && peak < 0.001) {
          setStatus({ text: t("asr.statusMicSilent"), level: "error" });
        }
      }, 2500);
    } catch (error) {
      setStatus({ text: t("asr.statusMicError", { msg: error.message }), level: "error" });
    }
  };

  const autoStep = async (rec) => {
    if (rec.busy || rec.step >= LID_AT.length) return;
    const [seconds, minP] = LID_AT[rec.step];
    const chunks = recAudioRef.current;
    const n = chunks.reduce((sum, c) => sum + c.length, 0);
    if (n < seconds * 16000) return;
    rec.busy = true;
    const x = new Float32Array(n);
    let k = 0;
    for (const c of chunks) {
      x.set(c, k);
      k += c.length;
    }
    const result = await verdict(x, seconds, minP);
    rec.busy = false;
    if (result === undefined) return;
    rec.step++;
    if (!result?.sure || !(result.lang in MODEL_OF)) return;
    const base = result.lang;
    if (base === rec.lang.split("-")[0].toLowerCase()) {
      rec.confirmed = true;
      return;
    }
    if (rec.confirmed && result.p < 0.8) return;
    const index = MODEL_OF[base];
    const target = TINYASR_MODELS[index];
    const nextLang = target.langs.find((l) => l.split("-")[0].toLowerCase() === base) ?? target.langs[0];
    setStatus({ text: t("asr.statusSwitch", { lang: langLabel(nextLang), p: Math.round(result.p * 100) }), level: "busy" });
    try {
      await asr.ensureModel(target.file);
    } catch (error) {
      setStatus({ text: t("asr.statusSwitchFail", { lang: langLabel(rec.lang), msg: error.message }), level: "error" });
      return;
    }
    if (recordingRef.current?.rec !== rec) return;
    rec.confirmed = true;
    rec.file = target.file;
    rec.lang = nextLang;
    asr.replay({ file: target.file, lang: nextLang, beam, context: null, chunks: chunks.map((c) => c.slice()), finish: false });
    setStatus({
      text: t("asr.statusListening", { lang: langLabel(nextLang), auto: `, ${Math.round(result.p * 100)}%` }),
      level: "busy",
    });
  };

  const stopMic = async () => {
    const current = recordingRef.current;
    recordingRef.current = null;
    current?.stream.getTracks().forEach((tt) => tt.stop());
    current?.ctx.close();
    setRecording(false);
    await asr.stopSession();
    setStatus({ text: t("asr.statusStopped"), level: "ok" });
    if (recAudioRef.current.length) {
      const url = URL.createObjectURL(wavBlob(recAudioRef.current, 16000));
      const srcId = `rec-${Date.now()}`;
      playerRef.current.src = url;
      setParas((prev) => {
        const next = [...prev];
        if (next.length) next[next.length - 1] = { ...next[next.length - 1], url, srcId };
        return next;
      });
      setHasAudio(true);
    }
  };

  const toggleMic = () => (recording ? stopMic() : startMic());

  /* ------------ 文件转写 ------------ */
  const transcribeFile = async (file) => {
    if (recording) await stopMic();
    setParas([]);
    setOpen([]);
    setTail([]);
    stateRef.current.para = [];
    setStatus({ text: t("asr.statusDecoding", { name: file.name }), level: "busy" });
    let audio;
    try {
      ({ audio } = await decodeFile(file));
    } catch (error) {
      return setStatus({ text: t("asr.statusDecodeFail", { msg: error.message }), level: "error" });
    }
    const url = URL.createObjectURL(file);
    playerRef.current.src = url;
    const srcId = `file-${Date.now()}`;
    setParas([{ words: [], url, srcId }]);
    setHasAudio(true);

    // 语种判定（自动模式）
    let useModel = model;
    let useLang = lang;
    if (auto) {
      const seconds = speechOnly(audio).length / 16000;
      if (seconds >= 0.5) {
        let result = null;
        for (const [sec, minP] of [[Math.min(30, seconds), 0.6], ...[...LID_AT].reverse()]) {
          if (sec < 0.5) continue;
          result = await verdict(audio, sec, minP);
          if (result?.sure) break;
        }
        if (result?.sure && result.lang in MODEL_OF) {
          const index = MODEL_OF[result.lang];
          useModel = TINYASR_MODELS[index];
          useLang = useModel.langs.find((l) => l.split("-")[0].toLowerCase() === result.lang) ?? useModel.langs[0];
          setStatus({
            text: t("asr.statusDetected", { lang: langLabel(useLang), p: Math.round(result.p * 100) }),
            level: "busy",
          });
        }
      }
    }

    try {
      await asr.ensureModel(useModel.file);
    } catch (error) {
      return setStatus({ text: `${t("common.error")}: ${error.message}`, level: "error" });
    }
    setStatus({ text: t("asr.statusTranscribing", { p: 0 }), level: "busy" });
    try {
      const result = await asr.transcribe(audio, {
        file: useModel.file,
        lang: useLang,
        beam,
        context: null,
        onEvents: (ev) => applyEvents(ev, false),
        onProgress: (done) => setStatus({ text: t("asr.statusTranscribing", { p: Math.floor(done * 100) }), level: "busy" }),
      });
      setStatus({
        text: t("asr.statusTranscribeDone", {
          lang: langLabel(result.lang),
          sec: result.seconds.toFixed(1),
          ms: fmtMs(result.ms),
          x: fmtTimes(result.seconds, result.ms),
        }),
        level: "ok",
      });
    } catch (error) {
      setStatus({ text: t("asr.statusTranscribeFail", { msg: error.message }), level: "error" });
    }
  };

  /* ------------ 回放 ------------ */
  const seek = (srcId, time) => {
    const player = playerRef.current;
    if (!player) return;
    const para = paras.find((p) => p.srcId === srcId);
    if (para?.url && player.src !== para.url) player.src = para.url;
    setNowPlaying({ srcId, t: time });
    player.currentTime = time;
    player.play();
  };

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const onTime = () => setNowPlaying((prev) => (prev ? { ...prev, t: player.currentTime } : prev));
    player.addEventListener("timeupdate", onTime);
    return () => player.removeEventListener("timeupdate", onTime);
  }, []);

  /* ------------ 导出 ------------ */
  const plainText = useMemo(
    () =>
      paras
        .map((p) => p.words.map((w, i) => (i && !w.join ? " " : "") + w.text).join(""))
        .join("\n\n")
        .trim(),
    [paras],
  );

  const srtText = useMemo(() => {
    const cues = [];
    let current = null;
    for (const w of paras.flatMap((p) => p.words)) {
      if (w.text === "\n" || w.text === "\n\n") {
        current = null;
        continue;
      }
      const gap = current && w.start - current.end > 0.7;
      if (!current || gap || /[。？！.?!…]$/.test(current.text)) {
        current = { start: w.start ?? 0, end: w.end ?? w.start ?? 0, text: w.text };
        cues.push(current);
      } else {
        current.text += (w.join ? "" : " ") + w.text;
        current.end = w.end ?? current.end;
      }
    }
    const stamp = (tt) => {
      const ms = Math.max(0, Math.round(tt * 1000));
      const pad = (n, l = 2) => String(n).padStart(l, "0");
      return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
    };
    return cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join("\n");
  }, [paras]);

  const download = (text, name, type) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const hasWords = paras.some((p) => p.words.length) || open.length || tail.length;

  return (
    <VStack gap={16}>
      <VStack gap={4}>
        <Heading level={2}>{t("asr.title")}</Heading>
        <Text color="secondary" size={13}>
          {t("asr.desc")}
        </Text>
      </VStack>

      <Card>
        <VStack gap={12}>
          <HStack gap={8} wrap="wrap">
            <Button
              variant={recording ? "destructive" : "primary"}
              label={recording ? t("asr.micStop") : t("asr.mic")}
              disabled={!ready}
              onClick={toggleMic}
            >
              {recording ? `■ ${t("asr.micStop")}` : `● ${t("asr.mic")}`}
            </Button>
            <label style={{ cursor: "pointer" }}>
              <Button variant="secondary" label={t("asr.file")} disabled={!ready} onClick={() => document.getElementById("evl-asr-file")?.click()}>
                {t("asr.file")}
              </Button>
              <input
                id="evl-asr-file"
                type="file"
                accept="audio/*,video/*"
                hidden
                onChange={(e) => e.target.files[0] && transcribeFile(e.target.files[0])}
              />
            </label>
          </HStack>
          <div className="evl-param-row">
            <div className="evl-param">
              <label className="evl-param-label">
                <select
                  value={modelIndex}
                  onChange={(e) => setModelIndex(e.target.value)}
                  disabled={!ready}
                  style={{
                    width: "100%",
                    padding: "6px 8px",
                    borderRadius: 8,
                    border: "1px solid rgba(127,127,127,.35)",
                    background: "transparent",
                    color: "inherit",
                    fontSize: 13,
                  }}
                >
                  {TINYASR_MODELS.map((m, i) => (
                    <option key={m.file} value={i}>
                      {m.name}（{m.local ? t("common.builtIn") : `${m.mb} MB`}）
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="evl-param">
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                disabled={!ready}
                aria-label={t("loop.lang")}
                style={{
                  width: "100%",
                  padding: "6px 8px",
                  borderRadius: 8,
                  border: "1px solid rgba(127,127,127,.35)",
                  background: "transparent",
                  color: "inherit",
                  fontSize: 13,
                }}
              >
                {model.langs.map((l) => (
                  <option key={l} value={l}>
                    {langLabel(l)}
                  </option>
                ))}
              </select>
            </div>
            <div className="evl-param">
              <Slider label={t("asr.beam")} min={1} max={4} step={1} value={beam} onChange={setBeam} />
            </div>
            <Switch label={t("asr.auto")} isSelected={auto} onChange={setAuto} />
            <Button
              variant="ghost"
              label={t("asr.clear")}
              onClick={() => {
                setParas([]);
                setOpen([]);
                setTail([]);
                stateRef.current.para = [];
                setLidLine(null);
                setHasAudio(false);
              }}
            >
              {t("asr.clear")}
            </Button>
          </div>
          <div className="evl-status" data-level={status.level}>
            {status.text}
          </div>
          {lidLine && (
            <Text size={12} color="secondary">
              {lidLine}
            </Text>
          )}
          <audio ref={playerRef} controls hidden={!hasAudio} style={{ width: "100%" }} />
        </VStack>
      </Card>

      <Card>
        <div className="evl-transcript" id="evl-transcript">
          {!hasWords ? (
            <Text size={13} color="secondary">
              {t("asr.outPlaceholder")}
            </Text>
          ) : (
            <span>
              {paras.map((p, pi) => (
                <span key={pi}>
                  {pi > 0 && "\n\n"}
                  {p.words.map((w, wi) => (
                    <WordSpan
                      key={wi}
                      word={w}
                      paraId={pi}
                      srcId={p.srcId}
                      onSeek={seek}
                      highlight={nowPlaying?.srcId === p.srcId && Number(w.start ?? 0) <= nowPlaying.t}
                    />
                  ))}
                </span>
              ))}
              {open.length > 0 && (
                <span style={{ opacity: 0.85 }}>
                  {open.map((w, wi) => (
                    <span key={`o${wi}`}>{(wi || paras.flat().length) && !w.join ? " " : ""}{w.text}</span>
                  ))}
                </span>
              )}
              {tail.length > 0 && (
                <span className="evl-tail">
                  {tail.map((w, wi) => (
                    <span key={`tt${wi}`}>{!wi && !w.join ? " " : ""}{w.text}</span>
                  ))}
                </span>
              )}
            </span>
          )}
        </div>
        <HStack gap={8} style={{ marginTop: 12 }}>
          <Button
            variant="secondary"
            size="sm"
            label={t("asr.exportTxt")}
            disabled={!plainText}
            onClick={() => download(plainText, "tinyasr.txt", "text/plain;charset=utf-8")}
          >
            {t("asr.exportTxt")}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            label={t("asr.exportSrt")}
            disabled={!srtText}
            onClick={() => download(srtText, "tinyasr.srt", "text/plain;charset=utf-8")}
          >
            {t("asr.exportSrt")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            label={t("asr.saveWav")}
            disabled={!recAudioRef.current.length}
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(wavBlob(recAudioRef.current, 16000));
              a.download = `tinyasr-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.wav`;
              a.click();
            }}
          >
            {t("asr.saveWav")}
          </Button>
        </HStack>
      </Card>
    </VStack>
  );
}
