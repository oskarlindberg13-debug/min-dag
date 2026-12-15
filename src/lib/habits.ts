/**
 * The small arithmetic behind the habit surface: which seven days to show and
 * how long the current streak is.
 *
 * Days are date keys ("ÅÅÅÅ-MM-DD") from `days.ts`, never timestamps, so the
 * same seven days are shown on both devices and a streak does not break at
 * midnight in another time zone.
 */

import { addDays, dayKey, parseDayKey, startOfWeek, weekDays, weekLabel } from './days'
import {
  HABIT_ACCENTS,
  habitMarkKey,
  isHabitAccent,
  type HabitAccent,
  type HabitMark,
  type SyncHabit,
} from './merge'

/** The seven days ending today, oldest first — the dots under each habit. */
export function recentDays(todayKey: string, count = 7): string[] {
  const days: string[] = []
  for (let offset = count - 1; offset >= 0; offset -= 1) days.push(addDays(todayKey, -offset))
  return days
}

export function isHabitDone(
  marks: Record<string, HabitMark>,
  habitId: string,
  day: string,
): boolean {
  return Boolean(marks[habitMarkKey(habitId, day)]?.done)
}

/**
 * How many days in a row the habit was done, counting back from today.
 *
 * Today does not have to be ticked yet: the streak from yesterday still counts
 * in the morning, which is when a start page is actually opened. The moment
 * both today and yesterday are empty the streak is 0.
 */
export function habitStreak(
  marks: Record<string, HabitMark>,
  habitId: string,
  todayKey: string,
  limit = 400,
): number {
  let day = todayKey
  if (!isHabitDone(marks, habitId, day)) day = addDays(day, -1)
  let streak = 0
  while (streak < limit && isHabitDone(marks, habitId, day)) {
    streak += 1
    day = addDays(day, -1)
  }
  return streak
}

/**
 * How many of the shown days are done, for the week progress under a habit.
 * The days come from `recentDays`, so the number always matches the seven
 * squares above it.
 */
export function weekProgress(
  marks: Record<string, HabitMark>,
  habitId: string,
  days: string[],
): number {
  return days.reduce((count, day) => count + (isHabitDone(marks, habitId, day) ? 1 : 0), 0)
}

/** "4 dagar i rad", "1 dag i rad", or nothing when the streak is 0. */
export function streakLabel(streak: number): string {
  if (streak <= 0) return ''
  return streak === 1 ? '1 dag i rad' : `${streak} dagar i rad`
}

/**
 * A short label for a day dot: the weekday letter. Kept here rather than in the
 * component so the same letters are used in tests.
 */
const DAY_LETTERS = ['M', 'T', 'O', 'T', 'F', 'L', 'S']

export function dayLetter(key: string): string {
  const [year, month, day] = key.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  // getDay() is Sunday-first; the letters above are Monday-first.
  return DAY_LETTERS[(date.getDay() + 6) % 7] ?? ''
}

/** Today's key, for callers that do not already have it. */
export function todayKey(): string {
  return dayKey(new Date())
}

/* ---------- the template's week: Monday to Sunday ---------- */

const DAY_HEADERS = ['Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör', 'Sön']

/** A three-letter weekday for the habit table header, e.g. "Mån". */
export function weekdayHeader(key: string): string {
  const date = parseDayKey(key)
  if (!date) return ''
  return DAY_HEADERS[(date.getDay() + 6) % 7] ?? ''
}

export type HabitWeekDay = {
  key: string
  header: string
  isToday: boolean
}

export type HabitWeek = {
  weekStart: string
  label: string
  days: HabitWeekDay[]
}

/**
 * The real calendar week around today, Monday first, with today marked.
 * The template shows a fixed Monday-Sunday week; Min dag uses the week that
 * contains the real date and labels it with `weekLabel`, so no date is faked.
 */
export function habitWeek(todayKey: string): HabitWeek {
  const weekStart = startOfWeek(todayKey)
  const days = weekDays(weekStart, todayKey).map((day) => ({
    key: day.key,
    header: weekdayHeader(day.key),
    isToday: day.isToday,
  }))
  return { weekStart, label: weekLabel(weekStart), days }
}

/** A habit's weekly goal, clamped to 1..dayCount. Missing means every day. */
export function habitTarget(habit: { target?: number }, dayCount = 7): number {
  const target = habit.target
  if (typeof target !== 'number' || !Number.isInteger(target)) return dayCount
  return Math.max(1, Math.min(dayCount, target))
}

/** The habit's stored accent, or the template's cycle when it has none. */
export function habitAccent(habit: { accent?: unknown }, index: number): HabitAccent {
  if (isHabitAccent(habit.accent)) return habit.accent
  return HABIT_ACCENTS[index % HABIT_ACCENTS.length] ?? 'sky'
}

/** How full a habit's target bar is, with the template's round and cap. */
export function habitProgressPercent(done: number, target: number): number {
  if (target <= 0) return 0
  return Math.min(100, Math.round((done / target) * 100))
}

export type HabitWeekStats = {
  totalDone: number
  totalCells: number
  percent: number
  onTarget: number
  habitCount: number
}

/**
 * The summary strip's three numbers: every check-in of the week, how many
 * habits reached their own target, and the rounded week completion.
 */
export function habitWeekStats(
  habits: SyncHabit[],
  marks: Record<string, HabitMark>,
  dayKeys: string[],
): HabitWeekStats {
  const totalCells = habits.length * dayKeys.length
  let totalDone = 0
  let onTarget = 0
  for (const habit of habits) {
    const done = weekProgress(marks, habit.id, dayKeys)
    totalDone += done
    if (done >= habitTarget(habit, dayKeys.length)) onTarget += 1
  }
  return {
    totalDone,
    totalCells,
    percent: totalCells === 0 ? 0 : Math.round((totalDone / totalCells) * 100),
    onTarget,
    habitCount: habits.length,
  }
}

