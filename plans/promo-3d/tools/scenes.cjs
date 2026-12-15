// The README clips. Each has the settings it starts with, an off-camera setup and the recorded run; the
// marks it sets are what clips.py times its cuts, zooms and captions by.
const connections = {
  github: { url: 'http://localhost:18877' },
  jira: { url: 'http://localhost:18876', email: 'ana@example.com' },
}

// Opens the projects as tabs in this order and closes the tab the window started with
async function tabs(c, names) {
  await c.show()
  for (const name of names) await c.search(name, 5)
  await c.page.keyboard.press('Alt+1')
  await c.sleep(400)
  await c.page.keyboard.press('Control+Shift+W')
  await c.sleep(800)
  await c.page.keyboard.press(`Alt+${names.length}`)
  await c.sleep(400)
}

const clearScreen = async (c) => {
  await c.type('clear\n', 5)
  await c.sleep(500)
}

const claudeReady = (c) =>
  c.waitFor(async () => /accept edits on/.test(await c.screenText()), 60000, 'claude ready')

const railButton = (c, label) => c.page.locator(`#rail button[aria-label^="${label}"]`)

// The Work screen fetched once, so its lists and the rail's dot are there when the clip starts
async function warmWork(c) {
  await c.page.keyboard.press('Control+Shift+M')
  await c.sleep(3500)
  await c.page.keyboard.press('Escape')
  await c.sleep(800)
}

// Holds the wheel's key, picks a category with an arrow and moves down its list to the item named
async function holdMenu(c, arrow, item, settle = 800) {
  const list = () =>
    c.page.evaluate(() =>
      [...document.querySelectorAll('.list .it')].map((n) => ({
        label: n.querySelector('.l')?.textContent ?? '',
        on: n.classList.contains('on'),
      })),
    )
  await c.page.keyboard.down('ControlRight')
  await c.sleep(settle)
  await c.page.keyboard.press(arrow)
  await c.sleep(settle)
  const items = await list()
  const from = items.findIndex((entry) => entry.on)
  const to = items.findIndex((entry) => entry.label.startsWith(item))
  if (from < 0 || to < 0) throw new Error(`invariant: ${item} not in the wheel's list`)
  for (let i = 0; i < (to - from + items.length) % items.length; i++) {
    await c.page.keyboard.press('ArrowDown')
    await c.sleep(450)
  }
  await c.sleep(settle / 2)
  console.log('WHEEL', (await list()).find((entry) => entry.on)?.label)
  await c.page.keyboard.up('ControlRight')
}

