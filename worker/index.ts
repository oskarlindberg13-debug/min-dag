import { planRoute, type PlanEnv } from './plan'
import {
  authConfigured,
  currentAccount,
  devSignIn,
  finishGoogle,
  signOut,
  startGoogle,
  type AuthEnv,
} from './auth'
import { ensureSchema } from './db'
import {
  MAX_BOOKMARK_TITLE,
  MAX_BOOKMARK_URL,
  MAX_BOOKMARKS,
  MAX_EVENTS,
  MAX_EVENT_NOTE,
  MAX_EVENT_TITLE,
  MAX_HABITS,
  MAX_HABIT_NAME,
  MAX_NOTE_LENGTH,
  MAX_TASKS,
  MAX_TEMPLATES,
  MAX_TEMPLATE_ITEMS,
  MAX_TEMPLATE_ITEM,
  MAX_TEMPLATE_NAME,
  isBookmarkUrl,
  isHabitAccent,
  isHabitTarget,
  pruneHabitMarks,
  isDayKey as isRealDayKey,
  isEventColor,
  isEventTime,
  type HabitMark,
  type SyncBookmark,
  type SyncEvent,
  type SyncHabit,
  type SyncTemplate,
  isRepeatRule,
  mergeStates,
  pruneDeleted,
  type RepeatRule,
  type SyncState,
  type SyncTask,
} from '../src/lib/merge'
import {
  DEFAULT_BOARD_GRID,
  MAX_BOARD_GRIDS,
  MAX_BOARD_ITEMS,
  MAX_BOARD_IMAGE_TOTAL,
  boardImageChars,
  isBoardGrid,
  isBoardGridItem,
  isBoardItem,
  readGrids,
  settleBoardGrids,
  type BoardGridItem,
  type BoardItem,
} from '../src/lib/board'

/* One stored room: the merged list plus the optional lock. */
type StoredState = SyncState

type PinRecord = { salt: string; hash: string; iterations: number }

type RoomRecord = {
  state: StoredState
  pin: PinRecord | null
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 6
const CODE_PATTERN = /^[A-Z0-9]{6}$/
/* The app caps the list at 500 tasks of 280 characters plus 400 tombstones,
   which reaches about 325 kB of UTF-8. The old 160 kB limit made the largest
   legal list impossible to save: every push answered 400 and sync died
   silently. The limit now sits above the worst case with room to spare, and
   still refuses anything clearly abusive. */
const MAX_BODY_BYTES = 1_000_000
const MIN_PIN_LENGTH = 6
const MAX_PIN_LENGTH = 64
const PBKDF2_ITERATIONS = 60_000
const ROOM_IDLE_DAYS = 180

/* Headers that apply to every response, page and API alike. */
const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': [
    "default-src 'self'",
    /* Cloudflare's own analytics beacon is injected into the page by the
       platform. Allowing it keeps the console free of a blocked script; no
       other outside script is allowed. */
    "script-src 'self' https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self' https://cloudflareinsights.com",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=63072000',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'x-robots-tag': 'noindex, nofollow',
}

const json = (body: unknown, status = 200, extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  })

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

/* ---------- rate limiting (best effort, counters live in the isolate) ---------- */

type Counter = { count: number; resetAt: number }

const LOOKUP_FAILURES = new Map<string, Counter>()
const CREATE_COUNTS = new Map<string, Counter>()

const LOOKUP_LIMIT = 12
const LOOKUP_WINDOW_MS = 10 * 60 * 1000
const CREATE_LIMIT = 6
const CREATE_WINDOW_MS = 60 * 60 * 1000

function clientKey(request: Request): string {
  return request.headers.get('cf-connecting-ip') ?? 'unknown'
}

function prune(map: Map<string, Counter>, now: number) {
  if (map.size < 5000) return
  for (const [key, entry] of map) {
    if (now > entry.resetAt) map.delete(key)
  }
}

function overLimit(map: Map<string, Counter>, key: string, limit: number): boolean {
  const entry = map.get(key)
  if (!entry) return false
  if (Date.now() > entry.resetAt) {
    map.delete(key)
    return false
  }
  return entry.count >= limit
}

function count(map: Map<string, Counter>, key: string, windowMs: number) {
  const now = Date.now()
  prune(map, now)
  const entry = map.get(key)
  if (!entry || now > entry.resetAt) {
    map.set(key, { count: 1, resetAt: now + windowMs })
    return
  }
  entry.count += 1
}

/* ---------- validation ---------- */

function makeCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH)
  crypto.getRandomValues(bytes)
  let code = ''
  for (const byte of bytes) code += ALPHABET[byte % ALPHABET.length]
  return code
}

function cleanTimestamp(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  if (value < 0 || value > 9e15) return null
  return Math.floor(value)
}

/**
 * A day is either absent (null) or a real calendar date "YYYY-MM-DD". The date
 * is checked against the calendar, not just the shape, so 2026-02-31 cannot
 * reach a room and break the week view on every device at once.
 */
