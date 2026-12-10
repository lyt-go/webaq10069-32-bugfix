# 验收脚本与证据

本目录是本次修复的独立验证工作区（与 `frontend/` 工程分离）：

- `e2e-narrative.cjs`：Playwright（headless chromium-shell，使用本机 `libs/` 内解压的
  Debian 依赖库）走完题述全部三条链路，共 81 项断言：
  1. 历史数据中保留的 `1.2.3KB / 0.5KB` 登记：原值可查、判非法、总体积节省按
     1947.8KB（不含坏笔的 0.7KB）；版本汇总 CSV 该行数字列为 0、无效列保留原值与原因；
     页面表单拒绝 `1.2.3KB`（提示多个小数点），再提交合法 `1.2KB / 0.5KB` 正常出数，
     总节省变为 1948.5KB。
  2. 路径 A：从已确认的 `COMP-1230` 原确认点更正，表单自动锚定原确认/坏尺寸登记/原报告；
     对 `/runtime/app.js` 做 gzip+不压缩两次真实访问（653B/1200B，SHA-256 `711cbacf…`
     双访一致），提交即受理；随后把同路径切换为新版（2048B，`7707ae1b…`），
     从更正卡片复查识别替换并经旧版固定地址核验通过；新交班人在 `/size` 导出
     版本收益 JSON+CSV，三条件快照成立（更正已受理、读数到齐、未交付值班人），
     文件含旧版实测读数、`COMP-1230` 原值 `+0.7KB` 与原报告《1.2.3 旧版运行时脚本体积原报告》。
  3. 路径 B：另一标签捕获旧版后把同路径替换为新版；经办人不绑实测提交「待补」更正；
     首次导出的收益文件为待补件（`formalGain=null`、无浏览器读数、明示不得计入正常收益）；
     从回执上的「从该文件对应原报告发起实际复查」按钮发起两次访问，拒绝新版同名脚本顶替、
     经旧版固定地址取得 653/1200 与 `711cbacf…`，更正转已受理；再次导出得到正式收益，
     两份回执（待补原件 + 正式件）并存。
- `debug-*.cjs`：排障脚本（种子、提交、轮询），可忽略。
- `out/`：运行中下载的 CSV/JSON 证据与截图。
- `libs/`、`debs/`、`apt/`：无 root 环境下为 headless Chromium 准备的本地依赖库。

## 运行

```bash
# 1) 启动前端（Vite 已内置 /runtime 夹具插件，默认 127.0.0.1:5173）
cd /workspace/frontend && npm run dev

# 2) 运行端到端验收（aarch64 本机需要 LD_LIBRARY_PATH 指向解压的依赖）
cd /workspace/verify
LD_LIBRARY_PATH=/workspace/verify/libs/usr/lib/aarch64-linux-gnu:\
/workspace/verify/libs/lib/aarch64-linux-gnu node e2e-narrative.cjs
```

独立夹具服务器（可选，端口 8787）：`node /workspace/backend/server.mjs`。

解析规则的纯单元断言曾用 esbuild 打包 `src/domain/size-format.ts` 后直接 node 断言
（`1.2.3KB` 非法、`1.2KB/0.5KB` 合法、`2.5MB=2560KB`、坏行 `savedKB=null`）。
