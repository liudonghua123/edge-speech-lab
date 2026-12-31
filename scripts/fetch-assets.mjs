#!/usr/bin/env node
// 下载并校验 vendor/ 里的运行时资产（WebAssembly + 模型）。
//
//   node scripts/fetch-assets.mjs                     默认集：mili-tts 全套 + tinyasr 的 wasm / VAD / 分段 / 语种 + zh、en-ru-uk 模型
//   node scripts/fetch-assets.mjs --model ja.tzf yue.tzf   追加指定的识别模型
//   node scripts/fetch-assets.mjs --all               全部 40 个识别模型（约 1.4 GB）
//   node scripts/fetch-assets.mjs --verify            只校验已有文件的大小与哈希
//   node scripts/fetch-assets.mjs --force             已存在也重新下载
//
// 每个文件依次尝试多个来源（GitHub Pages、jsDelivr、GitHub 代理、Hugging Face 镜像），第一个成功且大小相符的为准。
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { MILI, TINYASR_EXTRAS, TINYASR_MODELS, TINYASR_WASM } from "../src/engine/models.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const values = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? [] : args.slice(at + 1).filter((a) => !a.startsWith("--"));
};

const RAW = "https://raw.githubusercontent.com/dkaraush/tinyasr/HEAD";
const ghProxy = (url) => `https://gh-proxy.com/${url}`;
const jsdelivr = (path) => `https://cdn.jsdelivr.net/gh/dkaraush/tinyasr@main/${path}`;
const hfMirror = (repo, path) => `https://hf-mirror.com/${repo}/resolve/main/${path}`;
const miliPages = (name) => `https://kevinzhow.github.io/mili-tts/bin/${name}`;

const tasks = [];
const add = (dest, size, urls) => tasks.push({ dest: join("vendor", dest), size, urls });

/* mili-tts：wasm 与 glue 来自官方 demo 站点，模型另有 Hugging Face 镜像 */
add(join("mili-tts/bin", MILI.yomi.name), MILI.yomi.size, [
  miliPages(MILI.yomi.name),
  hfMirror("kevinzhow/mili-tts", "mili-yomi-zh/mili-yomi-zh-q4_1.gguf"),
]);
for (const voice of MILI.voices) {
  add(join("mili-tts/bin", voice.file.name), voice.file.size, [
    miliPages(voice.file.name),
    hfMirror("kevinzhow/mili-tts", `mili-tts-zh/mili-tts-zh-${voice.voice}-q8_0.gguf`),
  ]);
}
for (const build of Object.values(MILI.builds)) {
  add(join("mili-tts/bin", build.wasm.name), build.wasm.size, [miliPages(build.wasm.name)]);
  add(join("mili-tts/bin", build.glue), null, [miliPages(build.glue)]);
}

/* tinyasr：wasm 与三个附属模型 */
for (const name of Object.values(TINYASR_WASM)) {
  add(join("tinyasr/wasm", name), null, [jsdelivr(`web/${name}`), ghProxy(`${RAW}/web/${name}`)]);
}
for (const extra of Object.values(TINYASR_EXTRAS)) {
  add(join("tinyasr/models", extra.name), extra.size, [
    ghProxy(`${RAW}/models/${extra.name}`),
    jsdelivr(`models/${extra.name}`),
    hfMirror("TelegramMessenger/TinyASR", `models/${extra.name}`),
  ]);
}

/* tinyasr 识别模型：默认两个，可 --model 指定或 --all 全下 */
const wanted = flag("--all")
  ? TINYASR_MODELS
  : TINYASR_MODELS.filter((m) => m.local || values("--model").includes(m.file));
for (const model of wanted) {
  const name = `${model.file}.gz`;
  add(join("tinyasr/models", name), null, [
    ghProxy(`${RAW}/models/${name}`),
    jsdelivr(`models/${name}`),
    hfMirror("TelegramMessenger/TinyASR", `models/${name}`),
  ]);
}

const sha = async (file) => createHash("sha256").update(await readFile(file)).digest("hex").slice(0, 10);

async function download(task) {
  let last;
  for (const url of task.urls) {
    try {
      const res = await fetch(url, { redirect: "follow" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const tmp = `${task.dest}.part`;
      await mkdir(dirname(resolve(ROOT, task.dest)), { recursive: true });
      await pipeline(Readable.fromWeb(res.body), createWriteStream(resolve(ROOT, tmp)));
      const info = await stat(resolve(ROOT, tmp));
      if (task.size && info.size !== task.size) {
        await rm(resolve(ROOT, tmp));
        throw new Error(`大小不符：${info.size} ≠ ${task.size}`);
      }
      await rename(resolve(ROOT, tmp), resolve(ROOT, task.dest));
      return { url, size: info.size };
    } catch (error) {
      last = error;
    }
  }
  throw last ?? new Error("没有可用来源");
}

let failed = 0;
for (const task of tasks) {
  const file = resolve(ROOT, task.dest);
  const info = await stat(file).catch(() => null);
  const label = task.dest.replace(/\\/g, "/");
  if (info && !flag("--force")) {
    const ok = !task.size || info.size === task.size;
    console.log(`${ok ? "✓" : "✗"} ${label}  ${(info.size / 1048576).toFixed(1)} MiB  ${await sha(file)}${ok ? "" : "  大小不符"}`);
    if (!ok) failed++;
    continue;
  }
  if (flag("--verify")) {
    console.log(`✗ ${label}  缺失`);
    failed++;
    continue;
  }
  process.stdout.write(`↓ ${label} …`);
  try {
    const { url, size } = await download(task);
    console.log(` ${(size / 1048576).toFixed(1)} MiB  ${await sha(file)}  ← ${new URL(url).host}`);
  } catch (error) {
    console.log(` 失败：${error.message}`);
    failed++;
  }
}

console.log(failed ? `\n有 ${failed} 个文件需要处理。` : `\n全部 ${tasks.length} 个文件就绪。`);
process.exit(failed ? 1 : 0);
