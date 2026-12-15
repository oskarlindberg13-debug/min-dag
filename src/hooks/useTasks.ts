import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  MAX_BOARD_GRIDS,
  MAX_BOARD_ITEMS,
  readGrids,
  type BoardGridItem,
  type BoardItem,
} from '../lib/board'
import {
  MAX_BOOKMARK_TITLE,
  MAX_BOOKMARKS,
  MAX_EVENTS,
  MAX_EVENT_NOTE,
  MAX_EVENT_TITLE,
  HABIT_ACCENTS,
  HABIT_TARGET_MAX,
  MAX_HABITS,
  MAX_HABIT_NAME,
  MAX_NOTE_LENGTH,
  MAX_TASKS,
  MAX_TEMPLATES,
  MAX_TEMPLATE_ITEMS,
  MAX_TEMPLATE_ITEM,
  MAX_TEMPLATE_NAME,
  deltaState,
  isEventTime,
  isHabitAccent,
  isHabitTarget,
  habitMarkKey,
  mergeStates,
  normalizeState,
  pruneDeleted,
  pruneHabitMarks,
  signature,
  type EventColor,
  type HabitAccent,
  type HabitMark,
  type RepeatRule,
  type SyncEvent,
  type SyncBookmark,
  type SyncHabit,
  type SyncState,
  type SyncTask,
  type SyncTemplate,
} from '../lib/merge'
import {
  addDays,
  dayKey,
  isValidDayKey,
  isValidRepeat,
  matchesRepeat,
  nextOccurrenceDay,
  rollTask,
} from '../lib/days'
import { KEYS, readStored, writeStored } from '../lib/storage'
import { isValidState, normalizeCode, readSyncError, type SyncErrorCode } from '../lib/sync'

export type Task = SyncTask

/** How this device's copy relates to the account. There is no third place. */
export type SaveStatus = 'off' | 'loading' | 'saving' | 'ready' | 'error'

export type ImportResult = 'ok' | 'needs_pin' | 'bad_pin' | 'not_found' | 'failed'

/**
 * A row that was just removed from a surface outside the task list, kept with
 * everything needed to put it back: the row itself and, for a habit, its days.
 */
type RemovedRow =
  | { kind: 'event'; label: string; event: SyncEvent }
  | { kind: 'bookmark'; label: string; bookmark: SyncBookmark }
  | { kind: 'habit'; label: string; habit: SyncHabit; marks: Record<string, HabitMark> }
  | { kind: 'template'; label: string; template: SyncTemplate }

/** The account's one state. Every save and every read goes here. */
const STATE_API = '/api/state'
/** Reads an old sync room once, so its code can be retired afterwards. */
const IMPORT_API = '/api/import'

function newId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function now() {
  return Date.now()
}

/**
 * Where a repeating event's next occurrence is. A day already in the past
 * cannot be the next one, so the series starts at its first day from today —
 * the same rule a repeating task follows when its rule is chosen.
 */
function nextEventDay(day: string, repeat: RepeatRule | null, today: string): string {
  if (!repeat || day >= today) return day
  return nextOccurrenceDay(repeat, day, today) ?? day
}

function isTask(value: unknown): value is SyncTask {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as SyncTask).id === 'string' &&
    typeof (value as SyncTask).text === 'string' &&
    typeof (value as SyncTask).done === 'boolean'
  )
}

/**
 * Give every task a real day. A list saved before the week view has no day at
 * all, and a corrupt one could hold "imorgon"; both become undated, which the
 * week view already knows how to show.
 */
/**
 * Drop a repeat rule that this version cannot read, before the state is
 * validated. Throwing away the whole list because one task has a strange rule
 * would lose real work; the task simply stops repeating.
 */
function stripBadRepeats(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value
  const state = value as Record<string, unknown>
  if (!Array.isArray(state.tasks)) return value
  let changed = false
  const tasks = state.tasks.map((item) => {
    if (!item || typeof item !== 'object') return item
    const task = item as Record<string, unknown>
    if (task.repeat === undefined || task.repeat === null || isValidRepeat(task.repeat)) {
      return item
    }
    changed = true
    return { ...task, repeat: null }
  })
  return changed ? { ...state, tasks } : value
}

function withDays(state: SyncState): SyncState {
  let changed = false
  const tasks = state.tasks.map((task) => {
    if (isValidDayKey(task.day)) return task
    if (task.day === null) return task
    changed = true
    return { ...task, day: null }
  })
  return changed ? { ...state, tasks } : state
}

/** Read the saved state, migrating a list from the old key if needed. */
function readState(): SyncState {
  const stored = stripBadRepeats(readStored<unknown>(KEYS.state, null))
  if (isValidState(stored)) return withDays(normalizeState(stored))

  // Migration: older versions stored only texts, without timestamps.
  const legacy = readStored<unknown>(KEYS.tasks, [])
  const legacyCalendar = readStored<unknown>(KEYS.calendar, null)
  const tasks: SyncTask[] = Array.isArray(legacy)
    ? legacy.filter(isTask).map((task) => ({ ...task, day: null, updatedAt: 1 }))
    : []
  const calendar = typeof legacyCalendar === 'string' ? legacyCalendar : null
  return {
    tasks,
    calendar,
    calendarUpdatedAt: calendar ? 1 : null,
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
    orderAt: tasks.length > 0 ? 1 : 0,
    deleted: {},
  }
}

