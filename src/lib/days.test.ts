/**
 * Checks the week/day helpers without a browser.
 * Run: bun src/lib/days.test.ts
 */
import {
  addDays,
  bucketTasks,
  dayKey,
  dayLabel,
  isValidDayKey,
  parseDayKey,
  shiftWeek,
  startOfWeek,
  weekDays,
  weekLabel,
  isValidRepeat,
  matchesRepeat,
  nextOccurrenceDay,
  repeatLabel,
  repeatShortLabel,
  rollTask,
  weekdayOf,
} from './days'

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

// A Wednesday, so the week start is not the day itself.
const today = '2026-12-09'
check('dayKey pads month and day', dayKey(new Date(2026, 0, 5)) === '2026-01-05', dayKey(new Date(2026, 0, 5)))
check('dayKey round-trips through parse', dayKey(parseDayKey(today) as Date) === today)

check('real dates are valid', isValidDayKey('2026-02-28'))
check('Feb 29 in a leap year is valid', isValidDayKey('2028-02-29'))
check('Feb 29 in a normal year is not', !isValidDayKey('2026-02-29'))
check('Feb 31 is not', !isValidDayKey('2026-02-31'))
check('short month is not', !isValidDayKey('2026-13-01'))
check('garbage is not', !isValidDayKey('imorgon'))
check('empty is not', !isValidDayKey(''))
check('non-string is not', !isValidDayKey(20261209))

check('addDays crosses a month', addDays('2026-01-31', 1) === '2026-02-01', addDays('2026-01-31', 1))
check('addDays crosses a year', addDays('2026-12-31', 1) === '2027-01-01', addDays('2026-12-31', 1))
check('addDays goes back a year', addDays('2027-01-01', -1) === '2026-12-31', addDays('2027-01-01', -1))
check('addDays survives a leap day', addDays('2028-02-28', 1) === '2028-02-29', addDays('2028-02-28', 1))

check('startOfWeek from Wednesday is Monday', startOfWeek(today) === '2026-12-07', startOfWeek(today))
check('startOfWeek on Monday is itself', startOfWeek('2026-12-07') === '2026-12-07')
check('startOfWeek on Sunday is the Monday before', startOfWeek('2026-12-13') === '2026-12-07')
check('shiftWeek moves a whole week', shiftWeek('2026-12-07', 1) === '2026-12-14')
check('shiftWeek moves back over a year', shiftWeek('2027-01-04', -1) === '2026-12-28', shiftWeek('2027-01-04', -1))

const week = weekDays('2026-12-07', today)
check('a week is seven days', week.length === 7, String(week.length))
check('the week starts on Monday', week[0].weekday === 'mån' && week[0].dayNumber === 7, week[0].weekday)
check('the week ends on Sunday', week[6].weekday === 'sön' && week[6].dayNumber === 13, week[6].weekday)
check('only one day is today', week.filter((day) => day.isToday).length === 1)
check('today is marked', week[2].key === today && week[2].isToday)
check('earlier days are marked past', week[0].isPast && week[1].isPast)
check('today is not past', !week[2].isPast)
check('later days are not past', !week[3].isPast)

check('today label', dayLabel(today, today) === 'Idag')
check('tomorrow label', dayLabel('2026-12-10', today) === 'Imorgon', dayLabel('2026-12-10', today))
check('yesterday label', dayLabel('2026-12-08', today) === 'Igår', dayLabel('2026-12-08', today))
check('other day label', dayLabel('2026-12-11', today) === 'fre 11 dec', dayLabel('2026-12-11', today))
check('next month inside the week', dayLabel('2027-01-02', today) === 'lör 2 jan', dayLabel('2027-01-02', today))

check('week label within a month', weekLabel('2026-12-07') === '7–13 dec', weekLabel('2026-12-07'))
check('week label across months', weekLabel('2026-12-28') === '28 dec – 3 jan', weekLabel('2026-12-28'))

// ---------- buckets ----------

type T = {
  id: string
  day: string | null
  done: boolean
}

const t = (id: string, day: string | null, done = false): T => ({ id, day, done })

const tasks: T[] = [
  t('a', null),
  t('b', '2026-12-07'),
  t('c', '2026-12-09'),
  t('d', '2026-12-09', true),
  t('e', '2026-12-10'),
  t('f', '2026-12-01'),
  t('g', '2026-12-01', true),
  t('h', '2026-12-20'),
  t('i', '2026-12-13'),
]

const buckets = bucketTasks(tasks, '2026-12-07', today)

