import { useEffect, useRef, useState } from 'react'
import { MAX_NOTE_LENGTH } from '../lib/merge'
import { NoteIcon } from './Icons'

type Props = {
  value: string
  onChange: (text: string) => void
}

/**
 * A place for what is not a task.
 *
 * The note is written straight into the field and saved on every keystroke, so
 * there is no save button and nothing to forget. It rides the sync state, which
 * means it is already on the other device before you stop typing.
 *
 * It sits in the strip after the day's work next to the other small
 * surfaces, and starts collapsed to one line when it is empty — an empty
 * writing box would take attention from the task list.
 */
export function NotePad({ value, onChange }: Props) {
  const [saved, setSaved] = useState(false)
  const [open, setOpen] = useState(() => value.trim().length > 0)
  const timer = useRef<number | null>(null)
  const firstRender = useRef(true)

  /* "Sparat" confirms the text was written, for a moment after typing stops.
     It says nothing about the network; that belongs to the sync panel. */
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    if (timer.current) window.clearTimeout(timer.current)
    setSaved(true)
    timer.current = window.setTimeout(() => setSaved(false), 1600)
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [value])

  const remaining = MAX_NOTE_LENGTH - value.length

  return (
    <section className="panel surface surface--note" aria-labelledby="note-title">
      <header className="panel__head surface__head">
        <span className="panel__heading">
          <NoteIcon size={16} className="panel__icon" />
          <h2 className="panel__title" id="note-title">
            Anteckning
          </h2>
        </span>
        {open ? (
          <span className="surface__status" role="status" aria-live="polite">
            {saved ? 'Sparat' : ''}
          </span>
        ) : (
          <button type="button" className="text-button" onClick={() => setOpen(true)}>
            Skriv
          </button>
        )}
      </header>

      {open ? (
        <>
          <label className="visually-hidden" htmlFor="note-field">
            Anteckning
          </label>
          <textarea
            id="note-field"
            className="note__field"
            value={value}
            rows={3}
            maxLength={MAX_NOTE_LENGTH}
            placeholder="En tanke, ett nummer, något som inte är en uppgift."
            onChange={(event) => onChange(event.target.value)}
          />
          {remaining < 400 && <p className="note__count">{remaining} tecken kvar</p>}
        </>
      ) : (
        <p className="note__empty">För det som inte passar i listan. Sparas med resten av sidan.</p>
      )}
    </section>
  )
}