module.exports = {
  hero: {
    settings: { connections },
    async setup(c) {
      await tabs(c, ['acme-web', 'acme-api'])
      // acme-api goes back to the recent projects the wheel lists; the clip opens it from there
      await c.page.keyboard.press('Control+Shift+W')
      await c.sleep(800)
      await c.panel(true)
      await warmWork(c)
      await clearScreen(c)
      await c.type('git log --oneline -3\n', 5)
      await c.sleep(800)
      await c.shot('setup')
    },
    async run(c) {
      const { page, sleep, mark, shot } = c
      await sleep(1500)
      const work = await c.centerOf(railButton(c, 'Work'))
      await c.glide(work.x, work.y, 600)
      mark('work-hover')
      await sleep(1300)
      await shot('work-hover')
      await c.click(work.x, work.y, 100)
      mark('work')
      await c.park()
      await sleep(1800)
      await shot('work')
      for (let i = 0; i < 2; i++) {
        await page.keyboard.press('ArrowRight')
        await sleep(500)
      }
      mark('tasks')
      await sleep(1000)
      await page.keyboard.press('Control+C')
      mark('copy')
      await sleep(1200)
      await shot('copy')
      await page.keyboard.press('Escape')
      await sleep(500)
      mark('wheel-project')
      await holdMenu(c, 'ArrowRight', 'acme-api')
      mark('project')
      await sleep(1300)
      await shot('project')
      mark('wheel-agent')
      await holdMenu(c, 'ArrowDown', 'Start Claude')
      mark('claude-start')
      await claudeReady(c)
      await sleep(800)
      mark('claude-ready')
      await page.keyboard.press('Control+Shift+V')
      await sleep(300)
      await c.type(
        ': validate the email and password in src/signup.js, add tests, run npm test',
        22,
      )
      await sleep(400)
      await page.keyboard.press('Enter')
      mark('prompt-sent')
      await sleep(2500)
      await shot('working')
      await page.keyboard.press('Control+PageUp')
      mark('other-tab')
      await sleep(600)
      await c.type('npm test\n', 70)
      await sleep(2500)
      await shot('tests')
      await c.waitFor(
        async () => (await page.$$eval('.tab .pip.needs-you', (n) => n.length)) > 0,
        240000,
        'needs-you',
      )
      mark('needs-you')
      await sleep(1600)
      await shot('needs-you')
      await c.glide(c.W - 14 - 190, 14 + 38, 700)
      await sleep(400)
      c.clickNotification()
      mark('clicked')
      await sleep(300)
      await c.park()
      await sleep(1500)
      await shot('back')
      await page.keyboard.press('Enter')
      mark('approve')
      await sleep(1800)
      await shot('approved')
      c.toggle()
      mark('hide')
      await sleep(1300)
      c.toggle()
      mark('show')
      await sleep(1500)
    },
  },

  promoReview: {
    settings: {
      opacity: 1,
      window: { heightRatio: 1, restoreTabs: false },
      review: { layout: 'side', sideRatio: 0.5 },
    },
    async setup(c) {
      await tabs(c, ['acme-api'])
      await c.panel(false)
      // the review opens on another file, so the click on signup.js visibly moves to it
      await c.page.keyboard.press('Control+Shift+D')
      await c.sleep(1500)
      await c.page.locator('.tabview.active .review .rv-file', { hasText: 'signup.test.js' }).click()
      await c.sleep(800)
      await c.page.keyboard.press('Control+Shift+D')
      await c.sleep(800)
      await clearScreen(c)
      await c.type('git status --short\n', 5)
      await c.sleep(1200)
    },
    async run(c) {
      const { page, sleep, mark } = c
      await sleep(1500)
      await page.keyboard.press('Control+Shift+D')
      mark('review')
      await sleep(2500)
      const review = page.locator('.tabview.active .review')
      const file = await c.centerOf(review.locator('.rv-file', { hasText: 'signup.js' }))
      await c.click(file.x, file.y, 700)
      mark('file')
      await sleep(2200)
      const first = await c.centerOf(review.locator('.rv-row', { hasText: 'MIN_PASSWORD = 12' }))
      await c.click(first.x, first.y, 700)
      mark('select')
      await sleep(900)
      await c.park()
      await page.keyboard.press('c')
      mark('comment')
      await sleep(700)
      await c.type('12 is too strict for now, use 10', 55)
      await sleep(500)
      const save = await c.centerOf(review.locator('.rv-editor .rv-primary'))
      await c.click(save.x, save.y, 650)
      mark('saved')
      await sleep(2500)
    },
  },

  promoReviewPt: {
    settings: {
      language: 'pt-BR',
      opacity: 1,
      window: { heightRatio: 1, restoreTabs: false },
      review: { layout: 'side', sideRatio: 0.5 },
    },
    async setup(c) {
      await tabs(c, ['acme-api'])
      await c.panel(false)
      // the review opens on another file, so the click on signup.js visibly moves to it
      await c.page.keyboard.press('Control+Shift+D')
      await c.sleep(1500)
      await c.page.locator('.tabview.active .review .rv-file', { hasText: 'signup.test.js' }).click()
      await c.sleep(800)
      await c.page.keyboard.press('Control+Shift+D')
      await c.sleep(800)
      await clearScreen(c)
      await c.type('git status --short\n', 5)
      await c.sleep(1200)
    },
    async run(c) {
      const { page, sleep, mark } = c
      await sleep(1500)
      await page.keyboard.press('Control+Shift+D')
      mark('review')
      await sleep(2500)
      const review = page.locator('.tabview.active .review')
      const file = await c.centerOf(review.locator('.rv-file', { hasText: 'signup.js' }))
      await c.click(file.x, file.y, 700)
      mark('file')
      await sleep(2200)
      const first = await c.centerOf(review.locator('.rv-row', { hasText: 'MIN_PASSWORD = 12' }))
      await c.click(first.x, first.y, 700)
      mark('select')
      await sleep(900)
      await c.park()
      await page.keyboard.press('c')
      mark('comment')
      await sleep(700)
      await c.type('12 é rígido demais por agora, use 10', 50)
      await sleep(500)
      const save = await c.centerOf(review.locator('.rv-editor .rv-primary'))
      await c.click(save.x, save.y, 650)
      mark('saved')
      await sleep(2500)
    },
  },

  review: {
    settings: {
      window: { heightRatio: 0.86, restoreTabs: false },
      review: { layout: 'side', sideRatio: 0.4 },
    },
    async setup(c) {
      await tabs(c, ['acme-api'])
      await c.panel(false)
      await clearScreen(c)
      await c.type('claude\n', 5)
      await claudeReady(c)
      await c.sleep(800)
      await c.type(
        'Validate the email and password in src/signup.js with clear error messages and add tests to test/signup.test.js. Do not run anything.\n',
        3,
      )
      await c.sleep(8000)
      await c.quiet(6000, 300000)
      await c.shot('setup')
    },
    async run(c) {
      const { page, sleep, mark, shot } = c
      await sleep(800)
      await page.keyboard.press('Control+Shift+D')
      mark('review')
      await sleep(2000)
      await shot('review')
      const review = page.locator('.tabview.active .review')
      const commits = await c.centerOf(review.locator('.rv-mod-commits, .rv-mod-subjects'))
      await c.glide(commits.x, commits.y, 600)
      mark('module')
      await sleep(1800)
      await shot('module')
      const file = await c.centerOf(review.locator('.rv-file', { hasText: 'invoice.js' }))
      await c.click(file.x, file.y, 400)
      mark('file')
      await sleep(1300)
      const first = await c.centerOf(review.locator('.rv-row', { hasText: 'rate = 0' }))
      const last = await c.centerOf(review.locator('.rv-row', { hasText: 'const subtotal' }))
      await c.click(first.x, first.y, 500)
      await sleep(300)
      await c.glide(last.x, last.y, 250)
      shiftClick(last)
      mark('select')
      await sleep(700)
      await c.park()
      await page.keyboard.press('c')
      mark('comment')
      await sleep(500)
      await c.type('A missing rate should throw, not bill without tax', 30)
      await sleep(400)
      await page.keyboard.press('Control+Enter')
      mark('saved')
      await sleep(1200)
      await shot('saved')
      await page.keyboard.press('Control+Shift+Enter')
      mark('sent')
      await sleep(1800)
      await shot('sent')
      await page.keyboard.press('Enter')
      mark('submitted')
      await c.waitFor(
        async () => (await review.locator('.rv-row', { hasText: 'throw' }).count()) > 0,
        240000,
        'review updated',
      )
      mark('updated')
      await sleep(400)
      // The index brings the changed file to the top of the diff, where the clip zooms
      const changed = await c.centerOf(review.locator('.rv-file', { hasText: 'invoice.js' }))
      await c.click(changed.x, changed.y, 400)
      await c.park()
      mark('shown')
      await sleep(2800)
      await shot('updated')
    },
  },

  dropdown: {
    settings: { window: { heightRatio: 0.5, restoreTabs: false } },
    async setup(c) {
      await tabs(c, ['acme-api', 'acme-web'])
      await c.panel(true)
      await clearScreen(c)
      await c.type('git status --short --branch\n', 5)
      await c.sleep(800)
    },
    async run(c) {
      const { sleep, mark, shot } = c
      await sleep(1200)
      const edge = Math.round(c.H * 0.5) - 2
      await c.drag({ x: 640, y: edge }, { x: 640, y: 540 }, 700)
      mark('taller')
      await sleep(900)
      await c.drag({ x: 640, y: 538 }, { x: 640, y: c.H - 1 }, 600)
      mark('full')
      await sleep(1700)
      await shot('full')
      await c.drag({ x: 640, y: c.H - 2 }, { x: 640, y: edge }, 700)
      mark('back')
      await c.park()
      await sleep(900)
      c.toggle()
      mark('hide')
      await sleep(1300)
      c.toggle()
      mark('show')
      await sleep(1400)
    },
  },

  work: {
    settings: { connections },
    async setup(c) {
      await tabs(c, ['acme-web'])
      await c.panel(true)
      await warmWork(c)
      await clearScreen(c)
      await c.type('git log --oneline -3\n', 5)
      await c.sleep(800)
    },
    async run(c) {
      const { page, sleep, mark, shot } = c
      await sleep(700)
      const work = await c.centerOf(railButton(c, 'Work'))
      await c.glide(work.x, work.y, 600)
      mark('hover')
      await sleep(1300)
      await c.click(work.x, work.y, 100)
      mark('views')
      await c.park()
      await sleep(1600)
      await c.type('cache', 120)
      mark('filter')
      await sleep(1800)
      await shot('filter')
      await page.keyboard.press('Enter')
      mark('open')
      // The clip cuts to the page once its window is on screen and painted
      await c.waitFor(() => c.windowShown('browser'), 10000, 'browser page')
      await sleep(700)
      mark('page')
      await sleep(2200)
      await shot('open')
      // The browser closes and the Work screen with it, so the clip loops back to where it started
      c.closeBrowser()
      mark('closed')
      await sleep(600)
      // The first Escape clears the filter, the second closes the Work screen
      await page.keyboard.press('Escape')
      await sleep(150)
      await page.keyboard.press('Escape')
      await sleep(1200)
    },
  },

  editor: {
    settings: { window: { heightRatio: 1, restoreTabs: false } },
    async setup(c) {
      await tabs(c, ['acme-api'])
      await c.panel(false)
      await clearScreen(c)
      await c.type('ls src\n', 5)
      await c.sleep(800)
      await c.shot('setup')
    },
    async run(c) {
      const { page, sleep, mark, shot } = c
      await sleep(1500)
      await page.keyboard.press('Control+Shift+O')
      mark('search')
      await sleep(900)
      await c.type('ord', 260)
      await sleep(1100)
      await shot('search')
      await page.keyboard.press('Enter')
      mark('open')
      await codeShown(c, 'inStock')
      mark('shown')
      await sleep(1900)
      await shot('open')
      const number = await textCenter(c, '.cm-line', '5000')
      if (!number) throw new Error('invariant: the shipping threshold is not on screen')
      await c.glide(number.x, number.y, 600)
      await sleep(200)
      xdotool('click', '--repeat', '2', '--delay', '80', '1')
      mark('select')
      await sleep(500)
      await c.park()
      await c.type('7500', 200)
      mark('edited')
      await shot('edited')
      await c.waitFor(async () => (await unsavedMarks(c)) === 0, 10000, 'saved')
      mark('saved')
      await sleep(1600)
      await shot('saved')
      await page.keyboard.press('Control+F')
      mark('find')
      await sleep(700)
      await c.type('total', 220)
      await sleep(1300)
      await page.keyboard.press('Enter')
      mark('first')
      await sleep(1300)
      await page.keyboard.press('Enter')
      mark('found')
      await sleep(1600)
      await shot('find')
      await page.keyboard.press('Escape')
      mark('find-closed')
      await sleep(900)
      await page.keyboard.press('Control+Shift+O')
      mark('readme-search')
      await sleep(700)
      await c.type('readme', 160)
      await sleep(800)
      await page.keyboard.press('Enter')
      mark('readme')
      await sleep(1800)
      await shot('readme')
      await page.keyboard.press('Control+Shift+J')
      mark('preview')
      await sleep(2600)
      await shot('preview')
      await page.keyboard.press('Control+Shift+Space')
      mark('terminal')
      await sleep(1000)
      await c.type('tsc\n', 160)
      mark('tsc')
      await c.waitFor(async () => /Found 1 error/.test(await c.screenText()), 30000, 'tsc')
      mark('error')
      await sleep(1400)
      await shot('error')
      const place = await terminalCell(c, 'src/orders.ts:42:5', 6)
      if (!place) throw new Error('invariant: the error line is not on screen')
      await c.glide(place.x, place.y, 700)
      mark('hover')
      await sleep(1500)
      await shot('hover')
      xdotool('keydown', 'ctrl', 'click', '1', 'keyup', 'ctrl')
      mark('jump')
      await codeShown(c, 'formatCents(orderTotal')
      mark('line')
      await c.park()
      await sleep(2800)
      await shot('line')
    },
  },
}

