import {
  MAX_BOARD_GRIDS,
  MAX_BOARD_ITEMS,
  MAX_BOARD_IMAGE_TOTAL,
  boardImageChars,
  isBoardGrid,
  isBoardGridItem,
  isBoardItem,
} from './board'
import {
  MAX_BOOKMARK_TITLE,
  MAX_BOOKMARK_URL,
  MAX_BOOKMARKS,
  MAX_EVENTS,
  MAX_TEMPLATES,
  MAX_TEMPLATE_ITEMS,
  MAX_TEMPLATE_ITEM,
  MAX_TEMPLATE_NAME,
  MAX_EVENT_NOTE,
  MAX_EVENT_TITLE,
  MAX_HABITS,
  MAX_HABIT_NAME,
  MAX_NOTE_LENGTH,
  emptyState,
  isBookmarkUrl,
  isDayKey,
  isEventColor,
  isEventTime,
  isHabitAccent,
  isHabitTarget,
  isRepeatRule,
  normalizeState,
  pruneDeleted,
  type HabitMark,
  type SyncBookmark,
  type SyncEvent,
  type SyncHabit,
  type SyncState,
  type SyncTask,
  type SyncTemplate,
} from './merge'

export type { SyncBookmark, SyncEvent, SyncHabit, SyncState, SyncTask, SyncTemplate }
export { emptyState, normalizeState, pruneDeleted }

export const SYNC_API = '/api/sync'

/** The optional unlock code that protects a sync. */
export const PIN_MIN_LENGTH = 6
export const PIN_MAX_LENGTH = 64

export function isValidPin(pin: string): boolean {
  const value = pin.trim()
  return value.length >= PIN_MIN_LENGTH && value.length <= PIN_MAX_LENGTH
}

export type SyncErrorCode =
  | 'pin_required'
  | 'wrong_pin'
  | 'too_many_pin_attempts'
  | 'too_many_attempts'
  | 'too_many_rooms'
  | 'not_found'
  | 'unknown'

export type SyncReply = {
  ok: boolean
  status: number
  code?: string
  state?: SyncState
  locked?: boolean
  error?: SyncErrorCode
}

export function readSyncError(value: unknown): SyncErrorCode {
  const known: SyncErrorCode[] = [
    'pin_required',
    'wrong_pin',
    'too_many_pin_attempts',
    'too_many_attempts',
    'too_many_rooms',
    'not_found',
  ]
  if (typeof value !== 'string') return 'unknown'
  return (known as string[]).includes(value) ? (value as SyncErrorCode) : 'unknown'
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 6

export function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODE_LENGTH)
}

export function makeCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH)
  crypto.getRandomValues(bytes)
  let code = ''
  for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length]
  return code
}

function isTask(value: unknown): value is SyncTask {
  if (!value || typeof value !== 'object') return false
  const task = value as Partial<SyncTask>
  return (
    typeof task.id === 'string' &&
    task.id.length > 0 &&
    typeof task.text === 'string' &&
    typeof task.done === 'boolean' &&
    // Older saved states have no day at all; undefined normalises to null later.
    (task.day === undefined || task.day === null || typeof task.day === 'string') &&
    // A task saved before repeating tasks has no rule at all.
    (task.repeat === undefined || task.repeat === null || isRepeatRule(task.repeat)) &&
    // Scheduling a task is newer than the oldest states; absent is valid.
    (task.time === undefined || task.time === null || isEventTime(task.time)) &&
    (task.endTime === undefined || task.endTime === null || isEventTime(task.endTime))
  )
}

