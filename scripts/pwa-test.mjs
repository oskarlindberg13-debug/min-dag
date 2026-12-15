/**
 * Checks the installable app: service worker, offline use and the update bar.
 *
 * Runs against a real production build served by `vite preview`, because the
 * service worker only exists after a build and must never be registered in dev.
 *
 * Run: node scripts/pwa-test.mjs      (builds first)
 * Writes test-results/pwa.xml.
 */
import { chromium } from '/opt/freecode-tools/node_modules/playwright/index.mjs'
import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'

const CHROME = process.env.CHROME_PATH ?? '/usr/lib/chromium/chromium-headless-shell'
const PORT = Number(process.env.PWA_PORT ?? 4173)
const BASE = `http://localhost:${PORT}/`

const cases = []
let passed = 0
let failed = 0

function record(name, ok, detail = '') {
  cases.push({ name, ok, detail })
  if (ok) {
    passed += 1
    console.log(`  PASS  ${name}${detail ? ` (${detail})` : ''}`)
  } else {
    failed += 1
    console.log(`  FAIL  ${name}${detail ? ` (${detail})` : ''}`)
  }
}

function get(path) {
  return new Promise((resolve) => {
    const req = request(`${BASE}${path.replace(/^\//, '')}`, { method: 'GET' }, (res) => {
      let body = ''
      res.on('data', (chunk) => (body += chunk))
      res.on('end', () => resolve({ status: res.statusCode, body }))
    })
    req.on('error', () => resolve({ status: 0, body: '' }))
    req.end()
  })
}

function build() {
  execFileSync('node', ['node_modules/vite/bin/vite.js', 'build'], {
    cwd: process.cwd(),
    stdio: 'pipe',
  })
}

async function startServer() {
  const child = spawn(
    'node',
    ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'],
    { cwd: process.cwd(), stdio: 'ignore' },
  )
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const { status } = await get('/')
    if (status === 200) return child
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  child.kill('SIGKILL')
  throw new Error('the preview server did not start')
}

console.log('== build ==')
build()
const swPath = 'dist/sw.js'
const originalSw = readFileSync(swPath, 'utf8')
record('sw.js is generated with a filled-in version', /const VERSION = '[0-9a-f]{12}'/.test(originalSw))
const precache = originalSw.match(/const PRECACHE = \[([\s\S]*?)\n\]/)
record(
  'sw.js precaches the built assets',
  Boolean(precache && precache[1].includes('/assets/')),
  precache ? `${precache[1].split(',').length} poster` : 'saknas',
)
/* Only the PRECACHE array matters: the rest of the file mentions /api/ on
   purpose, to skip it. Read the list itself, not the whole file. */
const precacheList = precache ? precache[1] : ''
record(
  'sw.js never precaches the sync API',
  /isApi/.test(originalSw) && !precacheList.includes('/api/'),
)

const server = await startServer()
const browser = await chromium.launch({ executablePath: CHROME })

