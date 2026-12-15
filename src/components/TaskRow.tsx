import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import type { Task } from '../hooks/useTasks'
import { dayLabel, repeatLabel } from '../lib/days'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CalendarIcon,
  CheckIcon,
  GripIcon,
  MoreIcon,
  PencilIcon,
  TrashIcon,
} from './Icons'
import { RepeatIcon } from './RepeatControl'

type Side = 'leading' | 'trailing'
type Tone = 'neutral' | 'primary' | 'destructive'

type RowAction = {
  key: string
  label: string
  icon: ReactNode
  tone?: Tone
  run: () => void
}

type Props = {
  task: Task
  index: number
  total: number
  todayKey: string
  /** The open swipe side belongs to the list, so only one row is open. */
  openSide: Side | null
  onSetOpenSide: (side: Side | null) => void
  onToggle: (id: string) => void
  onUpdate: (id: string, text: string) => void
  onRemove: (id: string) => void
  onStep: (id: string, direction: -1 | 1) => void
  onSchedule: (task: Task) => void
  onOpenRepeat: (task: Task) => void
  onGripDown: (event: ReactPointerEvent<HTMLSpanElement>, id: string) => void
  onDragStart: (task: Task, event: ReactPointerEvent) => void
  dragged: boolean
  over: boolean
}

/**
 * One row in the day list, in the shape of the two 21st.dev references:
 *
 * - Item Action List: an outlined card with an icon tile, a title, a
 *   description and one action button on the right.
 * - Swipe Actions: the same row slides aside to show actions on both sides,
 *   full swipe commits the first action, the same actions live in a menu, and
 *   a status line under the list offers Undo.
 *
 * The app's own functions stay reachable: the grip sorts, a long press drags
 * the row to the calendar, and editing/repeating/moving live in the menu.
 */

/** Each swipe action is 76 px wide, like the reference. */
const ACTION_WIDTH = 76
/** A horizontal drag starts after this many pixels, never before. */
const AXIS_LOCK = 6
/** How much of the drag beyond the open width is kept (rubber band). */
const RUBBER = 0.3
/** The row slides away for this long before a full swipe runs its action. */
const COMMIT_MS = 220
/** A full swipe always carries the row at least this far off screen. */
const COMMIT_MIN_PX = 480
const MENU_ITEM_HEIGHT = 36
const MENU_GAP = 2
const MENU_PAD = 4

function rubberBand(offset: number, extent: number, clamp: boolean): number {
  const distance = Math.abs(offset)
  if (distance <= extent) return offset
  if (clamp) return Math.sign(offset) * extent
  return Math.sign(offset) * (extent + (distance - extent) * RUBBER)
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return reduced
}

/** The description under the title, made from the task's real fields. */
export function taskDescription(task: Task, todayKey: string): string {
  const day =
    task.day === null ? 'Ingen dag' : task.day === todayKey ? 'I dag' : dayLabel(task.day, todayKey)
  const parts: string[] = []
  if (task.done) parts.push('Klar')
  if (task.repeat) parts.push(`Upprepas ${repeatLabel(task.repeat)}`)
  parts.push(day)
  return parts.join(' · ')
}

