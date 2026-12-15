import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SyncEvent, SyncTask } from '../lib/merge'
import {
  countInMonth,
  dayHeading,
  endDayOf,
  eventCountLabel,
  eventCoversDay,
  eventsForDay,
  eventTintFor,
  isPastOn,
  isSpanningEvent,
  longDayLabel,
  monthGrid,
  monthLabel,
  shortDayTitle,
  sortedDayEvents,
  taskCountLabel,
  timeLabel,
  weekLoad,
  weekdayHeaders,
} from '../lib/events'
import { addDays, repeatLabel, startOfCalendarWeek, weekLabel } from '../lib/days'
import { CloseIcon, PencilIcon, PlusIcon } from './Icons'
import type { Draft } from './EventForm'

type Props = {
  events: SyncEvent[]
  todayKey: string
  month: string
  selected: string
  draft: Draft | null
  onSelect: (day: string) => void
  onNew: (day?: string, time?: string) => void
  onEdit: (event: SyncEvent) => void
  onRemove: (id: string) => void
  /** How many open tasks wait on the chosen day, so the two pages agree. */
  openTasks: number
  /** All tasks, so the chosen day's week can say how busy it is. */
  tasks: SyncTask[]
  onMakeTask: (event: SyncEvent, day: string) => void
  /** Tasks with a day and a time, drawn beside the events. */
  scheduled: SyncEvent[]
  /** The day under a dragged task, so the cell can show that it is a target. */
  dropSlot: { day: string; time: string } | null
}

/** The height of one month pill plus its gap, matching --event-height + gap. */
const EVENT_SLOT_HEIGHT = 33

type PopoverState = { day: string; top: number; left: number; width: number }

/**
 * The month: seven columns of days, Sunday first like the reference, and the
 * chosen day's events under them.
 *
 * Each cell measures its event area with a ResizeObserver and shows as many
 * 29 px pills as fit (2 on a phone, 3 on a tablet, 4 on a wide screen). When
 * more remain, a "+N fler" button opens a popover with every event that day.
 * Clicking a pill edits that event; clicking the empty cell chooses the day,
 * and double-clicking it starts a new event at 09:00.
 */
