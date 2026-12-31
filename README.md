# Edge Speech Lab

**Chinese speech synthesis and multilingual speech recognition, running entirely in your browser — no backend, no uploads, no API keys.**

[简体中文文档 →](README.zh-CN.md)

Edge Speech Lab wires two state-of-the-art on-device speech models into a single React application:

- **[mili-tts](https://github.com/kevinzhow/mili-tts)** — Chinese text → 24 kHz speech. One voice weighs 5.1 MB. It also exposes per-character pinyin (with tone sandhi applied), per-character durations ("grains"), and an f0 pitch curve, which makes it uniquely suited for karaoke-style visualizations.
- **[tinyasr](https://github.com/dkaraush/tinyasr)** — speech → text in 75 languages (94 language/script variants across 37 downloadable models). Each model is 30–38 MB, with Silero VAD for voice activity detection, tinypar for automatic paragraphing, and tinylid for language identification.

Both run as WebAssembly inside Web Workers. Text and audio never leave your device.

## Live demo

**[https://liudonghua123.github.io/edge-speech-lab/](https://liudonghua123.github.io/edge-speech-lab/)** — no installation needed.

GitHub Pages cannot set custom response headers, so on first visit a Service Worker (`public/sw.js`) adds cross-origin isolation (COOP/COEP) and reloads once; multi-threaded recognition then works as usual.

## Features

### 🎙 Speech Synthesis (mili-tts)

- Type Chinese text, pick a voice (苏晴 Suqing / 陆川 Luchuan / 林溪 Linxi), tune speed, pitch and seed.
- Live visualizations: waveform, f0 pitch curve, per-character duration "grains" with pinyin karaoke.
- A [Remotion](https://www.remotion.dev/) player renders the synthesis as a video-style composition — waveform, pitch track, progress line and karaoke captions.
- One-click WAV export; synthesis stats (real-time factor, elapsed time).

### 📝 Recognition (tinyasr)

- Stream from your microphone (real-time partials, end-of-turn detection) or transcribe an audio/video file.
- Automatic language identification via tinylid — it listens for a few seconds, then picks the model's best language (with confidence thresholds).
- Word-level timestamps: click any word to replay that moment.
- Context biasing: supply a title/description and names in it get recognized more accurately.
- Export TXT, SRT or WAV.

### 🔁 Loop Evaluation

- A built-in round-trip benchmark: each test sentence is synthesized by mili-tts, resampled to 16 kHz, recognized by tinyasr, then aligned against the original text to compute Character Error Rate (CER).
- Three preset sets (everyday sentences / polyphone drills / tongue-twisters) plus custom text.
- Per-sentence diff view (insertions/deletions highlighted), aggregate bar chart, CSV export.
- Both engines report their real-time factors side by side.

### 🧭 And everything else

- **i18n** — the whole UI is bilingual (English / 简体中文), switchable at runtime.
- **Theme** — light / dark / follow-system, powered by [Astryx](https://astryx.design/) design tokens.
- **Guided tour** — a [driver.js](https://driverjs.com/) walkthrough of every panel, localized in both languages.
- **Offline** — once models are in Cache Storage, everything runs offline; the Service Worker also caches the app shell.
- **Privacy** — no analytics, no network calls beyond model downloads, everything computes on-device.

## Architecture

```
index.html                 Vite entry, mounts React
public/
  engine/asr-helper.js     Helper threads for the multi-threaded tinyasr build
  vendor/                  Engine assets (wasm, glue, models) — served as-is
  sw.js                    Service Worker: adds COOP/COEP on static hosting
src/
  main.jsx                 Entry: syncs lang/theme before first paint
  views/
    App.jsx                Shell: TopNav, theme & language switchers, routing
    LabProvider.jsx        Global context: engine singletons, hash routing
    OverviewView.jsx       Landing page, engine cards, environment badges
    TtsView.jsx            Synthesis workbench + Remotion player toggle
    AsrView.jsx            Recognition workbench (stream / file / LID)
    LoopView.jsx           Round-trip CER benchmark
    DocsView.jsx           Bilingual in-app documentation
    tour.js                driver.js steps (i18n)
  components/
    SpeechComposition.jsx  Remotion composition: waveform + f0 + karaoke
  engine/
    engines.js             Main-thread facades: workers, downloads, promises
    tts-worker.js          mili-tts worker (wasm-bindgen module + GGUF voices)
    asr-engine.js          tinyasr wasm loader (single- / multi-threaded)
    asr-worker.js          Recognition worker (session / file modes)
    lid-worker.js          tinylid language-ID worker
    models.js              Model catalog + mirror fallback chain
    reading.js             Reading → "character + pinyin + frame range" alignment
    util.js                Fetch/gzip/WAV/resample/edit-distance helpers
  i18n/                    ~200-key en/zh dictionary + provider
  theme/                   Astryx Theme wrapper (light/dark/system)
```

**Model download strategy**: local `vendor/` first, then automatic fallback through jsDelivr → gh-proxy → hf-mirror (for networks where GitHub/HuggingFace are unreachable). Every download lands in Cache Storage; after the first visit the app is fully offline-capable. `.gz` responses are decompressed manually since static hosts don't set `Content-Encoding`.

**Cross-origin isolation**: multi-threaded WASM needs `SharedArrayBuffer`, which needs COOP/COEP. Vite dev/preview servers send the headers; GitHub Pages can't, so the Service Worker re-serves responses with the headers added and reloads the page once.

## Development

```bash
npm install
npm run dev        # http://localhost:5173, COOP/COEP headers included
npm run build      # production build → dist/
npm run preview    # serve dist/ with correct headers
npm run assets:verify   # verify vendor/ sizes & hashes
```

Requirements: Node ≥ 20. No other native dependencies.

### Project layout notes

- The engine layer (`src/engine/`) is framework-agnostic plain JS — it has no React dependency and can be reused in any host page.
- Workers are bundled by Vite via `new Worker(new URL("./x.js", import.meta.url), { type: "module" })` (literal form required for static analysis). `asr-helper.js` is spawned dynamically at runtime via a message-passed URL, so it lives in `public/engine/`.
- The UI uses [Astryx](https://astryx.design/) (Meta's StyleX-based design system) for components and theming; [Remotion Player](https://www.remotion.dev/docs/player) for the synthesis video; [driver.js](https://driverjs.com/) for the tour.

## Benchmark

Single run on Windows / Chromium, Intel Xeon Platinum 8558P, relaxed SIMD, cross-origin isolated, 4 threads. Voice: Suqing; recognition: `zh.tzf`, `zh-Hans`, beam 4.

| Test set | Sentences | Chars | Errors | CER | TTS RTF↓ | ASR RTF↓ |
|---|---|---|---|---|---|---|
| Everyday | 8 | 110 | 4 | 3.64% | 26.7× | 10.4× |
| Polyphone | 8 | 111 | 1 | 0.90% | 26.6× | 10.9× |
| Tongue-twisters | 6 | 92 | 20 | 21.74% | 24.2× | 12.1× |

The 4 errors in "everyday" are all digit conventions (tinyasr writes 「六点」 as "6点"), not misrecognitions; the tongue-twister errors are real. Clips are ~3 s each, so fixed startup costs dominate and the real-time factors are far below the official long-form benchmarks.

## Contributing

Issues and PRs are welcome.

- Keep the engine layer framework-agnostic; UI changes should stay within `src/views/`, `src/components/` and `src/i18n/`.
- New i18n keys go in `src/i18n/dict.js` (English is the fallback base; every key should have both languages).
- Model catalog changes belong in `src/engine/models.js` and should be verified with `npm run assets:verify`.
- Please run `npm run build` before submitting to ensure the production bundle compiles.

## License

- This project's code: Apache-2.0 (see [LICENSE](LICENSE)). The worker/loader logic references the two projects' official demos; attribution is noted in file headers.
- mili-tts and tinyasr code and models: Apache-2.0 (LICENSE and NOTICE included under `vendor/`; mili-tts's NOTICE also credits upstreams such as chibi-tts, jieba-rs, pinyin-data and OpenCC). Silero VAD: MIT. tinyasr's training data (YODAS v3): CC BY 3.0.
- For commercial use, check each repository's LICENSE/NOTICE. Voice cloning must follow mili-tts's `add-voice` license whitelist and obtain consent from the person whose voice is cloned.
