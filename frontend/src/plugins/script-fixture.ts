/**
 * Vite 开发服务器插件：把 backend/runtime 的真实脚本夹具以同源方式挂到
 * /runtime 与 /__control，使页面内 fetch（含 gzip 协商、ResourceTiming 读数）
 * 与“另一标签捕获”都能直接访问，无需跨域配置。
 *
 * 与 backend/fixture-core.mjs 行为保持一致（共用同一份 runtime 文件与 state.json）。
 * 仅在 dev server 生效；生产构建不依赖它（页面也可填写独立夹具地址）。
 */
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

const OLD_VERSION = '1.2.3'
const NEW_VERSION = '1.2.4'

function resolveRuntimeDir(): string {
  const fromEnv = process.env.SCRIPT_FIXTURE_DIR
  if (fromEnv) return fromEnv
  const sibling = path.resolve(process.cwd(), '../backend/runtime')
  if (existsSync(path.join(sibling, 'versions', OLD_VERSION, 'app.js'))) return sibling
  return path.resolve(process.cwd(), 'public/runtime')
}

function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

function createHandler(runtimeDir: string) {
  const stateFile = path.join(path.dirname(runtimeDir), 'state.json')
  mkdirSync(runtimeDir, { recursive: true })

  const readState = (): { current?: string } => {
    try {
      return JSON.parse(readFileSync(stateFile, 'utf8'))
    } catch {
      return { current: OLD_VERSION }
    }
  }
  const writeState = (state: unknown): void => {
    try {
      writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf8')
    } catch {
      /* ignore */
    }
  }
  const versionFile = (version: string): string => {
    const normalized = version === 'old' ? OLD_VERSION : version === 'new' ? NEW_VERSION : version
    return path.join(runtimeDir, 'versions', normalized, 'app.js')
  }
  const json = (res: any, status: number, body: unknown, extra: Record<string, string> = {}): void => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Encoding, X-Script-Version, X-Content-Sha256, X-Raw-Bytes',
      ...extra,
    })
    res.end(JSON.stringify(body))
  }
  const readings = (file: string) => {
    const raw = readFileSync(file)
    const gz = gzipSync(raw, { level: 9 })
    return { rawBytes: raw.length, gzipBytes: gz.length, sha256: sha256(raw) }
  }
  const sendScript = (req: any, res: any, file: string, declaredVersion: string): void => {
    if (!existsSync(file)) {
      json(res, 404, { ok: false, error: `脚本不存在：${file}` })
      return
    }
    const raw = readFileSync(file)
    const url = new URL(req.url, 'http://localhost')
    const encHint = url.searchParams.get('__enc')
    const acceptEncoding = String(req.headers['accept-encoding'] ?? '')
    const wantsGzip = encHint === 'gzip' || (encHint !== 'identity' && /\bgzip\b/.test(acceptEncoding))
    const headers: Record<string, string> = {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Encoding, X-Script-Version, X-Content-Sha256, X-Raw-Bytes',
      'Cache-Control': 'no-store',
      'X-Script-Version': declaredVersion || '',
      'X-Content-Sha256': sha256(raw),
      'X-Raw-Bytes': String(raw.length),
      Vary: 'Accept-Encoding',
    }
    if (wantsGzip) {
      const gz = gzipSync(raw, { level: 9 })
      headers['Content-Encoding'] = 'gzip'
      headers['Content-Length'] = String(gz.length)
      res.writeHead(200, headers)
      res.end(gz)
    } else {
      headers['Content-Encoding'] = 'identity'
      headers['Content-Length'] = String(raw.length)
      res.writeHead(200, headers)
      res.end(raw)
    }
  }
  const readBody = (req: any): Promise<Record<string, unknown>> =>
    new Promise((resolve) => {
      let data = ''
      req.on('data', (chunk: Buffer) => {
        data += chunk.toString()
        if (data.length > 1e6) req.destroy()
      })
      req.on('end', () => {
        try {
          resolve(data ? (JSON.parse(data) as Record<string, unknown>) : {})
        } catch {
          resolve({})
        }
      })
      req.on('error', () => resolve({}))
    })

  return async function handler(req: any, res: any): Promise<void> {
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
        current: existsSync(currentFile) ? readings(currentFile) : null,
        versions: {
          [OLD_VERSION]: existsSync(versionFile(OLD_VERSION)) ? readings(versionFile(OLD_VERSION)) : null,
          [NEW_VERSION]: existsSync(versionFile(NEW_VERSION)) ? readings(versionFile(NEW_VERSION)) : null,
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
      json(res, 200, { ok: true, version, ...readings(file) })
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
      copyFileSync(src, path.join(runtimeDir, 'app.js'))
      const state = { current: normalized, switchedAt: new Date().toISOString(), reason: String(body.reason ?? 'control-switch') }
      writeState(state)
      json(res, 200, { ok: true, state, path: '/runtime/app.js', ...readings(path.join(runtimeDir, 'app.js')) })
      return
    }

    if (pathname === '/runtime/app.js' && req.method === 'GET') {
      sendScript(req, res, path.join(runtimeDir, 'app.js'), readState().current || OLD_VERSION)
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
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Content-Length': String(raw.length),
        'Access-Control-Allow-Origin': '*',
      })
      res.end(raw)
      return
    }

    json(res, 404, { ok: false, error: 'fixture route not found', path: pathname })
  }
}

export function scriptFixturePlugin(): Plugin {
  const runtimeDir = resolveRuntimeDir()
  const handler = createHandler(runtimeDir)
  return {
    name: 'chunk-station-script-fixture',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url || ''
        if (url.startsWith('/runtime') || url.startsWith('/__control')) {
          handler(req, res).catch((error: unknown) => {
            console.error('[script-fixture]', error)
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json' })
              res.end(JSON.stringify({ ok: false, error: String((error as Error)?.message || error) }))
            }
          })
          return
        }
        next()
      })
    },
  }
}
