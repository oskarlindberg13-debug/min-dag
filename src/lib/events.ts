/**
 * The app's own calendar: a month grid and the small rules for reading events.
 *
 * Everything is date keys ("ÅÅÅÅ-MM-DD") and "HH:MM", never timestamps, so the
 * same day is the same day on both devices and across midnight. See `days.ts`
 * for why.
 */

import {
  addDays,
  dayKey,
  dayLabel,
  matchesRepeat,
  parseDayKey,
  startOfCalendarWeek,
} from './days'
import { EVENT_COLOR_TINT, isEventColor, type SyncEvent } from './merge'

/* Swedish names come from `Intl`, the same source `time.ts` labels dates with,
   so there is one place for the names instead of a list to keep in step. */
const MONTH_NAME = new Intl.DateTimeFormat('sv-SE', { month: 'long' })
const WEEKDAY_NAME = new Intl.DateTimeFormat('sv-SE', { weekday: 'long' })
const WEEKDAY_SHORT = new Intl.DateTimeFormat('sv-SE', { weekday: 'short' })

/** A month name from a 0-based index, in lower case. */
function monthName(index: number): string {
  return MONTH_NAME.format(new Date(2001, index, 1))
}

/** A weekday name from a 0-based index, Monday first, in lower case. */
function weekdayName(index: number): string {
  return WEEKDAY_NAME.format(new Date(2001, 0, 1 + index))
}

/** "dec" from a 0-based month index, lower case and without a period. */
function shortMonthName(index: number): string {
  return monthName(index).slice(0, 3)
}

function shortWeekdayName(date: Date): string {
  return WEEKDAY_SHORT.format(date).replace('.', '')
}

/** "YYYY-MM" for a day key. */
export function monthOf(day: string): string {
  return day.slice(0, 7)
}

/** The first day of a month as a key, "YYYY-MM-01". */
export function monthStart(month: string): string {
  return `${month}-01`
}

/** "December 2026" — capitalised because it heads the panel. */
export function monthLabel(month: string): string {
  const [year, index] = month.split('-').map(Number)
  if (!Number.isInteger(index) || index < 1 || index > 12) return month
  const name = monthName(index - 1)
  return `${name[0].toUpperCase()}${name.slice(1)} ${year}`
}

