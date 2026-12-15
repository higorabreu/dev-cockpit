// node cues.cjs <shot> <out.json>: writes the sound cues of a shot, with LANG_PROMO=pt for Portuguese
const { chromium } = require('playwright')
const path = require('node:path')
const fs = require('node:fs')
const [shot, out] = process.argv.slice(2)
const lang = process.env.LANG_PROMO === 'pt' ? 'pt' : 'en'
;(async () => {
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
  page.on('pageerror', (e) => console.error('pageerror', String(e)))
  await page.goto(`file://${path.join(__dirname, 'index.html')}?shot=${shot}&fmt=${process.env.FMT === 'v' ? 'v' : 'h'}&lang=${lang}`)
  await page.waitForFunction(() => window.ready === true, null, { timeout: 30000 })
  const cues = await page.evaluate(() => ({ duration: window.duration, cues: window.soundCues(), motion: window.cameraMotion(0.01) }))
  fs.writeFileSync(out, JSON.stringify(cues, null, 1))
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
