import { useEffect, useRef, useState } from 'react'
import type { Task } from '../hooks/useTasks'
import { repeatLabel, repeatShortLabel, weekdayOf, type RepeatRule } from '../lib/days'

type Props = {
  task: Task
  todayKey: string
  onSetRepeat: (rule: RepeatRule | null) => void
  /**
   * `compact` is the week row, where the text gets the space and the control
   * shows only the arrow. The day list shows the rule in words as well.
   */
  compact?: boolean
}

const OPTIONS: { key: string; label: string }[] = [
  { key: 'off', label: 'Ingen upprepning' },
  { key: 'daily', label: 'Varje dag' },
  { key: 'weekdays', label: 'Vardagar' },
  { key: 'weekly', label: 'Varje vecka' },
]

/**
 * The repeat switch: a small arrow in the task row that opens four choices.
 * Kept out of the edit field on purpose — repeating a task is a different
 * decision from changing its wording, and a phone user should not have to
 * open a keyboard to make a routine.
 */
export function RepeatControl({ task, todayKey, onSetRepeat, compact }: Props) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement | null>(null)
  const rule = task.repeat ?? null
  const active = Boolean(rule)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  /* The weekly choice follows the day the task already sits on: "every
     Wednesday" for a task planned on a Wednesday. An undated task starts
     from today, which is also the day it will be given. */
  const anchorDay = task.day ?? todayKey
  const anchorWeekday = weekdayOf(anchorDay) ?? 0

  function choose(key: string) {
    if (key === 'off') onSetRepeat(null)
    if (key === 'daily') onSetRepeat({ kind: 'daily' })
    if (key === 'weekdays') onSetRepeat({ kind: 'weekdays' })
    if (key === 'weekly') onSetRepeat({ kind: 'weekly', weekday: anchorWeekday })
    setOpen(false)
  }

  const isChosen = (key: string) => {
    if (key === 'off') return !rule
    if (key === 'weekly') return rule?.kind === 'weekly'
    return rule?.kind === key
  }

  const described = rule ? repeatLabel(rule) : 'upprepas inte'

  return (
    <span
      className={['repeat', compact ? 'repeat--compact' : '', active ? 'repeat--on' : '']
        .filter(Boolean)
        .join(' ')}
      ref={rootRef}
    >
      <button
        type="button"
        className="repeat__button"
        aria-expanded={open}
        aria-label={`Upprepning för "${task.text}": ${described}`}
        title={rule ? `Upprepas: ${described}` : 'Upprepa uppgiften'}
        onClick={() => setOpen((value) => !value)}
      >
        <RepeatIcon />
        {active && rule && <span className="repeat__label">{repeatShortLabel(rule)}</span>}
      </button>

      {open && (
        <div className="repeat__pop" role="group" aria-label="Välj upprepning">
          {OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              className="repeat__option"
              aria-pressed={isChosen(option.key)}
              onClick={() => choose(option.key)}
            >
              <span>{option.label}</span>
              {option.key === 'weekly' && (
                <span className="repeat__hint">
                  {weekdayName(
                    rule?.kind === 'weekly' ? rule.weekday : anchorWeekday,
                  )}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </span>
  )
}

const FULL_WEEKDAYS = [
  'söndag',
  'måndag',
  'tisdag',
  'onsdag',
  'torsdag',
  'fredag',
  'lördag',
]

function weekdayName(index: number): string {
  return FULL_WEEKDAYS[index] ?? ''
}

/** A circular arrow, drawn in the same stroke weight as the other icons. */
export function RepeatIcon({ size = 14 }: { size?: number } = {}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M20 12a8 8 0 1 1-2.6-5.9"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M20 3.5V8h-4.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
