import { useCallback, useEffect, useRef, useState } from 'react'
import type { Task } from './useTasks'

/** Where a task can be dropped: a day, and the time of the slot it landed on. */
export type DropSlot = { day: string; time: string }

export type TaskDragState = {
  task: Task
  /** Where the finger is, in window coordinates. */
  x: number
  y: number
  /** The day and time under the finger, or null outside the calendar. */
  slot: DropSlot | null
}

/** How long a pointer must rest before the row starts to move. */
const LONG_PRESS_MS = 300
/** How far a pointer may wander during the press and still count as a press.
    It matches the swipe row's 6 px axis lock: a quick sideways drag is a
    swipe, and a held press is a drag to the calendar. */
const CANCEL_PX = 6

/**
 * The drop area under a point. The calendar marks its days and hours with
 * `data-slot-day` (and `data-slot-time`), so one lookup works in every view.
 */
function slotAt(x: number, y: number): DropSlot | null {
  const element = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>('[data-slot-day]')
  const day = element?.dataset.slotDay
  if (!day) return null
  return { day, time: element.dataset.slotTime || '09:00' }
}

/**
 * Drag a task from the list to the calendar.
 *
 * The pointer has to rest on the row for 300 ms before the drag starts, so a
 * normal scroll and a quick sideways swipe never pick a task up by accident.
 * Once it does start, the page stops scrolling, nothing is selected, and a
 * picture of the task follows the pointer. The row under the pointer is
 * reported back, and the drop only opens the dialog — nothing is saved until
 * the user presses Spara.
 *
 * A mouse also waits for the press. A quick mouse drag belongs to the row's
 * swipe actions now; holding still and then dragging still reaches the calendar.
 */
export function useTaskDrag(onDrop: (task: Task, slot: DropSlot) => void) {
  const [drag, setDrag] = useState<TaskDragState | null>(null)
  /* The listeners are kept here so a new drag, or unmount, can remove them. */
  const stopRef = useRef<(() => void) | null>(null)

  useEffect(() => () => stopRef.current?.(), [])

  const beginDrag = useCallback(
    (task: Task, event: React.PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      if (stopRef.current) return

      const startX = event.clientX
      const startY = event.clientY
      let lastX = startX
      let lastY = startY
      let started = false
      let pressTimer: number | null = null
      let blockedClick = false
      let scrollFrame = 0

      const blockClick = (clickEvent: MouseEvent) => {
        clickEvent.preventDefault()
        clickEvent.stopPropagation()
      }

      /* The page may slide under a still finger while the calendar comes into
         view. Re-reading the slot on every frame keeps the highlight on the
         hour that is actually under the thumb, not the one that was there
         when the drag began. */
      const followSlot = () => {
        if (!started) return
        setDrag((current) => {
          if (!current) return current
          const next = slotAt(lastX, lastY)
          if (next?.day === current.slot?.day && next?.time === current.slot?.time) return current
          return { ...current, x: lastX, y: lastY, slot: next }
        })
        scrollFrame = window.requestAnimationFrame(followSlot)
      }

      const stop = () => {
        if (pressTimer !== null) window.clearTimeout(pressTimer)
        pressTimer = null
        if (scrollFrame) window.cancelAnimationFrame(scrollFrame)
        scrollFrame = 0
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        window.removeEventListener('touchmove', blockScroll)
        document.body.classList.remove('is-task-dragging')
        if (blockedClick) {
          /* One click follows the release. Swallow it, then listen normally. */
          window.setTimeout(() => window.removeEventListener('click', blockClick, true), 0)
        }
        stopRef.current = null
      }

      /* While a drag is live, a touch scroll is the one thing that must not
         start. The listener is non-passive so it may say no. */
      const blockScroll = (touchEvent: TouchEvent) => {
        if (started) touchEvent.preventDefault()
      }

      const start = () => {
        if (started) return
        started = true
        if (pressTimer !== null) window.clearTimeout(pressTimer)
        pressTimer = null
        document.body.classList.add('is-task-dragging')
        window.addEventListener('touchmove', blockScroll, { passive: false })
        /* A phone shows the list above the calendar, so the calendar is out of
           sight when the drag starts. Bring the grid under the finger once,
           instead of making the thumb scroll and carry the task at the same
           time. A screen that already shows the calendar does not move. */
        const grid = document.querySelector<HTMLElement>('.tl__scroll, .cal__grid')
        if (grid) {
          const box = grid.getBoundingClientRect()
          const visible = box.top < window.innerHeight - 140 && box.bottom > 140
          if (!visible) grid.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }
        /* A click follows the release. It must not tick the task as well. */
        window.addEventListener('click', blockClick, true)
        blockedClick = true
        setDrag({ task, x: lastX, y: lastY, slot: slotAt(lastX, lastY) })
        scrollFrame = window.requestAnimationFrame(followSlot)
        if (typeof navigator.vibrate === 'function') navigator.vibrate(8)
      }

      const move = (moveEvent: PointerEvent) => {
        lastX = moveEvent.clientX
        lastY = moveEvent.clientY
        if (started) {
          moveEvent.preventDefault()
          setDrag({
            task,
            x: lastX,
            y: lastY,
            slot: slotAt(lastX, lastY),
          })
          return
        }
        const distance = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY)
        if (distance > CANCEL_PX) {
          /* The pointer is scrolling or swiping, not holding. Let it go. */
          stop()
        }
      }

      const up = (upEvent: PointerEvent) => {
        const slot = started ? slotAt(upEvent.clientX, upEvent.clientY) : null
        const wasDragging = started
        stop()
        setDrag(null)
        if (wasDragging && slot) onDrop(task, slot)
      }

      const cancel = () => {
        stop()
        setDrag(null)
      }

      pressTimer = window.setTimeout(start, LONG_PRESS_MS)

      window.addEventListener('pointermove', move, { passive: false })
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)

      stopRef.current = () => {
        stop()
        setDrag(null)
      }
    },
    [onDrop],
  )

  return { drag, beginDrag }
}
