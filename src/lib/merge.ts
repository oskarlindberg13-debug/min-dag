/**
 * The shared shape of a sync, and the rule that decides who wins when two
 * devices disagree. The same code runs in the browser and in the Worker, so a
 * pull and a push can never resolve the same conflict in different ways.
 */

import {
  DEFAULT_BOARD_GRID,
  MAX_BOARD_GRIDS,
  MAX_BOARD_ITEMS,
  isBoardGrid,
  readGrids,
  type BoardGrid,
  type BoardGridItem,
  type BoardItem,
} from './board'

export type SyncTask = {
  id: string
  text: string
  done: boolean
  /**
   * The local date the task is planned for, "YYYY-MM-DD", or null for the
   * undated pile. A date key rather than a timestamp, so "today" stays the same
   * day across midnight and across devices.
   */
  day: string | null
  /**
   * How the task comes back, or absent for a one-off. `day` is always the next
   * occurrence, so merging stays a plain "newest version wins" on one task.
   */
  repeat?: RepeatRule | null
  /**
   * The clock time the task is planned for, "HH:MM", or null/absent for a task
   * that only has a day. A task with a time is drawn in the calendar, at the
   * hour it was dropped on. Optional so states saved before scheduling still
   * load without a migration.
   */
  time?: string | null
  /** "HH:MM" when the scheduled task ends, or null when only the start is known. */
  endTime?: string | null
  /** When this task last changed, in ms since epoch. 0 means "from before timestamps". */
  updatedAt: number
}

/* Only the rule's shape is needed here. The rules themselves live in
   `days.ts`, which this file must not depend on: the Worker imports this
   module and should not pull in the date formatting for the UI. */
export type RepeatRule =
  | { kind: 'daily' }
  | { kind: 'weekdays' }
  | { kind: 'weekly'; weekday: number }

export function isRepeatRule(value: unknown): value is RepeatRule {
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

/**
 * The five event categories the reference calendar offers. Each maps to one
 * of the app's five pastel tints; `etc` is the neutral default.
 */
export type EventColor = 'etc' | 'personal' | 'business' | 'family' | 'holiday'

export const EVENT_COLORS: { id: EventColor; label: string; tint: number }[] = [
  { id: 'etc', label: 'Allmänt', tint: 0 },
  { id: 'personal', label: 'Personligt', tint: 1 },
  { id: 'business', label: 'Jobb', tint: 2 },
  { id: 'family', label: 'Familj', tint: 3 },
  { id: 'holiday', label: 'Ledighet', tint: 4 },
]

export const EVENT_COLOR_TINT: Record<EventColor, number> = {
  etc: 0,
  personal: 1,
  business: 2,
  family: 3,
  holiday: 4,
}

export function isEventColor(value: unknown): value is EventColor {
  return (
    value === 'etc' ||
    value === 'personal' ||
    value === 'business' ||
    value === 'family' ||
    value === 'holiday'
  )
}

/**
 * A saved link on the start page. Short on purpose: it is a shortcut, not a
 * read-later archive, so it keeps a title and one address.
 */
export type SyncBookmark = {
  id: string
  title: string
  /** Only http(s): a javascript: address in a chip would be a hole in the page. */
  url: string
  updatedAt: number
}

export function isBookmarkUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2000) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

/**
 * A habit is a name and nothing else. Its days live in `habitMarks`, keyed by
 * habit and date, so two devices can tick different days without one of them
 * overwriting the other.
 */
export type SyncHabit = {
  id: string
  name: string
  /**
   * Days a week to aim for, 1-7. Optional so habits saved before the target
   * existed still load; a missing target means all seven days.
   */
  target?: number
  /** Colour mark for the habit's row. Missing means cycle by position. */
  accent?: HabitAccent
  /** When the habit was created, renamed or changed. */
  updatedAt: number
}

/**
 * One day of one habit. `done: false` is a real edit ("I unticked it"), which
 * is why the timestamp lives on the day rather than only on the habit.
 */
export type HabitMark = {
  done: boolean
  at: number
}

/**
 * One thing in the calendar panel: a title, a day, and optionally a time and a
 * short note. It is deliberately not a task: an event is something that
 * happens, a task is something to do, and they are ticked off in different
 * ways. A day without a time sits at the top of the day as "hela dagen".
 */
