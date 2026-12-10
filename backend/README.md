# 真实脚本夹具（版本更正验收）

为「版本对比错读 → 原确认点更正 → 版本收益导出」验收提供确定性的真实脚本响应：

- `runtime/versions/1.2.3/app.js`：旧版真实脚本（1200 字节，gzip 后 653 字节，SHA-256 前缀 `711cbacf…`）
- `runtime/versions/1.2.4/app.js`：新版同名脚本（2048 字节，gzip 后 788 字节，SHA-256 前缀 `7707ae1b…`）
- `runtime/app.js`：**同一路径**的当前脚本，初始为旧版；可通过控制接口在旧/新版之间替换，模拟“同一路径后来被新版替换”
- `runtime/state.json`：当前切换状态

## 启动

```bash
node backend/generate-fixtures.mjs   # 重新生成（会重置 runtime/app.js 为旧版）
node backend/server.mjs              # http://127.0.0.1:8787
```

前端 `npm run dev` 时，Vite 插件（`frontend/src/plugins/script-fixture.ts`）已把同一套夹具
同源挂载到 `http://127.0.0.1:5173/runtime/...` 与 `/__control/...`，页面内实测默认填
`/runtime/app.js` 即可，无需另启 8787。

## 两次访问验收（gzip 与不压缩）

```bash
# gzip 访问：响应头 Content-Encoding: gzip，Content-Length=653
curl -s -H 'Accept-Encoding: gzip' -D - -o /tmp/old.gz \
  http://127.0.0.1:8787/runtime/versions/1.2.3/app.js

# 不压缩访问：?__enc=identity 强制 identity，Content-Length=1200
curl -s -D - -o /tmp/old.js \
  'http://127.0.0.1:8787/runtime/versions/1.2.3/app.js?__enc=identity'

# 把同一路径替换为新版（另一标签此前取得的旧版响应不受影响，指纹已绑定到更正记录）
curl -s -X POST http://127.0.0.1:8787/__control/version \
  -H 'Content-Type: application/json' -d '{"version":"new"}'

# 切回旧版
curl -s -X POST http://127.0.0.1:8787/__control/version \
  -H 'Content-Type: application/json' -d '{"version":"old"}'
```

浏览器 `fetch` 不能手工设置 `Accept-Encoding`（禁止头），由浏览器自动协商 gzip；
页面实测通过 `PerformanceResourceTiming.encodedBodySize` 与 `Content-Length` 取得浏览器
实际收到的压缩字节，并用 `crypto.subtle` 计算解压后 SHA-256，两次访问指纹一致才认定
“同一真实脚本、读数真实到齐”。
