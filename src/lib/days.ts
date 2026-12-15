/**
 * Days for the week view.
 *
 * A task's day is stored as a local date key, "ÅÅÅÅ-MM-DD", never as
 * "imorgon" or a timestamp. A date key means the same calendar day when the
 * clock passes midnight, when the week rolls over, and when another device in
 * another time zone reads it — a timestamp would drift by an hour or a day.
 */

const SHORT_WEEKDAYS = ['mån', 'tis', 'ons', 'tors', 'fre', 'lör', 'sön']
const CAL_SHORT_WEEKDAYS = ['sön', 'mån', 'tis', 'ons', 'tors', 'fre', 'lör']
const SHORT_MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'maj',
  'jun',
  'jul',
  'aug',
  'sep',
  'okt',
  'nov',
  'dec',
]

const KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** The local date of `date`, as YYYY-MM-DD. */
export function dayKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** True for a key that exists in the calendar, e.g. not 2026-02-31. */
export function isValidDayKey(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = KEY_PATTERN.exec(value)
  if (!match) return false
  const [, year, month, day] = match
  const date = new Date(Number(year), Number(month) - 1, Number(day))
  return (
    date.getFullYear() === Number(year) &&
    date.getMonth() === Number(month) - 1 &&
    date.getDate() === Number(day)
  )
}

/** Local midnight for a key, or null if the key is not a real date. */
export function parseDayKey(key: string): Date | null {
  if (!isValidDayKey(key)) return null
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** Add days by calendar arithmetic, so a DST change cannot shift the result. */
export function addDays(key: string, amount: number): string {
  const date = parseDayKey(key)
  if (!date) return key
  date.setDate(date.getDate() + amount)
  return dayKey(date)
}

/** Monday of the week that contains `key`. */
export function startOfWeek(key: string): string {
  const date = parseDayKey(key)
  if (!date) return key
  const offset = (date.getDay() + 6) % 7
  return addDays(key, -offset)
}

export function shiftWeek(weekStartKey: string, weeks: number): string {
  return addDays(weekStartKey, weeks * 7)
}

/**
 * Sunday of the calendar week that contains `key`, the way the reference
 * calendar starts its weeks. Tasks keep their Monday-first week via
 * `startOfWeek`; only the calendar uses this helper.
 */
export function startOfCalendarWeek(key: string): string {
  const date = parseDayKey(key)
  if (!date) return key
  return addDays(key, -date.getDay())
}

export type WeekDay = {
  key: string
  weekday: string
  dayNumber: number
  month: string
  isToday: boolean
  isPast: boolean
}

/** The seven days of a week, Monday first. */
export function weekDays(weekStartKey: string, todayKey: string): WeekDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const key = addDays(weekStartKey, index)
    const date = parseDayKey(key)
    const weekdayIndex = date ? (date.getDay() + 6) % 7 : index
    return {
      key,
      weekday: SHORT_WEEKDAYS[weekdayIndex],
      dayNumber: date ? date.getDate() : 0,
      month: date ? SHORT_MONTHS[date.getMonth()] : '',
      isToday: key === todayKey,
      isPast: key < todayKey,
    }
  })
}

/** The seven days of a calendar week, Sunday first (reference layout). */
export function calendarWeekDays(weekStartKey: string, todayKey: string): WeekDay[] {
  return Array.from({ length: 7 }, (_, index) => {
    const key = addDays(weekStartKey, index)
    const date = parseDayKey(key)
    const weekdayIndex = date ? date.getDay() : index
    return {
      key,
      weekday: CAL_SHORT_WEEKDAYS[weekdayIndex],
      dayNumber: date ? date.getDate() : 0,
      month: date ? SHORT_MONTHS[date.getMonth()] : '',
      isToday: key === todayKey,
      isPast: key < todayKey,
    }
  })
}

/** "tis 9 dec" for any day, without the words Idag, Imorgon or Igår. */
export function shortDayLabel(key: string): string {
  const date = parseDayKey(key)
  if (!date) return key
  const weekday = SHORT_WEEKDAYS[(date.getDay() + 6) % 7]
  return `${weekday} ${date.getDate()} ${SHORT_MONTHS[date.getMonth()]}`
}

