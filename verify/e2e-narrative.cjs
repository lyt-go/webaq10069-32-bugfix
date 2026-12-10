/* 端到端验收：体积错读修复 + 原确认更正 + 版本收益（路径 A 受理 / 路径 B 待补→复查）。
 * 本机 headless-shell 的 waitForFunction 轮询偶发不回调，统一用 page.evaluate 轮询。
 * 运行：LD_LIBRARY_PATH=/workspace/verify/libs/usr/lib/aarch64-linux-gnu:... node e2e-narrative.cjs
 */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { chromium } = require('playwright')

const BASE = process.env.BASE || 'http://127.0.0.1:5173'
const OUT = path.join(__dirname, 'out')
fs.mkdirSync(OUT, { recursive: true })
const CHROME = '/tmp/s11-tool-cache/playwright/chromium_headless_shell-1187/chrome-linux/headless_shell'

let failures = 0
process.on('unhandledRejection', (e) => { console.error('UNHANDLED REJECTION:', e?.message || e) })
function check(name, cond, extra = '') {
  if (cond) console.log(`  ✅ ${name}`)
  else { failures++; console.error(`  ❌ ${name} ${extra}`) }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function pollEval(page, fn, arg, label, timeout = 30000, interval = 200) {
  const start = Date.now()
  let lastErr
  while (Date.now() - start < timeout) {
    try {
      const v = await page.evaluate(fn, arg)
      if (v) return v
    } catch (e) { lastErr = e }
    await sleep(interval)
  }
  throw new Error(`等待超时：${label} ${lastErr ? String(lastErr.message || lastErr) : ''}`)
}
const waitText = (page, selector, text, timeout) =>
  pollEval(page, ({ sel, tx }) => {
    const el = document.querySelector(sel)
    return Boolean(el) && (el.innerText || '').includes(tx)
  }, { sel: selector, tx: text }, `文本 ${selector} 含 ${text}`, timeout)
const waitAttr = (page, selector, attr, value, timeout) =>
  pollEval(page, ({ sel, at, val }) => {
    const el = document.querySelector(sel)
    return Boolean(el) && el.getAttribute(at) === val
  }, { sel: selector, at: attr, val: value }, `属性 ${selector}[${attr}=${value}]`, timeout)
const waitCount = (page, selector, n, timeout) =>
  pollEval(page, ({ sel, want }) => document.querySelectorAll(sel).length >= want, { sel: selector, want: n }, `数量 ${selector}>=${n}`, timeout)

async function control(version) {
  const res = await fetch(`${BASE}/__control/version`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version }),
  })
  if (!res.ok) throw new Error(`control ${version} failed ${res.status}`)
  return res.json()
}
async function scriptRead(url) {
  const res = await fetch(url)
  const buf = Buffer.from(await res.arrayBuffer())
  return {
    status: res.status, bytes: buf.length, version: res.headers.get('x-script-version'),
    sha: crypto.createHash('sha256').update(buf).digest('hex'),
    encoding: res.headers.get('content-encoding'),
  }
}

const BAD_SIZE = {
  id: 6, status: '已确认', pending: false, abnormal: false,
  分片编号: 'SIZE-1230', 压缩前: '1.2.3KB', 压缩后: '0.5KB',
  登记编号: 'SIZE-1230', 负责人: '张三', 生效版本: '1.2.3',
  附注: '旧版 app.js 人工登记；压缩前误填成 1.2.3KB（留有该笔登记的历史数据）',
}
const HANDED_COMPARE = {
  id: 6, status: '已确认', pending: false, abnormal: false,
  基准版本: '1.2.2', 对比版本: '1.2.3', 体积差异: '+0.7KB',
  登记编号: 'COMP-1230', 负责人: '张三', 生效版本: '1.2.3',
  附注: '已交给值班人李四；依据 SIZE-1230 的 1.2.3KB/0.5KB 错读生成对比',
}
const ORIGINAL_REPORT = {
  id: 6, status: '已确认', pending: false, abnormal: false,
  报告标题: '《1.2.3 旧版运行时脚本体积原报告》', 分析版本: '1.2.3',
  改善建议: '旧版 /runtime/app.js 真实响应：不压缩 1200 字节、gzip 653 字节',
  登记编号: 'REPO-1230', 负责人: '张三', 生效版本: '1.2.3',
  附注: '原确认 COMP-1230 订正所指原报告；脚本同路径 /runtime/app.js',
}

