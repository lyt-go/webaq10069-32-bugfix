/*!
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
// __PAD__ xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