export function TaskRow({
  task,
  index,
  total,
  todayKey,
  openSide,
  onSetOpenSide,
  onToggle,
  onUpdate,
  onRemove,
  onStep,
  onSchedule,
  onOpenRepeat,
  onGripDown,
  onDragStart,
  dragged,
  over,
}: Props) {
  const reducedMotion = useReducedMotion()
  const rowId = useId()
  const menuId = `${rowId}-menu`
  const rowRef = useRef<HTMLLIElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const gestureRef = useRef<{
    pointerId: number
    x: number
    y: number
    base: number
    axis: 'x' | null
    lastX: number
    lastT: number
    velocity: number
    offset: number | null
    full: Side | null
  } | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const suppressClickRef = useRef(false)
  const commitTimer = useRef<number | null>(null)
  const armTimer = useRef<number | null>(null)

  const [dragOffset, setDragOffset] = useState<number | null>(null)
  const [fullSide, setFullSide] = useState<Side | null>(null)
  /* The reference turns the slide transition on for 160 ms when a full swipe
     is armed, so the jump from the rubber band to the finger is eased. */
  const [armed, setArmed] = useState(false)
  const [committing, setCommitting] = useState<{ side: Side; distance: number } | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{
    top?: number
    bottom?: number
    right: number
    maxHeight: number
  } | null>(null)
  const [editing, setEditing] = useState(false)
  const [editDraft, setEditDraft] = useState('')
  const cancelEditRef = useRef(false)

  const leadingActions: RowAction[] = [
    {
      key: 'toggle',
      label: task.done ? 'Ej klar' : 'Klar',
      icon: <CheckIcon size={20} />,
      tone: 'primary',
      run: () => onToggle(task.id),
    },
  ]

  /* Order matters: the first trailing action is what a full swipe commits,
     and the panel reverses the list so the destructive action sits at the
     outer edge, as in the reference. */
  const trailingActions: RowAction[] = [
    {
      key: 'delete',
      label: 'Ta bort',
      icon: <TrashIcon size={20} />,
      tone: 'destructive',
      run: () => onRemove(task.id),
    },
    {
      key: 'schedule',
      /* The panel is 76 px wide and truncates like the reference, so the
         Swedish word gets the short form here and the full name in the menu. */
      label: 'Kalender',
      icon: <CalendarIcon size={20} />,
      tone: 'neutral',
      run: () => onSchedule(task),
    },
  ]

  const actionsFor = (side: Side) => (side === 'leading' ? leadingActions : trailingActions)
  const extentOf = (side: Side) => actionsFor(side).length * ACTION_WIDTH
  const restingOffset = (side: Side | null) =>
    side === 'leading' ? extentOf('leading') : side === 'trailing' ? -extentOf('trailing') : 0

  const transform =
    dragOffset !== null
      ? dragOffset
      : committing
        ? (committing.side === 'leading' ? 1 : -1) * committing.distance
        : restingOffset(openSide)
  const activeSide: Side | null = transform > 0 ? 'leading' : transform < 0 ? 'trailing' : null
  const growingSide = fullSide ?? committing?.side ?? null

  useEffect(() => {
    return () => {
      if (commitTimer.current !== null) window.clearTimeout(commitTimer.current)
      if (armTimer.current !== null) window.clearTimeout(armTimer.current)
      stopRef.current?.()
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const menu = menuRef.current
    menu?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()

    const onDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (menuRef.current?.contains(target)) return
      if (moreRef.current?.contains(target)) return
      closeMenu(false)
    }
    const onResize = () => closeMenu(false)
    const onScroll = (event: Event) => {
      const target = event.target as Node | null
      /* The menu itself may scroll on a very short screen; that must not
         close the menu under the finger. */
      if (target && menuRef.current?.contains(target)) return
      closeMenu(false)
    }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    }
    // The menu stays open while its task changes (for example after Repeat);
    // closeMenu is stable enough through the refs used inside.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuOpen])

  useEffect(() => {
    if (!openSide && !menuOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (menuOpen) {
        closeMenu(true)
        return
      }
      onSetOpenSide(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSide, menuOpen, onSetOpenSide])

  function closeMenu(returnFocus: boolean) {
    setMenuOpen(false)
    setMenuPos(null)
    if (returnFocus) {
      window.requestAnimationFrame(() => moreRef.current?.focus())
    }
  }

  function openMenu() {
    const button = moreRef.current
    if (!button) return
    const rect = button.getBoundingClientRect()
    onSetOpenSide(null)
    setDragOffset(null)
    setFullSide(null)
    const itemCount = 7
    const estimated = itemCount * MENU_ITEM_HEIGHT + (itemCount - 1) * MENU_GAP + MENU_PAD
        const below = window.innerHeight - rect.bottom
    const above = rect.top
    /* Measured against the layout viewport, as in the reference, so a desktop
       scrollbar does not push the menu away from its button. */
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth
    const right = Math.max(8, viewportWidth - rect.right)
    if (below >= estimated + 8 || below >= above) {
      setMenuPos({
        top: rect.bottom + 4,
        right,
        maxHeight: Math.max(120, below - 8),
      })
    } else {
      setMenuPos({
        bottom: window.innerHeight - rect.top + 4,
        right,
        maxHeight: Math.max(120, above - 8),
      })
    }
    setMenuOpen(true)
  }

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [],
    )
    const current = items.indexOf(document.activeElement as HTMLElement)
    const focusAt = (position: number) => {
      if (items.length === 0) return
      items[(position + items.length) % items.length]?.focus()
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusAt(current + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusAt(current - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusAt(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusAt(items.length - 1)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeMenu(true)
    } else if (event.key === 'Tab') {
      /* Close at once and leave focus on the More button, so the browser's own
         Tab moves on to the next control in the row. */
      setMenuOpen(false)
      setMenuPos(null)
      moreRef.current?.focus()
    }
  }

  function runAction(action: RowAction) {
    onSetOpenSide(null)
    setDragOffset(null)
    setFullSide(null)
    action.run()
  }

  function commitSide(side: Side) {
    const action = actionsFor(side)[0]
    if (!action) return
    onSetOpenSide(null)
    setDragOffset(null)
    setFullSide(null)
    if (reducedMotion) {
      action.run()
      return
    }
    const distance = Math.max(contentRef.current?.offsetWidth ?? 0, COMMIT_MIN_PX)
    setCommitting({ side, distance })
    if (commitTimer.current !== null) window.clearTimeout(commitTimer.current)
    commitTimer.current = window.setTimeout(() => {
      commitTimer.current = null
      setCommitting(null)
      action.run()
    }, COMMIT_MS)
  }

  function releaseCapture(pointerId: number) {
    const content = contentRef.current
    try {
      if (content?.hasPointerCapture(pointerId)) content.releasePointerCapture(pointerId)
    } catch {
      /* A synthetic pointer in a test cannot be captured; nothing to free. */
    }
  }

  function beginSwipe(event: ReactPointerEvent<HTMLDivElement>) {
    if (committing || menuOpen) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if ((event.target as Element).closest('.task__more')) return
    const content = contentRef.current
    if (!content) return

    const base = restingOffset(openSide)
    const gesture = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      base,
      axis: null as 'x' | null,
      lastX: event.clientX,
      lastT: event.timeStamp,
      velocity: 0,
      offset: null as number | null,
      full: null as Side | null,
    }
    gestureRef.current = gesture

    const move = (moveEvent: PointerEvent) => {
      const active = gestureRef.current
      if (!active || active.pointerId !== moveEvent.pointerId) return
      if (document.body.classList.contains('is-task-dragging')) {
        finish()
        setDragOffset(null)
        setFullSide(null)
        return
      }
      const dx = moveEvent.clientX - active.x
      const dy = moveEvent.clientY - active.y
      if (active.axis === null) {
        if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return
        if (Math.abs(dy) > Math.abs(dx)) {
          finish()
          return
        }
        active.axis = 'x'
        try {
          content.setPointerCapture(moveEvent.pointerId)
        } catch {
          /* Synthetic pointers cannot be captured; window listeners still work. */
        }
      }
      const elapsed = moveEvent.timeStamp - active.lastT
      if (elapsed > 0) active.velocity = (moveEvent.clientX - active.lastX) / elapsed
      active.lastX = moveEvent.clientX
      active.lastT = moveEvent.timeStamp

      const raw = active.base + dx
      const side: Side = raw > 0 ? 'leading' : 'trailing'
      const extent = extentOf(side)
      const width = content.clientWidth || 0
      const threshold = Math.max(width * 0.6, extent + 72)
      const nextFull: Side | null = extent > 0 && Math.abs(raw) >= threshold ? side : null
      if (nextFull !== active.full) {
        active.full = nextFull
        setFullSide(nextFull)
        if (!reducedMotion) {
          setArmed(true)
          if (armTimer.current !== null) window.clearTimeout(armTimer.current)
          armTimer.current = window.setTimeout(() => {
            armTimer.current = null
            setArmed(false)
          }, 160)
        }
        if (nextFull) {
          if (typeof navigator.vibrate === 'function') navigator.vibrate(8)
        }
      }
      const nextOffset = nextFull ? raw : rubberBand(raw, extent, reducedMotion)
      active.offset = nextOffset
      setDragOffset(nextOffset)
    }

    const up = (upEvent: PointerEvent) => {
      const active = gestureRef.current
      if (!active || active.pointerId !== upEvent.pointerId) return
      finish()
      const offset = active.offset
      const wasHorizontal = active.axis === 'x' && offset !== null
      if (!wasHorizontal) {
        setDragOffset(null)
        setFullSide(null)
        return
      }
      if (upEvent.type === 'pointerup') {
        suppressClickRef.current = true
        window.setTimeout(() => {
          suppressClickRef.current = false
        }, 0)
      }
      if (active.full && upEvent.type === 'pointerup') {
        commitSide(active.full)
        return
      }
      setDragOffset(null)
      setFullSide(null)
      const side: Side = offset > 0 ? 'leading' : 'trailing'
      const extent = extentOf(side)
      const flick =
        Math.abs(active.velocity) > 0.5 && Math.sign(active.velocity) === Math.sign(offset)
      const open = extent > 0 && (Math.abs(offset) > extent / 2 || flick)
      onSetOpenSide(open && upEvent.type === 'pointerup' ? side : null)
    }

    const cancel = (cancelEvent: PointerEvent) => {
      const active = gestureRef.current
      if (!active || active.pointerId !== cancelEvent.pointerId) return
      finish()
      setDragOffset(null)
      setFullSide(null)
      onSetOpenSide(null)
    }

    function finish() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      releaseCapture(gesture.pointerId)
      gestureRef.current = null
      stopRef.current = null
    }

    stopRef.current = finish
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  function handleContentPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const target = event.target as Element
    if (target.closest('input, textarea, select')) return
    /* A long press on a plain part of the row pulls it to the calendar. The
       buttons keep their normal press, so a held thumb on the check box or
       the row action never turns into a drag. */
    if (!target.closest('button, a')) onDragStart(task, event)
    beginSwipe(event)
  }

  function handleClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
    const target = event.target as Element
    if (target.closest('.task__more')) return
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (openSide) {
      event.preventDefault()
      event.stopPropagation()
      onSetOpenSide(null)
    }
  }

  function startEditing() {
    setEditDraft(task.text)
    cancelEditRef.current = false
    setEditing(true)
  }

  function commitEdit() {
    if (cancelEditRef.current) {
      cancelEditRef.current = false
      return
    }
    if (editDraft.trim()) onUpdate(task.id, editDraft)
    setEditing(false)
  }

  const menuItems: {
    key: string
    label: string
    icon: ReactNode
    destructive?: boolean
    disabled?: boolean
    select: () => void
  }[] = [
    {
      key: 'toggle',
      label: task.done ? 'Ej klar' : 'Klar',
      icon: <CheckIcon size={16} />,
      select: () => onToggle(task.id),
    },
    {
      key: 'delete',
      label: 'Ta bort',
      icon: <TrashIcon size={16} />,
      destructive: true,
      select: () => onRemove(task.id),
    },
    {
      key: 'schedule',
      label: 'Schemalägg',
      icon: <CalendarIcon size={16} />,
      select: () => onSchedule(task),
    },
    {
      key: 'edit',
      label: 'Redigera',
      icon: <PencilIcon size={16} />,
      select: startEditing,
    },
    {
      key: 'repeat',
      label: 'Upprepa…',
      icon: <RepeatIcon size={16} />,
      select: () => onOpenRepeat(task),
    },
    {
      key: 'up',
      label: 'Flytta upp',
      icon: <ArrowUpIcon size={16} />,
      disabled: index === 0,
      select: () => onStep(task.id, -1),
    },
    {
      key: 'down',
      label: 'Flytta ner',
      icon: <ArrowDownIcon size={16} />,
      disabled: index === total - 1,
      select: () => onStep(task.id, 1),
    },
  ]

  const panelStyle = (side: Side, width: number): CSSProperties => ({
    width,
  })

  function renderPanel(side: Side) {
    const actions = side === 'leading' ? leadingActions : [...trailingActions].reverse()
    const width = activeSide === side ? Math.abs(transform) : 0
    const isOpen = openSide === side
    const edgeIndex = side === 'leading' ? 0 : actions.length - 1
    return (
      <div
        className={`task__panel task__panel--${side}`}
        data-side={side}
        aria-hidden={isOpen ? undefined : true}
        style={panelStyle(side, width)}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {actions.map((action, actionIndex) => {
          const isEdge = actionIndex === edgeIndex
          const grow = growingSide === side ? (isEdge ? 1 : 0) : 1
          return (
            <button
              key={action.key}
              type="button"
              tabIndex={isOpen ? 0 : -1}
              className={[
                'task__swipe-action',
                `task__swipe-action--${action.tone ?? 'neutral'}`,
                isEdge ? 'task__swipe-action--edge' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{ flexGrow: grow }}
              onClick={() => runAction(action)}
            >
              <span className="task__swipe-icon" aria-hidden="true">
                {action.icon}
              </span>
              <span className="task__swipe-label">{action.label}</span>
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <li
      ref={rowRef}
      data-task-id={task.id}
      data-state={openSide ? 'open' : committing ? 'committing' : 'closed'}
      data-side={openSide ?? undefined}
      data-dragging={dragOffset !== null ? 'true' : undefined}
      className={[
        'task',
        task.done ? 'task--done' : '',
        dragged ? 'task--dragging' : '',
        over ? 'task--over' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="task__clip">
        {renderPanel('leading')}
        {renderPanel('trailing')}

        <div
          ref={contentRef}
          className="task__content"
          data-dragging={dragOffset !== null ? 'true' : undefined}
          data-armed={armed ? 'true' : undefined}
          style={{ transform: `translate3d(${transform}px, 0, 0)` }}
          onPointerDown={handleContentPointerDown}
          onClickCapture={handleClickCapture}
          onDragStart={(event) => event.preventDefault()}
        >
          <span
            className="task__grip"
            aria-hidden="true"
            onPointerDown={(event) => onGripDown(event, task.id)}
            title="Dra för att sortera"
          >
            <GripIcon size={15} />
          </span>

          <button
            type="button"
            className="task__check task__media"
            role="checkbox"
            aria-checked={task.done}
            aria-label={task.done ? `Markera "${task.text}" som ej klar` : `Markera "${task.text}" som klar`}
            onClick={() => onToggle(task.id)}
          >
            <span className="task__check-box" aria-hidden="true">
              {task.done && <CheckIcon size={13} />}
            </span>
          </button>

          <div className="task__body">
            {editing ? (
              <input
                className="task__edit"
                value={editDraft}
                autoFocus
                maxLength={280}
                aria-label={`Redigera ${task.text}`}
                onChange={(event) => setEditDraft(event.target.value)}
                onBlur={commitEdit}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    commitEdit()
                  }
                  if (event.key === 'Escape') {
                    cancelEditRef.current = true
                    setEditing(false)
                  }
                }}
              />
            ) : (
              <p className="task__text">{task.text}</p>
            )}
            <p className="task__desc">{taskDescription(task, todayKey)}</p>
          </div>

          <div className="task__actions">
            <button
              type="button"
              className={`task__row-action ${task.done ? 'task__row-action--outline' : 'task__row-action--primary'}`}
              onClick={() => onToggle(task.id)}
              aria-label={task.done ? `Markera "${task.text}" som ej klar` : `Markera "${task.text}" som klar`}
            >
              {task.done ? 'Ej klar' : 'Klar'}
            </button>

            <button
              ref={moreRef}
              type="button"
              className="task__more"
              aria-label={`Fler åtgärder för "${task.text}"`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? menuId : undefined}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => {
                if (menuOpen) closeMenu(false)
                else openMenu()
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' && !menuOpen) {
                  event.preventDefault()
                  openMenu()
                }
              }}
            >
              <MoreIcon size={16} />
            </button>
          </div>
        </div>
      </div>

      {menuOpen &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={`Fler åtgärder för "${task.text}"`}
            className="task-menu"
            style={{
              top: menuPos.top,
              bottom: menuPos.bottom,
              right: menuPos.right,
              maxHeight: menuPos.maxHeight,
            }}
            onKeyDown={handleMenuKeyDown}
          >
            {menuItems.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={item.disabled}
                className={[
                  'task-menu__item',
                  item.destructive ? 'task-menu__item--danger' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => {
                  /* Editing puts the cursor in the title, so the menu must not
                     pull focus back to the More button and blur the field. */
                  closeMenu(item.key !== 'edit')
                  item.select()
                }}
              >
                <span className="task-menu__icon" aria-hidden="true">
                  {item.icon}
                </span>
                {item.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </li>
  )
}