export type SyncEvent = {
  id: string
  title: string
  /** The local date key, "YYYY-MM-DD". */
  day: string
  /** "HH:MM" in 24-hour local time, or null for the whole day. */
  time: string | null
  /** "HH:MM" when the event ends, or null when only the start is known. */
  endTime: string | null
  /**
   * How the event comes back, or absent for a one-off. `day` is always the next
   * occurrence, exactly like a repeating task, so the calendar keeps one row
   * per day and merging stays "newest version wins".
   */
  repeat?: RepeatRule | null
  /** One of the five reference categories, or absent on older rows. */
  color?: EventColor | null
  /**
   * The last day of a multi-day event, inclusive, "YYYY-MM-DD". Absent or
   * null for a single-day event; kept optional so older rooms still load.
   */
  endDay?: string | null
  note: string
  updatedAt: number
}

/** True for "HH:MM" with a real hour and minute. */
export function isEventTime(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  return Boolean(match)
}

/** `habitId:YYYY-MM-DD` — the key that makes one day of one habit addressable. */
export function habitMarkKey(habitId: string, day: string): string {
  return `${habitId}:${day}`
}

/** A date key, checked without importing `days.ts` (the Worker uses this file). */
export function isDayKey(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [, year, month, day] = match
  const date = new Date(Number(year), Number(month) - 1, Number(day))
  return (
    date.getFullYear() === Number(year) &&
    date.getMonth() === Number(month) - 1 &&
    date.getDate() === Number(day)
  )
}

/**
 * A named group of tasks, added in one tap. "Morgon" is coffee, breakfast and
 * the bag; "Städ" is the five things that always belong together. It is a
 * template, not a repeating task: it adds ordinary tasks you can then edit.
 */
export type SyncTemplate = {
  id: string
  name: string
  /** One task per line, in the order they should be added. */
  items: string[]
  updatedAt: number
}

export type SyncState = {
  tasks: SyncTask[]
  calendar: string | null
  /** When the calendar link last changed. null means it has never been set. */
  calendarUpdatedAt: number | null
  /**
   * One free-form note in the strip after the day's work. Not a task: it has no day and
   * no checkbox, and it is never shown in the week view. Empty string means
   * "cleared", which is why it needs its own timestamp.
   */
  note: string
  /** When the note last changed, so the newest text wins like any task. */
  noteAt: number
  /** Links in the strip after the day's work, newest first. */
  bookmarks: SyncBookmark[]
  /** When the bookmark order last changed, so adding on one device wins cleanly. */
  bookmarksAt: number
  /** Ids of removed bookmarks, so a removal travels instead of being undone. */
  bookmarksDeleted: Record<string, number>
  /** Habits in the third surface after the day's work. */
  habits: SyncHabit[]
  /** When the habit list last changed, so adding on one device wins cleanly. */
  habitsAt: number
  /** Ids of removed habits, so a removal travels instead of being undone. */
  habitsDeleted: Record<string, number>
  /** Every ticked (and unticked) day, keyed `habitId:YYYY-MM-DD`. */
  habitMarks: Record<string, HabitMark>
  /** The app's own calendar, replacing the old Google iframe. */
  events: SyncEvent[]
  /** Ids of removed events, so a removal travels instead of being undone. */
  eventsDeleted: Record<string, number>
  /** Task templates, shown as chips under the add field. */
  templates: SyncTemplate[]
  /** When the template list last changed, so the newest order wins cleanly. */
  templatesAt: number
  /** Ids of removed templates, so a removal travels instead of being undone. */
  templatesDeleted: Record<string, number>
  /**
   * One vision board: pictures, words and goal cards, free on a surface.
   * Optional so a room saved before the board existed still opens.
   */
  board?: BoardItem[]
  /**
   * When the board last changed. The whole board wins or loses together: a
   * drag, a new picture and a removal are all one change. Two devices editing
   * the board at the same moment therefore keep the newer copy, not both.
   */
  boardAt?: number
  /**
   * The chosen grid on the board: how many frames, and which part of the board
   * they cover. It follows the account with the board, so another device sees
   * the same frames. Optional for rooms saved before it existed.
   */
  grid?: BoardGrid
  /** When the grid last changed. The newest choice wins, like the board. */
  gridAt?: number
  /**
   * The grids on the board. Each has its own place and size, so several can
   * lie on one board at the same time. Optional: a room saved before this
   * field existed holds its one grid in `grid` and is read from there.
   */
  grids?: BoardGridItem[]
  /** When the grid list last changed. The newest list wins as a whole. */
  gridsAt?: number
  /** When the task order last changed, so dragging on one device wins cleanly. */
  orderAt: number
  /** Ids of deleted tasks, so a deletion travels instead of being resurrected. */
  deleted: Record<string, number>
}

