// 闭环评测（React 版）：TTS 合成 → 16 kHz 重采样 → ASR 识别 → CER 对齐。
import { useEffect, useMemo, useRef, useState } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Card } from "@astryxdesign/core/Card";
import { Button } from "@astryxdesign/core/Button";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Slider } from "@astryxdesign/core/Slider";
import { Switch } from "@astryxdesign/core/Switch";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Badge } from "@astryxdesign/core/Badge";
import { TINYASR_MODELS, langLabel } from "../engine/models.js";
import { align, fmtMs, fmtTimes, normalizeText, to16k, wavBlob } from "../engine/util.js";
import { useI18n } from "../i18n/I18nProvider.jsx";
import { useLab } from "./LabProvider.jsx";

const NUMERAL = /[\d一二三四五六七八九十百千万亿零两〇]/;

export const SETS = {
  everyday: [
    "你好，欢迎使用中文语音合成。",
    "今天天气不错，我们去公园走走吧。",
    "请在会议开始前把材料发到群里。",
    "这家餐厅的招牌菜是红烧肉和清蒸鱼。",
    "地铁三号线明天早上六点开始运营。",
    "帮我把空调温度调到二十六度。",
    "孩子的家长会改到下周三下午。",
    "谢谢你的帮助，问题已经解决了。",
  ],
  polyphone: [
    "一行人去中国银行，行长出来迎接。",
    "吉他弹得真好，掌声响了很久。",
    "重要的事情说三遍：不要，不要，不要。",
    "他重新开始工作，我们在朝阳公园重逢。",
    "这个模型的重量只有五兆，却能读出四声。",
    "会计说这笔账要重新核算一遍。",
    "船长说船长的女儿今天过生日。",
    "天气转凉了，记得把窗户关上。",
  ],
  hard: [
    "红凤凰，粉凤凰，红粉凤凰，花凤凰。",
    "四是四，十是十，十四是十四，四十是四十。",
    "妈妈骑马，马慢，妈妈骂马。",
    "吃葡萄不吐葡萄皮，不吃葡萄倒吐葡萄皮。",
    "门口有四辆四轮大马车，你爱拉哪两辆拉哪两辆。",
    "黑化肥发灰会挥发，灰化肥挥发会发黑。",
  ],
};

const wordsToText = (words) =>
  words
    .filter((w) => w.text !== "\n" && w.text !== "\n\n")
    .map((w, i) => (i && !w.join ? " " : "") + w.text)
    .join("");

function DiffText({ ops }) {
  return (
    <>
      {ops.map((op, i) => {
        if (op.op === "=") return <span key={i}>{op.ref}</span>;
        if (op.op === "+") return (
          <ins className="evl-ins" key={i}>
            {op.hyp}
          </ins>
        );
        return op.hyp === undefined ? (
          <del className="evl-del" key={i}>
            {op.ref}
          </del>
        ) : (
          <span key={i}>
            <del className="evl-del">{op.ref}</del>
            <ins className="evl-ins">{op.hyp}</ins>
          </span>
        );
      })}
    </>
  );
}

