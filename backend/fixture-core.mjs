/**
 * 真实脚本夹具的 HTTP 处理核心（零依赖，Node http 风格 (req, res)）。
 *
 * 路由：
 *   GET  /runtime/app.js                       同一路径的“当前”脚本（可在旧/新版间切换）
 *   GET  /runtime/versions/<version>/app.js    不可变版本快照（旧版 1.2.3 / 新版 1.2.4）
 *   GET  /runtime/**                          runtime 目录内其它静态文件
 *   POST /__control/version   { version: '1.2.3' | '1.2.4' | 'old' | 'new' }  切换同路径内容
 *   GET  /__control/state                       当前状态与各脚本真实读数
 *   GET  /__control/readings?version=1.2.3      指定版本 raw/gzip 字节与指纹
 *
 * 编码：默认按 Accept-Encoding 协商 gzip；查询 __enc=gzip|identity 可强制，
 * 便于“gzip 与不压缩两次访问”的确定性验收（curl 与浏览器 fetch 都适用）。
 */
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { readFileSync, writeFileSync, copyFileSync, existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

export const OLD_VERSION = '1.2.3'
export const NEW_VERSION = '1.2.4'

export function resolveRuntimeDir(explicit) {
  return explicit || path.join(here, 'runtime')
}

function json(res, status, body, extraHeaders = {}) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Encoding, X-Script-Version, X-Content-Sha256, X-Raw-Bytes',
    ...extraHeaders,
  })
  res.end(text)
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function readingsForFile(file) {
  const raw = readFileSync(file)
  const gz = gzipSync(raw, { level: 9 })
  return {
    rawBytes: raw.length,
    gzipBytes: gz.length,
    sha256: sha256(raw),
    gzipSha256: sha256(gz),
  }
}

