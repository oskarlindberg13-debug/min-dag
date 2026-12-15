/**
 * End-to-end checks for the start page, run in a real browser at desktop and
 * phone sizes. Writes a JUnit report to test-results/browser.xml.
 *
 * Run: node scripts/browser-test.mjs
 * Needs the preview on :3000 and the Worker on :8787 (the Vite proxy uses it).
 */
import { chromium } from 'playwright'
import { existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { request as httpRequest } from 'node:http'

const BASE = process.env.APP_URL ?? 'http://127.0.0.1:3000/'
const API = 'http://localhost:8787/api/sync'

const cases = []
let passed = 0
let failed = 0

function record(viewport, name, ok, detail = '') {
  const id = `${viewport} ${name}`
  cases.push({ viewport, name, ok, detail })
  if (ok) {
    passed += 1
    console.log(`  PASS  [${viewport}] ${name}${detail ? ` (${detail})` : ''}`)
  } else {
    failed += 1
    console.log(`  FAIL  [${viewport}] ${name}${detail ? ` (${detail})` : ''}`)
  }
}

async function api(payload) {
  const response = await fetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return { status: response.status, data: await response.json().catch(() => ({})) }
}

async function seed(page, tasks) {
  await page.evaluate((list) => {
    const state = { tasks: list, calendar: null, calendarUpdatedAt: null, orderAt: 1, deleted: {} }
    localStorage.setItem('dagens.state.v2', JSON.stringify(state))
    localStorage.setItem('dagens.syncCode.v1', 'null')
    localStorage.setItem('dagens.syncPin.v1', 'null')
  }, tasks)
  await page.reload({ waitUntil: 'load' })
  await page.waitForTimeout(500)
}

/** Open the calendar's view menu and choose Månad, Vecka or Dag. */
async function setCalendarMode(page, label) {
  await page.click('.cal__view-trigger')
  await page.waitForTimeout(100)
  await page.click(`.cal__view-option:has-text("${label}")`)
  await page.waitForTimeout(300)
}


/** Fetch a URL with a chosen Host header, the way the preview bridge does. */
function fetchAsHost(host) {
  return new Promise((resolve) => {
    const req = httpRequest(
      { host: '127.0.0.1', port: 3000, path: '/', method: 'GET', headers: { Host: host, Connection: 'close' } },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => { if (body.length < 4000) body += chunk })
        res.on('end', () => resolve({ status: res.statusCode, body }))
      },
    )
    req.on('error', () => resolve({ status: 0, body: '' }))
    req.setTimeout(8000, () => { req.destroy(); resolve({ status: 0, body: '' }) })
    req.end()
  })
}

const DAY = (offset) => {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return date.toISOString().slice(0, 10)
}

const task = (id, text, day, done = false) => ({
  id,
  text,
  done,
  day,
  updatedAt: 1,
})


