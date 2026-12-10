const { chromium } = require('playwright')
const CHROME = '/tmp/s11-tool-cache/playwright/chromium_headless_shell-1187/chrome-linux/headless_shell'
const BASE = 'http://127.0.0.1:5173'
const BAD = { id: 6, status: '已确认', pending: false, abnormal: false, 分片编号: 'SIZE-1230', 压缩前: '1.2.3KB', 压缩后: '0.5KB', 登记编号: 'SIZE-1230', 负责人: '张三', 生效版本: '1.2.3', 附注: 'x' }
;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const context = await browser.newContext({ acceptDownloads: true })
  const seed = await context.newPage()
  const errors = []
  seed.on('console', m => { if (m.type() === 'error') errors.push('SEED CONSOLE: ' + m.text()) })
  seed.on('pageerror', e => errors.push('SEED PAGEERROR: ' + e.message))
  await seed.goto(BASE + '/size', { waitUntil: 'domcontentloaded' })
  await seed.waitForFunction(() => localStorage.getItem('chunk-station:entries') !== null)
  const before = await seed.evaluate(() => JSON.parse(localStorage.getItem('chunk-station:entries')).size.map(r => r.id))
  console.log('seed page size ids before mutation:', before)
  await seed.evaluate((bad) => {
    const KEY = 'chunk-station:entries'
    const data = JSON.parse(localStorage.getItem(KEY) || '{}')
    data.size = (data.size || []).filter(r => r.id !== 6).concat([bad])
    localStorage.setItem(KEY, JSON.stringify(data))
  }, BAD)
  const after = await seed.evaluate(() => JSON.parse(localStorage.getItem('chunk-station:entries')).size.map(r => [r.id, r['压缩前']]))
  console.log('seed page size after mutation:', JSON.stringify(after))
  await seed.close()

  const page = await context.newPage()
  page.on('console', m => { if (m.type() === 'error') console.log('MAIN CONSOLE:', m.text()) })
  page.on('pageerror', e => console.log('MAIN PAGEERROR:', e.message))
  await page.goto(BASE + '/size', { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="size-governance-panel"]', { timeout: 10000 })
  const ids = await page.evaluate(() => {
    const raw = localStorage.getItem('chunk-station:entries')
    const d = JSON.parse(raw)
    return d.size.map(r => [r.id, r['压缩前'], r['生效版本']])
  })
  console.log('main page storage size rows:', JSON.stringify(ids))
  const panelRows = await page.locator('[data-testid^="size-original-row-"]').count()
  console.log('panel original rows count:', panelRows)
  const tableRows = await page.locator('[data-testid^="row-"]').count()
  console.log('generic table rows count:', tableRows)
  const govText = await page.locator('[data-testid="size-governance-panel"]').innerText().catch(e => 'no panel')
  console.log('panel snippet:', govText.slice(0, 600))
  await page.screenshot({ path: '/workspace/verify/out/debug-size.png', fullPage: true })
  console.log('errors:', errors)
  await browser.close()
})().catch(e => { console.error(e); process.exit(1) })
