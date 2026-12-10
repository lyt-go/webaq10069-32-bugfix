/**
 * 独立真实脚本夹具服务器（零依赖）。
 *
 *   node backend/generate-fixtures.mjs   # 首次：生成旧/新版脚本
 *   node backend/server.mjs              # 默认 127.0.0.1:8787
 *
 * 验收常用：
 *   curl -s -H 'Accept-Encoding: gzip' -o /tmp/old.gz -w '%{size_download}\n' \
 *     http://127.0.0.1:8787/runtime/versions/1.2.3/app.js
 *   curl -s -o /tmp/old.js -w '%{size_download}\n' \
 *     'http://127.0.0.1:8787/runtime/versions/1.2.3/app.js?__enc=identity'
 *   curl -s -X POST http://127.0.0.1:8787/__control/version -d '{"version":"new"}'
 */
import http from 'node:http'
import { createFixtureHandler } from './fixture-core.mjs'

const port = Number(process.env.PORT || 8787)
const host = process.env.HOST || '127.0.0.1'
const handler = createFixtureHandler()

const server = http.createServer((req, res) => {
  handler(req, res).catch((error) => {
    console.error('[fixture] handler error:', error)
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
      res.end(JSON.stringify({ ok: false, error: String(error?.message || error) }))
    }
  })
})

server.listen(port, host, () => {
  console.log(`[script-fixture] http://${host}:${port}  runtime=/workspace/backend/runtime`)
  console.log('[script-fixture] old: /runtime/versions/1.2.3/app.js  new: /runtime/versions/1.2.4/app.js')
  console.log('[script-fixture] mutable same path: /runtime/app.js (switch via POST /__control/version)')
})
