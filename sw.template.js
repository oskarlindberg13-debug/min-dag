/* Service worker for Min dag.
 *
 * The app shell is cached so the page opens and edits work without a network.
 * Sync calls (`/api/*`) are never cached or answered from the cache: a device
 * must not read stale tasks or believe a push succeeded when it did not. The
 * app already keeps every change in localStorage and retries the push, so being
 * offline is safe.
 *
 * This file is a template. `vite.config.ts` fills in the version and the file
 * list from the real, hashed build output. Do not edit dist/sw.js.
 *
 * The placeholders below are unique on purpose: an earlier version mentioned
 * them in this comment too, and `String.replace` filled in the comment while
 * leaving the real lines untouched — the worker then cached nothing.
 */

const VERSION = '__SW_VERSION__'
const PRECACHE = __SW_PRECACHE__

const CACHE = `min-dag-${VERSION}`
const SHELL = '/'

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      /* addAll rejects the whole install if one file fails, so add one by one. */
      await Promise.all(
        PRECACHE.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: 'reload' }))
          } catch {
            /* A missing optional file must not block the install. */
          }
        }),
      )
    })(),
  )
  /* No skipWaiting here: the page asks the user before swapping versions. */
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

function isApi(url) {
  return url.pathname.startsWith('/api/')
}

/** Network first, falling back to the cached shell. */
async function handleNavigation(request, url) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request)
    if (response && response.ok) {
      await cache.put(SHELL, response.clone())
    }
    return response
  } catch {
    return (
      (await cache.match(url.pathname)) ||
      (await cache.match(SHELL)) ||
      new Response('Du är offline.', {
        status: 503,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    )
  }
}

/** Cache first for this build's immutable files, refreshed in the background. */
async function handleAsset(request) {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(request)
  if (cached) {
    /* Refresh quietly so a new build does not need a hard reload. */
    refreshInBackground(cache, request)
    return cached
  }
  try {
    const response = await fetch(request)
    if (response && response.ok) await cache.put(request, response.clone())
    return response
  } catch {
    /* Offline and never cached: answer cleanly instead of throwing, so the
       browser does not log an unhandled rejection for every missing file. */
    return new Response('', { status: 504, statusText: 'Offline' })
  }
}

function refreshInBackground(cache, request) {
  /* Errors here are expected offline; the cached copy stays in use. */
  fetch(request)
    .then((response) => {
      if (response && response.ok) return cache.put(request, response.clone())
      return undefined
    })
    .catch(() => undefined)
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (isApi(url)) return

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request, url))
    return
  }

  /* The worker itself is the one file that must never come from the cache,
     otherwise a new version can never be discovered. */
  if (url.pathname === '/sw.js') return

  event.respondWith(handleAsset(request))
})