export function createFixtureHandler(options = {}) {
  const runtimeDir = resolveRuntimeDir(options.runtimeDir)
  const stateFile = options.stateFile || path.join(path.dirname(runtimeDir), 'state.json')
  mkdirSync(runtimeDir, { recursive: true })

  function readState() {
    try {
      return JSON.parse(readFileSync(stateFile, 'utf8'))
    } catch {
      return { current: OLD_VERSION }
    }
  }

  function writeState(state) {
    try {
      writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf8')
    } catch {
      /* 状态落盘失败不影响单次服务 */
    }
  }

  function versionFile(version) {
    const normalized = version === 'old' ? OLD_VERSION : version === 'new' ? NEW_VERSION : version
    return path.join(runtimeDir, 'versions', normalized, 'app.js')
  }

  function sendScript(req, res, file, declaredVersion) {
    if (!existsSync(file)) {
      json(res, 404, { ok: false, error: `脚本不存在：${file}` })
      return
    }
    const raw = readFileSync(file)
    const url = new URL(req.url, 'http://localhost')
    const encHint = url.searchParams.get('__enc')
    const acceptEncoding = String(req.headers['accept-encoding'] ?? '')
    const wantsGzip = encHint === 'gzip' || (encHint !== 'identity' && /\bgzip\b/.test(acceptEncoding))
    const fingerprint = sha256(raw)
    const headers = {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Encoding, X-Script-Version, X-Content-Sha256, X-Raw-Bytes',
      'Cache-Control': 'no-store',
      'X-Script-Version': declaredVersion || '',
      'X-Content-Sha256': fingerprint,
      'X-Raw-Bytes': String(raw.length),
      'Vary': 'Accept-Encoding',
    }
    if (wantsGzip) {
      const gz = gzipSync(raw, { level: 9 })
      headers['Content-Encoding'] = 'gzip'
      headers['Content-Length'] = String(gz.length)
      res.writeHead(200, headers)
      res.end(gz)
    } else {
      headers['Content-Length'] = String(raw.length)
      headers['Content-Encoding'] = 'identity'
      res.writeHead(200, headers)
      res.end(raw)
    }
  }

  function readBody(req) {
    return new Promise((resolve) => {
      let data = ''
      req.on('data', (chunk) => {
        data += chunk
        if (data.length > 1e6) req.destroy()
      })
      req.on('end', () => {
        try {
          resolve(data ? JSON.parse(data) : {})
        } catch {
          resolve({})
        }
      })
      req.on('error', () => resolve({}))
    })
  }

  return async function fixtureHandler(req, res) {
    const url = new URL(req.url, 'http://localhost')
    const pathname = decodeURIComponent(url.pathname)

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Accept-Encoding',
        'Access-Control-Expose-Headers': 'Content-Length, Content-Encoding, X-Script-Version, X-Content-Sha256, X-Raw-Bytes',
      })
      res.end()
      return
    }

    if (pathname === '/__control/state' && req.method === 'GET') {
      const state = readState()
      const currentFile = path.join(runtimeDir, 'app.js')
      json(res, 200, {
        ok: true,
        state,
        current: existsSync(currentFile) ? readingsForFile(currentFile) : null,
        versions: {
          [OLD_VERSION]: existsSync(versionFile(OLD_VERSION)) ? readingsForFile(versionFile(OLD_VERSION)) : null,
          [NEW_VERSION]: existsSync(versionFile(NEW_VERSION)) ? readingsForFile(versionFile(NEW_VERSION)) : null,
        },
      })
      return
    }

    if (pathname === '/__control/readings' && req.method === 'GET') {
      const version = url.searchParams.get('version') || OLD_VERSION
      const file = versionFile(version)
      if (!existsSync(file)) {
        json(res, 404, { ok: false, error: `未知版本 ${version}` })
        return
      }
      json(res, 200, { ok: true, version: version === 'old' ? OLD_VERSION : version === 'new' ? NEW_VERSION : version, ...readingsForFile(file) })
      return
    }

    if (pathname === '/__control/version' && req.method === 'POST') {
      const body = await readBody(req)
      const wanted = String(body.version ?? '').trim()
      const normalized = wanted === 'old' ? OLD_VERSION : wanted === 'new' ? NEW_VERSION : wanted
      const src = versionFile(normalized)
      if (![OLD_VERSION, NEW_VERSION].includes(normalized) || !existsSync(src)) {
        json(res, 400, { ok: false, error: `version 必须是 ${OLD_VERSION} 或 ${NEW_VERSION}（也可用 old/new）` })
        return
      }
      // 关键动作：同一路径 /runtime/app.js 的内容被替换为所选版本。
      copyFileSync(src, path.join(runtimeDir, 'app.js'))
      const state = { current: normalized, switchedAt: new Date().toISOString(), reason: body.reason || 'control-switch' }
      writeState(state)
      json(res, 200, { ok: true, state, path: '/runtime/app.js', ...readingsForFile(path.join(runtimeDir, 'app.js')) })
      return
    }

    if (pathname === '/runtime/app.js' && req.method === 'GET') {
      const state = readState()
      sendScript(req, res, path.join(runtimeDir, 'app.js'), state.current || OLD_VERSION)
      return
    }

    const versionMatch = pathname.match(/^\/runtime\/versions\/([^/]+)\/app\.js$/)
    if (versionMatch && req.method === 'GET') {
      const version = versionMatch[1]
      sendScript(req, res, versionFile(version), version)
      return
    }

    if (pathname.startsWith('/runtime/') && req.method === 'GET') {
      const rel = path.normalize(pathname.slice('/runtime/'.length))
      const file = path.join(runtimeDir, rel)
      if (!file.startsWith(runtimeDir) || !existsSync(file)) {
        json(res, 404, { ok: false, error: 'not found' })
        return
      }
      const raw = readFileSync(file)
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Content-Length': String(raw.length), 'Access-Control-Allow-Origin': '*' })
      res.end(raw)
      return
    }

    json(res, 404, { ok: false, error: 'fixture route not found', path: pathname })
  }
}
