import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { Task } from '../hooks/useTasks'
import { repeatLabel, startOfWeek, weekdayOf, weekDays, type RepeatRule } from '../lib/days'
import { COMPOSE_TASK_EVENT } from '../lib/dock'
import type { SyncTemplate } from '../lib/merge'
import { readStored, writeStored } from '../lib/storage'
import { CloseIcon, PlusIcon } from './Icons'
import { Sheet } from './Sheet'
import { TaskRow } from './TaskRow'
import { WeekView } from './WeekView'

type Props = {
  tasks: Task[]
  removed: { task: Task; index: number } | null
  /** Today as a date key, so the week view can find "today". */
  todayKey: string
  onAdd: (text: string, day?: string | null) => void
  onToggle: (id: string) => void
  onUpdate: (id: string, text: string) => void
  onRemove: (id: string) => void
  onUndo: () => void
  onClearCompleted: () => void
  onMove: (draggedId: string, targetId: string, place: 'before' | 'after') => void
  onStep: (id: string, direction: -1 | 1) => void
  onSetDay: (id: string, day: string | null) => void
  onSetRepeat: (id: string, repeat: RepeatRule | null) => void
  /** Open the "Lägg i kalendern" dialog without dragging. */
  onSchedule: (task: Task) => void
  /** Long press on a row starts a drag to the calendar. */
  onDragStart: (task: Task, event: ReactPointerEvent) => void
  onUndatedToDay: (day: string) => void
  templates: SyncTemplate[]
  /** Returns false when the name or the list is empty. */
  onAddTemplate: (name: string, items: string) => boolean
  onRemoveTemplate: (id: string) => void
  onApplyTemplate: (id: string, day: string | null) => void
  /** True while the account's list is being read for the first time. */
  loading: boolean
}

type Mode = 'day' | 'week'
type Side = 'leading' | 'trailing'

/** The chosen view is remembered, so the page opens the way you left it. */
const MODE_KEY = 'dagens.taskView.v1'

const REPEAT_OPTIONS = [
  { key: 'off', label: 'Aldrig' },
  { key: 'daily', label: 'Varje dag' },
  { key: 'weekdays', label: 'Vardagar' },
  { key: 'weekly', label: 'Varje vecka' },
]

/** True when `key` is the rule the task already has, for `aria-pressed`. */
function repeatChosen(rule: RepeatRule | null, key: string): boolean {
  if (key === 'off') return !rule
  if (key === 'weekly') return rule?.kind === 'weekly'
  return rule?.kind === key
}

const progressWords = [
  'Inget planerat i dag.',
  'Inget klart än.',
  'Halvvägs.',
  'Nästan där.',
  'Allt klart.',
]

