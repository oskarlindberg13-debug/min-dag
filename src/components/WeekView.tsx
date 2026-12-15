import { useMemo, useState } from 'react'
import type { Task } from '../hooks/useTasks'
import type { RepeatRule } from '../lib/days'
import {
  bucketTasks,
  dayLabel,
  shiftWeek,
  startOfWeek,
  weekLabel,
  type WeekDay,
} from '../lib/days'
import { PlusIcon } from './Icons'
import { DayMenu, WeekTaskRow } from './WeekTaskRow'

type Props = {
  tasks: Task[]
  todayKey: string
  onAdd: (text: string, day: string) => void
  onToggle: (id: string) => void
  onRemove: (id: string) => void
  onMove: (id: string, day: string | null) => void
  onSetRepeat: (id: string, repeat: RepeatRule | null) => void
  onUndatedToDay: (day: string) => void
}

/**
 * The week: seven days, Monday first, with the work from before today collected
 * at the top so nothing quietly falls off the list when a day ends.
 */
export function WeekView({
  tasks,
  todayKey,
  onAdd,
  onToggle,
  onRemove,
  onMove,
  onSetRepeat,
  onUndatedToDay,
}: Props) {
  const thisMonday = useMemo(() => startOfWeek(todayKey), [todayKey])
  const [weekStart, setWeekStart] = useState(thisMonday)
  const [addingDay, setAddingDay] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropDay, setDropDay] = useState<string | null>(null)

  const buckets = useMemo(
    () => bucketTasks(tasks, weekStart, todayKey),
    [tasks, weekStart, todayKey],
  )

  const openCount = (list: Task[]) => list.filter((task) => !task.done).length

  function submit(day: string) {
    const text = draft.trim()
    if (!text) return
    onAdd(text, day)
    setDraft('')
    setAddingDay(null)
  }

  function drop(day: string) {
    if (!draggedId) return
    onMove(draggedId, day)
    setDraggedId(null)
    setDropDay(null)
  }

  const isCurrentWeek = weekStart === thisMonday

  return (
    <div className="week">
      <div className="week__nav">
        <button
          type="button"
          className="week__arrow"
          onClick={() => setWeekStart(shiftWeek(weekStart, -1))}
          aria-label="Föregående vecka"
        >
          <span aria-hidden="true">‹</span>
        </button>

        <button
          type="button"
          className="week__current"
          onClick={() => setWeekStart(thisMonday)}
          disabled={isCurrentWeek}
          title={isCurrentWeek ? 'Visar den här veckan' : 'Tillbaka till den här veckan'}
        >
          {isCurrentWeek ? <span className="week__now">Denna vecka</span> : 'Tillbaka'}
        </button>

        <span className="week__range">{weekLabel(weekStart)}</span>

        <button
          type="button"
          className="week__arrow"
          onClick={() => setWeekStart(shiftWeek(weekStart, 1))}
          aria-label="Nästa vecka"
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>

      {buckets.earlier.length > 0 && (
        <section className="week__group week__group--earlier" aria-label="Tidigare">
          <header className="week__group-head">
            <span className="week__group-name">Tidigare</span>
            <span className="week__count">{openCount(buckets.earlier)} ogjorda</span>
          </header>
          <p className="week__group-note">
            Kvar från dagar som passerat. Flytta dem till en dag, eller gör klart dem här.
          </p>
          <ul className="week-tasks">
            {buckets.earlier.map((task) => (
              <WeekTaskRow
                key={task.id}
                task={task}
                todayKey={todayKey}
                onToggle={() => onToggle(task.id)}
                onRemove={() => onRemove(task.id)}
                onMove={(day) => onMove(task.id, day)}
                onSetRepeat={(rule) => onSetRepeat(task.id, rule)}
                onDragStart={setDraggedId}
                onDragEnd={() => setDraggedId(null)}
              />
            ))}
          </ul>
        </section>
      )}

      <ol className="week__days">
        {buckets.days.map(({ day, tasks: dayTasks }) => (
          <WeekDayRow
            key={day.key}
            day={day}
            tasks={dayTasks}
            todayKey={todayKey}
            adding={addingDay === day.key}
            draft={draft}
            dropped={dropDay === day.key}
            onStartAdd={() => {
              setAddingDay(day.key)
              setDraft('')
            }}
            onCancelAdd={() => setAddingDay(null)}
            onDraft={setDraft}
            onSubmit={() => submit(day.key)}
            onToggle={onToggle}
            onRemove={onRemove}
            onMove={onMove}
            onSetRepeat={onSetRepeat}
            onDragStart={setDraggedId}
            onDragEnd={() => setDraggedId(null)}
            onDragOver={() => setDropDay(day.key)}
            onDragLeave={() => setDropDay((current) => (current === day.key ? null : current))}
            onDrop={() => drop(day.key)}
          />
        ))}
      </ol>

      {(buckets.later.length > 0 || buckets.undated.length > 0 || buckets.olderDone.length > 0) && (
        <div className="week__side">
          {buckets.later.length > 0 && (
            <section className="week__group" aria-label="Senare">
              <header className="week__group-head">
                <span className="week__group-name">Senare</span>
                <span className="week__count">{openCount(buckets.later)} ogjorda</span>
              </header>
              <ul className="week-tasks">
                {buckets.later.map((task) => (
                  <WeekTaskRow
                    key={task.id}
                    task={task}
                    todayKey={todayKey}
                    onToggle={() => onToggle(task.id)}
                    onRemove={() => onRemove(task.id)}
                    onMove={(day) => onMove(task.id, day)}
                    onSetRepeat={(rule) => onSetRepeat(task.id, rule)}
                    onDragStart={setDraggedId}
                    onDragEnd={() => setDraggedId(null)}
                  />
                ))}
              </ul>
            </section>
          )}

          {buckets.undated.length > 0 && (
            <section className="week__group" aria-label="Ingen dag">
              <header className="week__group-head">
                <span className="week__group-name">Ingen dag</span>
                <span className="week__count">{openCount(buckets.undated)} ogjorda</span>
              </header>
              <ul className="week-tasks">
                {buckets.undated.map((task) => (
                  <WeekTaskRow
                    key={task.id}
                    task={task}
                    todayKey={todayKey}
                    onToggle={() => onToggle(task.id)}
                    onRemove={() => onRemove(task.id)}
                    onMove={(day) => onMove(task.id, day)}
                    onSetRepeat={(rule) => onSetRepeat(task.id, rule)}
                    onDragStart={setDraggedId}
                    onDragEnd={() => setDraggedId(null)}
                  />
                ))}
              </ul>
              <button
                type="button"
                className="text-button week__bulk"
                onClick={() => onUndatedToDay(todayKey)}
              >
                Lägg alla på idag
              </button>
            </section>
          )}

          {buckets.olderDone.length > 0 && (
            <p className="week__older-done">
              {buckets.olderDone.length} klara från tidigare veckor
            </p>
          )}
        </div>
      )}

      <p className="week__hint">
        Dra en uppgift till en dag, eller tryck på dagsetiketten för att flytta den.
      </p>
    </div>
  )
}