export function MonthView({
  events,
  todayKey,
  month,
  selected,
  draft,
  onSelect,
  onNew,
  onEdit,
  onRemove,
  openTasks,
  tasks,
  onMakeTask,
  scheduled,
  dropSlot,
}: Props) {
  /* Which event was just turned into a task, so the row can say so instead of
     looking like nothing happened. */
  const [made, setMade] = useState<string | null>(null)
  const [visibleSlots, setVisibleSlots] = useState(2)
  const measureRef = useRef<HTMLDivElement | null>(null)
  const [pop, setPop] = useState<PopoverState | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  const cells = useMemo(() => monthGrid(month, todayKey), [month, todayKey])
  const dayEvents = useMemo(() => eventsForDay(events, selected), [events, selected])
  /* A scheduled task is the other kind of row on this day: same time, same
     day, but ticked off in the list. It is shown, not edited, here. */
  const dayTasks = useMemo(
    () => eventsForDay(scheduled, selected),
    [scheduled, selected],
  )
  const monthTotal = countInMonth(events, month)
  /* The chosen day's week is the calendar week (Sunday first), like the week
     view, so the load line and the grid never disagree. */
  const selectedWeek = startOfCalendarWeek(selected)
  const load = useMemo(
    () => weekLoad(events, tasks, selectedWeek),
    [events, tasks, selectedWeek],
  )
  /* A repeating event is listed on every day it happens, not only on the day
     it started, because that is where you look for it. Multi-day events cover
     every day from their start to their end, and sort first. */
  const byDay = useMemo(() => {
    const map = new Map<string, SyncEvent[]>()
    for (const cell of cells) map.set(cell.key, sortedDayEvents(events, cell.key))
    return map
  }, [events, cells])

  const now = new Date()
  const nowMinutes = now.getHours() * 60 + now.getMinutes()

  /* Measure the first cell's event area: every other cell has the same
     minimum height from CSS, so the first cell tells us how many 29 px pills
     fit. The extra slot is reserved for "+N fler" whenever events overflow. */
  useLayoutEffect(() => {
    const node = measureRef.current
    if (!node) return
    const measure = () => {
      const fit = Math.floor(node.clientHeight / EVENT_SLOT_HEIGHT)
      setVisibleSlots(Math.max(0, fit))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const closePop = useCallback((restoreFocus = false) => {
    setPop(null)
    if (restoreFocus) triggerRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!pop) return
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (target && popRef.current?.contains(target)) return
      if (target instanceof Element && target.closest('.cal__more')) return
      closePop()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        closePop(true)
      }
    }
    const onResize = () => closePop()
    const onScroll = (event: Event) => {
      /* Scrolling inside the popover itself keeps it open. */
      if (event.target instanceof Node && popRef.current?.contains(event.target)) return
      closePop()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [pop, closePop])

  function openMore(day: string, button: HTMLButtonElement, count: number) {
    if (pop?.day === day) {
      closePop()
      return
    }
    const rect = button.getBoundingClientRect()
    const width = Math.min(260, window.innerWidth - 16)
    const estimated = 42 + count * EVENT_SLOT_HEIGHT + 16
    let top = rect.bottom + 6
    if (top + estimated > window.innerHeight - 8) {
      top = Math.max(8, rect.top - estimated - 6)
    }
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
    triggerRef.current = button
    setPop({ day, top, left, width })
  }

  const popEvents = pop ? sortedDayEvents(events, pop.day) : []

  return (
    <>
      <div className="cal__grid" role="group" aria-label={`${monthLabel(month)}, månad`}>
        {weekdayHeaders().map((name) => (
          /* Three letters, not one: "T" stood for both tisdag and torsdag. */
          <div className="cal__weekday" key={name} aria-hidden="true">
            {name.charAt(0).toUpperCase()}
            {name.slice(1)}
          </div>
        ))}
        {cells.map((cell, index) => {
          const list = byDay.get(cell.key) ?? []
          const count = list.length
          const fit = Math.max(0, visibleSlots)
          const shown = count <= fit ? list : list.slice(0, Math.max(0, fit - 1))
          const hidden = count - shown.length
          const isSelected = cell.key === selected
          const column = index % 7
          return (
            <div
              key={cell.key}
              className="cal__cell"
              data-outside={!cell.inMonth ? 'true' : undefined}
              data-today={cell.isToday ? 'true' : undefined}
              data-selected={isSelected ? 'true' : undefined}
              data-has-events={count > 0 ? 'true' : undefined}
              /* A drop target: the day, and nine o'clock until a time is given. */
              data-slot-day={cell.key}
              data-slot-time="09:00"
              data-over={dropSlot?.day === cell.key ? 'true' : undefined}
            >
              {/* One real button covers the cell behind the pills, so a click
                  anywhere empty chooses the day and a screen reader hears the
                  date in words. Double-click starts a new event at 09:00. */}
              <button
                type="button"
                className="cal__cell-select"
                aria-pressed={isSelected}
                aria-label={`${longDayLabel(cell.key)}${cell.isToday ? ', idag' : ''}${
                  count > 0 ? (count === 1 ? ', 1 händelse' : `, ${count} händelser`) : ''
                }`}
                onClick={() => onSelect(cell.key)}
                onDoubleClick={() => onNew(cell.key, '09:00')}
              />
              <span className="cal__number" aria-hidden="true">
                {cell.dayNumber}
              </span>
              <div
                className="cal__chips"
                ref={index === 0 ? measureRef : undefined}
                aria-hidden={count === 0 ? true : undefined}
              >
                {shown.map((event) => {
                  const end = endDayOf(event)
                  const multi = end !== null
                  const continuedFromPrev =
                    multi &&
                    eventCoversDay(event, addDays(cell.key, -1)) &&
                    eventCoversDay(event, cell.key)
                  const continuesNext =
                    multi && eventCoversDay(event, addDays(cell.key, 1))
                  const isFirst = !continuedFromPrev
                  const isLast = !continuesNext
                  const showTime = Boolean(event.time) && isFirst
                  const past = isPastOn(event, cell.key, todayKey, nowMinutes)
                  const bleed = continuesNext && column < 6
                  return (
                    <button
                      key={event.id}
                      type="button"
                      className="cal__chip"
                      data-tint={eventTintFor(event)}
                      data-past={past ? 'true' : undefined}
                      data-multi={multi ? 'true' : undefined}
                      data-first={isFirst ? 'true' : 'false'}
                      data-last={isLast ? 'true' : 'false'}
                      data-bleed={bleed ? 'true' : undefined}
                      aria-label={`Redigera ${event.title}, ${
                        multi
                          ? `flerdygn ${longDayLabel(event.day)} till ${longDayLabel(end as string)}`
                          : timeLabel(event.time, event.endTime)
                      }`}
                      title={`${event.title} · ${timeLabel(event.time, event.endTime)}`}
                      onClick={(clickEvent) => {
                        clickEvent.stopPropagation()
                        onEdit(event)
                      }}
                    >
                      {isFirst ? (
                        <span className="cal__chip-label">
                          {showTime && <span className="cal__chip-time">{event.time}</span>}
                          <span className="cal__chip-title">{event.title}</span>
                        </span>
                      ) : (
                        <span className="cal__chip-label" />
                      )}
                    </button>
                  )
                })}
                {hidden > 0 && (
                  <button
                    type="button"
                    className="cal__more"
                    aria-haspopup="dialog"
                    aria-expanded={pop?.day === cell.key}
                    aria-label={`Visa alla ${count} händelser ${longDayLabel(cell.key)}`}
                    onClick={(clickEvent) => {
                      clickEvent.stopPropagation()
                      openMore(cell.key, clickEvent.currentTarget, count)
                    }}
                  >
                    <span className="cal__more-count">+{hidden}</span>
                    <span className="cal__more-word"> fler</span>
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {pop &&
        createPortal(
          <div
            ref={popRef}
            className="cal__pop"
            role="dialog"
            aria-label={`Händelser ${shortDayTitle(pop.day)}`}
            style={{ top: pop.top, left: pop.left, width: pop.width }}
          >
            <p className="cal__pop-title">{shortDayTitle(pop.day)}</p>
            <div className="cal__pop-list">
              {popEvents.map((event) => {
                const end = endDayOf(event)
                const firstOfSpan = !end || event.day === pop.day || !eventCoversDay(event, addDays(pop.day, -1))
                return (
                  <button
                    key={event.id}
                    type="button"
                    className="cal__chip cal__pop-event"
                    data-tint={eventTintFor(event)}
                    data-past={isPastOn(event, pop.day, todayKey, nowMinutes) ? 'true' : undefined}
                    onClick={() => {
                      onEdit(event)
                      closePop()
                    }}
                  >
                    <span className="cal__chip-label">
                      {event.time && firstOfSpan && (
                        <span className="cal__chip-time">{event.time}</span>
                      )}
                      <span className="cal__chip-title">{event.title}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>,
          document.body,
        )}

      <div className="cal__day">
        <div className="cal__day-head">
          <h3 className="cal__day-title">{dayHeading(selected, todayKey)}</h3>
          <span className="cal__count">
            {monthTotal === 0
              ? 'Inga händelser i månaden'
              : monthTotal === 1
                ? '1 händelse i månaden'
                : `${monthTotal} händelser i månaden`}
          </span>
        </div>

        <p className="cal__day-load">
          Veckan {weekLabel(selectedWeek)} ·{' '}
          {load.events === 0 && load.openTasks === 0
            ? 'lugnt'
            : `${eventCountLabel(load.events)} · ${taskCountLabel(load.openTasks)}`}
        </p>

        {openTasks > 0 && (
          <p className="cal__day-tasks">
            {openTasks === 1 ? '1 uppgift väntar' : `${openTasks} uppgifter väntar`}
          </p>
        )}

        {dayEvents.length > 0 ? (
          <ul className="cal__list">
            {dayEvents.map((event) => (
              <li className="cal__item" key={event.id}>
                <span
                  className="cal__time"
                  data-whole={!event.time ? 'true' : undefined}
                  title={timeLabel(event.time, event.endTime)}
                >
                  {event.time ?? 'Heldag'}
                  {event.time && event.endTime && (
                    <span className="cal__time-end">till {event.endTime}</span>
                  )}
                </span>
                <span className="cal__body">
                  <span className="cal__title">{event.title}</span>
                  {isSpanningEvent(event) && endDayOf(event) && (
                    <span className="cal__repeat">
                      Till {longDayLabel(endDayOf(event) as string)}
                    </span>
                  )}
                  {event.repeat && (
                    <span className="cal__repeat">{repeatLabel(event.repeat)}</span>
                  )}
                  {event.note && <span className="cal__note">{event.note}</span>}
                  <button
                    type="button"
                    className="cal__make-task"
                    aria-disabled={made === event.id || undefined}
                    onClick={() => {
                      if (made === event.id) return
                      onMakeTask(event, selected)
                      setMade(event.id)
                      window.setTimeout(() => setMade((id) => (id === event.id ? null : id)), 2600)
                    }}
                  >
                    {made === event.id ? 'Uppgift tillagd' : 'Gör en uppgift'}
                  </button>
                </span>
                <span className="cal__tools">
                  <button
                    type="button"
                    className="cal__tool"
                    onClick={() => onEdit(event)}
                    aria-label={`Redigera ${event.title}`}
                    title="Ändra händelsen"
                  >
                    <PencilIcon size={12} />
                    <span aria-hidden="true">Ändra</span>
                  </button>
                  <button
                    type="button"
                    className="cal__tool cal__tool--remove"
                    onClick={() => onRemove(event.id)}
                    aria-label={`Ta bort ${event.title}`}
                    title="Ta bort händelsen"
                  >
                    <CloseIcon size={11} />
                    <span aria-hidden="true">Ta bort</span>
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          !draft && (
            <div className="empty">
              <p className="empty__title">
                {selected === todayKey
                  ? 'Inget in planerat i dag.'
                  : 'Inget in planerat den här dagen.'}
              </p>
              <p className="empty__text">
                Lägg till en händelse, så syns den i kalendern direkt.
              </p>
              <button
                type="button"
                className="button button--primary empty__action"
                onClick={() => onNew(selected)}
              >
                Ny händelse
              </button>
            </div>
          )
        )}

        {dayTasks.length > 0 && (
          <ul className="cal__list cal__list--tasks" aria-label="Uppgifter med tid">
            {dayTasks.map((task) => (
              <li className="cal__item cal__item--task" key={task.id}>
                <span className="cal__time" title={timeLabel(task.time, task.endTime)}>
                  {task.time}
                  {task.endTime && <span className="cal__time-end">till {task.endTime}</span>}
                </span>
                <span className="cal__body">
                  <span className="cal__title">{task.title}</span>
                  <span className="cal__repeat">Uppgift</span>
                </span>
              </li>
            ))}
          </ul>
        )}

        {!draft && dayEvents.length > 0 && (
          <button type="button" className="text-button cal__add" onClick={() => onNew(selected)}>
            <PlusIcon size={13} />
            Ny händelse den här dagen
          </button>
        )}
      </div>
    </>
  )
}
