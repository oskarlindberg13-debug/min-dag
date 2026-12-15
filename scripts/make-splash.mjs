/**
 * Draws the start images for the home screen: `apple-touch-startup-image`.
 *
 * iOS shows a plain light screen while the app starts unless a start image is
 * declared for the device. That light screen is what makes a dark-mode launch
 * flash white. One image per screen size, in both themes, fixes it: the paper
 * tone and the word "Min dag" quiet in the middle.
 *
 * The word is drawn as lines, not as text. That is on purpose: the drawing then
 * needs no font file, so the same script gives the same picture on any machine
 * and in CI. The colours come from `src/style.css` (`--paper` and `--moss`).
 *
 * `sharp` is in the tree already (wrangler's local runtime, `miniflare`, brings
 * it), so the script needs no extra install.
 *
 * Run: node scripts/make-splash.mjs
 * Writes public/splash/splash-<css size>-<light|dark>.png
 * `index.html` names the same files and `vite.config.ts` precaches them.
 * Regenerate instead of editing the PNGs.
 */
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import sharp from 'sharp'

/* The screen sizes Apple lists for the phones that still get updates, plus one
   iPad in portrait. `css` is the size the device reports and `dpr` its pixel
   ratio: the image must be the real pixel size, or iOS skips it. */
const devices = [
  { css: [375, 812], dpr: 3, note: 'iPhone X, 11 Pro, 12 och 13 mini' },
  { css: [390, 844], dpr: 3, note: 'iPhone 12, 13, 14' },
  { css: [393, 852], dpr: 3, note: 'iPhone 14 Pro, 15, 16' },
  { css: [402, 874], dpr: 3, note: 'iPhone 16 Pro' },
  { css: [414, 896], dpr: 2, note: 'iPhone XR, 11, XS Max' },
  { css: [430, 932], dpr: 3, note: 'iPhone 14/15/16 Plus och Pro Max' },
  { css: [768, 1024], dpr: 2, note: 'iPad i porträtt' },
]

const themes = {
  light: { bg: '#f6f1e6', word: '#3a5735' },
  dark: { bg: '#171512', word: '#b3d0a4' },
}

const OUT = 'public/splash'

/* One unit = the height of a lower-case letter. The baseline is y = 0 and the
   letters rise into negative y, like the rest of the SVG. A capital is 1.5 units
   tall and the tail of the g reaches 0.85 below the baseline. */
const STROKE = 0.13
const glyphs = [
  /* M */
  'M0,0 L0,-1.5 L0.65,-0.35 L1.3,-1.5 L1.3,0',
  /* i */
  'M0.07,0 L0.07,-1',
  /* space */
  '',
  /* d */
  'M1,0 L1,-1.5',
  /* a */
  'M1,0 L1,-1',
  /* g */
  'M1,0 L1,0.5 A0.35,0.35 0 0 0 0.3,0.5',
]

/* The round letters (d, a, g) share one bowl, and the i keeps its dot filled. */
const circles = [
  { after: 1, cx: 0.07, cy: -1.32, r: 0.085, fill: true },
  { after: 3, cx: 0.5, cy: -0.5, r: 0.5, fill: false },
  { after: 4, cx: 0.5, cy: -0.5, r: 0.5, fill: false },
  { after: 5, cx: 0.5, cy: -0.5, r: 0.5, fill: false },
]

const widths = [1.3, 0.14, 0.5, 1.0, 1.0, 1.0]
const gaps = [0.22, 0.22, 0.0, 0.16, 0.16, 0.0]

/** All letters as one stroked path, laid out from x = 0. */
function wordPaths() {
  let x = 0
  const parts = []
  glyphs.forEach((glyph, index) => {
    const width = widths[index]
    if (glyph) {
      parts.push(`<g transform="translate(${x} 0)"><path d="${glyph}" /></g>`)
      for (const circle of circles.filter((item) => item.after === index)) {
        parts.push(
          /* `currentColor` comes from the group's `color`, so the drawing does
             not need to know which theme it is in. */
          `<g transform="translate(${x} 0)"><circle cx="${circle.cx}" cy="${circle.cy}" r="${circle.r}" fill="${circle.fill ? 'currentColor' : 'none'}" stroke="${circle.fill ? 'none' : 'currentColor'}" /></g>`,
        )
      }
    }
    x += width + (gaps[index] ?? 0)
  })
  return { body: parts.join(''), width: x }
}

/** The whole page: one flat background and the word, both centred. */
function splashSvg(width, height, theme) {
  const { bg, word } = themes[theme]
  const { body, width: wordWidth } = wordPaths()
  /* The word takes about a third of the width, so it reads the same on every
     screen instead of getting a fixed number of pixels. */
  const unit = Math.round(width * 0.055)
  const scaled = wordWidth * unit
  const left = Math.round((width - scaled) / 2)
  /* The middle of the whole word — the capital's top and the g's tail — sits on
     the middle of the screen. */
  const baseline = Math.round(height / 2 + unit * 0.325)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${bg}" />
  <g color="${word}" transform="translate(${left} ${baseline}) scale(${unit})" fill="none" stroke="currentColor" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round">
    ${body}
  </g>
</svg>
`
}

mkdirSync(OUT, { recursive: true })

const written = []
for (const device of devices) {
  const [cw, ch] = device.css
  for (const theme of Object.keys(themes)) {
    const file = `${OUT}/splash-${cw}x${ch}-${theme}.png`
    const buffer = await sharp(Buffer.from(splashSvg(cw * device.dpr, ch * device.dpr, theme)))
      .png({ compressionLevel: 9 })
      .toBuffer()
    writeFileSync(file, buffer)
    written.push(
      `${file}  ${cw * device.dpr}x${ch * device.dpr}  ${(buffer.length / 1024).toFixed(1)} kB  ${device.note}`,
    )
  }
}

console.log(written.join('\n'))
console.log(`\n${written.length} filer i ${OUT} (${devices.length} storlekar x 2 teman)`)
console.log('Filer i katalogen:', readdirSync(OUT).length)
