/**
 * The installable app: service worker, offline state and update notices.
 *
 * Three things are deliberately kept apart:
 *  - `online` follows the browser's own network signal, so the header can say
 *    "Offline" without guessing.
 *  - `updateReady` means a newer build was downloaded and is waiting. The page
 *    never reloads on its own; the user picks the moment.
 *  - the registration only runs in a production build. In dev there is no
 *    sw.js, and a cached service worker would fight Vite's hot reload.
 */

const SW_URL = '/sw.js'

export type PwaSnapshot = {
  online: boolean
  /** A newer build is downloaded and waiting to take over. */
  updateReady: boolean
  /** The user hid the notice for this visit. */
  dismissed: boolean
}

type Listener = () => void

const listeners = new Set<Listener>()

/* One object per change, never mutated: the React hook compares by identity. */
let snapshot: PwaSnapshot = { online: true, updateReady: false, dismissed: false }
let waitingWorker: ServiceWorker | null = null
let reloading = false

function publish(next: Partial<PwaSnapshot>) {
  snapshot = { ...snapshot, ...next }
  for (const listener of listeners) listener()
}

export function subscribePwa(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getPwaSnapshot(): PwaSnapshot {
  return snapshot
}

/** A safe server snapshot for `useSyncExternalStore`. */
export function getPwaServerSnapshot(): PwaSnapshot {
  return { online: true, updateReady: false, dismissed: false }
}

export function applyUpdate(): void {
  if (!waitingWorker) {
    window.location.reload()
    return
  }
  reloading = true
  waitingWorker.postMessage({ type: 'SKIP_WAITING' })
}

export function dismissUpdate(): void {
  publish({ dismissed: true })
}

export function startPwa(): void {
  publish({ online: navigator.onLine })

  window.addEventListener('online', () => publish({ online: true }))
  window.addEventListener('offline', () => publish({ online: false }))

  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return

  /* A reload after the new worker takes over must not loop. */
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) window.location.reload()
  })

  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(SW_URL, { scope: '/' })
      .then((registration) => {
        /* A worker may already be waiting from an earlier visit. */
        if (registration.waiting && navigator.serviceWorker.controller) {
          waitingWorker = registration.waiting
          publish({ updateReady: true })
        }

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing
          if (!installing) return
          installing.addEventListener('statechange', () => {
            if (installing.state !== 'installed') return
            /* The first install has no controller; nothing to update from. */
            if (!navigator.serviceWorker.controller) return
            waitingWorker = installing
            publish({ updateReady: true })
          })
        })

        /* Look for a new build when the tab comes back, at most every 30 min. */
        let lastCheck = 0
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') return
          const now = Date.now()
          if (now - lastCheck < 30 * 60 * 1000) return
          lastCheck = now
          void registration.update().catch(() => undefined)
        })
      })
      .catch(() => {
        /* Registration fails on an insecure origin; the app still works. */
      })
  })
}