export const MAX_TASKS = 500
/** Long enough for a paragraph, short enough that the sync body stays small. */
export const MAX_NOTE_LENGTH = 4000
export const MAX_BOOKMARKS = 60
export const MAX_BOOKMARK_TITLE = 120
export const MAX_BOOKMARK_URL = 2000
export const MAX_HABITS = 40
/* Long enough for a full sentence: the row wraps instead of cutting the name. */
export const MAX_HABIT_NAME = 120
/* The 21st.dev template's five accents, kept as our own calm tones. */
export const HABIT_ACCENTS = ['sky', 'violet', 'amber', 'emerald', 'rose'] as const
export type HabitAccent = (typeof HABIT_ACCENTS)[number]
export const HABIT_TARGET_MIN = 1
export const HABIT_TARGET_MAX = 7

export function isHabitAccent(value: unknown): value is HabitAccent {
  return typeof value === 'string' && (HABIT_ACCENTS as readonly string[]).includes(value)
}

/** A weekly goal in whole days, 1 to 7. */
export function isHabitTarget(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= HABIT_TARGET_MIN &&
    value <= HABIT_TARGET_MAX
  )
}
export const MAX_EVENTS = 1000
export const MAX_EVENT_TITLE = 120
export const MAX_EVENT_NOTE = 500
export const MAX_TEMPLATES = 20
export const MAX_TEMPLATE_NAME = 40
export const MAX_TEMPLATE_ITEMS = 20
/** One item is a task text, so it shares the task limit. */
export const MAX_TEMPLATE_ITEM = 280
/** Old day marks are dropped, so the state cannot grow forever. */
const HABIT_MARK_TTL_MS = 400 * 24 * 60 * 60 * 1000
const MAX_TOMBSTONES = 400
const TOMBSTONE_TTL_MS = 120 * 24 * 60 * 60 * 1000

export function emptyState(): SyncState {
  return {
    tasks: [],
    calendar: null,
    calendarUpdatedAt: null,
    note: '',
    noteAt: 0,
    bookmarks: [],
    bookmarksAt: 0,
    bookmarksDeleted: {},
    habits: [],
    habitsAt: 0,
    habitsDeleted: {},
    habitMarks: {},
    events: [],
    eventsDeleted: {},
    templates: [],
    templatesAt: 0,
    templatesDeleted: {},
    board: [],
    boardAt: 0,
    grid: { ...DEFAULT_BOARD_GRID },
    gridAt: 0,
    grids: [],
    gridsAt: 0,
    orderAt: 0,
    deleted: {},
  }
}

/**
 * Fill in fields that a room saved by an older version does not have. Every
 * reader of a state calls this, so a missing note is an empty note rather than
 * an undefined that spreads into the UI.
 */