export function isValidState(value: unknown): value is SyncState {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<SyncState>
  if (candidate.calendar !== null && typeof candidate.calendar !== 'string') return false
  if (typeof candidate.calendar === 'string' && !candidate.calendar.startsWith('https://')) {
    return false
  }
  if (!Array.isArray(candidate.tasks) || !candidate.tasks.every(isTask)) return false
  if (candidate.tasks.length > 500) return false
  if (typeof candidate.orderAt !== 'number' || !Number.isFinite(candidate.orderAt)) return false
  /* A state saved by a version without the note has no fields at all; that is
     valid and becomes an empty note. A present-but-wrong note is not. */
  if (candidate.note !== undefined && typeof candidate.note !== 'string') return false
  if (candidate.note !== undefined && candidate.note.length > MAX_NOTE_LENGTH) return false
  if (candidate.noteAt !== undefined && (typeof candidate.noteAt !== 'number' || !Number.isFinite(candidate.noteAt))) {
    return false
  }
  /* Bookmarks are optional on an older state, but a present list must be sane:
     an address that is not http(s) is never shown as a link. */
  if (candidate.bookmarks !== undefined) {
    if (!Array.isArray(candidate.bookmarks) || candidate.bookmarks.length > MAX_BOOKMARKS) {
      return false
    }
    const ids = new Set<string>()
    for (const mark of candidate.bookmarks) {
      if (!mark || typeof mark !== 'object') return false
      const row = mark as Partial<SyncBookmark>
      if (typeof row.id !== 'string' || row.id.length === 0 || row.id.length > 100) return false
      if (ids.has(row.id)) return false
      ids.add(row.id)
      if (typeof row.title !== 'string' || row.title.length === 0) return false
      if (row.title.length > MAX_BOOKMARK_TITLE) return false
      if (!isBookmarkUrl(row.url) || row.url.length > MAX_BOOKMARK_URL) return false
      if (typeof row.updatedAt !== 'number' || !Number.isFinite(row.updatedAt)) return false
    }
  }
  if (candidate.bookmarksAt !== undefined && (typeof candidate.bookmarksAt !== 'number' || !Number.isFinite(candidate.bookmarksAt))) {
    return false
  }
  if (candidate.bookmarksDeleted !== undefined) {
    if (!candidate.bookmarksDeleted || typeof candidate.bookmarksDeleted !== 'object') return false
    if (
      !Object.values(candidate.bookmarksDeleted).every(
        (stamp) => typeof stamp === 'number' && Number.isFinite(stamp),
      )
    ) {
      return false
    }
  }
  /* Habits: optional on an older state, but a present row must be sane. A day
     mark is `habitId:YYYY-MM-DD`, so its key is checked as well as its value. */
  if (candidate.habits !== undefined) {
    if (!Array.isArray(candidate.habits) || candidate.habits.length > MAX_HABITS) return false
    const ids = new Set<string>()
    for (const habit of candidate.habits) {
      if (!habit || typeof habit !== 'object') return false
      const row = habit as Partial<SyncHabit>
      if (typeof row.id !== 'string' || row.id.length === 0 || row.id.length > 100) return false
      if (ids.has(row.id)) return false
      ids.add(row.id)
      if (typeof row.name !== 'string') return false
      const name = row.name.trim()
      if (name.length === 0 || name.length > MAX_HABIT_NAME) return false
      if (row.target !== undefined && !isHabitTarget(row.target)) return false
      if (row.accent !== undefined && !isHabitAccent(row.accent)) return false
      if (typeof row.updatedAt !== 'number' || !Number.isFinite(row.updatedAt)) return false
    }
  }
  if (candidate.habitsAt !== undefined && (typeof candidate.habitsAt !== 'number' || !Number.isFinite(candidate.habitsAt))) {
    return false
  }
  if (candidate.habitsDeleted !== undefined) {
    if (!candidate.habitsDeleted || typeof candidate.habitsDeleted !== 'object') return false
    if (
      !Object.values(candidate.habitsDeleted).every(
        (stamp) => typeof stamp === 'number' && Number.isFinite(stamp),
      )
    ) {
      return false
    }
  }
  if (candidate.habitMarks !== undefined) {
    if (!candidate.habitMarks || typeof candidate.habitMarks !== 'object') return false
    for (const [key, value] of Object.entries(candidate.habitMarks as Record<string, HabitMark>)) {
      const cut = key.lastIndexOf(':')
      if (cut <= 0 || !isDayKey(key.slice(cut + 1))) return false
      if (!value || typeof value !== 'object') return false
      if (typeof value.done !== 'boolean') return false
      if (typeof value.at !== 'number' || !Number.isFinite(value.at)) return false
    }
  }
  /* Events: optional on an older state, but a present row must be complete and
     its day must exist, or it would never appear in the month grid. */
  if (candidate.events !== undefined) {
    if (!Array.isArray(candidate.events) || candidate.events.length > MAX_EVENTS) return false
    const ids = new Set<string>()
    for (const event of candidate.events) {
      if (!event || typeof event !== 'object') return false
      const row = event as Partial<SyncEvent>
      if (typeof row.id !== 'string' || row.id.length === 0 || row.id.length > 100) return false
      if (ids.has(row.id)) return false
      ids.add(row.id)
      if (typeof row.title !== 'string') return false
      const title = row.title.trim()
      if (title.length === 0 || title.length > MAX_EVENT_TITLE) return false
      if (!isDayKey(row.day)) return false
      if (row.time !== null && row.time !== undefined && !isEventTime(row.time)) return false
      if (row.endTime !== null && row.endTime !== undefined && !isEventTime(row.endTime)) {
        return false
      }
      if (row.repeat !== null && row.repeat !== undefined && !isRepeatRule(row.repeat)) {
        return false
      }
      if (row.color !== null && row.color !== undefined && !isEventColor(row.color)) {
        return false
      }
      if (
        row.endDay !== null &&
        row.endDay !== undefined &&
        (!isDayKey(row.endDay) || row.endDay < row.day)
      ) {
        return false
      }
      if (row.note !== undefined && (typeof row.note !== 'string' || row.note.length > MAX_EVENT_NOTE)) {
        return false
      }
      if (typeof row.updatedAt !== 'number' || !Number.isFinite(row.updatedAt)) return false
    }
  }
  if (candidate.eventsDeleted !== undefined) {
    if (!candidate.eventsDeleted || typeof candidate.eventsDeleted !== 'object') return false
    if (
      !Object.values(candidate.eventsDeleted).every(
        (stamp) => typeof stamp === 'number' && Number.isFinite(stamp),
      )
    ) {
      return false
    }
  }
  /* Templates: optional like the other surfaces, but a present row must be
     complete. An empty template would be a chip that adds nothing. */
  if (candidate.templates !== undefined) {
    if (!Array.isArray(candidate.templates) || candidate.templates.length > MAX_TEMPLATES) {
      return false
    }
    const ids = new Set<string>()
    for (const template of candidate.templates) {
      if (!template || typeof template !== 'object') return false
      const row = template as Partial<SyncTemplate>
      if (typeof row.id !== 'string' || row.id.length === 0 || row.id.length > 100) return false
      if (ids.has(row.id)) return false
      ids.add(row.id)
      if (typeof row.name !== 'string') return false
      const name = row.name.trim()
      if (name.length === 0 || name.length > MAX_TEMPLATE_NAME) return false
      if (!Array.isArray(row.items) || row.items.length === 0) return false
      if (row.items.length > MAX_TEMPLATE_ITEMS) return false
      for (const item of row.items) {
        if (typeof item !== 'string') return false
        const text = item.trim()
        if (text.length === 0 || text.length > MAX_TEMPLATE_ITEM) return false
      }
      if (typeof row.updatedAt !== 'number' || !Number.isFinite(row.updatedAt)) return false
    }
  }
  if (candidate.templatesDeleted !== undefined) {
    if (!candidate.templatesDeleted || typeof candidate.templatesDeleted !== 'object') return false
    if (
      !Object.values(candidate.templatesDeleted).every(
        (stamp) => typeof stamp === 'number' && Number.isFinite(stamp),
      )
    ) {
      return false
    }
  }
  /* The vision board is optional like the other surfaces. A present board must
     be complete: a picture without a source, or a box that cannot be drawn, is
     a real error and not something to guess about. The pictures share a byte
     budget so the sync body stays under the Worker's limit. */
  if (candidate.board !== undefined) {
    if (!Array.isArray(candidate.board) || candidate.board.length > MAX_BOARD_ITEMS) return false
    const boardIds = new Set<string>()
    for (const item of candidate.board) {
      if (!isBoardItem(item)) return false
      if (boardIds.has(item.id)) return false
      boardIds.add(item.id)
    }
    if (boardImageChars(candidate.board) > MAX_BOARD_IMAGE_TOTAL) return false
  }
  if (candidate.boardAt !== undefined) {
    if (typeof candidate.boardAt !== 'number' || !Number.isFinite(candidate.boardAt)) return false
  }
  /* The grid is optional too, but a present one must have a real size and a
     known area: a 0×0 grid would draw nothing and swallow every tap. */
  if (candidate.grid !== undefined && !isBoardGrid(candidate.grid)) return false
  if (candidate.gridAt !== undefined) {
    if (typeof candidate.gridAt !== 'number' || !Number.isFinite(candidate.gridAt)) return false
  }
  /* The list of grids follows the board. Every row must be a real grid, or it
     could draw lines outside the board or swallow a tap. */
  if (candidate.grids !== undefined) {
    if (!Array.isArray(candidate.grids) || candidate.grids.length > MAX_BOARD_GRIDS) return false
    if (!candidate.grids.every(isBoardGridItem)) return false
  }
  if (candidate.gridsAt !== undefined) {
    if (typeof candidate.gridsAt !== 'number' || !Number.isFinite(candidate.gridsAt)) return false
  }
  if (!candidate.deleted || typeof candidate.deleted !== 'object') return false
  return Object.values(candidate.deleted).every(
    (stamp) => typeof stamp === 'number' && Number.isFinite(stamp),
  )
}
