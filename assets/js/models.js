// 模型清单与下载地址。
// 体积与语言代码来自两个项目的官方仓库（kevinzhow/mili-tts 的 files.json、dkaraush/tinyasr 的 web/index.html）。
// 本项目把常用模型放进 vendor/，其余的按需从镜像下载（见 scripts/fetch-assets.mjs）。

/** mili-tts：前端（多音字/停顿）+ 三个声音。文件名里带内容哈希，改名即失效。 */
export const MILI = {
  yomi: { name: "yomi-fe32d8f5f5.gguf", size: 1969088, note: "mili-yomi-zh v3，Q4_1" },
  voices: [
    { voice: "suqing", label: "苏晴", gender: "女声", who: 0, file: { name: "suqing-37d2f9f175.gguf", size: 5054688 } },
    { voice: "luchuan", label: "陆川", gender: "男声", who: 0, file: { name: "luchuan-4628d5b23f.gguf", size: 5054688 } },
    { voice: "linxi", label: "林溪", gender: "女声", who: 0, file: { name: "linxi-8896fa5bcf.gguf", size: 5054688 } },
  ],
  builds: {
    relaxed: { wasm: { name: "relaxed-f31bc1ee6f.wasm", size: 3739970 }, glue: "relaxed-cd0c0c9bce.js" },
    simd: { wasm: { name: "simd-2ebd33d122.wasm", size: 3736805 }, glue: "simd-cd0c0c9bce.js" },
  },
};

/** tinyasr 的四个 WebAssembly 构建：单线程 / 多线程 × 普通 SIMD / relaxed SIMD。 */
export const TINYASR_WASM = {
  plain: "tinyasr.wasm",
  relaxed: "tinyasr-relaxed.wasm",
  mtPlain: "tinyasr-mt.wasm",
  mtRelaxed: "tinyasr-mt-relaxed.wasm",
};

/** tinyasr 的三个附属模型。 */
export const TINYASR_EXTRAS = {
  vad: { name: "silero_vad.onnx.gz", size: 1936861, note: "Silero VAD v5/v6，语音活动检测" },
  para: { name: "tinypar.tpar.gz", size: 714848, note: "tinypar，长文本自动分段" },
  lid: { name: "tinylid.bin.gz", size: 3878012, note: "tinylid，语种识别" },
};

/**
 * tinyasr 语音识别模型。local: 已随项目放在 vendor/tinyasr/models/；其余按需下载（约 30–38 MiB）。
 * mb 是官方页面给出的下载体积（gzip）。
 */
export const TINYASR_MODELS = [
  { file: "zh.tzf", name: "中文（简体 / 繁体）", langs: ["zh-Hans", "zh-Hant"], mb: 37.2, local: true },
  { file: "en-ru-uk.tzf", name: "英语、俄语、乌克兰语", langs: ["en", "ru", "uk"], mb: 33.4, local: true },
  { file: "en-es-it-pt.tzf", name: "西班牙语、意大利语、葡萄牙语", langs: ["es", "it", "pt"], mb: 32.2 },
  { file: "uz.tzf", name: "乌兹别克语", langs: ["uz-Latn", "uz-Latin-Russian", "uz-Cyrl"], mb: 34.2 },
  { file: "fa.tzf", name: "波斯语", langs: ["fa"], mb: 35.8 },
  { file: "en-km.tzf", name: "高棉语", langs: ["km"], mb: 30.1 },
  { file: "ar.tzf", name: "阿拉伯语（标准语 + 11 种方言）", langs: ["ar", "ar-EG", "ar-Levantine", "ar-Gulf", "ar-IQ", "ar-MA", "ar-DZ", "ar-TN", "ar-LY", "ar-SD", "ar-YE", "ar-MR"], mb: 31.3 },
  { file: "id-ms.tzf", name: "印度尼西亚语、马来语", langs: ["id", "ms"], mb: 31.3 },
  { file: "fr-de.tzf", name: "法语、德语", langs: ["fr", "de"], mb: 32.3 },
  { file: "tr-az.tzf", name: "土耳其语、阿塞拜疆语", langs: ["tr", "az"], mb: 31.3 },
  { file: "hi-mr-ur.tzf", name: "印地语、马拉地语、乌尔都语", langs: ["hi", "hi-Deva", "mr", "mr-Deva", "ur"], mb: 31.8 },
  { file: "pl-cs-sk.tzf", name: "波兰语、捷克语、斯洛伐克语", langs: ["pl", "cs", "sk"], mb: 31.8 },
  { file: "bg-sr-hr-bs-sl-mk.tzf", name: "保加利亚语、塞尔维亚语、克罗地亚语、波斯尼亚语、斯洛文尼亚语、马其顿语", langs: ["bg", "sr", "sr_latn", "hr", "bs", "sl", "mk"], mb: 35.8 },
  { file: "ko.tzf", name: "韩语", langs: ["ko"], mb: 36.0 },
  { file: "vi.tzf", name: "越南语", langs: ["vi"], mb: 35.1 },
  { file: "nl-sv-no-da-is-af.tzf", name: "荷兰语、瑞典语、挪威语、丹麦语、冰岛语、南非荷兰语", langs: ["nl", "sv", "no-Bokmål", "no-Nynorsk", "da", "is", "af"], mb: 36.5 },
  { file: "ja.tzf", name: "日语（标准 / 纯平假名 / 纯片假名）", langs: ["ja", "ja-Hira", "ja-Kana"], mb: 37.0 },
  { file: "he.tzf", name: "希伯来语", langs: ["he"], mb: 36.1 },
  { file: "kk-ky.tzf", name: "哈萨克语、吉尔吉斯语", langs: ["kk", "ky"], mb: 36.0 },
  { file: "th-lo.tzf", name: "泰语、老挝语", langs: ["th", "lo"], mb: 35.1 },
  { file: "my.tzf", name: "缅甸语", langs: ["my"], mb: 34.2 },
  { file: "gu-bn-pa-si-or-as.tzf", name: "古吉拉特语、孟加拉语、旁遮普语、僧伽罗语、奥里亚语、阿萨姆语", langs: ["gu", "bn", "pa", "si", "or", "as"], mb: 36.5 },
  { file: "ta-te-kn-ml.tzf", name: "泰米尔语、泰卢固语、卡纳达语、马拉雅拉姆语", langs: ["ta", "te", "kn", "ml"], mb: 37.0 },
  { file: "hu-fi-et.tzf", name: "匈牙利语、芬兰语、爱沙尼亚语", langs: ["hu", "fi", "et"], mb: 36.2 },
  { file: "ro-sq.tzf", name: "罗马尼亚语、阿尔巴尼亚语", langs: ["ro", "sq"], mb: 35.1 },
  { file: "el.tzf", name: "希腊语", langs: ["el"], mb: 34.2 },
  { file: "ka-hy.tzf", name: "格鲁吉亚语、亚美尼亚语", langs: ["ka", "hy"], mb: 35.1 },
  { file: "yue.tzf", name: "粤语", langs: ["yue"], mb: 37.9 },
  { file: "lt-lv.tzf", name: "立陶宛语、拉脱维亚语", langs: ["lt", "lv"], mb: 35.1 },
  { file: "ku.tzf", name: "库尔德语（库尔曼吉 / 索拉尼）", langs: ["ku-Kurmanji", "ku-Sorani"], mb: 35.1 },
  { file: "tt-ba.tzf", name: "鞑靼语、巴什基尔语", langs: ["tt", "ba"], mb: 36.0 },
  { file: "mn.tzf", name: "蒙古语", langs: ["mn"], mb: 35.0 },
  { file: "tg.tzf", name: "塔吉克语", langs: ["tg"], mb: 35.0 },
  { file: "tk.tzf", name: "土库曼语", langs: ["tk"], mb: 35.0 },
  { file: "am.tzf", name: "阿姆哈拉语", langs: ["am"], mb: 35.0 },
  { file: "be.tzf", name: "白俄罗斯语", langs: ["be"], mb: 35.1 },
  { file: "bn.tzf", name: "孟加拉语", langs: ["bn"], mb: 34.2 },
];

