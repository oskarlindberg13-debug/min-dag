import { useCallback, useRef, useState } from 'react'
import type { PlanSuggestion, PlanTaskInput } from '../lib/plan'

type State =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'ready'; suggestions: PlanSuggestion[] }
  | { kind: 'error'; message: string }

const ERROR_TEXT: Record<string, string> = {
  not_configured: 'Planeraren är inte påkopplad än. Nyckeln saknas på servern.',
  bad_key: 'Nyckeln till planeraren fungerar inte. Kontrollera den på servern.',
  too_soon: 'Vänta en minut innan nästa förfrågan.',
  daily_limit: 'Dagens gräns för planering är nådd. Försök igen i morgon.',
  upstream_busy: 'Tjänsten har mycket att göra just nu. Försök igen om en stund.',
  upstream_error: 'Planeraren kunde inte svara just nu. Försök igen.',
  unreadable_reply: 'Svaret gick inte att läsa. Försök igen.',
  invalid_request: 'Skriv något först.',
  unknown: 'Något gick fel. Försök igen.',
}

export type Planner = {
  state: State
  ask: (message: string, tasks: PlanTaskInput[]) => Promise<void>
  reset: () => void
}

/**
 * Talks to `/api/plan`. The answer is only suggestions — nothing here touches
 * the task list. The caller adds what the user keeps.
 */
export function usePlanner(todayKey: string): Planner {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const inFlight = useRef(false)

  const ask = useCallback(
    async (message: string, tasks: PlanTaskInput[]) => {
      if (inFlight.current) return
      const trimmed = message.trim()
      if (!trimmed) {
        setState({ kind: 'error', message: ERROR_TEXT.invalid_request })
        return
      }
      inFlight.current = true
      setState({ kind: 'sending' })
      try {
        const response = await fetch('/api/plan', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ message: trimmed, tasks, today: todayKey }),
        })
        const data = (await response.json().catch(() => ({}))) as {
          suggestions?: PlanSuggestion[]
          error?: string
        }
        if (response.ok && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
          setState({ kind: 'ready', suggestions: data.suggestions })
          return
        }
        const code = typeof data.error === 'string' ? data.error : ''
        /* A 502 without a JSON body is the proxy failing to reach the Worker,
           not the planner refusing. Say which, so the advice differs. */
        const message =
          ERROR_TEXT[code] ??
          (response.status === 502 || response.status === 503
            ? 'Planeraren svarade inte. Kontrollera anslutningen och försök igen.'
            : ERROR_TEXT.unknown)
        setState({ kind: 'error', message })
      } catch {
        setState({
          kind: 'error',
          message: 'Planeraren nåddes inte. Kontrollera anslutningen och försök igen.',
        })
      } finally {
        inFlight.current = false
      }
    },
    [todayKey],
  )

  const reset = useCallback(() => setState({ kind: 'idle' }), [])

  return { state, ask, reset }
}
