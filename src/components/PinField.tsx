import { useState } from 'react'
import { EyeIcon, EyeOffIcon } from './Icons'

type Props = {
  id: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  autoComplete?: 'new-password' | 'current-password'
  describedBy?: string
  invalid?: boolean
  autoFocus?: boolean
}

/**
 * A password box with an eye button, so a mistyped unlock code can be checked
 * before it is sent. The code is never rendered anywhere else.
 */
export function PinField({
  id,
  value,
  onChange,
  placeholder,
  autoComplete = 'current-password',
  describedBy,
  invalid,
  autoFocus,
}: Props) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="pin-field">
      <input
        id={id}
        className="sync__input sync__input--pin pin-field__input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        type={visible ? 'text' : 'password'}
        autoComplete={autoComplete}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        maxLength={64}
        autoFocus={autoFocus}
        aria-describedby={describedBy}
        aria-invalid={invalid ? true : undefined}
      />
      <button
        type="button"
        className="pin-field__toggle"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? 'Dölj upplåsningskoden' : 'Visa upplåsningskoden'}
        aria-pressed={visible}
        title={visible ? 'Dölj koden' : 'Visa koden'}
      >
        {visible ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
      </button>
    </div>
  )
}