function isDayKey(value: unknown): value is string | null | undefined {
  if (value === undefined || value === null) return true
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
 * Validate a state that a device wants to store. Anything unknown is rejected
 * rather than guessed at, so a broken client can never wipe a room.
 */
function cleanState(value: unknown): StoredState | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>

  if (candidate.calendar !== null && typeof candidate.calendar !== 'string') return null
  let calendar: string | null = null
  if (typeof candidate.calendar === 'string') {
    if (!candidate.calendar.startsWith('https://')) return null
    try {
      const host = new URL(candidate.calendar).hostname.toLowerCase()
      if (host !== 'calendar.google.com' && !host.endsWith('.calendar.google.com')) {
        return null
      }
    } catch {
      return null
    }
    calendar = candidate.calendar
  }

  if (!Array.isArray(candidate.tasks) || candidate.tasks.length > MAX_TASKS) return null
  const tasks: SyncTask[] = []
  let skipped = 0
  for (const raw of candidate.tasks) {
    if (!raw || typeof raw !== 'object') {
      skipped += 1
      continue
    }
    const task = raw as {
      id?: unknown
      text?: unknown
      done?: unknown
      day?: unknown
      repeat?: unknown
      time?: unknown
      endTime?: unknown
      updatedAt?: unknown
    }
    /* One unreadable task must not make the whole list unsavable: the other
       device would keep retrying the same rejected body and never save again.
       Skip it here and count it, so the answer can say so. */
    if (typeof task.id !== 'string' || task.id.length === 0 || task.id.length > 100) {
      skipped += 1
      continue
    }
    if (typeof task.text !== 'string' || task.text.length === 0) {
      skipped += 1
      continue
    }
    if (typeof task.done !== 'boolean' || !isDayKey(task.day)) {
      skipped += 1
      continue
    }
    const updatedAt = task.updatedAt === undefined ? 0 : cleanTimestamp(task.updatedAt)
    if (updatedAt === null) {
      skipped += 1
      continue
    }
    /* An unknown rule is dropped rather than rejecting the whole task: the
       text and the day are still worth keeping, and the task simply stops
       repeating. A rule the client cannot read must never break a save. */
    let repeat: RepeatRule | null = null
    if (isRepeatRule(task.repeat)) {
      repeat =
        task.repeat.kind === 'weekly'
          ? { kind: 'weekly', weekday: task.repeat.weekday }
          : { kind: task.repeat.kind }
    }
    /* A scheduled task keeps its clock time. A time the server cannot read is
       dropped rather than rejecting the task: the text and the day are still
       worth saving. An end that is not after the start becomes no end. */
    const time = isEventTime(task.time) ? task.time : null
    const endTime =
      time && isEventTime(task.endTime) && task.endTime > time ? task.endTime : null
    tasks.push({
      id: task.id,
      text: task.text.slice(0, 280),
      done: task.done,
      day: task.day ?? null,
      repeat,
      time,
      endTime,
      updatedAt,
    })
  }

  const deleted: Record<string, number> = {}
  if (candidate.deleted !== undefined) {
    if (!candidate.deleted || typeof candidate.deleted !== 'object') return null
    for (const [id, at] of Object.entries(candidate.deleted as Record<string, unknown>)) {
      if (id.length === 0 || id.length > 100) return null
      const stamp = cleanTimestamp(at)
      if (stamp === null) return null
      deleted[id] = stamp
    }
  }

  const calendarUpdatedAt =
    candidate.calendarUpdatedAt === undefined || candidate.calendarUpdatedAt === null
      ? calendar
        ? 0
        : null
      : cleanTimestamp(candidate.calendarUpdatedAt)
  if (calendarUpdatedAt === null && calendar) return null

  const orderAt =
    candidate.orderAt === undefined ? 0 : cleanTimestamp(candidate.orderAt)
  if (orderAt === null) return null

  /* The note is optional so a browser still running a cached older version can
     keep syncing. A note that is present but the wrong shape is a real error:
     silently truncating it would lose the user's text without saying so. */
  let note = ''
  if (candidate.note !== undefined) {
    if (typeof candidate.note !== 'string') return null
    if (candidate.note.length > MAX_NOTE_LENGTH) return null
    note = candidate.note
  }
  const noteAt =
    candidate.noteAt === undefined || candidate.noteAt === null
      ? note
        ? 0
        : 0
      : cleanTimestamp(candidate.noteAt)
  if (noteAt === null) return null

  /* Bookmarks are optional for the same reason as the note: an older client
     must keep syncing. A row that is present but broken rejects the whole
     body, because silently dropping a link hides a real save failure. */
  const bookmarks: SyncBookmark[] = []
  if (candidate.bookmarks !== undefined) {
    if (!Array.isArray(candidate.bookmarks) || candidate.bookmarks.length > MAX_BOOKMARKS) {
      return null
    }
    const seen = new Set<string>()
    for (const raw of candidate.bookmarks) {
      if (!raw || typeof raw !== 'object') return null
      const mark = raw as { id?: unknown; title?: unknown; url?: unknown; updatedAt?: unknown }
      if (typeof mark.id !== 'string' || mark.id.length === 0 || mark.id.length > 100) return null
      if (seen.has(mark.id)) return null
      seen.add(mark.id)
      if (typeof mark.title !== 'string' || mark.title.length === 0) return null
      if (mark.title.length > MAX_BOOKMARK_TITLE) return null
      if (!isBookmarkUrl(mark.url) || mark.url.length > MAX_BOOKMARK_URL) return null
      const stamp = cleanTimestamp(mark.updatedAt)
      if (stamp === null) return null
      bookmarks.push({ id: mark.id, title: mark.title, url: mark.url, updatedAt: stamp })
    }
  }

  const bookmarksAt =
    candidate.bookmarksAt === undefined ? 0 : cleanTimestamp(candidate.bookmarksAt)
  if (bookmarksAt === null) return null

  const bookmarksDeleted: Record<string, number> = {}
  if (candidate.bookmarksDeleted !== undefined) {
    if (!candidate.bookmarksDeleted || typeof candidate.bookmarksDeleted !== 'object') return null
    for (const [id, at] of Object.entries(
      candidate.bookmarksDeleted as Record<string, unknown>,
    )) {
      if (id.length === 0 || id.length > 100) return null
      const stamp = cleanTimestamp(at)
      if (stamp === null) return null
      bookmarksDeleted[id] = stamp
    }
  }

  /* Habits are optional too, for the same reason: a cached older client must
     keep syncing. A habit with a broken day mark rejects the body, because a
     silently dropped tick looks like the habit was never done. */
  const habits: SyncHabit[] = []
  if (candidate.habits !== undefined) {
    if (!Array.isArray(candidate.habits) || candidate.habits.length > MAX_HABITS) return null
    const seen = new Set<string>()
    for (const raw of candidate.habits) {
      if (!raw || typeof raw !== 'object') return null
      const habit = raw as {
        id?: unknown
        name?: unknown
        target?: unknown
        accent?: unknown
        updatedAt?: unknown
      }
      if (typeof habit.id !== 'string' || habit.id.length === 0 || habit.id.length > 100) return null
      if (seen.has(habit.id)) return null
      seen.add(habit.id)
      if (typeof habit.name !== 'string') return null
      const name = habit.name.trim()
      if (name.length === 0 || name.length > MAX_HABIT_NAME) return null
      if (habit.target !== undefined && !isHabitTarget(habit.target)) return null
      if (habit.accent !== undefined && !isHabitAccent(habit.accent)) return null
      const stamp = cleanTimestamp(habit.updatedAt)
      if (stamp === null) return null
      const row: SyncHabit = { id: habit.id, name, updatedAt: stamp }
      if (habit.target !== undefined) row.target = habit.target
      if (habit.accent !== undefined) row.accent = habit.accent
      habits.push(row)
    }
  }

  const habitsAt = candidate.habitsAt === undefined ? 0 : cleanTimestamp(candidate.habitsAt)
  if (habitsAt === null) return null

  const habitsDeleted: Record<string, number> = {}
  if (candidate.habitsDeleted !== undefined) {
    if (!candidate.habitsDeleted || typeof candidate.habitsDeleted !== 'object') return null
    for (const [id, at] of Object.entries(candidate.habitsDeleted as Record<string, unknown>)) {
      if (id.length === 0 || id.length > 100) return null
      const stamp = cleanTimestamp(at)
      if (stamp === null) return null
      habitsDeleted[id] = stamp
    }
  }

  const habitMarks: Record<string, HabitMark> = {}
  if (candidate.habitMarks !== undefined) {
    if (!candidate.habitMarks || typeof candidate.habitMarks !== 'object') return null
    for (const [key, value] of Object.entries(candidate.habitMarks as Record<string, unknown>)) {
      if (key.length === 0 || key.length > 120) return null
      const cut = key.lastIndexOf(':')
      if (cut <= 0) return null
      const habitId = key.slice(0, cut)
      const day = key.slice(cut + 1)
      if (!isDayKey(day)) return null
      if (!value || typeof value !== 'object') return null
      const mark = value as { done?: unknown; at?: unknown }
      if (typeof mark.done !== 'boolean') return null
      const at = cleanTimestamp(mark.at)
      if (at === null) return null
      habitMarks[key] = { done: mark.done, at }
    }
  }

  /* Events are optional like the surfaces above, but a present row must be
     complete: a day that does not exist would be invisible in the month grid,
     so it is refused rather than stored. */
  const events: SyncEvent[] = []
  if (candidate.events !== undefined) {
    if (!Array.isArray(candidate.events) || candidate.events.length > MAX_EVENTS) return null
    const seen = new Set<string>()
    for (const raw of candidate.events) {
      if (!raw || typeof raw !== 'object') return null
      const event = raw as {
        id?: unknown
        title?: unknown
        day?: unknown
        time?: unknown
        endTime?: unknown
        repeat?: unknown
        color?: unknown
        endDay?: unknown
        note?: unknown
        updatedAt?: unknown
      }
      if (typeof event.id !== 'string' || event.id.length === 0 || event.id.length > 100) return null
      if (seen.has(event.id)) return null
      seen.add(event.id)
      if (typeof event.title !== 'string') return null
      const title = event.title.trim()
      if (title.length === 0 || title.length > MAX_EVENT_TITLE) return null
      if (!isRealDayKey(event.day)) return null
      const time = event.time === null || event.time === undefined ? null : event.time
      if (time !== null && !isEventTime(time)) return null
      const endTime =
        event.endTime === null || event.endTime === undefined ? null : event.endTime
      if (endTime !== null && !isEventTime(endTime)) return null
      if (endTime !== null && (time === null || endTime <= time)) return null
      if (event.repeat !== null && event.repeat !== undefined && !isRepeatRule(event.repeat)) {
        return null
      }
      const repeat = isRepeatRule(event.repeat) ? event.repeat : null
      const rawColor = event.color === undefined ? null : event.color
      if (rawColor !== null && !isEventColor(rawColor)) return null
      const color = rawColor
      const rawEndDay = event.endDay === undefined ? null : event.endDay
      if (rawEndDay !== null && (!isRealDayKey(rawEndDay) || rawEndDay < event.day)) {
        return null
      }
      const endDay = rawEndDay !== null && rawEndDay > event.day ? rawEndDay : null
      const note = event.note === undefined ? '' : event.note
      if (typeof note !== 'string' || note.length > MAX_EVENT_NOTE) return null
      const stamp = cleanTimestamp(event.updatedAt)
      if (stamp === null) return null
      events.push({
        id: event.id,
        title,
        day: event.day,
        time,
        endTime,
        repeat,
        color,
        endDay,
        note,
        updatedAt: stamp,
      })
    }
  }

  const eventsDeleted: Record<string, number> = {}
  if (candidate.eventsDeleted !== undefined) {
    if (!candidate.eventsDeleted || typeof candidate.eventsDeleted !== 'object') return null
    for (const [id, at] of Object.entries(candidate.eventsDeleted as Record<string, unknown>)) {
      if (id.length === 0 || id.length > 100) return null
      const stamp = cleanTimestamp(at)
      if (stamp === null) return null
      eventsDeleted[id] = stamp
    }
  }

  /* Templates are optional too. A present row must be complete: an empty
     template would be a chip that adds nothing, so it is refused. */
  const templates: SyncTemplate[] = []
  if (candidate.templates !== undefined) {
    if (!Array.isArray(candidate.templates) || candidate.templates.length > MAX_TEMPLATES) {
      return null
    }
    const seenTemplates = new Set<string>()
    for (const raw of candidate.templates) {
      if (!raw || typeof raw !== 'object') return null
      const template = raw as { id?: unknown; name?: unknown; items?: unknown; updatedAt?: unknown }
      if (typeof template.id !== 'string' || template.id.length === 0 || template.id.length > 100) {
        return null
      }
      if (seenTemplates.has(template.id)) return null
      seenTemplates.add(template.id)
      if (typeof template.name !== 'string') return null
      const name = template.name.trim()
      if (name.length === 0 || name.length > MAX_TEMPLATE_NAME) return null
      if (!Array.isArray(template.items)) return null
      if (template.items.length === 0 || template.items.length > MAX_TEMPLATE_ITEMS) return null
      const items: string[] = []
      for (const item of template.items) {
        if (typeof item !== 'string') return null
        const text = item.trim()
        if (text.length === 0 || text.length > MAX_TEMPLATE_ITEM) return null
        items.push(text)
      }
      const stamp = cleanTimestamp(template.updatedAt)
      if (stamp === null) return null
      templates.push({ id: template.id, name, items, updatedAt: stamp })
    }
  }

  const templatesAt =
    candidate.templatesAt === undefined ? 0 : cleanTimestamp(candidate.templatesAt)
  if (templatesAt === null) return null

  const templatesDeleted: Record<string, number> = {}
  if (candidate.templatesDeleted !== undefined) {
    if (!candidate.templatesDeleted || typeof candidate.templatesDeleted !== 'object') return null
    for (const [id, at] of Object.entries(
      candidate.templatesDeleted as Record<string, unknown>,
    )) {
      if (id.length === 0 || id.length > 100) return null
      const stamp = cleanTimestamp(at)
      if (stamp === null) return null
      templatesDeleted[id] = stamp
    }
  }

  /* The vision board is optional like the other surfaces. A broken item rejects
     the body instead of being dropped: a lost picture with no message is worse
     than a save that says it failed. */
  const board: BoardItem[] = []
  if (candidate.board !== undefined) {
    if (!Array.isArray(candidate.board) || candidate.board.length > MAX_BOARD_ITEMS) return null
    const boardIds = new Set<string>()
    for (const raw of candidate.board) {
      if (!isBoardItem(raw)) return null
      if (boardIds.has(raw.id)) return null
      boardIds.add(raw.id)
      board.push(raw)
    }
    if (boardImageChars(board) > MAX_BOARD_IMAGE_TOTAL) return null
  }
  const boardAt = candidate.boardAt === undefined ? 0 : cleanTimestamp(candidate.boardAt)
  if (boardAt === null) return null

  /* The grid follows the board. It is optional, but a present one must have a
     real size and a known area. */
  const grid = candidate.grid === undefined ? { ...DEFAULT_BOARD_GRID } : candidate.grid
  if (!isBoardGrid(grid)) return null
  const gridAt = candidate.gridAt === undefined ? 0 : cleanTimestamp(candidate.gridAt)
  if (gridAt === null) return null

  /* The grids on the board follow the same rule: optional, but a present row
     must be a real grid with a real box. */
  const grids: BoardGridItem[] = []
  if (candidate.grids !== undefined) {
    if (!Array.isArray(candidate.grids) || candidate.grids.length > MAX_BOARD_GRIDS) return null
    for (const raw of candidate.grids) {
      if (!isBoardGridItem(raw)) return null
      grids.push(raw)
    }
  }
  const gridsAt = candidate.gridsAt === undefined ? 0 : cleanTimestamp(candidate.gridsAt)
  if (gridsAt === null) return null

  return {
    tasks,
    calendar,
    calendarUpdatedAt,
    note,
    noteAt,
    bookmarks,
    bookmarksAt,
    bookmarksDeleted: pruneDeleted(bookmarksDeleted),
    habits,
    habitsAt,
    habitsDeleted: pruneDeleted(habitsDeleted),
    habitMarks: pruneHabitMarks(habitMarks),
    events,
    eventsDeleted: pruneDeleted(eventsDeleted),
    templates,
    templatesAt,
    templatesDeleted: pruneDeleted(templatesDeleted),
    board,
    boardAt,
    grid,
    gridAt,
    grids,
    gridsAt,
    orderAt,
    deleted: pruneDeleted(deleted),
  }
}