/** "Idag", "Imorgon", "Igår" or a short date like "tis 9 dec". */
export function dayLabel(key: string, todayKey: string): string {
  if (key === todayKey) return 'Idag'
  if (key === addDays(todayKey, 1)) return 'Imorgon'
  if (key === addDays(todayKey, -1)) return 'Igår'
  return shortDayLabel(key)
}

/** A long label for the week strip, e.g. "8–14 dec" or "29 dec – 4 jan". */
export function weekLabel(weekStartKey: string): string {
  const start = parseDayKey(weekStartKey)
  const end = parseDayKey(addDays(weekStartKey, 6))
  if (!start || !end) return ''
  if (start.getMonth() === end.getMonth()) {
    return `${start.getDate()}–${end.getDate()} ${SHORT_MONTHS[end.getMonth()]}`
  }
  return `${start.getDate()} ${SHORT_MONTHS[start.getMonth()]} – ${end.getDate()} ${SHORT_MONTHS[end.getMonth()]}`
}

/* ---------- repeating tasks ---------- */

/**
 * How often a task comes back. A task keeps one `day` at a time — the next
 * occurrence — and is moved forward when that day has passed. Storing a rule
 * instead of a series of dates keeps the week view's simple model: one task,
 * one day, one checkbox.
 *
 * Weekdays use JavaScript's numbering: 0 = Sunday … 6 = Saturday, so a rule
 * means the same thing in the browser and in the Worker.
 */
export type RepeatRule =
  | { kind: 'daily' }
  | { kind: 'weekdays' }
  | { kind: 'weekly'; weekday: number }

export const WEEKDAY_NAMES = [
  'söndag',
  'måndag',
  'tisdag',
  'onsdag',
  'torsdag',
  'fredag',
  'lördag',
]

const WEEKDAY_SHORT = ['sön', 'mån', 'tis', 'ons', 'tors', 'fre', 'lör']

/** True only for a rule the app and the Worker both understand. */
export function isValidRepeat(value: unknown): value is RepeatRule {
  if (!value || typeof value !== 'object') return false
  const rule = value as { kind?: unknown; weekday?: unknown }
  if (rule.kind === 'daily' || rule.kind === 'weekdays') return true
  return (
    rule.kind === 'weekly' &&
    typeof rule.weekday === 'number' &&
    Number.isInteger(rule.weekday) &&
    rule.weekday >= 0 &&
    rule.weekday <= 6
  )
}

/** The weekday of a date key, or null if the key is not a real date. */
export function weekdayOf(key: string): number | null {
  const date = parseDayKey(key)
  return date ? date.getDay() : null
}

/** Does `key` belong to the series described by `rule`? */
export function matchesRepeat(rule: RepeatRule, key: string): boolean {
  const weekday = weekdayOf(key)
  if (weekday === null) return false
  if (rule.kind === 'daily') return true
  if (rule.kind === 'weekdays') return weekday >= 1 && weekday <= 5
  return weekday === rule.weekday
}

/**
 * The first day of the series that is both after `afterKey` and not before
 * `todayKey`. Daily work lands on today, weekdays skip the weekend, and a
 * weekly rule waits for its own weekday. Null only if no day matches, which
 * cannot happen for the three rules above — the guard is there so a corrupt
 * rule can never spin forever.
 */
export function nextOccurrenceDay(
  rule: RepeatRule,
  afterKey: string,
  todayKey: string,
): string | null {
  let key = todayKey > afterKey ? todayKey : addDays(afterKey, 1)
  for (let step = 0; step < 15; step += 1) {
    if (matchesRepeat(rule, key)) return key
    key = addDays(key, 1)
  }
  return null
}

/** Short label for a chip in a task row: "dag", "vardagar", "ons". */
export function repeatShortLabel(rule: RepeatRule): string {
  if (rule.kind === 'daily') return 'dag'
  if (rule.kind === 'weekdays') return 'vardagar'
  return WEEKDAY_SHORT[rule.weekday] ?? 'vecka'
}