export function normalizeState(state: SyncState): SyncState {
  const hasNote = typeof state.note === 'string' && typeof state.noteAt === 'number'
  const hasBookmarks = Array.isArray(state.bookmarks) && typeof state.bookmarksAt === 'number'
  const hasHabits = Array.isArray(state.habits) && typeof state.habitsAt === 'number'
  const hasEvents = Array.isArray(state.events)
  /* Events saved before an end time or a repeat rule existed carry neither
     field at all, so the state is rebuilt once to give them the empty value. */
  const eventsAreCurrent = hasEvents && state.events.every(
    (event) =>
      (event.endTime === null || typeof event.endTime === 'string') &&
      (event.repeat === undefined || event.repeat === null || isRepeatRule(event.repeat)) &&
      (event.color === undefined || event.color === null || isEventColor(event.color)) &&
      (event.endDay === undefined ||
        event.endDay === null ||
        (isDayKey(event.endDay) && event.endDay >= event.day)),
  )
  const hasTemplates = Array.isArray(state.templates)
  const hasBoard = Array.isArray(state.board) && typeof state.boardAt === 'number'
  const hasGrid = isBoardGrid(state.grid) && typeof state.gridAt === 'number'
  const hasGrids = Array.isArray(state.grids) && typeof state.gridsAt === 'number'
  if (
    hasNote &&
    hasBookmarks &&
    hasHabits &&
    eventsAreCurrent &&
    hasTemplates &&
    hasBoard &&
    hasGrid &&
    hasGrids
  ) {
    return state
  }
  return {
    ...state,
    note: typeof state.note === 'string' ? state.note.slice(0, MAX_NOTE_LENGTH) : '',
    noteAt: typeof state.noteAt === 'number' && Number.isFinite(state.noteAt) ? state.noteAt : 0,
    bookmarks: Array.isArray(state.bookmarks) ? state.bookmarks : [],
    bookmarksAt:
      typeof state.bookmarksAt === 'number' && Number.isFinite(state.bookmarksAt)
        ? state.bookmarksAt
        : 0,
    bookmarksDeleted:
      state.bookmarksDeleted && typeof state.bookmarksDeleted === 'object'
        ? state.bookmarksDeleted
        : {},
    habits: Array.isArray(state.habits) ? state.habits : [],
    habitsAt:
      typeof state.habitsAt === 'number' && Number.isFinite(state.habitsAt) ? state.habitsAt : 0,
    habitsDeleted:
      state.habitsDeleted && typeof state.habitsDeleted === 'object'
        ? state.habitsDeleted
        : {},
    habitMarks:
      state.habitMarks && typeof state.habitMarks === 'object' ? state.habitMarks : {},
    events: Array.isArray(state.events)
      ? state.events.map((event) => ({
          ...event,
          endTime: typeof event.endTime === 'string' ? event.endTime : null,
          repeat: isRepeatRule(event.repeat) ? event.repeat : null,
          color: isEventColor(event.color) ? event.color : null,
          endDay:
            isDayKey(event.endDay) && event.endDay > event.day ? event.endDay : null,
        }))
      : [],
    eventsDeleted:
      state.eventsDeleted && typeof state.eventsDeleted === 'object'
        ? state.eventsDeleted
        : {},
    templates: Array.isArray(state.templates) ? state.templates : [],
    templatesAt:
      typeof state.templatesAt === 'number' && Number.isFinite(state.templatesAt)
        ? state.templatesAt
        : 0,
    board: Array.isArray(state.board) ? state.board : [],
    boardAt:
      typeof state.boardAt === 'number' && Number.isFinite(state.boardAt) ? state.boardAt : 0,
    grid: isBoardGrid(state.grid) ? state.grid : { ...DEFAULT_BOARD_GRID },
    gridAt:
      typeof state.gridAt === 'number' && Number.isFinite(state.gridAt) ? state.gridAt : 0,
    /* An old room has no list: its one grid becomes the first one, with the
       same frames. A room that never had a grid gets none. */
    grids: readGrids(state.grids, state.grid),
    gridsAt:
      typeof state.gridsAt === 'number' && Number.isFinite(state.gridsAt) ? state.gridsAt : 0,
    templatesDeleted:
      state.templatesDeleted && typeof state.templatesDeleted === 'object'
        ? state.templatesDeleted
        : {},
  }
}

/** Drop old deletions so the record cannot grow forever. */
export function pruneDeleted(
  deleted: Record<string, number>,
  now = Date.now(),
): Record<string, number> {
  const entries = Object.entries(deleted)
    .filter(([, at]) => typeof at === 'number' && now - at < TOMBSTONE_TTL_MS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_TOMBSTONES)
  return Object.fromEntries(entries)
}

/**
 * Keep only the marks that still matter. A tick older than the window is a day
 * nobody will look at again, but an *untick* must outlive the window too, or an
 * old device could bring a ticked day back.
 */
export function pruneHabitMarks(
  marks: Record<string, HabitMark>,
  now = Date.now(),
): Record<string, HabitMark> {
  const kept: Record<string, HabitMark> = {}
  for (const [key, mark] of Object.entries(marks)) {
    if (!mark || typeof mark.at !== 'number') continue
    if (mark.done && now - mark.at > HABIT_MARK_TTL_MS) continue
    kept[key.slice(0, 120)] = mark
  }
  return kept
}

function orderOf(state: SyncState, ids: string[]): string[] {
  const seen = new Set(ids)
  return state.tasks.filter((task) => seen.has(task.id)).map((task) => task.id)
}

