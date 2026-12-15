import { EVENT_COLORS, type EventColor, type RepeatRule, type SyncEvent } from '../lib/merge'
import { isValidDayKey, weekdayOf } from '../lib/days'
import { isClockTime, stepTime } from '../lib/events'
import { TrashIcon } from './Icons'
import { TimeField } from './TimeField'

/** The four choices in the form: one-off, or one of the three rules. */
export type RepeatChoice = 'off' | 'daily' | 'weekdays' | 'weekly'

/** What the form is editing. `id === null` means a new event. */
export type Draft = {
  id: string | null
  title: string
  day: string
  /** Last day of a multi-day event, or "" for a single day. */
  endDay: string
  time: string
  endTime: string
  color: EventColor
  note: string
  repeat: RepeatChoice
}

export function emptyDraft(day: string, time = '', endTime = ''): Draft {
  return {
    id: null,
    title: '',
    day,
    endDay: '',
    time,
    endTime,
    color: 'etc',
    note: '',
    repeat: 'off',
  }
}

export function draftFrom(event: SyncEvent): Draft {
  return {
    id: event.id,
    title: event.title,
    day: event.day,
    endDay: event.endDay && event.endDay > event.day ? event.endDay : '',
    time: event.time ?? '',
    endTime: event.endTime ?? '',
    color: event.color ?? 'etc',
    note: event.note,
    repeat: event.repeat ? event.repeat.kind : 'off',
  }
}

const FULL_WEEKDAYS = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag']

/** "varje onsdag" for the weekly choice, anchored to the event's own day. */
export function weeklyLabel(day: string): string {
  return `Varje ${FULL_WEEKDAYS[weekdayOf(day) ?? 1]}`
}

/** The draft's choice as the rule the store and the server understand. */
export function repeatFromDraft(draft: Draft): RepeatRule | null {
  if (draft.repeat === 'daily') return { kind: 'daily' }
  if (draft.repeat === 'weekdays') return { kind: 'weekdays' }
  if (draft.repeat === 'weekly') return { kind: 'weekly', weekday: weekdayOf(draft.day) ?? 1 }
  return null
}

/** The form's values as the store wants them: "" means no time at all. */
export function draftToInput(draft: Draft) {
  /* An end time without a start would be a length with nothing to start from,
     so it is dropped. The order between the two is checked before saving. */
  const time = isClockTime(draft.time) ? draft.time : null
  const end = isClockTime(draft.endTime) ? draft.endTime : null
  const endDay =
    isValidDayKey(draft.day) && isValidDayKey(draft.endDay) && draft.endDay > draft.day
      ? draft.endDay
      : null
  return {
    title: draft.title,
    day: draft.day,
    time,
    endTime: time ? end : null,
    color: draft.color,
    endDay,
    repeat: repeatFromDraft(draft),
    note: draft.note,
  }
}

type Props = {
  draft: Draft
  error: string
  onChange: (draft: Draft) => void
  onSubmit: () => void
  onCancel: () => void
  onRemove: (id: string) => void
  /** On a phone the clocks use the platform picker, so no digits are clipped. */
  native?: boolean
}

/**
 * One form for adding and editing, used by every view. Keeping it single means
 * there is one set of fields to learn and one place where a saved event can
 * change every view.
 */
export function EventForm({
  draft,
  error,
  onChange,
  onSubmit,
  onCancel,
  onRemove,
  native = false,
}: Props) {
  return (
    <form
      className="cal__form"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
      /* Escape closes the form from any field, like every other small panel
         in the page. Nothing is saved by accident. */
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onCancel()
        }
      }}
    >
      <label className="cal__field cal__field--title">
        <span className="visually-hidden">Titel</span>
        <input
          className="cal__input"
          value={draft.title}
          placeholder="Vad händer?"
          maxLength={120}
          /* In the phone sheet the keyboard would cover the fields at once, so
             the form waits until a field is touched. */
          autoFocus={!native}
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
        />
      </label>
      <div className="cal__row">
        <label className="cal__field">
          {/* A series keeps the day it started on; the other occurrences come
              from the rule. Say so instead of letting the field look like the
              one day you clicked. */}
          <span className="cal__label">
            {draft.repeat === 'off' ? 'Dag' : 'Första dagen'}
          </span>
          <input
            className="cal__input"
            type="date"
            value={draft.day}
            onChange={(event) => onChange({ ...draft, day: event.target.value })}
          />
        </label>
        {/* Two plain clock fields instead of the browser's time picker: one
            short row, type the digits, and the colon comes by itself. The end
            is optional and suggests half an hour after the start. */}
        <TimeField
          label="Starttid"
          value={draft.time}
          placeholder="HH:MM"
          native={native}
          onChange={(time) => onChange({ ...draft, time })}
        />
        <TimeField
          label="Sluttid"
          value={draft.endTime}
          placeholder={isClockTime(draft.time) ? stepTime(draft.time, 30) : 'HH:MM'}
          native={native}
          onChange={(endTime) => onChange({ ...draft, endTime })}
        />
        <label className="cal__field cal__field--repeat">
          <span className="cal__label">Upprepas</span>
          <select
            className="cal__input"
            value={draft.repeat}
            onChange={(event) =>
              onChange({ ...draft, repeat: event.target.value as RepeatChoice })
            }
          >
            <option value="off">Ingen upprepning</option>
            <option value="daily">Varje dag</option>
            <option value="weekdays">Vardagar</option>
            <option value="weekly">{weeklyLabel(draft.day)}</option>
          </select>
        </label>
      </div>
      <label className="cal__field cal__field--endday">
        <span className="cal__label">Sista dagen (valfritt)</span>
        <input
          className="cal__input"
          type="date"
          value={draft.endDay}
          onChange={(event) => onChange({ ...draft, endDay: event.target.value })}
        />
      </label>
      <div className="cal__field cal__field--color">
        <span className="cal__label">Färg</span>
        <div className="cal__colors" role="group" aria-label="Färg">
          {EVENT_COLORS.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className="cal__color"
              data-tint={choice.tint}
              aria-pressed={draft.color === choice.id}
              onClick={() => onChange({ ...draft, color: choice.id })}
            >
              <span className="cal__color-dot" aria-hidden="true" />
              {choice.label}
            </button>
          ))}
        </div>
      </div>
      <label className="cal__field">
        <span className="cal__label">Anteckning (valfritt)</span>
        <input
          className="cal__input"
          value={draft.note}
          placeholder="Till exempel: ta med papper"
          maxLength={500}
          onChange={(event) => onChange({ ...draft, note: event.target.value })}
        />
      </label>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="cal__actions">
        {draft.id && (
          <button
            type="button"
            className="text-button cal__delete"
            onClick={() => onRemove(draft.id as string)}
          >
            <TrashIcon size={13} />
            Ta bort
          </button>
        )}
        <button
          type="button"
          className="button button--ghost cal__cancel"
          onClick={onCancel}
        >
          Avbryt
        </button>
        <button type="submit" className="button button--primary">
          {draft.id ? 'Spara ändring' : 'Spara händelse'}
        </button>
      </div>
    </form>
  )
}
