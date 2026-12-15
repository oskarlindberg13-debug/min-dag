import { useEffect, useMemo, useRef, useState } from 'react'
import type { EventColor, RepeatRule, SyncEvent, SyncTask } from '../lib/merge'
import {
  completeTime,
  dayInMonth,
  dayTitle,
  isClockTime,
  longDayLabel,
  monthLabel,
  monthOf,
  monthStart,
  shiftMonth,
  weekRangeLabel,
} from '../lib/events'
import { addDays, isValidDayKey, startOfCalendarWeek } from '../lib/days'
import { COMPOSE_EVENT_EVENT } from '../lib/dock'
import { tasksAsEvents } from '../lib/schedule'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { readStored, writeStored } from '../lib/storage'
import {
  CalendarClockIcon,
  CalendarIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
} from './Icons'
import { Sheet } from './Sheet'
import { draftFrom, draftToInput, emptyDraft, EventForm, type Draft } from './EventForm'
import { MonthView } from './MonthView'
import { NowStrip } from './NowStrip'
import { TimelineView } from './TimelineView'

type Props = {
  events: SyncEvent[]
  todayKey: string
  /** Returns the day the event landed on, or null if it could not be saved. */
  onAdd: (input: EventInput) => string | null
  onUpdate: (id: string, input: EventInput) => string | null
  onRemove: (id: string) => void
  /** The tasks, so the chosen day can say how many wait on it. */
  tasks: SyncTask[]
  onMakeTask: (event: SyncEvent, day: string) => void
  /** A task written in the calendar lands on the clicked day. */
  onAddTask: (text: string, day: string) => void
  /** True while a task from the list is being dragged over the page. */
  dragging: boolean
  /** The day and time under the finger, so the slot can show it is a target. */
  dropSlot: { day: string; time: string } | null
}

type EventInput = {
  title: string
  day: string
  time: string | null
  endTime: string | null
  repeat: RepeatRule | null
  color: EventColor | null
  endDay: string | null
  note: string
}

type Mode = 'month' | 'week' | 'day'

/** A clicked quarter-hour, before it is known what it becomes. */
type Choice = { day: string; time: string; mode: 'choose' | 'task'; text: string }

const MODES: { id: Mode; label: string; shortcut: string }[] = [
  { id: 'month', label: 'Månad', shortcut: 'M' },
  { id: 'week', label: 'Vecka', shortcut: 'W' },
  { id: 'day', label: 'Dag', shortcut: 'D' },
]

/** The chosen view is remembered per device, like the task view and theme. */
const MODE_KEY = 'dagens.calView.v1'

function readMode(): Mode {
  const saved = readStored<string>(MODE_KEY, 'month')
  return saved === 'week' || saved === 'day' ? saved : 'month'
}

/**
 * The app's own calendar, with three views of the same data, laid out like the
 * reference calendar: a toolbar on top (new event, today, navigation, view
 * menu), a Sunday-first month grid, and a 00–24 week/day timeline.
 *
 * The chosen day and shown week/month are kept here, so switching views never
 * loses your place. M/W/D switch views from the keyboard unless a field has
 * focus, matching the reference.
 */