async function seedHistorical(context) {
  const page = await context.newPage()
  await page.goto(`${BASE}/size`, { waitUntil: 'domcontentloaded' })
  await pollEval(page, () => Boolean(localStorage.getItem('chunk-station:entries')), null, 'seed storage')
  await page.evaluate(({ bad, comp, rep }) => {
    const KEY = 'chunk-station:entries'
    const data = JSON.parse(localStorage.getItem(KEY) || '{}')
    data.size = (data.size || []).filter((r) => r.id !== 6).concat([bad])
    data.compare2 = (data.compare2 || []).filter((r) => r.id !== 6).concat([comp])
    data.report2 = (data.report2 || []).filter((r) => r.id !== 6).concat([rep])
    localStorage.setItem(KEY, JSON.stringify(data))
  }, { bad: BAD_SIZE, comp: HANDED_COMPARE, rep: ORIGINAL_REPORT })
  await page.close()
}

async function captureDownloads(page, n, action, tag) {
  const downloads = []
  const onDownload = (d) => downloads.push(d)
  page.on('download', onDownload)
  await action()
  const deadline = Date.now() + 20000
  while (downloads.length < n && Date.now() < deadline) await sleep(150)
  await sleep(500)
  page.off('download', onDownload)
  const saved = []
  for (let i = 0; i < downloads.length; i++) {
    const d = downloads[i]
    const name = `${tag}-${i}-${d.suggestedFilename()}`
    await d.saveAs(path.join(OUT, name))
    saved.push({ filename: d.suggestedFilename(), path: path.join(OUT, name) })
  }
  return saved
}
const readDownload = async (d) => fs.readFileSync(d.path, 'utf8').replace(/^﻿/, '')

const PAGE_LOGS = []
async function newContext(browser) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1100 } })
  context.on('page', (p) => {
    p.on('console', (m) => { if (m.type() === 'error') PAGE_LOGS.push(`console: ${m.text().slice(0, 300)}`) })
    p.on('pageerror', (e) => PAGE_LOGS.push(`pageerror: ${e.message}`))
  })
  return context
}
const $text = (page, sel) => page.locator(sel).innerText()
const $attr = (page, sel, attr) => page.locator(sel).getAttribute(attr)
const $count = (page, sel) => page.locator(sel).count()

