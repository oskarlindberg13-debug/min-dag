export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* private mode or full quota: the app keeps working in memory */
  }
}

export const KEYS = {
  /** Whole sync state with timestamps. `tasks` is only read for migration. */
  state: 'dagens.state.v2',
  tasks: 'dagens.tasks.v1',
  calendar: 'dagens.calendar.v1',
  theme: 'dagens.theme.v1',
  syncCode: 'dagens.syncCode.v1',
  syncPin: 'dagens.syncPin.v1',
  /** The timer stays on this device on purpose; it is not part of the sync. */
  timer: 'dagens.timer.v1',
  /** The last length that was started, so the timer opens ready to go again. */
  timerLast: 'dagens.timerLast.v1',
  /** Focus mode hides everything but the list, per device. */
  focus: 'dagens.focus.v1',
  /** "Inte nu" on the install hint, per device. */
  installHint: 'dagens.installHint.v1',
} as const