async function main() {
  mkdirSync('test-results', { recursive: true })
  /* Playwright's own browser is the default. A machine that has the system
     Chromium instead can point CHROME_PATH at it (or keep it where the old
     freecode image had it). */
  const systemChrome = process.env.CHROME_PATH ?? '/usr/lib/chromium/chromium-headless-shell'
  const browser = await chromium.launch(
    existsSync(systemChrome) ? { executablePath: systemChrome } : {},
  )

  /* ---------- 0. every preview hostname reaches the app ---------- */
  // Vite 6+ refuses unknown Host headers. The preview exists under both
  // <id>.freecode.build and <id>.freecode.sh (the in-app panel), and a host it
  // was not told about answers "Blocked request" instead of the page. That
  // looked like a server crash, so it is checked here.
  console.log('\n===== preview hosts =====')
  const assigned = process.env.FREECODE_PREVIEW_HOST || ''
  const id = assigned.split('.')[0] || 'preview'
  for (const host of [`${id}.freecode.build`, `${id}.freecode.sh`]) {
    const res = await fetchAsHost(host)
    record('host', `${host} serves the app`, res.status === 200 && res.body.includes('<title>Min dag</title>'), String(res.status))
    record('host', `${host} is not blocked`, !res.body.includes('Blocked request'), res.body.slice(0, 40))
  }
  const unknown = await fetchAsHost('not-a-project.example')
  record('host', 'an unknown host is still refused', unknown.status >= 400 || unknown.body.includes('Blocked request'), String(unknown.status))

  for (const kind of ['desktop', 'mobile']) {
    console.log(`\n===== ${kind} =====`)
    const context = await browser.newContext({
      viewport: kind === 'mobile' ? { width: 390, height: 844 } : { width: 1365, height: 900 },
      deviceScaleFactor: kind === 'mobile' ? 2 : 1,
      isMobile: kind === 'mobile',
      hasTouch: kind === 'mobile',
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
    page.on('console', (message) => {
      if (message.type() !== 'error') return
      const text = message.text()
      if (!/calendar\.google\.com|ERR_BLOCKED|Failed to load resource/i.test(text)) {
        errors.push(`console: ${text}`)
      }
    })

    await page.goto(BASE, { waitUntil: 'load' })
    await page.waitForTimeout(400)

    /* ---------- 1. first paint, language, focus ---------- */
    const first = await page.evaluate(() => ({
      title: document.title,
      lang: document.documentElement.lang,
      hasSearch: Boolean(document.querySelector('.search__input') || document.querySelector('.search-row')),
      hasNote: Boolean(document.querySelector('.surface--note')),
      hasTimer: Boolean(document.querySelector('.timer')),
      hasTasks: Boolean(document.querySelector('.tasks')),
      hasCalendar: Boolean(document.querySelector('.calendar')),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      focused: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.className ?? '',
      activeIsSearchInput: document.activeElement === document.querySelector('.search__input'),
    }))
    record(kind, 'the page has its main parts', first.hasNote && first.hasTimer && first.hasTasks && first.hasCalendar)
    /* The Google field is gone: no field, no styles, no empty row. */
    record(kind, 'the search field is gone', !first.hasSearch, String(first.hasSearch))
    record(kind, 'the page is in Swedish', first.lang === 'sv')
    record(kind, 'the title is Min dag', first.title === 'Min dag', first.title)
    record(kind, 'the page leaves focus alone on load', !first.activeIsSearchInput && !first.focused, first.focused)
    record(kind, 'nothing overflows sideways', !first.overflow)

    /* The order under the header: list, then calendar, then timer on a
       phone; the two columns side by side on a desktop. The small cards come
       after the list on a phone and above it on a desktop. */
    const order = await page.evaluate(() => {
      const top = (selector) => Math.round(document.querySelector(selector)?.getBoundingClientRect().top ?? -1)
      return {
        note: top('.surface--note'),
        tasks: top('.tasks'),
        calendar: top('.calendar'),
        habits: top('.surface--habits'),
        timer: top('.timer'),
        strip: top('.surface-strip'),
        leftColumn: getComputedStyle(document.querySelector('.left-column')).display,
      }
    })
    if (kind === 'mobile') {
      /* The phone order the owner chose: notes, the list, the calendar,
         habits, then the timer. */
      record(
        kind,
        'the notes come first on the phone',
        order.note > -1 && order.note < order.tasks,
        `${order.note} < ${order.tasks}`,
      )
      record(
        kind,
        'then the list, the calendar, habits and the timer',
        order.tasks < order.calendar && order.calendar < order.habits && order.habits < order.timer,
        `${order.tasks} < ${order.calendar} < ${order.habits} < ${order.timer}`,
      )
      record(kind, 'the list still starts high on the phone', order.tasks < 780, String(order.tasks))
    } else {
      /* The day's work comes first on every screen: the list and the calendar,
         then the small cards. They used to sit above the list and
         the list and pushed the day itself down. */
      record(
        kind,
        'the small cards come after the list and the calendar on a desktop',
        order.strip > order.calendar,
        `${order.strip} > ${order.calendar}`,
      )
      record(
        kind,
        'the list and the calendar stay side by side',
        Math.abs(order.tasks - order.calendar) < 40 && order.timer > order.tasks,
        `${order.tasks} / ${order.calendar}, timer ${order.timer}`,
      )
    }

    /* ---------- 1a. the timer folds to its heading ---------- */
    record(
      kind,
      'the timer starts open',
      (await page.locator('.timer__toggle').getAttribute('aria-expanded')) === 'true',
    )
    await page.locator('.timer__toggle').click()
    await page.waitForTimeout(300)
    const folded = await page.evaluate(() => ({
      expanded: document.querySelector('.timer__toggle')?.getAttribute('aria-expanded'),
      body: document.querySelector('.timer__body')?.hasAttribute('hidden'),
      dial: Boolean(document.querySelector('.timer__dial')?.getClientRects().length),
      height: Math.round(document.querySelector('.timer__toggle').getBoundingClientRect().height),
      stored: localStorage.getItem('dagens.timerOpen.v1'),
    }))
    record(
      kind,
      'one tap folds the timer',
      folded.expanded === 'false' && folded.body === true && folded.dial === false,
      `${folded.expanded} / ${folded.body}`,
    )
    record(
      kind,
      'the fold control is easy to hit',
      kind === 'mobile' ? folded.height >= 44 : folded.height >= 32,
      String(folded.height),
    )
    record(kind, 'the fold is remembered', folded.stored === 'false', String(folded.stored))

    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(500)
    const foldedAfterReload = await page.evaluate(() => ({
      expanded: document.querySelector('.timer__toggle')?.getAttribute('aria-expanded'),
      dial: Boolean(document.querySelector('.timer__dial')?.getClientRects().length),
    }))
    record(
      kind,
      'the fold survives a reload',
      foldedAfterReload.expanded === 'false' && foldedAfterReload.dial === false,
      foldedAfterReload.expanded ?? '',
    )

    /* Keyboard: Tab reaches the heading, Enter opens it again. */
    await page.locator('.timer__toggle').focus()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(300)
    const openedByKey = await page.evaluate(() => ({
      expanded: document.querySelector('.timer__toggle')?.getAttribute('aria-expanded'),
      dial: Boolean(document.querySelector('.timer__dial')?.getClientRects().length),
      stored: localStorage.getItem('dagens.timerOpen.v1'),
    }))
    record(
      kind,
      'Enter on the heading opens the timer again',
      openedByKey.expanded === 'true' && openedByKey.dial && openedByKey.stored === 'true',
      openedByKey.expanded ?? '',
    )

    /* ---------- 1b. focus mode: the list on top, a large calendar under it ---------- */
    await page.locator('.view-tabs [role="radio"]', { hasText: 'Fokus' }).click()
    await page.waitForTimeout(300)
    const focused = await page.evaluate(() => {
      const shown = (selector) => getComputedStyle(document.querySelector(selector)).display !== 'none'
      const calendar = document.querySelector('.calendar')
      const tasks = document.querySelector('.tasks')
      const cal = calendar.getBoundingClientRect()
      const task = tasks.getBoundingClientRect()
      const wide = window.innerWidth > 1000
      return {
        hidden: ['.surface-strip', '.timer'].every(
          (selector) => getComputedStyle(document.querySelector(selector)).display === 'none',
        ),
        tasksVisible: shown('.tasks'),
        calendarVisible: shown('.calendar'),
        /* Wide: the calendar is the right column, about 60 % of the width.
           Narrow: it sits under the list, because 40/60 of a phone is nothing. */
        wide,
        sideBySide: wide ? cal.left > task.left + 10 : cal.top > task.top,
        calendarShare: Math.round((cal.width / (task.width + cal.width)) * 100),
        calendarTall: cal.height >= window.innerHeight * 0.4,
        modes: document.querySelector('.cal__view-trigger') ? 3 : 0,
        pressed: [...document.querySelectorAll('.view-tabs .focus-toggle')]
          .find((button) => button.textContent.trim() === 'Fokus')
          ?.getAttribute('aria-checked'),
      }
    })
    record(
      kind,
      'focus mode keeps the list and the calendar',
      focused.hidden && focused.tasksVisible && focused.calendarVisible,
      JSON.stringify(focused),
    )
    record(
      kind,
      'the calendar is a large view beside or under the list, with all three modes',
      focused.sideBySide && focused.calendarTall && focused.modes === 3,
      `${focused.sideBySide} / ${focused.calendarTall} / ${focused.modes}`,
    )
    if (focused.wide) {
      record(
        kind,
        'on a wide screen the calendar takes about 60 % of the width',
        focused.calendarShare >= 55 && focused.calendarShare <= 65,
        `${focused.calendarShare} %`,
      )
    }
    record(kind, 'the focus option is chosen while it is on', focused.pressed === 'true', String(focused.pressed))
    await page.locator('.view-tabs [role="radio"]', { hasText: 'Idag' }).click()
    await page.waitForTimeout(300)
    record(
      kind,
      'turning focus off brings the page back',
      await page.evaluate(() => getComputedStyle(document.querySelector('.calendar')).display !== 'none'),
    )

    /* ---------- 1b2. segmented controls, floating dock and menus ---------- */
    const segmented = await page.evaluate(() => {
      const read = (selector) => {
        const root = document.querySelector(selector)
        const box = root?.getBoundingClientRect()
        const options = [...(root?.querySelectorAll('[role="radio"]') ?? [])]
        const thumb = root?.querySelector('.segmented__thumb')?.getBoundingClientRect()
        const active = options.find((option) => option.getAttribute('aria-checked') === 'true')
        const activeBox = active?.getBoundingClientRect()
        return {
          role: root?.getAttribute('role') ?? '',
          height: Math.round(box?.height ?? 0),
          options: options.map((option) => option.textContent.trim()),
          checked: options.map((option) => option.getAttribute('aria-checked')),
          tabs: options.map((option) => option.tabIndex),
          thumbAligned: Boolean(
            thumb &&
              activeBox &&
              Math.abs(thumb.left - activeBox.left) < 1.5 &&
              Math.abs(thumb.top - activeBox.top) < 1.5,
          ),
          thumbHeight: Math.round(thumb?.height ?? 0),
        }
      }
      return {
        theme: read('.theme-switch'),
        view: read('.view-tabs'),
        calendarMenu: (() => {
          const trigger = document.querySelector('.cal__view-trigger')
          return {
            popup: trigger?.getAttribute('aria-haspopup') ?? '',
            expanded: trigger?.getAttribute('aria-expanded') ?? '',
            label: trigger?.getAttribute('aria-label') ?? '',
          }
        })(),
      }
    })
    record(
      kind,
      'the theme switch is a two-option radio group with a 32 px thumb',
      segmented.theme.role === 'radiogroup' &&
        segmented.theme.height === 40 &&
        segmented.theme.options.join('|') === 'Ljust|Mörkt' &&
        segmented.theme.checked.join('|') === 'true|false' &&
        segmented.theme.tabs.join('|') === '0|-1' &&
        segmented.theme.thumbAligned &&
        segmented.theme.thumbHeight === 32,
      JSON.stringify(segmented.theme),
    )
    record(
      kind,
      'the view switch has Idag, Fokus and Tavla as radios',
      segmented.view.role === 'radiogroup' &&
        segmented.view.height === 40 &&
        segmented.view.options.join('|') === 'Idag|Fokus|Tavla' &&
        segmented.view.checked.join('|') === 'true|false|false' &&
        segmented.view.tabs.join('|') === '0|-1|-1' &&
        segmented.view.thumbAligned,
      JSON.stringify(segmented.view),
    )
    record(
      kind,
      'the calendar view is a three-view menu',
      segmented.calendarMenu.popup === 'menu' &&
        segmented.calendarMenu.expanded === 'false' &&
        segmented.calendarMenu.label.includes('Månad'),
      JSON.stringify(segmented.calendarMenu),
    )

    /* Arrow keys move the choice and wrap; a click on the chosen option does
       nothing, as in the template. */
    await page.locator('.view-tabs [role="radio"][aria-checked="true"]').focus()
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(420)
    const byKey = await page.evaluate(() => ({
      focus: document.querySelector('.app')?.dataset.focus ?? '',
      active: document.activeElement?.textContent?.trim() ?? '',
      checked: [...document.querySelectorAll('.view-tabs [role="radio"]')]
        .map((b) => b.getAttribute('aria-checked'))
        .join('|'),
    }))
    record(
      kind,
      'the arrow key moves to Fokus and turns focus on',
      byKey.focus === 'on' && byKey.active === 'Fokus' && byKey.checked === 'false|true|false',
      JSON.stringify(byKey),
    )
    await page.locator('.view-tabs [role="radio"]', { hasText: 'Fokus' }).click()
    await page.waitForTimeout(200)
    record(
      kind,
      'clicking the chosen option again keeps it chosen',
      await page.evaluate(() => document.querySelector('.app')?.dataset.focus === 'on'),
    )
    await page.keyboard.press('Home')
    await page.waitForTimeout(420)
    const byHome = await page.evaluate(() => ({
      focus: document.querySelector('.app')?.dataset.focus ?? '',
      active: document.activeElement?.textContent?.trim() ?? '',
      checked: [...document.querySelectorAll('.view-tabs [role="radio"]')]
        .map((b) => b.getAttribute('aria-checked'))
        .join('|'),
    }))
    record(
      kind,
      'Home returns to Idag and turns focus off',
      byHome.focus === 'off' && byHome.active === 'Idag' && byHome.checked === 'true|false|false',
      JSON.stringify(byHome),
    )

    /* The floating dock follows the template: five 36 px buttons with 16 px
       icons, 16 px gaps, 8 px padding, a 54 px pill 24 px above the bottom. */
    const dock = await page.evaluate(() => {
      const nav = document.querySelector('.dock')
      const box = nav?.getBoundingClientRect()
      const style = nav ? getComputedStyle(nav) : null
      const buttons = [...(nav?.querySelectorAll('.dock__button') ?? [])]
      const icons = [...(nav?.querySelectorAll('.dock__button svg') ?? [])]
      return {
        labels: buttons.map((b) => b.getAttribute('aria-label')).join('|'),
        width: Math.round(box?.width ?? 0),
        height: Math.round(box?.height ?? 0),
        bottomGap: Math.round(window.innerHeight - (box?.bottom ?? 0)),
        padding: style?.padding ?? '',
        gap: style?.gap ?? '',
        blur: /blur\(/.test(style?.backdropFilter ?? ''),
        buttonSizes: buttons.every((b) => {
          const rect = b.getBoundingClientRect()
          return Math.round(rect.width) === 36 && Math.round(rect.height) === 36
        }),
        iconSizes: icons.every((icon) => {
          const rect = icon.getBoundingClientRect()
          return Math.round(rect.width) === 16 && Math.round(rect.height) === 16
        }),
      }
    })
    record(
      kind,
      'the dock has five 36 px icon buttons with 16 px icons',
      dock.labels === 'Idag|Konto|Lägg till|Anteckning|Meny' &&
        dock.buttonSizes &&
        dock.iconSizes,
      JSON.stringify(dock),
    )
    record(
      kind,
      'the dock is a 262 × 54 px glass pill 24 px above the bottom',
      dock.width === 262 &&
        dock.height === 54 &&
        dock.bottomGap === 24 &&
        dock.padding === '8px' &&
        dock.gap === '16px' &&
        dock.blur,
      `${dock.width}×${dock.height} · ${dock.bottomGap} · ${dock.padding} · ${dock.gap} · ${dock.blur}`,
    )

    /* Both menus: open, first item focused, arrows, Escape back to the trigger. */
    await page.locator('#dock-add-button').click()
    await page.waitForTimeout(200)
    const addMenu = await page.evaluate(() => ({
      role: document.querySelector('#dock-add-menu')?.getAttribute('role') ?? '',
      items: [...document.querySelectorAll('#dock-add-menu [role="menuitem"]')]
        .map((i) => i.textContent.trim())
        .join('|'),
      expanded: document.querySelector('#dock-add-button')?.getAttribute('aria-expanded') ?? '',
      focused: document.activeElement?.textContent?.trim() ?? '',
    }))
    record(
      kind,
      'the plus menu offers a task, an event and a habit',
      addMenu.role === 'menu' &&
        addMenu.items === 'Ny uppgift|Ny händelse|Ny vana' &&
        addMenu.expanded === 'true' &&
        addMenu.focused === 'Ny uppgift',
      JSON.stringify(addMenu),
    )
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    const addEnd = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
    await page.keyboard.press('ArrowDown')
    const addWrap = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    const addClosed = await page.evaluate(() => ({
      menu: Boolean(document.querySelector('#dock-add-menu')),
      expanded: document.querySelector('#dock-add-button')?.getAttribute('aria-expanded'),
      focused: document.activeElement?.id ?? '',
    }))
    record(
      kind,
      'the add menu moves with the arrow keys, wraps, and Escape closes it',
      addEnd === 'Ny vana' &&
        addWrap === 'Ny uppgift' &&
        !addClosed.menu &&
        addClosed.expanded === 'false' &&
        addClosed.focused === 'dock-add-button',
      `${addEnd} -> ${addWrap} · ${JSON.stringify(addClosed)}`,
    )
    /* Each add item opens the same form as the page buttons. */
    await page.locator('#dock-add-button').click()
    await page.waitForTimeout(150)
    await page.locator('#dock-add-menu [role="menuitem"]', { hasText: 'Ny uppgift' }).click()
    await page.waitForTimeout(300)
    record(
      kind,
      'Ny uppgift puts the cursor in the task field',
      await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Ny uppgift'),
    )
    await page.evaluate(() => document.activeElement?.blur())
    await page.locator('#dock-add-button').click()
    await page.waitForTimeout(150)
    await page.locator('#dock-add-menu [role="menuitem"]', { hasText: 'Ny händelse' }).click()
    await page.waitForTimeout(350)
    record(kind, 'Ny händelse opens the event form', (await page.locator('.cal__form').count()) === 1)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    await page.locator('#dock-add-button').click()
    await page.waitForTimeout(150)
    await page.locator('#dock-add-menu [role="menuitem"]', { hasText: 'Ny vana' }).click()
    await page.waitForTimeout(500)
    const habitFromDock = await page.evaluate(() => ({
      form: Boolean(document.querySelector('.habits__form')),
      focused: document.activeElement?.className ?? '',
    }))
    record(
      kind,
      'Ny vana opens the habit form and puts the cursor in its field',
      habitFromDock.form && habitFromDock.focused.includes('marks__input'),
      JSON.stringify(habitFromDock),
    )
    await page.locator('.surface--habits .panel__head button', { hasText: 'Stäng' }).click()
    await page.waitForTimeout(250)

    /* The Menu button: Idag, Kalender, Vanor, Tavla. */
    await page.locator('#dock-menu-button').click()
    await page.waitForTimeout(200)
    const navItems = await page.evaluate(() => ({
      items: [...document.querySelectorAll('#dock-menu [role="menuitem"]')]
        .map((i) => i.textContent.trim())
        .join('|'),
      focused: document.activeElement?.textContent?.trim() ?? '',
    }))
    record(
      kind,
      'the menu button lists Idag, Kalender, Vanor and Tavla',
      navItems.items === 'Idag|Kalender|Vanor|Tavla' && navItems.focused === 'Idag',
      JSON.stringify(navItems),
    )
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
    await page.locator('#dock-menu-button').click()
    await page.waitForTimeout(120)
    await page.locator('#dock-menu [role="menuitem"]', { hasText: 'Vanor' }).click()
    await page.waitForTimeout(700)
    const habitsJump = await page.evaluate(() => ({
      top: Math.round(document.querySelector('.surface--habits')?.getBoundingClientRect().top ?? -1),
      menu: Boolean(document.querySelector('#dock-menu')),
      scrolled: window.scrollY > 0,
    }))
    record(
      kind,
      'Vanor scrolls to the habit card',
      habitsJump.menu === false && habitsJump.scrolled && habitsJump.top >= 0 && habitsJump.top < 80,
      JSON.stringify(habitsJump),
    )
    await page.locator('#dock-menu-button').click()
    await page.waitForTimeout(120)
    await page.locator('#dock-menu [role="menuitem"]', { hasText: 'Kalender' }).click()
    await page.waitForTimeout(700)
    const calJump = await page.evaluate(() => ({
      top: Math.round(document.querySelector('.calendar')?.getBoundingClientRect().top ?? -1),
      menu: Boolean(document.querySelector('#dock-menu')),
    }))
    record(
      kind,
      'Kalender scrolls to the calendar',
      calJump.menu === false && calJump.top >= 0 && calJump.top < 80,
      JSON.stringify(calJump),
    )
    await page.locator('#dock-menu-button').click()
    await page.waitForTimeout(120)
    await page.locator('#dock-menu [role="menuitem"]', { hasText: 'Idag' }).click()
    await page.waitForTimeout(700)
    const dayJump = await page.evaluate(() => ({
      top: Math.round(document.querySelector('.masthead')?.getBoundingClientRect().top ?? -1),
      view: document.querySelector('.app')?.dataset.view ?? '',
      menu: Boolean(document.querySelector('#dock-menu')),
    }))
    record(
      kind,
      'Idag in the menu comes back to the top of the day',
      dayJump.menu === false && dayJump.view === 'day' && dayJump.top >= 0 && dayJump.top < 80,
      JSON.stringify(dayJump),
    )

    /* ---------- 1c. the vision board ---------- */
    const boardTab = page.locator('.view-tabs [role="radio"]', { hasText: 'Tavla' })
    await boardTab.click()
    await page.waitForTimeout(500)
    const boardStart = await page.evaluate(() => ({
      view: document.querySelector('.app')?.dataset.view ?? '',
      hash: location.hash,
      stage: Boolean(document.querySelector('.board__stage')),
      emptyNote: document.querySelector('.board__empty-note')?.textContent?.trim() ?? '',
      emptyButtons: [...document.querySelectorAll('.board__empty-actions button')].map((b) =>
        b.textContent.trim(),
      ),
      dayHidden: getComputedStyle(document.querySelector('.left-column')).display,
      dockHidden: document.querySelector('.dock')
        ? getComputedStyle(document.querySelector('.dock')).display === 'none'
        : true,
      tabs: [...document.querySelectorAll('.view-tabs [role="radio"]')].map((b) => [
        b.textContent.trim(),
        b.getAttribute('aria-checked'),
      ]),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }))
    record(kind, 'the vision board opens from its tab', boardStart.view === 'board' && boardStart.stage)
    record(kind, 'the open board is in the address', boardStart.hash === '#tavla', boardStart.hash)
    record(
      kind,
      'the three modes sit in one switch and mark the chosen one',
      JSON.stringify(boardStart.tabs) ===
        JSON.stringify([['Idag', 'false'], ['Fokus', 'false'], ['Tavla', 'true']]),
      JSON.stringify(boardStart.tabs),
    )
    record(
      kind,
      'the empty board has a sentence and two buttons',
      boardStart.emptyNote.length > 10 &&
        boardStart.emptyButtons.join('|') === 'Lägg till bild|Lägg till text',
      JSON.stringify(boardStart.emptyButtons),
    )
    record(
      kind,
      'the board replaces the day and hides the dock',
      boardStart.dayHidden === 'none' && boardStart.dockHidden,
      `${boardStart.dayHidden} / ${boardStart.dockHidden}`,
    )
    record(kind, 'the board stays inside the screen', !boardStart.overflow)

    /* ---------- 1c2. the wide board fits the window ---------- */
    /* A wide screen shows the whole 2400 × 1600 board at once: nothing has to
       be panned to be read, no sideways scrollbar appears, and the tools keep
       one row. */
    const readView = () =>
      page.evaluate(() => {
        const stage = document.querySelector('.board__stage').getBoundingClientRect()
        const world = document.querySelector('.board__world')
        const box = world.getBoundingClientRect()
        const transform = world.style.transform
        const scale = Number(transform.match(/scale\(([\d.]+)\)/)?.[1] ?? 0)
        const move = transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/)
        const tools = [...document.querySelectorAll('.board__tools button')].map((button) =>
          button.getBoundingClientRect(),
        )
        return {
          scale,
          tx: move ? Number(move[1]) : 0,
          ty: move ? Number(move[2]) : 0,
          inside:
            box.left >= stage.left - 1 &&
            box.top >= stage.top - 1 &&
            box.right <= stage.right + 1 &&
            box.bottom <= stage.bottom + 1,
          rows: new Set(tools.map((tool) => Math.round(tool.top))).size,
          toolsInside: tools.every((tool) => tool.left >= 0 && tool.right <= window.innerWidth),
          sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
        }
      })

    if (kind !== 'mobile') {
      const wideStart = await readView()
      record(
        kind,
        'the whole wide board is visible when it opens',
        wideStart.inside && wideStart.scale > 0,
        `scale ${wideStart.scale.toFixed(3)}`,
      )
      record(kind, 'the wide board needs no sideways scroll', !wideStart.sideways)
      record(
        kind,
        'the board tools stay on one row',
        wideStart.rows === 1 && wideStart.toolsInside,
        `${wideStart.rows} rad(er)`,
      )

      /* The wheel zooms where the pointer is. */
      const stageBox = await page.evaluate(() => {
        const rect = document.querySelector('.board__stage').getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      })
      await page.mouse.move(stageBox.x, stageBox.y)
      await page.mouse.wheel(0, -240)
      await page.waitForTimeout(300)
      const zoomed = await readView()
      record(
        kind,
        'the wheel zooms the board',
        zoomed.scale > wideStart.scale,
        `${wideStart.scale.toFixed(3)} -> ${zoomed.scale.toFixed(3)}`,
      )
      record(kind, 'a zoomed board no longer lies whole in the surface', !zoomed.inside)

      /* Space pans a zoomed board, even with the pointer on the surface. */
      await page.keyboard.down('Space')
      await page.mouse.down()
      await page.mouse.move(stageBox.x - 140, stageBox.y + 40, { steps: 8 })
      await page.mouse.up()
      await page.keyboard.up('Space')
      await page.waitForTimeout(300)
      const panned = await readView()
      record(
        kind,
        'space and a drag pan the zoomed board',
        Math.round(panned.tx) !== Math.round(zoomed.tx) || Math.round(panned.ty) !== Math.round(zoomed.ty),
        `${zoomed.tx.toFixed(0)},${zoomed.ty.toFixed(0)} -> ${panned.tx.toFixed(0)},${panned.ty.toFixed(0)}`,
      )

      await page.locator('.board__zoom--text', { hasText: 'Passa' }).click()
      await page.waitForTimeout(400)
      const passad = await readView()
      record(
        kind,
        'Passa shows the whole board in the surface',
        passad.inside && passad.scale === wideStart.scale,
        `scale ${passad.scale.toFixed(3)}`,
      )
    }

    await page.locator('.board__empty-actions button', { hasText: 'Lägg till text' }).click()
    await page.waitForSelector('.board-sheet')
    const editor = await page.evaluate(() => ({
      sheetAtBottom:
        Math.round(document.querySelector('.board-sheet__card').getBoundingClientRect().bottom) >=
        window.innerHeight - 2,
      swatches: document.querySelectorAll('.board-sheet__color').length,
      chips: document.querySelectorAll('.board-sheet__chip').length,
    }))
    record(
      kind,
      'the text editor is a sheet with sizes and colours',
      editor.sheetAtBottom && editor.swatches === 6 && editor.chips === 4,
      JSON.stringify(editor),
    )
    await page.fill('#board-text', 'Ett lugnt hem')
    await page.locator('.board-sheet__chip', { hasText: 'Fet' }).click()
    await page.locator('.board-sheet__color').nth(1).click()
    await page.locator('.board-sheet__actions .button--primary').click()
    await page.waitForTimeout(400)
    const placed = await page.evaluate(() => {
      const words = document.querySelector('.board__words')
      let saved = -1
      try {
        saved = JSON.parse(localStorage.getItem('dagens.state.v2')).board.length
      } catch {
        saved = -1
      }
      return {
        count: document.querySelectorAll('.board__item').length,
        text: words?.textContent ?? '',
        weight: words ? getComputedStyle(words).fontWeight : '',
        saved,
      }
    })
    record(
      kind,
      'a text card lands on the board',
      placed.count === 1 && placed.text === 'Ett lugnt hem',
      `${placed.count} / ${placed.text}`,
    )
    record(kind, 'the text keeps its style', placed.weight === '700', placed.weight)
    record(kind, 'the board is saved on the device at once', placed.saved === 1, String(placed.saved))

    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(700)
    const boardReload = await page.evaluate(() => ({
      view: document.querySelector('.app')?.dataset.view ?? '',
      hash: location.hash,
      items: document.querySelectorAll('.board__item').length,
    }))
    record(
      kind,
      'a reload lands on the board again',
      boardReload.hash === '#tavla' && boardReload.view === 'board' && boardReload.items === 1,
      JSON.stringify(boardReload),
    )

    await page.locator('.board__item').first().click()
    await page.waitForTimeout(250)
    const chosenBoard = await page.evaluate(() => {
      const item = document.querySelector('.board__item')
      return {
        selected: item?.dataset.selected ?? '',
        handles: document.querySelectorAll('.board__handle').length,
        actions: [...document.querySelectorAll('.board__actions button')].map((b) =>
          b.textContent.trim(),
        ),
        left: parseFloat(item?.style.left ?? '0'),
      }
    })
    record(
      kind,
      'a chosen item gets a frame, handles and a menu',
      chosenBoard.selected === 'true' &&
        chosenBoard.handles === 4 &&
        chosenBoard.actions.includes('Ta bort') &&
        chosenBoard.actions.includes('Lägg överst'),
      JSON.stringify(chosenBoard.actions),
    )
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    const movedByKey = await page.evaluate(() =>
      parseFloat(document.querySelector('.board__item')?.style.left ?? '0'),
    )
    record(
      kind,
      'the arrow keys move the item',
      movedByKey > chosenBoard.left,
      `${chosenBoard.left} -> ${movedByKey}`,
    )
    await page.keyboard.press('Delete')
    await page.waitForTimeout(300)
    record(
      kind,
      'Delete removes the chosen item',
      (await page.locator('.board__item').count()) === 0,
    )

    /* ---------- 1d. an item saved outside the board comes back in ---------- */
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('dagens.state.v2') ?? '{}')
      state.board = [
        {
          id: 'outside',
          kind: 'text',
          x: -400,
          y: -300,
          w: 420,
          h: 120,
          rotation: 0,
          text: 'Utanför',
          body: '',
          size: 40,
          bold: false,
          color: 'sten',
          src: '',
        },
      ]
      state.boardAt = 10
      localStorage.setItem('dagens.state.v2', JSON.stringify(state))
    })
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(800)
    const repaired = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('dagens.state.v2') ?? '{}').board?.[0] ?? {}
      return {
        x: Math.round(saved.x ?? -1),
        y: Math.round(saved.y ?? -1),
        notice: document.querySelector('.board__notice')?.textContent?.trim() ?? '',
      }
    })
    record(
      kind,
      'a thing saved outside the board is brought back in',
      repaired.x === 0 && repaired.y === 0,
      `${repaired.x}, ${repaired.y}`,
    )
    record(
      kind,
      'the board says that it moved something',
      repaired.notice === 'En text flyttades in i tavlan.',
      repaired.notice,
    )

    /* ---------- 1e. the way out of the editing mode ---------- */
    const doneButton = await page.evaluate(() => {
      const button = document.querySelector('.board__tool--done')
      if (!button) return null
      return {
        text: button.textContent.trim(),
        height: Math.round(button.getBoundingClientRect().height),
        visible: Boolean(button.getClientRects().length),
        label: button.getAttribute('aria-label') ?? '',
      }
    })
    record(
      kind,
      'a Klar button always sits in the board tools',
      Boolean(doneButton) && doneButton.visible && doneButton.text === 'Klar',
      doneButton?.label ?? '',
    )
    record(
      kind,
      'Klar is easy to hit',
      kind === 'mobile' ? (doneButton?.height ?? 0) >= 44 : (doneButton?.height ?? 0) >= 40,
      String(doneButton?.height),
    )

    await page.locator('.board__item').first().click()
    await page.waitForTimeout(250)
    await page.locator('.board__tool--done').click()
    await page.waitForTimeout(350)
    const calm = await page.evaluate(() => ({
      selected: document.querySelectorAll('.board__item[data-selected="true"]').length,
      handles: document.querySelectorAll('.board__handle').length,
      actions: document.querySelectorAll('.board__actions').length,
      view: document.querySelector('.app')?.dataset.view ?? '',
    }))
    record(
      kind,
      'Klar lets go of the chosen item',
      calm.selected === 0 && calm.handles === 0 && calm.actions === 0 && calm.view === 'board',
      JSON.stringify(calm),
    )

    /* A tap on an empty part of the surface lets go as well. */
    await page.locator('.board__item').first().click()
    await page.waitForTimeout(250)
    const stageCorner = await page.evaluate(() => {
      const rect = document.querySelector('.board__stage').getBoundingClientRect()
      return { x: rect.left + rect.width - 22, y: rect.top + rect.height - 22 }
    })
    await page.mouse.click(stageCorner.x, stageCorner.y)
    await page.waitForTimeout(250)
    record(
      kind,
      'a tap on the empty surface lets go too',
      await page.evaluate(
        () => document.querySelectorAll('.board__item[data-selected="true"]').length === 0,
      ),
    )

    /* The keyboard cannot push the last item out through the edge. */
    await page.locator('.board__item').first().click()
    await page.waitForTimeout(200)
    for (let step = 0; step < 40; step += 1) await page.keyboard.press('ArrowLeft')
    for (let step = 0; step < 40; step += 1) await page.keyboard.press('ArrowUp')
    await page.waitForTimeout(300)
    const atEdge = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('dagens.state.v2') ?? '{}').board?.[0] ?? {}
      return { x: Math.round(saved.x ?? -1), y: Math.round(saved.y ?? -1) }
    })
    record(
      kind,
      'the keyboard stops at the board edge',
      atEdge.x === 0 && atEdge.y === 0,
      `${atEdge.x}, ${atEdge.y}`,
    )

    /* ---------- 1f. a fitted board shows a thing in the corner and the grid ---------- */
    if (kind !== 'mobile') {
      await page.locator('.board__zoom--text', { hasText: 'Passa' }).click()
      await page.waitForTimeout(400)
      const cornerSeen = await page.evaluate(() => {
        const stage = document.querySelector('.board__stage').getBoundingClientRect()
        const item = document.querySelector('.board__item').getBoundingClientRect()
        return {
          seen:
            item.left >= stage.left - 1 &&
            item.top >= stage.top - 1 &&
            item.right <= stage.right + 1 &&
            item.bottom <= stage.bottom + 1,
          scale: Number(
            document.querySelector('.board__world').style.transform.match(/scale\(([\d.]+)\)/)?.[1] ?? 0,
          ),
        }
      })
      record(
        kind,
        'a thing at the board corner is seen without panning',
        cornerSeen.seen,
        `scale ${cornerSeen.scale.toFixed(3)}`,
      )

      /* One flow: size, frames, place, then the button. It starts on the old
         grid, so the first press makes the whole board with large frames. */
      await page.locator('.board__tool--grid').click()
      await page.waitForSelector('.board-grid__all')
      const sheetFirst = await page.evaluate(() => {
        const add = document.querySelector('.board-grid__all')
        const card = add?.closest('.sheet__card')
        const pressed = [...document.querySelectorAll('.board-grid__quick-button[aria-pressed="true"]')]
        const notes = [...document.querySelectorAll('.board-grid__note')].map((el) => el.textContent.trim())
        return {
          pressed: pressed.map((el) => el.textContent.trim()),
          disabledAreas: [...document.querySelectorAll('.board-grid__area')].filter((el) => el.disabled).length,
          areaCount: document.querySelectorAll('.board-grid__area').length,
          placeNote: notes.some((text) => text.includes('Hela tavlan behöver ingen plats')),
          empty: document.querySelector('.board-grid__empty')?.textContent?.trim(),
          addHeight: Math.round(add?.getBoundingClientRect().height ?? 0),
          addInsideSheet: card
            ? add.getBoundingClientRect().bottom <= card.getBoundingClientRect().bottom + 1
            : false,
        }
      })
      record(
        kind,
        'the sheet starts on Hela tavlan and 3×2',
        sheetFirst.pressed.join('|') === 'Hela tavlan|3×2',
        sheetFirst.pressed.join('|'),
      )
      record(
        kind,
        'Hela tavlan turns the nine places off and says why',
        sheetFirst.disabledAreas === 9 && sheetFirst.areaCount === 9 && sheetFirst.placeNote,
        `${sheetFirst.disabledAreas} av ${sheetFirst.areaCount}`,
      )
      record(
        kind,
        'the empty list says that there is no grid yet',
        sheetFirst.empty === 'Inga rutnät än.',
        sheetFirst.empty ?? '',
      )
      record(
        kind,
        'the add button is ready to press without scrolling',
        sheetFirst.addHeight >= 44 && sheetFirst.addInsideSheet,
        `${sheetFirst.addHeight} px`,
      )

      await page.locator('.board-grid__all').click()
      await page.waitForTimeout(400)
      const bigGrid = await page.evaluate(() => {
        const layer = document.querySelector('.board__grid')
        const board = document.querySelector('.board__world').getBoundingClientRect()
        if (!layer) return { exists: false }
        const box = layer.getBoundingClientRect()
        const saved = JSON.parse(localStorage.getItem('dagens.state.v2') ?? '{}')
        const grid = saved.grids?.[0]
        return {
          exists: true,
          coversBoard:
            Math.abs(box.width - board.width) < 1 && Math.abs(box.height - board.height) < 1,
          cellBoard: grid ? { w: Math.round(grid.w / grid.cols), h: Math.round(grid.h / grid.rows) } : null,
          cellScreen: { w: Math.round(box.width / 3), h: Math.round(box.height / 2) },
          tool: document.querySelector('.board__tool--grid')?.textContent?.trim(),
          insideBoard:
            box.left >= board.left - 1 &&
            box.right <= board.right + 1 &&
            box.top >= board.top - 1 &&
            box.bottom <= board.bottom + 1,
        }
      })
      record(
        kind,
        'a new grid covers the whole board',
        Boolean(bigGrid.exists) && bigGrid.coversBoard && bigGrid.insideBoard,
      )
      record(
        kind,
        'a 3x2 frame is as large as before',
        bigGrid.cellBoard?.w === 800 && bigGrid.cellBoard?.h === 800,
        `${bigGrid.cellBoard?.w}x${bigGrid.cellBoard?.h} bordspx, ${bigGrid.cellScreen?.w}x${bigGrid.cellScreen?.h} skärmpx`,
      )
      record(
        kind,
        'the grid tool shows the frame size',
        bigGrid.tool?.includes('3×2'),
        bigGrid.tool ?? '',
      )

      record(
        kind,
        'the list names the size of the new grid',
        await page.evaluate(() => document.querySelector('.board-grid__row-text')?.textContent?.trim() === '3×2 · Hela tavlan'),
        await page.evaluate(() => document.querySelector('.board-grid__row-text')?.textContent?.trim() ?? ''),
      )

      /* A small grid is a choice in the same flow, and the place puts it in a
         corner. Both grids lie inside the board while the sheet stays open. */
      await page.locator('.board-grid__quick-button', { hasText: 'Liten' }).click()
      await page.locator('.board-grid__quick-button', { hasText: '2×2' }).click()
      await page.locator('.board-grid__area', { hasText: 'Nere höger' }).click()
      const smallChoice = await page.evaluate(() => ({
        pressedArea: document.querySelector('.board-grid__area[aria-pressed="true"]')?.textContent?.trim(),
        note: [...document.querySelectorAll('.board-grid__note')].map((el) => el.textContent.trim()),
      }))
      record(
        kind,
        'a small grid gets a place that is already chosen',
        smallChoice.pressedArea === 'Nere höger' &&
          smallChoice.note.some((text) => text.includes('valda platsen')),
        smallChoice.pressedArea ?? '',
      )
      await page.locator('.board-grid__all').click()
      await page.waitForTimeout(400)
      const twoGrids = await page.evaluate(() => {
        const board = document.querySelector('.board__world').getBoundingClientRect()
        const boxes = [...document.querySelectorAll('.board__grid')].map((el) => el.getBoundingClientRect())
        const saved = JSON.parse(localStorage.getItem('dagens.state.v2') ?? '{}')
        return {
          count: boxes.length,
          insideBoard: boxes.every(
            (box) =>
              box.left >= board.left - 1 &&
              box.right <= board.right + 1 &&
              box.top >= board.top - 1 &&
              box.bottom <= board.bottom + 1,
          ),
          smallAtBottomRight: boxes.length === 2 && boxes[1].left > board.left + board.width / 2 - 1 && boxes[1].top > board.top + board.height / 2 - 1,
          smallKeepsSize: saved.grids?.[1]?.w === 800 && saved.grids?.[1]?.h === 533,
          secondRow: document.querySelectorAll('.board-grid__row-text')[1]?.textContent?.trim(),
          rows: document.querySelectorAll('.board-grid__row').length,
          bigStillWhole: saved.grids?.[0] ? saved.grids[0].x === 0 && saved.grids[0].y === 0 : false,
          smallSize: saved.grids?.[1] ? { w: Math.round(saved.grids[1].w), h: Math.round(saved.grids[1].h) } : null,
          gripHeight: Math.round([...document.querySelectorAll('.board__grid-grip')][0]?.getBoundingClientRect().height ?? 0),
        }
      })
      record(
        kind,
        'two grids lie inside the board',
        twoGrids.count === 2 && twoGrids.insideBoard,
        `${twoGrids.count} rutnät`,
      )
      record(
        kind,
        'the small grid sits at the bottom right and keeps its size',
        Boolean(twoGrids.smallAtBottomRight) &&
          Boolean(twoGrids.bigStillWhole) &&
          Boolean(twoGrids.smallKeepsSize),
        `${twoGrids.smallSize?.w}x${twoGrids.smallSize?.h} bordspx`,
      )
      record(
        kind,
        'the list names the size and the place of both grids',
        twoGrids.rows === 2 && twoGrids.secondRow === '2×2 · Liten · Nere höger',
        twoGrids.secondRow ?? '',
      )
      record(
        kind,
        'a grid grip has a thumb-height target',
        twoGrids.gripHeight >= 40,
        `${twoGrids.gripHeight} px`,
      )

      /* Leave the board as it was found: both grids go one by one, the list
         follows, and the things stay. */
      const itemsBefore = await page.locator('.board__item').count()
      const removes = await page.locator('.board-grid__remove').count()
      await page.locator('.board-grid__remove').first().click()
      await page.waitForTimeout(200)
      const afterOne = await page.evaluate(() => ({
        rows: document.querySelectorAll('.board-grid__row').length,
        layers: document.querySelectorAll('.board__grid').length,
      }))
      record(
        kind,
        'one grid is removed and the list follows',
        removes === 2 && afterOne.rows === 1 && afterOne.layers === 1,
        `${afterOne.rows} kvar`,
      )
      await page.locator('.board-grid__remove').first().click()
      await page.waitForTimeout(200)
      await page.locator('.board-grid__actions .button--primary').click()
      await page.waitForTimeout(300)
      record(
        kind,
        'a grid is removed and the things stay on the board',
        removes === 2 &&
          (await page.locator('.board__grid').count()) === 0 &&
          (await page.locator('.board__item').count()) === itemsBefore,
      )
    }

    await boardTab.click()
    await page.waitForTimeout(400)
    record(
      kind,
      'the tab closes the board and the day comes back',
      await page.evaluate(
        () =>
          document.querySelector('.app')?.dataset.view === 'day' &&
          location.hash === '' &&
          getComputedStyle(document.querySelector('.left-column')).display !== 'none',
      ),
    )

    /* ---------- 2. the note, now the first thing under the header ---------- */
    const planButtons = await page.locator('.claude-button').count()
    record(kind, 'the parked planner button is hidden', planButtons === 0, String(planButtons))

    const noteInfo = await page.evaluate(() => {
      const note = document.querySelector('.surface--note')
      if (!note) return null
      const strip = document.querySelector('.surface-strip')
      const head = document.querySelector('.masthead')
      const box = note.getBoundingClientRect()
      return {
        exists: true,
        belowSearch: Boolean(strip && head) && strip.getBoundingClientRect().top >= head.getBoundingClientRect().bottom - 1,
        inside: box.x >= 0 && box.right <= window.innerWidth,
        heading: note.querySelector('#note-title')?.textContent ?? '',
      }
    })
    record(kind, 'the note sits below the header, with no empty row above it', Boolean(noteInfo?.belowSearch))
    record(kind, 'the note stays inside the screen', Boolean(noteInfo?.inside))
    record(kind, 'the note has a heading of its own', noteInfo?.heading === 'Anteckning', noteInfo?.heading ?? '')

    await page.click('.surface--note .text-button')
    await page.waitForTimeout(200)
    await page.fill('#note-field', 'Ring tandläkaren om tiden.')
    await page.waitForTimeout(400)
    record(
      kind,
      'typing in the note is confirmed as saved',
      (await page.locator('#note-field').inputValue()) === 'Ring tandläkaren om tiden.',
    )

    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(600)
    const keptNote = await page.locator('#note-field').inputValue().catch(() => '')
    record(kind, 'the note survives a reload', keptNote.startsWith('Ring tandläkaren'), keptNote)

    /* ---------- 4b. the bookmark shelf is hidden, its saved rows are not ---------- */
    /* A bookmark is put into the saved state on purpose. The shelf must not be
       drawn, but a later save must keep the row, so nothing is lost. */
    await page.evaluate(() => {
      const raw = localStorage.getItem('dagens.state.v2')
      const state = raw ? JSON.parse(raw) : {}
      state.bookmarks = [{ id: 'b1', title: 'dn.se', url: 'https://dn.se/', updatedAt: 2 }]
      state.bookmarksAt = 2
      localStorage.setItem('dagens.state.v2', JSON.stringify(state))
    })
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(600)

    const shelf = await page.evaluate(() => ({
      block: Boolean(document.querySelector('.surface--marks')),
      heading: [...document.querySelectorAll('h2')].some((node) => node.textContent.trim() === 'Bokmärken'),
      note: Boolean(document.querySelector('.surface--note')),
      habits: Boolean(document.querySelector('.surface--habits')),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }))
    record(kind, 'the bookmark shelf is not drawn', !shelf.block && !shelf.heading)
    record(kind, 'the note and the habits stay in the strip', shelf.note && shelf.habits)
    record(kind, 'the strip stays inside the screen', !shelf.overflow)

    /* ---------- 4c. habits in the third surface ---------- */
    const habitInfo = await page.evaluate(() => {
      const board = document.querySelector('.surface--habits')
      if (!board) return null
      const box = board.getBoundingClientRect()
      return {
        exists: true,
        heading: board.querySelector('#habits-title')?.textContent ?? '',
        inside: box.x >= 0 && box.right <= window.innerWidth,
        empty: Boolean(board.querySelector('.habits__empty')),
        clearDisabled: board.querySelector('.habits__clear')?.disabled ?? false,
        days: board.querySelectorAll('.habits__day').length,
      }
    })
    record(kind, 'the habit board sits in the strip', Boolean(habitInfo?.exists))
    record(kind, 'the habit board has a heading', habitInfo?.heading === 'Vanor', habitInfo?.heading ?? '')
    record(kind, 'the habit board stays inside the screen', Boolean(habitInfo?.inside))
    record(kind, 'an empty habit board invites the first habit', Boolean(habitInfo?.empty))
    record(kind, 'clear week is disabled when nothing is ticked', habitInfo?.clearDisabled === true)

    await page.click('.surface--habits .text-button')
    await page.waitForTimeout(200)
    await page.fill('.surface--habits .marks__input', 'Röra på mig')
    await page.click('.surface--habits .marks__save')
    await page.waitForTimeout(400)

    const habitRow = await page.evaluate(() => {
      const row = document.querySelector('.habits__row')
      if (!row) return null
      const name = row.querySelector('.habits__name')?.textContent ?? ''
      const dots = [...row.querySelectorAll('.habits__day')]
      const todayIndex = dots.findIndex((dot) => dot.dataset.today === 'true')
      const box = row.getBoundingClientRect()
      const summary = document.querySelector('.surface--habits .habits__summary')
      return {
        name,
        dots: dots.length,
        todayCount: dots.filter((dot) => dot.dataset.today === 'true').length,
        todayIndex,
        todayLabel: dots[todayIndex]?.getAttribute('aria-label') ?? '',
        allUnchecked: dots.every((dot) => dot.getAttribute('aria-checked') === 'false'),
        inside: box.x >= 0 && box.right <= window.innerWidth,
        streak: row.querySelector('.habits__streak')?.textContent?.trim() ?? '',
        remove: Boolean(row.querySelector('.habits__tool--remove')),
        edit: Boolean(row.querySelector('.habits__tool')),
        total: summary?.querySelector('.habits__stat-value')?.innerText.replace(/\s+/g, '') ?? '',
        pct: summary?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') ?? '',
      }
    })
    record(kind, 'a habit can be added', habitRow?.name === 'Röra på mig', habitRow?.name ?? '')
    record(kind, 'a habit shows seven days', habitRow?.dots === 7, String(habitRow?.dots))
    record(kind, 'today is marked exactly once', habitRow?.todayCount === 1 && habitRow?.todayIndex >= 0, String(habitRow?.todayIndex))
    record(kind, 'today says it is today', habitRow?.todayLabel.includes(', idag:') === true, habitRow?.todayLabel ?? '')
    record(kind, 'no day is ticked at first', Boolean(habitRow?.allUnchecked))
    record(kind, 'an empty streak says nothing', habitRow?.streak === '', habitRow?.streak ?? '')
    record(kind, 'the habit row stays inside the screen', Boolean(habitRow?.inside))
    record(kind, 'the row has an edit and a remove button', habitRow?.edit === true && habitRow?.remove === true)
    record(kind, 'the summary counts all seven days', habitRow?.total === '0/7' && habitRow?.pct === '0', `${habitRow?.total} ${habitRow?.pct}%`)

    const habitDays = page.locator('.surface--habits .habits__row').first().locator('.habits__day')
    const todayIndex = habitRow?.todayIndex ?? 0
    const yesterdayIndex = todayIndex > 0 ? todayIndex - 1 : -1
    await habitDays.nth(todayIndex).click()
    await page.waitForTimeout(250)
    if (yesterdayIndex >= 0) {
      await habitDays.nth(yesterdayIndex).click()
      await page.waitForTimeout(350)
    }

    const tickedDays = await page.evaluate(() => {
      const row = document.querySelector('.habits__row')
      const dots = [...(row?.querySelectorAll('.habits__day') ?? [])]
      const todayIndex = dots.findIndex((dot) => dot.dataset.today === 'true')
      const summary = document.querySelector('.surface--habits .habits__summary')
      return {
        today: dots[todayIndex]?.getAttribute('aria-checked'),
        yesterday: todayIndex > 0 ? dots[todayIndex - 1]?.getAttribute('aria-checked') : 'true',
        streak: row?.querySelector('.habits__streak')?.textContent?.trim() ?? '',
        total: summary?.querySelector('.habits__stat-value')?.innerText.replace(/\s+/g, '') ?? '',
        pct: summary?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') ?? '',
      }
    })
    record(kind, 'a day can be ticked', tickedDays.today === 'true', String(tickedDays.today))
    record(
      kind,
      'the streak follows the ticked days',
      tickedDays.streak === (yesterdayIndex >= 0 ? '2 dagar i rad' : '1 dag i rad'),
      tickedDays.streak,
    )
    record(kind, 'the summary follows the tick', tickedDays.total === (yesterdayIndex >= 0 ? '2/7' : '1/7'), tickedDays.total)

    /* Arrow keys move between the days; the grid has one tab stop. */
    const firstDayLabel = await habitDays.first().getAttribute('aria-label')
    const secondDayLabel = await habitDays.nth(1).getAttribute('aria-label')
    await habitDays.nth(todayIndex).focus()
    await page.keyboard.press('Home')
    const focusHome = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
    await page.keyboard.press('ArrowRight')
    const focusNext = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
    const tabStops = await page.evaluate(
      () => [...document.querySelectorAll('.surface--habits .habits__day')].filter((dot) => dot.tabIndex === 0).length,
    )
    record(kind, 'Home moves to the first day', focusHome === firstDayLabel, focusHome ?? '')
    record(kind, 'an arrow key moves to the next day', focusNext === secondDayLabel && secondDayLabel !== firstDayLabel, `${focusHome} -> ${focusNext}`)
    record(kind, 'the day grid has one tab stop', tabStops === 1, String(tabStops))

    /* Clear week and the timed undo. */
    await page.click('.surface--habits .habits__clear')
    await page.waitForTimeout(250)
    const cleared = await page.evaluate(() => {
      const board = document.querySelector('.surface--habits')
      const dots = [...board.querySelectorAll('.habits__day')]
      return {
        checked: dots.filter((dot) => dot.getAttribute('aria-checked') === 'true').length,
        banner: board.querySelector('.habits__undo')?.innerText.replace(/\s+/g, ' ') ?? '',
        disabled: board.querySelector('.habits__clear')?.disabled ?? false,
      }
    })
    record(kind, 'clear week unticks every day', cleared.checked === 0, String(cleared.checked))
    record(kind, 'clear week offers Undo', cleared.banner.includes('Veckan rensad.') && cleared.banner.includes('Ångra'), cleared.banner)
    record(kind, 'clear week is disabled after clearing', cleared.disabled === true)
    await page.click('.surface--habits .habits__undo-btn')
    await page.waitForTimeout(250)
    const undone = await page.evaluate(() => {
      const row = document.querySelector('.habits__row')
      const dots = [...(row?.querySelectorAll('.habits__day') ?? [])]
      const todayIndex = dots.findIndex((dot) => dot.dataset.today === 'true')
      return {
        today: dots[todayIndex]?.getAttribute('aria-checked'),
        banner: Boolean(document.querySelector('.surface--habits .habits__undo')),
      }
    })
    record(kind, 'Undo puts the ticks back', undone.today === 'true', String(undone.today))
    record(kind, 'the Undo banner closes after Undo', undone.banner === false)

    /* An untick is a real edit, and the streak follows it down again. */
    await habitDays.nth(todayIndex).click()
    await page.waitForTimeout(350)
    const unticked = await page.evaluate(() => {
      const row = document.querySelector('.habits__row')
      const dots = [...(row?.querySelectorAll('.habits__day') ?? [])]
      const todayIndex = dots.findIndex((dot) => dot.dataset.today === 'true')
      return {
        today: dots[todayIndex]?.getAttribute('aria-checked'),
        streak: row?.querySelector('.habits__streak')?.textContent?.trim() ?? '',
        pressed: dots.map((dot) => dot.getAttribute('aria-checked')),
      }
    })
    record(kind, 'a ticked day can be unticked', unticked.today === 'false', String(unticked.today))
    record(
      kind,
      'the streak drops when today is unticked',
      unticked.streak === (yesterdayIndex >= 0 ? '1 dag i rad' : ''),
      unticked.streak,
    )

    await page.screenshot({ path: `test-results/habits-${kind}.png` })

    /* The habit and its days survive a reload, so they are really saved. */
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(700)
    const habitAfter = await page.evaluate(() => {
      const row = document.querySelector('.habits__row')
      const saved = JSON.parse(localStorage.getItem('dagens.state.v2') ?? '{}')
      return {
        name: row?.querySelector('.habits__name')?.textContent ?? '',
        pressed: [...(row?.querySelectorAll('.habits__day') ?? [])].map((dot) => dot.getAttribute('aria-checked')),
        bookmarks: Array.isArray(saved.bookmarks) ? saved.bookmarks.length : -1,
        bookmarkUrl: saved.bookmarks?.[0]?.url ?? '',
      }
    })
    record(kind, 'the habit survives a reload', habitAfter.name === 'Röra på mig', habitAfter.name)
    record(
      kind,
      'its ticked days survive too',
      habitAfter.pressed.join(',') === unticked.pressed.join(','),
      habitAfter.pressed.join(','),
    )
    record(
      kind,
      'a saved bookmark is kept while the shelf is hidden',
      habitAfter.bookmarks === 1 && habitAfter.bookmarkUrl === 'https://dn.se/',
      `${habitAfter.bookmarks} · ${habitAfter.bookmarkUrl}`,
    )

    /* ---------- 4d. the calendar is the app's own, not an iframe ---------- */
    const calBase = await page.evaluate(() => {
      const panel = document.querySelector('.calendar')
      const grid = panel?.querySelector('.cal__grid')
      const cells = [...(panel?.querySelectorAll('.cal__cell') ?? [])]
      const selected = panel?.querySelector('.cal__cell[data-selected="true"]')
      const today = panel?.querySelector('.cal__cell[data-today="true"]')
      const box = panel?.getBoundingClientRect()
      return {
        grid: Boolean(grid),
        cells: cells.length,
        headers: [...(panel?.querySelectorAll('.cal__weekday') ?? [])]
          .map((node) => node.textContent.trim())
          .join(' '),
        wholeWeeks: cells.length % 7 === 0 && cells.length >= 28 && cells.length <= 42,
        todayCount: panel?.querySelectorAll('.cal__cell[data-today="true"]').length ?? 0,
        selectedIsToday: Boolean(selected && today && selected === today),
        month: panel?.querySelector('.cal__month')?.textContent?.trim() ?? '',
        inside: Boolean(box) && box.x >= 0 && box.right <= window.innerWidth + 1,
        frames: document.querySelectorAll('iframe').length,
        /* On a phone the panel hides its own button: the dock has it. */
        hasNew: Boolean(panel?.querySelector('.cal__new') && panel.querySelector('.cal__new').getClientRects().length),
        hasDockNew: Boolean(document.querySelector('#dock-add-button')),
      }
    })
    record(kind, 'the calendar shows a month grid', calBase.grid && calBase.cells > 0, String(calBase.cells))
    record(kind, 'the month grid is whole weeks', calBase.wholeWeeks, String(calBase.cells))
    /* Three letters, so "T" cannot mean both tisdag and torsdag. */
    record(
      kind,
      'the week runs Sunday to Saturday like the reference',
      calBase.headers === 'Sön Mån Tis Ons Tors Fre Lör',
      calBase.headers,
    )
    record(kind, 'today is marked exactly once', calBase.todayCount === 1, String(calBase.todayCount))
    record(kind, 'today is the chosen day at first', calBase.selectedIsToday)
    record(kind, 'the month is named', /^[A-ZÅÄÖ][a-zåäö]+ \d{4}$/.test(calBase.month), calBase.month)
    record(kind, 'the calendar stays inside the screen', calBase.inside)
    record(kind, 'the old Google frame is gone', calBase.frames === 0, String(calBase.frames))
    record(
      kind,
      'a new event can be started from one clear button',
      kind === 'mobile' ? calBase.hasDockNew : calBase.hasNew,
    )

    /* A timed event: title, time, saved from the same form that editing uses.
       On a phone the calendar's own button is hidden, so the dock's plus menu
       writes the event once the calendar is in front. */
    if (kind === 'mobile') {
      await page.locator('.calendar').scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await page.locator('#dock-add-button').click()
      await page.waitForTimeout(200)
      record(
        kind,
        'by the calendar the plus menu offers a new event',
        (await page.locator('#dock-add-menu [role="menuitem"]', { hasText: 'Ny händelse' }).count()) === 1,
      )
      await page.locator('#dock-add-menu [role="menuitem"]', { hasText: 'Ny händelse' }).click()
    } else {
      await page.click('.cal__new')
    }
    await page.waitForTimeout(200)
    record(kind, 'the event form opens', (await page.locator('.cal__form').count()) === 1)
    await page.fill('.cal__field--title .cal__input', 'Tandläkare')
    await page.fill('.cal__field--time .cal__input', '14:30')
    await page.click('.cal__actions .button--primary')
    await page.waitForTimeout(350)

    const timed = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.cal__item')]
      const first = items[0]
      return {
        items: items.length,
        time: first?.querySelector('.cal__time')?.textContent?.trim() ?? '',
        title: first?.querySelector('.cal__title')?.textContent?.trim() ?? '',
        note: first?.querySelector('.cal__note')?.textContent?.trim() ?? '',
        dots: document.querySelectorAll('.cal__cell[data-has-events="true"]').length,
        chip: document.querySelector('.cal__cell[data-has-events="true"] .cal__chip')?.textContent?.trim() ?? '',
        monthCount: document.querySelector('.cal__count')?.textContent?.trim() ?? '',
      }
    })
    record(kind, 'a timed event is saved', timed.items === 1 && timed.title === 'Tandläkare', `${timed.items} ${timed.title}`)
    record(kind, 'it shows its time', timed.time === '14:30', timed.time)
    record(
      kind,
      'a day with an event shows it in the cell',
      timed.dots >= 1 && /Tandläkare/.test(timed.chip),
      timed.chip,
    )
    record(kind, 'the month counts its events', /1 händelse/.test(timed.monthCount), timed.monthCount)

    /* A whole-day event sorts before the timed one, and says so. */
    await page.click('.cal__add')
    await page.waitForTimeout(150)
    await page.fill('.cal__field--title .cal__input', 'Lämna paket')
    await page.click('.cal__actions .button--primary')
    await page.waitForTimeout(350)

    const both = await page.evaluate(() =>
      [...document.querySelectorAll('.cal__item')].map((item) => ({
        time: item.querySelector('.cal__time')?.textContent?.trim() ?? '',
        title: item.querySelector('.cal__title')?.textContent?.trim() ?? '',
      })),
    )
    record(kind, 'a whole-day event can be added', both.length === 2, String(both.length))
    record(kind, 'the whole-day event comes first', both[0]?.time === 'Heldag', both[0]?.time ?? '')
    record(kind, 'then the timed event', both[1]?.time === '14:30', both[1]?.time ?? '')

    /* Edit the timed event through the pencil, which opens the same form. */
    await page.click('.cal__item:nth-child(2) .cal__tool')
    await page.waitForTimeout(200)
    const editDraft = await page.inputValue('.cal__field--title .cal__input')
    record(kind, 'editing starts from the saved values', editDraft === 'Tandläkare', editDraft)
    await page.fill('.cal__field--title .cal__input', 'Tandläkare akut')
    await page.click('.cal__actions .button--primary')
    await page.waitForTimeout(350)

    const edited = await page.evaluate(() =>
      [...document.querySelectorAll('.cal__title')].map((node) => node.textContent.trim()),
    )
    record(kind, 'an event can be edited', edited.includes('Tandläkare akut'), edited.join(' | '))

    /* Month navigation: forward changes the label, Idag brings it back. */
    const monthBefore = await page.textContent('.cal__month')
    await page.click('.cal__bar button[aria-label="Nästa månad"]')
    await page.waitForTimeout(250)
    const monthNext = await page.textContent('.cal__month')
    record(kind, 'next month changes the month', monthNext?.trim() !== monthBefore?.trim(), `${monthBefore?.trim()} → ${monthNext?.trim()}`)
    await page.click('.cal__today')
    await page.waitForTimeout(250)
    const monthBack = await page.textContent('.cal__month')
    record(kind, 'Idag returns to this month', monthBack?.trim() === monthBefore?.trim(), monthBack?.trim() ?? '')

    /* Choosing another day moves the list under the grid. */
    await page.locator('.cal__cell:not([data-outside]):not([data-today])').nth(3).click()
    await page.waitForTimeout(250)
    const otherDay = await page.evaluate(() => ({
      selected: document.querySelector('.cal__cell[data-selected="true"]')?.getAttribute('aria-label') ?? '',
      heading: document.querySelector('.cal__day-title')?.textContent?.trim() ?? '',
      items: document.querySelectorAll('.cal__item').length,
      empty: Boolean(document.querySelector('.cal__day .empty__title')),
    }))
    record(kind, 'another day can be chosen', !otherDay.heading.startsWith('Idag'), otherDay.heading)
    record(kind, 'a day without events says so', otherDay.items === 0 && otherDay.empty, String(otherDay.items))

    /* The saved events survive a reload: they are data, not a tooltip. */
    await page.click('.cal__today')
    await page.waitForTimeout(200)
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(700)
    const afterReload = await page.evaluate(() =>
      [...document.querySelectorAll('.cal__title')].map((node) => node.textContent.trim()),
    )
    record(
      kind,
      'events survive a reload',
      afterReload.includes('Lämna paket') && afterReload.includes('Tandläkare akut'),
      afterReload.join(' | '),
    )

    /* Removing one is immediate; the other stays. */
    await page.click('.cal__item .cal__tool--remove')
    await page.waitForTimeout(350)
    const afterRemove = await page.evaluate(() => ({
      titles: [...document.querySelectorAll('.cal__title')].map((node) => node.textContent.trim()),
      count: document.querySelector('.cal__count')?.textContent?.trim() ?? '',
    }))
    record(kind, 'an event can be removed', !afterRemove.titles.includes('Lämna paket'), afterRemove.titles.join(' | '))
    record(kind, 'the month count follows', /1 händelse/.test(afterRemove.count), afterRemove.count)

    await page.screenshot({ path: `test-results/calendar-${kind}.png` })

    /* ---------- 4e. the week and the day: same data, other shapes ---------- */
    await page.click('.cal__view-trigger')
    await page.waitForTimeout(100)
    const switcher = await page.evaluate(() => {
      const options = [...document.querySelectorAll('.cal__view-option')]
      return {
        labels: options.map((node) => node.querySelector('span')?.textContent.trim() ?? '').join(' '),
        pressed:
          options
            .find((node) => node.getAttribute('aria-checked') === 'true')
            ?.querySelector('span')
            ?.textContent.trim() ?? '',
      }
    })
    record(kind, 'the calendar offers three views', switcher.labels === 'Månad Vecka Dag', switcher.labels)
    record(kind, 'the month is shown first', switcher.pressed === 'Månad', switcher.pressed)

    await page.click('.cal__view-option:has-text("Vecka")')
    await page.waitForTimeout(300)

    if (kind === 'mobile') {
      /* The phone gets the desktop's seven-column timeline inside a sideways
         scroll window, so the page itself never moves sideways. */
      const week = await page.evaluate(() => {
        const grid = document.querySelector('.tl[data-mode="week"]')
        const scroll = document.querySelector('.tl__scroll')
        const scroller = scroll?.getBoundingClientRect()
        const hours = [...document.querySelectorAll('.tl__hour')].map((node) => node.textContent.trim())
        return {
          grid: Boolean(grid),
          heads: document.querySelectorAll('.tl__dayhead').length,
          rows: document.querySelectorAll('.tl__row').length,
          from: hours[0] ?? '',
          to: hours[hours.length - 1] ?? '',
          pill: [...document.querySelectorAll('.tl__event-title')].some((node) =>
            node.textContent.includes('Tandläkare akut'),
          ),
          summary: document.querySelector('.tl__summary')?.textContent?.trim() ?? '',
          scrolls: Boolean(scroll) && scroll.scrollWidth > scroll.clientWidth + 1,
          pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          insideCard: Boolean(scroller) && scroller.x >= 0 && scroller.right <= window.innerWidth + 1,
          rowHeight: grid ? getComputedStyle(grid).getPropertyValue('--tl-line').trim() : '',
        }
      })
      const labelled = hours.filter(Boolean)
      record(kind, 'the phone week is a seven-day timeline', week.grid && week.heads === 7, `${week.heads} dagar`)
      record(kind, 'the phone week keeps the desktop row height', week.rowHeight === '72px', week.rowHeight)
      record(kind, 'the phone week has one row per hour', week.rows === 24, String(week.rows))
      record(
        kind,
        'the timeline runs from 00 to 24',
        labelled[0] === '01' && labelled[labelled.length - 1] === '23',
        `${week.from || '(00)'}-${week.to || '(24)'}`,
      )
      record(kind, 'the phone week shows the event as a block', week.pill)
      record(kind, 'the phone week counts its events', /1 händelse i veckan/.test(week.summary), week.summary)
      record(kind, 'the week fits inside its card without sideways scroll', !week.scrolls)
      record(kind, 'the week card stays inside the screen', week.insideCard)
      record(kind, 'the page itself does not scroll sideways', !week.pageOverflow)
    } else {
      const week = await page.evaluate(() => {
        const grid = document.querySelector('.tl[data-mode="week"]')
        const box = grid?.getBoundingClientRect()
        const hours = [...document.querySelectorAll('.tl__hour')].map((node) => node.textContent.trim())
        return {
          grid: Boolean(grid),
          heads: document.querySelectorAll('.tl__dayhead').length,
          rows: document.querySelectorAll('.tl__row').length,
          from: hours[0] ?? '',
          to: hours[hours.length - 1] ?? '',
          pill: [...document.querySelectorAll('.tl__event-title')].some((node) =>
            node.textContent.includes('Tandläkare akut'),
          ),
          summary: document.querySelector('.tl__summary')?.textContent?.trim() ?? '',
          inside: Boolean(box) && box.x >= 0 && box.right <= window.innerWidth + 1,
          rowHeight: grid ? getComputedStyle(grid).getPropertyValue('--tl-line').trim() : '',
        }
      })
      const labelled = hours.filter(Boolean)
      record(kind, 'the week is drawn as a timeline', week.grid && week.heads === 7, `${week.heads} dagar`)
      record(kind, 'the timeline runs from 00 to 24', labelled[0] === '01' && labelled[labelled.length - 1] === '23', `${labelled[0]}-${labelled[labelled.length - 1]}`)
      record(kind, 'the week has one row per hour', week.rows === 24, String(week.rows))
      record(kind, 'the week uses 72 px hours', week.rowHeight === '72px', week.rowHeight)
      record(kind, 'the saved event is in the week', week.pill)
      record(kind, 'the week counts its events', /1 händelse i veckan/.test(week.summary), week.summary)
      record(kind, 'the timeline stays inside the screen', week.inside)
    }

    const weekBefore = (await page.textContent('.cal__month'))?.trim() ?? ''
    await page.click('button[aria-label="Nästa vecka"]')
    await page.waitForTimeout(250)
    const weekNext = (await page.textContent('.cal__month'))?.trim() ?? ''
    record(kind, 'next week changes the week', weekNext !== weekBefore, `${weekBefore} → ${weekNext}`)
    await page.click('.cal__today')
    await page.waitForTimeout(250)
    const weekBack = (await page.textContent('.cal__month'))?.trim() ?? ''
    record(kind, 'Idag returns to this week', weekBack === weekBefore, weekBack)

    /* Starting an event from the week pre-fills the day and the hour. */
    await page.locator('.tl__hit').first().click()
    await page.waitForTimeout(200)
    record(kind, 'a clicked hour offers an event or a task', (await page.locator('.slot-choice').count()) === 1)
    await page.locator('.slot-choice__actions .button--primary').click()
    await page.waitForTimeout(250)
    const started = await page.evaluate(() => ({
      form: Boolean(document.querySelector('.cal__form')),
      day: document.querySelector('.cal__field input[type="date"]')?.value ?? '',
      time: document.querySelector('.cal__field--time input')?.value ?? '',
    }))
    record(kind, 'an event can be started from the week', started.form)
    record(kind, 'the day is filled in already', /^\d{4}-\d{2}-\d{2}$/.test(started.day), started.day)
    if (kind === 'desktop') {
      record(kind, 'the clicked hour is filled in already', started.time === '00:00', started.time)
    }

    await page.fill('.cal__field--title .cal__input', 'Kaffe med Anna')
    await page.click('.cal__actions .button--primary')
    await page.waitForTimeout(400)
    const inWeek = await page.evaluate(() =>
      [...document.querySelectorAll('.tl__event-title')].some((node) =>
        node.textContent.includes('Kaffe med Anna'),
      ),
    )
    record(kind, 'the event shows in the week it was written in', inWeek)

    await setCalendarMode(page, 'Månad')
    const inMonth = await page.evaluate(() =>
      [...document.querySelectorAll('.cal__title')].map((node) => node.textContent.trim()).join(' | '),
    )
    record(kind, 'an event made in the week is in the month', inMonth.includes('Kaffe med Anna'), inMonth)

    await setCalendarMode(page, 'Dag')
    const calendarDayView = await page.evaluate(() => ({
      grid: Boolean(document.querySelector('.tl[data-mode="day"]')),
      heads: document.querySelectorAll('.tl__dayhead').length,
      label: document.querySelector('.cal__month')?.textContent?.trim() ?? '',
      add: Boolean(document.querySelector('.cal__add')),
      pill: [...document.querySelectorAll('.tl__event-title')].some((node) => node.textContent.includes('Kaffe med Anna')),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }))
    record(kind, 'the day view draws one day without its own day header row', calendarDayView.grid && calendarDayView.heads === 0, String(calendarDayView.heads))
    record(kind, 'the day view names its day', /\d/.test(calendarDayView.label) && calendarDayView.label.length > 5, calendarDayView.label)
    record(kind, 'the day view has a plain add button', calendarDayView.add)
    record(kind, 'the day view lists its events', calendarDayView.pill)
    record(kind, 'the day view does not scroll the page sideways', !calendarDayView.overflow)

    await setCalendarMode(page, 'Månad')

    /* Back to a clean page for the list checks below. */
    await seed(page, [])

    /* Every screen size has the same row now: one direct action and a More
       menu, plus the swipe panels that work with both a mouse and a finger. */
    const centerRow = async (index = 0) => {
      await page.evaluate((i) => {
        document.querySelectorAll('.task')[i]?.scrollIntoView({ block: 'center' })
      }, index)
      await page.waitForTimeout(250)
    }
    const openRowMenu = async (text) => {
      await page.evaluate((wanted) => {
        const row = [...document.querySelectorAll('.task')].find((node) => node.textContent.includes(wanted))
        row?.scrollIntoView({ block: 'center' })
      }, text)
      await page.waitForTimeout(250)
      const row = page.locator('.task', { hasText: text }).first()
      await row.hover()
      await row.locator('.task__more').click()
      await page.waitForTimeout(300)
    }
    const swipeRow = async (index, dir, full) => {
      await page.evaluate((i) => {
        document.querySelectorAll('.task')[i]?.scrollIntoView({ block: 'center' })
      }, index)
      await page.waitForTimeout(280)
      const content = await page.locator('.task').nth(index).locator('.task__content').boundingBox()
      if (!content) return false
      const y = Math.round(content.y + content.height / 2)
      /* Stay clear of the More button at the right edge: it never starts a
         swipe, exactly like the reference. */
      const startX = full
        ? dir < 0
          ? content.x + content.width - 56
          : content.x + 8
        : dir < 0
          ? content.x + content.width * 0.7
          : content.x + content.width * 0.25
      const distance = full ? content.width - 64 : 90
      await page.mouse.move(Math.round(startX), y)
      await page.mouse.down()
      for (let step = 1; step <= 14; step += 1) {
        await page.mouse.move(Math.round(startX + (dir * distance * step) / 14), y + 1)
        await page.waitForTimeout(8)
      }
      await page.mouse.up()
      return true
    }

    /* ---------- 5. the list: add, check, delete, undo, edit ---------- */
    await seed(page, [])
    await page.fill('input[aria-label="Ny uppgift"]', 'Handla mat')
    await page.click('.task-add__button')
    await page.waitForTimeout(200)
    await page.fill('input[aria-label="Ny uppgift"]', 'Ring mamma')
    await page.click('.task-add__button')
    await page.waitForTimeout(250)

    const list = await page.evaluate(() => ({
      texts: [...document.querySelectorAll('.task__text')].map((n) => n.textContent),
      meta: document.querySelector('.panel__meta')?.textContent ?? '',
    }))
    record(kind, 'two tasks can be added', list.texts.length === 2, list.texts.join(' | '))
    record(kind, 'the counter says two left', list.meta.includes('2 kvar'), list.meta)

    await centerRow(0)
    await page.locator('.task').first().locator('.task__check').click()
    await page.waitForTimeout(250)
    const afterCheck = await page.evaluate(() => ({
      done: document.querySelector('.task--done .task__text')?.textContent ?? '',
      meta: document.querySelector('.panel__meta')?.textContent ?? '',
      progress: document.querySelector('.progress__label')?.textContent ?? '',
      action: document.querySelector('.task--done .task__row-action')?.textContent ?? '',
      actionClass: document.querySelector('.task--done .task__row-action')?.className ?? '',
      desc: document.querySelector('.task--done .task__desc')?.textContent ?? '',
    }))
    record(kind, 'a task can be checked off', afterCheck.done === 'Handla mat', afterCheck.done)
    record(kind, 'the counter follows a check', afterCheck.meta.includes('1 kvar'), afterCheck.meta)
    record(
      kind,
      'the row action turns outlined and says Ej klar when done',
      afterCheck.action === 'Ej klar' && afterCheck.actionClass.includes('outline'),
      `${afterCheck.action} · ${afterCheck.actionClass}`,
    )
    record(kind, 'the description says the task is done', afterCheck.desc.includes('Klar'), afterCheck.desc)

    await page.locator('.task').first().locator('.task__row-action').click()
    await page.waitForTimeout(250)
    const afterRowAction = await page.evaluate(() => ({
      doneCount: document.querySelectorAll('.task--done').length,
      action: document.querySelector('.task .task__row-action')?.textContent ?? '',
      actionClass: document.querySelector('.task .task__row-action')?.className ?? '',
    }))
    record(
      kind,
      'the row action toggles the task back',
      afterRowAction.doneCount === 0 && afterRowAction.action === 'Klar' && afterRowAction.actionClass.includes('primary'),
      `${afterRowAction.doneCount} · ${afterRowAction.action}`,
    )

    /* ---------- 6. the row shape from Item Action List ---------- */
    const rowShape = await page.evaluate(() => {
      const row = document.querySelector('.task')
      const content = row.querySelector('.task__content')
      const media = row.querySelector('.task__media')
      const text = row.querySelector('.task__text')
      const desc = row.querySelector('.task__desc')
      const action = row.querySelector('.task__row-action')
      const more = row.querySelector('.task__more')
      const cs = getComputedStyle(row)
      const tile = getComputedStyle(media)
      const ts = getComputedStyle(text)
      const ds = getComputedStyle(desc)
      const as = getComputedStyle(action)
      const r = row.getBoundingClientRect()
      return {
        gap: getComputedStyle(document.querySelector('.task-list')).rowGap,
        border: cs.borderTopWidth,
        radius: cs.borderTopLeftRadius,
        tile: [Math.round(media.getBoundingClientRect().width), Math.round(media.getBoundingClientRect().height), tile.borderRadius],
        title: `${ts.fontSize}/${ts.fontWeight}`,
        desc: `${ds.fontSize}/${ds.fontWeight}`,
        clamp: ds.webkitLineClamp || ds.getPropertyValue('-webkit-line-clamp'),
        action: [Math.round(action.getBoundingClientRect().height), as.fontSize, as.borderRadius],
        more: [Math.round(more.getBoundingClientRect().width), Math.round(more.getBoundingClientRect().height), more.getAttribute('aria-haspopup')],
        sticksOut: [...row.querySelectorAll('.task__clip *')].some((el) => {
          if (el.closest('[aria-hidden="true"]')) return false
          const b = el.getBoundingClientRect()
          return b.width > 0 && (b.right > r.right + 0.5 || b.left < r.left - 0.5)
        }),
      }
    })
    record(kind, 'the list keeps 8 px between rows', rowShape.gap === '8px', rowShape.gap)
    record(kind, 'a row is an outlined 8 px card', rowShape.border === '1px' && rowShape.radius === '8px', `${rowShape.border} ${rowShape.radius}`)
    record(
      kind,
      'the icon tile is 32 px with a 6 px radius',
      rowShape.tile[0] === 32 && rowShape.tile[1] === 32 && rowShape.tile[2] === '6px',
      rowShape.tile.join(' '),
    )
    record(kind, 'the title is 14 px medium', rowShape.title === '14px/500', rowShape.title)
    record(
      kind,
      'the description is 14 px and clamps at two lines',
      rowShape.desc === '14px/400' && String(rowShape.clamp) === '2',
      `${rowShape.desc} · ${rowShape.clamp}`,
    )
    record(
      kind,
      'the row action is 32 px with 12 px text',
      rowShape.action[0] === 32 && rowShape.action[1] === '12px' && rowShape.action[2] === '6px',
      rowShape.action.join(' '),
    )
    record(
      kind,
      'the More button is 32 px and opens a menu',
      rowShape.more[0] === 32 && rowShape.more[1] === 32 && rowShape.more[2] === 'menu',
      rowShape.more.join(' '),
    )
    record(kind, 'nothing in the row sticks out', !rowShape.sticksOut, String(rowShape.sticksOut))

    /* ---------- 6b. the More menu ---------- */
    await openRowMenu('Ring mamma')
    const menuState = await page.evaluate(() => {
      const menu = document.querySelector('.task-menu')
      const box = menu?.getBoundingClientRect()
      const items = [...document.querySelectorAll('.task-menu__item')]
      const first = items[0]
      return {
        role: menu?.getAttribute('role') ?? '',
        inBody: menu?.parentElement === document.body,
        width: Math.round(box?.width ?? 0),
        itemHeight: Math.round(first?.getBoundingClientRect().height ?? 0),
        fontSize: first ? getComputedStyle(first).fontSize : '',
        items: items.map((n) => n.textContent.trim()),
        upDisabled: items.find((n) => n.textContent.includes('Flytta upp'))?.disabled ?? null,
        dangerColor: getComputedStyle(document.querySelector('.task-menu__item--danger')).color,
        normalColor: getComputedStyle(first).color,
        focused: document.activeElement?.textContent?.trim() ?? '',
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    record(kind, 'the More button opens a menu in a portal', menuState.role === 'menu' && menuState.inBody, `${menuState.role} ${menuState.inBody}`)
    record(
      kind,
      'the menu is at least 160 px wide with 36 px rows',
      menuState.width >= 160 && menuState.itemHeight >= 36,
      `${menuState.width}×${menuState.itemHeight}`,
    )
    record(kind, 'the menu rows use 14 px text', menuState.fontSize === '14px', menuState.fontSize)
    record(
      kind,
      'the menu holds every row action',
      ['Klar', 'Ta bort', 'Schemalägg', 'Redigera', 'Upprepa…', 'Flytta upp', 'Flytta ner'].every((label) => menuState.items.includes(label)),
      menuState.items.join(' | '),
    )
    record(kind, 'delete is marked in the danger colour', menuState.dangerColor !== menuState.normalColor, menuState.dangerColor)
    record(kind, 'the first menu item takes focus', menuState.focused === 'Klar', menuState.focused)
    record(kind, 'the first row cannot move up', menuState.upDisabled === true, String(menuState.upDisabled))
    record(kind, 'the menu does not widen the page', menuState.overflow === 0, String(menuState.overflow))

    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(100)
    const secondFocused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
    record(kind, 'ArrowDown moves through the menu', secondFocused === 'Ta bort', secondFocused)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    const menuClosed = await page.evaluate(() => ({
      menu: Boolean(document.querySelector('.task-menu')),
      focusMore: document.activeElement?.classList.contains('task__more') ?? false,
    }))
    record(kind, 'Escape closes the menu and returns to More', !menuClosed.menu && menuClosed.focusMore, JSON.stringify(menuClosed))

    /* Delete from the menu, then undo. */
    await openRowMenu('Ring mamma')
    await page.locator('.task-menu__item--danger').click()
    await page.waitForTimeout(300)
    const afterDelete = await page.evaluate(() => ({
      texts: [...document.querySelectorAll('.task__text')].map((n) => n.textContent),
      hasUndo: Boolean(document.querySelector('.undo__button')),
      status: document.querySelector('.task-status__text')?.textContent ?? '',
    }))
    record(kind, 'a task can be deleted', !afterDelete.texts.includes('Ring mamma'), afterDelete.texts.join(' | '))
    record(kind, 'deleting offers undo', afterDelete.hasUndo)
    record(kind, 'the status line says what was removed', afterDelete.status.includes('Borttagen') && afterDelete.status.includes('Ring mamma'), afterDelete.status)

    await page.click('.undo__button')
    await page.waitForTimeout(300)
    const afterUndo = await page.evaluate(() => ({
      texts: [...document.querySelectorAll('.task__text')].map((n) => n.textContent),
      status: document.querySelector('.task-status__text')?.textContent ?? '',
      undo: Boolean(document.querySelector('.undo__button')),
    }))
    record(kind, 'undo brings the task back', afterUndo.texts.includes('Ring mamma'), afterUndo.texts.join(' | '))
    record(
      kind,
      'the status line returns to the swipe hint',
      afterUndo.status.includes('Svep en uppgift') && !afterUndo.undo,
      afterUndo.status,
    )

    /* Edit in place from the menu. */
    await openRowMenu('Ring mamma')
    await page.locator('.task-menu__item', { hasText: 'Redigera' }).click()
    await page.waitForTimeout(250)
    const editOpen = await page.evaluate(() => ({
      input: Boolean(document.querySelector('.task__edit')),
      focused: document.activeElement?.className === 'task__edit',
      value: document.querySelector('.task__edit')?.value ?? '',
    }))
    record(kind, 'Redigera opens the title in place', editOpen.input && editOpen.focused && editOpen.value === 'Ring mamma', JSON.stringify(editOpen))
    await page.fill('.task__edit', 'Ring mamma imorgon')
    await page.press('.task__edit', 'Enter')
    await page.waitForTimeout(300)
    const afterEdit = await page.evaluate(() => [...document.querySelectorAll('.task__text')].map((n) => n.textContent))
    record(kind, 'a task can be edited', afterEdit.includes('Ring mamma imorgon'), afterEdit.join(' | '))

    /* ---------- 6c. reorder from the menu (works without a mouse) ---------- */
    const before = await page.evaluate(() => [...document.querySelectorAll('.task__text')].map((n) => n.textContent))
    await openRowMenu('Ring mamma imorgon')
    await page.locator('.task-menu__item', { hasText: 'Flytta upp' }).click()
    await page.waitForTimeout(350)
    const after = await page.evaluate(() => [...document.querySelectorAll('.task__text')].map((n) => n.textContent))
    record(kind, 'a task can be moved up', after[0] === before[1], `${before.join('|')} -> ${after.join('|')}`)

    /* ---------- 6d. repeat and schedule from the menu ---------- */
    await openRowMenu('Ring mamma imorgon')
    await page.locator('.task-menu__item', { hasText: 'Upprepa…' }).click()
    await page.waitForTimeout(400)
    const repeatSheet = await page.evaluate(() => ({
      sheet: Boolean(document.querySelector('.sheet__card')),
      chips: [...document.querySelectorAll('.sheet__chip')].map((chip) => chip.textContent.trim()),
    }))
    record(kind, 'Upprepa opens the repeat sheet', repeatSheet.sheet && repeatSheet.chips.length === 4, repeatSheet.chips.join('|'))
    record(
      kind,
      'the four repeat choices are in the sheet',
      repeatSheet.chips.join('|') === 'Aldrig|Varje dag|Vardagar|Varje vecka',
      repeatSheet.chips.join('|'),
    )
    await page.locator('.sheet__chip', { hasText: 'Varje dag' }).click()
    await page.waitForTimeout(400)
    const repeated = await page.evaluate(() => ({
      desc: [...document.querySelectorAll('.task__desc')].find((n) => n.textContent.includes('Upprepas'))?.textContent ?? '',
      sheet: Boolean(document.querySelector('.sheet__card')),
    }))
    record(kind, 'a repeat shows in the row description', repeated.desc.includes('Upprepas varje dag') && !repeated.sheet, repeated.desc)
    await openRowMenu('Ring mamma imorgon')
    await page.locator('.task-menu__item', { hasText: 'Upprepa…' }).click()
    await page.waitForTimeout(350)
    await page.locator('.sheet__chip', { hasText: 'Aldrig' }).click()
    await page.waitForTimeout(350)
    const repeatCleared = await page.evaluate(() =>
      [...document.querySelectorAll('.task__desc')].every((n) => !n.textContent.includes('Upprepas')),
    )
    record(kind, 'the repeat can be cleared again', repeatCleared)

    await openRowMenu('Ring mamma imorgon')
    await page.locator('.task-menu__item', { hasText: 'Schemalägg' }).click()
    await page.waitForTimeout(400)
    const scheduleSheet = await page.evaluate(() => {
      const card = document.querySelector('.sheet__card')
      const box = card?.getBoundingClientRect()
      return {
        open: Boolean(card),
        bottom: Math.round(box?.bottom ?? 0),
        vh: window.innerHeight,
        chips: [...document.querySelectorAll('.sheet__chip')].map((chip) => chip.textContent.trim()),
        primary: document.querySelector('.sheet__actions .button--primary')?.textContent.trim() ?? '',
        dock: document.querySelector('.dock') ? getComputedStyle(document.querySelector('.dock')).display : 'none',
      }
    })
    record(kind, 'Schemalägg opens the schedule sheet', scheduleSheet.open && scheduleSheet.primary === 'Lägg i kalendern', scheduleSheet.primary)
    record(kind, 'the day is the first choice', scheduleSheet.chips.join('|') === 'Idag|Imorgon|Välj datum', scheduleSheet.chips.join('|'))
    record(
      kind,
      kind === 'mobile' ? 'the sheet sits at the bottom edge' : 'the sheet is a card on a wide screen',
      kind === 'mobile'
        ? scheduleSheet.bottom === scheduleSheet.vh
        : scheduleSheet.bottom < scheduleSheet.vh && scheduleSheet.bottom > 0,
      `${scheduleSheet.bottom}/${scheduleSheet.vh}`,
    )
    record(kind, 'the dock steps aside for the sheet', scheduleSheet.dock === 'none', scheduleSheet.dock)

    await page.locator('.sheet input[type=time]').first().fill('14:00')
    await page.waitForTimeout(250)
    const autoEnd = await page.evaluate(() =>
      [...document.querySelectorAll('.sheet input[type=time]')].map((input) => input.value),
    )
    record(kind, 'picking a start fills in the end', autoEnd[1] === '14:30', autoEnd.join(' → '))
    await page.locator('.sheet__actions .button--primary').click()
    await page.waitForTimeout(400)
    const scheduled = await page.evaluate(() => ({
      sheets: document.querySelectorAll('.sheet').length,
      time: JSON.parse(localStorage.getItem('dagens.state.v2') ?? '{}').tasks?.find((task) => task.time)?.time,
    }))
    record(kind, 'Lägg i kalendern saves the hour', scheduled.sheets === 0 && scheduled.time === '14:00', `${scheduled.sheets} · ${scheduled.time}`)

    /* ---------- 6e. swipe actions on both sides ---------- */
    await swipeRow(0, -1, false)
    await page.waitForTimeout(350)
    const trailing = await page.evaluate(() => {
      const row = document.querySelectorAll('.task')[0]
      const panel = row.querySelector('.task__panel--trailing')
      const actions = [...panel.querySelectorAll('.task__swipe-action')].map((action) => {
        const b = action.getBoundingClientRect()
        const cs = getComputedStyle(action)
        return { text: action.textContent.trim(), w: Math.round(b.width), bg: cs.backgroundColor, color: cs.color, tab: action.tabIndex }
      })
      return {
        state: row.dataset.state,
        side: row.dataset.side,
        transform: row.querySelector('.task__content').style.transform,
        hidden: panel.getAttribute('aria-hidden'),
        panelWidth: Math.round(panel.getBoundingClientRect().width),
        actions,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    record(
      kind,
      'a swipe opens two actions on the trailing side',
      trailing.state === 'open' && trailing.side === 'trailing' && trailing.actions.length === 2 && trailing.transform === 'translate3d(-152px, 0px, 0px)',
      `${trailing.state}/${trailing.side} ${trailing.transform} ${trailing.actions.length}`,
    )
    record(kind, 'the swipe panel is 152 px wide and visible', trailing.panelWidth === 152 && trailing.hidden === null, `${trailing.panelWidth} ${trailing.hidden}`)
    record(
      kind,
      'delete sits on the outer edge in red',
      trailing.actions[1]?.text === 'Ta bort' && trailing.actions[1]?.bg !== trailing.actions[0]?.bg && trailing.actions[1]?.color === 'rgb(255, 253, 248)',
      trailing.actions.map((a) => `${a.text} ${a.w} ${a.bg} ${a.color}`).join(' | '),
    )
    record(
      kind,
      'the neutral action is the grey Kalender button',
      trailing.actions[0]?.text === 'Kalender' && trailing.actions[0]?.bg !== trailing.actions[1]?.bg,
      trailing.actions[0]?.bg ?? '',
    )
    record(kind, 'open swipe actions can be tabbed to', trailing.actions.every((a) => a.tab === 0), trailing.actions.map((a) => a.tab).join(','))
    record(kind, 'the open swipe does not widen the page', trailing.overflow <= 1, String(trailing.overflow))

    await page.locator('.task').nth(0).locator('.task__swipe-action--neutral').click()
    await page.waitForTimeout(400)
    const fromSwipe = await page.evaluate(() => ({
      sheet: Boolean(document.querySelector('.sheet__card')),
      primary: document.querySelector('.sheet__actions .button--primary')?.textContent.trim() ?? '',
    }))
    record(kind, 'the Kalender swipe action opens the schedule sheet', fromSwipe.sheet && fromSwipe.primary === 'Lägg i kalendern', fromSwipe.primary)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(350)

    await swipeRow(0, 1, false)
    await page.waitForTimeout(350)
    const leading = await page.evaluate(() => {
      const row = document.querySelectorAll('.task')[0]
      const panel = row.querySelector('.task__panel--leading')
      const actions = [...panel.querySelectorAll('.task__swipe-action')].map((action) => ({
        text: action.textContent.trim(),
        bg: getComputedStyle(action).backgroundColor,
        color: getComputedStyle(action).color,
      }))
      return {
        state: row.dataset.state,
        side: row.dataset.side,
        transform: row.querySelector('.task__content').style.transform,
        actions,
      }
    })
    record(
      kind,
      'a swipe the other way shows one clear action on the left',
      leading.state === 'open' && leading.side === 'leading' && leading.actions.length === 1 && leading.actions[0].text === 'Klar' && leading.transform === 'translate3d(76px, 0px, 0px)',
      `${leading.state}/${leading.side} ${leading.transform} ${leading.actions.map((a) => a.text).join('|')}`,
    )
    record(
      kind,
      'the leading action is filled in moss',
      leading.actions[0]?.bg === 'rgb(58, 87, 53)' && leading.actions[0]?.color === 'rgb(255, 253, 248)',
      `${leading.actions[0]?.bg} ${leading.actions[0]?.color}`,
    )

    const doneBefore = await page.evaluate(() => document.querySelectorAll('.task--done').length)
    await page.locator('.task').nth(0).locator('.task__body').click()
    await page.waitForTimeout(350)
    const closedByContent = await page.evaluate(() => ({
      state: document.querySelectorAll('.task')[0].dataset.state,
      done: document.querySelectorAll('.task--done').length,
    }))
    record(
      kind,
      'a click on an open row closes it without ticking it',
      closedByContent.state === 'closed' && closedByContent.done === doneBefore,
      `${closedByContent.state} ${doneBefore}->${closedByContent.done}`,
    )

    /* Full swipe to the left deletes the row after its slide-away. */
    const firstText = await page.evaluate(() => document.querySelectorAll('.task__text')[0]?.textContent ?? '')
    await swipeRow(0, -1, true)
    await page.waitForTimeout(80)
    const committing = await page.evaluate(() => {
      const row = document.querySelectorAll('.task')[0]
      const transform = row?.querySelector('.task__content')?.style.transform ?? ''
      const match = /translate3d\((-?[\d.]+)px/.exec(transform)
      return { state: row?.dataset.state ?? '', distance: match ? Math.abs(Number(match[1])) : 0 }
    })
    await page.waitForTimeout(550)
    const afterFull = await page.evaluate(() => ({
      texts: [...document.querySelectorAll('.task__text')].map((n) => n.textContent),
      status: document.querySelector('.task-status__text')?.textContent ?? '',
      undo: Boolean(document.querySelector('.undo__button')),
    }))
    record(kind, 'a full swipe slides the row away before it runs the action', committing.state === 'committing' && committing.distance >= 480, `${committing.state} ${committing.distance}`)
    record(kind, 'a full swipe to the left deletes the row', !afterFull.texts.includes(firstText), afterFull.texts.join(' | '))
    record(kind, 'a full swipe leaves Undo in the status line', afterFull.undo && afterFull.status.includes('Borttagen'), afterFull.status)
    await page.click('.undo__button')
    await page.waitForTimeout(350)

    /* Full swipe to the right runs the leading action (toggle done). */
    const beforeLead = await page.evaluate(() => document.querySelectorAll('.task--done').length)
    await swipeRow(0, 1, true)
    await page.waitForTimeout(550)
    const afterLead = await page.evaluate(() => document.querySelectorAll('.task--done').length)
    record(kind, 'a full swipe to the right ticks the task', afterLead === beforeLead + 1, `${beforeLead}->${afterLead}`)
    await page.locator('.task').nth(0).locator('.task__row-action').click()
    await page.waitForTimeout(250)
    if ((await page.evaluate(() => document.querySelectorAll('.task--done').length)) !== beforeLead) {
      await page.locator('.task').nth(0).locator('.task__row-action').click()
      await page.waitForTimeout(250)
    }

    /* One row open at a time; a click outside closes it. */
    await swipeRow(0, -1, false)
    await page.waitForTimeout(300)
    await swipeRow(1, -1, false)
    await page.waitForTimeout(350)
    const oneOpen = await page.evaluate(() => ({
      open: [...document.querySelectorAll('.task')].filter((row) => row.dataset.state === 'open').length,
      index: [...document.querySelectorAll('.task')].findIndex((row) => row.dataset.state === 'open'),
    }))
    record(kind, 'only one row is open at a time', oneOpen.open === 1 && oneOpen.index === 1, JSON.stringify(oneOpen))
    await page.mouse.click(120, 12)
    await page.waitForTimeout(300)
    record(kind, 'a click outside closes the open row', await page.evaluate(() => !document.querySelector('.task[data-state="open"]')))

    /* ---------- 7. empty list copy ---------- */
    await seed(page, [])
    const empty = await page.evaluate(() => ({
      title: document.querySelector('.empty__title')?.textContent ?? '',
      text: document.querySelector('.empty__text')?.textContent ?? '',
    }))
    record(kind, 'an empty list explains itself', empty.title.length > 0 && empty.text.length > 0, empty.title)

    /* ---------- 7b. the event form on a phone is a sheet ---------- */
    if (kind === 'mobile') {
      await page.locator('.calendar').scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await page.locator('#dock-add-button').click()
      await page.waitForTimeout(200)
      await page.locator('#dock-add-menu [role="menuitem"]', { hasText: 'Ny händelse' }).click()
      await page.waitForTimeout(400)
      const eventSheet = await page.evaluate(() => {
        const card = document.querySelector('.sheet__card')
        const box = card?.getBoundingClientRect()
        const fields = [...document.querySelectorAll('.sheet .cal__row > *')].map((field) => {
          const input = field.querySelector('input, select')
          const rect = (input ?? field).getBoundingClientRect()
          return {
            top: Math.round(rect.top),
            width: Math.round(rect.width),
            type: input?.type ?? '',
          }
        })
        return {
          parent: document.querySelector('.sheet')?.parentElement?.tagName ?? '',
          bottom: Math.round(box?.bottom ?? 0),
          vh: window.innerHeight,
          fields,
          primary: document.querySelector('.sheet .cal__actions .button--primary')?.textContent.trim() ?? '',
          cancel: document.querySelector('.sheet .cal__actions .cal__cancel')?.textContent.trim() ?? '',
          dock: getComputedStyle(document.querySelector('.dock')).display,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        }
      })
      record(
        kind,
        'the event form opens as a sheet over the page',
        eventSheet.parent === 'BODY' && eventSheet.bottom === eventSheet.vh,
        `${eventSheet.parent} ${eventSheet.bottom}/${eventSheet.vh}`,
      )
      record(
        kind,
        'the sheet is one field per row',
        eventSheet.fields.length === 4 &&
          eventSheet.fields.every(
            (field, index) => index === 0 || field.top > eventSheet.fields[index - 1].top + 20,
          ),
        eventSheet.fields.map((field) => field.top).join(','),
      )
      record(
        kind,
        'no field is narrower than the sheet',
        eventSheet.fields.every((field) => field.width >= 300),
        eventSheet.fields.map((field) => field.width).join(','),
      )
      record(
        kind,
        'the clocks use the phone picker',
        eventSheet.fields.filter((field) => field.type === 'time').length === 2,
      )
      record(
        kind,
        'Spara händelse is the big action',
        eventSheet.primary === 'Spara händelse' && eventSheet.cancel === 'Avbryt',
        `${eventSheet.primary} / ${eventSheet.cancel}`,
      )
      record(
        kind,
        'the dock does not leak over the sheet',
        eventSheet.dock === 'none' && eventSheet.overflow === 0,
        `${eventSheet.dock} ${eventSheet.overflow}`,
      )
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
    } else {
      await page.click('.cal__new')
      await page.waitForTimeout(300)
      const inline = await page.evaluate(() => ({
        edit: document.querySelectorAll('.cal__edit').length,
        sheets: document.querySelectorAll('.sheet').length,
        type: document.querySelector('.cal__edit .cal__field--time input')?.type ?? '',
      }))
      record(
        kind,
        'a wide screen keeps the form in the panel',
        inline.edit === 1 && inline.sheets === 0 && inline.type === 'text',
        `${inline.edit} · ${inline.sheets} · ${inline.type}`,
      )
      await page.keyboard.press('Escape')
      await page.waitForTimeout(200)
    }

    /* ---------- 8. week view ---------- */
    await seed(page, [
      task('w1', 'Gammal uppgift', DAY(-4)),
      task('w2', 'Dagens uppgift', DAY(0)),
      task('w3', 'Morgondagens uppgift', DAY(1)),
      task('w4', 'Utan dag', null),
    ])
    await page.click(".view-switch__option:has-text('Vecka')")
    await page.waitForTimeout(400)

    const week = await page.evaluate(() => ({
      days: [...document.querySelectorAll('.week-day')].map((day) => ({
        name: day.querySelector('.week-day__name')?.textContent ?? '',
        number: day.querySelector('.week-day__number')?.textContent ?? '',
        tasks: [...day.querySelectorAll('.week-task__text')].map((n) => n.textContent ?? ''),
      })),
      today: document.querySelectorAll('.week-day--today').length,
      range: document.querySelector('.week__range')?.textContent ?? '',
      groups: [...document.querySelectorAll('.week__group-name')].map((n) => n.textContent),
      earlier: [...document.querySelectorAll('.week__group--earlier .week-task__text')].map((n) => n.textContent),
      later: [...document.querySelectorAll('[aria-label="Senare"] .week-task__text')].map((n) => n.textContent),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }))
    record(kind, 'the week has seven days', week.days.length === 7, String(week.days.length))
    record(kind, 'the week starts on Monday', week.days[0]?.name === 'mån', week.days[0]?.name ?? '')
    record(kind, 'exactly one day is today', week.today === 1, String(week.today))
    record(kind, 'the range is shown', /–/.test(week.range), week.range)
    record(
      kind,
      'today holds its task',
      week.days.some((day) => day.tasks.includes('Dagens uppgift')),
    )
    /* The week shows Monday–Sunday. Tomorrow is inside it every day except
       Sunday evening, when it belongs to the next week and shows under
       "Senare". Both are correct; the task must not be lost either way. */
    record(
      kind,
      'tomorrow holds its task',
      week.days.some((day) => day.tasks.includes('Morgondagens uppgift')) ||
        week.later.includes('Morgondagens uppgift'),
      week.later.join(' | '),
    )
    record(kind, 'old unfinished work is collected', week.earlier.includes('Gammal uppgift'), week.earlier.join(' | '))
    record(kind, 'undated work has its own group', week.groups.includes('Ingen dag'), week.groups.join(' | '))
    record(kind, 'the week does not overflow sideways', !week.overflow)

    /* ---------- 9. add directly to a day in the week ---------- */
    /* Pick a neighbour of today inside the shown week. A fixed Friday breaks
       on a weekend run, when that day is already in the past. */
    const targetIndex = await page.evaluate(() => {
      const days = [...document.querySelectorAll('.week-day')]
      const today = days.findIndex((day) => day.classList.contains('week-day--today'))
      /* A later day in this week is the interesting case; on Sunday there is
         none, and today is the only day that does not sort as "Tidigare". */
      return today < days.length - 1 ? today + 1 : today
    })
    const target = page.locator('.week-day').nth(targetIndex)
    await target.hover()
    await target.locator('.week-day__add').click()
    await page.waitForTimeout(200)
    await page.fill('.week-day__input', 'Veckans nya uppgift')
    await page.press('.week-day__input', 'Enter')
    await page.waitForTimeout(350)
    const added = await page.evaluate((index) => {
      const day = [...document.querySelectorAll('.week-day')][index]
      return [...day.querySelectorAll('.week-task__text')].map((n) => n.textContent)
    }, targetIndex)
    record(kind, 'a task can be added to a specific day', added.includes('Veckans nya uppgift'), added.join(' | '))

    /* ---------- 10. move a task between days ---------- */
    await page.locator('.week-task', { hasText: 'Veckans nya uppgift' }).locator('.day-tag').click()
    await page.waitForTimeout(250)
    const menuOpen = await page.locator('.day-menu__pop').isVisible()
    record(kind, 'the day menu opens', menuOpen)
    await page.locator('.day-menu__quick-option', { hasText: 'Idag' }).click()
    await page.waitForTimeout(400)
    const moved = await page.evaluate(() => {
      const today = document.querySelector('.week-day--today')
      return [...today.querySelectorAll('.week-task__text')].map((n) => n.textContent)
    })
    record(kind, 'a task can be moved to today', moved.includes('Veckans nya uppgift'), moved.join(' | '))

    /* ---------- 11. week navigation ---------- */
    const rangeBefore = await page.locator('.week__range').textContent()
    await page.click('[aria-label="Föregående vecka"]')
    await page.waitForTimeout(300)
    const rangePast = await page.locator('.week__range').textContent()
    record(kind, 'the week can go back', rangePast !== rangeBefore, `${rangeBefore} -> ${rangePast}`)
    await page.click('.week__current')
    await page.waitForTimeout(300)
    const rangeBack = await page.locator('.week__range').textContent()
    record(kind, 'there is a way back to this week', rangeBack === rangeBefore, rangeBack)

    /* ---------- 12. the day view hides later work ---------- */
    await page.click(".view-switch__option:has-text('Idag')")
    await page.waitForTimeout(350)
    const dayView = await page.evaluate(() => ({
      texts: [...document.querySelectorAll('.task__text')].map((n) => n.textContent),
      later: document.querySelector('.tasks__later')?.textContent ?? '',
      meta: document.querySelector('.panel__meta')?.textContent ?? '',
    }))
    record(kind, 'the day view keeps today', dayView.texts.includes('Dagens uppgift'), dayView.texts.join(' | '))
    record(kind, 'the day view hides later work', !dayView.texts.includes('Morgondagens uppgift'), dayView.texts.join(' | '))
    record(kind, 'the day view says where later work went', dayView.later.includes('senare dag') || dayView.later.includes('väntar'), dayView.later)

    /* ---------- 13. the timer ---------- */
    await page.evaluate(() => localStorage.removeItem('dagens.timer.v1'))
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(400)
    await page.click('.timer__presets .timer__chip:nth-of-type(3)')
    await page.waitForTimeout(900)
    const running = await page.evaluate(() => ({
      state: document.querySelector('.timer__state')?.textContent ?? '',
      digits: document.querySelector('.timer__digits')?.textContent ?? '',
      title: document.title,
      hasPause: Boolean(document.querySelector('.timer__actions .button')),
    }))
    record(kind, 'the timer starts from a preset', running.state.includes('Räknar'), running.state)
    record(kind, 'the countdown runs', /0[45]:\d\d/.test(running.digits), running.digits)
    record(kind, 'the tab title shows the countdown', running.title.includes('·'), running.title)

    await page.waitForTimeout(1100)
    const ticked = await page.evaluate(() => document.querySelector('.timer__digits')?.textContent ?? '')
    record(kind, 'the countdown actually decreases', ticked !== running.digits, `${running.digits} -> ${ticked}`)

    await page.click('.timer__actions .button')
    await page.waitForTimeout(300)
    const paused = await page.evaluate(() => ({
      state: document.querySelector('.timer__state')?.textContent ?? '',
      digits: document.querySelector('.timer__digits')?.textContent ?? '',
    }))
    await page.waitForTimeout(1200)
    const stillPaused = await page.evaluate(() => document.querySelector('.timer__digits')?.textContent ?? '')
    record(kind, 'the timer can be paused', paused.state.toLowerCase().includes('paus'), paused.state)
    record(kind, 'a paused timer does not count down', stillPaused === paused.digits, `${paused.digits} -> ${stillPaused}`)

    // Reset keeps the chosen length, like Google's timer.
    await page.locator(".timer__actions button:has-text('Återställ')").first().click()
    await page.waitForTimeout(500)
    const reset = await page.evaluate(() => ({
      digits: document.querySelector('.timer__digits')?.textContent ?? '',
      state: document.querySelector('.timer__state')?.textContent ?? '',
    }))
    record(kind, 'reset restores the chosen length', /25:00|05:00|15:00/.test(reset.digits), `${reset.digits} / ${reset.state}`)

    /* ---------- 14. theme ---------- */
    await page.locator('.theme-switch [role="radio"]', { hasText: 'Mörkt' }).click()
    await page.waitForTimeout(300)
    const dark = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      bg: getComputedStyle(document.body).backgroundColor,
    }))
    record(kind, 'dark mode turns on', dark.theme === 'dark', dark.theme)
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(400)
    const darkAfterReload = await page.evaluate(() => document.documentElement.dataset.theme)
    record(kind, 'dark mode survives a reload', darkAfterReload === 'dark', darkAfterReload)
    await page.locator('.theme-switch [role="radio"]', { hasText: 'Ljust' }).click()
    await page.waitForTimeout(300)
    const light = await page.evaluate(() => document.documentElement.dataset.theme)
    record(kind, 'light mode turns back on', light === 'light', light)
    await page.locator('.theme-switch [role="radio"][aria-checked="true"]').focus()
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(420)
    const themeByKey = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      checked: [...document.querySelectorAll('.theme-switch [role="radio"]')]
        .map((b) => b.getAttribute('aria-checked'))
        .join('|'),
      active: document.activeElement?.textContent?.trim() ?? '',
    }))
    record(
      kind,
      'the arrow key switches theme and keeps focus on the chosen option',
      themeByKey.theme === 'dark' && themeByKey.checked === 'false|true' && themeByKey.active === 'Mörkt',
      JSON.stringify(themeByKey),
    )
    await page.locator('.theme-switch [role="radio"]', { hasText: 'Ljust' }).click()
    await page.waitForTimeout(300)

    /* ---------- 15. the account panel is collapsed by default ---------- */
    const collapsed = await page.evaluate(() => ({
      pill: Boolean(document.querySelector('.sync-tab__button')),
      panel: Boolean(document.querySelector('.sync--open')),
      label: document.querySelector('.sync-tab__label')?.textContent ?? '',
    }))
    record(kind, 'the account starts as a small row', collapsed.pill && !collapsed.panel)
    record(kind, 'the row just says Konto', collapsed.label === 'Konto', collapsed.label)

    await page.click('.sync-tab__button')
    await page.waitForTimeout(350)
    record(kind, 'the account panel opens', await page.evaluate(() => Boolean(document.querySelector('.sync--open'))))
    // The account lookup is a network call; wait for it to answer before
    // reading the panel, or the assertion sees the "Kollar inloggningen" line.
    await page
      .waitForFunction(
        () =>
          !(document.querySelector('#sync-panel')?.textContent ?? '').includes(
            'Kollar inloggningen',
          ),
        { timeout: 4000 },
      )
      .catch(() => {})
    const accountBlock = await page.evaluate(() => ({
      title: document.querySelector('#account-title')?.textContent?.trim() ?? '',
      text: (document.querySelector('#sync-panel')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    }))
    record(kind, 'the panel is the account', accountBlock.title === 'Konto', accountBlock.title)
    record(
      kind,
      'the account offers sign-in or says it is off',
      accountBlock.text.includes('Logga in med Google') || accountBlock.text.includes('inte påslagen'),
      accountBlock.text.slice(0, 80),
    )
    record(
      kind,
      'no sync code is offered any more',
      !accountBlock.text.includes('Skapa synkkod') && !accountBlock.text.includes('Anslut till synk'),
      accountBlock.text.slice(0, 80),
    )
    await page.click("[aria-label='Fäll ihop kontot']")
    await page.waitForTimeout(300)
    record(kind, 'the account panel closes again', await page.evaluate(() => !document.querySelector('.sync--open')))
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(450)
    record(kind, 'the account panel stays closed after a reload', await page.evaluate(() => !document.querySelector('.sync--open')))

    /* ---------- 16. without an account the list stays on this device ---------- */
    const accountCalls = []
    page.on('request', (request) => {
      if (request.url().includes('/api/state')) accountCalls.push(request.url())
    })
    await page.evaluate(() => {
      localStorage.clear()
    })
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(450)
    await page.fill('input[aria-label="Ny uppgift"]', 'Bara på den här enheten')
    await page.click('.task-add__button')
    await page.waitForTimeout(1200)
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(600)
    const local = await page.evaluate(() => ({
      tasks: [...document.querySelectorAll('.task__text')].map((node) => node.textContent),
      row: document.querySelector('.sync-tab__state')?.textContent ?? '',
      foot: document.querySelector('.foot')?.textContent?.trim() ?? '',
    }))
    record(
      kind,
      'the list survives a reload without an account',
      local.tasks.includes('Bara på den här enheten'),
      local.tasks.join(' | '),
    )
    record(kind, 'the row says only this device', /bara den här enheten/i.test(local.row), local.row)
    record(kind, 'the footer says it is saved locally', local.foot.includes('Sparas lokalt'), local.foot)
    record(
      kind,
      'nothing is sent to the account while signed out',
      accountCalls.length === 0,
      String(accountCalls.length),
    )

    /* ---------- 17. no JavaScript errors anywhere ---------- */
    record(kind, 'no JavaScript errors during the whole run', errors.length === 0, errors.slice(0, 3).join(' ; '))

    /* ---------- 18. touch targets on the phone ---------- */
    if (kind === 'mobile') {
      const small = await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('button, a.button, .sync-tab__button, .task__check')].filter(
          (element) => !element.closest("[aria-hidden='true']"),
        )
        return buttons
          .map((element) => {
            const box = element.getBoundingClientRect()
            return { label: element.getAttribute('aria-label') ?? element.textContent?.slice(0, 20) ?? '', w: box.width, h: box.height }
          })
          .filter((item) => item.w > 0 && item.h > 0 && (item.w < 24 || item.h < 24))
      })
      record(kind, 'touch targets are at least 24 px', small.length === 0, small.map((s) => s.label).join(', '))
    }

    await context.close()
  }

  await browser.close()

  console.log(`\npassed: ${passed}   failed: ${failed}`)
  const esc = (value) => String(value).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
  const body = cases
    .map(
      (item) =>
        `    <testcase classname="browser.${item.viewport}" name="${esc(item.name)}">${
          item.ok ? '' : `<failure message="failed">${esc(item.detail)}</failure>`
        }</testcase>`,
    )
    .join('\n')
  writeFileSync(
    'test-results/browser.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="browser" tests="${cases.length}" failures="${cases.filter((c) => !c.ok).length}">\n${body}\n</testsuite>\n`,
  )
  writeFileSync('test-results/browser.json', JSON.stringify(cases, null, 2))
  console.log('report: test-results/browser.xml')
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