/**
 * Bring a room saved by an older version up to the current shape. Unlike
 * cleanState this never fails: a list that was already stored must keep
 * working, so unknown tasks are skipped and everything else gets a timestamp.
 */
export function migrateState(value: unknown): SyncState {
  const candidate = (value ?? {}) as Record<string, unknown>
  const tasks: SyncTask[] = []
  if (Array.isArray(candidate.tasks)) {
    for (const raw of candidate.tasks) {
      if (!raw || typeof raw !== 'object') continue
      const task = raw as Record<string, unknown>
      if (typeof task.id !== 'string' || typeof task.text !== 'string') continue
      tasks.push({
        id: task.id.slice(0, 100),
        text: task.text.slice(0, 280),
        done: Boolean(task.done),
        // Rooms saved before the week view have no day; they stay undated.
        day: typeof task.day === 'string' ? task.day : null,
        // Rooms saved before repeating tasks have no rule; they stay one-off.
        repeat: isRepeatRule(task.repeat)
          ? task.repeat.kind === 'weekly'
            ? { kind: 'weekly', weekday: task.repeat.weekday }
            : { kind: task.repeat.kind }
          : null,
        // Rooms saved before scheduling have no clock time on their tasks.
        time: isEventTime(task.time) ? task.time : null,
        endTime:
          isEventTime(task.time) && isEventTime(task.endTime) && task.endTime > task.time
            ? task.endTime
            : null,
        updatedAt: cleanTimestamp(task.updatedAt) ?? 1,
      })
    }
  }

  const deleted: Record<string, number> = {}
  if (candidate.deleted && typeof candidate.deleted === 'object') {
    for (const [id, at] of Object.entries(candidate.deleted as Record<string, unknown>)) {
      const stamp = cleanTimestamp(at)
      if (stamp !== null) deleted[id.slice(0, 100)] = stamp
    }
  }

  const calendar = typeof candidate.calendar === 'string' ? candidate.calendar : null
  const note = typeof candidate.note === 'string' ? candidate.note.slice(0, MAX_NOTE_LENGTH) : ''

  /* Older rooms have no bookmarks at all; a broken row is skipped rather than
     read, so one bad link cannot stop a whole room from loading. */
  const bookmarks: SyncBookmark[] = []
  if (Array.isArray(candidate.bookmarks)) {
    for (const raw of candidate.bookmarks) {
      if (!raw || typeof raw !== 'object') continue
      const mark = raw as Record<string, unknown>
      if (typeof mark.id !== 'string' || typeof mark.title !== 'string') continue
      if (!isBookmarkUrl(mark.url)) continue
      bookmarks.push({
        id: mark.id.slice(0, 100),
        title: mark.title.slice(0, MAX_BOOKMARK_TITLE),
        url: mark.url,
        updatedAt: cleanTimestamp(mark.updatedAt) ?? 1,
      })
      if (bookmarks.length >= MAX_BOOKMARKS) break
    }
  }
  const marksAt = cleanTimestamp(candidate.bookmarksAt) ?? (bookmarks.length > 0 ? 1 : 0)

  /* A removal has to survive the migration too, otherwise a room saved before
     the field existed could resurrect a link another device deleted. */
  const bookmarksDeleted: Record<string, number> = {}
  if (candidate.bookmarksDeleted && typeof candidate.bookmarksDeleted === 'object') {
    for (const [id, at] of Object.entries(
      candidate.bookmarksDeleted as Record<string, unknown>,
    )) {
      const stamp = cleanTimestamp(at)
      if (stamp !== null) bookmarksDeleted[id.slice(0, 100)] = stamp
    }
  }

  /* Habits, and their day marks. A room saved before habits simply has none;
     an unreadable row is skipped so one bad habit cannot hide the whole page. */
  const habits: SyncHabit[] = []
  if (Array.isArray(candidate.habits)) {
    for (const raw of candidate.habits) {
      if (!raw || typeof raw !== 'object') continue
      const habit = raw as Record<string, unknown>
      if (typeof habit.id !== 'string' || typeof habit.name !== 'string') continue
      const name = habit.name.trim()
      if (!name) continue
      const row: SyncHabit = {
        id: habit.id.slice(0, 100),
        name: name.slice(0, MAX_HABIT_NAME),
        updatedAt: cleanTimestamp(habit.updatedAt) ?? 1,
      }
      if (isHabitTarget(habit.target)) row.target = habit.target
      if (isHabitAccent(habit.accent)) row.accent = habit.accent
      habits.push(row)
      if (habits.length >= MAX_HABITS) break
    }
  }
  const habitsAt = cleanTimestamp(candidate.habitsAt) ?? (habits.length > 0 ? 1 : 0)

  const habitsDeleted: Record<string, number> = {}
  if (candidate.habitsDeleted && typeof candidate.habitsDeleted === 'object') {
    for (const [id, at] of Object.entries(candidate.habitsDeleted as Record<string, unknown>)) {
      const stamp = cleanTimestamp(at)
      if (stamp !== null) habitsDeleted[id.slice(0, 100)] = stamp
    }
  }

  const habitMarks: Record<string, HabitMark> = {}
  if (candidate.habitMarks && typeof candidate.habitMarks === 'object') {
    for (const [key, value] of Object.entries(candidate.habitMarks as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const mark = value as Record<string, unknown>
      const at = cleanTimestamp(mark.at)
      if (at === null) continue
      habitMarks[key.slice(0, 120)] = { done: Boolean(mark.done), at }
    }
  }

  /* Events, brought forward from a room saved before the calendar was built.
     A row that cannot be read is skipped; the rest of the page still loads. */
  const events: SyncEvent[] = []
  if (Array.isArray(candidate.events)) {
    for (const raw of candidate.events) {
      if (!raw || typeof raw !== 'object') continue
      const event = raw as Record<string, unknown>
      if (typeof event.id !== 'string' || typeof event.title !== 'string') continue
      const title = event.title.trim()
      if (!title || !isRealDayKey(event.day)) continue
      const time = isEventTime(event.time) ? event.time : null
      const endTime = time && isEventTime(event.endTime) && event.endTime > time ? event.endTime : null
      const color = isEventColor(event.color) ? event.color : null
      const rawEndDay =
        isRealDayKey(event.endDay) && event.endDay > event.day ? event.endDay : null
      events.push({
        id: event.id.slice(0, 100),
        title: title.slice(0, MAX_EVENT_TITLE),
        day: event.day,
        time,
        endTime,
        repeat: isRepeatRule(event.repeat) ? event.repeat : null,
        color,
        endDay: rawEndDay,
        note: typeof event.note === 'string' ? event.note.slice(0, MAX_EVENT_NOTE) : '',
        updatedAt: cleanTimestamp(event.updatedAt) ?? 1,
      })
      if (events.length >= MAX_EVENTS) break
    }
  }

  const eventsDeleted: Record<string, number> = {}
  if (candidate.eventsDeleted && typeof candidate.eventsDeleted === 'object') {
    for (const [id, at] of Object.entries(candidate.eventsDeleted as Record<string, unknown>)) {
      const stamp = cleanTimestamp(at)
      if (stamp !== null) eventsDeleted[id.slice(0, 100)] = stamp
    }
  }

  /* Templates, brought forward from a room saved before they existed. A row
     that cannot be read is skipped; the rest of the page still loads. */
  const templates: SyncTemplate[] = []
  if (Array.isArray(candidate.templates)) {
    for (const raw of candidate.templates) {
      if (!raw || typeof raw !== 'object') continue
      const template = raw as Record<string, unknown>
      if (typeof template.id !== 'string' || typeof template.name !== 'string') continue
      const name = template.name.trim()
      if (!name || !Array.isArray(template.items)) continue
      const items: string[] = []
      for (const item of template.items) {
        if (typeof item !== 'string') continue
        const text = item.trim()
        if (!text) continue
        items.push(text.slice(0, MAX_TEMPLATE_ITEM))
        if (items.length >= MAX_TEMPLATE_ITEMS) break
      }
      if (items.length === 0) continue
      templates.push({
        id: template.id.slice(0, 100),
        name: name.slice(0, MAX_TEMPLATE_NAME),
        items,
        updatedAt: cleanTimestamp(template.updatedAt) ?? 1,
      })
      if (templates.length >= MAX_TEMPLATES) break
    }
  }
  const templatesAt =
    cleanTimestamp(candidate.templatesAt) ?? (templates.length > 0 ? 1 : 0)

  const templatesDeleted: Record<string, number> = {}
  if (candidate.templatesDeleted && typeof candidate.templatesDeleted === 'object') {
    for (const [id, at] of Object.entries(
      candidate.templatesDeleted as Record<string, unknown>,
    )) {
      const stamp = cleanTimestamp(at)
      if (stamp !== null) templatesDeleted[id.slice(0, 100)] = stamp
    }
  }

  /* A board saved by an earlier build is kept as it is; a row this build cannot
     draw is skipped rather than losing the whole board. */
  const board: BoardItem[] = Array.isArray(candidate.board)
    ? candidate.board.filter(isBoardItem).slice(0, MAX_BOARD_ITEMS)
    : []
  const boardAt = board.length > 0 ? (cleanTimestamp(candidate.boardAt) ?? 1) : 0

  const grid = isBoardGrid(candidate.grid) ? candidate.grid : { ...DEFAULT_BOARD_GRID }
  const gridAt = grid.on ? (cleanTimestamp(candidate.gridAt) ?? 1) : 0

  /* A board saved with one grid gets one grid with the same frames; a board
     without a grid gets none. The box is clamped, so lines never hang over. */
  const storedGrids = Array.isArray(candidate.grids)
    ? candidate.grids.filter(isBoardGridItem)
    : undefined
  const grids = settleBoardGrids(readGrids(storedGrids, grid)).grids.slice(
    0,
    MAX_BOARD_GRIDS,
  )
  const gridsAt = grids.length > 0 ? (cleanTimestamp(candidate.gridsAt) ?? 1) : 0

  return {
    tasks: tasks.slice(0, MAX_TASKS),
    calendar,
    calendarUpdatedAt: calendar
      ? (cleanTimestamp(candidate.calendarUpdatedAt) ?? 1)
      : null,
    note,
    noteAt: note ? (cleanTimestamp(candidate.noteAt) ?? 1) : 0,
    bookmarks,
    bookmarksAt: marksAt,
    bookmarksDeleted: pruneDeleted(bookmarksDeleted),
    habits,
    habitsAt,
    habitsDeleted: pruneDeleted(habitsDeleted),
    habitMarks: pruneHabitMarks(habitMarks),
    events,
    eventsDeleted: pruneDeleted(eventsDeleted),
    templates,
    templatesAt,
    templatesDeleted: pruneDeleted(templatesDeleted),
    board,
    boardAt,
    grid,
    gridAt,
    grids,
    gridsAt,
    orderAt: cleanTimestamp(candidate.orderAt) ?? (tasks.length > 0 ? 1 : 0),
    deleted: pruneDeleted(deleted),
  }
}

/** How many tasks in `value` were skipped by cleanState, for the reply. */
function countSkipped(value: unknown): number {
  if (!value || typeof value !== 'object') return 0
  const raw = (value as Record<string, unknown>).tasks
  if (!Array.isArray(raw)) return 0
  const cleaned = cleanState(value)
  if (!cleaned) return 0
  return Math.max(0, raw.length - cleaned.tasks.length)
}

function cleanPin(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const pin = value.trim()
  if (pin.length < MIN_PIN_LENGTH || pin.length > MAX_PIN_LENGTH) return null
  return pin
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const length = Number(request.headers.get('content-length') ?? '0')
  if (length > MAX_BODY_BYTES) return null
  try {
    // A chunked upload has no content-length, so measure the text itself.
    const text = await request.text()
    if (text.length > MAX_BODY_BYTES) return null
    const parsed: unknown = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

/* ---------- PIN hashing ---------- */

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function derive(
  pin: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  )
  return toBase64(new Uint8Array(bits))
}

async function makePinRecord(pin: string): Promise<PinRecord> {
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)))
  const hash = await derive(pin, salt, PBKDF2_ITERATIONS)
  return { salt: toBase64(salt), hash, iterations: PBKDF2_ITERATIONS }
}

