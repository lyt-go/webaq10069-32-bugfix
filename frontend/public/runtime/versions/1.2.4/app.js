/*!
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
// __PAD__ xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