export function CalendarPanel({
  events,
  todayKey,
  onAdd,
  onUpdate,
  onRemove,
  tasks,
  onMakeTask,
  onAddTask,
  dragging,
  dropSlot,
}: Props) {
  const [mode, setMode] = useState<Mode>(readMode)
  /* On a phone the form is a sheet at the bottom edge, not a box far down the
     page where the dock covers it. */
  const narrow = useMediaQuery('(max-width: 620px)')
  const [month, setMonth] = useState(() => monthOf(todayKey))
  const [weekStart, setWeekStart] = useState(() => startOfCalendarWeek(todayKey))
  const [day, setDay] = useState(todayKey)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [choice, setChoice] = useState<Choice | null>(null)
  const [added, setAdded] = useState('')
  const [error, setError] = useState('')
  const [viewOpen, setViewOpen] = useState(false)
  const viewRef = useRef<HTMLDivElement | null>(null)
  const viewTriggerRef = useRef<HTMLButtonElement | null>(null)
  const viewMenuRef = useRef<HTMLDivElement | null>(null)

  /* A task without a day cannot belong to one particular day, so only dated
     tasks count here. */
  const openTasks = tasks.filter((task) => !task.done && task.day === day).length
  /* Scheduled tasks are the other half of the calendar: they are drawn beside
     the events, at the hour they were dropped on. */
  const scheduled = useMemo(() => tasksAsEvents(tasks), [tasks])

  function changeMode(next: Mode) {
    setMode(next)
    writeStored(MODE_KEY, next)
    setDraft(null)
    setChoice(null)
  }

  function selectDay(dayKey: string) {
    setDay(dayKey)
    setMonth(monthOf(dayKey))
    setWeekStart(startOfCalendarWeek(dayKey))
    setDraft(null)
    setChoice(null)
  }

  function showWeek(weekStartKey: string) {
    setWeekStart(weekStartKey)
    setMonth(monthOf(weekStartKey))
    /* Keep the chosen day inside the shown week, so Day mode follows along
       instead of pointing at a day that is no longer on screen. */
    const inside = day >= weekStartKey && day <= addDays(weekStartKey, 6)
    if (!inside) setDay(weekStartKey)
  }

  function showDay(dayKey: string) {
    setDay(dayKey)
    setMonth(monthOf(dayKey))
    setWeekStart(startOfCalendarWeek(dayKey))
  }

  /* The toolbar steps whatever the view shows: a month, a week or a day. */
  function step(amount: number) {
    setDraft(null)
    setChoice(null)
    if (mode === 'month') {
      const next = shiftMonth(month, amount)
      setMonth(next)
      /* Keep the chosen day's number inside the new month, the way the
         reference keeps one currentDate while stepping months. */
      const lastOfNext = addDays(monthStart(shiftMonth(next, 1)), -1)
      const lastNumber = Number(lastOfNext.slice(8, 10)) || 28
      const wanted = Number(day.slice(8, 10)) || 1
      const nextDay = dayInMonth(next, Math.min(wanted, lastNumber))
      setDay(nextDay)
      setWeekStart(startOfCalendarWeek(nextDay))
    } else if (mode === 'week') {
      showWeek(addDays(weekStart, amount * 7))
    } else {
      showDay(addDays(day, amount))
    }
  }

  function goToday() {
    setMonth(monthOf(todayKey))
    setWeekStart(startOfCalendarWeek(todayKey))
    setDay(todayKey)
    setDraft(null)
    setChoice(null)
  }

  const stepUnit = mode === 'month' ? 'månad' : mode === 'week' ? 'vecka' : 'dag'
  const label =
    mode === 'month'
      ? monthLabel(month)
      : mode === 'week'
        ? weekRangeLabel(weekStart)
        : dayTitle(day)
  const currentMode = MODES.find((item) => item.id === mode) ?? MODES[0]

  function openNew(dayKey = day, time = '') {
    setChoice(null)
    setDraft(emptyDraft(dayKey, time))
    setError('')
  }

  function openEdit(event: SyncEvent) {
    setChoice(null)
    setDraft(draftFrom(event))
    setError('')
  }

  function closeDraft() {
    setDraft(null)
    setError('')
  }

  /* An empty quarter-hour asks what it should become, the way a calendar
     does: an event with a time, or a task for that day. */
  function openChoice(dayKey: string, time: string) {
    setChoice({ day: dayKey, time, mode: 'choose', text: '' })
    setDraft(null)
    setError('')
    setAdded('')
  }

  /* The bottom bar's "Ny händelse" opens the same form as the button in the
     toolbar, and brings it into view. */
  useEffect(() => {
    const compose = () => {
      openNew(mode === 'week' ? todayKey : day)
      /* A sheet is already on screen; the inline box has to be brought into
         view. */
      if (narrow) return
      window.setTimeout(() => {
        document.querySelector('.cal__edit')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }, 30)
    }
    window.addEventListener(COMPOSE_EVENT_EVENT, compose)
    return () => window.removeEventListener(COMPOSE_EVENT_EVENT, compose)
  }, [mode, day, todayKey, narrow])

  /* Escape closes the choice from anywhere: the click that opened it left
     focus on the quarter-hour button, outside the card. */
  useEffect(() => {
    if (!choice) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setChoice(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [choice])

  /* M/W/D switch the view, like the reference; fields keep their letters. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.isContentEditable ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return
      }
      const key = event.key.toLowerCase()
      if (key === 'm') changeMode('month')
      else if (key === 'w') changeMode('week')
      else if (key === 'd') changeMode('day')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /* The view menu behaves like a menu: outside click closes it, Escape closes
     it and returns focus, and the chosen item takes focus when it opens. */
  useEffect(() => {
    if (!viewOpen) return
    const onDown = (event: PointerEvent) => {
      if (!viewRef.current?.contains(event.target as Node)) setViewOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    const selected =
      viewMenuRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ??
      viewMenuRef.current?.querySelector<HTMLButtonElement>('button')
    selected?.focus()
    return () => document.removeEventListener('pointerdown', onDown)
  }, [viewOpen])

  function onMenuKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      viewMenuRef.current?.querySelectorAll<HTMLButtonElement>('.cal__view-option') ?? [],
    )
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Escape') {
      event.preventDefault()
      setViewOpen(false)
      viewTriggerRef.current?.focus()
      return
    }
    if (event.key === 'Tab') {
      setViewOpen(false)
      return
    }
    let next = current
    if (event.key === 'ArrowDown') next = (current + 1 + items.length) % items.length
    else if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else return
    event.preventDefault()
    items[next]?.focus()
  }

  function pickMode(next: Mode) {
    changeMode(next)
    setViewOpen(false)
    viewTriggerRef.current?.focus()
  }

  function saveTask() {
    if (!choice) return
    const text = choice.text.trim()
    if (!text) return
    onAddTask(text, choice.day)
    setAdded(`Uppgift tillagd · ${longDayLabel(choice.day)}`)
    setChoice(null)
    window.setTimeout(() => setAdded(''), 2600)
  }

  function submit() {
    if (!draft) return
    /* A time that was typed but never left, like "143", is finished here so
       Enter does the same thing as tabbing out of the field. */
    const time = completeTime(draft.time)
    const endTime = completeTime(draft.endTime)
    if ((time && !isClockTime(time)) || (endTime && !isClockTime(endTime))) {
      setError('Tiden måste vara mellan 00:00 och 23:59.')
      return
    }
    const input = draftToInput({ ...draft, time, endTime })
    if (!input.title.trim()) {
      setError('Händelsen behöver en titel.')
      return
    }
    if (input.endTime && !input.time) {
      setError('Sätt en starttid först.')
      return
    }
    if (input.time && input.endTime && input.endTime <= input.time) {
      setError('Sluttiden måste vara efter starttiden.')
      return
    }
    /* The date field can be cleared, and an event without a day cannot be
       saved: the server would reject the whole list instead of the row. */
    if (!isValidDayKey(input.day)) {
      setError('Välj en dag för händelsen.')
      return
    }
    if (draft.endDay && !isValidDayKey(draft.endDay)) {
      setError('Välj en giltig sista dag.')
      return
    }
    if (draft.endDay && draft.endDay < input.day) {
      setError('Sista dagen måste vara efter första dagen.')
      return
    }
    const savedDay = draft.id ? onUpdate(draft.id, input) : onAdd(input)
    if (!savedDay) {
      setError('Det gick inte att spara händelsen. Försök igen.')
      return
    }
    /* Follow the event to the day it was saved on, so a new event written from
       a past week is visible instead of landing off-screen. A repeating event
       dated in the past lands on its next occurrence, which is not the day in
       the field, so the panel takes the day the store reports back. */
    selectDay(savedDay)
    setDraft(null)
    setError('')
  }

  function remove(id: string) {
    onRemove(id)
    setDraft(null)
  }

  return (
    <section className="panel calendar" aria-labelledby="calendar-title">
      <header className="panel__head">
        <div className="panel__heading">
          <CalendarIcon size={17} className="panel__icon" />
          <h2 className="panel__title" id="calendar-title">
            Kalender
          </h2>
        </div>
      </header>

      {/* One toolbar for all three views, like the reference: new event and
          Idag on the left, arrows and title in the middle, view menu right. */}
      <div className="cal__bar">
        <div className="cal__bar-left">
          <button
            type="button"
            className="button button--primary cal__new"
            aria-label="Ny händelse"
            title="Ny händelse"
            onClick={() => openNew(day)}
          >
            <PlusIcon size={16} />
            <span className="cal__new-label">Ny händelse</span>
          </button>
          <button
            type="button"
            className="button button--ghost cal__today"
            aria-label="Idag"
            title="Idag"
            onClick={goToday}
          >
            <CalendarClockIcon size={16} />
            <span className="cal__today-label">Idag</span>
          </button>
        </div>

        <div className="cal__nav">
          <button
            type="button"
            className="icon-button cal__step"
            onClick={() => step(-1)}
            aria-label={`Föregående ${stepUnit}`}
            title={`Föregående ${stepUnit}`}
          >
            <ChevronLeftIcon size={16} />
          </button>
          <h3 className="cal__month" aria-live="polite">
            {label}
          </h3>
          <button
            type="button"
            className="icon-button cal__step"
            onClick={() => step(1)}
            aria-label={`Nästa ${stepUnit}`}
            title={`Nästa ${stepUnit}`}
          >
            <ChevronRightIcon size={16} />
          </button>
        </div>

        <div className="cal__view" ref={viewRef}>
          <button
            ref={viewTriggerRef}
            type="button"
            className="cal__view-trigger"
            aria-haspopup="menu"
            aria-expanded={viewOpen}
            aria-controls="cal-view-menu"
            aria-label={`Kalendervy: ${currentMode.label}`}
            title="Byt kalendervy"
            onClick={() => setViewOpen((open) => !open)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setViewOpen(true)
              }
            }}
          >
            <span className="cal__view-full" aria-hidden="true">
              {currentMode.label}
            </span>
            <span className="cal__view-short" aria-hidden="true">
              {currentMode.label.charAt(0)}
            </span>
            <ChevronDownIcon size={14} />
          </button>
          {viewOpen && (
            <div
              ref={viewMenuRef}
              id="cal-view-menu"
              className="cal__view-menu"
              role="menu"
              aria-label="Kalendervy"
              onKeyDown={onMenuKey}
            >
              {MODES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={mode === item.id}
                  className="cal__view-option"
                  tabIndex={mode === item.id ? 0 : -1}
                  onClick={() => pickMode(item.id)}
                >
                  <span>{item.label}</span>
                  <kbd>{item.shortcut}</kbd>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* The one line that answers "where am I now": the event running, what
          comes next and how much is left of the day. */}
      <NowStrip events={events} todayKey={todayKey} />

      {dragging && (
        <p className="cal__drop-hint" aria-hidden="true">
          Släpp på en dag eller en tid.
        </p>
      )}

      {mode === 'month' && (
        <MonthView
          events={events}
          todayKey={todayKey}
          month={month}
          selected={day}
          draft={draft}
          onSelect={selectDay}
          onNew={openNew}
          onEdit={openEdit}
          onRemove={remove}
          openTasks={openTasks}
          tasks={tasks}
          onMakeTask={onMakeTask}
          scheduled={scheduled}
          dropSlot={dropSlot}
        />
      )}

      {mode !== 'month' && (
        <TimelineView
          events={events}
          todayKey={todayKey}
          weekStart={weekStart}
          day={day}
          mode={mode}
          draftOpen={Boolean(draft)}
          onDay={showDay}
          onNew={openNew}
          onPickSlot={openChoice}
          onEdit={openEdit}
          scheduled={scheduled}
          dropSlot={dropSlot}
        />
      )}

      {choice && !draft && (
        <div
          className="slot-choice"
          role="group"
          aria-label={`Lägg till ${longDayLabel(choice.day)} kl. ${choice.time}`}
        >
          <p className="slot-choice__when">
            Kl. {choice.time} · {longDayLabel(choice.day)}
          </p>
          {choice.mode === 'choose' ? (
            <div className="slot-choice__actions">
              <button
                type="button"
                className="button button--primary"
                onClick={() => openNew(choice.day, choice.time)}
              >
                Händelse
              </button>
              <button
                type="button"
                className="button button--ghost"
                onClick={() => setChoice({ ...choice, mode: 'task' })}
              >
                Uppgift
              </button>
              <button type="button" className="text-button" onClick={() => setChoice(null)}>
                Avbryt
              </button>
            </div>
          ) : (
            <form
              className="slot-choice__task"
              onSubmit={(event) => {
                event.preventDefault()
                saveTask()
              }}
            >
              <label className="slot-choice__field">
                <span className="visually-hidden">Uppgift</span>
                <input
                  className="slot-choice__input"
                  value={choice.text}
                  placeholder="Vad ska göras?"
                  maxLength={280}
                  autoFocus
                  onChange={(event) => setChoice({ ...choice, text: event.target.value })}
                />
              </label>
              <button type="submit" className="button button--primary">
                Spara uppgift
              </button>
              <button type="button" className="text-button" onClick={() => setChoice(null)}>
                Avbryt
              </button>
            </form>
          )}
        </div>
      )}

      {added && <p className="slot-choice__done">{added}</p>}

      {draft &&
        (narrow ? (
          /* The same form, as the same kind of sheet as the scheduling one:
             it opens over the page instead of growing at the bottom of it. */
          <Sheet
            titleId="event-form-title"
            eyebrow="Kalender"
            title={draft.id ? 'Redigera händelse' : 'Ny händelse'}
            onClose={closeDraft}
          >
            <EventForm
              draft={draft}
              error={error}
              native
              onChange={(next) => {
                setDraft(next)
                if (error) setError('')
              }}
              onSubmit={submit}
              onCancel={closeDraft}
              onRemove={remove}
            />
          </Sheet>
        ) : (
          <div className="cal__edit">
            <p className="cal__edit-title">
              {draft.id ? 'Redigera händelse' : 'Ny händelse'}
            </p>
            <EventForm
              draft={draft}
              error={error}
              onChange={(next) => {
                setDraft(next)
                if (error) setError('')
              }}
              onSubmit={submit}
              onCancel={closeDraft}
              onRemove={remove}
            />
          </div>
        ))}
    </section>
  )
}