export function LoopView() {
  const { t } = useI18n();
  const { lab, loopPreset } = useLab();
  const tts = lab.getTts();
  const asr = lab.getAsr();

  const [setKey, setSetKey] = useState("everyday");
  const [custom, setCustom] = useState("");
  const [modelIndex, setModelIndex] = useState("0");
  const [lang, setLang] = useState(TINYASR_MODELS[0].langs[0]);
  const [voice, setVoice] = useState("0");
  const [speed, setSpeed] = useState(1);
  const [pitch, setPitch] = useState(0);
  const [ignoreNumbers, setIgnoreNumbers] = useState(true);
  const [keep, setKeep] = useState(false);
  const [rows, setRows] = useState([]);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState({ text: "", level: "" });

  const stopRef = useRef(false);
  const model = TINYASR_MODELS[Number(modelIndex)];

  useEffect(() => {
    if (loopPreset?.text) {
      setSetKey("custom");
      setCustom(loopPreset.text);
    }
  }, [loopPreset]);

  useEffect(() => {
    if (!TINYASR_MODELS[Number(modelIndex)].langs.includes(lang)) {
      setLang(TINYASR_MODELS[Number(modelIndex)].langs[0]);
    }
  }, [modelIndex]);

  const lines = useMemo(() => {
    if (setKey === "custom") return custom.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    return SETS[setKey];
  }, [setKey, custom]);

  const summary = useMemo(() => {
    const done = rows.filter((r) => r.hyp);
    if (!done.length) return null;
    const chars = done.reduce((sum, r) => sum + r.chars, 0);
    const errors = done.reduce((sum, r) => sum + r.errors, 0);
    const audioSec = done.reduce((sum, r) => sum + r.seconds, 0);
    const synthMs = done.reduce((sum, r) => sum + r.synthMs, 0);
    const asrMs = done.reduce((sum, r) => sum + r.asrMs, 0);
    return {
      done: done.length,
      total: rows.length,
      chars,
      errors,
      cer: chars ? errors / chars : 0,
      numeric: done.filter((r) => r.numberMismatch).length,
      synth: fmtTimes(audioSec, synthMs),
      asr: fmtTimes(audioSec, asrMs),
      audio: audioSec.toFixed(1),
      maxBar: Math.max(0.1, ...done.map((r) => (r.chars ? r.errors / r.chars : 0))),
    };
  }, [rows]);

  const run = async () => {
    if (running) return;
    if (!lines.length) return setStatus({ text: t("loop.empty"), level: "error" });
    setRunning(true);
    stopRef.current = false;
    setRows(lines.map((text) => ({ ref: text, hyp: "", errors: 0, chars: 0, synthMs: 0, asrMs: 0, seconds: 0, ops: [], url: null })));
    setStatus({ text: t("common.loading"), level: "busy" });
    const model = TINYASR_MODELS[Number(modelIndex)];
    try {
      await tts.init();
      await asr.init();
      await asr.ensureModel(model.file);
      for (const [index, text] of lines.entries()) {
        if (stopRef.current) break;
        setStatus({ text: t("loop.running", { i: index + 1, n: lines.length }), level: "busy" });
        const speech = await tts.speak({
          text,
          voice: Number(voice),
          speed,
          pitch,
          wantF0: false,
        });
        const url = keep ? URL.createObjectURL(wavBlob(speech.audio, speech.sampleRate)) : null;
        setStatus({ text: t("loop.recognizing", { i: index + 1, n: lines.length }), level: "busy" });
        const audio16 = await to16k(speech.audio, speech.sampleRate);
        const words = [];
        const result = await asr.transcribe(audio16, {
          file: model.file,
          lang,
          beam: 1,
          onEvents: (events) => {
            for (const e of events) if (e.type === "commit" || e.type === "replace") words.push(...e.words);
          },
        });
        const hyp = wordsToText(words);
        const clean = (s) => {
          const chars = [...normalizeText(s)];
          return ignoreNumbers ? chars.filter((c) => !NUMERAL.test(c)) : chars;
        };
        const refNorm = clean(text);
        const hypNorm = clean(hyp);
        const { distance, ops } = align(refNorm, hypNorm);
        setRows((prev) => {
          const next = [...prev];
          next[index] = {
            ref: text,
            hyp,
            errors: distance,
            chars: refNorm.length,
            ops,
            numberMismatch: /\d/.test(normalizeText(hyp)) && !/\d/.test(normalizeText(text)),
            synthMs: speech.took,
            asrMs: result.ms,
            seconds: speech.made / speech.sampleRate,
            url,
          };
          return next;
        });
      }
      setStatus({ text: stopRef.current ? t("loop.stopped") : t("loop.done"), level: "ok" });
    } catch (error) {
      setStatus({ text: `${t("common.error")}: ${error.message}`, level: "error" });
    } finally {
      setRunning(false);
    }
  };

  const exportCsv = () => {
    const head = "index,reference,hypothesis,chars,errors,cer,synth_ms,asr_ms,audio_s";
    const body = rows
      .filter((r) => r.hyp)
      .map((r, i) =>
        [
          i + 1,
          `"${r.ref.replace(/"/g, '""')}"`,
          `"${r.hyp.replace(/"/g, '""')}"`,
          r.chars,
          r.errors,
          r.chars ? (r.errors / r.chars).toFixed(4) : "",
          Math.round(r.synthMs),
          Math.round(r.asrMs),
          r.seconds.toFixed(2),
        ].join(","),
      )
      .join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`\ufeff${head}\n${body}\n`], { type: "text/csv;charset=utf-8" }));
    a.download = "loop-eval.csv";
    a.click();
  };

  return (
    <VStack gap={16}>
      <VStack gap={4}>
        <Heading level={2}>{t("loop.title")}</Heading>
        <Text color="secondary" size={13}>
          {t("loop.desc")}
        </Text>
      </VStack>

      <Card>
        <VStack gap={12}>
          <HStack gap={12} wrap="wrap" alignItems="center">
            <VStack gap={4}>
              <Text size={12} color="secondary">
                {t("loop.set")}
              </Text>
              <SegmentedControl value={setKey} onChange={setSetKey} size="sm">
                <SegmentedControlItem value="everyday">{t("loop.set.everyday")}</SegmentedControlItem>
                <SegmentedControlItem value="polyphone">{t("loop.set.polyphone")}</SegmentedControlItem>
                <SegmentedControlItem value="hard">{t("loop.set.hard")}</SegmentedControlItem>
                <SegmentedControlItem value="custom">{t("loop.set.custom")}</SegmentedControlItem>
              </SegmentedControl>
            </VStack>
            <VStack gap={4}>
              <Text size={12} color="secondary">
                {t("loop.model")}
              </Text>
              <select
                value={modelIndex}
                onChange={(e) => setModelIndex(e.target.value)}
                style={{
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
            </VStack>
            <VStack gap={4}>
              <Text size={12} color="secondary">
                {t("loop.lang")}
              </Text>
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                style={{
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
            </VStack>
            <VStack gap={4}>
              <Text size={12} color="secondary">
                {t("loop.voice")}
              </Text>
              <SegmentedControl value={voice} onChange={setVoice} size="sm">
                <SegmentedControlItem value="0">苏晴</SegmentedControlItem>
                <SegmentedControlItem value="1">陆川</SegmentedControlItem>
                <SegmentedControlItem value="2">林溪</SegmentedControlItem>
              </SegmentedControl>
            </VStack>
            <div style={{ minWidth: 150 }}>
              <Slider label={t("loop.speed")} min={0.6} max={1.6} step={0.1} value={speed} onChange={setSpeed} />
              <Text size={11} color="secondary">
                {speed.toFixed(1)}×
              </Text>
            </div>
            <div style={{ minWidth: 150 }}>
              <Slider label={t("loop.pitch")} min={-6} max={6} step={1} value={pitch} onChange={setPitch} />
              <Text size={11} color="secondary">
                {pitch ? (pitch > 0 ? `+${pitch}` : `${pitch}`) : t("tts.pitchOriginal")}
              </Text>
            </div>
          </HStack>
          {setKey === "custom" && (
            <TextArea
              label={t("loop.set.custom")}
              value={custom}
              onChange={setCustom}
              placeholder={t("loop.customPlaceholder")}
              rows={4}
            />
          )}
          <HStack gap={16} wrap="wrap">
            <Switch label={t("loop.ignoreNumbers")} isSelected={ignoreNumbers} onChange={setIgnoreNumbers} />
            <Switch label={t("loop.keep")} isSelected={keep} onChange={setKeep} />
          </HStack>
          <HStack gap={8}>
            <Button variant="primary" label={t("loop.run")} disabled={running} onClick={run}>
              {t("loop.run")}
            </Button>
            <Button
              variant="secondary"
              label={t("common.stop")}
              disabled={!running}
              onClick={() => {
                stopRef.current = true;
              }}
            >
              {t("common.stop")}
            </Button>
            <Button variant="ghost" label={t("loop.exportCsv")} disabled={!summary} onClick={exportCsv}>
              {t("loop.exportCsv")}
            </Button>
          </HStack>
          {status.text && (
            <div className="evl-status" data-level={status.level}>
              {status.text}
            </div>
          )}
        </VStack>
      </Card>

      {summary && (
        <Card>
          <HStack gap={20} wrap="wrap">
            {[
              [t("loop.summary.sentences"), `${summary.done} / ${summary.total}`],
              [t("loop.summary.chars"), String(summary.chars)],
              [t("loop.summary.errors"), String(summary.errors)],
              [t("loop.summary.cer"), `${(summary.cer * 100).toFixed(2)}%`],
              [t("loop.summary.numeric"), `${summary.numeric}`],
              [t("loop.summary.synth"), summary.synth],
              [t("loop.summary.asr"), summary.asr],
              [t("loop.summary.audio"), `${summary.audio} s`],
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
          <div className="evl-bars" style={{ marginTop: 12 }}>
            {rows
              .filter((r) => r.hyp)
              .map((r, i) => {
                const value = r.chars ? r.errors / r.chars : 0;
                return (
                  <div key={i} className="evl-bar-row">
                    <span>#{i + 1}</span>
                    <div className="evl-bar-track">
                      <div
                        className={`evl-bar-fill${value ? "" : " zero"}`}
                        style={{ width: `${Math.round((value / summary.maxBar) * 100)}%` }}
                      />
                    </div>
                    <span>{(value * 100).toFixed(1)}%</span>
                  </div>
                );
              })}
          </div>
        </Card>
      )}

      {rows.length > 0 && (
        <Card>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr>
                  {["#", t("loop.col.ref"), t("loop.col.hyp"), t("loop.col.errors"), t("loop.col.cer"), t("loop.col.synthMs"), t("loop.col.asrMs"), t("loop.col.audio")].map((h) => (
                    <th key={h} style={{ textAlign: "start", padding: "8px 10px", borderBottom: "1px solid rgba(127,127,127,.3)" }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => {
                  const cer = row.chars ? row.errors / row.chars : 0;
                  return (
                    <tr key={i}>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid rgba(127,127,127,.12)" }}>{i + 1}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid rgba(127,127,127,.12)" }}>{row.ref}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid rgba(127,127,127,.12)" }}>
                        {row.hyp ? (
                          <>
                            <DiffText ops={row.ops} />
                            {row.numberMismatch && (
                              <Badge color="gray" shape="circle" style={{ marginInlineStart: 6 }}>
                                {t("loop.numbersNote")}
                              </Badge>
                            )}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid rgba(127,127,127,.12)" }}>{row.errors || "—"}</td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid rgba(127,127,127,.12)" }}>
                        {row.chars ? `${(cer * 100).toFixed(1)}%` : "—"}
                      </td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid rgba(127,127,127,.12)" }}>
                        {row.synthMs ? fmtMs(row.synthMs) : "—"}
                      </td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid rgba(127,127,127,.12)" }}>
                        {row.asrMs ? fmtMs(row.asrMs) : "—"}
                      </td>
                      <td style={{ padding: "8px 10px", borderBottom: "1px solid rgba(127,127,127,.12)" }}>
                        {row.url ? <audio controls preload="none" src={row.url} style={{ height: 30 }} /> : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </VStack>
  );
}