check(
  'unfinished older work is collected',
  buckets.earlier.map((task) => task.id).join(',') === 'b,f',
  buckets.earlier.map((task) => task.id).join(','),
)
check(
  'unfinished work from a past day in this week is collected too',
  buckets.earlier.some((task) => task.id === 'b'),
  buckets.earlier.map((task) => task.id).join(','),
)
check(
  'older work that is done is counted apart',
  buckets.olderDone.map((task) => task.id).join(',') === 'g',
  buckets.olderDone.map((task) => task.id).join(','),
)
check(
  'done older work is not mixed into the waiting pile',
  !buckets.earlier.some((task) => task.id === 'g'),
)
check(
  'tasks stay on their own day',
  buckets.days[2].tasks.map((task) => task.id).join(',') === 'c,d',
  buckets.days[2].tasks.map((task) => task.id).join(','),
)
check('a past day this week keeps only completed work', buckets.days[0].tasks.length === 0)
check('Sunday is part of the week', buckets.days[6].tasks.map((t2) => t2.id).join(',') === 'i')
check('later work is separated', buckets.later.map((t2) => t2.id).join(',') === 'h')
check('undated work is separated', buckets.undated.map((t2) => t2.id).join(',') === 'a')
check('the shown week is not in the past', !buckets.browsingPast)

// Browsing back a week must show that week's days, not an empty shell.
const past = bucketTasks(tasks, '2026-11-30', today)
check('a past week is recognised as history', past.browsingPast)
check(
  'a past week keeps its unfinished task on its day',
  past.days[1].tasks.map((t2) => t2.id).join(',') === 'f,g',
  past.days[1].tasks.map((t2) => t2.id).join(','),
)
check(
  'a past week keeps its completed task on its day',
  past.days[1].tasks.some((t2) => t2.id === 'g' && t2.done),
)
check('a past week does not sweep its days into earlier', past.earlier.length === 0, String(past.earlier.length))

// A week in the future is not history either.
const future = bucketTasks(tasks, '2026-12-14', today)
check('a future week is not history', !future.browsingPast)
check('a future week keeps its task', future.days[6].tasks.map((t2) => t2.id).join(',') === 'h', future.days[6].tasks.map((t2) => t2.id).join(','))
check('a future week still shows older unfinished work', future.earlier.some((t2) => t2.id === 'c'))

const covered = [
  ...buckets.earlier,
  ...buckets.olderDone,
  ...buckets.days.flatMap((entry) => entry.tasks),
  ...buckets.later,
  ...buckets.undated,
]
check('every task lands in exactly one row', covered.length === tasks.length, String(covered.length))
check('no task is lost', new Set(covered.map((task) => task.id)).size === tasks.length)
check('no task appears twice', covered.length === new Set(covered.map((task) => task.id)).size)

const emptyWeek = bucketTasks([], '2026-12-07', today)
check('an empty list still has seven days', emptyWeek.days.length === 7)
check('an empty list has no earlier', emptyWeek.earlier.length === 0)

/* ---------- repeating tasks ---------- */

check('a daily rule is a valid rule', isValidRepeat({ kind: 'daily' }))
check('a weekdays rule is a valid rule', isValidRepeat({ kind: 'weekdays' }))
check('a weekly rule with a weekday is valid', isValidRepeat({ kind: 'weekly', weekday: 3 }))
check('a weekly rule without a weekday is not', !isValidRepeat({ kind: 'weekly' }))
check("weekly 7 is not a weekday", !isValidRepeat({ kind: 'weekly', weekday: 7 }))
check('weekly -1 is not a weekday', !isValidRepeat({ kind: 'weekly', weekday: -1 }))
check('weekly 2.5 is not a weekday', !isValidRepeat({ kind: 'weekly', weekday: 2.5 }))
check('an unknown kind is refused', !isValidRepeat({ kind: 'monthly' }))
check('null is not a rule', !isValidRepeat(null))
check('a string is not a rule', !isValidRepeat('daily'))

const wednesday = '2026-12-09'
check('weekdayOf gives Sunday as 0', weekdayOf('2026-12-13') === 0, String(weekdayOf('2026-12-13')))
check('weekdayOf gives Wednesday as 3', weekdayOf(wednesday) === 3, String(weekdayOf(wednesday)))
check('weekdayOf is null for a bad key', weekdayOf('2026-02-31') === null)

