import { useEffect, useRef, useState } from 'react'
import type { Account } from '../hooks/useAccount'
import type { ImportResult, SaveStatus } from '../hooks/useTasks'
import { OPEN_ACCOUNT_EVENT } from '../lib/dock'
import { isValidPin, normalizeCode, PIN_MIN_LENGTH } from '../lib/sync'
import { CloseIcon, UserIcon } from './Icons'
import { PinField } from './PinField'

type Props = {
  account: Account
  status: SaveStatus
  error: string
  /** The old sync code found on this device, offered once in the import field. */
  legacyCode: string
  onImport: (code: string, pin?: string) => Promise<ImportResult>
}

const statusText: Record<SaveStatus, string> = {
  off: 'Bara den här enheten',
  loading: 'Hämtar listan …',
  saving: 'Sparar …',
  ready: 'Sparad',
  error: 'Inte sparad',
}

const COLLAPSE_KEY = 'dagens.syncOpen.v1'

function readCollapsed(): boolean {
  try {
    // Collapsed by default: the panel is not needed all the time.
    return localStorage.getItem(COLLAPSE_KEY) !== '0'
  } catch {
    return true
  }
}

/**
 * The account panel: who this browser is signed in as, whether the list is
 * saved, and the one-time import of an old sync code. Sync codes are retired —
 * the account is the only place the list is shared.
 */