/**
 * A sync code left on this device from before the account. It is read here only
 * so the import field can offer it once; the code itself is never used to save.
 */
function readLegacyCode(): string {
  const stored = readStored<string | null>(KEYS.syncCode, null)
  return typeof stored === 'string' ? normalizeCode(stored) : ''
}

const ERROR_TEXT: Record<SyncErrorCode, string> = {
  pin_required: 'Ange upplåsningskoden för den gamla synken.',
  wrong_pin: 'Fel upplåsningskod. Försök igen.',
  too_many_pin_attempts: 'För många fel koder. Vänta tio minuter och försök igen.',
  too_many_attempts: 'För många försök på kort tid. Vänta några minuter.',
  too_many_rooms: 'För många nya synkar från den här anslutningen. Försök igen senare.',
  not_found: 'Ingen synk hittades med den koden. Kontrollera att den stämmer.',
  unknown: 'Något gick fel. Försök igen om en stund.',
}

export function useTasks(todayKey: string, signedIn: boolean) {
  const [state, setState] = useState<SyncState>(readState)
  const [status, setStatus] = useState<SaveStatus>('off')
  const [syncError, setSyncError] = useState('')
  const [removed, setRemoved] = useState<{ task: SyncTask; index: number } | null>(null)
  /* The old code, offered once in the import field. */
  const [legacyCode] = useState(readLegacyCode)
  /* The last row removed from a surface other than the task list, so a
     mis-tap can be undone. It holds the whole row, because putting it back
     means removing the tombstone and giving it a newer timestamp. */
  const [undoRow, setUndoRow] = useState<RemovedRow | null>(null)
  const undoTimer = useRef<number | null>(null)
  const undoRowTimer = useRef<number | null>(null)
  const mounted = useRef(true)

  /* The newest state this device has seen, readable without waiting for React. */
  const stateRef = useRef(state)
  stateRef.current = state

  /* The day the page believes it is. A repeating task is rolled against this,
     so the roll follows midnight without the caller passing a new value. */
  const todayRef = useRef(todayKey)
  todayRef.current = todayKey

  /* Bumped on every local edit. A pull that started before an edit must not be
     applied on top of it, or the edit can be replaced by an older copy. */
  const editEpoch = useRef(0)
  /* Which edit the in-flight save was based on. */
  const editEpochSnapshot = useRef(0)
  /* The newest local edit that has been queued for upload. */
  const pushedEpoch = useRef(0)
  /* The last full state the server confirmed, so a later push can send only the
     parts it has not seen. Null until the first successful read or write. */
  const remoteRef = useRef<SyncState | null>(null)
  /* A push that still failed after the retries, so the UI can be honest. */
  const [syncTrouble, setSyncTrouble] = useState(false)
  const pushTimer = useRef<number | null>(null)
  const pushWanted = useRef(false)
  const saving = useRef(false)
  /* True only after a save actually failed, so the leave-warning is honest. */
  const unsaved = useRef(false)
  const schedulePushRef = useRef<() => void>(() => undefined)
  const signedInRef = useRef(signedIn)
  signedInRef.current = signedIn

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  /* ---------- persistence: always write the newest state, immediately ---------- */

  useEffect(() => {
    writeStored(KEYS.state, state)
  }, [state])

  useEffect(() => {
    return () => {
      if (undoTimer.current) window.clearTimeout(undoTimer.current)
      if (undoRowTimer.current) window.clearTimeout(undoRowTimer.current)
      if (pushTimer.current) window.clearTimeout(pushTimer.current)
    }
  }, [])

  /* ---------- local edits mark their own timestamps ---------- */

  const edit = useCallback((change: (current: SyncState) => SyncState) => {
    editEpoch.current += 1
    setState((current) => change(current))
  }, [])

  /* ---------- repeating tasks: one place moves them forward ---------- */

  /**
   * Move every repeating task whose day has passed to its next occurrence.
   * Pure: returns the same object when nothing changed, so it is cheap to call
   * after a pull and on every midnight tick.
   */
  const rollAll = useCallback((current: SyncState): SyncState => {
    const at = now()
    let changed = false
    const tasks = current.tasks.map((task) => {
      const next = rollTask(task, todayRef.current, at)
      if (!next) return task
      changed = true
      return next
    })
    /* Events are not rolled: a repeating event keeps its first day, and the
       views draw every day the rule matches. Rolling it would move the start
       of the series and hide the days it already happened on. */
    return changed ? { ...current, tasks } : current
  }, [])

  /* Roll on load and when the clock passes midnight. This is a real edit, so it
     reaches the account like any other change and the other device lands on the
     same day. */
  useEffect(() => {
    const current = stateRef.current
    const next = rollAll(current)
    if (next === current) return
    editEpoch.current += 1
    setState(next)
  }, [todayKey, rollAll])

  /* ---------- network ---------- */

  const request = useCallback(async (path: string, init?: RequestInit) => {
    const response = await fetch(path, {
      cache: 'no-store',
      ...init,
      headers: {
        accept: 'application/json',
        ...(init?.headers as Record<string, string> | undefined),
      },
    })
    let data: Record<string, unknown> = {}
    try {
      data = (await response.json()) as Record<string, unknown>
    } catch {
      data = {}
    }
    return { status: response.status, data }
  }, [])

  /**
   * Send the local copy to the account. The server merges it with what it
   * already has, so an older copy can never delete newer work. Returns 'ok',
   * 'retry', 'busy' or 'stop'.
   */
  const send = useCallback(async (): Promise<'ok' | 'retry' | 'busy' | 'stop'> => {
    if (saving.current) {
      // Another save is in flight. It will carry this edit too, so wait
      // quietly instead of reporting a failure that never happened.
      pushWanted.current = true
      return 'busy'
    }
    saving.current = true
    setStatus('saving')
    try {
      const mine = stateRef.current
      const { status: httpStatus, data } = await request(STATE_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state: deltaState(mine, remoteRef.current) }),
      })

      if (httpStatus === 401) {
        // The session ended. The list stays here; the panel asks for a new
        // sign-in instead of pretending it saved.
        setStatus('off')
        return 'stop'
      }

      if (httpStatus === 429) {
        setSyncError(ERROR_TEXT.too_many_attempts)
        return 'retry'
      }

      if (httpStatus !== 200 || !isValidState(data.state)) {
        unsaved.current = true
        return 'retry'
      }

      // Adopt the merged result only if nothing was edited while we waited.
      const merged: SyncState = rollAll(data.state)
      const before = signature(mine)
      if (editEpoch.current === editEpochSnapshot.current && signature(stateRef.current) === before) {
        setState((current) => (signature(current) === signature(merged) ? current : merged))
      }
      remoteRef.current = merged
      const skipped = typeof data.skipped === 'number' ? data.skipped : 0
      setSyncError(
        skipped > 0
          ? `Hela listan kunde inte sparas: ${skipped} uppgift${skipped === 1 ? '' : 'er'} hade fel format. Övriga sparas.`
          : '',
      )
      setSyncTrouble(false)
      unsaved.current = false
      return 'ok'
    } catch {
      unsaved.current = true
      return 'retry'
    } finally {
      saving.current = false
    }
  }, [request, rollAll])

  /** Read the account's copy and merge it into the local one. */
  const pull = useCallback(async (): Promise<boolean> => {
    const { status: httpStatus, data } = await request(STATE_API)

    if (httpStatus === 401) {
      setStatus('off')
      return false
    }

    if (httpStatus === 429) {
      setSyncError(ERROR_TEXT.too_many_attempts)
      throw new Error('too_many_attempts')
    }

    if (httpStatus !== 200 || !isValidState(data.state)) throw new Error('pull_failed')

    remoteRef.current = data.state
    setSyncTrouble(false)
    setSyncError('')

    /* Roll what came in too: another device may have gone to sleep before its
       own day ended, leaving a task on a day that is already gone. */
    const merged = rollAll(mergeStates(stateRef.current, data.state))
    if (signature(merged) !== signature(stateRef.current)) setState(merged)
    if (!saving.current && !pushWanted.current) setStatus('ready')

    // If we had something the account did not, push it back up.
    if (signature(merged) !== signature(data.state)) {
      schedulePushRef.current()
    }
    return true
  }, [request, rollAll])

  /* ---------- the save loop: retries until the account has our copy ---------- */

  const schedulePush = useCallback(() => {
    if (!signedInRef.current) return
    pushWanted.current = true
    if (pushTimer.current) window.clearTimeout(pushTimer.current)

    const attempt = async (tries: number) => {
      if (!pushWanted.current || !mounted.current) return
      pushWanted.current = false
      editEpochSnapshot.current = editEpoch.current
      const result = await send()
      if (!mounted.current) return
      if (result === 'ok') {
        setStatus('ready')
        setSyncTrouble(false)
        if (pushWanted.current) void attempt(tries)
        return
      }
      if (result === 'stop') return
      if (result === 'busy') {
        pushWanted.current = true
        window.setTimeout(() => void attempt(tries), 400)
        return
      }
      setStatus('error')
      setSyncTrouble(tries >= 2)
      setSyncError('Kunde inte spara. Ändringarna finns kvar här och skickas igen.')
      if (tries < 6) {
        // Back off: 1s, 2s, 4s, 8s, 16s, 30s.
        const wait = Math.min(30_000, 1000 * 2 ** tries)
        pushWanted.current = true
        window.setTimeout(() => void attempt(tries + 1), wait)
      } else {
        pushWanted.current = true
        window.setTimeout(() => void attempt(0), 60_000)
      }
    }

    pushTimer.current = window.setTimeout(() => void attempt(0), 500)
  }, [send])

  schedulePushRef.current = schedulePush

  /* Push after a local edit, never after a pull (a pull has nothing new to send). */
  useEffect(() => {
    if (!signedIn) return
    if (pushedEpoch.current === editEpoch.current) return
    pushedEpoch.current = editEpoch.current
    schedulePush()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, signedIn])

  /* ---------- signed in or not ---------- */

  useEffect(() => {
    if (signedIn) {
      setStatus((current) => (current === 'off' ? 'loading' : current))
      return
    }
    /* Signed out: nothing leaves this device. The list itself is untouched, so
       signing in again brings it back to the account. */
    pushWanted.current = false
    if (pushTimer.current) window.clearTimeout(pushTimer.current)
    remoteRef.current = null
    unsaved.current = false
    setStatus('off')
    setSyncError('')
    setSyncTrouble(false)
  }, [signedIn])

  /* Try again when the tab comes back online. */
  useEffect(() => {
    const onOnline = () => {
      setSyncError('')
      schedulePush()
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [schedulePush])

  /* ---------- refresh when the tab comes back ---------- */

  useEffect(() => {
    if (!signedIn) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      pull().catch(() => undefined)
    }
    document.addEventListener('visibilitychange', onVisible)
    // Fetch right away, so a device that opens signed in shows the account's
    // list immediately instead of waiting for the first poll.
    pull().catch(() => undefined)
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') pull().catch(() => undefined)
    }, 20_000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(interval)
    }
  }, [signedIn, pull])

  /* Warn before leaving with unsaved changes. */
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!unsaved.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  /* ---------- the old sync code: read it once, then retire it ---------- */

  const importCode = useCallback(
    async (raw: string, unlockPin?: string): Promise<ImportResult> => {
      const code = normalizeCode(raw)
      if (code.length !== 6) {
        setSyncError('En synkkod består av sex tecken.')
        return 'failed'
      }
      setSyncError('')
      try {
        const { status: httpStatus, data } = await request(IMPORT_API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code, pin: unlockPin || undefined }),
        })

        if (httpStatus === 401) {
          setSyncError('Logga in först, sedan kan du läsa in den gamla synken.')
          return 'failed'
        }

        if (httpStatus === 403) {
          const reason = readSyncError(data.error)
          setSyncError(ERROR_TEXT[reason])
          return reason === 'pin_required' ? 'needs_pin' : 'bad_pin'
        }

        if (httpStatus === 404) {
          setSyncError(ERROR_TEXT.not_found)
          return 'not_found'
        }

        if (httpStatus !== 200 || !isValidState(data.state)) {
          setSyncError(
            httpStatus === 429 ? ERROR_TEXT[readSyncError(data.error)] : ERROR_TEXT.unknown,
          )
          return 'failed'
        }

        /* The room merges into the account on the server. Merge the answer into
           this device as well, so every surface shows the imported work. */
        const merged = rollAll(mergeStates(stateRef.current, data.state))
        setState(merged)
        remoteRef.current = data.state
        setSyncError('')
        /* The old code has done its job here. Retire it so the next visit does
           not offer it again. */
        try {
          localStorage.removeItem(KEYS.syncCode)
          localStorage.removeItem(KEYS.syncPin)
        } catch {
          /* private mode: nothing to clean */
        }
        if (signature(merged) !== signature(data.state)) schedulePush()
        return 'ok'
      } catch {
        setSyncError(ERROR_TEXT.unknown)
        return 'failed'
      }
    },
    [request, rollAll, schedulePush],
  )

  /* ---------- task actions ---------- */

  const scheduleUndoExpiry = useCallback(() => {
    if (undoTimer.current) window.clearTimeout(undoTimer.current)
    undoTimer.current = window.setTimeout(() => setRemoved(null), 7000)
  }, [])

  /** Offer an undo for a removed row, and take the offer back later. */
  const showUndo = useCallback((row: RemovedRow) => {
    setUndoRow(row)
    if (undoRowTimer.current) window.clearTimeout(undoRowTimer.current)
    undoRowTimer.current = window.setTimeout(() => setUndoRow(null), 8000)
  }, [])

  const dismissUndo = useCallback(() => {
    if (undoRowTimer.current) window.clearTimeout(undoRowTimer.current)
    setUndoRow(null)
  }, [])

  /**
   * Put the last removed row back. The row gets a fresh timestamp, which is
   * newer than the tombstone it left behind, so the restore travels to the
   * other device instead of being wiped out by the removal.
   */
  const undoLastRemoved = useCallback(() => {
    const row = undoRow
    if (!row) return
    const at = now()
    edit((current) => {
      if (row.kind === 'event') {
        if (current.events.some((event) => event.id === row.event.id)) return current
        const deleted = { ...current.eventsDeleted }
        delete deleted[row.event.id]
        return {
          ...current,
          events: [...current.events, { ...row.event, updatedAt: at }],
          eventsDeleted: deleted,
        }
      }
      if (row.kind === 'bookmark') {
        if (current.bookmarks.some((mark) => mark.id === row.bookmark.id)) return current
        const deleted = { ...current.bookmarksDeleted }
        delete deleted[row.bookmark.id]
        return {
          ...current,
          bookmarks: [...current.bookmarks, { ...row.bookmark, updatedAt: at }],
          bookmarksAt: at,
          bookmarksDeleted: deleted,
        }
      }
      if (row.kind === 'habit') {
        if (current.habits.some((habit) => habit.id === row.habit.id)) return current
        const deleted = { ...current.habitsDeleted }
        delete deleted[row.habit.id]
        return {
          ...current,
          habits: [...current.habits, { ...row.habit, updatedAt: at }],
          habitsAt: at,
          habitsDeleted: deleted,
          habitMarks: { ...current.habitMarks, ...row.marks },
        }
      }
      if (current.templates.some((template) => template.id === row.template.id)) return current
      const deleted = { ...current.templatesDeleted }
      delete deleted[row.template.id]
      return {
        ...current,
        templates: [...current.templates, { ...row.template, updatedAt: at }],
        templatesAt: at,
        templatesDeleted: deleted,
      }
    })
    dismissUndo()
  }, [undoRow, edit, dismissUndo])

  const addTask = useCallback(
    (raw: string, day?: string | null) => {
      const text = raw.trim().replace(/\s+/g, ' ')
      if (!text) return
      const at = now()
      const target = day === undefined ? dayKey(new Date()) : isValidDayKey(day) ? day : null
      edit((current) => ({
        ...current,
        tasks: [
          ...current.tasks,
          {
            id: newId(),
            text: text.slice(0, 280),
            done: false,
            day: target,
            updatedAt: at,
          },
        ],
        orderAt: current.tasks.length === 0 ? at : current.orderAt,
      }))
    },
    [edit],
  )

  /** Move a task to another day. `null` puts it back in the undated pile. */
  const setTaskDay = useCallback(
    (id: string, day: string | null) => {
      const target = isValidDayKey(day) ? day : null
      edit((current) => ({
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id ? { ...task, day: target, updatedAt: now() } : task,
        ),
      }))
    },
    [edit],
  )

  /**
   * Put a task on a day and a clock time, so it shows in the calendar. This is
   * what the drop from the list, and the "Lägg i kalendern" menu, do.
   * An end that is not after the start becomes no end at all; the dialog
   * refuses that case before it gets here.
   */
  const scheduleTask = useCallback(
    (id: string, day: string, time: string, endTime: string | null) => {
      if (!isValidDayKey(day) || !isEventTime(time)) return
      const end = endTime && isEventTime(endTime) && endTime > time ? endTime : null
      edit((current) => ({
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id ? { ...task, day, time, endTime: end, updatedAt: now() } : task,
        ),
      }))
    },
    [edit],
  )

  /** Take the time away again: the task stays on its day, in the list only. */
  const clearTaskTime = useCallback(
    (id: string) => {
      edit((current) => ({
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id ? { ...task, time: null, endTime: null, updatedAt: now() } : task,
        ),
      }))
    },
    [edit],
  )

  /** Move every task that has no day onto one, e.g. "put these on today". */
  const setUndatedDay = useCallback(
    (day: string) => {
      if (!isValidDayKey(day)) return
      const at = now()
      edit((current) => ({
        ...current,
        tasks: current.tasks.map((task) =>
          task.day === null ? { ...task, day, updatedAt: at } : task,
        ),
      }))
    },
    [edit],
  )

  const toggleTask = useCallback(
    (id: string) => {
      edit((current) => ({
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id ? { ...task, done: !task.done, updatedAt: now() } : task,
        ),
      }))
    },
    [edit],
  )

  /**
   * Make a task repeat, or stop it repeating with `null`.
   *
   * A rule needs a day, because `day` is the next occurrence. A task in the
   * undated pile therefore gets today as its first occurrence, and a weekly
   * rule that lands on another weekday starts on the next such weekday.
   */
  const setTaskRepeat = useCallback(
    (id: string, repeat: RepeatRule | null) => {
      edit((current) => ({
        ...current,
        tasks: current.tasks.map((task) => {
          if (task.id !== id) return task
          if (!repeat) return { ...task, repeat: null, updatedAt: now() }
          const rule = isValidRepeat(repeat) ? repeat : null
          if (!rule) return task
          /* Keep the day when it is still ahead and already belongs to the
             series. Otherwise start at the next occurrence: today for a daily
             rule, the next weekday or the next matching weekday. */
          const current = task.day
          let day = current
          if (!current || current < todayRef.current || !matchesRepeat(rule, current)) {
            const after =
              current && current >= todayRef.current ? current : addDays(todayRef.current, -1)
            day = nextOccurrenceDay(rule, after, todayRef.current)
          }
          return { ...task, repeat: rule, day, done: false, updatedAt: now() }
        }),
      }))
    },
    [edit],
  )

  const updateTask = useCallback(
    (id: string, raw: string) => {
      const text = raw.trim().replace(/\s+/g, ' ')
      if (!text) return
      edit((current) => ({
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id ? { ...task, text: text.slice(0, 280), updatedAt: now() } : task,
        ),
      }))
    },
    [edit],
  )

  const removeTask = useCallback(
    (id: string) => {
      const index = stateRef.current.tasks.findIndex((task) => task.id === id)
      if (index === -1) return
      setRemoved({ task: stateRef.current.tasks[index], index })
      const at = now()
      edit((current) => ({
        ...current,
        tasks: current.tasks.filter((task) => task.id !== id),
        deleted: pruneDeleted({ ...current.deleted, [id]: at }),
        orderAt: at,
      }))
      scheduleUndoExpiry()
    },
    [edit, scheduleUndoExpiry],
  )

  const undoRemove = useCallback(() => {
    if (!removed) return
    const { task, index } = removed
    edit((current) => {
      if (current.tasks.some((item) => item.id === task.id)) return current
      const restored: SyncTask = { ...task, updatedAt: now() }
      const deleted = { ...current.deleted }
      delete deleted[task.id]
      const tasks = [...current.tasks]
      tasks.splice(Math.min(index, tasks.length), 0, restored)
      return { ...current, tasks, deleted, orderAt: now() }
    })
    setRemoved(null)
    if (undoTimer.current) window.clearTimeout(undoTimer.current)
  }, [removed, edit])

  const clearCompleted = useCallback(() => {
    const at = now()
    edit((current) => {
      const deleted = { ...current.deleted }
      for (const task of current.tasks) {
        if (task.done) deleted[task.id] = at
      }
      return {
        ...current,
        tasks: current.tasks.filter((task) => !task.done),
        deleted: pruneDeleted(deleted),
        orderAt: at,
      }
    })
  }, [edit])

  const reorder = useCallback(
    (next: SyncTask[]) => {
      edit((current) => ({ ...current, tasks: next, orderAt: now() }))
    },
    [edit],
  )

  const moveTask = useCallback(
    (draggedId: string, targetId: string, place: 'before' | 'after') => {
      if (draggedId === targetId) return
      const current = stateRef.current.tasks
      const from = current.findIndex((task) => task.id === draggedId)
      if (from === -1 || !current.some((task) => task.id === targetId)) return
      const next = [...current]
      const [moved] = next.splice(from, 1)
      let to = next.findIndex((task) => task.id === targetId)
      if (place === 'after') to += 1
      next.splice(to, 0, moved)
      reorder(next)
    },
    [reorder],
  )

  const stepTask = useCallback(
    (id: string, direction: -1 | 1) => {
      const current = stateRef.current.tasks
      const index = current.findIndex((task) => task.id === id)
      const target = index + direction
      if (index === -1 || target < 0 || target >= current.length) return
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      reorder(next)
    },
    [reorder],
  )

  const setCalendar = useCallback(
    (next: string | null) => {
      const at = now()
      edit((current) => ({ ...current, calendar: next, calendarUpdatedAt: at }))
    },
    [edit],
  )

  /* The vision board is saved as one list: a drag, a new picture and a removal
     are all the same kind of edit, and the newest list wins. The timestamp is
     what tells a push which copy is newer. */
  const setBoard = useCallback(
    (items: BoardItem[]) => {
      const at = now()
      edit((current) => ({
        ...current,
        board: items.slice(0, MAX_BOARD_ITEMS),
        boardAt: at,
      }))
    },
    [edit],
  )

  /* The grids are a small choice of their own, so they get their own stamp:
     adding or moving a grid does not rewrite a picture on another device. The
     whole list is saved at once, so two grids always agree with each other. */
  const setBoardGrids = useCallback(
    (grids: BoardGridItem[]) => {
      const at = now()
      edit((current) => ({
        ...current,
        grids: grids.slice(0, MAX_BOARD_GRIDS),
        gridsAt: at,
      }))
    },
    [edit],
  )

  const setNote = useCallback(
    (text: string) => {
      const next = text.slice(0, MAX_NOTE_LENGTH)
      const at = now()
      /* Typing must not create an edit when nothing changed, or a pull could
         be overwritten by a keystroke that did not alter the text. */
      edit((current) =>
        current.note === next ? current : { ...current, note: next, noteAt: at },
      )
    },
    [edit],
  )

  /* ---------- bookmarks: a small, ordered list of links ---------- */

  const addBookmark = useCallback(
    (title: string, url: string) => {
      const cleanTitle = title.trim().slice(0, MAX_BOOKMARK_TITLE)
      const cleanUrl = url.trim()
      if (!cleanTitle || !cleanUrl) return false
      const at = now()
      const mark: SyncBookmark = { id: newId(), title: cleanTitle, url: cleanUrl, updatedAt: at }
      edit((current) => {
        if (current.bookmarks.length >= MAX_BOOKMARKS) return current
        return {
          ...current,
          bookmarks: [...current.bookmarks, mark],
          bookmarksAt: at,
        }
      })
      return true
    },
    [edit],
  )

  const removeBookmark = useCallback(
    (id: string) => {
      const at = now()
      const mark = stateRef.current.bookmarks.find((row) => row.id === id)
      if (!mark) return
      showUndo({ kind: 'bookmark', label: mark.title, bookmark: mark })
      edit((current) => {
        if (!current.bookmarks.some((row) => row.id === id)) return current
        return {
          ...current,
          bookmarks: current.bookmarks.filter((row) => row.id !== id),
          bookmarksDeleted: pruneDeleted({ ...current.bookmarksDeleted, [id]: at }),
          bookmarksAt: at,
        }
      })
    },
    [edit, showUndo],
  )

  const moveBookmark = useCallback(
    (id: string, direction: -1 | 1) => {
      const at = now()
      edit((current) => {
        const index = current.bookmarks.findIndex((mark) => mark.id === id)
        const target = index + direction
        if (index === -1 || target < 0 || target >= current.bookmarks.length) return current
        const next = [...current.bookmarks]
        ;[next[index], next[target]] = [next[target], next[index]]
        return { ...current, bookmarks: next, bookmarksAt: at }
      })
    },
    [edit],
  )

  /* ---------- habits: a name and a tick per day ---------- */

  const addHabit = useCallback(
    (name: string, options: { target?: number; accent?: HabitAccent } = {}) => {
      const clean = name.trim().slice(0, MAX_HABIT_NAME)
      if (!clean) return false
      if (options.target !== undefined && !isHabitTarget(options.target)) return false
      if (options.accent !== undefined && !isHabitAccent(options.accent)) return false
      const at = now()
      const accent =
        options.accent ?? HABIT_ACCENTS[stateRef.current.habits.length % HABIT_ACCENTS.length] ?? 'sky'
      const target = options.target ?? HABIT_TARGET_MAX
      const habit: SyncHabit = { id: newId(), name: clean, target, accent, updatedAt: at }
      edit((current) => {
        if (current.habits.length >= MAX_HABITS) return current
        return { ...current, habits: [...current.habits, habit], habitsAt: at }
      })
      return true
    },
    [edit],
  )

  /** Change a habit's name, weekly target or colour. The row keeps its id and days. */
  const updateHabit = useCallback(
    (id: string, changes: { name?: string; target?: number; accent?: HabitAccent }) => {
      const cleanName =
        changes.name === undefined ? undefined : changes.name.trim().slice(0, MAX_HABIT_NAME)
      if (cleanName !== undefined && !cleanName) return false
      if (changes.target !== undefined && !isHabitTarget(changes.target)) return false
      if (changes.accent !== undefined && !isHabitAccent(changes.accent)) return false
      if (!stateRef.current.habits.some((habit) => habit.id === id)) return false
      const at = now()
      edit((current) => {
        const index = current.habits.findIndex((habit) => habit.id === id)
        if (index === -1) return current
        const next: SyncHabit = {
          ...current.habits[index],
          ...(cleanName !== undefined ? { name: cleanName } : {}),
          ...(changes.target !== undefined ? { target: changes.target } : {}),
          ...(changes.accent !== undefined ? { accent: changes.accent } : {}),
          updatedAt: at,
        }
        const habits = [...current.habits]
        habits[index] = next
        return { ...current, habits, habitsAt: at }
      })
      return true
    },
    [edit],
  )

  const removeHabit = useCallback(
    (id: string) => {
      const at = now()
      const habit = stateRef.current.habits.find((row) => row.id === id)
      if (!habit) return
      /* The days go with the habit, so they must come back with it too. */
      const marks = Object.fromEntries(
        Object.entries(stateRef.current.habitMarks).filter(
          ([key]) => key.slice(0, key.lastIndexOf(':')) === id,
        ),
      )
      showUndo({ kind: 'habit', label: habit.name, habit, marks })
      edit((current) => {
        if (!current.habits.some((habit) => habit.id === id)) return current
        /* A removed habit takes its days with it, so a tombstone per day does
           not accumulate for something nobody can see any more. */
        const marks = Object.fromEntries(
          Object.entries(current.habitMarks).filter(
            ([key]) => key.slice(0, key.lastIndexOf(':')) !== id,
          ),
        )
        return {
          ...current,
          habits: current.habits.filter((habit) => habit.id !== id),
          habitsDeleted: pruneDeleted({ ...current.habitsDeleted, [id]: at }),
          habitsAt: at,
          habitMarks: marks,
        }
      })
    },
    [edit],
  )

  /**
   * Tick or untick one day. An untick is a real edit with its own timestamp, so
   * it travels to the other device instead of being undone by its older tick.
   */
  const toggleHabitDay = useCallback(
    (id: string, day: string) => {
      const at = now()
      edit((current) => {
        if (!current.habits.some((habit) => habit.id === id)) return current
        const key = habitMarkKey(id, day)
        const done = !current.habitMarks[key]?.done
        return {
          ...current,
          habitMarks: pruneHabitMarks({ ...current.habitMarks, [key]: { done, at } }),
        }
      })
    },
    [edit],
  )

  /**
   * The template's "clear week": untick every ticked day in the shown week for
   * every habit in one edit. The caller keeps the keys so Undo can restore them.
   */
  const clearHabitWeek = useCallback(
    (days: string[]) => {
      const daySet = new Set(days)
      if (daySet.size === 0) return
      const at = now()
      edit((current) => {
        const nextMarks = { ...current.habitMarks }
        let changed = false
        for (const habit of current.habits) {
          for (const day of daySet) {
            const key = habitMarkKey(habit.id, day)
            if (nextMarks[key]?.done) {
              nextMarks[key] = { done: false, at }
              changed = true
            }
          }
        }
        if (!changed) return current
        return { ...current, habitMarks: pruneHabitMarks(nextMarks) }
      })
    },
    [edit],
  )

  /** Put back the days that "Rensa veckan" unticked, with a fresh timestamp. */
  const restoreHabitMarks = useCallback(
    (keys: string[]) => {
      if (keys.length === 0) return
      const at = now()
      edit((current) => {
        const habitIds = new Set(current.habits.map((habit) => habit.id))
        const nextMarks = { ...current.habitMarks }
        let changed = false
        for (const key of keys) {
          const habitId = key.slice(0, key.lastIndexOf(':'))
          if (!habitIds.has(habitId)) continue
          nextMarks[key] = { done: true, at }
          changed = true
        }
        if (!changed) return current
        return { ...current, habitMarks: pruneHabitMarks(nextMarks) }
      })
    },
    [edit],
  )

  /* ---------- events: the app's own calendar ---------- */

  const addEvent = useCallback(
    (input: {
      title: string
      day: string
      time: string | null
      endTime: string | null
      repeat: RepeatRule | null
      color?: EventColor | null
      endDay?: string | null
      note: string
    }) => {
      const title = input.title.trim().slice(0, MAX_EVENT_TITLE)
      if (!title) return null
      if (stateRef.current.events.length >= MAX_EVENTS) return null
      const at = now()
      const day = nextEventDay(input.day, input.repeat, todayRef.current)
      const event: SyncEvent = {
        id: newId(),
        title,
        day,
        time: input.time,
        endTime: input.endTime,
        repeat: input.repeat,
        color: input.color ?? null,
        endDay: input.endDay ?? null,
        note: input.note.trim().slice(0, MAX_EVENT_NOTE),
        updatedAt: at,
      }
      edit((current) => {
        if (current.events.length >= MAX_EVENTS) return current
        return { ...current, events: [...current.events, event] }
      })
      /* The day the event actually landed on: a repeating event dated in the
         past starts at its next occurrence, and the panel must follow it. */
      return day
    },
    [edit],
  )

  const updateEvent = useCallback(
    (
      id: string,
      patch: {
        title: string
        day: string
        time: string | null
        endTime: string | null
        repeat: RepeatRule | null
        color?: EventColor | null
        endDay?: string | null
        note: string
      },
    ) => {
      const title = patch.title.trim().slice(0, MAX_EVENT_TITLE)
      if (!title) return null
      if (!stateRef.current.events.some((row) => row.id === id)) return null
      const at = now()
      /* An edit keeps the day in the field, even for a series that started
         earlier: moving it to the next occurrence would hide the days before
         today. Only a new event is pulled forward. */
      const day = patch.day
      edit((current) => {
        const event = current.events.find((row) => row.id === id)
        if (!event) return current
        const next: SyncEvent = {
          ...event,
          title,
          day,
          time: patch.time,
          endTime: patch.endTime,
          repeat: patch.repeat,
          color: patch.color ?? null,
          endDay: patch.endDay ?? null,
          note: patch.note.trim().slice(0, MAX_EVENT_NOTE),
          updatedAt: at,
        }
        return { ...current, events: current.events.map((row) => (row.id === id ? next : row)) }
      })
      return day
    },
    [edit],
  )

  const removeEvent = useCallback(
    (id: string) => {
      const at = now()
      const event = stateRef.current.events.find((row) => row.id === id)
      if (!event) return
      showUndo({ kind: 'event', label: event.title, event })
      edit((current) => {
        if (!current.events.some((row) => row.id === id)) return current
        return {
          ...current,
          events: current.events.filter((row) => row.id !== id),
          eventsDeleted: pruneDeleted({ ...current.eventsDeleted, [id]: at }),
        }
      })
    },
    [edit, showUndo],
  )

  /* ---------- templates: a named group of tasks ---------- */

  const addTemplate = useCallback(
    (name: string, items: string) => {
      const cleanName = name.trim().slice(0, MAX_TEMPLATE_NAME)
      const lines = items
        .split('\n')
        .map((line) => line.trim().slice(0, MAX_TEMPLATE_ITEM))
        .filter((line) => line.length > 0)
        .slice(0, MAX_TEMPLATE_ITEMS)
      if (!cleanName || lines.length === 0) return false
      const at = now()
      const template: SyncTemplate = { id: newId(), name: cleanName, items: lines, updatedAt: at }
      edit((current) => {
        if (current.templates.length >= MAX_TEMPLATES) return current
        return {
          ...current,
          templates: [...current.templates, template],
          templatesAt: at,
        }
      })
      return true
    },
    [edit],
  )

  const removeTemplate = useCallback(
    (id: string) => {
      const at = now()
      const template = stateRef.current.templates.find((row) => row.id === id)
      if (!template) return
      showUndo({ kind: 'template', label: template.name, template })
      edit((current) => {
        if (!current.templates.some((template) => template.id === id)) return current
        return {
          ...current,
          templates: current.templates.filter((template) => template.id !== id),
          templatesDeleted: pruneDeleted({ ...current.templatesDeleted, [id]: at }),
          templatesAt: at,
        }
      })
    },
    [edit],
  )

  /**
   * Add every item in a template as an ordinary task. The tasks are real tasks
   * afterwards: they can be ticked, moved and edited like any other, and the
   * template is only the starting point.
   */
  const applyTemplate = useCallback(
    (id: string, day: string | null) => {
      const at = now()
      edit((current) => {
        const template = current.templates.find((row) => row.id === id)
        if (!template) return current
        const room = MAX_TASKS - current.tasks.length
        if (room <= 0) return current
        const added: SyncTask[] = template.items.slice(0, room).map((text) => ({
          id: newId(),
          text,
          done: false,
          day,
          repeat: null,
          updatedAt: at,
        }))
        /* Appending changes no existing pair's order, so `orderAt` only moves
           when this is the first task in the list, exactly like addTask. */
        return {
          ...current,
          tasks: [...current.tasks, ...added],
          orderAt: current.tasks.length === 0 ? at : current.orderAt,
        }
      })
    },
    [edit],
  )

  const remaining = useMemo(() => state.tasks.filter((task) => !task.done).length, [state.tasks])

  return {
    tasks: state.tasks,
    note: state.note,
    setNote,
    board: state.board ?? [],
    setBoard,
    grids: readGrids(state.grids, state.grid),
    setBoardGrids,
    bookmarks: state.bookmarks,
    addBookmark,
    removeBookmark,
    moveBookmark,
    habits: state.habits,
    templates: state.templates,
    addTemplate,
    removeTemplate,
    applyTemplate,
    habitMarks: state.habitMarks,
    addHabit,
    updateHabit,
    removeHabit,
    toggleHabitDay,
    clearHabitWeek,
    restoreHabitMarks,
    events: state.events,
    addEvent,
    updateEvent,
    removeEvent,
    remaining,
    removed,
    /** A removed row outside the task list, offered as an undo. */
    undo: undoRow,
    undoLastRemoved,
    dismissUndo,
    calendar: state.calendar,
    setCalendar,
    status,
    syncError,
    syncTrouble,
    importCode,
    legacyCode,
    addTask,
    toggleTask,
    updateTask,
    setTaskRepeat,
    removeTask,
    undoRemove,
    clearCompleted,
    moveTask,
    stepTask,
    setTaskDay,
    setUndatedDay,
    scheduleTask,
    clearTaskTime,
  }
}
