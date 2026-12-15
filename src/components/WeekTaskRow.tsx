import { useEffect, useRef, useState } from 'react'
import type { Task } from '../hooks/useTasks'
import { addDays, dayLabel, parseDayKey, type RepeatRule } from '../lib/days'
import { CheckIcon, CloseIcon, GripIcon } from './Icons'
import { RepeatControl } from './RepeatControl'

type Props = {
  task: Task
  todayKey: string
  onToggle: () => void
  onRemove: () => void
  onMove: (day: string | null) => void
  onSetRepeat: (rule: RepeatRule | null) => void
  /** Called with the dragged task id, so the day rows can accept a drop. */
  onDragStart?: (id: string) => void
  onDragEnd?: () => void
}

/**
 * One task inside a day of the week view. Compact: grip, checkbox, text, a day
 * tag that opens a "move to" menu, and delete. The day tag is the reliable way
 * to move a task on a phone, where dragging across seven rows is awkward.
 */
export function WeekTaskRow({
  task,
  todayKey,
  onToggle,
  onRemove,
  onMove,
  onSetRepeat,
  onDragStart,
  onDragEnd,
}: Props) {
  return (
    <li
      className={task.done ? 'week-task week-task--done' : 'week-task'}
      draggable={Boolean(onDragStart)}
      onDragStart={(event) => {
        if (!onDragStart) return
        event.dataTransfer.setData('text/plain', task.id)
        event.dataTransfer.effectAllowed = 'move'
        onDragStart(task.id)
      }}
      onDragEnd={() => onDragEnd?.()}
    >
      {onDragStart && (
        <span className="week-task__grip" aria-hidden="true">
          <GripIcon size={13} />
        </span>
      )}

      <button
        type="button"
        className="task__check"
        role="checkbox"
        aria-checked={task.done}
        aria-label={
          task.done
            ? `Markera "${task.text}" som ej klar`
            : `Markera "${task.text}" som klar`
        }
        onClick={onToggle}
      >
        {task.done && <CheckIcon size={13} />}
      </button>

      <button type="button" className="week-task__text" onClick={onToggle} title={task.text}>
        {task.text}
      </button>

      <RepeatControl
        task={task}
        todayKey={todayKey}
        onSetRepeat={onSetRepeat}
        compact
      />

      <DayMenu task={task} todayKey={todayKey} onMove={onMove} />

      <button
        type="button"
        className="icon-button icon-button--quiet week-task__remove"
        onClick={onRemove}
        aria-label={`Ta bort "${task.text}"`}
      >
        <CloseIcon size={14} />
      </button>
    </li>
  )
}

/* ---------- the "move to another day" menu ---------- */

type MenuProps = {
  task: Task
  todayKey: string
  onMove: (day: string | null) => void
}

function dayTag(day: string | null, todayKey: string): string {
  if (!day) return 'Ingen dag'
  if (day === todayKey) return 'Idag'
  if (day === addDays(todayKey, 1)) return 'Imorgon'
  return dayLabel(day, todayKey)
}

/**
 * A small popover with the days around today plus a free date, instead of a
 * native date input: on a phone that opens a full calendar for what is almost
 * always "today", "tomorrow" or "next Monday".
 */
export function DayMenu({ task, todayKey, onMove }: MenuProps) {
  const [open, setOpen] = useState(false)
  const [manual, setManual] = useState(task.day ?? '')
  const rootRef = useRef<HTMLSpanElement | null>(null)
  const tagRef = useRef<HTMLButtonElement | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setManual(task.day ?? '')
  }, [task.day])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        tagRef.current?.focus()
      }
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

  /* The menu takes focus when it opens, so a keyboard lands in the days
     instead of having to tab past the whole row. */
  useEffect(() => {
    if (!open) return
    popRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
  }, [open])

  const label = dayTag(task.day, todayKey)

  function pick(day: string | null) {
    onMove(day)
    setOpen(false)
    tagRef.current?.focus()
  }

  return (
    <span className="day-menu" ref={rootRef}>
      <button
        type="button"
        className="day-tag"
        ref={tagRef}
        aria-expanded={open}
        aria-label={`Byt dag för "${task.text}", nu ${label}`}
        onClick={() => setOpen((value) => !value)}
      >
        {label}
      </button>

      {open && (
        <div className="day-menu__pop" role="group" aria-label="Välj dag" ref={popRef}>
          <div className="day-menu__quick">
            {[
              { label: 'Idag', day: todayKey },
              { label: 'Imorgon', day: addDays(todayKey, 1) },
              { label: 'Måndag', day: nextMonday(todayKey) },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                className="day-menu__quick-option"
                aria-pressed={task.day === option.day}
                onClick={() => pick(option.day)}
              >
                {option.label}
                <span>{shortDate(option.day)}</span>
              </button>
            ))}
          </div>

          <label className="day-menu__field">
            <span>Annat datum</span>
            <input
              type="date"
              value={manual}
              onChange={(event) => setManual(event.target.value)}
            />
          </label>

          <div className="day-menu__actions">
            <button
              type="button"
              className="day-menu__action"
              disabled={!manual}
              onClick={() => pick(manual || null)}
            >
              Flytta hit
            </button>
            {task.day && (
              <button
                type="button"
                className="day-menu__action day-menu__action--quiet"
                onClick={() => pick(null)}
              >
                Ingen dag
              </button>
            )}
          </div>
        </div>
      )}
    </span>
  )
}

/** The next Monday, or a week from today if today already is Monday. */
export function nextMonday(todayKey: string): string {
  const date = parseDayKey(todayKey)
  if (!date) return todayKey
  const fromMonday = (date.getDay() + 6) % 7
  return addDays(todayKey, 7 - fromMonday)
}

/** "9 dec", short enough to sit in a menu row. */
export function shortDate(key: string): string {
  const date = parseDayKey(key)
  if (!date) return key
  const months = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
  return `${date.getDate()} ${months[date.getMonth()]}`
}