export function SyncPanel({ account, status, error, legacyCode, onImport }: Props) {
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [code, setCode] = useState(legacyCode)
  const [pin, setPin] = useState('')
  const [needsPin, setNeedsPin] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const toggleRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0')
    } catch {
      /* private mode: remember it for this visit only */
    }
  }, [collapsed])

  /* The chip in the header asks the same panel to open. The panel keeps its
     place at the bottom; nobody has to find it. */
  useEffect(() => {
    const openFromHeader = () => {
      setCollapsed(false)
      window.requestAnimationFrame(() => {
        document.getElementById('sync-panel')?.scrollIntoView({ block: 'center' })
        document.getElementById('account-title')?.focus({ preventScroll: true })
      })
    }
    window.addEventListener(OPEN_ACCOUNT_EVENT, openFromHeader)
    return () => window.removeEventListener(OPEN_ACCOUNT_EVENT, openFromHeader)
  }, [])

  function open() {
    setCollapsed(false)
    // The row sits at the very bottom, so the panel opens just above the fold
    // and the form would otherwise start off screen. Focus moves into the
    // panel here and back to the row when it closes, so nobody is dropped at
    // the top of the page.
    window.requestAnimationFrame(() => {
      document.getElementById('sync-panel')?.scrollIntoView({ block: 'nearest' })
      document.getElementById('account-title')?.focus({ preventScroll: true })
    })
  }

  function close() {
    setCollapsed(true)
    window.requestAnimationFrame(() => toggleRef.current?.focus({ preventScroll: true }))
  }

  async function handleImport(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    const result = await onImport(code)
    setBusy(false)
    if (result === 'ok') {
      setNotice('Din gamla lista är inläst.')
      setCode('')
      setPin('')
      setNeedsPin(false)
      return
    }
    if (result === 'needs_pin') setNeedsPin(true)
  }

  async function handleImportPin(event: React.FormEvent) {
    event.preventDefault()
    if (!isValidPin(pin)) return
    setBusy(true)
    setNotice('')
    const result = await onImport(code, pin)
    setBusy(false)
    if (result === 'ok') {
      setNotice('Din gamla lista är inläst.')
      setCode('')
      setPin('')
      setNeedsPin(false)
      return
    }
    if (result === 'needs_pin' || result === 'bad_pin') setPin('')
  }

  /**
   * Download everything the account holds as one JSON file. The state is
   * already merged on the server, so this is a plain read — no new endpoint.
   * A copy in hand means the data is never locked into this app.
   */
  async function downloadCopy() {
    setExporting(true)
    setExportError('')
    try {
      const response = await fetch('/api/state', { headers: { accept: 'application/json' } })
      if (!response.ok) throw new Error(`state ${response.status}`)
      const body = (await response.json()) as { state?: unknown }
      if (!body.state) throw new Error('no state')
      const copy = {
        app: 'Min dag',
        format: 1,
        exportedAt: new Date().toISOString(),
        state: body.state,
      }
      const blob = new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `min-dag-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch {
      setExportError('Kunde inte hämta kopian. Försök igen.')
    } finally {
      setExporting(false)
    }
  }

  /* ---------- collapsed: one small row at the bottom ---------- */

  if (collapsed) {
    const label = account.user ? statusText[status] : 'Bara den här enheten'
    const dot = account.user ? status : 'off'
    return (
      <div className="sync-tab">
        <button
          ref={toggleRef}
          type="button"
          className="sync-tab__button"
          onClick={open}
          aria-expanded={false}
        >
          <UserIcon size={15} />
          <span className="sync-tab__label">Konto</span>
          <span className={`status-dot status-dot--${dot}`} aria-hidden="true" />
          <span className="sync-tab__state">{label}</span>
        </button>
      </div>
    )
  }

  /* ---------- expanded ---------- */

  const body = account.loading ? (
    <p className="account__lead">Kollar inloggningen …</p>
  ) : account.user ? (
    <>
      <p className="account__who">
        <span className="status-dot status-dot--ready" aria-hidden="true" />
        <span>
          Inloggad som <strong>{account.user.email}</strong>
        </span>
      </p>

      <p className="sync__meta">
        <span className={`status-dot status-dot--${status}`} aria-hidden="true" />
        {statusText[status]}
      </p>

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      <div className="account__actions">
        <button
          type="button"
          className="button button--ghost"
          onClick={() => void downloadCopy()}
          disabled={exporting}
        >
          {exporting ? 'Hämtar …' : 'Ladda ner en kopia'}
        </button>
        <button
          type="button"
          className="button button--ghost"
          onClick={() => void account.signOut()}
          disabled={account.busy}
        >
          {account.busy ? 'Loggar ut …' : 'Logga ut'}
        </button>
      </div>

      {exportError && (
        <p className="field-error" role="alert">
          {exportError}
        </p>
      )}

      {/* The old sync code is read once, here, and then retired. */}
      <details className="account__legacy">
        <summary>Har du en gammal synkkod?</summary>
        <p className="calendar-setup__help">
          Läs in listan från den gamla synken en gång. Efter det behövs ingen synkkod.
        </p>
        <form className="sync__join" onSubmit={handleImport}>
          <label className="sync__label" htmlFor="legacy-code">
            Gammal synkkod
          </label>
          <div className="sync__join-row">
            <input
              id="legacy-code"
              className="sync__input sync__input--code"
              value={code}
              onChange={(event) => setCode(normalizeCode(event.target.value))}
              placeholder="ABC234"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={6}
            />
            <button
              type="submit"
              className="button button--primary"
              disabled={code.length !== 6 || busy}
            >
              {busy && !needsPin ? 'Läser in …' : 'Läs in'}
            </button>
          </div>
        </form>

        {needsPin && (
          <form className="sync__join" onSubmit={handleImportPin}>
            <label className="sync__label" htmlFor="legacy-pin">
              Synken <span className="sync__code-inline">{code}</span> har en upplåsningskod
            </label>
            <PinField
              id="legacy-pin"
              value={pin}
              onChange={setPin}
              placeholder={`Minst ${PIN_MIN_LENGTH} tecken`}
              autoComplete="current-password"
              autoFocus
            />
            <div className="sync__form-actions">
              <button
                type="submit"
                className="button button--primary"
                disabled={!isValidPin(pin) || busy}
              >
                {busy ? 'Läser in …' : 'Läs in'}
              </button>
            </div>
          </form>
        )}

        {notice && (
          <p className="account__notice" role="status">
            {notice}
          </p>
        )}
      </details>

      <div className="sync__foot">
        <span className="sync__foot-note">Listan ligger på ditt konto hos Cloudflare.</span>
      </div>
    </>
  ) : account.configured ? (
    <>
      <p className="account__lead">
        Logga in så följer listan, kalendern och vanorna med dig mellan enheterna. Ingen synkkod
        behövs.
      </p>
      <div className="account__actions">
        {/* A plain link: Google must see a real navigation, not a fetch. */}
        <a className="button button--primary account__signin" href="/api/auth/google/start">
          Logga in med Google
        </a>
      </div>
      <div className="sync__foot">
        <span className="sync__foot-note">Utan konto sparas allt bara i den här webbläsaren.</span>
      </div>
    </>
  ) : (
    <>
      <p className="account__lead">Inloggning är inte påslagen på den här servern.</p>
      <div className="sync__foot">
        <span className="sync__foot-note">Allt sparas bara i den här webbläsaren.</span>
      </div>
    </>
  )

  return (
    <section className="panel sync sync--open" id="sync-panel" aria-labelledby="account-title">
      <header className="panel__head">
        <div className="panel__heading">
          <h2 className="panel__title" id="account-title" tabIndex={-1}>
            Konto
          </h2>
        </div>
        <button
          type="button"
          className="icon-button icon-button--quiet sync__close"
          onClick={close}
          aria-label="Fäll ihop kontot"
          title="Fäll ihop"
        >
          <CloseIcon size={14} />
        </button>
      </header>

      {body}

      {account.error && (
        <p className="field-error" role="alert">
          {account.error}
        </p>
      )}
    </section>
  )
}
