/**
 * Draws the app icons from one shape, so they stay consistent.
 *
 * The mark is the greeting from the page: a sun rising over a baseline, in the
 * same moss green and paper cream as the interface. Everything sits inside the
 * middle 80% so a maskable icon (Android crops to a circle or squircle) never
 * clips it.
 *
 * Run: node scripts/make-icons.mjs   (needs Chromium from Playwright)
 * Writes public/icon-192.png, icon-512.png, icon-maskable-512.png,
 * apple-touch-icon.png and favicon.svg.
 */
import { chromium } from '/opt/freecode-tools/node_modules/playwright/index.mjs'
import { writeFileSync } from 'node:fs'

const CHROME =
  process.env.CHROME_PATH ?? '/usr/lib/chromium/chromium-headless-shell'

const MOSS = '#3f5c3a'
const PAPER = '#f7f2e7'

/** The sun and its baseline, in a 512 box, drawn at `scale` around the centre. */
function mark(scale = 1) {
  return `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <circle cx="256" cy="286" r="110" fill="${PAPER}" />
    <rect x="124" y="386" width="264" height="22" rx="11" fill="${PAPER}" />
  </g>`
}

function iconSvg(scale) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" fill="${MOSS}" />
  ${mark(scale)}
</svg>`
}

/* A rounded square for the tab, where the browser does not crop the icon. */
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="${MOSS}" />
  <g transform="translate(256 268) scale(.78) translate(-256 -256)">
    <circle cx="256" cy="286" r="110" fill="${PAPER}" />
    <rect x="124" y="386" width="264" height="22" rx="11" fill="${PAPER}" />
  </g>
</svg>
`

const targets = [
  { file: 'public/icon-192.png', size: 192, svg: iconSvg(0.86) },
  { file: 'public/icon-512.png', size: 512, svg: iconSvg(0.86) },
  { file: 'public/icon-maskable-512.png', size: 512, svg: iconSvg(0.72) },
  { file: 'public/apple-touch-icon.png', size: 180, svg: iconSvg(0.86) },
]

const browser = await chromium.launch({ executablePath: CHROME })
const page = await browser.newPage()

for (const target of targets) {
  await page.setViewportSize({ width: target.size, height: target.size })
  await page.setContent(
    `<style>html,body{margin:0;padding:0;background:transparent}svg{display:block}</style>${
      target.svg.replace('width="512" height="512"', `width="${target.size}" height="${target.size}"`)
    }`,
    { waitUntil: 'load' },
  )
  const buffer = await page.screenshot({ omitBackground: true, type: 'png' })
  writeFileSync(target.file, buffer)
  console.log(`${target.file}  ${target.size}x${target.size}  ${buffer.length} bytes`)
}

await browser.close()
writeFileSync('public/favicon.svg', favicon)
console.log('public/favicon.svg')