// Shift+click with the real pointer, as a reader extends a selection
function shiftClick(at) {
  const { execFileSync } = require('node:child_process')
  execFileSync('xdotool', [
    'mousemove',
    String(at.x),
    String(at.y),
    'keydown',
    'shift',
    'click',
    '1',
    'keyup',
    'shift',
  ])
}

// The middle of some text inside the element that holds it, in window pixels
function textCenter(c, selector, text) {
  return c.page.evaluate(
    ([selector, text]) => {
      for (const node of document.querySelectorAll(selector)) {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
        for (let leaf = walker.nextNode(); leaf; leaf = walker.nextNode()) {
          const at = leaf.textContent.indexOf(text)
          if (at < 0) continue
          const range = document.createRange()
          range.setStart(leaf, at)
          range.setEnd(leaf, at + text.length)
          const box = range.getBoundingClientRect()
          if (box.width === 0) continue
          return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
        }
      }
      return undefined
    },
    [selector, text],
  )
}

// A terminal row's text is split into spans by color, so the cell is found by its column instead
function terminalCell(c, text, offset) {
  return c.page.evaluate(
    ([text, offset]) => {
      const rows = document.querySelector('.tabview.active .xterm-rows')
      const screen = document.querySelector('.tabview.active .xterm-screen')
      if (!rows || !screen) return undefined
      const lines = [...rows.children]
      const index = lines.findIndex((row) => row.textContent.includes(text))
      if (index < 0) return undefined
      const box = screen.getBoundingClientRect()
      const cell = box.height / lines.length
      const width = lines[index].getBoundingClientRect().width / lines[index].textContent.length
      const column = lines[index].textContent.indexOf(text) + offset
      return {
        x: Math.round(box.x + (column + 0.5) * width),
        y: Math.round(box.y + (index + 0.5) * cell),
      }
    },
    [text, offset],
  )
}