/**
 * Merge two copies of the same list without losing anything.
 *
 * - A task that exists on both sides keeps the version that changed last.
 * - A task that exists on one side only is kept, unless it was deleted after it
 *   was last changed.
 * - The order comes from the side that reordered most recently; tasks the other
 *   side alone knows about are appended in their own order.
 */
export function mergeStates(a: SyncState, b: SyncState): SyncState {
  const byId = new Map<string, SyncTask>()
  for (const task of a.tasks) byId.set(task.id, task)
  for (const task of b.tasks) {
    const current = byId.get(task.id)
    if (!current || task.updatedAt >= current.updatedAt) byId.set(task.id, task)
  }

  const deleted: Record<string, number> = { ...a.deleted }
  for (const [id, at] of Object.entries(b.deleted)) {
    deleted[id] = Math.max(deleted[id] ?? 0, at)
  }
  for (const [id, at] of Object.entries(deleted)) {
    const task = byId.get(id)
    if (task && task.updatedAt <= at) byId.delete(id)
  }

  const newer = b.orderAt >= a.orderAt ? b : a
  const older = newer === a ? b : a
  const order: string[] = []
  for (const id of orderOf(newer, [...byId.keys()])) order.push(id)
  for (const task of older.tasks) {
    if (byId.has(task.id) && !order.includes(task.id)) order.push(task.id)
  }

  const tasks = order.map((id) => byId.get(id) as SyncTask).slice(0, MAX_TASKS)

  const calendar =
    (b.calendarUpdatedAt ?? 0) >= (a.calendarUpdatedAt ?? 0) ? b.calendar : a.calendar
  const calendarUpdatedAt =
    (b.calendarUpdatedAt ?? 0) >= (a.calendarUpdatedAt ?? 0)
      ? b.calendarUpdatedAt
      : a.calendarUpdatedAt

  /* Same rule as the calendar: the last writer wins, and a cleared note is a
     real edit with a newer timestamp, not a missing value. */
  const newerNote = (b.noteAt ?? 0) >= (a.noteAt ?? 0) ? b : a

  /* Bookmarks merge like tasks: one row per id, the newer version wins, and a
     removal with a later timestamp removes it for good. */
  const bookmarksById = new Map<string, SyncBookmark>()
  for (const mark of a.bookmarks ?? []) bookmarksById.set(mark.id, mark)
  for (const mark of b.bookmarks ?? []) {
    const current = bookmarksById.get(mark.id)
    if (!current || mark.updatedAt >= current.updatedAt) bookmarksById.set(mark.id, mark)
  }

  const bookmarksDeleted: Record<string, number> = { ...(a.bookmarksDeleted ?? {}) }
  for (const [id, at] of Object.entries(b.bookmarksDeleted ?? {})) {
    bookmarksDeleted[id] = Math.max(bookmarksDeleted[id] ?? 0, at)
  }
  for (const [id, at] of Object.entries(bookmarksDeleted)) {
    const mark = bookmarksById.get(id)
    if (mark && mark.updatedAt <= at) bookmarksById.delete(id)
  }

  /* Habits merge like bookmarks: one row per id, the newer name wins, and a
     removal with a later timestamp removes the habit and its days for good. */
  const habitsById = new Map<string, SyncHabit>()
  for (const habit of a.habits ?? []) habitsById.set(habit.id, habit)
  for (const habit of b.habits ?? []) {
    const current = habitsById.get(habit.id)
    if (!current || habit.updatedAt >= current.updatedAt) habitsById.set(habit.id, habit)
  }

  const habitsDeleted: Record<string, number> = { ...(a.habitsDeleted ?? {}) }
  for (const [id, at] of Object.entries(b.habitsDeleted ?? {})) {
    habitsDeleted[id] = Math.max(habitsDeleted[id] ?? 0, at)
  }
  for (const [id, at] of Object.entries(habitsDeleted)) {
    const habit = habitsById.get(id)
    if (habit && habit.updatedAt <= at) habitsById.delete(id)
  }

  const newerHabits = (b.habitsAt ?? 0) >= (a.habitsAt ?? 0) ? b : a
  const olderHabits = newerHabits === a ? b : a
  const habitOrder: string[] = []
  for (const habit of newerHabits.habits ?? []) {
    if (habitsById.has(habit.id)) habitOrder.push(habit.id)
  }
  for (const habit of olderHabits.habits ?? []) {
    if (habitsById.has(habit.id) && !habitOrder.includes(habit.id)) habitOrder.push(habit.id)
  }
  const habits = habitOrder
    .map((id) => habitsById.get(id) as SyncHabit)
    .slice(0, MAX_HABITS)

  /* A day is independent of the habit's own row: two devices ticking different
     days must both survive. A day whose habit is gone is dropped with it. */
  const habitMarks: Record<string, HabitMark> = {}
  for (const [key, mark] of Object.entries({ ...(a.habitMarks ?? {}), ...(b.habitMarks ?? {}) })) {
    const fromA = (a.habitMarks ?? {})[key]
    const fromB = (b.habitMarks ?? {})[key]
    const newer = fromA && fromB ? (fromB.at >= fromA.at ? fromB : fromA) : (fromB ?? fromA)
    if (!newer) continue
    const habitId = key.slice(0, key.lastIndexOf(':'))
    if (!habitsById.has(habitId)) continue
    habitMarks[key] = { done: Boolean(newer.done), at: newer.at }
  }
  const prunedMarks = pruneHabitMarks(habitMarks)

  /* Events merge one row per id, newest version wins, and a removal with a
     later timestamp removes it for good. Order is by day then time at render
     time, so there is no order to merge here. */
  const eventsById = new Map<string, SyncEvent>()
  for (const event of a.events ?? []) eventsById.set(event.id, event)
  for (const event of b.events ?? []) {
    const current = eventsById.get(event.id)
    if (!current || event.updatedAt >= current.updatedAt) eventsById.set(event.id, event)
  }

  const eventsDeleted: Record<string, number> = { ...(a.eventsDeleted ?? {}) }
  for (const [id, at] of Object.entries(b.eventsDeleted ?? {})) {
    eventsDeleted[id] = Math.max(eventsDeleted[id] ?? 0, at)
  }
  for (const [id, at] of Object.entries(eventsDeleted)) {
    const event = eventsById.get(id)
    if (event && event.updatedAt <= at) eventsById.delete(id)
  }

  const events = [...eventsById.values()]
    .sort((x, y) => (x.day === y.day ? (x.time ?? '').localeCompare(y.time ?? '') : x.day.localeCompare(y.day)))
    .slice(0, MAX_EVENTS)

  /* Templates merge like bookmarks: one row per id, the newer version wins,
     and a row removed with a later timestamp stays removed. */
  const templatesById = new Map<string, SyncTemplate>()
  for (const template of a.templates ?? []) templatesById.set(template.id, template)
  for (const template of b.templates ?? []) {
    const current = templatesById.get(template.id)
    if (!current || template.updatedAt >= current.updatedAt) {
      templatesById.set(template.id, template)
    }
  }

  const templatesDeleted: Record<string, number> = { ...(a.templatesDeleted ?? {}) }
  for (const [id, at] of Object.entries(b.templatesDeleted ?? {})) {
    templatesDeleted[id] = Math.max(templatesDeleted[id] ?? 0, at)
  }
  for (const [id, at] of Object.entries(templatesDeleted)) {
    const template = templatesById.get(id)
    if (template && template.updatedAt <= at) templatesById.delete(id)
  }

  /* Unlike tasks there is nothing to drag: the order only changes when a chip
     is added or removed. So the copy that has been around longest keeps its
     order, and a push that carries only a new template appends it at the end
     instead of pulling it to the front. */
  const newerTemplates = (b.templatesAt ?? 0) >= (a.templatesAt ?? 0) ? b : a
  const olderTemplates = newerTemplates === a ? b : a
  const templateOrder: string[] = []
  for (const template of olderTemplates.templates ?? []) {
    if (templatesById.has(template.id)) templateOrder.push(template.id)
  }
  for (const template of newerTemplates.templates ?? []) {
    if (templatesById.has(template.id) && !templateOrder.includes(template.id)) {
      templateOrder.push(template.id)
    }
  }
  const templates = templateOrder
    .map((id) => templatesById.get(id) as SyncTemplate)
    .slice(0, MAX_TEMPLATES)

  const newerBoard = (b.boardAt ?? 0) >= (a.boardAt ?? 0) ? b : a
  const board = (newerBoard.board ?? []).slice(0, MAX_BOARD_ITEMS)

  const newerGrid = (b.gridAt ?? 0) >= (a.gridAt ?? 0) ? b : a
  const grid = isBoardGrid(newerGrid.grid) ? { ...newerGrid.grid } : { ...DEFAULT_BOARD_GRID }

  /* Grids merge as one list: the newer list wins whole, so a grid moved on one
     device is not half-merged with another. A push that carries no grids
     leaves the list as it is, so an empty list only wins when it is newer. */
  const gridAgeA = a.gridsAt ?? 0
  const gridAgeB = b.gridsAt ?? 0
  const gridsOfA = readGrids(a.grids, a.grid)
  const gridsOfB = readGrids(b.grids, b.grid)
  let grids: BoardGridItem[]
  if (gridAgeA !== gridAgeB) {
    grids = gridAgeA > gridAgeB ? gridsOfA : gridsOfB
  } else if (gridsOfA.length === 0 || gridsOfB.length === 0) {
    /* The same age: a list is never emptied by a push, so keep the full one. */
    grids = gridsOfA.length > 0 ? gridsOfA : gridsOfB
  } else {
    grids = gridsOfB
  }
  grids = grids.slice(0, MAX_BOARD_GRIDS)

  const newerMarks = (b.bookmarksAt ?? 0) >= (a.bookmarksAt ?? 0) ? b : a
  const olderMarks = newerMarks === a ? b : a
  const bookmarkOrder: string[] = []
  for (const mark of newerMarks.bookmarks ?? []) {
    if (bookmarksById.has(mark.id)) bookmarkOrder.push(mark.id)
  }
  for (const mark of olderMarks.bookmarks ?? []) {
    if (bookmarksById.has(mark.id) && !bookmarkOrder.includes(mark.id)) {
      bookmarkOrder.push(mark.id)
    }
  }
  const bookmarks = bookmarkOrder
    .map((id) => bookmarksById.get(id) as SyncBookmark)
    .slice(0, MAX_BOOKMARKS)

  return {
    tasks,
    calendar,
    calendarUpdatedAt,
    note: (newerNote.note ?? '').slice(0, MAX_NOTE_LENGTH),
    noteAt: Math.max(a.noteAt ?? 0, b.noteAt ?? 0),
    bookmarks,
    bookmarksAt: Math.max(a.bookmarksAt ?? 0, b.bookmarksAt ?? 0),
    bookmarksDeleted: pruneDeleted(bookmarksDeleted),
    habits,
    habitsAt: Math.max(a.habitsAt ?? 0, b.habitsAt ?? 0),
    habitsDeleted: pruneDeleted(habitsDeleted),
    habitMarks: prunedMarks,
    events,
    eventsDeleted: pruneDeleted(eventsDeleted),
    templates,
    templatesAt: Math.max(a.templatesAt ?? 0, b.templatesAt ?? 0),
    templatesDeleted: pruneDeleted(templatesDeleted),
    board,
    boardAt: Math.max(a.boardAt ?? 0, b.boardAt ?? 0),
    grid,
    gridAt: Math.max(a.gridAt ?? 0, b.gridAt ?? 0),
    grids,
    gridsAt: Math.max(gridAgeA, gridAgeB),
    orderAt: Math.max(a.orderAt, b.orderAt),
    deleted: pruneDeleted(deleted),
  }
}

