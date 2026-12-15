import { useMemo } from 'react'
import type { SyncEvent } from '../lib/merge'
import {
  COMPACT_BLOCK_MINUTES,
  countInWeek,
  endDayOf,
  eventCoversDay,
  eventTintFor,
  eventsForDay,
  hourLabel,
  hourRows,
  isPastOn,
  isSpanningEvent,
  longDayLabel,
  placeSpan,
  TIMELINE_END,
  TIMELINE_START,
  timeLabel,
  wholeDayEvents,
} from '../lib/events'
import { addDays, calendarWeekDays } from '../lib/days'
import { isTaskEvent } from '../lib/schedule'
import { PlusIcon } from './Icons'
import { NowLine } from './NowLine'

type Props = {
  events: SyncEvent[]
  todayKey: string
  /** Sunday of the calendar week being shown. */
  weekStart: string
  /** The day shown in day mode. */
  day: string
  mode: 'week' | 'day'
  draftOpen: boolean
  onDay: (day: string) => void
  onNew: (day: string, time?: string) => void
  /** An empty quarter-hour: ask first whether it becomes an event or a task. */
  onPickSlot: (day: string, time: string) => void
  onEdit: (event: SyncEvent) => void
  /** Tasks with a day and a time, drawn beside the events. */
  scheduled: SyncEvent[]
  /** The day and time under a dragged task. */
  dropSlot: { day: string; time: string } | null
}

const pad = (value: number) => String(value).padStart(2, '0')
const QUARTERS = [0, 15, 30, 45]

/** "GMT+1" in the header's empty corner, like the reference. */
function gmtLabel(): string {
  const offset = -new Date().getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const minutes = Math.abs(offset)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return `GMT${sign}${hours}${rest ? `:${pad(rest)}` : ''}`
}

/**
 * The week and the day, drawn as a 00–24 timeline like the reference.
 *
 * The grid has one 72 px row per hour and four clickable 15-minute slots in
 * each hour. Timed events are positioned from midnight, sized in proportion
 * to their length, and overlapping events cascade from left to right (lane 0
 * full width, lane 1 at 10 % / 90 %, lane 2 at 20 % / 80 %, and so on).
 * Whole-day and multi-day events sit in an all-day row that only appears when
 * the shown week/day actually has one. The week runs Sunday–Saturday and
 * always fits its card, even on a 320 px phone.
 */
