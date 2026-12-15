import { useCallback, useEffect, useState } from 'react'

export type AccountUser = {
  id: string
  email: string
  name: string
}

export type Account = {
  user: AccountUser | null
  configured: boolean
  loading: boolean
  busy: boolean
  error: string
  signOut: () => Promise<void>
}

const ME_API = '/api/auth/me'
const LOGOUT_API = '/api/auth/logout'

/**
 * Who this browser is signed in as.
 *
 * The session itself is an HttpOnly cookie, so the app never sees a token: it
 * asks the server who it is and shows the answer. Signing in is a normal page
 * change to Google, which is why there is no `signIn` here — the button is a
 * plain link.
 */
export function useAccount(): Account {
  const [user, setUser] = useState<AccountUser | null>(null)
  const [configured, setConfigured] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(ME_API, { headers: { accept: 'application/json' } })
      if (!response.ok) throw new Error(`me ${response.status}`)
      const body = (await response.json()) as { user?: AccountUser | null; configured?: boolean }
      setUser(body.user ?? null)
      setConfigured(Boolean(body.configured))
      setError('')
    } catch {
      // A failed lookup must not look like a signed-out account: the panel says
      // so instead of offering a login the server cannot finish.
      setError('Kunde inte läsa inloggningen.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const signOut = useCallback(async () => {
    setBusy(true)
    try {
      const response = await fetch(LOGOUT_API, { method: 'POST' })
      if (!response.ok) throw new Error(`logout ${response.status}`)
      setUser(null)
      setError('')
    } catch {
      setError('Kunde inte logga ut. Försök igen.')
    } finally {
      setBusy(false)
    }
  }, [])

  return { user, configured, loading, busy, error, signOut }
}