// A file opens on an empty editor for a moment; the clip cuts to it once its text is painted
async function codeShown(c, text) {
  await c.waitFor(
    async () => (await c.page.locator('.cm-line', { hasText: text }).count()) > 0,
    10000,
    text,
  )
  await c.sleep(120)
}

function unsavedMarks(c) {
  return c.page.$$eval('.file-mark.unsaved', (nodes) => nodes.length)
}

// The real pointer's buttons and keys, as a reader clicks
function xdotool(...args) {
  require('node:child_process').execFileSync('xdotool', args)
}

// ---------- promo scenes: each one in English and Portuguese ----------
const fs = require('node:fs')
const path = require('node:path')
const PROMO = '/tmp/claude-0/s/171507044630/scratchpad/promo'
const cfgDir = () => path.join(process.env.MEDIA_WORK, 'state', 'cfg')
const merge = (a, b) =>
  Object.fromEntries(
    [...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [
      k,
      b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' ? merge(a[k], b[k]) : k in b ? b[k] : a[k],
    ]),
  )
function patchSettings(patch) {
  const file = path.join(cfgDir(), 'settings.json')
  fs.writeFileSync(file, JSON.stringify(merge(JSON.parse(fs.readFileSync(file, 'utf8')), patch), null, 2))
}
// The fixture file the editor scene changes goes back to how it was before each scene
const restoreSignup = () => fs.copyFileSync(path.join(PROMO, 'signup.pristine.js'), '/home/ana/projects/acme-api/src/signup.js')