check('daily matches every day', matchesRepeat({ kind: 'daily' }, wednesday))
check('weekdays match a Wednesday', matchesRepeat({ kind: 'weekdays' }, wednesday))
check('weekdays do not match a Saturday', !matchesRepeat({ kind: 'weekdays' }, '2026-12-12'))
check('weekdays do not match a Sunday', !matchesRepeat({ kind: 'weekdays' }, '2026-12-13'))
check('weekly 3 matches a Wednesday', matchesRepeat({ kind: 'weekly', weekday: 3 }, wednesday))
check('weekly 4 does not match a Wednesday', !matchesRepeat({ kind: 'weekly', weekday: 4 }, wednesday))

/* Next occurrence: never yesterday, never a day that does not belong to the
   series, and every rule lands within a week. */
check(
  'a passed daily task comes back today',
  nextOccurrenceDay({ kind: 'daily' }, '2026-12-08', wednesday) === wednesday,
)
check(
  'a daily task done today comes back tomorrow',
  nextOccurrenceDay({ kind: 'daily' }, wednesday, wednesday) === '2026-12-10',
)
check(
  'a Friday weekday task skips to Monday',
  nextOccurrenceDay({ kind: 'weekdays' }, '2026-12-11', '2026-12-12') === '2026-12-14',
)
check(
  'a weekday task missed at the weekend returns on Monday',
  nextOccurrenceDay({ kind: 'weekdays' }, '2026-12-10', '2026-12-13') === '2026-12-14',
)
check(
  'a weekly Wednesday task returns the next Wednesday',
  nextOccurrenceDay({ kind: 'weekly', weekday: 3 }, wednesday, wednesday) === '2026-12-16',
)
check(
  'a weekly rule with no weekday never ends the search early',
  nextOccurrenceDay({ kind: 'weekly', weekday: 0 }, '2026-12-09', '2026-12-09') === '2026-12-13',
)

check('the daily label reads well', repeatLabel({ kind: 'daily' }) === 'varje dag')
check('the weekdays label reads well', repeatLabel({ kind: 'weekdays' }) === 'vardagar')
check(
  'the weekly label names the day',
  repeatLabel({ kind: 'weekly', weekday: 3 }) === 'varje onsdag',
  repeatLabel({ kind: 'weekly', weekday: 3 }),
)
check('the short label of a weekly rule is the day', repeatShortLabel({ kind: 'weekly', weekday: 1 }) === 'mån')

/* The roll: only a passed day moves, the task keeps its id, and it becomes
   undone again. */
const dailyTask = {
  id: 'r1',
  text: 'Rörelse',
  done: true,
  day: '2026-12-08',
  repeat: { kind: 'daily' as const },
  updatedAt: 10,
}
const rolled = rollTask(dailyTask, wednesday, 500)
check('a passed repeating task rolls forward', rolled?.day === wednesday, rolled?.day ?? 'null')
check('a rolled task is undone again', rolled?.done === false)
check('a rolled task keeps its id', rolled?.id === 'r1')
check('a rolled task gets a newer timestamp', (rolled?.updatedAt ?? 0) > dailyTask.updatedAt)
check('a rolled task keeps its rule', rolled?.repeat?.kind === 'daily')

const todayTask = { ...dailyTask, day: wednesday, done: true }
check('a task done today stays until the day ends', rollTask(todayTask, wednesday, 500) === null)
check('a tomorrow task does not roll early', rollTask({ ...dailyTask, day: '2026-12-10' }, wednesday, 500) === null)
check('a task without a rule never rolls', rollTask({ ...dailyTask, repeat: null }, wednesday, 500) === null)
check('an undated task never rolls', rollTask({ ...dailyTask, day: null }, wednesday, 500) === null)

/* Rolling many times must not grow the list or change the id. */
let series = { ...dailyTask, updatedAt: 1 }
let day = '2026-01-01'
for (let step = 0; step < 60; step += 1) {
  const next = rollTask(series, wednesday, series.updatedAt + 1)
  if (!next) break
  series = next
}
check(
  'a long series ends on the current occurrence, not in the past',
  series.day >= wednesday && matchesRepeat(series.repeat, series.day),
  series.day,
)
check('a long series still has one task and one id', series.id === 'r1')

/* A missed weekly occurrence lands on its own weekday, never the day it was
   skipped. */
const weeklyMissed = { ...dailyTask, day: '2026-12-02', repeat: { kind: 'weekly' as const, weekday: 3 } }
const weeklyNext = rollTask(weeklyMissed, wednesday, 900)
check(
  'a missed weekly task lands on its weekday',
  weeklyNext?.day === wednesday,
  weeklyNext?.day ?? 'null',
)

console.log(`\npassed: ${passed}   failed: ${failed}`)
if (failed > 0) process.exit(1)
