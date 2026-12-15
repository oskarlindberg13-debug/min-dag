import { useEffect, useMemo, useRef, useState } from 'react'
import type { PlanSuggestion } from '../lib/plan'
import { dayLabel } from '../lib/days'
import type { Planner } from '../hooks/usePlanner'
import { ArrowUpRightIcon, CloseIcon } from './Icons'

type Props = {
  planner: Planner
  todayKey: string
  /** The task texts and days, the only list data that leaves the page. */
  taskInputs: { text: string; day: string | null }[]
  /** Adds one accepted suggestion, on the suggested day or none. */
  onAdd: (text: string, day: string | null) => void
  /** The header button owns this, so both buttons open the same panel. */
  open: boolean
  onClose: () => void
}

const PROMPTS = [
  'Planera min vecka',
  'Vad ska jag börja med idag?',
  'Dela upp min stora uppgift i tre steg',
]

/**
 * The planner panel. It opens from the header button and never edits the list
 * on its own: each suggestion is added with its own button, and the row is
 * removed once kept so the same work cannot be added twice by accident.
 */
export function PlanPanel({ planner, todayKey, taskInputs, onAdd, open, onClose }: Props) {
  const [message, setMessage] = useState('')
  const [added, setAdded] = useState<string[]>([])
  const panelRef = useRef<HTMLDivElement | null>(null)

  const state = planner.state
  const suggestions = state.kind === 'ready' ? state.suggestions : []

  /* The button in the header opens the panel by focus, so a phone user does
     not have to find it by scrolling after the list. */
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  useEffect(() => {
    if (open) panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [open])

  const remaining = useMemo(
    () => suggestions.filter((item) => !added.includes(suggestionKey(item))),
    [suggestions, added],
  )

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setAdded([])
    void planner.ask(message, taskInputs)
  }

  function keep(item: PlanSuggestion) {
    onAdd(item.title, item.day)
    setAdded((current) => [...current, suggestionKey(item)])
    window.setTimeout(() => {
      setAdded((current) => current.filter((key) => key !== suggestionKey(item)))
    }, 2500)
  }

  if (!open) return null

  return (
    <div className="plan-wrap">
      <div
        className="plan"
        id="plan-panel"
        role="dialog"
        aria-modal="false"
        aria-labelledby="plan-title"
        ref={panelRef}
      >
          <header className="plan__head">
            <div>
              <h2 className="plan__title" id="plan-title">
                Planeraren
              </h2>
              <p className="plan__note">
                Skickar bara det du skriver och uppgifternas text och dag. Inget läggs till
                förrän du trycker på knappen.
              </p>
            </div>
            <button
              type="button"
              className="icon-button icon-button--quiet plan__close"
              onClick={onClose}
              aria-label="Stäng planeraren"
            >
              <CloseIcon size={15} />
            </button>
          </header>

          <form className="plan__form" onSubmit={submit}>
            <label className="plan__field">
              <span className="plan__label">Vad vill du planera?</span>
              <textarea
                className="plan__input"
                value={message}
                rows={3}
                maxLength={1000}
                placeholder="Till exempel: planera min vecka. Jag jobbar tis–tors och vill hinna med motion tre gånger."
                onChange={(event) => setMessage(event.target.value)}
              />
            </label>
            <div className="plan__actions">
              <button
                type="submit"
                className="button button--primary"
                disabled={state.kind === 'sending' || !message.trim()}
              >
                {state.kind === 'sending' ? 'Tänker…' : 'Föreslå'}
              </button>
              {suggestions.length > 0 && (
                <button type="button" className="text-button" onClick={planner.reset}>
                  Rensa förslag
                </button>
              )}
            </div>
          </form>

          {state.kind === 'idle' && (
            <div className="plan__prompts">
              {PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="plan__prompt"
                  onClick={() => setMessage(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          {state.kind === 'error' && (
            <p className="plan__error" role="alert">
              {state.message}
            </p>
          )}

          {state.kind === 'ready' && remaining.length === 0 && (
            <p className="plan__empty" role="status">
              Alla förslag är tillagda. Stäng panelen och se listan.
            </p>
          )}

          {remaining.length > 0 && (
            <ul className="plan__list">
              {remaining.map((item) => (
                <li className="plan__item" key={suggestionKey(item)}>
                  <div className="plan__item-main">
                    <p className="plan__item-title">{item.title}</p>
                    {item.reason && <p className="plan__item-why">{item.reason}</p>}
                    <p className="plan__item-day">
                      {item.day ? dayLabel(item.day, todayKey) : 'Ingen dag'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="plan__keep"
                    onClick={() => keep(item)}
                    aria-label={`Lägg till "${item.title}"`}
                  >
                    {added.includes(suggestionKey(item)) ? 'Tillagd' : 'Lägg till'}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p className="plan__foot">
            Ett anrop i minuten, högst 20 per dygn.{' '}
            <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">
              Öppna Claude
              <ArrowUpRightIcon size={13} className="plan__foot-arrow" />
            </a>
          </p>
      </div>
    </div>
  )
}

function suggestionKey(item: PlanSuggestion): string {
  return `${item.title}|${item.day ?? ''}`
}