// A token inside the code line that holds some text, for a double click on it
function tokenCenter(c, lineText, token) {
  return c.page.evaluate(
    ([lineText, token]) => {
      const line = [...document.querySelectorAll('.cm-line')].find((n) => n.textContent.includes(lineText))
      if (!line) return undefined
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
      for (let leaf = walker.nextNode(); leaf; leaf = walker.nextNode()) {
        const at = leaf.textContent.lastIndexOf(token)
        if (at < 0) continue
        const range = document.createRange()
        range.setStart(leaf, at)
        range.setEnd(leaf, at + token.length)
        const box = range.getBoundingClientRect()
        return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
      }
      return undefined
    },
    [lineText, token],
  )
}

const THEMES = [
  {
    name: 'Dusk', type: 'dark',
    colors: { bg: '#1a1724', surface: '#221e30', line: '#342d47', controlLine: '#463d5e', fg: '#e9e4f5', muted: '#9c92b4', tabActive: '#2b2540', accent: '#b592ff', accentInk: '#16121f' },
    terminal: { blue: '#8fa8ff', magenta: '#c79bff', cyan: '#7fd6e0', green: '#9be3a4', yellow: '#f0cf8a', red: '#ff8fa3' },
    syntax: { storage: '#c79bff', control: '#c79bff', function: '#8fa8ff', string: '#9be3a4', number: '#f0cf8a', property: '#e9e4f5', comment: '#7a7092', type: '#7fd6e0' },
  },
  {
    name: 'Forest', type: 'dark',
    colors: { bg: '#111815', surface: '#17211c', line: '#25332b', controlLine: '#33463b', fg: '#e3eee7', muted: '#8ea597', tabActive: '#1f2c25', accent: '#5fd394', accentInk: '#0c140f' },
    terminal: { blue: '#7cc4e8', magenta: '#d8a4e0', cyan: '#6fd6c4', green: '#5fd394', yellow: '#e6d07a', red: '#f08a7e' },
    syntax: { storage: '#e6a96b', control: '#e6a96b', function: '#7cc4e8', string: '#a8d977', number: '#e6d07a', property: '#e3eee7', comment: '#6d8576', type: '#6fd6c4' },
  },
  {
    name: 'Paper', type: 'light',
    colors: { bg: '#f6f2e9', surface: '#ede8dc', line: '#dcd5c5', controlLine: '#c9c0ad', fg: '#2c2a25', muted: '#77705f', tabActive: '#fbf8f1', accent: '#c4581b', accentInk: '#fffaf2' },
    terminal: { blue: '#2f62b8', magenta: '#9a3d9a', cyan: '#1f7f86', green: '#3f7d2c', yellow: '#986b00', red: '#b8332a' },
    syntax: { storage: '#9a3d9a', control: '#9a3d9a', function: '#2f62b8', string: '#3f7d2c', number: '#b35a00', property: '#2c2a25', comment: '#938a76', type: '#1f7f86' },
  },
]