export function TimelineView({
  events,
  todayKey,
  weekStart,
  day,
  mode,
  draftOpen,
  onDay,
  onNew,
  onPickSlot,
  onEdit,
  scheduled,
  dropSlot,
}: Props) {
  const days = useMemo(() => {
    const week = calendarWeekDays(weekStart, todayKey)
    return mode === 'week' ? week : week.filter((item) => item.key === day)
  }, [weekStart, todayKey, mode, day])

  const hours = hourRows()
  const now = new Date()
  const nowMinutes = now.getHours() * 60 + now.getMinutes()

  /* Everything that covers each shown day: timed events, multi-day spans and
     repeating occurrences. */
  const perDay = useMemo(() => {
    const map = new Map<string, SyncEvent[]>()
    for (const item of days) map.set(item.key, eventsForDay(events, item.key))
    return map
  }, [events, days])

  /* A task with a time is placed in the same layer as the events, so an hour
     with both reads as one busy hour instead of two overlapping blocks. */
  const tasksPerDay = useMemo(() => {
    const map = new Map<string, SyncEvent[]>()
    for (const item of days) map.set(item.key, eventsForDay(scheduled, item.key))
    return map
  }, [scheduled, days])

  const weekTotal = countInWeek(events, weekStart)
  const taskTotal =
    mode === 'week'
      ? countInWeek(scheduled, weekStart)
      : (tasksPerDay.get(day)?.length ?? 0)

  const summary =
    mode === 'week'
      ? weekTotal === 0
        ? 'Inga händelser i veckan'
        : weekTotal === 1
          ? '1 händelse i veckan'
          : `${weekTotal} händelser i veckan`
      : `${perDay.get(day)?.length ?? 0} händelser`

  const hasAllDay = days.some((item) => wholeDayEvents(perDay.get(item.key) ?? []).length > 0)
  const firstShift = days.length > 0 ? days[0].key : ''
  const tz = gmtLabel()

  return (
    <>
      <div className="tl__summary" aria-live="polite">
        <span>
          {summary}
          {taskTotal > 0 &&
            ` · ${taskTotal === 1 ? '1 uppgift med tid' : `${taskTotal} uppgifter med tid`}`}
        </span>
        <span className="tl__hint">
          {pad(TIMELINE_START)}–{TIMELINE_END} · tryck på en tom ruta
        </span>
      </div>

      <div className="tl__scroll">
        <div
          className="tl"
          data-mode={mode}
          role="group"
          aria-label={`${mode === 'week' ? 'Vecka' : 'Dag'}, tidslinje`}
        >
          {mode === 'week' && (
            <div className="tl__head">
              <span className="tl__gutter tl__tz" aria-hidden="true">
                {tz}
              </span>
              {days.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className="tl__dayhead"
                  data-today={item.isToday ? 'true' : undefined}
                  aria-pressed={item.key === day}
                  onClick={() => onDay(item.key)}
                  aria-label={`Visa ${longDayLabel(item.key)}`}
                  title={`Visa ${longDayLabel(item.key)} som dag`}
                >
                  <span className="tl__weekday" aria-hidden="true">
                    <span className="tl__weekday-full">{item.weekday}</span>
                    <span className="tl__weekday-short">{item.weekday.charAt(0)}</span>
                  </span>
                  <span className="tl__daynum" aria-hidden="true">
                    {item.dayNumber}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Only shown when the week or day actually has a whole-day or
              multi-day event, like the reference. */}
          {hasAllDay && (
            <div className="tl__allday">
              <span className="tl__gutter tl__gutter--label" aria-hidden="true">
                Heldag
              </span>
              {days.map((item) => {
                const all = wholeDayEvents(perDay.get(item.key) ?? [])
                return (
                  <div className="tl__allday-cell" key={item.key}>
                    {all.map((event) => {
                      const end = endDayOf(event)
                      const multi = end !== null
                      const continued =
                        multi && eventCoversDay(event, addDays(item.key, -1))
                      const continues =
                        multi && eventCoversDay(event, addDays(item.key, 1))
                      const showTitle = !continued || item.key === firstShift
                      const past = isPastOn(event, item.key, todayKey, nowMinutes)
                      return (
                        <button
                          key={event.id}
                          type="button"
                          className="cal__chip tl__allday-chip"
                          data-tint={eventTintFor(event)}
                          data-past={past ? 'true' : undefined}
                          data-multi={multi ? 'true' : undefined}
                          data-first={!continued ? 'true' : 'false'}
                          data-last={!continues ? 'true' : 'false'}
                          data-bleed={continues && mode === 'week' ? 'true' : undefined}
                          aria-label={`Redigera ${event.title}, ${
                            multi
                              ? `flerdygn ${longDayLabel(event.day)} till ${longDayLabel(end as string)}`
                              : 'heldag'
                          }`}
                          title={`${event.title} · ${multi ? 'Flerdygn' : 'Heldag'}`}
                          onClick={() => onEdit(event)}
                        >
                          <span className="cal__chip-label">
                            {showTitle && (
                              <span className="cal__chip-title">{event.title}</span>
                            )}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          )}

          <div className="tl__rows">
            {hours.map((hour) => (
              <div className="tl__row" key={hour}>
                <span className="tl__hour" aria-hidden="true">
                  {hour > 0 && (
                    <span className="tl__hour-label">{hourLabel(hour)}</span>
                  )}
                </span>
                {days.map((item) => (
                  <div
                    className="tl__slot"
                    key={item.key}
                    data-today={item.isToday ? 'true' : undefined}
                  >
                    {QUARTERS.map((quarter) => {
                      const time = `${pad(hour)}:${pad(quarter)}`
                      const over =
                        dropSlot?.day === item.key && dropSlot.time === time
                      return (
                        <button
                          key={time}
                          type="button"
                          className="tl__hit"
                          data-slot-day={item.key}
                          data-slot-time={time}
                          data-over={over ? 'true' : undefined}
                          onClick={() => onPickSlot(item.key, time)}
                          aria-label={`Lägg till händelse eller uppgift ${longDayLabel(item.key)} kl. ${time}`}
                          title={`Lägg till kl. ${time}`}
                        />
                      )
                    })}
                  </div>
                ))}
              </div>
            ))}

            {/* Events and tasks, drawn above the hour buttons. Each day has a
                lane; blocks let clicks through everywhere except themselves. */}
            <div className="tl__spans">
              <span className="tl__gutter" aria-hidden="true" />
              {days.map((item) => (
                <div className="tl__lane" key={item.key}>
                  {placeSpan([
                    ...(perDay.get(item.key) ?? []),
                    ...(tasksPerDay.get(item.key) ?? []),
                  ]).map(({ event, offset, span, column }) => {
                    const compact = span < COMPACT_BLOCK_MINUTES
                    const past = isPastOn(event, item.key, todayKey, nowMinutes)
                    const time = compact ? event.time : timeLabel(event.time, event.endTime)
                    return (
                      <div
                        className="tl__block"
                        key={event.id}
                        style={
                          {
                            '--ev-min': offset,
                            '--ev-span': span,
                            left: `${column * 10}%`,
                            width: `${100 - column * 10}%`,
                            zIndex: 10 + column,
                          } as React.CSSProperties
                        }
                      >
                        {isTaskEvent(event) ? (
                          /* A task is read here and ticked in the list, so the
                             block is not a button. */
                          <span
                            className="tl__event tl__event--task"
                            data-layout={compact ? 'inline' : 'stack'}
                            data-short={compact ? 'true' : undefined}
                            title={`Uppgift ${timeLabel(event.time, event.endTime)} · ${event.title}`}
                          >
                            <span className="tl__event-title">{event.title}</span>
                            <span className="tl__event-time">{time}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="tl__event"
                            data-tint={eventTintFor(event)}
                            data-layout={compact ? 'inline' : 'stack'}
                            data-short={compact ? 'true' : undefined}
                            data-past={past ? 'true' : undefined}
                            onClick={() => onEdit(event)}
                            title={`${timeLabel(event.time, event.endTime)} · ${event.title}${event.note ? ` — ${event.note}` : ''}`}
                            aria-label={`Redigera ${event.title}, ${timeLabel(event.time, event.endTime)}`}
                          >
                            <span className="tl__event-title">{event.title}</span>
                            <span className="tl__event-time">{time}</span>
                          </button>
                        )}
                      </div>
                    )
                  })}
                  {/* The now line only in today's column, not across the week. */}
                  <NowLine show={item.isToday} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* The day view keeps a plain button under the grid. */}
      {mode === 'day' && !draftOpen && (
        <button
          type="button"
          className="text-button cal__add"
          onClick={() => onNew(day)}
        >
          <PlusIcon size={13} />
          Ny händelse den här dagen
        </button>
      )}
    </>
  )
}
