import { useEffect, useRef, useState } from 'react'
import { readStored, writeStored } from '../lib/storage'
import {
  durationFromParts,
  formatClock,
  describeRemaining,
  MAX_TIMER_MS,
  MINUTE,
  TIMER_PRESETS,
  type TimerPhase,
} from '../lib/timer'
import { PauseIcon, PlayIcon, ResetIcon, TimerIcon, VolumeOffIcon, VolumeOnIcon } from './Icons'

type Props = {
  phase: TimerPhase
  durationMs: number
  remaining: number
  progress: number
  soundOn: boolean
  remainingLabel: string
  onStart: (durationMs: number) => void
  onPause: () => void
  onResume: () => void
  onReset: () => void
  onDismiss: () => void
  onAddTime: (extraMs: number) => void
  onToggleSound: () => void
}

/**
 * The fold is remembered per device, the way the account row is. It starts
 * open the first time, so a timer that is running is never hidden by surprise.
 */
const OPEN_KEY = 'dagens.timerOpen.v1'

function readOpen(): boolean {
  return readStored<boolean | null>(OPEN_KEY, null) !== false
}

const RING_SIZE = 168
const RING_STROKE = 6
const RADIUS = (RING_SIZE - RING_STROKE) / 2
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

export function TimerPanel({
  phase,
  durationMs,
  remaining,
  progress,
  soundOn,
  remainingLabel,
  onStart,
  onPause,
  onResume,
  onReset,
  onDismiss,
  onAddTime,
  onToggleSound,
}: Props) {
  const [custom, setCustom] = useState(false)
  const [hours, setHours] = useState('')
  const [minutes, setMinutes] = useState('')
  const [seconds, setSeconds] = useState('')
  const [customError, setCustomError] = useState('')
  const [open, setOpen] = useState(readOpen)
  const customFirstField = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    writeStored(OPEN_KEY, open)
  }, [open])

  const active = phase === 'running' || phase === 'paused' || phase === 'finished'

  useEffect(() => {
    if (custom) customFirstField.current?.focus()
  }, [custom])

  function begin(ms: number) {
    onStart(ms)
    setCustom(false)
    setCustomError('')
  }

  function handleCustom(event: React.FormEvent) {
    event.preventDefault()
    const ms = durationFromParts(hours, minutes, seconds)
    if (!ms) {
      setCustomError('Välj minst en sekund.')
      return
    }
    setHours('')
    setMinutes('')
    setSeconds('')
    setCustomError('')
    begin(ms)
  }

  const dash = CIRCUMFERENCE * (1 - Math.max(0, Math.min(1, progress)))
  const tone = phase === 'finished' ? 'timer--done' : phase === 'running' ? 'timer--running' : ''

  return (
    <section className={`panel timer ${tone}`} data-open={open} aria-labelledby="timer-title">
      <header className="panel__head timer__head">
        {/* The whole heading is the control, so the row is easy to hit with a
            thumb and reachable with Tab. aria-expanded says which state it is
            in; the visible +/− is only a picture. */}
        <button
          type="button"
          className="timer__toggle"
          aria-expanded={open}
          aria-controls="timer-body"
          onClick={() => setOpen((value) => !value)}
        >
          <span className="panel__heading">
            <span className="panel__icon">
              <TimerIcon size={17} />
            </span>
            <h2 className="panel__title" id="timer-title">
              Timer
            </h2>
          </span>
          <span className="timer__chevron" aria-hidden="true">
            {open ? '−' : '+'}
          </span>
        </button>
        {open && (
          <button
            type="button"
            className="icon-button icon-button--quiet"
            onClick={onToggleSound}
            aria-pressed={soundOn}
            aria-label={soundOn ? 'Stäng av ljudsignalen' : 'Sätt på ljudsignalen'}
            title={soundOn ? 'Ljudsignalen är på' : 'Ljudsignalen är av'}
          >
            {soundOn ? <VolumeOnIcon size={17} /> : <VolumeOffIcon size={17} />}
          </button>
        )}
      </header>

      {/* Hidden rather than removed: the timer keeps running, and a half-written
          own time is still there when the panel is opened again. */}
      <div className="timer__body" id="timer-body" hidden={!open}>

      <div className="timer__dial">
        <svg
          className="timer__ring"
          viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
          width={RING_SIZE}
          height={RING_SIZE}
          aria-hidden="true"
        >
          <circle
            className="timer__track"
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RADIUS}
            fill="none"
            strokeWidth={RING_STROKE}
          />
          <circle
            className="timer__progress"
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RADIUS}
            fill="none"
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={dash}
            transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
          />
        </svg>

        <div
          className="timer__readout"
          role="timer"
          aria-live={phase === 'finished' ? 'assertive' : 'off'}
          aria-label={
            phase === 'finished'
              ? 'Tiden är ute'
              : active
                ? describeRemaining(remaining)
                : 'Ingen timer igång'
          }
        >
          <span className="timer__digits">
            {phase === 'idle' && durationMs > 0 ? formatClock(durationMs) : active ? remainingLabel : formatClock(0)}
          </span>
          <span className="timer__state">
            {phase === 'finished'
              ? 'Tiden är ute'
              : phase === 'running'
                ? 'Räknar ner'
                : phase === 'paused'
                  ? 'Pausad'
                  : durationMs > 0
                    ? 'Redo'
                    : 'Välj tid'}
          </span>
        </div>
      </div>

      {phase === 'finished' ? (
        <div className="timer__actions">
          <button type="button" className="button button--primary timer__button" onClick={() => begin(durationMs)}>
            <PlayIcon size={15} />
            Igen
          </button>
          <button type="button" className="button button--ghost timer__button" onClick={onDismiss}>
            Stäng av
          </button>
        </div>
      ) : active ? (
        <>
          <div className="timer__actions">
            {phase === 'running' ? (
              <button type="button" className="button button--primary timer__button" onClick={onPause}>
                <PauseIcon size={15} />
                Pausa
              </button>
            ) : (
              <button type="button" className="button button--primary timer__button" onClick={onResume}>
                <PlayIcon size={15} />
                Fortsätt
              </button>
            )}
            <button type="button" className="button button--ghost timer__button" onClick={onReset}>
              <ResetIcon size={15} />
              Återställ
            </button>
          </div>
          <div className="timer__extra">
            <span className="timer__extra-label">Lägg till</span>
            <button type="button" className="timer__chip" onClick={() => onAddTime(MINUTE)}>
              +1 min
            </button>
            <button type="button" className="timer__chip" onClick={() => onAddTime(5 * MINUTE)}>
              +5 min
            </button>
          </div>
        </>
      ) : (
        <>
          {durationMs > 0 && (
            <div className="timer__actions timer__actions--restart">
              <button type="button" className="button button--primary timer__button" onClick={() => begin(durationMs)}>
                <PlayIcon size={15} />
                Starta
              </button>
              <button type="button" className="button button--ghost timer__button" onClick={onDismiss}>
                Rensa
              </button>
            </div>
          )}
          <div className="timer__presets" role="group" aria-label="Snabbval av tid">
            {TIMER_PRESETS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                className="timer__chip"
                onClick={() => begin(minutes * MINUTE)}
              >
                {minutes} min
              </button>
            ))}
            <button
              type="button"
              className={`timer__chip timer__chip--custom ${custom ? 'is-open' : ''}`}
              onClick={() => {
                setCustom((open) => !open)
                setCustomError('')
              }}
              aria-expanded={custom}
            >
              Egen tid
            </button>
          </div>

          {custom && (
            <form className="timer__custom" onSubmit={handleCustom}>
              <div className="timer__fields">
                <label className="timer__field">
                  <span>Timmar</span>
                  <input
                    ref={customFirstField}
                    value={hours}
                    onChange={(event) => setHours(event.target.value.replace(/\D/g, '').slice(0, 2))}
                    inputMode="numeric"
                    placeholder="0"
                    aria-label="Timmar"
                  />
                </label>
                <label className="timer__field">
                  <span>Minuter</span>
                  <input
                    value={minutes}
                    onChange={(event) => setMinutes(event.target.value.replace(/\D/g, '').slice(0, 2))}
                    inputMode="numeric"
                    placeholder="0"
                    aria-label="Minuter"
                  />
                </label>
                <label className="timer__field">
                  <span>Sekunder</span>
                  <input
                    value={seconds}
                    onChange={(event) => setSeconds(event.target.value.replace(/\D/g, '').slice(0, 2))}
                    inputMode="numeric"
                    placeholder="0"
                    aria-label="Sekunder"
                  />
                </label>
              </div>
              {customError && (
                <p className="field-error" role="alert">
                  {customError}
                </p>
              )}
              <div className="timer__custom-actions">
                <button type="button" className="button button--ghost timer__button" onClick={() => setCustom(false)}>
                  Avbryt
                </button>
                <button type="submit" className="button button--primary timer__button">
                  Starta
                </button>
              </div>
              <p className="timer__hint">
                Längst {Math.round(MAX_TIMER_MS / 3_600_000)} timmar.
              </p>
            </form>
          )}
        </>
      )}
      </div>
    </section>
  )
}
