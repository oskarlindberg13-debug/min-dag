import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { COMPOSE_HABIT_EVENT } from '../lib/dock'
import { shortDayLabel } from '../lib/days'
import {
  habitAccent,
  habitProgressPercent,
  habitStreak,
  habitTarget,
  habitWeek,
  habitWeekStats,
  isHabitDone,
  streakLabel,
  weekProgress,
} from '../lib/habits'
import {
  HABIT_ACCENTS,
  HABIT_TARGET_MAX,
  MAX_HABITS,
  MAX_HABIT_NAME,
  habitMarkKey,
  type HabitAccent,
  type HabitMark,
  type SyncHabit,
} from '../lib/merge'
import { CalendarIcon, CheckIcon, CloseIcon, PencilIcon, ResetIcon, TargetIcon } from './Icons'

type HabitOptions = { target?: number; accent?: HabitAccent }
type HabitChanges = { name?: string; target?: number; accent?: HabitAccent }

type Props = {
  habits: SyncHabit[]
  marks: Record<string, HabitMark>
  todayKey: string
  onAdd: (name: string, options?: HabitOptions) => boolean
  onUpdate: (id: string, changes: HabitChanges) => boolean
  onRemove: (id: string) => void
  onToggleDay: (id: string, day: string) => void
  onClearWeek: (days: string[]) => void
  onRestoreMarks: (keys: string[]) => void
}

type FormMode = { kind: 'add' } | { kind: 'edit'; id: string }

const ACCENT_LABELS: Record<HabitAccent, string> = {
  sky: 'Blå',
  violet: 'Lila',
  amber: 'Gul',
  emerald: 'Grön',
  rose: 'Rosa',
}

const TARGET_OPTIONS = [1, 2, 3, 4, 5, 6, 7]

/**
 * Habits, as the weekly table from the 21st.dev habit-tracker template.
 *
 * The template gives every habit a row with seven checkable days, a target
 * bar, today's column highlighted, a summary strip (check-ins, habits on
 * target, week completion), a clear-week action with a timed undo and arrow
 * keys between the cells. All of it runs on the app's real habits and day
 * marks, so a tick here is the same edit the rest of Min dag saves and syncs.
 *
 * The look is the app's own: paper and moss, plain CSS, Bricolage Grotesque.
 */
