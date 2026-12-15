// node render.cjs <shot> <h|v> <outdir> [from] [to] [step]: saves each frame as a PNG
const { chromium } = require('playwright')
const path = require('node:path')
const fs = require('node:fs')
const [shot, fmt, out, from = '0', to, step] = process.argv.slice(2)
const lang = process.env.LANG_PROMO === 'pt' ? 'pt' : 'en'
const size = fmt === 'v' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }
;(async () => {
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 })
  page.on('console', (m) => m.type() === 'error' && console.error('console', m.text()))
  page.on('pageerror', (e) => console.error('pageerror', String(e)))
  await page.goto(`file://${path.join(__dirname, 'index.html')}?shot=${shot}&fmt=${fmt}&lang=${lang}`)
  await page.waitForFunction(() => window.ready === true, null, { timeout: 30000 })
  const duration = await page.evaluate(() => window.duration)
  const end = to ? Number(to) : duration
  const dt = step ? Number(step) : 1 / 30
  let n = Math.round(Number(from) / dt)
  const started = Date.now()
  for (let t = Number(from); t < end - 1e-6; t += dt) {
    await page.evaluate((time) => window.renderAt(time), t)
    await page.screenshot({ path: path.join(out, `${String(n).padStart(5, '0')}.png`) })
    n += 1
  }
  console.log(`frames ${n} in ${((Date.now() - started) / 1000).toFixed(1)} s`)
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