/* ---------- one day ---------- */

type DayProps = {
  day: WeekDay
  tasks: Task[]
  todayKey: string
  adding: boolean
  draft: string
  dropped: boolean
  onStartAdd: () => void
  onCancelAdd: () => void
  onDraft: (value: string) => void
  onSubmit: () => void
  onToggle: (id: string) => void
  onRemove: (id: string) => void
  onMove: (id: string, day: string | null) => void
  onSetRepeat: (id: string, repeat: RepeatRule | null) => void
  onDragStart: (id: string) => void
  onDragEnd: () => void
  onDragOver: () => void
  onDragLeave: () => void
  onDrop: () => void
}

function WeekDayRow({
  day,
  tasks,
  todayKey,
  adding,
  draft,
  dropped,
  onStartAdd,
  onCancelAdd,
  onDraft,
  onSubmit,
  onToggle,
  onRemove,
  onMove,
  onSetRepeat,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
}: DayProps) {
  const open = tasks.filter((task) => !task.done).length

  return (
    <li
      className={[
        'week-day',
        day.isToday ? 'week-day--today' : '',
        day.isPast ? 'week-day--past' : '',
        dropped ? 'week-day--over' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onDragOver={(event) => {
        event.preventDefault()
        onDragOver()
      }}
      onDragLeave={onDragLeave}
      onDrop={(event) => {
        event.preventDefault()
        onDrop()
      }}
    >
      <div className="week-day__head">
        <span className="week-day__name">{day.weekday}</span>
        <span className="week-day__number">{day.dayNumber}</span>
        <span className="week-day__month">{day.month}</span>
        {day.isToday && <span className="week-day__today">Idag</span>}
        {open > 0 && <span className="week-day__count">{open}</span>}

        <button
          type="button"
          className="week-day__add"
          onClick={adding ? onCancelAdd : onStartAdd}
          aria-label={
            adding
              ? `Avbryt ny uppgift ${dayLabel(day.key, todayKey)}`
              : `Ny uppgift ${dayLabel(day.key, todayKey)}`
          }
        >
          <PlusIcon size={14} />
        </button>
      </div>

      {adding && (
        <form
          className="week-day__form"
          onSubmit={(event) => {
            event.preventDefault()
            onSubmit()
          }}
        >
          <input
            className="week-day__input"
            value={draft}
            autoFocus
            maxLength={280}
            placeholder={`Ny uppgift ${dayLabel(day.key, todayKey).toLowerCase()}`}
            aria-label={`Ny uppgift ${dayLabel(day.key, todayKey)}`}
            onChange={(event) => onDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onCancelAdd()
            }}
          />
          <button type="submit" className="button button--primary week-day__submit">
            Lägg till
          </button>
        </form>
      )}

      {tasks.length > 0 && (
        <ul className="week-tasks">
          {tasks.map((task) => (
            <WeekTaskRow
              key={task.id}
              task={task}
              todayKey={todayKey}
              onToggle={() => onToggle(task.id)}
              onRemove={() => onRemove(task.id)}
              onMove={(target) => onMove(task.id, target)}
              onSetRepeat={(rule) => onSetRepeat(task.id, rule)}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
            />
          ))}
        </ul>
      )}
    </li>
  )
}
