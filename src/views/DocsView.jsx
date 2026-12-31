// 文档页（React 版）：双语结构化内容，模型表从 models.js 生成。
import { useMemo, useState } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Card } from "@astryxdesign/core/Card";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Link } from "@astryxdesign/core/Link";
import { TINYASR_MODELS } from "../engine/models.js";
import { useI18n } from "../i18n/I18nProvider.jsx";

/* ---------------- 双语内容 ---------------- */
const CONTENT = [
  {
    id: "intro",
    zh: {
      title: "这是什么",
      body: [
        "边缘语音实验室把两个端侧语音模型接进同一个纯前端页面：mili-tts（中文合成，24 kHz）与 tinyasr（75 种语言识别）。两者都以 WebAssembly 形式在浏览器里运行——没有后端、没有构建步骤、没有 npm 依赖的服务端，文字与音频一个字节都不上传。",
        "所有推理都在你自己的设备上完成：合成在 Worker 里跑 relaxed SIMD WASM；识别支持多线程（SharedArrayBuffer）与自动分段（Silero VAD）。",
      ],
    },
    en: {
      title: "What is this",
      body: [
        "Edge Speech Lab wires two on-device speech models into one pure-frontend page: mili-tts (Mandarin TTS, 24 kHz) and tinyasr (75-language ASR). Both run as WebAssembly in the browser — no backend, no server-side npm packages, and not a single byte of your text or audio leaves the machine.",
        "All inference happens locally: synthesis runs relaxed-SIMD WASM inside a worker; recognition supports multi-threading (SharedArrayBuffer) and automatic segmentation via Silero VAD.",
      ],
    },
  },
  {
    id: "quickstart",
    zh: {
      title: "快速开始",
      body: [
        "在线版：直接打开 GitHub Pages 站点。首次打开时 Service Worker 会补上跨源隔离并自动刷新一次，随后多线程识别照常可用。",
        "本地运行：npm install && npm run dev（Vite 开发服务器，自带 COOP/COEP 头）。生产构建 npm run build && npm run preview。",
        "模型：vendor（public/vendor）已内置中文识别模型与三个音色；其余语言模型按需从镜像下载并进入 Cache Storage，之后离线可用。",
      ],
    },
    en: {
      title: "Quick start",
      body: [
        "Online: open the GitHub Pages site. On first visit a Service Worker adds cross-origin isolation and reloads once; multi-threaded recognition then works as usual.",
        "Local: npm install && npm run dev (Vite dev server with COOP/COEP headers). For production: npm run build && npm run preview.",
        "Models: the Chinese ASR model and all three TTS voices ship inside public/vendor; other languages download on demand from mirrors and persist in Cache Storage for offline use.",
      ],
    },
  },
  {
    id: "tts-usage",
    zh: {
      title: "浏览器里用 mili-tts",
      body: [
        "引擎对象 TtsEngine 封装在 src/engine/engines.js：new TtsEngine() 会启动一个 module worker，下载 wasm（约 3.7 MB）+ yomi 前端（约 1.9 MB）+ 所选音色（约 5.1 MB）。",
        "await tts.init() 就绪后，调用 tts.speak({ text, voice, speed, pitch, seed, wantF0, onRead, onSentence })：onRead 拿到逐句读音（symbols/tones/pinyin），onSentence 拿到每句的 Float32Array 音频、逐字时长 durations 与音高 f0。",
        "只看不读用 tts.read(text)，返回句子结构。合成结果可用 util.js 的 wavBlob() 编码为 WAV 保存。",
      ],
    },
    en: {
      title: "Using mili-tts in the browser",
      body: [
        "The TtsEngine facade lives in src/engine/engines.js: new TtsEngine() spawns a module worker that downloads the wasm (~3.7 MB), the yomi G2P frontend (~1.9 MB) and the chosen voice (~5.1 MB).",
        "After await tts.init(), call tts.speak({ text, voice, speed, pitch, seed, wantF0, onRead, onSentence }): onRead receives per-sentence readings (symbols/tones/pinyin) and onSentence receives Float32Array audio, per-character durations, and f0.",
        "Use tts.read(text) to get sentence structure without audio; util.js wavBlob() encodes results to WAV.",
      ],
    },
  },
  {
    id: "asr-usage",
    zh: {
      title: "浏览器里用 tinyasr",
      body: [
        "AsrEngine 同样在 engines.js：init() 自动挑选 relaxed SIMD（或普通 SIMD）与多线程构建，装载 Silero VAD 与 tinypar 分段模型。",
        "await asr.ensureModel(\"zh.tzf\") 下载并装载某个识别模型（gzip 解包后传入 worker）。流式：startSession → pushAudio（16 kHz Float32）→ onEvents（partial/commit/eou）→ stopSession。整段：transcribe(audio, { file, lang, beam, onProgress })。",
        "语种判定用 LidEngine（tinylid）：detect(16 kHz 音频) 返回 top5 语言与置信度。导出：逐词时间戳可生成 TXT / SRT。",
      ],
    },
    en: {
      title: "Using tinyasr in the browser",
      body: [
        "AsrEngine is also in engines.js: init() auto-selects the relaxed-SIMD (or plain SIMD) and multi-threaded build, then loads Silero VAD and the tinypar segmenter.",
        "await asr.ensureModel(\"zh.tzf\") downloads and registers a recognition model (gunzipped before posting to the worker). Streaming: startSession → pushAudio (16 kHz Float32) → onEvents (partial/commit/eou) → stopSession. Whole-file: transcribe(audio, { file, lang, beam, onProgress }).",
        "Language ID uses LidEngine (tinylid): detect(16 kHz audio) returns top-5 languages with confidence. Word timestamps can be exported as TXT / SRT.",
      ],
    },
  },
  {
    id: "native",
    zh: {
      title: "原生（非浏览器）用法",
      body: [
        "mili-tts：Rust 前端 zh_frontend（cargo build --release）+ Python 包（克隆仓库后 pip install -e .）。CLI 是 mili-tts-zh，提供 speak / train / export-gguf / add-voice 等子命令，可直接从 checkpoint 合成 WAV。",
        "tinyasr：Rust 库，cargo build --release --features c-api 编译出 libtinyasr.a，C API 见 vendor/tinyasr/include/tinyasr.h 与 tinylid.h；也有官方 Web Demo。功能涵盖流式识别、Silero VAD、tinylid 语种识别、tinypar 自动分段与上下文偏置。",
        "浏览器版本是官方 Web 演示的等价封装；需要更低的延迟或批处理管线时，用原生形态。",
      ],
    },
    en: {
      title: "Native (non-browser) usage",
      body: [
        "mili-tts: a Rust frontend (cargo build --release in zh_frontend) plus a Python package (pip install -e . after cloning). The mili-tts-zh CLI offers speak / train / export-gguf / add-voice subcommands and synthesizes WAV directly from checkpoints.",
        "tinyasr: a Rust library — cargo build --release --features c-api produces libtinyasr.a; C API in vendor/tinyasr/include/tinyasr.h and tinylid.h; there is also an official web demo. Features: streaming, Silero VAD, tinylid language ID, tinypar paragraphing, and context biasing.",
        "The web version wraps the official demos; reach for the native forms when you need lower latency or batch pipelines.",
      ],
    },
  },
  {
    id: "scenarios",
    zh: {
      title: "适用场景",
      body: [
        "mili-tts：中文配音、通知播报、有声内容生成；需要逐字发音细节（拼音/时长/音高）的教学或可视化场景；对隐私敏感、不能上云的语音提示；基于 AISHELL-3 base 训练自己的音色（add-voice）。",
        "tinyasr：会议/访谈转写、语音输入、字幕草稿（自动标点 + 词级时间戳 + tinypar 段落切分）；75 种语言与书写变体，多语种输入不确定时配合 tinylid 自动判语种；术语偏置（人名、产品名）用上下文偏置提高准确率。",
        "闭环评测：把两个模型接起来量化整条链路的字错误率（CER），适合回归测试与参数（语速/音高/beam）扫描。",
        "不适合：云端大模型的超强韵律与情感控制、方言与中英混说、说话人分离；浏览器版本不适合超长音频批处理（内存与首包延迟）。",
      ],
    },
    en: {
      title: "When to use it",
      body: [
        "mili-tts: Mandarin voice-over, notifications, audio articles; teaching or visualization that needs per-character phonetics (pinyin/duration/pitch); privacy-sensitive prompts that cannot go to the cloud; training your own voice from the AISHELL-3 base (add-voice).",
        "tinyasr: meeting/interview transcription, voice input, subtitle drafts (auto punctuation + word timestamps + tinypar paragraphs); 75 languages and script variants with tinylid auto detection; context biasing for names and jargon.",
        "Loop evaluation: connects both models and quantifies the end-to-end character error rate (CER) — handy for regression tests and sweeping parameters (speed/pitch/beam).",
        "Not a fit for: cloud-model prosody and emotion control, mixed Mandarin-English or dialect speech, speaker diarization; the browser build is not for very long batch jobs (memory and first-audio latency).",
      ],
    },
  },
  {
    id: "pros-cons",
    zh: {
      title: "优缺点",
      body: [
        "优点：全本地、零上传、可离线；模型小（TTS 音色 5.1 MB + yomi 1.9 MB，ASR 每模型 30–38 MB）且下载后进缓存；mili-tts 暴露拼音/时长/音高等中间量，可视化友好，单核即可约 30× 实时合成；tinyasr 覆盖 75 种语言、带流式、VAD、词级时间戳与自动标点，WASM 4 线程约 90× 实时（上游 M5 Pro 实测）；两者许可都是 Apache-2.0，可商用。",
        "局限：mili-tts 只支持中文普通话，韵律自然度不及云端大模型，r2 前音色偶有低频蜂音（上游已知问题）；tinyasr 对绕口令/高度重复文本错误率高（本机实测 CER 约 21.7%），会把数字写成阿拉伯数字（页面提供忽略开关）；识别依赖 16 kHz 近讲音频；首次模型下载是最大延迟来源；英文模型 FLEURS WER 7.8、中文 CER 约 9.2，与云端大模型仍有差距。",
      ],
    },
    en: {
      title: "Pros and cons",
      body: [
        "Pros: fully local, zero upload, works offline; small models (TTS voice 5.1 MB + yomi 1.9 MB, ASR 30–38 MB per model) cached after first load; mili-tts exposes pinyin/duration/f0 for rich visualization and synthesizes ~30× real-time on one core; tinyasr covers 75 languages with streaming, VAD, word timestamps and auto punctuation, ~90× real-time in WASM with 4 threads (upstream, M5 Pro); both are Apache-2.0, commercial use allowed.",
        "Limits: mili-tts is Mandarin-only and less natural than cloud TTS; a residual low-frequency buzz on some utterances is a known upstream issue (pre-r2). tinyasr struggles with tongue twisters / heavy repetition (measured CER ≈ 21.7% here) and writes numbers as digits (the UI has an ignore toggle); accuracy depends on 16 kHz near-field audio; the first model download dominates latency; English FLEURS WER 7.8 / Chinese CER ~9.2 still trails cloud models.",
      ],
    },
  },
  {
    id: "benchmarks",
    zh: {
      title: "本机基准",
      body: [
        "测试环境：Windows 11，Chrome，relaxed SIMD + 4 线程（本机 8 逻辑核）。单句「你好，欢迎使用边缘语音实验室。」（3.3 s 音频）：合成 123 ms（约 26.8× 实时），识别 343 ms（约 9.6× 实时）。",
        "闭环 CER（忽略数字写法差异）：日常句 3.6%、多音字 0.9%、重复与绕口令 21.7%。这些数字来自项目内置的闭环评测页，你可以在自己的设备上点「开始评测」复现。",
      ],
    },
    en: {
      title: "Benchmarks (this machine)",
      body: [
        "Environment: Windows 11, Chrome, relaxed SIMD + 4 threads (8 logical cores). One sentence, 3.3 s of audio: synthesis 123 ms (≈26.8× real-time), recognition 343 ms (≈9.6× real-time).",
        "Loop CER (ignoring digit spellings): everyday 3.6%, polyphones 0.9%, repetition & tongue twisters 21.7%. These come from the built-in evaluation page — press Run on your own device to reproduce.",
      ],
    },
  },
  {
    id: "engineering",
    zh: {
      title: "工程要点",
      body: [
        "跨源隔离：SharedArrayBuffer 需要 COOP: same-origin 与 COEP: require-corp。Vite 开发/预览服务器已带头；GitHub Pages 无法自定义响应头，页面内的 Service Worker（public/sw.js）会在首次访问时补头并刷新。",
        "模型下载：本地 vendor 优先，失败自动回退到 jsDelivr / gh-proxy / hf-mirror 镜像；全部进 Cache Storage，二次访问零下载。",
        "Worker：合成与识别都在 module worker 里跑，主线程只做 UI 与可视化；多线程 helper 用 asr-helper.js 在共享内存上并行。",
      ],
    },
    en: {
      title: "Engineering notes",
      body: [
        "Cross-origin isolation: SharedArrayBuffer needs COOP: same-origin and COEP: require-corp. The Vite dev/preview servers send both; GitHub Pages cannot set headers, so a Service Worker (public/sw.js) adds them on first visit and reloads once.",
        "Model downloads: local vendor first, then automatic fallback to jsDelivr / gh-proxy / hf-mirror mirrors; everything lands in Cache Storage so later visits need zero downloads.",
        "Workers: synthesis and recognition run in module workers — the main thread only renders UI; the multi-thread helper (asr-helper.js) parallelizes over shared memory.",
      ],
    },
  },
  {
    id: "license",
    zh: {
      title: "许可与合规",
      body: [
        "本项目代码 Apache-2.0。mili-tts 与 tinyasr 均为 Apache-2.0（vendor/ 内附 LICENSE 与 NOTICE；mili-tts 的 NOTICE 还列出了 chibi-tts 等上游）。模型权重随上游分发条款一起提供，商用前请核对各自仓库的许可说明。",
      ],
    },
    en: {
      title: "License & compliance",
      body: [
        "This project's code is Apache-2.0. mili-tts and tinyasr are both Apache-2.0 (LICENSE and NOTICE included under vendor/; mili-tts's NOTICE also credits upstreams such as chibi-tts). Model weights follow their upstream terms — check the respective repositories before commercial use.",
      ],
    },
  },
  {
    id: "faq",
    zh: {
      title: "常见问题",
      body: [
        "为什么第一次要刷新一次？GitHub Pages 不返回 COOP/COEP 头，Service Worker 先注册、补头并刷新，之后才有 SharedArrayBuffer。",
        "识别没声音？检查麦克风设备与系统静音；页面会在 2.5 秒后提示零输入。",
        "绕口令为什么错这么多？高度重复的拼音序列是 CTC 模型的固有弱点，模型会collapse重复帧。",
        "能离线吗？可以。模型进 Cache Storage 后断网也能跑（Service Worker 会缓存页面与资产）。",
      ],
    },
    en: {
      title: "FAQ",
      body: [
        "Why does the page reload once on first visit? GitHub Pages cannot send COOP/COEP headers; the Service Worker registers, adds them, and reloads so SharedArrayBuffer becomes available.",
        "No sound from recognition? Check the input device and system mute; the page warns after 2.5 s of silence.",
        "Why so many errors on tongue twisters? Highly repetitive pinyin sequences are a known CTC weakness — the model collapses repeated frames.",
        "Does it work offline? Yes. Once models are in Cache Storage everything runs offline (the Service Worker also caches the app shell).",
      ],
    },
  },
];

