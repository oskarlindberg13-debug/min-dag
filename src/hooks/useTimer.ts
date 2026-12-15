import { useCallback, useEffect, useRef, useState } from 'react'
import { readStored, writeStored, KEYS } from '../lib/storage'
import {
  addTime as addTimeTo,
  createChime,
  createTimer,
  dismissTimer,
  formatClock,
  isTimerState,
  pauseTimer,
  progressAt,
  remainingAt,
  resetTimer,
  resumeTimer,
  startTimer,
  tickTimer,
  type Chime,
  type TimerState,
} from '../lib/timer'

const BASE_TITLE = 'Min dag'
/** Four updates a second keeps the seconds crisp without wasting frames. */
const TICK_MS = 250

function loadTimer(): TimerState {
  const stored = readStored<unknown>(KEYS.timer, null)
  const timer = isTimerState(stored) ? stored : createTimer()
  // A timer that ran out while the page was closed should open in its
  // finished state, not sit at 00:00 pretending to still be running.
  if (timer.phase === 'running') {
    const endsAt = timer.endsAt
    if (endsAt !== null && endsAt <= Date.now()) {
      return { ...timer, phase: 'finished', remainingMs: 0, endsAt: null, finishedAt: Date.now() }
    }
  }
  /* An idle timer with no length opens on the length you used last time, so
     "start" is one tap instead of pick-the-time-again every morning. */
  if (timer.phase === 'idle' && timer.durationMs === 0) {
    const last = readStored<number>(KEYS.timerLast, 0)
    if (typeof last === 'number' && Number.isFinite(last) && last > 0) {
      return { ...timer, durationMs: last, remainingMs: last }
    }
  }
  return timer
}

export function useTimer() {
  const [state, setState] = useState<TimerState>(loadTimer)
  const chime = useRef<Chime | null>(null)
  if (!chime.current && typeof window !== 'undefined') chime.current = createChime()

  const stateRef = useRef(state)
  stateRef.current = state

  /* The chime is created once and reused; a new context per beep would be
     blocked by the browser after the first one. */
  const getChime = useCallback(() => {
    if (!chime.current && typeof window !== 'undefined') chime.current = createChime()
    return chime.current
  }, [])

  /* ---------- persistence: only when something structural changes ---------- */

  const lastSaved = useRef('')

  useEffect(() => {
    // Only write when something structural changed. The countdown itself is
    // derived from endsAt, so four saves per second would be pure waste.
    const signature = [
      state.phase,
      state.durationMs,
      state.endsAt,
      state.soundOn,
      state.finishedAt,
      state.phase === 'running' ? -1 : state.remainingMs,
    ].join('|')
    if (signature === lastSaved.current) return
    lastSaved.current = signature
    writeStored(KEYS.timer, state)
  }, [state])

  /* ---------- ticking ---------- */

  useEffect(() => {
    if (state.phase !== 'running') return
    const id = window.setInterval(() => {
      setState((current) => tickTimer(current, Date.now()))
    }, TICK_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') setState((current) => tickTimer(current, Date.now()))
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [state.phase])

  /* ---------- the alarm ---------- */

  const lastChimed = useRef<number | null>(null)

  useEffect(() => {
    if (state.phase !== 'finished') {
      lastChimed.current = null
      return
    }
    if (state.finishedAt === null || lastChimed.current === state.finishedAt) return
    lastChimed.current = state.finishedAt
    if (state.soundOn) getChime()?.play(3)
  }, [state.phase, state.finishedAt, state.soundOn, getChime])

  /* ---------- keep the tab title useful, like Google's timer ---------- */

  useEffect(() => {
    const base = BASE_TITLE
    if (state.phase === 'running' || state.phase === 'paused') {
      const label = `${formatClock(remainingAt(state, Date.now()))} · Timer`
      document.title = state.phase === 'paused' ? `${label} (pausad)` : label
    } else if (state.phase === 'finished') {
      document.title = 'Tiden är ute · Timer'
    } else {
      document.title = base
    }
    return () => {
      document.title = base
    }
  }, [state])

  /* ---------- actions ---------- */

  const start = useCallback(
    (durationMs: number) => {
      getChime()?.unlock()
      if (Number.isFinite(durationMs) && durationMs > 0) {
        writeStored(KEYS.timerLast, durationMs)
      }
      setState((current) => startTimer(current, durationMs, Date.now()))
    },
    [getChime],
  )

  const pause = useCallback(() => {
    setState((current) => pauseTimer(current, Date.now()))
  }, [])

  const resume = useCallback(() => {
    getChime()?.unlock()
    setState((current) => resumeTimer(current, Date.now()))
  }, [getChime])

  const reset = useCallback(() => {
    setState((current) => resetTimer(current))
  }, [])

  const dismiss = useCallback(() => {
    setState((current) => dismissTimer(current))
  }, [])

  const addTime = useCallback((extraMs: number) => {
    setState((current) => addTimeTo(current, extraMs, Date.now()))
  }, [])

  const toggleSound = useCallback(() => {
    setState((current) => {
      const soundOn = !current.soundOn
      if (soundOn) getChime()?.unlock()
      return { ...current, soundOn }
    })
  }, [getChime])

  /* One shared clock value per render, so the ring and the digits agree. */
  const remaining = remainingAt(state, Date.now())
  const progress = progressAt(state, Date.now())

  return {
    phase: state.phase,
    durationMs: state.durationMs,
    remaining,
    progress,
    soundOn: state.soundOn,
    remainingLabel: formatClock(remaining),
    start,
    pause,
    resume,
    reset,
    dismiss,
    addTime,
    toggleSound,
  }
}