function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index)
  return diff === 0
}

async function pinMatches(pin: string, record: PinRecord): Promise<boolean> {
  const candidate = await derive(pin, fromBase64(record.salt), record.iterations)
  return sameHash(candidate, record.hash)
}

/* ---------- the room ---------- */

type RoomOp = 'exists' | 'read' | 'write' | 'lock' | 'unlock' | 'delete'

type RoomRequest = {
  op: RoomOp
  /** The current unlock code, when the room already has one. */
  pin?: string
  /** A new unlock code, used by the lock op. */
  newPin?: string
  state?: unknown
}

export class SyncRoom {
  private storage: DurableObjectStorage
  private record: RoomRecord | null = null
  private loaded = false
  private pinFailures: Counter = { count: 0, resetAt: 0 }

  constructor(state: DurableObjectState) {
    this.storage = state.storage
  }

  private async load(): Promise<RoomRecord | null> {
    if (!this.loaded) {
      const raw = (await this.storage.get<RoomRecord>('room')) ?? null
      if (raw) {
        // Rooms created before timestamps existed get them added on read, so
        // merging an old room never hits missing fields. Nothing is dropped.
        const state = migrateState(raw.state)
        this.record = { state, pin: raw.pin ?? null }
        if (JSON.stringify(state) !== JSON.stringify(raw.state)) {
          await this.storage.put('room', this.record)
        }
      } else {
        this.record = null
      }
      this.loaded = true
    }
    return this.record
  }

