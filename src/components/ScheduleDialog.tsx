import { useRef, useState } from 'react'
import type { Task } from '../hooks/useTasks'
import { addDays, isValidDayKey } from '../lib/days'
import { completeTime, isClockTime, longDayLabel, stepTime } from '../lib/events'
import { Sheet } from './Sheet'

type Props = {
  task: Task
  /** The day and time the drop landed on, already filled in. */
  day: string
  time: string
  /** Today, so Idag and Imorgon mean the same days as everywhere else. */
  todayKey: string
  onSave: (day: string, time: string, endTime: string) => void
  onCancel: () => void
}

/** A task starts with half an hour booked, the usual length of a small errand. */
const DEFAULT_LENGTH_MINUTES = 30

/**
 * One tap turns a task into a booked hour.
 *
 * The sheet is short and calm: the day first, with Idag and Imorgon within the
 * thumb, then the start and end times. Picking a start fills in the end half an
 * hour later, so the usual case needs one choice. Everything sits in a column
 * on a phone, and the big button at the bottom saves. Nothing is saved until
 * then; Avbryt, Escape or a pull down leaves the task as it was.
 */
export function ScheduleDialog({ task, day, time, todayKey, onSave, onCancel }: Props) {
  const [date, setDate] = useState(day)
  const [start, setStart] = useState(isClockTime(time) ? time : '09:00')
  const [end, setEnd] = useState(() =>
    isClockTime(time) ? stepTime(time, DEFAULT_LENGTH_MINUTES) : '09:30',
  )
  /* The date field is shown only when the day is neither today nor tomorrow,
     so the sheet stays short for the two choices that cover almost every day. */
  const [ownDate, setOwnDate] = useState(
    () => day !== todayKey && day !== addDays(todayKey, 1),
  )
  const [error, setError] = useState('')
  /* A hand-picked end time must not be overwritten by a later start. */
  const endTouched = useRef(false)

  const quick = [
    { label: 'Idag', key: todayKey },
    { label: 'Imorgon', key: addDays(todayKey, 1) },
  ]
  const isQuick = quick.some((option) => option.key === date) && !ownDate

  function changeStart(value: string) {
    setStart(value)
    if (error) setError('')
    const next = completeTime(value)
    /* The end follows the start by half an hour, unless it was chosen by hand
       and still lies after the new start. */
    if (isClockTime(next) && (!endTouched.current || end <= next)) {
      setEnd(stepTime(next, DEFAULT_LENGTH_MINUTES))
    }
  }

  function pickDay(key: string) {
    setDate(key)
    setOwnDate(false)
    if (error) setError('')
  }

  function save() {
    /* A time that was typed but never left the field is finished here, so
       pressing the button does the same as leaving the field first. */
    const startTime = completeTime(start)
    const endTime = completeTime(end)
    if (!isValidDayKey(date)) {
      setError('Välj en dag.')
      return
    }
    if (!isClockTime(startTime)) {
      setError('Välj en starttid.')
      return
    }
    if (!isClockTime(endTime)) {
      setError('Välj en sluttid.')
      return
    }
    if (endTime <= startTime) {
      setError('Sluttiden måste vara efter starttiden.')
      return
    }
    onSave(date, startTime, endTime)
  }

  return (
    <Sheet titleId="schedule-title" title={task.text} eyebrow="Schemalägg" onClose={onCancel}>
      <form
        className="sheet__form"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <div className="sheet__field">
          <span className="cal__label">Dag</span>
          <div className="sheet__chips" role="group" aria-label="Dag">
            {quick.map((option) => (
              <button
                key={option.label}
                type="button"
                className="sheet__chip"
                aria-pressed={isQuick && date === option.key}
                onClick={() => pickDay(option.key)}
              >
                {option.label}
              </button>
            ))}
            <button
              type="button"
              className="sheet__chip"
              aria-pressed={!isQuick}
              onClick={() => {
                setOwnDate(true)
                if (error) setError('')
              }}
            >
              Välj datum
            </button>
          </div>
          {ownDate && (
            <input
              className="cal__input"
              type="date"
              value={date}
              aria-label="Datum"
              onChange={(event) => {
                setDate(event.target.value)
                if (error) setError('')
              }}
            />
          )}
        </div>

        <label className="cal__field">
          <span className="cal__label">Starttid</span>
          <input
            className="cal__input"
            type="time"
            step={900}
            value={isClockTime(start) ? start : ''}
            onChange={(event) => changeStart(event.target.value)}
          />
        </label>

        <label className="cal__field">
          <span className="cal__label">Sluttid</span>
          <input
            className="cal__input"
            type="time"
            step={900}
            value={isClockTime(end) ? end : ''}
            onChange={(event) => {
              endTouched.current = true
              setEnd(event.target.value)
              if (error) setError('')
            }}
          />
        </label>

        <p className="sheet__hint">
          {longDayLabel(date)} · tider i steg om 15 minuter.
        </p>

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}

        <div className="sheet__actions">
          <button type="button" className="text-button" onClick={onCancel}>
            Avbryt
          </button>
          <button type="submit" className="button button--primary">
            Lägg i kalendern
          </button>
        </div>
      </form>
    </Sheet>
  )
}