async function scenario1(browser) {
  console.log('\n=== 场景一：历史错读复查 + 非法拒登 + 合法正常出数 ===')
  const context = await newContext(browser)
  await seedHistorical(context)
  const page = await context.newPage()
  await page.goto(`${BASE}/size`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="size-governance-panel"]')
  await waitCount(page, '[data-testid="size-original-row-6"]', 1)

  const badRowText = await $text(page, '[data-testid="size-original-row-6"]')
  check('历史坏行原值 1.2.3KB 可查', badRowText.includes('1.2.3KB'), badRowText.slice(0, 200))
  check('坏行核验结论为非法·不计入', (await $text(page, '[data-testid="size-verdict-6"]')).includes('非法'))
  check('主登记表该行带非法徽标', (await $attr(page, '[data-testid="table-size-badge-6"]', 'class')).includes('badge-bad'))
  check('主登记表保留无效原始输入 1.2.3KB', (await $text(page, '[data-testid="row-6"]')).includes('1.2.3KB'))

  const saved = (await $text(page, '[data-testid="gov-total-saved"]')).trim()
  check('总体积节省按严格规则=1947.8KB（坏笔未按1.2计入）', saved === '1947.8KB', `got ${saved}`)
  check('无效登记计数=1', (await $text(page, '[data-testid="gov-invalid-count"]')).trim() === '1')
  check('页面不再出现错读后的 1948.5 旧合计', !(await $text(page, 'body')).includes('1948.5'))

  const csvs = await captureDownloads(page, 1, () => page.locator('[data-testid="export-volume-summary-csv"]').click(), 's1-summary')
  const summaryCsv = await readDownload(csvs.find((d) => d.filename === 'volume-by-version.csv') || csvs[0])
  check('版本汇总 CSV 文件名正确', csvs.some((d) => d.filename === 'volume-by-version.csv'), csvs.map((d) => d.filename).join(','))
  check('CSV 1.2.3 版本行数字列全 0 且无效数=1', summaryCsv.includes('"1.2.3","0","0","0","0%","0","1"'), summaryCsv.split('\n').find((l) => l.startsWith('"1.2.3"')))
  check('CSV 保留原始 1.2.3KB 与原因', summaryCsv.includes('1.2.3KB') && summaryCsv.includes('多个小数点'))
  check('CSV 没有把坏笔改写成 1.2 的汇总', !/^"1\.2\.3","1\.2"/m.test(summaryCsv))

  await page.locator('[data-testid="open-create"]').click()
  await page.waitForSelector('[data-testid="create-modal"]')
  await page.fill('[data-testid="create-分片编号"]', 'SIZE-9001')
  await page.fill('[data-testid="create-压缩前"]', '1.2.3KB')
  await page.fill('[data-testid="create-压缩后"]', '0.5KB')
  await page.fill('[data-testid="create-登记编号"]', 'SIZE-9001')
  await page.fill('[data-testid="create-负责人"]', '测试员')
  await page.fill('[data-testid="create-生效版本"]', '1.2.3')
  await page.fill('[data-testid="create-附注"]', '非法小数两组')
  await page.locator('[data-testid="submit-create"]').click()
  await waitText(page, '[data-testid="create-form-error"]', '1.2.3KB')
  const errText = await $text(page, '[data-testid="create-form-error"]')
  check('非法 1.2.3KB 被拒并说明多小数点', errText.includes('1.2.3KB') && errText.includes('小数点'), errText)
  await sleep(300)
  check('非法登记未入库（无 row-7）', (await $count(page, '[data-testid="row-7"]')) === 0)
  check('localStorage size 仍为 6 条', await page.evaluate(() => JSON.parse(localStorage.getItem('chunk-station:entries')).size.length) === 6)

  await page.fill('[data-testid="create-压缩前"]', '1.2KB')
  await page.fill('[data-testid="create-压缩后"]', '0.5KB')
  await page.locator('[data-testid="submit-create"]').click()
  await page.waitForSelector('[data-testid="row-7"]', { timeout: 15000 })
  await page.waitForSelector('[data-testid="create-modal"]', { state: 'detached' }).catch(() => {})
  check('合法 1.2KB/0.5KB 正常登记展示', (await $text(page, '[data-testid="row-7"]')).includes('1.2KB') && (await $text(page, '[data-testid="row-7"]')).includes('0.5KB'))
  await pollEval(page, () => document.querySelector('[data-testid="gov-total-saved"]')?.innerText.trim() === '1948.5KB', null, '节省更新', 10000)
  check('合法 0.7KB 计入后总体积节省=1948.5KB', (await $text(page, '[data-testid="gov-total-saved"]')).trim() === '1948.5KB')
  check('新合法行核验通过', (await $text(page, '[data-testid="size-verdict-7"]')).includes('合法'))
  const orig7 = await $text(page, '[data-testid="size-original-row-7"]')
  check('新行原值回查显示 1.2KB → 0.5KB 节省0.7', orig7.includes('1.2KB') && orig7.includes('0.5KB') && orig7.includes('0.7KB'), orig7.slice(0, 200))
  await context.close()
}