/**
 * Only what changed since the server's copy was last seen.
 *
 * The whole list used to be pushed on every keystroke. With 500 long tasks that
 * body passes a megabyte, and the Worker refuses it, so the save loop retried
 * forever and the list stopped syncing without explanation. Sending the tasks
 * the server is missing (or has an older version of) keeps the body small, and
 * the merge on the server makes a partial copy safe.
 *
 * `orderAt` and `calendar` are included only when they changed, and tombstones
 * always travel, because a deletion is tiny and must never be lost.
 */
export function deltaState(local: SyncState, remote: SyncState | null): SyncState {
  if (!remote) return local
  const known = new Map(remote.tasks.map((task) => [task.id, task]))
  const tasks = local.tasks.filter((task) => {
    const other = known.get(task.id)
    return !other || JSON.stringify(task) !== JSON.stringify(other)
  })
  /* The note travels only when it changed, and `noteAt: 0` means "unchanged",
     so a push that does not touch the note cannot overwrite a newer one. */
  const noteChanged = (local.noteAt ?? 0) !== (remote.noteAt ?? 0)
  /* The board travels as a whole, and only when it changed. A drag costs one
     body, and a push that does not touch the board cannot overwrite it. */
  const boardChanged = (local.boardAt ?? 0) !== (remote.boardAt ?? 0)
  /* The grid is small, and it travels only when the choice changed, so a drag
     does not rewrite the frames on another device. */
  const gridChanged = (local.gridAt ?? 0) !== (remote.gridAt ?? 0)
  /* The list of grids is small and travels only when it changed, so a push
     that does not touch a grid never rewrites the frames on another device. */
  const gridsChanged = (local.gridsAt ?? 0) !== (remote.gridsAt ?? 0)

  /* Only rows the server does not have, or has an older copy of, travel. A
     removal always travels, because a tombstone is tiny and must never be
     lost. */
  const knownMarks = new Map((remote.bookmarks ?? []).map((mark) => [mark.id, mark]))
  const bookmarks = (local.bookmarks ?? []).filter((mark) => {
    const other = knownMarks.get(mark.id)
    return !other || other.updatedAt !== mark.updatedAt
  })

  /* Habits travel row by row, and every day mark that differs travels: a day
     is small, and it is the only way an untick can reach the other device. */
  const knownHabits = new Map((remote.habits ?? []).map((habit) => [habit.id, habit]))
  const habits = (local.habits ?? []).filter((habit) => {
    const other = knownHabits.get(habit.id)
    return !other || other.updatedAt !== habit.updatedAt
  })

  const habitMarks: Record<string, HabitMark> = {}
  for (const [key, mark] of Object.entries(local.habitMarks ?? {})) {
    const other = (remote.habitMarks ?? {})[key]
    if (!other || other.at !== mark.at || other.done !== mark.done) habitMarks[key] = mark
  }

  const knownEvents = new Map((remote.events ?? []).map((event) => [event.id, event]))
  const events = (local.events ?? []).filter((event) => {
    const other = knownEvents.get(event.id)
    return !other || other.updatedAt !== event.updatedAt
  })

  const knownTemplates = new Map((remote.templates ?? []).map((template) => [template.id, template]))
  const templates = (local.templates ?? []).filter((template) => {
    const other = knownTemplates.get(template.id)
    return !other || other.updatedAt !== template.updatedAt
  })

  return {
    tasks,
    calendar: local.calendarUpdatedAt !== remote.calendarUpdatedAt ? local.calendar : null,
    calendarUpdatedAt:
      local.calendarUpdatedAt !== remote.calendarUpdatedAt ? local.calendarUpdatedAt : null,
    note: noteChanged ? local.note : '',
    noteAt: noteChanged ? local.noteAt : 0,
    bookmarks,
    bookmarksAt: (local.bookmarksAt ?? 0) !== (remote.bookmarksAt ?? 0) ? local.bookmarksAt : 0,
    bookmarksDeleted: local.bookmarksDeleted ?? {},
    habits,
    habitsAt: (local.habitsAt ?? 0) !== (remote.habitsAt ?? 0) ? local.habitsAt : 0,
    habitsDeleted: local.habitsDeleted ?? {},
    habitMarks,
    events,
    eventsDeleted: local.eventsDeleted ?? {},
    templates,
    templatesAt:
      (local.templatesAt ?? 0) !== (remote.templatesAt ?? 0) ? local.templatesAt : 0,
    templatesDeleted: local.templatesDeleted ?? {},
    board: boardChanged ? local.board ?? [] : [],
    boardAt: boardChanged ? local.boardAt ?? 0 : 0,
    grid: gridChanged && isBoardGrid(local.grid) ? local.grid : { ...DEFAULT_BOARD_GRID },
    gridAt: gridChanged ? local.gridAt ?? 0 : 0,
    grids: gridsChanged ? readGrids(local.grids, local.grid).slice(0, MAX_BOARD_GRIDS) : [],
    gridsAt: gridsChanged ? local.gridsAt ?? 0 : 0,
    orderAt: local.orderAt !== remote.orderAt ? local.orderAt : 0,
    deleted: local.deleted,
  }
}

export function signature(state: SyncState): string {
  return JSON.stringify(state)
}