  private async save(record: RoomRecord) {
    await this.storage.put('room', record)
    this.record = record
    await this.storage.setAlarm(Date.now() + ROOM_IDLE_DAYS * 24 * 60 * 60 * 1000)
  }

  async alarm() {
    await this.storage.deleteAll()
    this.record = null
    this.loaded = true
  }

  private tooManyPinAttempts(): boolean {
    if (Date.now() > this.pinFailures.resetAt) return false
    return this.pinFailures.count >= 8
  }

  private notePinFailure() {
    const now = Date.now()
    if (now > this.pinFailures.resetAt) {
      this.pinFailures = { count: 1, resetAt: now + 10 * 60 * 1000 }
      return
    }
    this.pinFailures.count += 1
  }

  async fetch(request: Request): Promise<Response> {
    let body: RoomRequest
    try {
      body = (await request.json()) as RoomRequest
    } catch {
      return json({ error: 'invalid_body' }, 400)
    }

    const record = await this.load()

    if (body.op === 'exists') {
      if (!record) return json({ exists: false })
      return json({ exists: true, locked: Boolean(record.pin) })
    }

    /* A brand-new room has no record yet; the creating write is the first one. */
    if (!record && body.op !== 'write') return json({ error: 'not_found' }, 404)

    const locked = Boolean(record?.pin)
    const provided = typeof body.pin === 'string' ? body.pin : ''

    if (locked && record) {
      if (this.tooManyPinAttempts()) return json({ error: 'too_many_pin_attempts' }, 429)
      if (!provided) return json({ error: 'pin_required', locked: true }, 403)
      if (!(await pinMatches(provided, record.pin as PinRecord))) {
        this.notePinFailure()
        return json({ error: 'wrong_pin', locked: true }, 403)
      }
      this.pinFailures = { count: 0, resetAt: 0 }
    }

    switch (body.op) {
      case 'read':
        return json({ state: (record as RoomRecord).state, locked })

      case 'write': {
        // A room without a lock, or an unlocked write, may seed a new room.
        const incoming = cleanState(body.state)
        if (!incoming) return json({ error: 'invalid_state' }, 400)

        // Never overwrite: merge, so a device with an old or partial copy can
        // add to the list but can never erase what another device already saved.
        const merged = record ? mergeStates(record.state, incoming) : incoming
        await this.save({ state: merged, pin: record?.pin ?? null })
        const skipped = countSkipped(body.state)
        return json({ state: merged, locked: Boolean(record?.pin), skipped })
      }

      case 'lock': {
        const pin = cleanPin(body.newPin)
        if (!pin) return json({ error: 'invalid_pin' }, 400)
        if (!record) return json({ error: 'not_found' }, 404)
        await this.save({ state: record.state, pin: await makePinRecord(pin) })
        return json({ ok: true, locked: true })
      }

      case 'unlock':
        if (!record) return json({ error: 'not_found' }, 404)
        await this.save({ state: record.state, pin: null })
        return json({ ok: true, locked: false })

      case 'delete':
        await this.storage.deleteAll()
        this.record = null
        this.loaded = true
        return json({ ok: true })

      default:
        return json({ error: 'unknown_op' }, 400)
    }
  }
}