/** Move a month forward or back, rolling over the year correctly. */
export function shiftMonth(month: string, amount: number): string {
  const [year, index] = month.split('-').map(Number)
  const date = new Date(year, index - 1 + amount, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export type MonthCell = {
  key: string
  dayNumber: number
  /** False for the days borrowed from the month before or after. */
  inMonth: boolean
  isToday: boolean
}

/**
 * The cells of a month, Sunday first like the reference calendar, exactly as
 * many whole weeks as the month needs. Weeks that belong to another month are
 * included so the grid is never ragged; they are marked out of month.
 */
export function monthGrid(month: string, today: string): MonthCell[] {
  const first = monthStart(month)
  const start = startOfCalendarWeek(first)
  const lastOfMonth = shiftMonth(month, 1)
  const lastDay = addDays(monthStart(lastOfMonth), -1)
  const cells: MonthCell[] = []
  for (let key = start; key <= lastDay || cells.length % 7 !== 0; key = addDays(key, 1)) {
    const date = parseDayKey(key)
    cells.push({
      key,
      dayNumber: date ? date.getDate() : 0,
      inMonth: key.startsWith(month),
      isToday: key === today,
    })
    if (cells.length > 42) break
  }
  return cells
}

/** A short weekday header, Sunday first: "sön", "mån", … */
export function weekdayHeaders(): string[] {
  return Array.from({ length: 7 }, (_, index) =>
    shortWeekdayName(new Date(2001, 0, 7 + index)),
  )
}

/** "tis 15 december 2026" — the day view's title, like the reference. */
export function dayTitle(day: string): string {
  const date = parseDayKey(day)
  if (!date) return day
  return `${shortWeekdayName(date)} ${date.getDate()} ${monthName(date.getMonth())} ${date.getFullYear()}`
}

/** "tis 8" — the popover heading for one day. */
export function shortDayTitle(day: string): string {
  const date = parseDayKey(day)
  if (!date) return day
  return `${shortWeekdayName(date)} ${date.getDate()}`
}

/**
 * The week title: "December 2026" when the whole week lies in one month,
 * otherwise "Dec – Jan 2027" like the reference toolbar.
 */
export function weekRangeLabel(weekStart: string): string {
  const start = parseDayKey(weekStart)
  const end = parseDayKey(addDays(weekStart, 6))
  if (!start || !end) return weekStart
  if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
    return monthLabel(monthOf(weekStart))
  }
  const startName = shortMonthName(start.getMonth())
  const endName = shortMonthName(end.getMonth())
  return `${startName[0].toUpperCase()}${startName.slice(1)} – ${endName[0].toUpperCase()}${endName.slice(1)} ${end.getFullYear()}`
}

/** "torsdag 3 december" for a day key. */
export function longDayLabel(day: string): string {
  const date = parseDayKey(day)
  if (!date) return day
  return `${weekdayName((date.getDay() + 6) % 7)} ${date.getDate()} ${monthName(date.getMonth())}`
}

/**
 * "Idag · torsdag 3 december" and "Imorgon · fredag 4 december" get the short
 * word up front, because that is what the eye looks for. Any other day is just
 * its own date — combining the two would say "ons 20 jan · onsdag 20 januari".
 */
export function dayHeading(day: string, today: string): string {
  const label = dayLabel(day, today)
  return label === 'Idag' || label === 'Imorgon' || label === 'Igår'
    ? `${label} · ${longDayLabel(day)}`
    : longDayLabel(day)
}

/**
 * "Hela dagen", "14:30" or "18:45–19:30". The end is shown only when there is
 * a start, so a stray end time can never read as a whole-day event.
 */
export function timeLabel(time: string | null, endTime: string | null = null): string {
  if (!time) return 'Hela dagen'
  return endTime ? `${time}–${endTime}` : time
}

/**
 * True when an event happens on a day. A one-off happens on its own day. A
 * repeating event happens on every day that matches its rule, starting at its
 * own day: the stored row is the first day of the series, and the views make
 * the other occurrences themselves. Nothing is copied into the data, so a
 * series stays one row that edits and syncs like any other event.
 */
export function occursOn(event: SyncEvent, day: string): boolean {
  if (!event.repeat) return event.day === day
  if (day < event.day) return false
  return matchesRepeat(event.repeat, day)
}

/** The valid last day of a multi-day event, or null for a single day. */
export function endDayOf(event: SyncEvent): string | null {
  if (typeof event.endDay !== 'string') return null
  if (!parseDayKey(event.endDay) || event.endDay <= event.day) return null
  return event.endDay
}

export function isMultiDayEvent(event: SyncEvent): boolean {
  return endDayOf(event) !== null
}

/** Whole-day events and multi-day events belong above the hours. */
export function isSpanningEvent(event: SyncEvent): boolean {
  return !event.time || isMultiDayEvent(event)
}

/** How many days lie between two valid keys (0 for the same day). */
function daysBetween(start: string, end: string): number {
  let count = 0
  for (let key = start; key < end && count < 370; key = addDays(key, 1)) count += 1
  return count
}

/**
 * True when an event covers a day: a one-off on its own day, a repeating
 * event on every matching day, and a multi-day event on every day from its
 * start to its end. A repeating multi-day event repeats the whole span.
 */
export function eventCoversDay(event: SyncEvent, day: string): boolean {
  const end = endDayOf(event)
  if (!end) return occursOn(event, day)
  if (!event.repeat) return event.day <= day && day <= end
  const span = daysBetween(event.day, end)
  if (span <= 0) return occursOn(event, day)
  for (let back = 0; back <= span; back += 1) {
    const start = addDays(day, -back)
    if (start < event.day) break
    if (occursOn(event, start)) return true
  }
  return false
}

function sortForDay(a: SyncEvent, b: SyncEvent): number {
  const aMulti = isMultiDayEvent(a)
  const bMulti = isMultiDayEvent(b)
  if (aMulti !== bMulti) return aMulti ? -1 : 1
  const aWhole = !a.time
  const bWhole = !b.time
  if (aWhole !== bWhole) return aWhole ? -1 : 1
  if (a.time === b.time) return 0
  return (a.time ?? '').localeCompare(b.time ?? '')
}

/**
 * Events for one day, multi-day first, then whole-day, then by time. The sort
 * is stable in the sense that two events at the same time keep their order.
 */
export function eventsForDay(events: SyncEvent[], day: string): SyncEvent[] {
  return events.filter((event) => eventCoversDay(event, day)).sort(sortForDay)
}

/** All events for a day in the month's own order (multi-day, whole-day, time). */
export function sortedDayEvents(events: SyncEvent[], day: string): SyncEvent[] {
  return events.filter((event) => eventCoversDay(event, day)).sort(sortForDay)
}

/** How many events a month holds, for the panel's summary line. */
export function countInMonth(events: SyncEvent[], month: string): number {
  const last = addDays(monthStart(shiftMonth(month, 1)), -1)
  let total = 0
  for (let day = monthStart(month); day <= last; day = addDays(day, 1)) {
    total += events.filter((event) => occursOn(event, day)).length
  }
  return total
}

/** The month a day belongs to, and a day key for a month and day number. */
export function dayInMonth(month: string, dayNumber: number): string {
  return `${month}-${String(dayNumber).padStart(2, '0')}`
}

/* ---------- the timeline (week and day) ---------- */

/**
 * The hours the week and day views draw: the whole day, 00–24, like the
 * reference calendar. Each hour is 72 px tall and holds four quarter slots.
 */
export const TIMELINE_START = 0
export const TIMELINE_END = 24
/** One hour in the timeline grid, in pixels. */
export const TIMELINE_HOUR_HEIGHT = 72
/** One quarter of an hour, the smallest slot a click can create. */
export const TIMELINE_STEP_MINUTES = 15

/** One row per hour, 00 … 23. The 23 row covers 23:00–24:00. */
export function hourRows(): number[] {
  const rows: number[] = []
  for (let hour = TIMELINE_START; hour < TIMELINE_END; hour += 1) rows.push(hour)
  return rows
}

/** "07" — the gutter is fixed width, so the hours stay aligned. */
export function hourLabel(hour: number): string {
  return String(hour).padStart(2, '0')
}

/** The hour an event starts in, or null for a whole-day event. */
export function startHour(event: SyncEvent): number | null {
  if (!event.time) return null
  return Number(event.time.slice(0, 2))
}

/** When an event starts and ends, in minutes since midnight. */
export type EventSpan = { start: number; end: number }

/**
 * The minutes an event covers. An event without an end runs for
 * `RUNNING_MINUTES`, the same length the now line gives it, and an end that is
 * not after the start is treated as missing rather than as a negative length.
 */
export function eventSpan(event: SyncEvent): EventSpan | null {
  const start = minutesOf(event.time)
  if (start === null) return null
  const end = minutesOf(event.endTime)
  return { start, end: end !== null && end > start ? end : start + RUNNING_MINUTES }
}

/** Blocks this short show only one line; two lines do not fit. */
export const COMPACT_BLOCK_MINUTES = 45

export type SpanBlock = {
  event: SyncEvent
  /** Minutes from midnight (the top of the 00 row) to the block's top. */
  offset: number
  /** How many minutes the block covers. */
  span: number
  /** 0-based overlap lane; lane n starts at n × 10 % and is 100 − n × 10 % wide. */
  column: number
}

/**
 * The timed events of one day, placed on the 00–24 grid like the reference:
 * blocks are sorted by start (longest first on a tie) and each gets the first
 * lane whose previous event has already ended. Lane 0 is full width; lane 1
 * starts 10 % in and overlays with 90 % width, lane 2 with 20 % / 80 %, and so
 * on — a cascade rather than an equal split.
 */
export function placeSpan(dayEvents: SyncEvent[]): SpanBlock[] {
  const timed = dayEvents
    .filter((event) => !isSpanningEvent(event))
    .map((event) => ({ event, bounds: eventSpan(event) }))
    .filter((item): item is { event: SyncEvent; bounds: EventSpan } => item.bounds !== null)
    .filter((item) => item.bounds.start >= TIMELINE_START * 60 && item.bounds.start < TIMELINE_END * 60)
    .sort(
      (a, b) =>
        a.bounds.start - b.bounds.start ||
        b.bounds.end - b.bounds.start - (a.bounds.end - a.bounds.start),
    )

  const laneEnds: number[] = []
  return timed.map(({ event, bounds }) => {
    let column = laneEnds.findIndex((end) => end <= bounds.start)
    if (column === -1) {
      column = laneEnds.length
      laneEnds.push(bounds.end)
    } else {
      laneEnds[column] = bounds.end
    }
    return {
      event,
      offset: bounds.start - TIMELINE_START * 60,
      span: bounds.end - bounds.start,
      column,
    }
  })
}

/** Whole-day and multi-day events, for the all-day row. */
export function wholeDayEvents(dayEvents: SyncEvent[]): SyncEvent[] {
  return dayEvents.filter((event) => isSpanningEvent(event)).sort(sortForDay)
}

/** How many events a week holds, for the week view's summary line. */
export function countInWeek(events: SyncEvent[], weekStart: string): number {
  let total = 0
  for (let step = 0; step < 7; step += 1) {
    const day = addDays(weekStart, step)
    total += events.filter((event) => occursOn(event, day)).length
  }
  return total
}

/** Today's key, for callers without a clock. */
export function todayKey(): string {
  return dayKey(new Date())
}

/* ---------- repeating events ---------- */

/* ---------- the "now" line ---------- */

/** Minutes since midnight for "HH:MM", or null when there is no time. */
export function minutesOf(time: string | null): number | null {
  if (!time) return null
  const match = /^(\d{2}):(\d{2})$/.exec(time)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

/** True for a real clock time, "00:00"–"23:59". */
export function isClockTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) return false
  return Number(match[1]) < 24 && Number(match[2]) < 60
}

