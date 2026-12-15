/**
 * Checks the habit arithmetic without a browser.
 * Run: bun src/lib/habits.test.ts
 */
import {
  dayLetter,
  habitAccent,
  habitProgressPercent,
  habitStreak,
  habitTarget,
  habitWeek,
  habitWeekStats,
  isHabitDone,
  recentDays,
  streakLabel,
  todayKey,
  weekProgress,
  weekdayHeader,
} from './habits'
import { habitMarkKey, type HabitMark, type SyncHabit } from './merge'

let passed = 0
let failed = 0

function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  PASS  ${name}${detail ? ` (${detail})` : ''}`)
  } else {
    failed += 1
    console.log(`  FAIL  ${name}${detail ? ` (${detail})` : ''}`)
  }
}

function marks(rows: [string, boolean][]): Record<string, HabitMark> {
  const out: Record<string, HabitMark> = {}
  rows.forEach(([day, done], index) => {
    out[habitMarkKey('h1', day)] = { done, at: 1000 + index }
  })
  return out
}

// A Thursday, so the seven-day window crosses a month boundary.
const today = '2026-12-03'

/* ---------- the seven days ---------- */
const days = recentDays(today)
check('seven days are shown', days.length === 7, String(days.length))
check('they end on today', days[6] === today, days[6])
check('they start six days back', days[0] === '2026-11-27', days[0])
check('they are in order', days.join(',') === '2026-11-27,2026-11-28,2026-11-29,2026-11-30,2026-12-01,2026-12-02,2026-12-03', days.join(','))
check('a month boundary does not skip a day', !days.includes('2026-11-31'))

const week = recentDays('2026-03-02')
check('a Monday window starts on Tuesday', week[0] === '2026-02-24', week[0])

/* ---------- single days ---------- */
const one = marks([['2026-12-03', true]])
check('a ticked day reads as done', isHabitDone(one, 'h1', '2026-12-03'))
check('an unmarked day reads as not done', !isHabitDone(one, 'h1', '2026-12-02'))
check('a mark on another habit does not count', !isHabitDone(one, 'h2', '2026-12-03'))

const unticked = marks([['2026-12-03', false]])
check('an unticked day is not done', !isHabitDone(unticked, 'h1', '2026-12-03'))
check('but the mark still exists', Boolean(unticked[habitMarkKey('h1', '2026-12-03')]))

/* ---------- streaks ---------- */
const none = marks([])
check('a habit with no days has no streak', habitStreak(none, 'h1', today) === 0)

const onlyToday = marks([['2026-12-03', true]])
check('today alone is a streak of one', habitStreak(onlyToday, 'h1', today) === 1)

const three = marks([
  ['2026-12-01', true],
  ['2026-12-02', true],
  ['2026-12-03', true],
])
check('three days in a row is three', habitStreak(three, 'h1', today) === 3, String(habitStreak(three, 'h1', today)))

const gap = marks([
  ['2026-11-30', true],
  ['2026-12-02', true],
  ['2026-12-03', true],
])
check('a gap ends the streak', habitStreak(gap, 'h1', today) === 2, String(habitStreak(gap, 'h1', today)))

/* Yesterday but not today still counts in the morning — the start page is
   opened before the day's habit is done. */
const untilYesterday = marks([
  ['2026-12-01', true],
  ['2026-12-02', true],
])
check('yesterday counts while today is still open', habitStreak(untilYesterday, 'h1', today) === 2, String(habitStreak(untilYesterday, 'h1', today)))

const stale = marks([['2026-11-29', true]])
check('a streak that ended two days ago is zero', habitStreak(stale, 'h1', today) === 0, String(habitStreak(stale, 'h1', today)))

const untick = marks([
  ['2026-12-01', true],
  ['2026-12-02', false],
  ['2026-12-03', true],
])
check('an unticked day breaks the streak', habitStreak(untick, 'h1', today) === 1, String(habitStreak(untick, 'h1', today)))

/* A long streak across a month boundary must not stop at the boundary. */
const long: [string, boolean][] = []
for (let index = 0; index < 40; index += 1) {
  const day = new Date(2026, 11, 3)
  day.setDate(day.getDate() - index)
  const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
  long.push([key, true])
}
check('a 40-day streak survives two month boundaries', habitStreak(marks(long), 'h1', today) === 40, String(habitStreak(marks(long), 'h1', today)))

/* ---------- the week's progress ---------- */
const weekDays = recentDays(today)
check('a fresh habit has 0 of 7', weekProgress(none, 'h1', weekDays) === 0)
check('one tick is 1 of 7', weekProgress(onlyToday, 'h1', weekDays) === 1)
check('three ticks are 3 of 7', weekProgress(three, 'h1', weekDays) === 3)
check('a tick outside the week does not count', weekProgress(marks([['2026-11-20', true]]), 'h1', weekDays) === 0)
check('another habit does not borrow ticks', weekProgress(three, 'h2', weekDays) === 0)

const fullWeek = marks(weekDays.map((day): [string, boolean] => [day, true]))
check('a full week is 7 of 7', weekProgress(fullWeek, 'h1', weekDays) === 7)
check('an unticked day lowers the week', weekProgress(marks([...weekDays.map((day): [string, boolean] => [day, true]), [weekDays[6], false]]), 'h1', weekDays) === 6)

/* ---------- labels ---------- */
check('zero has no label', streakLabel(0) === '')
check('one day is singular', streakLabel(1) === '1 dag i rad', streakLabel(1))
check('four days is plural', streakLabel(4) === '4 dagar i rad', streakLabel(4))

/* ---------- letters ---------- */
check('the window ends with today\'s letter', dayLetter('2026-12-03') === 'T', dayLetter('2026-12-03'))
check('Monday is M', dayLetter('2026-11-30') === 'M', dayLetter('2026-11-30'))
check('Sunday is S', dayLetter('2026-11-29') === 'S', dayLetter('2026-11-29'))
check('a bad key gives an empty letter', dayLetter('nonsense') === '')

/* ---------- the template's Monday-Sunday week ---------- */
const shown = habitWeek(today)
check('the shown week starts on Monday', shown.weekStart === '2026-11-30', shown.weekStart)
check('the shown week has seven days', shown.days.length === 7, String(shown.days.length))
check('it ends on Sunday', shown.days[6]?.key === '2026-12-06', shown.days[6]?.key)
check('its label is the app week label', shown.label === '30 nov – 6 dec', shown.label)
check('only today is marked', shown.days.filter((day) => day.isToday).length === 1)
check('today is Thursday at index 3', shown.days[3]?.isToday === true, String(shown.days[3]?.key))
check('the headers are three Swedish letters', shown.days.map((day) => day.header).join(' ') === 'Mån Tis Ons Tor Fre Lör Sön', shown.days.map((day) => day.header).join(' '))
check('a bad day has no header', weekdayHeader('nonsense') === '')

const sundayWeek = habitWeek('2026-12-06')
check('a Sunday still shows the same Monday', sundayWeek.weekStart === '2026-11-30', sundayWeek.weekStart)
check('the last column is today on Sunday', sundayWeek.days[6]?.isToday === true)

/* ---------- target and accent ---------- */
check('a habit without target aims for every day', habitTarget({}) === 7)
check('a stored target is used', habitTarget({ target: 5 }) === 5)
check('a target under one becomes one', habitTarget({ target: 0 }) === 1)
check('a target over the week is capped', habitTarget({ target: 99 }) === 7)
check('the target follows the shown day count', habitTarget({ target: 6 }, 5) === 5)
check('a broken target falls back to every day', habitTarget({ target: 2.5 }) === 7)

check('no accent cycles from sky', habitAccent({}, 0) === 'sky')
check('the next one cycles to violet', habitAccent({}, 1) === 'violet')
check('the sixth habit wraps to sky', habitAccent({}, 5) === 'sky')
check('a stored accent is kept', habitAccent({ accent: 'rose' }, 1) === 'rose')

check('no ticks is 0 % of the bar', habitProgressPercent(0, 7) === 0)
check('four of six rounds to 67 %', habitProgressPercent(4, 6) === 67)
check('three of four is 75 %', habitProgressPercent(3, 4) === 75)
check('reaching the target fills the bar', habitProgressPercent(5, 5) === 100)
check('passing the target stays at 100 %', habitProgressPercent(6, 5) === 100)

/* ---------- the summary strip (the template demo's own numbers) ---------- */
const demoHabits: SyncHabit[] = [
  { id: 'walk', name: 'Morning walk', target: 7, updatedAt: 1 },
  { id: 'read', name: 'Read 20 pages', target: 5, updatedAt: 1 },
  { id: 'stretch', name: 'Stretch for ten minutes', target: 6, updatedAt: 1 },
  { id: 'screens', name: 'No screens after ten', target: 5, updatedAt: 1 },
  { id: 'plan', name: 'Plan tomorrow', target: 4, updatedAt: 1 },
]
const demoEntries: Record<string, boolean[]> = {
  walk: [true, true, true, false, true, true, false],
  read: [true, false, true, true, false, true, true],
  stretch: [false, true, true, true, true, false, false],
  screens: [true, true, false, true, true, true, true],
  plan: [false, false, true, true, false, true, false],
}
const demoWeek = habitWeek('2026-11-29')
const demoMarks: Record<string, HabitMark> = {}
for (const [habitId, row] of Object.entries(demoEntries)) {
  row.forEach((done, index) => {
    demoMarks[habitMarkKey(habitId, demoWeek.days[index].key)] = { done, at: 1000 + index }
  })
}
const demoStats = habitWeekStats(demoHabits, demoMarks, demoWeek.days.map((day) => day.key))
check('the demo has 23 check-ins of 35', demoStats.totalDone === 23 && demoStats.totalCells === 35, `${demoStats.totalDone}/${demoStats.totalCells}`)
check('the demo has 2 habits on target of 5', demoStats.onTarget === 2 && demoStats.habitCount === 5, `${demoStats.onTarget}/${demoStats.habitCount}`)
check('the demo week completion is 66 %', demoStats.percent === 66, String(demoStats.percent))

const emptyStats = habitWeekStats([], demoMarks, demoWeek.days.map((day) => day.key))
check('no habits gives zero of zero and 0 %', emptyStats.totalDone === 0 && emptyStats.totalCells === 0 && emptyStats.percent === 0)
check('a habit without a target needs all seven days', habitWeekStats([{ id: 'fresh', name: 'Fresh', updatedAt: 1 }], {}, demoWeek.days.map((day) => day.key)).onTarget === 0)
check('beating the target counts as on target', habitWeekStats([{ id: 'over', name: 'Over', target: 2, updatedAt: 1 }], { [habitMarkKey('over', demoWeek.days[0].key)]: { done: true, at: 1 }, [habitMarkKey('over', demoWeek.days[1].key)]: { done: true, at: 1 }, [habitMarkKey('over', demoWeek.days[2].key)]: { done: true, at: 1 } }, demoWeek.days.map((day) => day.key)).onTarget === 1)
check('a tick outside the shown week does not raise the summary', habitWeekStats(demoHabits, { [habitMarkKey('walk', '2026-11-01')]: { done: true, at: 1 } }, demoWeek.days.map((day) => day.key)).totalDone === 0)

/* ---------- today ---------- */
const key = todayKey()
check('today is a real date key', /^\d{4}-\d{2}-\d{2}$/.test(key), key)

console.log()
console.log(`passed: ${passed}   failed: ${failed}`)
process.exit(failed === 0 ? 0 : 1)