/* ---------- D1 store (Freebuff Sites) ---------- */

/*
 * Freebuff Sites cannot run a custom Durable Object, so the published site
 * keeps its rooms in D1 instead. Nothing about the rules changes: a room is the
 * same `{ state, pin }` record, PIN hashing uses the same PBKDF2 helpers and
 * every write goes through `mergeStates`. A Worker with `SYNC_ROOMS` bound (a
 * plain Cloudflare deploy) keeps using the Durable Object; this path is only
 * taken when that binding is absent.
 */


type RoomRow = {
  state: string
  pin_salt: string | null
  pin_hash: string | null
  pin_iterations: number | null
  updated_at: number
}

/* PIN throttling used to live in the Durable Object instance. D1 has no such
   object, so failures are counted per code in the isolate instead. */
const D1_PIN_FAILURES = new Map<string, Counter>()

function tooManyD1PinFailures(code: string): boolean {
  const failures = D1_PIN_FAILURES.get(code)
  if (!failures) return false
  if (Date.now() > failures.resetAt) {
    D1_PIN_FAILURES.delete(code)
    return false
  }
  return failures.count >= 8
}

function noteD1PinFailure(code: string) {
  const now = Date.now()
  const failures = D1_PIN_FAILURES.get(code)
  if (!failures || now > failures.resetAt) {
    if (D1_PIN_FAILURES.size > 5000) D1_PIN_FAILURES.clear()
    D1_PIN_FAILURES.set(code, { count: 1, resetAt: now + 10 * 60 * 1000 })
    return
  }
  failures.count += 1
}

async function readD1Room(
  db: D1Database,
  code: string,
): Promise<{ record: RoomRecord | null; version: number }> {
  const row = await db
    .prepare(
      'SELECT state, pin_salt, pin_hash, pin_iterations, updated_at FROM rooms WHERE code = ?1',
    )
    .bind(code)
    .first<RoomRow>()
  if (!row) return { record: null, version: 0 }

  let stored: unknown = null
  try {
    stored = JSON.parse(row.state)
  } catch {
    stored = null
  }
  /* A stored room was already cleaned on the way in, so it is read back as it
     was saved. Running the legacy migration here would drop fields newer than
     the migration knows about (for example bookmark tombstones) on every read. */
  const state: SyncState =
    stored && typeof stored === 'object' && Array.isArray((stored as { tasks?: unknown }).tasks)
      ? (stored as SyncState)
      : migrateState(stored)
  const pin =
    row.pin_salt && row.pin_hash
      ? {
          salt: row.pin_salt,
          hash: row.pin_hash,
          iterations: row.pin_iterations ?? PBKDF2_ITERATIONS,
        }
      : null
  return { record: { state, pin }, version: row.updated_at }
}

/**
 * Stores a room and only succeeds if nobody else wrote since it was read.
 * Without that check two devices saving at the same moment would merge against
 * the same copy and one of the changes would be lost.
 */
