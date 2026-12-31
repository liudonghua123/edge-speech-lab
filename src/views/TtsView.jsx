// TTS 合成台（React 版）：输入 → mili-tts → 读音格子 / 波形 / f0 / 统计 / Remotion 视频回放。
import { useEffect, useMemo, useRef, useState } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Card } from "@astryxdesign/core/Card";
import { Button } from "@astryxdesign/core/Button";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Slider } from "@astryxdesign/core/Slider";
import { TextInput } from "@astryxdesign/core/TextInput";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Divider } from "@astryxdesign/core/Divider";
import { Player } from "@remotion/player";
import { useI18n } from "../i18n/I18nProvider.jsx";
import { useLab } from "./LabProvider.jsx";
import { cells as toCells, loudness } from "../engine/reading.js";
import { fmtMs, fmtTimes, wavBlob } from "../engine/util.js";
import { SpeechComposition } from "../components/SpeechComposition.jsx";

const FRAMES_A_GRAIN = 3;
const SAMPLES = [
  "你好，欢迎使用边缘语音实验室。",
  "一行人去中国银行，行长出来迎接。",
  "红凤凰，粉凤凰，红粉凤凰，花凤凰。",
];

function Drawing({ parts, sampleRate, hop, captions }) {
  const { t } = useI18n();
  const canvasWave = useRef(null);
  const canvasF0 = useRef(null);

  useEffect(() => {
    drawWave();
    drawF0();
    const onResize = () => {
      drawWave();
      drawF0();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [parts, sampleRate]);

  const setup = (canvas) => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = canvas.clientWidth || canvas.width;
    const height = canvas.clientHeight || canvas.height;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { ctx, width, height };
  };

  const drawWave = () => {
    if (!canvasWave.current || !parts.length) return;
    const { ctx, width, height } = setup(canvasWave.current);
    ctx.clearRect(0, 0, width, height);
    const total = parts.reduce((sum, p) => sum + p.audio.length, 0);
    if (!total) return;
    const mid = height / 2;
    const color = getComputedStyle(document.documentElement).getPropertyValue("--evl-tts").trim() || "#1c6b4a";
    ctx.fillStyle = color;
    let at = 0;
    for (const part of parts) {
      const x0 = (at / total) * width;
      const x1 = ((at + part.audio.length) / total) * width;
      const step = Math.max(1, Math.floor(part.audio.length / Math.max(1, x1 - x0)));
      for (let x = Math.floor(x0); x < x1; x++) {
        const from = Math.floor(((x - x0) / (x1 - x0)) * part.audio.length);
        let peak = 0;
        for (let k = 0; k < step && from + k < part.audio.length; k++) peak = Math.max(peak, Math.abs(part.audio[from + k]));
        const h = Math.max(1, peak * mid * 0.92);
        ctx.fillRect(x, mid - h, 1, h * 2);
      }
      at += part.audio.length;
    }
  };

  const drawF0 = () => {
    if (!canvasF0.current || !parts.length) return;
    const { ctx, width, height } = setup(canvasF0.current);
    ctx.clearRect(0, 0, width, height);
    const total = parts.reduce((sum, p) => sum + p.audio.length, 0);
    const voiced = parts.flatMap((p) => (p.f0 ? [...p.f0].filter((v) => v > 0) : []));
    if (!total || !voiced.length) {
      ctx.fillStyle = "rgba(127,127,127,.7)";
      ctx.font = "12px system-ui";
      ctx.fillText(t("tts.f0Empty"), 12, height / 2);
      return;
    }
    const lo = Math.floor(Math.min(...voiced) / 10) * 10;
    const hi = Math.ceil(Math.max(...voiced) / 10) * 10;
    const pad = 14;
    const y = (v) => height - pad - ((v - lo) / Math.max(1, hi - lo)) * (height - pad * 2);
    ctx.strokeStyle = "rgba(127,127,127,.25)";
    ctx.fillStyle = "rgba(127,127,127,.7)";
    ctx.font = "11px ui-monospace, monospace";
    for (const v of [lo, Math.round((lo + hi) / 2), hi]) {
      ctx.beginPath();
      ctx.moveTo(0, y(v));
      ctx.lineTo(width, y(v));
      ctx.stroke();
      ctx.fillText(`${v} Hz`, 4, y(v) - 3);
    }
    const color = getComputedStyle(document.documentElement).getPropertyValue("--evl-asr").trim() || "#2f6fde";
    ctx.fillStyle = color;
    let at = 0;
    for (const part of parts) {
      if (part.f0) {
        const frames = part.f0.length;
        for (let f = 0; f < frames; f++) {
          const v = part.f0[f];
          if (v <= 0) continue;
          const x = ((at + (f / frames) * part.audio.length) / total) * width;
          ctx.fillRect(x, y(v) - 1.5, Math.max(1.5, (part.audio.length / frames / total) * width), 3);
        }
      }
      at += part.audio.length;
    }
  };

  return (
    <VStack gap={8}>
      <canvas ref={canvasWave} className="evl-wave" />
      <Text size={11} color="secondary">
        {t("tts.waveTitle")} · {t("tts.f0Title")}
      </Text>
      <canvas ref={canvasF0} className="evl-f0" />
    </VStack>
  );
}

/** 读音格子 + 播放进度高亮。用命令式 Audio，避免 AudioContext 复杂度。 */
function ReadingLines({ text, sentences, audioParts, sampleRate }) {
  const { t } = useI18n();
  const [saidIndex, setSaidIndex] = useState(-1);
  const audioRef = useRef(null);

  const lines = useMemo(
    () => sentences.map((s) => toCells(text, s)),
    [text, sentences],
  );

  // 每个格子的帧区间（跨句累计）。
  const grains = useMemo(() => {
    if (!audioParts.length) return [];
    let offset = 0;
    const all = [];
    for (const [li, part] of audioParts.entries()) {
      const hop = 240;
      const loud = loudness(part.audio, hop * FRAMES_A_GRAIN);
      const until = [0];
      for (const d of part.durations) until.push(until.at(-1) + d);
      let next = 0;
      for (const cell of lines[li] ?? []) {
        const end = until[Math.min(cell.tokens[1], until.length - 1)] / FRAMES_A_GRAIN;
        cell.from = next;
        for (; next < Math.min(end, loud.length); next++) all.push({ li, cell, grain: next });
        cell.to = next;
      }
      offset += part.audio.length;
    }
    return all;
  }, [lines, audioParts]);

  useEffect(() => {
    if (!audioParts.length) return;
    // 拼一整段播放，rAF 驱动卡拉OK。
    const blob = wavBlob(audioParts.map((p) => p.audio), sampleRate);
    const audio = new Audio(URL.createObjectURL(blob));
    audioRef.current = audio;
    let raf = 0;
    const tick = () => {
      const at = Math.floor((audio.currentTime * sampleRate) / 240 / FRAMES_A_GRAIN);
      setSaidIndex(at);
      if (!audio.ended) raf = requestAnimationFrame(tick);
    };
    audio.play().then(() => {
      raf = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(raf);
      audio.pause();
      URL.revokeObjectURL(audio.src);
    };
  }, [audioParts, sampleRate]);

  if (!sentences.length) return null;
  let grainCursor = 0;

  return (
    <div className="evl-reading">
      {lines.map((line, li) => (
        <p key={li}>
          {line.map((cell, ci) => (
            <span key={ci} className="evl-cell">
              <i>{cell.pinyin.join(" ")}</i>
              <s>
                {Array.from({ length: Math.max(0, (cell.to ?? 0) - (cell.from ?? 0)) }).map((_, gi) => {
                  const g = grains[grainCursor++];
                  const said = g && g.grain <= saidIndex && g.li === li;
                  return <b key={gi} className={said ? "said" : ""} style={{ height: `${6 + (g ? g.grain * 0 : 0)}px` }} />;
                })}
              </s>
              <span>{cell.text}</span>
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

export function TtsView() {
  const { t } = useI18n();
  const { lab, goto, env } = useLab();
  const tts = lab.getTts();

  const [text, setText] = useState("你好，欢迎使用边缘语音实验室。");
  const [voice, setVoice] = useState("0");
  const [speed, setSpeed] = useState(1);
  const [pitch, setPitch] = useState(0);
  const [seed, setSeed] = useState("0");
  const [status, setStatus] = useState({ text: t("tts.statusLoading"), level: "busy" });
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(false);
  const [sentences, setSentences] = useState([]);
  const [audioParts, setAudioParts] = useState([]);
  const [result, setResult] = useState(null);
  const [saveUrl, setSaveUrl] = useState(null);
  const [showVideo, setShowVideo] = useState(false);

  useEffect(() => {
    tts.onStatus = (s) => {
      if (s.level === "busy" && typeof s.done === "number") {
        setStatus({ text: `${s.text} ${Math.floor(s.done * 100)}%`, level: "busy" });
      } else {
        setStatus({ text: s.text, level: s.level });
      }
    };
    tts
      .init()
      .then((info) => {
        setReady(true);
        setStatus({
          text: t("tts.statusReady", {
            voices: info.voices.map((v) => v.label).join("、"),
            rate: info.sampleRate,
          }),
          level: "ok",
        });
      })
      .catch((error) => setStatus({ text: `${t("common.error")}: ${error.message}`, level: "error" }));
  }, [tts]);

  const speak = async () => {
    if (!text.trim()) return;
    setRunning(true);
    setShowVideo(false);
    setSentences([]);
    setAudioParts([]);
    setResult(null);
    setStatus({ text: t("tts.statusSynth"), level: "busy" });
    try {
      const run = await tts.speak({
        text: text.trim(),
        voice: Number(voice),
        speed,
        pitch,
        seed: Number(seed) || 0,
        wantF0: true,
        onRead: (s) => setSentences(s),
        onSentence: (part) => setAudioParts((prev) => [...prev, part]),
      });
      setResult(run);
      const url = URL.createObjectURL(wavBlob(run.audio, run.sampleRate));
      setSaveUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      lab.lastSpeech = { audio: run.audio, sampleRate: run.sampleRate, text: text.trim() };
      setStatus({
        text: t("tts.statusDone", {
          sec: run.seconds.toFixed(1),
          ms: fmtMs(run.took),
          x: fmtTimes(run.made / run.sampleRate, run.took),
        }),
        level: "ok",
      });
    } catch (error) {
      setStatus({ text: `${t("common.error")}: ${error.message}`, level: "error" });
    } finally {
      setRunning(false);
    }
  };

  const readOnly = async () => {
    if (!text.trim()) return;
    setStatus({ text: t("tts.statusReading"), level: "busy" });
    try {
      const s = await tts.read(text.trim());
      setSentences(s);
      setAudioParts([]);
      if (!s.length) setStatus({ text: t("tts.statusEmpty"), level: "error" });
      else setStatus({ text: t("tts.statusReadingDone", { n: s.length }), level: "ok" });
    } catch (error) {
      setStatus({ text: `${t("common.error")}: ${error.message}`, level: "error" });
    }
  };

  // Remotion 视频数据
  const video = useMemo(() => {
    if (!result) return null;
    const hop = 240;
    const waveLen = 320;
    const all = result.audio;
    const block = Math.max(1, Math.floor(all.length / waveLen));
    const waveform = [];
    for (let i = 0; i < waveLen; i++) {
      let peak = 0;
      for (let k = i * block; k < Math.min(all.length, (i + 1) * block); k++) peak = Math.max(peak, Math.abs(all[k]));
      waveform.push(peak);
    }
    const f0 = [];
    for (const part of result.parts) {
      if (part.f0) f0.push(...part.f0);
      else f0.push(...new Array(Math.ceil(part.audio.length / (hop * FRAMES_A_GRAIN))).fill(0));
    }
    const f0FrameSec = (hop * FRAMES_A_GRAIN) / result.sampleRate;
    let t0 = 0;
    const captions = audioParts.map((part) => {
      const from = t0;
      t0 += part.audio.length / result.sampleRate;
      const line = sentences[part.index];
      const cellsLine = line ? toCells(result ? text : text, line) : [];
      return { text: cellsLine.map((c) => c.text).join(""), from, to: t0 };
    });
    return { waveform, f0, f0FrameSec, captions, seconds: result.seconds };
  }, [result, audioParts, sentences, text]);

  return (
    <VStack gap={16}>
      <VStack gap={4}>
        <Heading level={2}>{t("tts.title")}</Heading>
        <Text color="secondary" size={13}>
          {t("tts.desc")}
        </Text>
      </VStack>

      <Card>
        <VStack gap={12}>
          <TextArea
            label={t("tts.text")}
            value={text}
            onChange={setText}
            placeholder={t("tts.textPlaceholder")}
            rows={3}
          />
          <HStack gap={8} wrap="wrap">
            <Text size={12} color="secondary">
              {t("tts.samples")}:
            </Text>
            {SAMPLES.map((s) => (
              <Button key={s} variant="ghost" size="sm" label={s} onClick={() => setText(s)}>
                {s.length > 14 ? `${s.slice(0, 14)}…` : s}
              </Button>
            ))}
          </HStack>
          <HStack gap={16} wrap="wrap" alignItems="center">
            <VStack gap={4} style={{ minWidth: 200 }}>
              <Text size={12} color="secondary">
                {t("tts.voice")}
              </Text>
              <SegmentedControl value={voice} onChange={setVoice} size="sm">
                <SegmentedControlItem value="0">苏晴</SegmentedControlItem>
                <SegmentedControlItem value="1">陆川</SegmentedControlItem>
                <SegmentedControlItem value="2">林溪</SegmentedControlItem>
              </SegmentedControl>
            </VStack>
            <div style={{ minWidth: 180 }}>
              <Slider label={t("tts.speed")} min={0.6} max={1.6} step={0.1} value={speed} onChange={setSpeed} />
              <Text size={11} color="secondary">
                {speed.toFixed(1)}×
              </Text>
            </div>
            <div style={{ minWidth: 180 }}>
              <Slider label={t("tts.pitch")} min={-6} max={6} step={1} value={pitch} onChange={setPitch} />
              <Text size={11} color="secondary">
                {pitch ? (pitch > 0 ? `+${pitch}` : `${pitch}`) : t("tts.pitchOriginal")}
              </Text>
            </div>
            <div style={{ minWidth: 120 }}>
              <TextInput label={t("tts.seed")} value={seed} onChange={setSeed} type="number" />
            </div>
          </HStack>
          <HStack gap={8} wrap="wrap">
            <Button variant="primary" label={t("tts.speak")} disabled={!ready || running} onClick={speak}>
              {t("tts.speak")}
            </Button>
            <Button variant="secondary" label={t("tts.read")} disabled={!ready} onClick={readOnly}>
              {t("tts.read")}
            </Button>
            {saveUrl && (
              <Button
                variant="secondary"
                label={t("tts.saveWav")}
                onClick={() => {
                  const a = document.createElement("a");
                  a.href = saveUrl;
                  a.download = "mili-tts.wav";
                  a.click();
                }}
              >
                {t("tts.saveWav")}
              </Button>
            )}
            {result && (
              <Button variant="ghost" label={t("tts.toLoop")} onClick={() => goto("loop", { text: text.trim() })}>
                {t("tts.toLoop")}
              </Button>
            )}
          </HStack>
          <div className="evl-status" data-level={status.level}>
            {status.text}
          </div>
        </VStack>
      </Card>

      {sentences.length > 0 && (
        <Card>
          <ReadingLines text={text} sentences={sentences} audioParts={audioParts} sampleRate={result?.sampleRate ?? 24000} />
        </Card>
      )}

      {result && (
        <Card>
          <VStack gap={12}>
            <HStack gap={8} alignItems="center">
              <Heading level={3}>{t("tts.waveTitle")}</Heading>
              <Button
                variant="secondary"
                size="sm"
                label={t("tts.playVideo")}
                onClick={() => setShowVideo((v) => !v)}
              >
                {t("tts.playVideo")}
              </Button>
            </HStack>
            <Drawing parts={result.parts} sampleRate={result.sampleRate} hop={240} />
            {showVideo && video && (
              <VStack gap={6}>
                <Text size={12} color="secondary">
                  {t("video.title")} — {t("video.desc")}
                </Text>
                <Player
                  component={SpeechComposition}
                  inputProps={{
                    audioUrl: saveUrl,
                    waveform: video.waveform,
                    f0: video.f0,
                    f0FrameSec: video.f0FrameSec,
                    captions: video.captions,
                  }}
                  durationInFrames={Math.max(2, Math.ceil(video.seconds * 30))}
                  compositionWidth={960}
                  compositionHeight={300}
                  fps={30}
                  controls
                  style={{ width: "100%", borderRadius: 10 }}
                />
              </VStack>
            )}
            <Divider />
            <HStack gap={20} wrap="wrap">
              {[
                [t("tts.stats.sentences"), String(result.sentences.length)],
                [
                  t("tts.stats.duration"),
                  `${result.seconds.toFixed(2)} s`,
                ],
                [t("tts.stats.synthTime"), fmtMs(result.took)],
                [t("tts.stats.rtf"), fmtTimes(result.made / result.sampleRate, result.took)],
                [t("tts.stats.sampleRate"), `${result.sampleRate} Hz`],
              ].map(([k, v]) => (
                <VStack key={k} gap={2}>
                  <Text size={11} color="secondary">
                    {k}
                  </Text>
                  <Text size={14} weight="semibold">
                    {v}
                  </Text>
                </VStack>
              ))}
            </HStack>
          </VStack>
        </Card>
      )}
    </VStack>
  );
}