function Section({ section }) {
  const { lang } = useI18n();
  const c = section[lang] ?? section.en;
  return (
    <Card>
      <VStack gap={8}>
        <Heading level={3}>{c.title}</Heading>
        {c.body.map((p, i) => (
          <Text key={i} size={13} style={{ lineHeight: 1.8 }}>
            {p}
          </Text>
        ))}
      </VStack>
    </Card>
  );
}

function ModelTable() {
  const { t } = useI18n();
  return (
    <Card>
      <VStack gap={8}>
        <Heading level={3}>tinyasr models · {TINYASR_MODELS.length}</Heading>
        <div className="evl-table-wrap" style={{ maxHeight: 420, overflowY: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr>
                {["file", "langs", "MB", "status"].map((h) => (
                  <th key={h} style={{ textAlign: "start", padding: "6px 8px", borderBottom: "1px solid rgba(127,127,127,.3)", position: "sticky", top: 0, background: "var(--color-background-surface, #fff)" }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TINYASR_MODELS.map((m) => (
                <tr key={m.file}>
                  <td style={{ padding: "5px 8px", borderBottom: "1px solid rgba(127,127,127,.1)", fontFamily: "ui-monospace, monospace" }}>{m.file}</td>
                  <td style={{ padding: "5px 8px", borderBottom: "1px solid rgba(127,127,127,.1)", color: "var(--color-text-secondary, #777)" }}>{m.name}</td>
                  <td style={{ padding: "5px 8px", borderBottom: "1px solid rgba(127,127,127,.1)" }}>{m.mb}</td>
                  <td style={{ padding: "5px 8px", borderBottom: "1px solid rgba(127,127,127,.1)" }}>
                    {m.local ? t("common.builtIn") : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </VStack>
    </Card>
  );
}

export function DocsView() {
  const { t, lang, change } = useI18n();
  const toc = useMemo(() => CONTENT.map((s) => ({ id: s.id, title: (s[lang] ?? s.en).title })), [lang]);

  return (
    <VStack gap={16}>
      <HStack gap={12} alignItems="center" wrap="wrap">
        <Heading level={2}>{t("docs.title")}</Heading>
        <SegmentedControl value={lang} onChange={change} size="sm">
          <SegmentedControlItem value="zh" label="中文" />
          <SegmentedControlItem value="en" label="English" />
        </SegmentedControl>
        <Link href="https://github.com/liudonghua123/edge-speech-lab#readme" target="_blank">
          README →
        </Link>
      </HStack>

      {/* 移动端：横向滚动的章节胶囊条 */}
      <nav className="evl-toc-mobile" aria-label={t("docs.title")}>
        {toc.map((s) => (
          <a
            key={s.id}
            href={`#${s.id}`}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(`doc-${s.id}`)?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            {s.title}
          </a>
        ))}
      </nav>

      <HStack gap={16} alignItems="flex-start">
        <Card className="evl-toc-desktop" style={{ width: 200, position: "sticky", top: 70 }}>
          <VStack gap={4}>
            {toc.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(`doc-${s.id}`)?.scrollIntoView({ behavior: "smooth" });
                }}
                style={{ fontSize: 13, color: "var(--color-text-secondary, #777)", textDecoration: "none" }}
              >
                {s.title}
              </a>
            ))}
          </VStack>
        </Card>
        <VStack gap={12} style={{ flex: 1, minWidth: 0 }}>
          {CONTENT.map((s) => (
            <div key={s.id} id={`doc-${s.id}`}>
              <Section section={s} />
            </div>
          ))}
          <ModelTable />
        </VStack>
      </HStack>
    </VStack>
  );
}
