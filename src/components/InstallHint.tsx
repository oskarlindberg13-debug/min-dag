import { useEffect, useState } from 'react'
import { KEYS, readStored, writeStored } from '../lib/storage'
import { CloseIcon } from './Icons'

/** The event Chrome fires when the app can be installed. Not in the DOM types. */
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/** True when the page is already running from the home screen. */
function installedNow(): boolean {
  const standalone = window.matchMedia('(display-mode: standalone)').matches
  /* iOS reports it on the navigator instead of the media query. */
  const iosStandalone = (window.navigator as { standalone?: boolean }).standalone === true
  return standalone || iosStandalone
}

/** iOS Safari has no install prompt, so it needs the two-step instruction. */
function iosSafari(): boolean {
  const ua = window.navigator.userAgent
  const ios = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && 'ontouchend' in document)
  const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)
  return ios && !otherBrowser
}

/**
 * The short help that turns the page into a home-screen app.
 *
 * iPhone gets the two taps Safari requires, because no browser event exists
 * there. Chrome and Android get one button, fed by the browser's own install
 * prompt. The card hides itself when the app already runs from the home screen
 * and after "Inte nu", so it never becomes furniture.
 */
export function InstallHint() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(installedNow)
  const [ios, setIos] = useState(false)
  const [dismissed, setDismissed] = useState(
    () => readStored<boolean>(KEYS.installHint, false) === true,
  )

  useEffect(() => {
    setIos(iosSafari())

    const onPrompt = (event: Event) => {
      /* Chrome shows its own mini-infobar unless the page takes over. */
      event.preventDefault()
      setPrompt(event as InstallPromptEvent)
    }
    const onInstalled = () => {
      setInstalled(true)
      setPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)

    const query = window.matchMedia('(display-mode: standalone)')
    const onMode = () => setInstalled(installedNow())
    query.addEventListener?.('change', onMode)

    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
      query.removeEventListener?.('change', onMode)
    }
  }, [])

  function close() {
    setDismissed(true)
    writeStored(KEYS.installHint, true)
  }

  async function install() {
    if (!prompt) return
    await prompt.prompt()
    const choice = await prompt.userChoice
    if (choice.outcome === 'accepted') setInstalled(true)
    setPrompt(null)
  }

  if (installed || dismissed) return null
  if (!prompt && !ios) return null

  return (
    <div className="install-card" role="note" aria-label="Installera appen">
      <p className="install-card__text">
        {prompt
          ? 'Installera Min dag. Appen öppnas då i eget fönster och startar även utan nät.'
          : 'På iPhone: tryck på Dela, sedan Lägg till på hemskärmen. Appen öppnas då i eget fönster och startar även utan nät.'}
      </p>
      <div className="install-card__actions">
        {prompt && (
          <button type="button" className="install-card__button" onClick={() => void install()}>
            Installera
          </button>
        )}
        <button
          type="button"
          className="install-card__close"
          onClick={close}
          aria-label="Inte nu"
          title="Inte nu"
        >
          <CloseIcon size={15} />
        </button>
      </div>
    </div>
  )
}