/** Spoken label: "varje dag", "vardagar", "varje onsdag". */
export function repeatLabel(rule: RepeatRule): string {
  if (rule.kind === 'daily') return 'varje dag'
  if (rule.kind === 'weekdays') return 'vardagar'
  return `varje ${WEEKDAY_NAMES[rule.weekday] ?? 'vecka'}`
}

export type RepeatableTask = {
  day: string | null
  done: boolean
  repeat?: RepeatRule | null
  updatedAt: number
}

/**
 * Move one repeating task to its next occurrence, or return null if it should
 * stay where it is.
 *
 * A task rolls only when its day has passed: today's occurrence stays visible
 * and done until the day is over, so checking it off does not make it vanish
 * under the finger. Both a finished and a missed day roll forward — a daily
 * routine that was skipped yesterday should be waiting today, not pile up in
 * "Tidigare".
 *
 * The id is kept and `updatedAt` is bumped, so the move is an ordinary edit
 * that syncs like any other change. No new task and no tombstone is created,
 * however many times the series rolls.
 */
export function rollTask<T extends RepeatableTask>(
  task: T,
  todayKey: string,
  at: number,
): T | null {
  if (!task.repeat || !task.day || task.day >= todayKey) return null
  const next = nextOccurrenceDay(task.repeat, task.day, todayKey)
  if (!next) return null
  return { ...task, day: next, done: false, updatedAt: Math.max(at, task.updatedAt + 1) }
}

export type DayedTask = { id: string; day: string | null; done: boolean }

export type WeekBuckets<T extends DayedTask> = {
  /** Work from before today that still has to be done, and is not on screen. */
  earlier: T[]
  /** Work from before the shown week that is already done, counted but not drawn. */
  olderDone: T[]
  days: { day: WeekDay; tasks: T[] }[]
  /** Dated after the shown week. */
  later: T[]
  /** No day at all. */
  undated: T[]
  /** True when the whole week shown is in the past, so nothing is "overdue". */
  browsingPast: boolean
}

/**
 * Split tasks into the rows the week view draws. Each task lands in exactly one
 * place: unfinished work from before today goes to `earlier`, everything else
 * stays on its own day, and undated tasks wait in `undated`. Work that is
 * already done and lies before the shown week is only counted (`olderDone`),
 * because there is nothing left to do about it.
 *
 * A week that lies entirely in the past is history, so the days keep their own
 * tasks instead of all of them being swept into `earlier` — otherwise browsing
 * back would show seven empty days.
 */
export function bucketTasks<T extends DayedTask>(
  tasks: T[],
  weekStartKey: string,
  todayKey: string,
  weekEndKey = addDays(weekStartKey, 6),
): WeekBuckets<T> {
  const earlier: T[] = []
  const olderDone: T[] = []
  const later: T[] = []
  const undated: T[] = []
  const byDay = new Map<string, T[]>()
  const browsingPast = weekEndKey < todayKey
  const dayOf = (task: T) => task.day as string

  for (const task of tasks) {
    if (!task.day) {
      undated.push(task)
      continue
    }
    if (dayOf(task) > weekEndKey) {
      later.push(task)
      continue
    }
    if (dayOf(task) < weekStartKey) {
      // Before the week being shown: only waiting work is worth surfacing.
      if (task.done) olderDone.push(task)
      else earlier.push(task)
      continue
    }
    if (!browsingPast && !task.done && dayOf(task) < todayKey) {
      // An overdue day this week. Browsing a past week keeps its own history.
      earlier.push(task)
      continue
    }
    const list = byDay.get(task.day)
    if (list) list.push(task)
    else byDay.set(dayOf(task), [task])
  }

  return {
    earlier,
    olderDone,
    days: weekDays(weekStartKey, todayKey).map((day) => ({
      day,
      tasks: byDay.get(day.key) ?? [],
    })),
    later,
    undated,
    browsingPast,
  }
}
