import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'

export type SegmentedOption<T extends string = string> = {
  value: T
  label: string
  disabled?: boolean
}

type Props<T extends string> = {
  options: readonly SegmentedOption<T>[]
  /** The name of the group, read by a screen reader. */
  label: string
  /** Controlled value. Leave it out to let the control keep its own value. */
  value?: T
  defaultValue?: T
  onValueChange?: (value: T) => void
  className?: string
}

/**
 * A radio group drawn as one control with a sliding thumb.
 *
 * Built after the 21st.dev segmented-control: the options are real radio
 * buttons (roving tabindex, arrow keys that wrap, Home and End), the chosen
 * option sits on a thumb that glides with a spring-like curve, and the label
 * inside the thumb travels with it so the active word changes colour as the
 * thumb passes over it. Disabled options are skipped by the keyboard.
 */
export function SegmentedControl<T extends string>({
  options,
  label,
  value,
  defaultValue,
  onValueChange,
  className,
}: Props<T>) {
  const count = Math.max(1, options.length)
  const [uncontrolled, setUncontrolled] = useState<T>(
    () => defaultValue ?? options[0]?.value ?? ('' as T),
  )
  const [hover, setHover] = useState(-1)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const changeRef = useRef(onValueChange)
  changeRef.current = onValueChange

  const controlled = value !== undefined
  const current = controlled ? value : uncontrolled
  const found = options.findIndex((option) => option.value === current)
  const selected = found < 0 ? 0 : found

  const choose = useCallback(
    (next: T) => {
      if (!controlled) setUncontrolled(next)
      if (next !== current) changeRef.current?.(next)
    },
    [controlled, current],
  )

  /* Step over disabled options and wrap at the ends, like the template. */
  const stepTo = useCallback(
    (from: number, direction: 1 | -1) => {
      let next = from
      for (let i = 0; i < count; i++) {
        next = (next + direction + count) % count
        if (!options[next]?.disabled) return next
      }
      return from
    },
    [count, options],
  )

  const selectAndFocus = useCallback(
    (index: number) => {
      const option = options[index]
      if (!option || option.disabled) return
      buttons.current[index]?.focus()
      choose(option.value)
    },
    [choose, options],
  )

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const key = event.key
    if (key === 'ArrowRight' || key === 'ArrowDown') {
      event.preventDefault()
      selectAndFocus(stepTo(index, 1))
    } else if (key === 'ArrowLeft' || key === 'ArrowUp') {
      event.preventDefault()
      selectAndFocus(stepTo(index, -1))
    } else if (key === 'Home') {
      event.preventDefault()
      selectAndFocus(stepTo(count - 1, 1))
    } else if (key === 'End') {
      event.preventDefault()
      selectAndFocus(stepTo(0, -1))
    }
  }

  /* A pointer leaving the whole group clears the hovered word. */
  useEffect(() => {
    if (hover >= 0 && (hover >= options.length || options[hover]?.disabled)) setHover(-1)
  }, [hover, options])

  const style = {
    '--segments': String(count),
    '--seg-index': String(selected),
  } as CSSProperties

  return (
    <div
      className={`segmented${className ? ` ${className}` : ''}`}
      role="radiogroup"
      aria-label={label}
      style={style}
    >
      <div className="segmented__grid">
        {options.map((option, index) => (
          <span
            key={option.value}
            aria-hidden="true"
            className="segmented__label segmented__label--rest"
            data-hover={hover === index && index !== selected ? 'true' : undefined}
            data-disabled={option.disabled ? 'true' : undefined}
          >
            {option.label}
          </span>
        ))}

        <div className="segmented__thumb" aria-hidden="true">
          <div className="segmented__thumb-inner">
            <div className="segmented__thumb-labels">
              {options.map((option) => (
                <span key={option.value} className="segmented__label">
                  {option.label}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="segmented__options" onPointerLeave={() => setHover(-1)}>
          {options.map((option, index) => (
            <button
              key={option.value}
              ref={(node) => {
                buttons.current[index] = node
              }}
              type="button"
              role="radio"
              aria-checked={index === selected}
              aria-disabled={option.disabled ? true : undefined}
              tabIndex={index === selected ? 0 : -1}
              className="segmented__option"
              onClick={() => {
                if (!option.disabled) choose(option.value)
              }}
              onKeyDown={(event) => onKeyDown(event, index)}
              onPointerEnter={() => {
                if (!option.disabled) setHover(index)
              }}
            >
              <span className="visually-hidden">{option.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
