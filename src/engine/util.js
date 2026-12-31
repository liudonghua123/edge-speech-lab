// 通用工具：可缓存的带进度下载、gzip 解包、WAV 编码、重采样、文本归一化、编辑距离。
// 全部运行在浏览器里（主线程与 Worker 都会 import 本文件）。

export const CACHE_NAME = "edge-voice-lab-v1";

/** Cache Storage 在某些隐私窗口里不存在；纯 HTTP 下也没有。失败一律降级为不缓存。 */
export async function openCache(name = CACHE_NAME) {
  try {
    return await globalThis.caches?.open(name) ?? null;
  } catch {
    return null;
  }
}

/**
 * 取一个二进制文件：优先本站缓存，其次网络；边下边报进度。
 * @param {string} url
 * @param {{onProgress?: (got:number, total:number, fromCache:boolean) => void, total?: number, signal?: AbortSignal, cache?: boolean}} [o]
 * @returns {Promise<{buf: ArrayBuffer, fromCache: boolean, url: string}>}
 */
export async function fetchBytes(url, { onProgress, total = 0, signal, cache = true } = {}) {
  const store = cache ? await openCache() : null;
  let res = await store?.match(url).catch(() => null);
  const fromCache = !!res;
  if (!res) {
    res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`${url}：HTTP ${res.status}`);
    store?.put(url, res.clone()).catch(() => {});
  }
  const len = Number(res.headers.get("content-length")) || total || 0;
  if (!res.body || !onProgress) {
    const buf = await res.arrayBuffer();
    onProgress?.(len || buf.byteLength, len || buf.byteLength, fromCache);
    return { buf, fromCache, url };
  }
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(got, len || got, fromCache);
  }
  const buf = await new Blob(parts).arrayBuffer();
  return { buf, fromCache, url };
}

/** 依次尝试多个地址（本地优先，其后是镜像），返回第一个成功的。 */
export async function fetchFirst(urls, options = {}) {
  let lastError;
  for (const url of urls) {
    try {
      return await fetchBytes(url, options);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw lastError ?? new Error("没有可用的下载地址");
}

/** gzip 数据解包；不是 gzip（服务器已解压或本来就是明文）就原样返回。 */
export async function gunzip(buf) {
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

/** 单声道 16-bit PCM 的 WAV。 */
export function wavBlob(parts, sampleRate) {
  const list = Array.isArray(parts) ? parts : [parts];
  const length = list.reduce((sum, part) => sum + part.length, 0);
  const view = new DataView(new ArrayBuffer(44 + length * 2));
  const ascii = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, length * 2, true);
  let at = 44;
  for (const part of list) {
    for (const v of part) {
      view.setInt16(at, Math.max(-1, Math.min(1, v)) * 32767, true);
      at += 2;
    }
  }
  return new Blob([view], { type: "audio/wav" });
}

/** 用浏览器的重采样器把一段 float 音频变成 16 kHz 单声道（tinyasr 的输入格式）。 */
export async function to16k(audio, sampleRate) {
  if (sampleRate === 16000) return audio;
  const frames = Math.max(1, Math.ceil((audio.length * 16000) / sampleRate));
  const ctx = new OfflineAudioContext(1, frames, 16000);
  const buffer = ctx.createBuffer(1, audio.length, sampleRate);
  buffer.copyToChannel(audio, 0);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();
  return (await ctx.startRendering()).getChannelData(0).slice();
}

/** 解码任意音频/视频文件为 16 kHz 单声道 float。 */
export async function decodeFile(file) {
  const tmp = new AudioContext();
  try {
    const decoded = await tmp.decodeAudioData(await file.arrayBuffer());
    const ctx = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
    const source = ctx.createBufferSource();
    source.buffer = decoded;
    source.connect(ctx.destination);
    source.start();
    const audio = (await ctx.startRendering()).getChannelData(0).slice();
    return { audio, duration: decoded.duration };
  } finally {
    tmp.close();
  }
}

/** 评测用文本归一化：NFKC、去空白、去标点与符号、英文小写。 */
export function normalizeText(text) {
  return String(text)
    .normalize("NFKC")
    .replace(/[\s\u3000]/g, "")
    .replace(/[\p{P}\p{S}]/gu, "")
    .toLowerCase();
}

/**
 * 编辑距离与逐字对齐（用于字错误率 CER 与差异高亮）。
 * @returns {{distance:number, ops:Array<{op:"="|"-"|"+", ref?:string, hyp?:string}>}}
 */
export function align(ref, hyp) {
  const n = ref.length, m = hyp.length;
  const d = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = 0; i <= n; i++) d[i][0] = i;
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1));
    }
  }
  const ops = [];
  for (let i = n, j = m; i > 0 || j > 0; ) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1)) {
      ops.push({ op: ref[i - 1] === hyp[j - 1] ? "=" : "-", ref: ref[i - 1], hyp: hyp[j - 1] });
      i--; j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      ops.push({ op: "-", ref: ref[i - 1] });
      i--;
    } else {
      ops.push({ op: "+", hyp: hyp[j - 1] });
      j--;
    }
  }
  return { distance: d[n][m], ops: ops.reverse() };
}

/** 格式化：字节、毫秒、倍速。 */
export const fmtMB = (bytes) => (bytes / 1048576).toFixed(1) + " MiB";
export const fmtMs = (ms) => (ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : Math.round(ms) + " ms");
export const fmtTimes = (seconds, ms) => (ms > 0 ? ((seconds * 1000) / ms).toFixed(1) + "×" : "—");

export const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