async function scenario2PathA(browser) {
  console.log('\n=== 场景二：路径A 更正提交即受理 + 同路径替换复查 + 新交班导出正式收益 ===')
  await control('old')
  const oldRead = await scriptRead(`${BASE}/runtime/app.js?__enc=identity`)
  check('夹具同路径初始为旧版 1200B/1.2.3', oldRead.bytes === 1200 && oldRead.version === '1.2.3', JSON.stringify(oldRead))

  const context = await newContext(browser)
  await seedHistorical(context)
  const page = await context.newPage()
  await page.goto(`${BASE}/compare2`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="compare-correction-panel"]')

  const origRow = await $text(page, '[data-testid="original-confirmation-row-6"]')
  check('已发出原确认 COMP-1230 可回查人工输入 +0.7KB 与 1.2.3KB',
    origRow.includes('COMP-1230') && origRow.includes('+0.7KB') && origRow.includes('1.2.3KB'), origRow.slice(0, 300))

  await page.locator('[data-testid="correction-start-6"]').click()
  await page.waitForSelector('[data-testid="correction-modal"]')
  check('表单自动锚定原确认 #6', (await page.locator('[data-testid="correction-compare-select"]').inputValue()) === '6')
  check('表单自动关联坏尺寸登记 #6', (await page.locator('[data-testid="correction-size-select"]').inputValue()) === '6')
  check('表单自动关联原报告 #6', (await page.locator('[data-testid="correction-report-select"]').inputValue()) === '6')
  check('脚本版本预填 1.2.3', (await page.locator('[data-testid="correction-version"]').inputValue()) === '1.2.3')
  check('同路径地址预填 /runtime/app.js', (await page.locator('[data-testid="correction-url"]').inputValue()) === '/runtime/app.js')
  check('旧版固定地址预填', (await page.locator('[data-testid="correction-immutable-url"]').inputValue()).includes('/versions/1.2.3/app.js'))
  const snapshot = await $text(page, '[data-testid="correction-original-snapshot"]')
  check('快照保留旧版申请与原值', snapshot.includes('COMP-1230') && snapshot.includes('1.2.2') && snapshot.includes('1.2.3') && snapshot.includes('+0.7KB') && snapshot.includes('1.2.3KB'))

  await page.fill('[data-testid="correction-handler"]', '经办人甲')
  await page.locator('[data-testid="measurement-run"]').click()
  await waitAttr(page, '[data-testid="measurement-result"]', 'data-real', 'true', 40000)
  const meas = await $text(page, '[data-testid="measurement-result"]')
  check('实测含 gzip 653 字节（浏览器实收）', meas.includes('653'), meas.slice(0, 400))
  check('实测含不压缩 1200 字节', meas.includes('1200'))
  check('两次访问指纹一致', meas.includes('指纹一致：是'))
  check('实测含 gzip/不压缩两次访问记录', meas.includes('gzip 访问') && meas.includes('不压缩访问'))

  await page.fill('[data-testid="correction-note"]', '原确认错读源于 1.2.3KB 被宽松解析；现以旧版真实脚本两次实测与原报告提交更正。')
  await page.locator('[data-testid="correction-submit"]').click()
  await page.waitForSelector('[data-testid="correction-modal"]', { state: 'detached' })
  await waitText(page, '[data-testid="correction-top-message"]', '已受理')
  const cardTestid = await pollEval(page, () => document.querySelector('[data-testid^="correction-card-"]')?.getAttribute('data-testid') || null, null, '更正卡片')
  const cid = cardTestid.replace('correction-card-', '')
  check('更正 ID 生成', /^CORR-/.test(cid), cid)
  check('路径A 更正提交即受理', (await $text(page, `[data-testid="correction-status-${cid}"]`)).includes('已受理（提交即受理）'))
  check('受理条件①已受理', (await $attr(page, `[data-testid="correction-cond-accepted-${cid}"]`, 'data-met')) === 'true')
  check('受理条件②读数到齐', (await $attr(page, `[data-testid="correction-cond-readings-${cid}"]`, 'data-met')) === 'true')
  check('受理条件③值班人未收文', (await $attr(page, `[data-testid="correction-cond-notdelivered-${cid}"]`, 'data-met')) === 'true')

  // 同路径替换为新版后，从更正卡片发起完整复查（冻结旧指纹 -> 固定地址核验）
  await control('new')
  const newRead = await scriptRead(`${BASE}/runtime/app.js?__enc=identity`)
  check('同路径已替换为新版 2048B/1.2.4', newRead.bytes === 2048 && newRead.version === '1.2.4', JSON.stringify(newRead))
  await page.locator(`[data-testid="correction-recheck-${cid}"]`).click()
  await waitText(page, `[data-testid="correction-action-result-${cid}"]`, '复查通过', 40000)
  const recheckMsg = await $text(page, `[data-testid="correction-action-result-${cid}"]`)
  check('复查识别同路径替换并经旧版固定地址核验', recheckMsg.includes('替换') && recheckMsg.includes('1200') && recheckMsg.includes('653'), recheckMsg.slice(0, 500))
  check('复查未采用新版指纹', !recheckMsg.includes('7707ae1b'))
  const recheckStored = await page.evaluate((id) => {
    const c = JSON.parse(localStorage.getItem('chunk-station:corrections')).find((x) => x.id === id)
    return { method: c.acceptanceMethod, rechecks: c.rechecks.length, lastPassed: c.rechecks.at(-1)?.passed, viaImmutable: c.rechecks.at(-1)?.message.includes('旧版固定地址') }
  }, cid)
  check('复查记录落盘且通过、走了旧版固定地址', recheckStored.rechecks >= 1 && recheckStored.lastPassed === true && recheckStored.viaImmutable === true, JSON.stringify(recheckStored))

  // 新交班人在体积统计选取 1.2.3 并立即导出
  await page.goto(`${BASE}/size`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="size-governance-panel"]')
  await page.selectOption('[data-testid="gains-version-select"]', '1.2.3')
  const exports = await captureDownloads(page, 2, () => page.locator('[data-testid="export-version-gains"]').click(), 's2-gains')
  const jsonFile = exports.find((d) => d.filename.endsWith('.json'))
  const csvFile = exports.find((d) => d.filename.endsWith('.csv'))
  check('收益导出同时给 JSON 与 CSV', !!jsonFile && !!csvFile, exports.map((d) => d.filename).join(','))
  const report = JSON.parse(await readDownload(jsonFile))
  check('报告状态=正式', report.reportStatus === '正式', report.reportStatus)
  check('三条件快照 acceptedAtExport=true', report.conditions.acceptedAtExport === true &&
    report.conditions.correctionAccepted === true && report.conditions.oldReadingsComplete === true &&
    report.conditions.handoverFileDelivered === false, JSON.stringify(report.conditions))
  check('报告版本=1.2.3 且绑定本次更正', report.version === '1.2.3' && report.selectedCorrectionId === cid)
  const br = report.browserReadings[0]
  check('文件核到实际旧版 gzip 读数 653B', br && br.gzipWireBytes === 653, JSON.stringify(br))
  check('文件核到实际旧版不压缩读数 1200B', br && br.plainBytes === 1200)
  check('旧版指纹为 711cbacf 而非新版', br && br.gzipSha256.startsWith('711cbacf') && br.plainSha256.startsWith('711cbacf'), br?.gzipSha256)
  check('读数来源标注为浏览器实际收到的同发布响应', br && br.来源 === '浏览器实际收到的同发布响应')
  const corr0 = report.corrections[0]
  check('文件核到订正所指原报告标题', corr0.originalReport.title.includes('1.2.3 旧版运行时脚本体积原报告') && corr0.originalReport.id === 6)
  check('文件核到原确认编号 COMP-1230 与原值 +0.7KB', corr0.originalConfirmation.登记编号 === 'COMP-1230' && corr0.originalConfirmation.体积差异原值 === '+0.7KB')
  check('坏登记在无效区段且收益为合法口径', report.excludedInvalid.some((l) => l.id === 6 && l.压缩前原值 === '1.2.3KB') && report.formalGain !== null)
  const gainsCsv = await readDownload(csvFile)
  check('收益 CSV 含正式状态/653/1200/原报告/来源/坏原值', ['正式', '653', '1200', 'COMP-1230', '旧版运行时脚本体积原报告', '浏览器实际收到的同发布响应', '1.2.3KB'].every((s) => gainsCsv.includes(s)))
  check('体积页回执显示正式收益', (await page.locator('[data-testid^="receipt-status-"]').first().innerText()).includes('正式收益'))
  const receiptConds = await page.locator('[data-testid^="receipt-condition-"]').allInnerTexts()
  check('回执三条验收条件齐备',
    receiptConds.some((t) => t.includes('已受理：是')) &&
    receiptConds.some((t) => t.includes('旧版浏览器读数真实到齐') && t.includes('：是')) &&
    receiptConds.some((t) => t.includes('尚未收到文件：是')),
    receiptConds.join(' | '))
  const delivery = await page.evaluate((id) => JSON.parse(localStorage.getItem('chunk-station:corrections')).find((c) => c.id === id).delivery, cid)
  check('交班人/值班人收文状态保持未发送', delivery.state === '未发送', JSON.stringify(delivery))
  await context.close()
  await control('old')
}