/**
 * Where the colon goes in typed digits. "1430" is a two-digit hour and reads
 * "14:30"; "930" cannot be one, so the first digit is the hour: "9:30". This
 * is the one rule both typing and finishing a field use, so a value never
 * changes meaning when the field loses focus.
 */
function splitTypedTime(digits: string): { hour: string; minute: string } {
  const split = digits.length > 2 && Number(digits.slice(0, 2)) > 23 ? 1 : 2
  return { hour: digits.slice(0, split), minute: digits.slice(split) }
}

/**
 * What to show while a time is being typed: only numbers are kept and the
 * colon arrives by itself, so "1430" reads "14:30" on the way.
 */
export function formatTimeTyping(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4)
  if (digits.length <= 2) return digits
  const { hour, minute } = splitTypedTime(digits)
  return `${hour}:${minute}`
}

/**
 * A typed time when the field loses focus: "9" is "09:00", "143" is "14:03"
 * and "930" is "09:30". Something impossible, like "9999", is left as typed
 * so the form can say what is wrong instead of quietly changing it.
 */
export function completeTime(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4)
  if (!digits) return ''
  const { hour, minute } = splitTypedTime(digits)
  const text = `${hour.padStart(2, '0')}:${(minute || '00').padStart(2, '0')}`
  return isClockTime(text) ? text : raw.trim()
}

