/**
 * 生成验收用真实脚本夹具（确定性文件）：
 *   backend/runtime/app.js                  —— 同一路径的“当前”脚本（初始为旧版 1.2.3）
 *   backend/runtime/versions/1.2.3/app.js   —— 旧版真实脚本（另一标签取得的响应）
 *   backend/runtime/versions/1.2.4/app.js   —— 新版同名脚本（同一路径后来替换成它）
 * 另把快照复制到 frontend/public/runtime/，供 Vite 静态/构建兜底。
 *
 * 运行：node backend/generate-fixtures.mjs
 */
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { mkdirSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const runtimeDir = path.join(here, 'runtime')
const oldDir = path.join(runtimeDir, 'versions', '1.2.3')
const newDir = path.join(runtimeDir, 'versions', '1.2.4')
const publicRuntime = path.join(here, '..', 'frontend', 'public', 'runtime')

mkdirSync(oldDir, { recursive: true })
mkdirSync(newDir, { recursive: true })
mkdirSync(path.join(publicRuntime, 'versions', '1.2.3'), { recursive: true })
mkdirSync(path.join(publicRuntime, 'versions', '1.2.4'), { recursive: true })

function padTo(content, targetBytes) {
  const initial = Buffer.byteLength(content, 'utf8')
  if (initial >= targetBytes) return content
  const text = content.replace(/\s+$/, '')
  const marker = '\n// __PAD__ '
  const fixed = Buffer.byteLength(text, 'utf8') + Buffer.byteLength(marker, 'utf8') + 1 // 结尾换行
  const xCount = Math.max(0, targetBytes - fixed)
  let out = `${text}${marker}${'x'.repeat(xCount)}\n`
  // 用注释行内空格做精确字节微调，保证文件字节数 exactly 等于目标。
  while (Buffer.byteLength(out, 'utf8') < targetBytes) {
    out = out.replace(/\n$/, ' \n')
  }
  while (Buffer.byteLength(out, 'utf8') > targetBytes) {
    out = out.replace(/ +\n$/, '\n')
  }
  return out
}

const oldScript = `/*!
 * chunk-station runtime bundle
 * release: 1.2.3 (OLD version)
 * canonical path: /runtime/app.js
 * 验收夹具：同一真实脚本提供 gzip 与不压缩两种访问读数。
 */
(function (global) {
  'use strict';
  var VERSION = '1.2.3';
  var SCRIPT_PATH = '/runtime/app.js';
  var CHUNKS = ['dashboard', 'settings', 'login', 'cart', 'report', 'vendor'];
  var STATE = { version: VERSION, path: SCRIPT_PATH, chunks: CHUNKS, builtAt: '2026-09-01T00:00:00Z' };
  function chunkWeight(name) { return name.length * 17 + 31; }
  function totalWeight() {
    return CHUNKS.reduce(function (sum, name) { return sum + chunkWeight(name); }, 0);
  }
  function describe() {
    return STATE.version + ' ' + STATE.path + ' chunks=' + CHUNKS.length + ' weight=' + totalWeight();
  }
  global.__CHUNK_STATION_RUNTIME__ = { version: VERSION, path: SCRIPT_PATH, describe: describe, totalWeight: totalWeight };
  if (typeof module !== 'undefined' && module.exports) { module.exports = global.__CHUNK_STATION_RUNTIME__; }
  // old-runtime-marker: 1.2.3-old-response-fingerprint-anchor
`

const newScript = `/*!
 * chunk-station runtime bundle
 * release: 1.2.4 (NEW version)
 * canonical path: /runtime/app.js  <- 同一路径后来被替换为新版
 * 注意：同名脚本但内容与指纹均不同于 1.2.3，不得顶替旧版实测。
 */
(function (global) {
  'use strict';
  var VERSION = '1.2.4';
  var SCRIPT_PATH = '/runtime/app.js';
  var CHUNKS = ['dashboard', 'settings', 'login', 'cart', 'report', 'vendor', 'analytics', 'search'];
  var FEATURES = ['lazy-routes', 'content-hash', 'gzip', 'brotli', 'preload'];
  var STATE = { version: VERSION, path: SCRIPT_PATH, chunks: CHUNKS, features: FEATURES, builtAt: '2026-11-20T00:00:00Z' };
  function chunkWeight(name) { return name.length * 23 + 47; }
  function totalWeight() {
    return CHUNKS.reduce(function (sum, name) { return sum + chunkWeight(name); }, 0);
  }
  function describe() {
    return STATE.version + ' ' + STATE.path + ' chunks=' + CHUNKS.length + ' features=' + FEATURES.length + ' weight=' + totalWeight();
  }
  global.__CHUNK_STATION_RUNTIME__ = { version: VERSION, path: SCRIPT_PATH, describe: describe, totalWeight: totalWeight, features: FEATURES };
  if (typeof module !== 'undefined' && module.exports) { module.exports = global.__CHUNK_STATION_RUNTIME__; }
  // new-runtime-marker: 1.2.4-replacement-response-fingerprint-anchor
`

// 把旧版不压缩体积精确垫到 1200 字节（约 1.2KB 十进制），新版约 2048 字节。
const oldFinal = padTo(oldScript, 1200)
const newFinal = padTo(newScript, 2048)

const targets = [
  [path.join(oldDir, 'app.js'), oldFinal],
  [path.join(newDir, 'app.js'), newFinal],
  [path.join(runtimeDir, 'app.js'), oldFinal], // 当前同路径初始为旧版
]
for (const [file, content] of targets) {
  writeFileSync(file, content, 'utf8')
}
// public 兜底副本
copyFileSync(path.join(oldDir, 'app.js'), path.join(publicRuntime, 'versions', '1.2.3', 'app.js'))
copyFileSync(path.join(newDir, 'app.js'), path.join(publicRuntime, 'versions', '1.2.4', 'app.js'))
copyFileSync(path.join(runtimeDir, 'app.js'), path.join(publicRuntime, 'app.js'))
writeFileSync(path.join(runtimeDir, 'state.json'), JSON.stringify({ current: '1.2.3', updatedAt: new Date().toISOString() }, null, 2), 'utf8')

for (const [label, file] of [['OLD 1.2.3', path.join(oldDir, 'app.js')], ['NEW 1.2.4', path.join(newDir, 'app.js')], ['CURRENT', path.join(runtimeDir, 'app.js')]]) {
  const raw = readFileSync(file)
  const gz = gzipSync(raw, { level: 9 })
  const sha = createHash('sha256').update(raw).digest('hex')
  console.log(`${label}: raw=${raw.length}B (${(raw.length / 1024).toFixed(3)}KiB) gzip=${gz.length}B (${(gz.length / 1024).toFixed(3)}KiB) sha256=${sha.slice(0, 20)}…`)
}