async function scenario3PathB(browser) {
  console.log('\n=== 场景三：路径B 待补文件 -> 从文件对原报告实际复查 -> 重新导出正式收益 ===')
  await control('old')
  const context = await newContext(browser)
  await seedHistorical(context)

  const cap = await context.newPage()
  await cap.goto(`${BASE}/script-capture?url=${encodeURIComponent('/runtime/app.js')}&version=1.2.3`, { waitUntil: 'networkidle' })
  await waitAttr(cap, '[data-testid^="capture-result-"]', 'data-real', 'true', 40000)
  const capText = await $text(cap, '[data-testid^="capture-result-"]')
  check('另一标签捕获到旧版 653/1200 且指纹一致', capText.includes('653') && capText.includes('1200') && capText.includes('指纹一致：是'))
  await cap.close()

  await control('new')
  const newRead = await scriptRead(`${BASE}/runtime/app.js?__enc=identity`)
  check('替换后同路径是新版同名脚本', newRead.bytes === 2048 && newRead.sha.startsWith('7707ae1b'))

  const page = await context.newPage()
  await page.goto(`${BASE}/compare2`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="compare-correction-panel"]')
  await page.locator('[data-testid="correction-start-6"]').click()
  await page.waitForSelector('[data-testid="correction-modal"]')
  await page.fill('[data-testid="correction-handler"]', '经办人乙')
  await page.fill('[data-testid="correction-note"]', '旧版读数待独立确认；先保持旧版申请与原值提交，随后从收益文件发起复查。')
  await page.locator('[data-testid="correction-submit"]').click()
  await page.waitForSelector('[data-testid="correction-modal"]', { state: 'detached' })
  await waitText(page, '[data-testid="correction-top-message"]', '待补')
  const cardTestid = await pollEval(page, () => document.querySelector('[data-testid^="correction-card-"]')?.getAttribute('data-testid') || null, null, '待补更正卡片')
  const cid = cardTestid.replace('correction-card-', '')
  check('路径B 更正状态=待补', (await $text(page, `[data-testid="correction-status-${cid}"]`)).includes('待补'))

  await page.goto(`${BASE}/size`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="size-governance-panel"]')
  await page.selectOption('[data-testid="gains-version-select"]', '1.2.3')
  const pendingDownloads = await captureDownloads(page, 2, () => page.locator('[data-testid="export-version-gains"]').click(), 's3-pending')
  const pJson = pendingDownloads.find((d) => d.filename.endsWith('.json'))
  const pCsv = pendingDownloads.find((d) => d.filename.endsWith('.csv'))
  const pendingReport = JSON.parse(await readDownload(pJson))
  check('首次交付的是待补文件', pendingReport.reportStatus === '待补', pendingReport.reportStatus)
  check('待补件 formalGain=null（不得读成正常收益）', pendingReport.formalGain === null)
  check('待补件条件①更正未受理、②读数未齐、③未交付',
    pendingReport.conditions.correctionAccepted === false &&
    pendingReport.conditions.oldReadingsComplete === false &&
    pendingReport.conditions.handoverFileDelivered === false)
  check('待补件不含浏览器实测读数（防止新版同名脚本混入）', Array.isArray(pendingReport.browserReadings) && pendingReport.browserReadings.length === 0)
  check('待补件仍列出坏登记原值', pendingReport.excludedInvalid.some((l) => l.id === 6 && l.压缩前原值 === '1.2.3KB'))
  const pCsvText = await readDownload(pCsv)
  check('待补 CSV 明示不得计入正常收益', pCsvText.includes('待补（复查通过前不得计入正常收益）'))
  const receiptId = await pollEval(page, () => document.querySelector('[data-testid^="gain-receipt-"]')?.getAttribute('data-testid')?.replace('gain-receipt-', '') || null, null, '待补回执')
  check('回执显示待补横幅', await page.locator(`[data-testid="receipt-pending-banner-${receiptId}"]`).isVisible())
  check('回执状态徽标=待补', (await $text(page, `[data-testid="receipt-status-${receiptId}"]`)).includes('待补'))
  const recheckBtn = page.locator(`[data-testid="receipt-recheck-${receiptId}"]`)
  check('待补文件提供“从该文件对应原报告发起实际复查”入口', await recheckBtn.isVisible())
  check('复查入口标明所对应原报告', (await $text(page, `[data-testid="receipt-report-ref-${receiptId}"]`)).includes('1.2.3 旧版运行时脚本体积原报告'))

  await recheckBtn.click()
  await waitText(page, `[data-testid="receipt-recheck-result-${receiptId}"]`, '复查通过', 45000)
  const rcMsg = await $text(page, `[data-testid="receipt-recheck-result-${receiptId}"]`)
  check('复查真实访问并识别同名脚本替换', rcMsg.includes('替换') && rcMsg.includes('1200') && rcMsg.includes('653'), rcMsg.slice(0, 600))
  const after = await page.evaluate((id) => {
    const c = JSON.parse(localStorage.getItem('chunk-station:corrections')).find((x) => x.id === id)
    return { status: c.status, method: c.acceptanceMethod, real: c.measurement?.real, gzip: c.measurement?.gzip?.wireBytes, plain: c.measurement?.plain?.decodedBytes, sha: c.measurement?.plain?.sha256?.slice(0, 16), path: c.measurement?.scriptPath, rechecks: c.rechecks.length, lastMsg: c.rechecks.at(-1)?.message }
  }, cid)
  check('复查后更正已受理（recheck）', after.status === '已受理' && after.method === 'recheck', JSON.stringify(after))
  check('旧版读数真实到齐 653/1200 且指纹 711cbacf', after.real === true && after.gzip === 653 && after.plain === 1200 && after.sha === '711cbacf5517c689', JSON.stringify(after))
  check('实测绑定旧版固定地址路径而非新版同路径', String(after.path).includes('/versions/1.2.3/app.js'), String(after.path))
  check('复查记录落盘', after.rechecks >= 1)
  check('复查结论明确拒绝新版顶替', String(after.lastMsg).includes('新版同名脚本读数未被采用') || String(after.lastMsg).includes('替换'))

  const formalDownloads = await captureDownloads(page, 2, () => page.locator('[data-testid="export-version-gains"]').click(), 's3-formal')
  const fJson = formalDownloads.find((d) => d.filename.endsWith('.json'))
  const fReport = JSON.parse(await readDownload(fJson))
  check('复查后新导出为正式收益', fReport.reportStatus === '正式', fReport.reportStatus)
  check('正式件三条件成立且未交付', fReport.conditions.acceptedAtExport === true &&
    fReport.conditions.correctionAccepted === true && fReport.conditions.oldReadingsComplete === true &&
    fReport.conditions.handoverFileDelivered === false, JSON.stringify(fReport.conditions))
  const fbr = fReport.browserReadings[0]
  check('正式文件核到实际旧版响应读数与指纹', fbr && fbr.gzipWireBytes === 653 && fbr.plainBytes === 1200 && fbr.plainSha256.startsWith('711cbacf'), JSON.stringify(fbr))
  check('正式文件未混入新版同名脚本读数', fbr && !fbr.plainSha256.startsWith('7707ae1b') && fbr.scriptPath.includes('1.2.3'))
  check('正式文件含订正所指原报告与原确认', fReport.corrections[0].originalReport.title.includes('旧版运行时脚本体积原报告') && fReport.corrections[0].originalConfirmation.登记编号 === 'COMP-1230')
  check('体积页保留两份回执（待补原件 + 正式件）', (await $count(page, '[data-testid^="gain-receipt-"]')) === 2)
  const statuses = await page.locator('[data-testid^="receipt-status-"]').allInnerTexts()
  check('回执中同时存在待补与正式状态', statuses.some((t) => t.includes('待补')) && statuses.some((t) => t.includes('正式收益')), statuses.join(' || '))
  await context.close()
  await control('old')
}

async function main() {
  const browser = await chromium.launch({
    headless: true, executablePath: CHROME,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  try {
    await scenario1(browser)
    await scenario2PathA(browser)
    await scenario3PathB(browser)
  } catch (e) {
    failures++
    console.error('场景执行异常：', e)
    if (PAGE_LOGS.length) console.error('浏览器日志:\n' + PAGE_LOGS.slice(-20).join('\n'))
  } finally {
    await browser.close()
  }
  console.log(`\n===== 验收结果：${failures === 0 ? '全部通过' : failures + ' 项失败'} =====`)
  process.exit(failures === 0 ? 0 : 1)
}
main()
