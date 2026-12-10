const { chromium } = require('playwright')
const CHROME = '/tmp/s11-tool-cache/playwright/chromium_headless_shell-1187/chrome-linux/headless_shell'
const BASE = 'http://127.0.0.1:5173'
const BAD = { id: 6, status: '已确认', pending: false, abnormal: false, 分片编号: 'SIZE-1230', 压缩前: '1.2.3KB', 压缩后: '0.5KB', 登记编号: 'SIZE-1230', 负责人: '张三', 生效版本: '1.2.3', 附注: 'x' }
const COMP = { id: 6, status: '已确认', pending: false, abnormal: false, 基准版本: '1.2.2', 对比版本: '1.2.3', 体积差异: '+0.7KB', 登记编号: 'COMP-1230', 负责人: '张三', 生效版本: '1.2.3', 附注: 'x' }
const REP = { id: 6, status: '已确认', pending: false, abnormal: false, 报告标题: '《1.2.3 旧版运行时脚本体积原报告》', 分析版本: '1.2.3', 改善建议: 'x', 登记编号: 'REPO-1230', 负责人: '张三', 生效版本: '1.2.3', 附注: 'x' }
async function waitForText(page, selector, text, timeout = 30000) {
  await page.waitForFunction(({ sel, tx }) => {
    const el = document.querySelector(sel)
    return Boolean(el) && (el.innerText || '').includes(tx)
  }, { sel: selector, tx: text }, { timeout })
}
;(async () => {
  // reset fixture old via node fetch
  await fetch(`${BASE}/__control/version`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: 'old' }) })
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] })
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1100 } })
  const seed = await context.newPage()
  await seed.goto(BASE + '/size', { waitUntil: 'domcontentloaded' })
  await seed.waitForFunction(() => localStorage.getItem('chunk-station:entries') !== null)
  await seed.evaluate(({ bad, comp, rep }) => {
    const d = JSON.parse(localStorage.getItem('chunk-station:entries'))
    d.size = d.size.filter(r => r.id !== 6).concat([bad])
    d.compare2 = d.compare2.filter(r => r.id !== 6).concat([comp])
    d.report2 = d.report2.filter(r => r.id !== 6).concat([rep])
    localStorage.setItem('chunk-station:entries', JSON.stringify(d))
  }, { bad: BAD, comp: COMP, rep: REP })
  await seed.close()
  const page = await context.newPage()
  page.on('pageerror', e => console.log('PAGEERROR:', e.message))
  await page.goto(BASE + '/compare2', { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="compare-correction-panel"]')
  await page.locator('[data-testid="correction-start-6"]').click()
  await page.waitForSelector('[data-testid="correction-modal"]')
  await page.fill('[data-testid="correction-handler"]', '经办人甲')
  await page.locator('[data-testid="measurement-run"]').click()
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="measurement-result"]')
    return el && el.getAttribute('data-real') === 'true'
  }, { timeout: 30000 })
  await page.fill('[data-testid="correction-note"]', '原确认错读源于 1.2.3KB 被宽松解析；现以旧版真实脚本两次实测与原报告提交更正。')
  await page.locator('[data-testid="correction-submit"]').click()
  await page.waitForSelector('[data-testid="correction-modal"]', { state: 'detached' })
  console.log('modal detached, calling arg predicate...')
  const diag = await page.evaluate(({ sel, tx }) => {
    const el = document.querySelector(sel)
    return { sel, tx, found: !!el, text: el?.innerText || null, includes: (el?.innerText || '').includes(tx) }
  }, { sel: '[data-testid="correction-top-message"]', tx: '已受理' })
  console.log('ARG PREDICATE:', JSON.stringify(diag))
  const noarg = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="correction-top-message"]')
    return { found: !!el, text: el?.innerText || null }
  })
  console.log('NOARG:', JSON.stringify(noarg).slice(0, 300))
  await browser.close()
})().catch(e => { console.error('FAIL', e.message); process.exit(1) })