async function saveD1Room(
  db: D1Database,
  code: string,
  record: RoomRecord,
  version: number,
  exists: boolean,
): Promise<boolean> {
  const now = Date.now()
  const nextVersion = Math.max(now, version + 1)
  const state = JSON.stringify(record.state)
  const salt = record.pin?.salt ?? null
  const hash = record.pin?.hash ?? null
  const iterations = record.pin?.iterations ?? null

  if (!exists) {
    const result = await db
      .prepare(
        `INSERT OR IGNORE INTO rooms
           (code, state, pin_salt, pin_hash, pin_iterations, updated_at, last_seen)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
      )
      .bind(code, state, salt, hash, iterations, nextVersion, now)
      .run()
    return Boolean(result.meta?.changes)
  }

  const result = await db
    .prepare(
      `UPDATE rooms
          SET state = ?2, pin_salt = ?3, pin_hash = ?4, pin_iterations = ?5,
              updated_at = ?6, last_seen = ?7
        WHERE code = ?1 AND updated_at = ?8`,
    )
    .bind(code, state, salt, hash, iterations, nextVersion, now, version)
    .run()
  return Boolean(result.meta?.changes)
}

/* Inactive rooms are deleted after 180 days, like the Durable Object alarm did.
   There is no alarm here, so the sweep runs when a new room is created. */
async function sweepIdleRooms(db: D1Database) {
  const cutoff = Date.now() - ROOM_IDLE_DAYS * 24 * 60 * 60 * 1000
  await db.prepare('DELETE FROM rooms WHERE last_seen < ?1').bind(cutoff).run()
}

async function callD1Room(
  env: Env,
  code: string,
  body: RoomRequest,
): Promise<{ status: number; payload: unknown }> {
  const db = env.DB as D1Database
  await ensureSchema(db)

  /* A write can lose the version check if another device saved in between; the
     answer is to read again and merge the newer copy, not to overwrite it. */
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { record, version } = await readD1Room(db, code)

    if (body.op === 'exists') {
      return { status: 200, payload: { exists: Boolean(record), locked: Boolean(record?.pin) } }
    }
    if (!record && body.op !== 'write') return { status: 404, payload: { error: 'not_found' } }

    const locked = Boolean(record?.pin)
    const provided = typeof body.pin === 'string' ? body.pin : ''

    if (locked && record) {
      if (tooManyD1PinFailures(code)) {
        return { status: 429, payload: { error: 'too_many_pin_attempts' } }
      }
      if (!provided) return { status: 403, payload: { error: 'pin_required', locked: true } }
      if (!(await pinMatches(provided, record.pin as PinRecord))) {
        noteD1PinFailure(code)
        return { status: 403, payload: { error: 'wrong_pin', locked: true } }
      }
      D1_PIN_FAILURES.delete(code)
    }

    switch (body.op) {
      case 'read':
        return { status: 200, payload: { state: (record as RoomRecord).state, locked } }

      case 'write': {
        const incoming = cleanState(body.state)
        if (!incoming) return { status: 400, payload: { error: 'invalid_state' } }

        const merged = record ? mergeStates(record.state, incoming) : incoming
        const saved = await saveD1Room(
          db,
          code,
          { state: merged, pin: record?.pin ?? null },
          version,
          record !== null,
        )
        if (!saved) continue
        if (!record) await sweepIdleRooms(db)
        return {
          status: 200,
          payload: {
            state: merged,
            locked: Boolean(record?.pin),
            skipped: countSkipped(body.state),
          },
        }
      }

      case 'lock': {
        const pin = cleanPin(body.newPin)
        if (!pin) return { status: 400, payload: { error: 'invalid_pin' } }
        if (!record) return { status: 404, payload: { error: 'not_found' } }
        const saved = await saveD1Room(
          db,
          code,
          { state: record.state, pin: await makePinRecord(pin) },
          version,
          true,
        )
        if (!saved) continue
        return { status: 200, payload: { ok: true, locked: true } }
      }

      case 'unlock': {
        if (!record) return { status: 404, payload: { error: 'not_found' } }
        const saved = await saveD1Room(db, code, { state: record.state, pin: null }, version, true)
        if (!saved) continue
        return { status: 200, payload: { ok: true, locked: false } }
      }

      /* Deleting is only allowed through the same checks as any other op: a
         locked room needs its PIN, and an unknown room is a 404. */
      case 'delete': {
        await db.prepare('DELETE FROM rooms WHERE code = ?1').bind(code).run()
        return { status: 200, payload: { ok: true } }
      }

      default:
        return { status: 400, payload: { error: 'unknown_op' } }
    }
  }

  return { status: 409, payload: { error: 'write_conflict' } }
}

export type Env = AuthEnv &
  PlanEnv & {
    ASSETS: { fetch: (request: Request) => Promise<Response> }
    /* Bound on a plain Cloudflare deploy; absent on Freebuff Sites. */
    SYNC_ROOMS?: DurableObjectNamespace
    /* Bound on Freebuff Sites, where custom Durable Objects cannot run. */
    DB?: D1Database
  }

async function callRoom(
  env: Env,
  code: string,
  body: RoomRequest,
): Promise<{ status: number; payload: unknown }> {
  if (!env.SYNC_ROOMS) {
    if (env.DB) return callD1Room(env, code, body)
    return { status: 503, payload: { error: 'sync_unavailable' } }
  }

  const stub = env.SYNC_ROOMS.getByName(code)
  const response = await stub.fetch('https://room/op', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  try {
    return { status: response.status, payload: await response.json() }
  } catch {
    return { status: 502, payload: { error: 'bad_gateway' } }
  }
}

/* ---------- accounts: one state per signed-in account ---------- */

type AccountStateRow = { state: string; updated_at: number }

async function readAccountState(
  db: D1Database,
  userId: string,
): Promise<{ state: SyncState; version: number }> {
  await ensureSchema(db)
  const row = await db
    .prepare('SELECT state, updated_at FROM user_state WHERE user_id = ?1')
    .bind(userId)
    .first<AccountStateRow>()
  if (!row) return { state: migrateState(null), version: 0 }

  let stored: unknown = null
  try {
    stored = JSON.parse(row.state)
  } catch {
    stored = null
  }
  const state =
    stored && typeof stored === 'object' && Array.isArray((stored as { tasks?: unknown }).tasks)
      ? (stored as SyncState)
      : migrateState(stored)
  return { state, version: row.updated_at }
}

/** Same optimistic rule as a room: only save over the version that was read. */
async function saveAccountState(
  db: D1Database,
  userId: string,
  state: SyncState,
  version: number,
  exists: boolean,
): Promise<boolean> {
  const next = Math.max(Date.now(), version + 1)
  const payload = JSON.stringify(state)
  if (!exists) {
    const result = await db
      .prepare('INSERT OR IGNORE INTO user_state (user_id, state, updated_at) VALUES (?1, ?2, ?3)')
      .bind(userId, payload, next)
      .run()
    return Boolean(result.meta?.changes)
  }
  const result = await db
    .prepare('UPDATE user_state SET state = ?2, updated_at = ?3 WHERE user_id = ?1 AND updated_at = ?4')
    .bind(userId, payload, next, version)
    .run()
  return Boolean(result.meta?.changes)
}

/**
 * Sign-in, the account's state and the one-time import of an old sync code.
 * `/api/sync` is untouched: it keeps working for rooms, and the import reads a
 * room once so a code can be retired afterwards.
 */
async function handleAccount(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return json({ error: 'accounts_unavailable' }, 503)
  const db = env.DB
  const url = new URL(request.url)

  if (url.pathname === '/api/auth/google/start') return startGoogle(request, env)
  if (url.pathname === '/api/auth/google/callback') return finishGoogle(request, env)

  if (url.pathname === '/api/auth/dev') {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
    return devSignIn(request, env)
  }

  if (url.pathname === '/api/auth/logout') {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
    return signOut(request, env)
  }

  if (url.pathname === '/api/auth/me') {
    const user = await currentAccount(request, env)
    return json({ user, configured: authConfigured(env) })
  }

  const account = await currentAccount(request, env)
  if (!account) return json({ error: 'not_signed_in' }, 401)

  if (url.pathname === '/api/state') {
    if (request.method === 'GET') {
      const { state, version } = await readAccountState(db, account.id)
      return json({ state, version })
    }
    if (request.method !== 'POST' && request.method !== 'PUT') {
      return json({ error: 'method_not_allowed' }, 405)
    }
    const body = await readBody(request)
    if (!body) return json({ error: 'invalid_body' }, 400)
    const incoming = cleanState(body.state)
    if (!incoming) return json({ error: 'invalid_state' }, 400)

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { state, version } = await readAccountState(db, account.id)
      const merged = mergeStates(state, incoming)
      if (await saveAccountState(db, account.id, merged, version, version > 0)) {
        return json({ state: merged, skipped: countSkipped(body.state) })
      }
    }
    return json({ error: 'write_conflict' }, 409)
  }

  if (url.pathname === '/api/import') {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
    const body = await readBody(request)
    if (!body) return json({ error: 'invalid_body' }, 400)

    const code = typeof body.code === 'string' ? body.code.toUpperCase() : ''
    if (!CODE_PATTERN.test(code)) return json({ error: 'invalid_code' }, 400)
    const pin = typeof body.pin === 'string' ? body.pin : undefined

    /* A room lives in the same D1 database, so importing is a read and a merge;
       the room itself is left alone in case another device still uses it. */
    const result = await callD1Room(env, code, { op: 'read', pin })
    if (result.status !== 200) return json(result.payload, result.status)
    const roomState = cleanState((result.payload as { state?: unknown }).state)
    if (!roomState) return json({ error: 'invalid_state' }, 400)

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { state, version } = await readAccountState(db, account.id)
      const merged = mergeStates(state, roomState)
      if (await saveAccountState(db, account.id, merged, version, version > 0)) {
        return json({ state: merged })
      }
    }
    return json({ error: 'write_conflict' }, 409)
  }

  return json({ error: 'not_found' }, 404)
}

/* The plan route is mounted before the sync route, so a mistyped action can
   never fall through to the sync handler and look like a sync failure. */
async function handlePlan(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, 405)
  }
  const body = await readBody(request)
  if (!body) return json({ error: 'invalid_request' }, 400)

  const result = await planRoute(body, env, {
    clientKey: clientKey(request),
    /* The browser sends its own local date; UTC is the fallback. Getting this
       wrong would shift every suggested day by one. */
    today: new Date().toISOString().slice(0, 10),
  })

  if (result.status === 200) return json({ suggestions: result.suggestions })
  const headers: Record<string, string> = {}
  if ('retryAfter' in result && result.retryAfter) {
    headers['retry-after'] = String(result.retryAfter)
  }
  return json({ error: result.error, retryAfter: 'retryAfter' in result ? result.retryAfter : undefined }, result.status, headers)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/api/plan') {
      return withSecurityHeaders(await handlePlan(request, env))
    }
    if (
      url.pathname.startsWith('/api/auth/') ||
      url.pathname === '/api/state' ||
      url.pathname === '/api/import'
    ) {
      return withSecurityHeaders(await handleAccount(request, env))
    }
    if (url.pathname !== '/api/sync') return withSecurityHeaders(await env.ASSETS.fetch(request))

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'method_not_allowed' }), {
        status: 405,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          allow: 'POST',
          ...SECURITY_HEADERS,
        },
      })
    }

    const body = await readBody(request)
    if (!body) return json({ error: 'invalid_body' }, 400)

    const client = clientKey(request)

    if (body.action === 'create') {
      if (overLimit(CREATE_COUNTS, client, CREATE_LIMIT)) {
        return json({ error: 'too_many_rooms' }, 429)
      }

      const state = cleanState(body.state)
      if (!state) return json({ error: 'invalid_state' }, 400)

      const pin = body.pin === undefined ? null : cleanPin(body.pin)
      if (body.pin !== undefined && !pin) return json({ error: 'invalid_pin' }, 400)
      const pinRecord = pin ? await makePinRecord(pin) : null

      for (let attempt = 0; attempt < 8; attempt += 1) {
        const code = makeCode()
        const probe = await callRoom(env, code, { op: 'exists' })
        if (probe.status === 200 && (probe.payload as { exists?: boolean }).exists) continue

        const saved = await callRoom(env, code, { op: 'write', state })
        if (saved.status !== 200) return json({ error: 'storage_failed' }, 500)
        if (pinRecord) {
          const locked = await callRoom(env, code, { op: 'lock', newPin: pin as string })
          if (locked.status !== 200) return json({ error: 'storage_failed' }, 500)
        }
        count(CREATE_COUNTS, client, CREATE_WINDOW_MS)
        return json({ code, state, locked: Boolean(pinRecord), skipped: countSkipped(body.state) })
      }
      return json({ error: 'could_not_allocate_code' }, 503)
    }

    const code = typeof body.code === 'string' ? body.code.toUpperCase() : ''
    if (!CODE_PATTERN.test(code)) return json({ error: 'invalid_code' }, 400)

    const pin = typeof body.pin === 'string' ? body.pin : undefined
    const isWrite = body.action === 'put'

    if (body.action === 'get' || body.action === 'put') {
      if (overLimit(LOOKUP_FAILURES, client, LOOKUP_LIMIT)) {
        return json({ error: 'too_many_attempts' }, 429)
      }

      const op = isWrite ? 'write' : 'read'
      const result = await callRoom(env, code, { op, pin, state: body.state })

      if (result.status === 404) count(LOOKUP_FAILURES, client, LOOKUP_WINDOW_MS)

      if (isWrite && result.status === 200) {
        const payload = result.payload as { state?: StoredState; locked?: boolean; skipped?: number }
        return json({ state: payload.state, locked: payload.locked, skipped: payload.skipped ?? 0 })
      }
      return json(result.payload, result.status)
    }

    if (body.action === 'lock' || body.action === 'unlock' || body.action === 'delete') {
      const op = body.action === 'lock' ? 'lock' : body.action === 'unlock' ? 'unlock' : 'delete'
      const newPin = typeof body.newPin === 'string' ? body.newPin : undefined
      const result = await callRoom(env, code, { op, pin, newPin })
      return json(result.payload, result.status)
    }

    return json({ error: 'unknown_action' }, 400)
  },
}
