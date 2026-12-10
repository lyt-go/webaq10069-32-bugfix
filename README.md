# 资源拆包站

登记模块拆包记录，核对分片前后的加载体积与下载耗时变化。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 模块登记 | `module` | 模块登记 | 模块路径、导出符号、依赖数量 |
| 拆分策略 | `split` | 拆分策略 | 策略名称、分割依据、产出数量 |
| 导入图谱 | `imports` | 导入图谱 | 源模块、目标模块、导入方式 |
| 公共抽离 | `shared` | 公共抽离 | 抽离模块、复用次数、抽离体积 |
| 供应商库 | `vendor` | 供应商库 | 库名、版号、按需状态 |
| 入口清单 | `entry` | 入口清单 | 入口路径、挂载路由、首次加载 |
| 动态导入 | `dynamic` | 动态导入 | 目标模块、导入条件、触发方式 |
| 体积统计 | `size` | 体积统计 | 分片编号、压缩前、压缩后 |
| 死码检测 | `dead` | 死码检测 | 文件路径、函数名、引用链 |
| 循环依赖 | `cycled` | 循环依赖 | 起始模块、循环路径、依赖长度 |
| CSS抽离 | `extract` | CSS抽离 | 样式文件、提取规则、生成路径 |
| 文件名哈希 | `hashes` | 文件名哈希 | 原始路径、哈希算法、指纹字符 |
| 运行时块 | `runtime` | 运行时块 | 块标识、包含清单、更新标记 |
| 异步分块 | `async_chunk` | 异步分块 | 分块名称、触发路由、预加载标记 |
| 源码映射 | `sourcemap` | 源码映射 | 源映射文件、映射类型、覆盖模块 |
| 拆包报告 | `report2` | 拆包报告 | 报告标题、分析版本、改善建议 |
| 版本对比 | `compare2` | 版本对比 | 基准版本、对比版本、体积差异 |
| 压缩实验 | `brotli` | 压缩实验 | 算法名称、原体积、压缩体积 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `chunk-station:entries` 这一项，或调用 `resetModule(模块)`。

## 体积尺寸统一解析与版本更正验收

- 尺寸读数只有一份严格规则：`frontend/src/domain/size-format.ts` 的 `parseSize`。
  数字至多一个小数点，单位仅 `KB/K`、`MB/M`（MB×1024）；`1.2.3KB` 一律判非法，
  原始字符串保留、绝不被 `parseFloat` 错读成 `1.2`。体积登记校验、总体积节省、
  各版本汇总、`volume-by-version.csv` 与新版本收益导出全部走它；非法历史登记在
  「体积统计」页的原值核验表与 CSV「无效原值与原因」列可查，且不进入任何合计。
- 「体积统计」页新增 `SizeGovernancePanel`：原值核验、严格口径总节省、
  「导出版本汇总CSV」、按版本「导出版本收益」（JSON+CSV）、收益回执与
  「从该文件对应原报告发起实际复查」入口、审计回查。
- 「版本对比」页新增 `CompareCorrectionPanel`：对已发出的原确认（compare2 已确认行）
  「从原确认点更正」，快照原确认采用的人工输入与原值、关联拆包报告与尺寸登记，
  绑定旧版真实脚本的 gzip/不压缩两次浏览器实测（`src/api/script-measure.ts`，
  含字节数、Content-Encoding/Length、SHA-256 指纹与版本头），生成更正记录与
  三条件验收清单（更正已受理 / 旧版读数真实到齐 / 值班人尚未收到文件）。
  更正可在提交时证据齐备即受理（路径 A），也可先交付「待补」收益文件，
  再从回执对原报告发起真实复查（路径 B）；同路径被另一版本同名脚本替换时，
  指纹/版本不符的响应不得顶替，复查会改走旧版不可变地址核验。
- 工作流数据（实测、更正、回执、审计）保存在独立 localStorage 键
  `chunk-station:script-measurements|corrections|gain-receipts|audit-events`，
  另一标签的捕获页路由为 `/script-capture`（支持 `?url=&version=` 自动捕获，
  经 BroadcastChannel 实时回传工作台）。
- 真实脚本夹具在 `backend/`：`node backend/generate-fixtures.mjs` 生成确定性的
  旧版 `1.2.3`（1200B，gzip 653B，指纹 `711cbacf…`）与新版 `1.2.4`（2048B，
  指纹 `7707ae1b…`）；`node backend/server.mjs` 在 `127.0.0.1:8787` 提供
  `/runtime/app.js`（可经 `POST /__control/version` 在 old/new 间替换同一路径）、
  `/runtime/versions/<version>/app.js` 不可变快照与 gzip 协商。`npm run dev` 时
  Vite 插件 `frontend/src/plugins/script-fixture.ts` 已把同一夹具同源挂到
  `http://127.0.0.1:5173/runtime`，页面默认填 `/runtime/app.js` 即可实测。
- 端到端验收脚本与证据见 `verify/README.md`（81 项断言全部通过）。