try {
  console.log('== first visit ==')
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForTimeout(2000)
  await page.reload({ waitUntil: 'load' })
  await page.waitForTimeout(1200)

  const state = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration('/')
    const names = await caches.keys()
    const files = {}
    for (const name of names) {
      const cache = await caches.open(name)
      files[name] = (await cache.keys()).map((request) => new URL(request.url).pathname).sort()
    }
    return {
      scope: registration?.scope ?? '',
      active: registration?.active?.state ?? '',
      controller: Boolean(navigator.serviceWorker.controller),
      names,
      files,
    }
  })
  const cacheName = state.names[0] ?? ''
  const cachedFiles = state.files[cacheName] ?? []

  record('the service worker is active', state.active === 'activated', state.active)
  record('it controls the page', state.controller)
  record('the shell is precached', cachedFiles.includes('/') && cachedFiles.includes('/index.html'), `${cachedFiles.length} filer`)
  record('the hashed script is precached', cachedFiles.some((file) => file.startsWith('/assets/') && file.endsWith('.js')))
  record('the manifest is precached', cachedFiles.includes('/manifest.webmanifest'))

  console.log('== offline ==')
  await context.setOffline(true)
  let offlineLoad = true
  try {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 12000 })
  } catch {
    offlineLoad = false
  }
  await page.waitForTimeout(1200)
  const offline = await page.evaluate(() => ({
    rendered: (document.getElementById('root')?.children.length ?? 0) > 0,
    pill: document.querySelector('.offline-pill')?.textContent?.trim() ?? '',
  }))
  record('the page still opens offline', offlineLoad && offline.rendered)
  record('the header says Offline', offline.pill === 'Offline', offline.pill || 'saknas')

  await page.fill('input[aria-label="Ny uppgift"]', 'Offline-uppgift')
  await page.click('.task-add__button')
  await page.waitForTimeout(600)
  const offlineEdit = await page.evaluate(() => ({
    visible: [...document.querySelectorAll('.task__text')].map((node) => node.textContent),
    stored: JSON.parse(localStorage.getItem('dagens.state.v2') ?? '{}').tasks?.length ?? 0,
  }))
  record('a task can be added offline', offlineEdit.visible.includes('Offline-uppgift'))
  record('the offline task is saved locally', offlineEdit.stored === 1, `${offlineEdit.stored} sparade`)

  await context.setOffline(false)
  await page.waitForTimeout(800)
  record(
    'the Offline pill disappears when the network returns',
    await page.evaluate(() => !document.querySelector('.offline-pill')),
  )

  console.log('== a new version is waiting ==')
  /* A changed version string is exactly what a new build looks like to the
     browser: the worker file differs, so it installs and waits. Rewriting only
     dist/sw.js keeps the app's source untouched. */
  writeFileSync(swPath, originalSw.replace(/const VERSION = '[0-9a-f]{12}'/, "const VERSION = 'feedfacecafe'"))
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration('/')
    await registration?.update()
  })
  await page.waitForTimeout(2500)

  const barVisible = await page.locator('.update-bar').isVisible().catch(() => false)
  const barBox = barVisible ? await page.locator('.update-bar').boundingBox() : null
  const viewport = page.viewportSize()
  record('the update bar appears', barVisible)
  record(
    'the update bar is fully on screen',
    Boolean(barBox && viewport && barBox.y + barBox.height <= viewport.height && barBox.x >= 0),
    barBox ? `y ${Math.round(barBox.y + barBox.height)} av ${viewport?.height}` : 'saknas',
  )
  record(
    'the update bar never reloads on its own',
    await page.evaluate(() => Boolean(document.querySelector('.update-bar'))),
  )

  if (barVisible) {
    await page.locator('.update-bar__apply').click()
    await page.waitForTimeout(3500)
    const after = await page.evaluate(async () => ({
      names: await caches.keys(),
      bar: Boolean(document.querySelector('.update-bar')),
      rendered: (document.getElementById('root')?.children.length ?? 0) > 0,
    }))
    record('the new version takes over after Uppdatera', after.names.includes('min-dag-feedfacecafe'), after.names.join(', '))
    record('only the new cache is kept', after.names.length === 1, `${after.names.length} cachar`)
    record('the page still renders', after.rendered)
    record('the bar is gone after the update', !after.bar)
  }

  record('no JavaScript errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  await context.close()
} finally {
  writeFileSync(swPath, originalSw)
  await browser.close()
  server.kill('SIGKILL')
  rmSync('test-results/pwa-lock', { force: true })
}

console.log('== summary ==')
console.log(`passed: ${passed}   failed: ${failed}`)
mkdirSync('test-results', { recursive: true })
const escape = (value) => value.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="pwa" tests="${cases.length}" failures="${cases.filter((c) => !c.ok).length}">
${cases
  .map(
    (c) =>
      `  <testcase classname="pwa" name="${escape(c.name)}">${
        c.ok ? '' : `<failure message="failed">${escape(c.detail)}</failure>`
      }</testcase>`,
  )
  .join('\n')}
</testsuite>
`
writeFileSync('test-results/pwa.xml', xml)
console.log('report: test-results/pwa.xml')
process.exit(failed === 0 ? 0 : 1)