const promoBase = { opacity: 1, window: { heightRatio: 1, restoreTabs: false } }
const texts = {
  en: { comment: '12 is too strict for now, use 10' },
  pt: { comment: '12 é rígido demais por agora, use 10' },
}

function promoScenes(lang) {
  const language = lang === 'pt' ? { language: 'pt-BR' } : {}
  const suffix = lang === 'pt' ? 'Pt' : ''
  return {
    [`promoAgent${suffix}`]: {
      settings: { ...promoBase, ...language, review: { layout: 'side', sideRatio: 0.5 } },
      async setup(c) {
        restoreSignup()
        await tabs(c, ['acme-web', 'acme-api'])
        await c.panel(true)
        await c.page.keyboard.press('Alt+1')
        await c.sleep(500)
        await c.type('echo $DCK_PTY_ID > ~/.run/pty-web; clear\n', 5)
        await c.sleep(800)
        await c.page.keyboard.press('Alt+2')
        await c.sleep(500)
        await clearScreen(c)
        c.dck(['agent', 'signal', 'working'], { DCK_PTY_ID: fs.readFileSync('/home/ana/.run/pty-web', 'utf8').trim() })
        await c.sleep(1200)
      },
      async run(c) {
        const { sleep, mark } = c
        const pty = fs.readFileSync('/home/ana/.run/pty-web', 'utf8').trim()
        await sleep(900)
        await c.type('npm test\n', 70)
        mark('test')
        await sleep(2300)
        c.dck(['agent', 'signal', 'needs-you'], { DCK_PTY_ID: pty })
        mark('needs-you')
        await sleep(1500)
        // The notification card sits at the top right of the screen, in screen pixels
        const card = { x: (c.W - 14 - 190) / c.DPR, y: (14 + 38) / c.DPR }
        await c.glide(card.x, card.y, 700)
        await sleep(150)
        c.clickNotification()
        c.noteClick()
        mark('clicked')
        await sleep(2200)
      },
    },

    [`promoEditor${suffix}`]: {
      settings: { ...promoBase, ...language },
      async setup(c) {
        restoreSignup()
        await tabs(c, ['acme-api'])
        await c.panel(false)
        await clearScreen(c)
        await c.type('git status --short\n', 5)
        await c.sleep(1000)
      },
      async run(c) {
        const { page, sleep, mark } = c
        await sleep(900)
        await page.keyboard.press('Control+Shift+O')
        mark('search')
        await sleep(500)
        await c.type('signup', 110)
        await sleep(500)
        await page.keyboard.press('Enter')
        mark('open')
        await codeShown(c, 'MIN_PASSWORD')
        mark('shown')
        await sleep(900)
        const at = await tokenCenter(c, 'MIN_PASSWORD = 12', '12')
        if (!at) throw new Error('invariant: the password length is not on screen')
        await c.doubleClick(at.x, at.y, 650)
        mark('select')
        await sleep(400)
        await c.park()
        await c.type('10', 180)
        mark('edited')
        await c.waitFor(async () => (await unsavedMarks(c)) === 0, 10000, 'saved')
        mark('saved')
        await sleep(1800)
        restoreSignup()
      },
    },

    [`promoWork${suffix}`]: {
      settings: { ...promoBase, ...language, connections },
      async setup(c) {
        restoreSignup()
        await tabs(c, ['acme-web'])
        await c.panel(true)
        await warmWork(c)
        await clearScreen(c)
        await c.type('git log --oneline -3\n', 5)
        await c.sleep(800)
      },
      async run(c) {
        const { page, sleep, mark } = c
        await sleep(800)
        const work = await c.centerOf(railButton(c, lang === 'pt' ? 'Trabalho' : 'Work'))
        await c.click(work.x, work.y, 700)
        mark('work')
        await sleep(400)
        await c.park()
        await sleep(1500)
        await page.keyboard.press('ArrowRight')
        mark('next')
        await sleep(900)
        await page.keyboard.press('ArrowRight')
        mark('tasks')
        await sleep(1800)
      },
    },

    [`promoThemes${suffix}`]: {
      settings: { ...promoBase, ...language },
      async setup(c) {
        restoreSignup()
        const dir = path.join(cfgDir(), 'themes')
        fs.mkdirSync(dir, { recursive: true })
        for (const theme of THEMES) fs.writeFileSync(path.join(dir, `${theme.name.toLowerCase()}.json`), JSON.stringify(theme, null, 2))
        await tabs(c, ['acme-api'])
        await c.panel(true)
        await c.page.keyboard.press('Control+Shift+O')
        await c.sleep(500)
        await c.type('signup', 5)
        await c.sleep(500)
        await c.page.keyboard.press('Enter')
        await codeShown(c, 'MIN_PASSWORD')
        await c.sleep(1000)
      },
      async run(c) {
        const { sleep, mark } = c
        const steps = [
          { theme: 'dark', colorTheme: { dark: 'Dusk' } },
          { theme: 'dark', colorTheme: { dark: 'Forest' } },
          { theme: 'light', colorTheme: { light: 'Paper' } },
          { theme: 'light', colorTheme: { light: 'dck' } },
          { theme: 'dark', colorTheme: { dark: 'dck' } },
        ]
        await sleep(1200)
        for (const [i, step] of steps.entries()) {
          patchSettings(step)
          mark(`theme${i + 1}`)
          await sleep(1100)
        }
        await sleep(400)
      },
    },
  }
}
Object.assign(module.exports, promoScenes('en'), promoScenes('pt'))