export function TaskList({
  tasks,
  removed,
  todayKey,
  onAdd,
  onToggle,
  onUpdate,
  onRemove,
  onUndo,
  onClearCompleted,
  onMove,
  onStep,
  onSetDay,
  onSetRepeat,
  onSchedule,
  onDragStart,
  onUndatedToDay,
  templates,
  onAddTemplate,
  onRemoveTemplate,
  onApplyTemplate,
  loading,
}: Props) {
  const [mode, setMode] = useState<Mode>(() =>
    readStored<Mode>(MODE_KEY, 'day') === 'week' ? 'week' : 'day',
  )
  const [draft, setDraft] = useState('')
  /* The empty state points at the field, so "Lägg till en uppgift" puts the
     cursor where the writing happens. */
  const inputRef = useRef<HTMLInputElement>(null)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [templateForm, setTemplateForm] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [templateItems, setTemplateItems] = useState('')
  const [overId, setOverId] = useState<string | null>(null)
  /* "Rensa klara" removes many tasks at once, so the row asks once in place
     instead of opening a dialog. */
  const [clearAsk, setClearAsk] = useState(false)
  /* One row is open at a time, as in the swipe reference. */
  const [openRow, setOpenRow] = useState<{ id: string; side: Side } | null>(null)
  /* The secondary sheet for the four repeat choices. */
  const [repeatId, setRepeatId] = useState<string | null>(null)

  useEffect(() => {
    if (repeatId && !tasks.some((task) => task.id === repeatId)) setRepeatId(null)
  }, [repeatId, tasks])

  useEffect(() => {
    if (openRow && !tasks.some((task) => task.id === openRow.id)) setOpenRow(null)
  }, [openRow, tasks])

  useEffect(() => {
    setOpenRow(null)
    setRepeatId(null)
  }, [mode])

  useEffect(() => {
    if (!openRow) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenRow(null)
    }
    const onDown = (event: PointerEvent) => {
      const row = (event.target as Element | null)?.closest?.<HTMLElement>('[data-task-id]')
      if (!row || row.dataset.taskId !== openRow.id) setOpenRow(null)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [openRow])

  useEffect(() => {
    if (!clearAsk) return
    const id = window.setTimeout(() => setClearAsk(false), 5000)
    return () => window.clearTimeout(id)
  }, [clearAsk])

  /* The day view is "today": tasks planned for today plus anything undated.
     Work parked on a later day is deliberately not here, or the day would be
     no different from the week. The counters follow the view, so "3 kvar"
     never counts tasks you cannot see. */
  const todayTasks = useMemo(
    () => tasks.filter((task) => !task.day || task.day === todayKey),
    [tasks, todayKey],
  )
  const laterCount = useMemo(
    () => tasks.filter((task) => task.day && task.day > todayKey && !task.done).length,
    [tasks, todayKey],
  )

  const repeatTask = repeatId ? todayTasks.find((task) => task.id === repeatId) ?? null : null

  const doneCount = todayTasks.length - todayTasks.filter((task) => !task.done).length
  const openToday = todayTasks.length - doneCount
  /* How much is done in the week that today belongs to, for the quiet line
     under the progress bar. A task with no day cannot be placed in a week, so
     it never counts here. */
  const weekDone = useMemo(() => {
    const days = new Set(weekDays(startOfWeek(todayKey), todayKey).map((day) => day.key))
    return tasks.filter((task) => task.done && task.day && days.has(task.day)).length
  }, [tasks, todayKey])
  const progress = todayTasks.length === 0 ? 0 : doneCount / todayTasks.length
  const progressLabel =
    todayTasks.length === 0
      ? progressWords[0]
      : progress === 1
        ? progressWords[4]
        : doneCount === 0
          ? progressWords[1]
          : progressWords[2]

  /* The bottom bar's "Ny uppgift" puts the cursor in the same field the page
     already has. In the week view it switches back to today first, because
     that is the view with the writing field. */
  useEffect(() => {
    const compose = () => {
      if (mode !== 'day') {
        setMode('day')
        writeStored(MODE_KEY, 'day')
      }
      window.setTimeout(() => {
        const input = inputRef.current
        if (!input) return
        input.scrollIntoView({ block: 'center', behavior: 'smooth' })
        input.focus({ preventScroll: true })
      }, 30)
    }
    window.addEventListener(COMPOSE_TASK_EVENT, compose)
    return () => window.removeEventListener(COMPOSE_TASK_EVENT, compose)
  }, [mode])

  function submitDraft(event: FormEvent) {
    event.preventDefault()
    onAdd(draft)
    setDraft('')
  }

  function submitTemplate(event: FormEvent) {
    event.preventDefault()
    if (!onAddTemplate(templateName, templateItems)) return
    setTemplateName('')
    setTemplateItems('')
    setTemplateForm(false)
  }

  function chooseRepeat(rule: RepeatRule | null) {
    if (!repeatTask) return
    onSetRepeat(repeatTask.id, rule)
    setRepeatId(null)
  }

  /** The grip sorts; it never starts a swipe or a drag to the calendar. */
  function beginSort(event: ReactPointerEvent<HTMLSpanElement>, id: string) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()

    setDraggedId(id)
    setOverId(null)
    setOpenRow(null)

    const move = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault()
      const element = document
        .elementFromPoint(moveEvent.clientX, moveEvent.clientY)
        ?.closest<HTMLElement>('[data-task-id]')
      const targetId = element?.dataset.taskId
      if (!targetId || targetId === id) return
      const rect = element.getBoundingClientRect()
      const place: 'before' | 'after' =
        moveEvent.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
      setOverId(targetId)
      onMove(id, targetId, place)
    }

    const finish = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setDraggedId(null)
      setOverId(null)
    }

    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  function changeMode(next: Mode) {
    setMode(next)
    writeStored(MODE_KEY, next)
  }

  return (
    <section className="panel tasks" aria-labelledby="tasks-title">
      <header className="panel__head">
        <div>
          <h2 className="panel__title" id="tasks-title">
            Att göra
          </h2>
          <p className="panel__meta">
            {mode === 'week'
              ? tasks.length === 0
                ? 'Inget planerat än'
                : `${tasks.filter((task) => !task.done).length} ogjorda denna vecka och senare`
              : todayTasks.length === 0
                ? 'Inget kvar i dag'
                : openToday === 0
                  ? 'Allt klart i dag'
                  : openToday === 1
                    ? '1 uppgift kvar i dag'
                    : `${openToday} uppgifter kvar i dag`}
          </p>
        </div>
        <div className="view-switch" role="group" aria-label="Vy">
          <button
            type="button"
            className="view-switch__option"
            aria-pressed={mode === 'day'}
            onClick={() => changeMode('day')}
          >
            Idag
          </button>
          <button
            type="button"
            className="view-switch__option"
            aria-pressed={mode === 'week'}
            onClick={() => changeMode('week')}
          >
            Vecka
          </button>
        </div>
      </header>

      {mode === 'week' ? (
        <WeekView
          tasks={tasks}
          todayKey={todayKey}
          onAdd={(text, day) => onAdd(text, day)}
          onToggle={onToggle}
          onRemove={onRemove}
          onMove={onSetDay}
          onSetRepeat={onSetRepeat}
          onUndatedToDay={onUndatedToDay}
        />
      ) : (
        <>
          {/* An empty day says so once, in the empty card. A zero bar and a
              second sentence under it only added noise. */}
          {todayTasks.length > 0 && (
            <>
              <div
                className="progress"
                role="progressbar"
                aria-label="Klart i dag"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
              >
                <span style={{ transform: `scaleX(${Math.max(progress, 0.03)})` }} />
              </div>
              <p className="progress__label">{progressLabel}</p>
              {(doneCount > 0 || weekDone > 0) && (
                <p className="progress__stats">
                  {doneCount} klara i dag · {weekDone} i veckan
                </p>
              )}
            </>
          )}

          <form className="task-add" onSubmit={submitDraft}>
            <input
              ref={inputRef}
              className="task-add__input"
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Vad ska göras idag?"
              aria-label="Ny uppgift"
              maxLength={280}
            />
            <button className="task-add__button" type="submit" aria-label="Lägg till uppgift">
              <PlusIcon size={17} />
              Lägg till
            </button>
          </form>

          {/* Mallar: a group of tasks in one tap. Each chip adds its tasks as
              ordinary tasks for today, so they can be ticked and edited. */}
          <div className="templates">
            <div className="templates__row">
              {templates.map((template) => (
                <span key={template.id} className="templates__item">
                  <button
                    type="button"
                    className="templates__chip"
                    aria-label={`${template.name}, ${template.items.length} uppgifter: ${template.items.join(', ')}`}
                    title={template.items.join(' · ')}
                    onClick={() => onApplyTemplate(template.id, todayKey)}
                  >
                    {template.name}
                    <span className="templates__count">{template.items.length}</span>
                  </button>
                  <button
                    type="button"
                    className="templates__remove"
                    aria-label={`Ta bort mallen ${template.name}`}
                    onClick={() => onRemoveTemplate(template.id)}
                  >
                    <CloseIcon size={11} />
                  </button>
                </span>
              ))}
              <button
                type="button"
                className="templates__add"
                aria-expanded={templateForm}
                onClick={() => setTemplateForm(!templateForm)}
              >
                {templateForm ? 'Stäng' : templates.length > 0 ? '+ Mall' : '+ Ny mall'}
              </button>
            </div>
            {templateForm && (
              <form
                className="template-form"
                onSubmit={submitTemplate}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setTemplateForm(false)
                }}
              >
                <input
                  className="template-form__name"
                  type="text"
                  value={templateName}
                  onChange={(event) => setTemplateName(event.target.value)}
                  placeholder="Namn, till exempel Morgon"
                  aria-label="Mallens namn"
                  maxLength={40}
                />
                <textarea
                  className="template-form__items"
                  value={templateItems}
                  onChange={(event) => setTemplateItems(event.target.value)}
                  placeholder={'En uppgift per rad\nKaffe\nFrukost\nNycklar'}
                  aria-label="Mallens uppgifter, en per rad"
                  rows={3}
                />
                <div className="template-form__foot">
                  <span className="template-form__hint">En uppgift per rad.</span>
                  <button className="template-form__save" type="submit">
                    Spara mall
                  </button>
                </div>
              </form>
            )}
          </div>

          {loading && todayTasks.length === 0 ? (
            /* A quiet placeholder while the account is read, so the page does not
               jump from empty to full. It reserves the height of three rows. */
            <div className="skeleton" role="status" aria-label="Hämtar listan">
              <span className="skeleton__row" />
              <span className="skeleton__row" />
              <span className="skeleton__row" />
            </div>
          ) : todayTasks.length === 0 ? (
            <div className="empty">
              <p className="empty__title">
                {tasks.length === 0 ? 'Inget in planerat i dag.' : 'Inget kvar i dag.'}
              </p>
              <p className="empty__text">
                {tasks.length === 0
                  ? 'Skriv en uppgift och tryck Lägg till. Den sparas direkt på den här enheten.'
                  : laterCount > 0
                    ? `Allt för i dag är klart. ${laterCount} väntar på en senare dag, i vyn Vecka.`
                    : 'Allt för i dag är klart.'}
              </p>
              <button
                type="button"
                className="button button--primary empty__action"
                onClick={() => inputRef.current?.focus()}
              >
                Lägg till en uppgift
              </button>
            </div>
          ) : (
            <ul className="task-list" aria-label="Uppgifter">
              {todayTasks.map((task, index) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  index={index}
                  total={todayTasks.length}
                  todayKey={todayKey}
                  openSide={openRow?.id === task.id ? openRow.side : null}
                  onSetOpenSide={(side) =>
                    setOpenRow(side ? { id: task.id, side } : null)
                  }
                  onToggle={onToggle}
                  onUpdate={onUpdate}
                  onRemove={onRemove}
                  onStep={onStep}
                  onSchedule={onSchedule}
                  onOpenRepeat={(chosen) => setRepeatId(chosen.id)}
                  onGripDown={beginSort}
                  onDragStart={onDragStart}
                  dragged={draggedId === task.id}
                  over={overId === task.id && draggedId !== task.id}
                />
              ))}
            </ul>
          )}

          {laterCount > 0 && (
            <p className="tasks__later">
              {laterCount} väntar på en senare dag — syns i veckan.
            </p>
          )}

          <div className="tasks__foot">
            {todayTasks.length > 0 && (
              <div className="task-status">
                <span className="task-status__text" role="status">
                  {removed
                    ? `Borttagen “${removed.task.text}”`
                    : 'Svep en uppgift eller använd …'}
                </span>
                {removed && (
                  <button type="button" className="undo__button" onClick={onUndo}>
                    Ångra
                  </button>
                )}
              </div>
            )}
            {doneCount > 0 &&
              (clearAsk ? (
                <span className="tasks__confirm">
                  <span>Rensa {doneCount} klara?</span>
                  <button
                    type="button"
                    className="text-button text-button--danger"
                    onClick={() => {
                      setClearAsk(false)
                      onClearCompleted()
                    }}
                  >
                    Ja, rensa
                  </button>
                  <button type="button" className="text-button" onClick={() => setClearAsk(false)}>
                    Avbryt
                  </button>
                </span>
              ) : (
                <button type="button" className="text-button" onClick={() => setClearAsk(true)}>
                  Rensa klara
                </button>
              ))}
          </div>

          {/* The repeat choices stay in one calm sheet. Every other action is
              directly in the row's menu, as in the swipe reference. */}
          {repeatTask && (
            <Sheet
              titleId="task-repeat-title"
              title="Upprepa"
              eyebrow={repeatTask.text}
              onClose={() => setRepeatId(null)}
            >
              <div className="task-repeat">
                <p className="task-repeat__hint">Välj hur ofta uppgiften ska komma tillbaka.</p>
                <div className="sheet__chips" role="group" aria-label="Upprepning">
                  {REPEAT_OPTIONS.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      className="sheet__chip"
                      aria-pressed={repeatChosen(repeatTask.repeat ?? null, option.key)}
                      onClick={() =>
                        chooseRepeat(
                          option.key === 'off'
                            ? null
                            : option.key === 'daily'
                              ? { kind: 'daily' }
                              : option.key === 'weekdays'
                                ? { kind: 'weekdays' }
                                : {
                                    kind: 'weekly',
                                    weekday: weekdayOf(repeatTask.day ?? todayKey) ?? 0,
                                  },
                        )
                      }
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="text-button task-repeat__close"
                  onClick={() => setRepeatId(null)}
                >
                  Stäng
                </button>
              </div>
            </Sheet>
          )}
        </>
      )}
    </section>
  )
}