/** Move a clock time by a number of minutes, wrapped inside the day. */
export function stepTime(value: string, minutes: number): string {
  const start = minutesOf(value)
  if (start === null) return value
  return clockLabel((start + minutes + 24 * 60) % (24 * 60))
}

/** "14:32" from minutes since midnight. */
export function clockLabel(minutes: number): string {
  const hour = Math.floor(minutes / 60) % 24
  const minute = minutes % 60
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/**
 * How long an event with only a start time counts as running. Without an end
 * there is no length to read, and calling it done the minute it starts would
 * hide it while you are still in the meeting.
 */
export const RUNNING_MINUTES = 30

/** "45 min", "1 tim 5 min" — short enough for a line beside the clock. */
export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} tim` : `${hours} tim ${rest} min`
}

export type NowLine = {
  /** The event happening right now, with the minutes it has left. */
  current: { event: SyncEvent; minutesLeft: number } | null
  /** The next timed event that has not started yet. */
  next: SyncEvent | null
  /** Timed events left today, not counting the one happening now. */
  remaining: number
}

/**
 * What is happening now, what comes next and how much is left of the day.
 *
 * A whole-day event has no place on a clock, so it is left out here; the day
 * list still shows it. An event counts as running until its end time, or for
 * `RUNNING_MINUTES` when only the start is known.
 */
export function nowLine(events: SyncEvent[], day: string, nowMinutes: number): NowLine {
  const timed = eventsForDay(events, day).filter((event) => event.time)
  let current: NowLine['current'] = null
  let next: SyncEvent | null = null
  let remaining = 0

  for (const event of timed) {
    const start = minutesOf(event.time)
    if (start === null) continue
    const end = minutesOf(event.endTime)
    const until = end === null ? start + RUNNING_MINUTES : end
    if (start <= nowMinutes && nowMinutes < until) {
      current = { event, minutesLeft: until - nowMinutes }
      continue
    }
    if (start > nowMinutes) {
      if (!next) next = event
      remaining += 1
    }
  }

  return { current, next, remaining }
}

/**
 * The now line in words: "Nu 14:32 · Matte till 15:00 · 28 min kvar · sedan
 * Handla 17:00". Composed here so the component only draws it, and so the
 * wording can be checked without a browser.
 */
export function nowLineText(line: NowLine, nowMinutes: number): string {
  const clock = `Nu ${clockLabel(nowMinutes)}`
  const parts: string[] = []

  if (line.current) {
    const { event, minutesLeft } = line.current
    const start = minutesOf(event.time) ?? nowMinutes
    const until = event.endTime ?? clockLabel(start + RUNNING_MINUTES)
    parts.push(`${clock} · ${event.title} till ${until} · ${durationLabel(minutesLeft)} kvar`)
  } else if (line.next) {
    const start = minutesOf(line.next.time) ?? nowMinutes
    parts.push(
      `${clock} · nästa ${line.next.title} ${line.next.time} · om ${durationLabel(start - nowMinutes)}`,
    )
  } else {
    parts.push(`${clock} · inget mer i dag`)
  }

  if (line.current && line.next) {
    parts.push(`sedan ${line.next.title} ${line.next.time}`)
  }
  if (line.remaining > 0) {
    parts.push(line.remaining === 1 ? '1 kvar i dag' : `${line.remaining} kvar i dag`)
  }
  return parts.join(' · ')
}

/* ---------- the week's load ---------- */

export type WeekLoad = {
  events: number
  openTasks: number
}

/**
 * How busy one week is: its events and how many of its tasks are still open.
 * The caller passes the week's start, so calendar weeks (Sunday first) and
 * task weeks (Monday first) both work.
 */
export function weekLoad(
  events: SyncEvent[],
  tasks: { day: string | null; done: boolean }[],
  weekStart: string,
): WeekLoad {
  const end = addDays(weekStart, 6)
  return {
    events: countInWeek(events, weekStart),
    openTasks: tasks.filter(
      (task) => task.day !== null && task.day >= weekStart && task.day <= end && !task.done,
    ).length,
  }
}

/** "inga händelser", "1 händelse", "4 händelser" — for the load line. */
export function eventCountLabel(count: number): string {
  if (count === 0) return 'inga händelser'
  return count === 1 ? '1 händelse' : `${count} händelser`
}

/** "inga uppgifter kvar", "1 uppgift kvar", "4 uppgifter kvar". */
export function taskCountLabel(count: number): string {
  if (count === 0) return 'inga uppgifter kvar'
  return count === 1 ? '1 uppgift kvar' : `${count} uppgifter kvar`
}

/* ---------- colours for events ---------- */

/** How many pastel tints the calendar draws events in. */
export const EVENT_TINT_COUNT = 5

/**
 * A stable tint for an event from its id. Used for older rows without a
 * category, so an event still has one colour in all three views.
 */
export function eventTint(id: string): number {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  }
  return hash % EVENT_TINT_COUNT
}

/**
 * The tint an event is drawn with: its chosen category when present, else the
 * stable hash so old events keep their colours.
 */
export function eventTintFor(event: Pick<SyncEvent, 'id' | 'color'>): number {
  if (isEventColor(event.color)) return EVENT_COLOR_TINT[event.color]
  return eventTint(event.id)
}

/**
 * True when an event occurrence has already ended: earlier days, whole-day
 * events today (which start at midnight), and timed events today whose end
 * has passed. Future days are never past. Mirrors the reference's line-through.
 */
export function isPastOn(
  event: SyncEvent,
  day: string,
  today: string,
  nowMinutes: number,
): boolean {
  if (day < today) return true
  if (day > today) return false
  const end = endDayOf(event)
  /* A multi-day event lasts until the end of its last day. */
  if (end) return end < today
  /* A whole-day event has no clock time, so it is current all day. */
  if (!event.time) return false
  const bounds = eventSpan(event)
  return bounds !== null && bounds.end <= nowMinutes
}
