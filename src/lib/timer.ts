/**
 * Timer logic, kept free of React so the tricky parts (pause, reload, the
 * moment the alarm goes off) can be checked on their own.
 *
 * Everything is based on wall-clock timestamps: the remaining time is always
 * "when it should end" minus "what the clock says now", so a throttled tab or
 * a reload can never make the timer drift.
 */

export type TimerPhase = 'idle' | 'running' | 'paused' | 'finished'

export type TimerState = {
  phase: TimerPhase
  /** The full length that was chosen, so the ring knows what 100% means. */
  durationMs: number
  /** Time left. While running this is only a cached value for display. */
  remainingMs: number
  /** Wall clock time when a running timer rings. null when not running. */
  endsAt: number | null
  soundOn: boolean
  /** Set once when the timer reaches zero, so the chime happens a single time. */
  finishedAt: number | null
}

export const MINUTE = 60_000
export const MAX_TIMER_MS = 24 * 60 * MINUTE
export const TIMER_PRESETS = [1, 3, 5, 10, 15, 25] as const

export function createTimer(soundOn = true): TimerState {
  return {
    phase: 'idle',
    durationMs: 0,
    remainingMs: 0,
    endsAt: null,
    soundOn,
    finishedAt: null,
  }
}

export function isTimerState(value: unknown): value is TimerState {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<TimerState>
  const phases: TimerPhase[] = ['idle', 'running', 'paused', 'finished']
  return (
    typeof candidate.phase === 'string' &&
    phases.includes(candidate.phase as TimerPhase) &&
    typeof candidate.durationMs === 'number' &&
    typeof candidate.remainingMs === 'number' &&
    (candidate.endsAt === null || typeof candidate.endsAt === 'number') &&
    typeof candidate.soundOn === 'boolean' &&
    (candidate.finishedAt === null || typeof candidate.finishedAt === 'number')
  )
}

export function clampDuration(ms: number): number {
  if (!Number.isFinite(ms)) return 0
  return Math.max(0, Math.min(MAX_TIMER_MS, Math.round(ms)))
}

/** Turn hours/minutes/seconds from a form into a length, or null if empty. */
export function durationFromParts(hours: string, minutes: string, seconds: string): number | null {
  const h = Math.max(0, Math.min(23, Number(hours) || 0))
  const m = Math.max(0, Math.min(59, Number(minutes) || 0))
  const s = Math.max(0, Math.min(59, Number(seconds) || 0))
  const total = clampDuration(h * 60 * MINUTE + m * MINUTE + s * 1000)
  return total > 0 ? total : null
}

export function startTimer(state: TimerState, durationMs: number, now: number): TimerState {
  const length = clampDuration(durationMs)
  if (length <= 0) return state
  return {
    ...state,
    phase: 'running',
    durationMs: length,
    remainingMs: length,
    endsAt: now + length,
    finishedAt: null,
  }
}

export function pauseTimer(state: TimerState, now: number): TimerState {
  if (state.phase !== 'running') return state
  return {
    ...state,
    phase: 'paused',
    remainingMs: remainingAt(state, now),
    endsAt: null,
  }
}

export function resumeTimer(state: TimerState, now: number): TimerState {
  if (state.phase !== 'paused') return state
  const left = Math.max(0, state.remainingMs)
  if (left <= 0) return resetTimer(state)
  return { ...state, phase: 'running', endsAt: now + left, finishedAt: null }
}

/**
 * Stop and go back to the chosen length, like Google's reset: the same timer
 * is ready to start again without picking the time a second time.
 */
export function resetTimer(state: TimerState): TimerState {
  return {
    ...state,
    phase: 'idle',
    remainingMs: state.durationMs,
    endsAt: null,
    finishedAt: null,
  }
}

/** Stop the alarm but keep the length, so "igen" restarts the same timer. */
export function dismissTimer(state: TimerState): TimerState {
  return { ...state, phase: 'idle', durationMs: 0, remainingMs: 0, endsAt: null, finishedAt: null }
}

export function addTime(state: TimerState, extraMs: number, now: number): TimerState {
  if (state.phase === 'idle' || state.phase === 'finished') return state
  const endsAt = (state.endsAt ?? now) + extraMs
  const durationMs = clampDuration(state.durationMs + extraMs)
  if (state.phase === 'running' && endsAt <= now) {
    return { ...state, phase: 'finished', endsAt: null, remainingMs: 0, finishedAt: now }
  }
  return {
    ...state,
    durationMs: Math.max(durationMs, 1000),
    endsAt: state.phase === 'running' ? endsAt : null,
    remainingMs: state.phase === 'paused' ? Math.max(0, state.remainingMs + extraMs) : state.remainingMs,
  }
}

/** Milliseconds left right now, regardless of how long ago we last looked. */
export function remainingAt(state: TimerState, now: number): number {
  if (state.phase === 'running' && state.endsAt !== null) {
    return Math.max(0, state.endsAt - now)
  }
  if (state.phase === 'finished') return 0
  return Math.max(0, state.remainingMs)
}

/**
 * Advance the clock. Returns the same object when nothing meaningful changed,
 * so React does not re-render four times a second for no reason.
 */
export function tickTimer(state: TimerState, now: number): TimerState {
  if (state.phase !== 'running' || state.endsAt === null) return state
  const left = Math.max(0, state.endsAt - now)
  if (left <= 0) {
    return { ...state, phase: 'finished', remainingMs: 0, endsAt: null, finishedAt: now }
  }
  if (left === state.remainingMs) return state
  return { ...state, remainingMs: left }
}

/** How much of the timer is left, 0–1. */
export function progressAt(state: TimerState, now: number): number {
  if (state.phase === 'idle' || state.durationMs <= 0) return 0
  if (state.phase === 'finished') return 0
  return Math.max(0, Math.min(1, remainingAt(state, now) / state.durationMs))
}

/** 24:25, or 1:02:03 when the timer is long enough to need hours. */
export function formatClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

/** Spoken/aria version: "24 minuter och 25 sekunder kvar". */
export function describeRemaining(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const parts: string[] = []
  if (hours > 0) parts.push(`${hours} timme${hours === 1 ? '' : 'r'}`)
  if (minutes > 0) parts.push(`${minutes} minut${minutes === 1 ? '' : 'er'}`)
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds} sekund${seconds === 1 ? '' : 'er'}`)
  return `${parts.join(' och ')} kvar`
}

/** One short bell, shaped so it sounds like a chime and not a beep. */
export type Chime = {
  play: (times?: number) => void
  stop: () => void
  unlock: () => void
}

export function createChime(): Chime {
  let context: AudioContext | null = null
  let stopped = false

  const ensure = () => {
    if (typeof window === 'undefined') return null
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    if (!context) context = new Ctor()
    if (context.state === 'suspended') void context.resume()
    return context
  }

  const single = (ctx: AudioContext, at: number, frequency: number, gainValue: number, length: number) => {
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(gainValue, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
    oscillator.connect(gain).connect(ctx.destination)
    oscillator.start(at)
    oscillator.stop(at + length + 0.05)
  }

  return {
    unlock() {
      ensure()
    },
    play(times = 3) {
      const ctx = ensure()
      if (!ctx || stopped) return
      const now = ctx.currentTime
      for (let round = 0; round < times; round += 1) {
        const base = now + round * 1.15
        single(ctx, base, 880, 0.28, 0.9)
        single(ctx, base + 0.18, 1174.66, 0.18, 0.85)
        single(ctx, base + 0.36, 1567.98, 0.1, 0.8)
      }
    },
    stop() {
      stopped = true
    },
  }
}
