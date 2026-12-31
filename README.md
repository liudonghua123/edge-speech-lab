# 边缘语音实验室：mili-tts × tinyasr 纯浏览器演示

把两个端侧语音模型接进同一个纯前端页面：

- **[mili-tts](https://github.com/kevinzhow/mili-tts)** —— 中文文本 → 24 kHz 语音，一个音色 5.1 MB
- **[tinyasr](https://github.com/dkaraush/tinyasr)** —— 语音 → 文字，75 种语言，每个模型 30–38 MB

两者都以 WebAssembly 形式在浏览器里运行：没有后端、没有构建步骤、没有 npm 依赖，文字和音频一个字节都不上传。

## 快速开始

**在线版**：<https://liudonghua123.github.io/edge-speech-lab/> —— 无需本地运行。GitHub Pages 不支持自定义响应头，首次打开时页面会通过 Service Worker（`sw.js`）补上跨源隔离并自动刷新一次，之后多线程识别照常可用。

**本地运行**：

```bash
node serve.mjs          # http://localhost:8080 ，自带 COOP/COEP 头（多线程识别需要）
# 换端口：PORT=8090 node serve.mjs
# 没有 Node：python -m http.server 8080   （识别退回单线程）
```

仓库里的 `vendor/` 已经带好常用模型，打开页面即可使用。第一次加载后模型进 Cache Storage，之后离线可用。

| 页面 | 说明 |
|---|---|
| `index.html` | 工作台：概览 / TTS 合成 / ASR 识别 / 闭环评测 |
| `docs.html` | 完整文档：使用方式、适用场景、优缺点、基准、模型清单、工程要点、许可 |
| `selftest.html` | 自检：加载两个引擎，合成一句话再识别回来 |
| `index.html?autotest=1` | 冒烟测试：脚本自动跑三个面板（可加 `&sets=everyday,polyphone,hard`） |

## 功能

**TTS 合成台** —— 输入中文，选音色（苏晴 / 陆川 / 林溪）、语速、音高、随机种子；输出逐字拼音（含变调后的声调）、每个字的时长「米粒」、波形与 f0 音高曲线、合成耗时与实时倍数，可保存 WAV。

**ASR 识别台** —— 麦克风流式识别（实时出字、句末判定）或拖入音频/视频文件；自动判语种（tinylid）、上下文偏置、逐词时间戳点击回放、导出 TXT / SRT。

**闭环评测** —— 每一句先用 mili-tts 合成，重采样到 16 kHz 后交给 tinyasr 识别，与原文逐字对齐算字错误率（CER）；汇总两个模型的实时倍数，可导出 CSV。

## 目录

```
index.html  docs.html  selftest.html     三个页面
assets/css/app.css                       样式（浅色 / 深色）
assets/js/
  main.js            入口：环境探测、标签页路由、面板懒加载
  engines.js         两个引擎的主线程门面：Worker、模型下载与缓存、Promise 化
  tts-worker.js      mili-tts 的 Worker（wasm-bindgen 模块 + GGUF）
  asr-engine.js      tinyasr 的 wasm 装载器（单线程 / 多线程 + 辅助 Worker）
  asr-helper.js      多线程构建的辅助线程
  asr-worker.js      识别 Worker（会话 / 文件两种模式）
  lid-worker.js      tinylid 语种识别 Worker
  tts-panel.js  asr-panel.js  loop-panel.js   三个面板
  reading.js         读音 → 「字 + 拼音 + 帧区间」的对齐
  models.js          模型清单与下载地址（本地优先 + 镜像回退）
  util.js            下载 / gzip / WAV / 重采样 / 编辑距离
  selftest.js  autotest.js               自检与冒烟测试
sw.js                                     给静态托管补 COOP/COEP 头
serve.mjs                                  零依赖静态服务器
scripts/fetch-assets.mjs                   下载并校验 vendor/ 资产
vendor/mili-tts/                           wasm、glue、yomi、三个音色、LICENSE、NOTICE
vendor/tinyasr/                            四个 wasm、VAD、tinypar、tinylid、zh / en-ru-uk 模型、C API 头文件、LICENSE
```

## 资产

```bash
node scripts/fetch-assets.mjs --verify                # 校验大小与哈希
node scripts/fetch-assets.mjs --model ja.tzf yue.tzf  # 追加识别模型（每个约 37 MB）
node scripts/fetch-assets.mjs --all                   # 全部模型（约 1.4 GB）
```

每个文件依次尝试 GitHub Pages、jsDelivr、GitHub 代理、Hugging Face 镜像，第一个成功且大小相符的为准（国内网络下 `raw.githubusercontent.com` 与 `huggingface.co` 常不可达）。mili 的文件名内嵌内容哈希，校验脚本会顺带核对。

## 本机实测（单次运行，仅供横向比较）

环境：Windows、Chromium 内核、Intel Xeon Platinum 8558P、relaxed SIMD、跨源隔离、4 线程；音色苏晴，识别用 `zh.tzf` / `zh-Hans` / 束宽 4。

| 测试集 | 句数 | 字数 | 错字 | CER | 合成 | 识别 |
|---|---|---|---|---|---|---|
| 日常句子 | 8 | 110 | 4 | 3.64% | 26.7× | 10.4× |
| 多音字 | 8 | 111 | 1 | 0.90% | 26.6× | 10.9× |
| 重复与绕口令 | 6 | 92 | 20 | 21.74% | 24.2× | 12.1× |

日常句子的 4 个错字全部来自数字写法（tinyasr 会把「六点」写成「6点」），不是识别错误；绕口令集的错误才是真实识别错误。每段只有 3 秒左右，固定开销占比高，所以识别倍数远低于官方长音频基准。

## 许可

- mili-tts 与 tinyasr 的代码、模型均为 Apache-2.0；Silero VAD 为 MIT；tinyasr 训练数据 YODAS v3 为 CC BY 3.0。
- 本项目自己的页面代码为 Apache-2.0；Worker 与装载逻辑参考了两个项目官方 demo 的实现，已在文件头注明出处。
- 商用前请以各自仓库的 LICENSE / NOTICE 为准；声音克隆请遵守 `add-voice` 的许可白名单并取得本人授权。
