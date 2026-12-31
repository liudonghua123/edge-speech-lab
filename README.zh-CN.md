# 边缘语音实验室（Edge Speech Lab）

**中文语音合成 + 多语种语音识别，全部在你的浏览器里运行 —— 无后端、零上传、无需 API 密钥。**

[English documentation →](README.md)

边缘语音实验室把两个端侧语音模型接进同一个 React 应用：

- **[mili-tts](https://github.com/kevinzhow/mili-tts)** —— 中文文本 → 24 kHz 语音，一个音色仅 5.1 MB。它还输出逐字拼音（含变调后的声调）、每个字的时长「米粒」和 f0 音高曲线，天然适合卡拉 OK 式可视化。
- **[tinyasr](https://github.com/dkaraush/tinyasr)** —— 语音 → 文字，支持 75 种语言（37 个可下载模型，94 种语言与书写变体），每个模型 30–38 MB，内置 Silero VAD（语音活动检测）、tinypar（自动分段）与 tinylid（语种识别）。

两者都以 WebAssembly 形式跑在 Web Worker 里。文字和音频一个字节都不离开你的设备。

## 在线演示

**[https://liudonghua123.github.io/edge-speech-lab/](https://liudonghua123.github.io/edge-speech-lab/)** —— 无需安装。

GitHub Pages 无法自定义响应头，首次打开时页面内的 Service Worker（`public/sw.js`）会补上跨源隔离（COOP/COEP）并自动刷新一次，之后多线程识别照常可用。

## 功能

### 🎙 语音合成（mili-tts）

- 输入中文文本，选音色（苏晴 / 陆川 / 林溪），调节语速、音高、随机种子。
- 实时可视化：波形、f0 音高曲线、逐字时长「米粒」+ 拼音卡拉 OK。
- [Remotion](https://www.remotion.dev/) 播放器可把合成结果渲染成视频式组合 —— 波形、音高轨迹、进度线与卡拉 OK 字幕。
- 一键导出 WAV；显示合成统计（实时倍数、耗时）。

### 📝 语音识别（tinyasr）

- 麦克风流式识别（实时出字、句末自动判定），或拖入音频/视频文件转写。
- tinylid 自动判语种 —— 先听几秒钟，按置信度阈值自动挑模型里最合适的语言。
- 词级时间戳：点任意词即可回放那一瞬间。
- 上下文偏置：提供标题/简介，里面的专有名词更容易被写对。
- 导出 TXT、SRT 或 WAV。

### 🔁 闭环评测

- 内置往返基准：每句先用 mili-tts 合成，重采样到 16 kHz 后交给 tinyasr 识别，再与原文逐字对齐计算字错误率（CER）。
- 三个预设测试集（日常句子 / 多音字 / 重复与绕口令）+ 自定义文本。
- 逐句差异视图（插入/删除高亮）、汇总条形图、CSV 导出。
- 两个引擎的实时倍数并排对比。

### 🧭 其他

- **i18n** —— 全部界面中英双语，运行时即时切换。
- **主题** —— 亮色 / 暗色 / 跟随系统，基于 [Astryx](https://astryx.design/) 设计令牌。
- **新手引导** —— [driver.js](https://driverjs.com/) 逐面板讲解，双语文案。
- **离线可用** —— 模型进 Cache Storage 后一切离线运行；Service Worker 同时缓存应用外壳。
- **隐私** —— 无埋点统计，除模型下载外无任何网络请求，全部本机计算。

## 架构

```
index.html                 Vite 入口，挂载 React
public/
  engine/asr-helper.js     多线程 tinyasr 构建的辅助线程
  vendor/                  引擎资产（wasm、glue、模型）—— 原样伺服
  sw.js                    Service Worker：静态托管下补 COOP/COEP 头
src/
  main.jsx                 入口：首帧渲染前同步语言与主题
  views/
    App.jsx                外壳：TopNav、主题与语言切换、路由
    LabProvider.jsx        全局上下文：引擎单例、hash 路由
    OverviewView.jsx       落地页、引擎卡片、环境徽章
    TtsView.jsx            合成工作台 + Remotion 播放器切换
    AsrView.jsx            识别工作台（流式 / 文件 / 语种判别）
    LoopView.jsx           往返 CER 基准
    DocsView.jsx           应用内双语文档
    tour.js                driver.js 步骤（i18n）
  components/
    SpeechComposition.jsx  Remotion 组合：波形 + f0 + 卡拉 OK
  engine/
    engines.js             主线程门面：Worker、下载、Promise 化
    tts-worker.js          mili-tts Worker（wasm-bindgen 模块 + GGUF 音色）
    asr-engine.js          tinyasr wasm 装载器（单线程 / 多线程）
    asr-worker.js          识别 Worker（会话 / 文件两种模式）
    lid-worker.js          tinylid 语种识别 Worker
    models.js              模型清单 + 镜像回退链
    reading.js             读音 → 「字 + 拼音 + 帧区间」对齐
    util.js                下载 / gzip / WAV / 重采样 / 编辑距离
  i18n/                    约 200 键的中英字典 + Provider
  theme/                   Astryx Theme 封装（亮 / 暗 / 系统）
```

**模型下载策略**：本地 `vendor/` 优先，失败后自动回退 jsDelivr → gh-proxy → hf-mirror（针对 GitHub/HuggingFace 不可达的网络）。所有下载进 Cache Storage，首次访问后完全离线可用。`.gz` 响应手动解压，因为静态托管不会设置 `Content-Encoding`。

**跨源隔离**：多线程 WASM 需要 `SharedArrayBuffer`，而它需要 COOP/COEP 头。Vite 开发/预览服务器自带响应头；GitHub Pages 加不了，所以由 Service Worker 补头后重新伺服并刷新一次页面。

## 开发

```bash
npm install
npm run dev        # http://localhost:5173，自带 COOP/COEP 头
npm run build      # 生产构建 → dist/
npm run preview    # 带正确响应头伺服 dist/
npm run assets:verify   # 校验 vendor/ 大小与哈希
```

环境要求：Node ≥ 20，无其他原生依赖。

### 工程说明

- 引擎层（`src/engine/`）是与框架无关的纯 JS，不依赖 React，可在任何宿主页面复用。
- Worker 由 Vite 通过 `new Worker(new URL("./x.js", import.meta.url), { type: "module" })` 打包（必须写字面量形式，静态分析才能识别）。`asr-helper.js` 是运行时经消息传 URL 动态创建的，因此放在 `public/engine/`。
- 界面用 [Astryx](https://astryx.design/)（Meta 风格 StyleX 设计系统）做组件与主题；合成视频用 [Remotion Player](https://www.remotion.dev/docs/player)；新手引导用 [driver.js](https://driverjs.com/)。

## 本机基准

单次运行，环境：Windows / Chromium 内核、Intel Xeon Platinum 8558P、relaxed SIMD、跨源隔离、4 线程。音色苏晴；识别 `zh.tzf` / `zh-Hans` / 束宽 4。

| 测试集 | 句数 | 字数 | 错字 | CER | 合成 RTF↓ | 识别 RTF↓ |
|---|---|---|---|---|---|---|
| 日常句子 | 8 | 110 | 4 | 3.64% | 26.7× | 10.4× |
| 多音字 | 8 | 111 | 1 | 0.90% | 26.6× | 10.9× |
| 重复与绕口令 | 6 | 92 | 20 | 21.74% | 24.2× | 12.1× |

日常句子的 4 个错字全部来自数字写法（tinyasr 把「六点」写成「6点」），不是识别错误；绕口令集的错误才是真实识别错误。每段约 3 秒，固定开销占比高，实时倍数远低于官方长音频基准。

## 贡献

欢迎 Issue 和 PR。

- 引擎层保持框架无关；界面改动限定在 `src/views/`、`src/components/` 与 `src/i18n/`。
- 新增 i18n 键放 `src/i18n/dict.js`（英文是回退基准；每个键两种语言都要有）。
- 模型清单改动在 `src/engine/models.js`，改完用 `npm run assets:verify` 校验。
- 提交前请跑 `npm run build` 确保生产构建可编译。

## 许可

- 本项目代码为 Apache-2.0（见 [LICENSE](LICENSE)）；Worker 与装载逻辑参考了两个项目官方 demo 的实现，已在文件头注明出处。
- mili-tts 与 tinyasr 的代码、模型均为 Apache-2.0（`vendor/` 内附 LICENSE 与 NOTICE；mili-tts 的 NOTICE 还列出了 chibi-tts、jieba-rs、pinyin-data、OpenCC 等上游）。Silero VAD 为 MIT；tinyasr 训练数据 YODAS v3 为 CC BY 3.0。
- 商用前请以各自仓库的 LICENSE / NOTICE 为准；声音克隆请遵守 mili-tts 的 `add-voice` 许可白名单并取得本人授权。
