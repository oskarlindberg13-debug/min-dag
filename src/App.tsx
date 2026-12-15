import { CalendarPanel } from './components/CalendarPanel'
import { HabitBoard } from './components/HabitBoard'
import { Header } from './components/Header'
import { InstallHint } from './components/InstallHint'
import { MobileDock } from './components/MobileDock'
import { ScheduleDialog } from './components/ScheduleDialog'
import { NotePad } from './components/NotePad'
import { SyncPanel } from './components/SyncPanel'
import { TaskList } from './components/TaskList'
import { TimerPanel } from './components/TimerPanel'
import { VisionBoard } from './components/VisionBoard'
import { UndoToast } from './components/UndoToast'
import { useAccount } from './hooks/useAccount'
import { useClock } from './hooks/useClock'
import { dayKey } from './lib/days'
import { KEYS, readStored, writeStored } from './lib/storage'
import { usePwa } from './hooks/usePwa'
import { useTaskDrag } from './hooks/useTaskDrag'
import { useTasks, type Task } from './hooks/useTasks'
import { useTheme } from './hooks/useTheme'
import { useTimer } from './hooks/useTimer'
import { useEffect, useState } from 'react'

export default function App() {
  const now = useClock()
  const { theme, setTheme } = useTheme()
  /* Focus mode: the list alone. Remembered per device, like the theme. */
  const [focus, setFocus] = useState(() => readStored<boolean>(KEYS.focus, false) === true)
  /* Two views: the day, and the vision board. The open view lives in the
     address as `#tavla`, so a reload or a shared link lands on the same
     place. It is not saved in the account: a view belongs to the screen. */
  const [view, setView] = useState<'day' | 'board'>(() =>
    typeof window !== 'undefined' && window.location.hash === '#tavla' ? 'board' : 'day',
  )

  /* The board has a finger mode, so the phone's back button must not walk out
     of the app from there. The board gets its own history entry: back leaves
     the editing state first, then the board. */
  const [boardBusy, setBoardBusy] = useState(false)
  const [boardReset, setBoardReset] = useState(0)

  useEffect(() => {
    const apply = () => {
      setView(window.location.hash === '#tavla' ? 'board' : 'day')
    }
    window.addEventListener('hashchange', apply)
    return () => window.removeEventListener('hashchange', apply)
  }, [])

  /* A link straight to #tavla still needs a day behind it, or back would leave
     the page. The entry with the hash is replaced by the day and pushed again. */
  useEffect(() => {
    if (window.location.hash !== '#tavla') return
    const base = `${window.location.pathname}${window.location.search}`
    window.history.replaceState(null, '', base)
    window.history.pushState({ mdBoard: true }, '', `${base}#tavla`)
  }, [])

  useEffect(() => {
    const onPop = () => {
      if (view !== 'board') return
      const base = `${window.location.pathname}${window.location.search}`
      if (boardBusy) {
        /* Stay on the board: this back only leaves the editing state. */
        window.history.pushState({ mdBoard: true }, '', `${base}#tavla`)
        setBoardReset((count) => count + 1)
        return
      }
      setView('day')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [view, boardBusy])

  function chooseView(next: 'day' | 'board') {
    if (next === view) return
    const base = `${window.location.pathname}${window.location.search}`
    if (next === 'board') {
      window.history.pushState({ mdBoard: true }, '', `${base}#tavla`)
      setView('board')
      return
    }
    /* The tab goes back to the day: drop the board entry so back does not
       bounce into it again. */
    window.history.replaceState(null, '', base)
    setView('day')
  }

  useEffect(() => {
    writeStored(KEYS.focus, focus)
  }, [focus])
  /* A new day key after midnight, so "Idag" and the week do not go stale.
     Computing it before `useTasks` also lets a repeating task roll at midnight
     instead of waiting for the next reload. */
  const todayKey = dayKey(now)
  /* The account comes first: it decides whether the list saves here or on the
     account, so `useTasks` must know it from the first render. */
  const account = useAccount()
  const tasks = useTasks(todayKey, Boolean(account.user))
  const timer = useTimer()
  const pwa = usePwa()

  /* A task that was just dropped, or chosen from the row menu, waits here
     until the dialog is saved or closed. Nothing changes before that. */
  const [scheduling, setScheduling] = useState<{ task: Task; day: string; time: string } | null>(
    null,
  )
  const taskDrag = useTaskDrag((task, slot) => {
    setScheduling({ task, day: slot.day, time: slot.time })
  })

  function saveSchedule(day: string, time: string, endTime: string) {
    if (!scheduling) return
    tasks.scheduleTask(scheduling.task.id, day, time, endTime)
    setScheduling(null)
  }

  /* The row menu without a drag: the same dialog, with the task's own day and
     time already in it, or today at nine when it has none. */
  function openSchedule(task: Task) {
    setScheduling({
      task,
      day: task.day ?? todayKey,
      time: task.time ?? '09:00',
    })
  }

  return (
    <div className="app" data-focus={focus ? 'on' : 'off'} data-view={view}>
      <div className="app__glow" aria-hidden="true" />

      {/* Keyboard and screen-reader users can skip the header and land on the
          list. */}
      <a className="skip-link" href="#main">
        Hoppa till uppgifterna
      </a>

      <div className="shell">
        <Header
          now={now}
          theme={theme}
          onSetTheme={setTheme}
          focus={focus}
          onToggleFocus={() => setFocus((current) => !current)}
          view={view}
          onSetView={chooseView}
          account={account}
        />
        <main
          className={view === 'board' ? 'layout layout--board' : 'layout'}
          id="main"
          tabIndex={-1}
        >
          {view === 'board' ? (
            <VisionBoard
              items={tasks.board}
              onChange={tasks.setBoard}
              grids={tasks.grids}
              onGridsChange={tasks.setBoardGrids}
              resetSignal={boardReset}
              onBusyChange={setBoardBusy}
            />
          ) : (
            <>
          {/* The list and the timer share one column, so the calendar can take
              the other half of the page. */}
          <div className="left-column">
            <TaskList
              tasks={tasks.tasks}
              removed={tasks.removed}
              todayKey={todayKey}
              onAdd={tasks.addTask}
              onToggle={tasks.toggleTask}
              onUpdate={tasks.updateTask}
              onRemove={tasks.removeTask}
              onUndo={tasks.undoRemove}
              onClearCompleted={tasks.clearCompleted}
              onMove={tasks.moveTask}
              onStep={tasks.stepTask}
              onSetDay={tasks.setTaskDay}
              onSetRepeat={tasks.setTaskRepeat}
              onSchedule={openSchedule}
              onDragStart={taskDrag.beginDrag}
              onUndatedToDay={tasks.setUndatedDay}
              templates={tasks.templates}
              onAddTemplate={tasks.addTemplate}
              onRemoveTemplate={tasks.removeTemplate}
              onApplyTemplate={tasks.applyTemplate}
              loading={tasks.status === 'loading'}
            />
            <TimerPanel
              phase={timer.phase}
              durationMs={timer.durationMs}
              remaining={timer.remaining}
              progress={timer.progress}
              soundOn={timer.soundOn}
              remainingLabel={timer.remainingLabel}
              onStart={timer.start}
              onPause={timer.pause}
              onResume={timer.resume}
              onReset={timer.reset}
              onDismiss={timer.dismiss}
              onAddTime={timer.addTime}
              onToggleSound={timer.toggleSound}
            />
          </div>
          <CalendarPanel
            events={tasks.events}
            todayKey={todayKey}
            onAdd={tasks.addEvent}
            onUpdate={tasks.updateEvent}
            onRemove={tasks.removeEvent}
            tasks={tasks.tasks}
            onMakeTask={(event, day) => tasks.addTask(event.title, day)}
            onAddTask={(text, day) => tasks.addTask(text, day)}
            dragging={Boolean(taskDrag.drag)}
            dropSlot={taskDrag.drag?.slot ?? null}
          />
            </>
          )}
        </main>

        {/* The small surfaces come after the day's work: the list and the
            calendar are what the page is opened for, so they are read first. */}
        <div className="surface-strip">
          <NotePad value={tasks.note} onChange={tasks.setNote} />
          {/* The bookmark shelf is hidden, not deleted: its rows stay in the
              saved state and sync exactly as before. */}
          <HabitBoard
            habits={tasks.habits}
            marks={tasks.habitMarks}
            todayKey={todayKey}
            onAdd={tasks.addHabit}
            onUpdate={tasks.updateHabit}
            onRemove={tasks.removeHabit}
            onToggleDay={tasks.toggleHabitDay}
            onClearWeek={tasks.clearHabitWeek}
            onRestoreMarks={tasks.restoreHabitMarks}
          />
        </div>

        {pwa.showUpdate && (
          <div className="update-bar" role="status">
            <span>En ny version finns.</span>
            <button type="button" className="update-bar__apply" onClick={pwa.applyUpdate}>
              Uppdatera
            </button>
            {/* No aria-label: it must contain the visible words "Inte nu",
                or the accessible name does not match what is on screen. */}
            <button type="button" className="update-bar__dismiss" onClick={pwa.dismissUpdate}>
              Inte nu
            </button>
          </div>
        )}

        {tasks.undo && (
          <UndoToast
            label={tasks.undo.label}
            onUndo={tasks.undoLastRemoved}
            onDismiss={tasks.dismissUndo}
          />
        )}

        <InstallHint />

        <MobileDock
          view={view}
          onSetView={chooseView}
          focus={focus}
          onToggleFocus={() => setFocus((current) => !current)}
        />

        {!pwa.online && (
          <p className="offline-line" role="status">
            Du är offline. Appen fungerar, och det du gör sparas och skickas när nätet är
            tillbaka.
          </p>
        )}

        <SyncPanel
          account={account}
          status={tasks.status}
          error={tasks.syncError}
          legacyCode={tasks.legacyCode}
          onImport={tasks.importCode}
        />

        {/* The picture that follows the finger while a task is dragged. */}
        {taskDrag.drag && (
          <div
            className="drag-ghost"
            data-over={taskDrag.drag.slot ? 'true' : undefined}
            style={{ left: taskDrag.drag.x, top: taskDrag.drag.y }}
            aria-hidden="true"
          >
            <span className="drag-ghost__dot" />
            <span className="drag-ghost__text">{taskDrag.drag.task.text}</span>
          </div>
        )}

        {scheduling && (
          <ScheduleDialog
            task={scheduling.task}
            day={scheduling.day}
            time={scheduling.time}
            todayKey={todayKey}
            onSave={saveSchedule}
            onCancel={() => setScheduling(null)}
          />
        )}

        <footer className="foot">
          <span>
            {account.user ? 'Sparad på ditt konto' : 'Sparas lokalt i din webbläsare'}
          </span>
        </footer>
      </div>
    </div>
  )
}
