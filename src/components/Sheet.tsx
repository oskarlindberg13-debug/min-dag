import { useEffect, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type Props = {
  /** The heading's id, so the dialog is read out with its name. */
  titleId: string
  title: string
  /** A small line above the heading, for example "Lägg i kalendern". */
  eyebrow?: string
  onClose: () => void
  children: ReactNode
}

/** How far the sheet must be pulled down before it closes without saving. */
const CLOSE_PX = 90

/**
 * One sheet for every small form: it rises from the bottom edge on a phone and
 * sits in the middle of a wide screen.
 *
 * At the bottom edge it is where the thumb already is, and the grip can be
 * pulled down to close it. The page behind never scrolls while it is open, so
 * the keyboard cannot push the fields out of sight. Escape, a tap outside and
 * the grip all close it without saving anything.
 *
 * It is drawn at the end of `<body>`, not where it was written. The page's
 * entrance animation leaves a transform on `.layout`, and a transform makes a
 * box the frame for its fixed children — the sheet would then sit at the
 * bottom of the calendar instead of the bottom of the screen.
 */
export function Sheet({ titleId, title, eyebrow, onClose, children }: Props) {
  /* How far the card has been pulled down, and whether a finger is pulling. */
  const [pulled, setPulled] = useState(0)
  const [pulling, setPulling] = useState(false)

  function startPull(event: ReactPointerEvent<HTMLDivElement>) {
    const startY = event.clientY
    let distance = 0
    setPulling(true)
    const move = (moveEvent: PointerEvent) => {
      distance = Math.max(0, moveEvent.clientY - startY)
      setPulled(distance)
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setPulling(false)
      setPulled(0)
      /* A short tug snaps back; a real pull down closes without saving. */
      if (distance > CLOSE_PX) onClose()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    document.body.classList.add('is-sheet-open')
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('is-sheet-open')
    }
  }, [onClose])

  return createPortal(
    <div
      className="sheet"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="sheet__card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-pulling={pulling ? 'true' : undefined}
        style={pulled ? { transform: `translateY(${pulled}px)` } : undefined}
      >
        {/* The handle that closes the sheet with a pull down. It is decorative
            on a wide screen, where the card is centred. */}
        <div className="sheet__grip" onPointerDown={startPull} aria-hidden="true">
          <span />
        </div>
        {eyebrow && <p className="sheet__eyebrow">{eyebrow}</p>}
        <h2 className="sheet__title" id={titleId}>
          {title}
        </h2>
        {children}
      </div>
    </div>,
    document.body,
  )
}