// Claude Code from the hold menu, and the review sent to it; both run the real Claude Code
const HOME_ANA = '/home/ana'
const BACKUP = '/tmp/claude-0/s/171507044630/scratchpad/promo/fixture-backup'
function backupFixture() {
  const repo = path.join(HOME_ANA, 'projects', 'acme-api')
  fs.rmSync(BACKUP, { recursive: true, force: true })
  fs.mkdirSync(BACKUP, { recursive: true })
  for (const dir of ['src', 'test']) fs.cpSync(path.join(repo, dir), path.join(BACKUP, dir), { recursive: true })
}
// Starts Claude in the active tab, accepting the API key the first time it asks, and waits until it is ready
async function claudeStart(c) {
  await c.type('claude\n', 5)
  await c.waitFor(async () => /accept edits on|API key/.test(await c.screenText()), 60000, 'claude start')
  if (/API key/.test(await c.screenText())) {
    await c.sleep(500)
    await c.page.keyboard.press('ArrowUp')
    await c.sleep(300)
    await c.page.keyboard.press('Enter')
  }
  await claudeReady(c)
}
function claudeScenes(lang) {
  const pt = lang === 'pt'
  const sfx = pt ? 'Pt' : ''
  const base = { opacity: 1, window: { heightRatio: 1, restoreTabs: false }, ...(pt ? { language: 'pt-BR' } : {}) }
  return {
    [`promoClaude${sfx}`]: {
      settings: base,
      async setup(c) {
        await tabs(c, ['acme-api'])
        await c.panel(true)
        await claudeStart(c)
        await c.sleep(500)
        await c.type('/exit\n', 5)
        await c.sleep(1500)
        await clearScreen(c)
      },
      async run(c) {
        const { sleep, mark } = c
        await sleep(1200)
        mark('wheel')
        await holdMenu(c, 'ArrowDown', pt ? 'Iniciar Claude' : 'Start Claude')
        mark('claude-start')
        await claudeReady(c)
        await sleep(700)
        mark('claude-ready')
        await c.type(pt ? 'o que src/signup.js valida? responda em uma frase' : 'what does src/signup.js check? answer in one sentence', 45)
        await sleep(300)
        await c.page.keyboard.press('Enter')
        mark('prompt-sent')
        await c.quiet(3000, 90000)
        mark('answered')
        await sleep(1500)
      },
    },
    [`promoReviewSend${sfx}`]: {
      settings: { ...base, review: { layout: 'side', sideRatio: 0.5 } },
      async setup(c) {
        backupFixture()
        await tabs(c, ['acme-api'])
        await c.panel(false)
        await c.page.keyboard.press('Control+Shift+D')
        await c.sleep(1500)
        await c.page.locator('.tabview.active .review .rv-file', { hasText: 'signup.test.js' }).click()
        await c.sleep(800)
        await c.page.keyboard.press('Control+Shift+D')
        await c.sleep(800)
        await clearScreen(c)
        await claudeStart(c)
        await c.sleep(1000)
      },
      async run(c) {
        const { page, sleep, mark } = c
        await sleep(1500)
        await page.keyboard.press('Control+Shift+D')
        mark('review')
        await sleep(2500)
        const review = page.locator('.tabview.active .review')
        const file = await c.centerOf(review.locator('.rv-file', { hasText: 'signup.js' }))
        await c.click(file.x, file.y, 700)
        mark('file')
        await sleep(2200)
        const first = await c.centerOf(review.locator('.rv-row', { hasText: 'MIN_PASSWORD = 12' }))
        await c.click(first.x, first.y, 700)
        mark('select')
        await sleep(900)
        await c.park()
        await page.keyboard.press('c')
        mark('comment')
        await sleep(700)
        await c.type(pt ? '12 é rígido demais por agora, use 10' : '12 is too strict for now, use 10', pt ? 50 : 55)
        await sleep(500)
        const save = await c.centerOf(review.locator('.rv-editor .rv-primary'))
        await c.click(save.x, save.y, 650)
        mark('saved')
        await sleep(1200)
        const send = await c.centerOf(review.locator('.rv-send'))
        await c.click(send.x, send.y, 700)
        mark('sent')
        await sleep(900)
        await page.keyboard.press('Enter')
        mark('enter')
        await c.quiet(4000, 120000)
        mark('done')
        await sleep(1500)
      },
    },
  }
}
Object.assign(module.exports, claudeScenes('en'), claudeScenes('pt'))
