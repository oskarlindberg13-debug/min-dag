import { useId } from 'react'
import { completeTime, formatTimeTyping, isClockTime, stepTime } from '../lib/events'

type Props = {
  value: string
  label: string
  onChange: (value: string) => void
  /** Grey text in an empty field: a suggestion, never a saved value. */
  placeholder?: string
  /**
   * Use the phone's own clock picker instead of a typed field. It shows the
   * whole time at 16 px, so nothing is clipped on a narrow screen, and the
   * picker is one tap instead of four.
   */
  native?: boolean
}

/**
 * A clock field you can type in.
 *
 * Only numbers are kept and the colon arrives by itself, so "1430" reads
 * "14:30" on the way. The two small buttons move the time a quarter of an hour,
 * which is quicker than typing when you are close. There is no picker to open
 * and no grid to read, so the same field works with a keyboard and a thumb.
 */
export function TimeField({ value, label, onChange, placeholder = 'HH:MM', native = false }: Props) {
  const id = useId()
  const invalid = value !== '' && !isClockTime(value)
  const canStep = isClockTime(value)

  /* On a phone the platform picker wins: full width, 16 px, steps of a quarter
     of an hour, and no narrow +/− squares to clip the digits. */
  if (native) {
    return (
      <label className="cal__field cal__field--time">
        <span className="cal__label">{label}</span>
        <input
          className="cal__input time-field__input"
          type="time"
          step={900}
          value={isClockTime(value) ? value : ''}
          onChange={(event) => onChange(event.target.value)}
          aria-label={label}
        />
      </label>
    )
  }

  return (
    <div className="cal__field cal__field--time">
      <span className="cal__label" id={id}>
        {label}
      </span>
      <div className="time-field" data-invalid={invalid ? 'true' : undefined}>
        <input
          className="cal__input time-field__input"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          maxLength={5}
          value={value}
          placeholder={placeholder}
          aria-labelledby={id}
          aria-invalid={invalid || undefined}
          title={placeholder === 'HH:MM' ? undefined : `Tomt ger 30 minuter, föreslaget ${placeholder}`}
          onChange={(event) => onChange(formatTimeTyping(event.target.value))}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={() => onChange(completeTime(value))}
        />
        <button
          type="button"
          className="time-field__step"
          disabled={!canStep}
          onClick={() => onChange(stepTime(value, -15))}
          aria-label={`${label}: 15 minuter tidigare`}
          title="15 minuter tidigare"
        >
          −
        </button>
        <button
          type="button"
          className="time-field__step"
          disabled={!canStep}
          onClick={() => onChange(stepTime(value, 15))}
          aria-label={`${label}: 15 minuter senare`}
          title="15 minuter senare"
        >
          +
        </button>
      </div>
    </div>
  )
}
