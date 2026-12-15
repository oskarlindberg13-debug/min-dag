import { CloseIcon } from './Icons'

type Props = {
  /** What was removed, so the offer names it instead of saying "row". */
  label: string
  onUndo: () => void
  onDismiss: () => void
}

/**
 * A removed row is offered back for a few seconds, at the bottom of the window
 * so it is seen wherever the page was scrolled. It is the same idea as the task
 * list's own undo, shared by the calendar, the bookmarks, the habits and the
 * templates.
 */
export function UndoToast({ label, onUndo, onDismiss }: Props) {
  return (
    <div className="undo-toast" role="status">
      <span className="undo-toast__text">Borttagen: {label}</span>
      <button type="button" className="undo-toast__button" onClick={onUndo}>
        Ångra
      </button>
      <button
        type="button"
        className="undo-toast__close"
        onClick={onDismiss}
        aria-label="Stäng"
      >
        <CloseIcon size={12} />
      </button>
    </div>
  )
}