/** 下载地址：本地 vendor 优先，其后是镜像。bases 必须是绝对地址（Worker 里相对地址会按脚本位置解析）。 */
export const MILI_BASES = ["vendor/mili-tts/bin/", "https://kevinzhow.github.io/mili-tts/bin/"];
export const TINYASR_MODEL_BASES = [
  "vendor/tinyasr/models/",
  "https://gh-proxy.com/https://raw.githubusercontent.com/dkaraush/tinyasr/HEAD/models/",
  "https://cdn.jsdelivr.net/gh/dkaraush/tinyasr@main/models/",
  "https://hf-mirror.com/TelegramMessenger/TinyASR/resolve/main/models/",
];
export const TINYASR_WASM_BASES = [
  "vendor/tinyasr/wasm/",
  "https://cdn.jsdelivr.net/gh/dkaraush/tinyasr@main/web/",
  "https://gh-proxy.com/https://raw.githubusercontent.com/dkaraush/tinyasr/HEAD/web/",
];

/** 把相对基址变成绝对地址（相对当前页面）。 */
export function absoluteBases(bases) {
  return bases.map((base) => new URL(base, document.baseURI).href);
}

/** 某个文件在各个基址下的完整地址。 */
export function urlsFor(bases, name) {
  return bases.map((base) => new URL(name, base).href);
}

/** 语言代码 → 中文名（用于下拉框与状态行）。 */
export const LANG_NAMES = {
  en: "英语", ru: "俄语", uk: "乌克兰语", es: "西班牙语", it: "意大利语", pt: "葡萄牙语",
  uz: "乌兹别克语", fa: "波斯语", km: "高棉语", ar: "阿拉伯语", id: "印度尼西亚语", ms: "马来语",
  fr: "法语", de: "德语", zh: "中文", tr: "土耳其语", az: "阿塞拜疆语", hi: "印地语", mr: "马拉地语",
  ur: "乌尔都语", pl: "波兰语", cs: "捷克语", sk: "斯洛伐克语", bg: "保加利亚语", sr: "塞尔维亚语",
  hr: "克罗地亚语", bs: "波斯尼亚语", sl: "斯洛文尼亚语", mk: "马其顿语", gu: "古吉拉特语",
  bn: "孟加拉语", pa: "旁遮普语", si: "僧伽罗语", or: "奥里亚语", as: "阿萨姆语", ta: "泰米尔语",
  te: "泰卢固语", kn: "卡纳达语", ml: "马拉雅拉姆语", hu: "匈牙利语", fi: "芬兰语", et: "爱沙尼亚语",
  ro: "罗马尼亚语", sq: "阿尔巴尼亚语", el: "希腊语", ka: "格鲁吉亚语", hy: "亚美尼亚语",
  yue: "粤语", lt: "立陶宛语", lv: "拉脱维亚语", ku: "库尔德语", tt: "鞑靼语", ba: "巴什基尔语",
  mn: "蒙古语", tg: "塔吉克语", tk: "土库曼语", am: "阿姆哈拉语", be: "白俄罗斯语",
};

export function langLabel(code) {
  const [base, ...rest] = String(code).split("-");
  const name = LANG_NAMES[base.toLowerCase()] ?? base;
  return rest.length ? `${name}（${rest.join("-")}）` : name;
}