export function HabitBoard({
  habits,
  marks,
  todayKey,
  onAdd,
  onUpdate,
  onRemove,
  onToggleDay,
  onClearWeek,
  onRestoreMarks,
}: Props) {
  const week = useMemo(() => habitWeek(todayKey), [todayKey])
  const dayKeys = useMemo(() => week.days.map((day) => day.key), [week])
  const stats = useMemo(() => habitWeekStats(habits, marks, dayKeys), [habits, marks, dayKeys])

  const [form, setForm] = useState<FormMode | null>(null)
  const [name, setName] = useState('')
  const [target, setTarget] = useState(HABIT_TARGET_MAX)
  const [accent, setAccent] = useState<HabitAccent>('sky')

  /* The template's Clear week undo: the keys that were ticked, kept for a
     few seconds so Undo can put them back. */
  const [clearedKeys, setClearedKeys] = useState<string[] | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const clearTimer = useRef<number | null>(null)

  /* One tab stop for the whole grid, moved with the arrow keys. */
  const cellRefs = useRef(new Map<string, HTMLButtonElement>())
  const firstCell = habits[0] ? `${habits[0].id}:0` : ''
  const [focusedKey, setFocusedKey] = useState(() => firstCell)
  const activeKey = habits.some((habit) =>
    week.days.some((_, index) => `${habit.id}:${index}` === focusedKey),
  )
    ? focusedKey
    : firstCell

  useEffect(
    () => () => {
      if (clearTimer.current !== null) window.clearTimeout(clearTimer.current)
    },
    [],
  )

  /* If the habit being edited is removed, close its form. */
  useEffect(() => {
    if (form?.kind === 'edit' && !habits.some((habit) => habit.id === form.id)) {
      setForm(null)
    }
  }, [form, habits])

  const full = habits.length >= MAX_HABITS

  /* The dock's "Ny vana" opens the same form as the button in the card and
     puts the cursor in its field. At the cap it only brings the card forward. */
  useEffect(() => {
    const compose = () => {
      const section = document.querySelector<HTMLElement>('.surface--habits')
      if (full) {
        section?.scrollIntoView({ block: 'start', behavior: 'smooth' })
        return
      }
      openAdd()
      window.setTimeout(() => {
        const input = document.querySelector<HTMLInputElement>('.habits__form .marks__input')
        if (!input) return
        input.scrollIntoView({ block: 'center', behavior: 'smooth' })
        input.focus({ preventScroll: true })
      }, 40)
    }
    window.addEventListener(COMPOSE_HABIT_EVENT, compose)
    return () => window.removeEventListener(COMPOSE_HABIT_EVENT, compose)
  }, [full])

  function openAdd() {
    const nextAccent = HABIT_ACCENTS[habits.length % HABIT_ACCENTS.length] ?? 'sky'
    setName('')
    setTarget(HABIT_TARGET_MAX)
    setAccent(nextAccent)
    setForm({ kind: 'add' })
  }

  function closeForm() {
    setForm(null)
    setName('')
  }

  function toggleAdd() {
    if (form?.kind === 'add') {
      closeForm()
      return
    }
    openAdd()
  }

  function startEdit(habit: SyncHabit, index: number) {
    setName(habit.name)
    setTarget(habitTarget(habit, week.days.length))
    setAccent(habitAccent(habit, index))
    setForm({ kind: 'edit', id: habit.id })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!form || !name.trim()) return
    if (form.kind === 'edit') {
      if (!onUpdate(form.id, { name, target, accent })) return
    } else if (!onAdd(name, { target, accent })) {
      return
    }
    closeForm()
  }

  function clearWeek() {
    const keys = habits.flatMap((habit) =>
      dayKeys
        .map((day) => habitMarkKey(habit.id, day))
        .filter((key) => marks[key]?.done),
    )
    if (keys.length === 0) return
    setClearedKeys(keys)
    onClearWeek(dayKeys)
    setAnnouncement('Veckan rensad. Ångra går att göra i några sekunder.')
    if (clearTimer.current !== null) window.clearTimeout(clearTimer.current)
    clearTimer.current = window.setTimeout(() => {
      setClearedKeys(null)
      clearTimer.current = null
    }, 5000)
  }

  function undoClear() {
    if (!clearedKeys) return
    onRestoreMarks(clearedKeys)
    setClearedKeys(null)
    setAnnouncement('Veckan återställd.')
    if (clearTimer.current !== null) {
      window.clearTimeout(clearTimer.current)
      clearTimer.current = null
    }
  }

  function handleCellKeyDown(event: KeyboardEvent, habitIndex: number, dayIndex: number) {
    let row = habitIndex
    let col = dayIndex
    if (event.key === 'ArrowLeft') col = Math.max(0, dayIndex - 1)
    else if (event.key === 'ArrowRight') col = Math.min(week.days.length - 1, dayIndex + 1)
    else if (event.key === 'ArrowUp') row = Math.max(0, habitIndex - 1)
    else if (event.key === 'ArrowDown') row = Math.min(habits.length - 1, habitIndex + 1)
    else if (event.key === 'Home') col = 0
    else if (event.key === 'End') col = week.days.length - 1
    else return
    event.preventDefault()
    const targetHabit = habits[row]
    if (!targetHabit) return
    const key = `${targetHabit.id}:${col}`
    setFocusedKey(key)
    cellRefs.current.get(key)?.focus()
  }

  return (
    <section className="panel surface surface--habits" aria-labelledby="habits-title">
      <header className="panel__head habits__head">
        <div className="habits__intro">
          <div className="habits__title-row">
            <span className="habits__badge" aria-hidden="true">
              <CalendarIcon size={14} />
            </span>
            <h2 className="habits__title" id="habits-title">
              Vanor
            </h2>
          </div>
          <p className="habits__desc">Små dagliga vanor, följda över veckan.</p>
          {week.label && <span className="habits__week">{week.label}</span>}
        </div>
        <div className="habits__actions">
          {!full && (
            <button
              type="button"
              className="text-button habits__add"
              aria-expanded={form?.kind === 'add'}
              aria-controls={form?.kind === 'add' ? 'habits-form' : undefined}
              onClick={toggleAdd}
            >
              {form?.kind === 'add' ? 'Stäng' : 'Lägg till'}
            </button>
          )}
          <button
            type="button"
            className="habits__clear"
            onClick={clearWeek}
            disabled={stats.totalDone === 0}
          >
            <ResetIcon size={12} />
            Rensa veckan
          </button>
        </div>
      </header>

      <div className="habits__summary" aria-label="Veckans sammanfattning">
        <div className="habits__stat">
          <p className="habits__stat-value">
            {stats.totalDone}
            <span className="habits__stat-small">
              /{stats.totalCells}
            </span>
          </p>
          <p className="habits__stat-label">Avbockat i veckan</p>
        </div>
        <div className="habits__stat">
          <p className="habits__stat-value">
            {stats.onTarget}
            <span className="habits__stat-small">/{stats.habitCount}</span>
            <TargetIcon size={16} className="habits__target-icon" />
          </p>
          <p className="habits__stat-label">Vanor i mål</p>
        </div>
        <div className="habits__stat habits__stat--progress">
          <div className="habits__completion-head">
            <span>Veckans genomförande</span>
            <span className="habits__completion-pct">{stats.percent}%</span>
          </div>
          <div
            className="habits__completion-bar"
            role="progressbar"
            aria-label="Veckans genomförande"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={stats.percent}
          >
            <span
              className="habits__completion-fill"
              style={{ transform: `scaleX(${stats.percent / 100})` }}
            />
          </div>
        </div>
      </div>

      {clearedKeys && (
        <div className="habits__undo">
          <span className="habits__undo-text">Veckan rensad.</span>
          <button type="button" className="habits__undo-btn" onClick={undoClear}>
            Ångra
          </button>
        </div>
      )}

      {habits.length > 0 ? (
        <>
          <div className="habits__table-wrap">
            <table className="habits__table">
              <caption className="visually-hidden">Vanor vecka {week.label}</caption>
              <thead>
                <tr>
                  <th scope="col" className="habits__th-habit">
                    Vana
                  </th>
                  {week.days.map((day) => (
                    <th
                      key={day.key}
                      scope="col"
                      className={
                        day.isToday
                          ? 'habits__th-day habits__th-day--today'
                          : 'habits__th-day'
                      }
                    >
                      <span className="habits__th-letter">{day.header}</span>
                      <span className="habits__today-dot" aria-hidden="true" />
                    </th>
                  ))}
                  <th scope="col" className="habits__th-done">
                    Klart
                  </th>
                </tr>
              </thead>
              <tbody>
                {habits.map((habit, habitIndex) => {
                  const habitColor = habitAccent(habit, habitIndex)
                  const habitGoal = habitTarget(habit, week.days.length)
                  const doneCount = weekProgress(marks, habit.id, dayKeys)
                  const barPercent = habitProgressPercent(doneCount, habitGoal)
                  const onTarget = doneCount >= habitGoal
                  const streak = habitStreak(marks, habit.id, todayKey)
                  return (
                    <tr key={habit.id} className="habits__row" data-accent={habitColor}>
                      <th scope="row" className="habits__habit-cell">
                        <div className="habits__name-row">
                          <span className="habits__dot" aria-hidden="true" />
                          <span className="habits__name" title={habit.name}>
                            {habit.name}
                          </span>
                        </div>
                        <div className="habits__progress">
                          <span className="habits__bar" aria-hidden="true">
                            <span
                              className="habits__bar-fill"
                              style={{ transform: `scaleX(${barPercent / 100})` }}
                            />
                          </span>
                          <span className="habits__count">
                            {doneCount}/{habitGoal}
                          </span>
                          <span className="habits__streak">{streakLabel(streak)}</span>
                        </div>
                      </th>
                      {week.days.map((day, dayIndex) => {
                        const done = isHabitDone(marks, habit.id, day.key)
                        const cellKey = `${habit.id}:${dayIndex}`
                        const dayText = shortDayLabel(day.key)
                        return (
                          <td key={day.key} className="habits__cell">
                            <button
                              ref={(node) => {
                                if (node) cellRefs.current.set(cellKey, node)
                                else cellRefs.current.delete(cellKey)
                              }}
                              type="button"
                              role="checkbox"
                              aria-checked={done}
                              aria-label={`${habit.name}, ${dayText}${day.isToday ? ', idag' : ''}: ${done ? 'klar' : 'inte klar'}`}
                              tabIndex={activeKey === cellKey ? 0 : -1}
                              className="habits__day"
                              data-done={done ? 'true' : undefined}
                              data-today={day.isToday ? 'true' : undefined}
                              data-day={day.key}
                              onClick={() => onToggleDay(habit.id, day.key)}
                              onFocus={() => setFocusedKey(cellKey)}
                              onKeyDown={(event) => handleCellKeyDown(event, habitIndex, dayIndex)}
                            >
                              {done && <CheckIcon size={14} className="habits__tick" />}
                            </button>
                          </td>
                        )
                      })}
                      <td className="habits__done-cell">
                        <div className="habits__done-wrap">
                          <span
                            className={
                              onTarget ? 'habits__done habits__done--target' : 'habits__done'
                            }
                          >
                            {onTarget && <CheckIcon size={11} />}
                            {doneCount}/{habitGoal}
                          </span>
                          <span className="habits__row-tools">
                            <button
                              type="button"
                              className="habits__tool"
                              onClick={() => startEdit(habit, habitIndex)}
                              aria-label={`Ändra vanan ${habit.name}`}
                            >
                              <PencilIcon size={12} />
                            </button>
                            <button
                              type="button"
                              className="habits__tool habits__tool--remove"
                              onClick={() => onRemove(habit.id)}
                              aria-label={`Ta bort vanan ${habit.name}`}
                            >
                              <CloseIcon size={12} />
                            </button>
                          </span>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="habits__hint">
            Använd piltangenterna för att flytta mellan dagar och mellanslag för att bocka av.
          </p>
        </>
      ) : (
        <div className="empty empty--compact habits__empty">
          <p className="empty__title">Inga vanor än.</p>
          <p className="empty__text">Lägg till en sak du vill göra varje dag.</p>
          {form?.kind !== 'add' && !full && (
            <button
              type="button"
              className="button button--primary empty__action"
              onClick={openAdd}
            >
              Lägg till en vana
            </button>
          )}
        </div>
      )}

      {full && <p className="marks__full">Taket är {MAX_HABITS} vanor.</p>}

      {form && (
        <form
          id="habits-form"
          className="habits__form"
          onSubmit={submit}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              closeForm()
            }
          }}
        >
          <p className="habits__form-title">
            {form.kind === 'edit' ? 'Ändra vanan' : 'Ny vana'}
          </p>
          <label className="habits__field">
            <span className="visually-hidden">Namn på vanan</span>
            <input
              className="marks__input"
              type="text"
              name="habit-name"
              value={name}
              placeholder="Till exempel: röra på mig"
              maxLength={MAX_HABIT_NAME}
              autoComplete="off"
              autoFocus
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="habits__form-options">
            <label className="habits__target-field">
              <span className="habits__form-label">Mål per vecka</span>
              <select
                className="habits__select"
                name="habit-target"
                value={target}
                onChange={(event) => setTarget(Number(event.target.value))}
              >
                {TARGET_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value === 1 ? '1 dag' : `${value} dagar`}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="habits__palette">
              <legend className="habits__form-label">Färg</legend>
              <div className="habits__swatches">
                {HABIT_ACCENTS.map((color) => (
                  <label className="habits__swatch" key={color} data-accent={color}>
                    <input
                      type="radio"
                      name="habit-accent"
                      value={color}
                      checked={accent === color}
                      onChange={() => setAccent(color)}
                    />
                    <span className="habits__swatch-dot" aria-hidden="true" />
                    <span className="visually-hidden">{ACCENT_LABELS[color]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="habits__form-actions">
            <button type="submit" className="button button--primary marks__save">
              Spara
            </button>
            {form.kind === 'edit' && (
              <button type="button" className="text-button" onClick={closeForm}>
                Avbryt
              </button>
            )}
          </div>
        </form>
      )}

      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
    </section>
  )
}
