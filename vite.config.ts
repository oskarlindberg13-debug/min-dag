import react from '@vitejs/plugin-react'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { defineConfig, type Plugin } from 'vite'

/*
 * The preview can be reached from more than one hostname: the workspace gives
 * the sandbox one (`FREECODE_PREVIEW_HOST`, e.g. <id>.freecode.build) while the
 * in-app preview panel routes the same server through `freecode.sh/p/<id>`.
 * Vite refuses unknown Host headers, so a hostname it has not been told about
 * shows "Blocked request" instead of the page. Allow the assigned host plus the
 * two preview domains, and keep Vite's default checks when nothing is set.
 */
function allowedHosts(): string[] {
  const hosts = new Set<string>()
  for (const value of [
    process.env.FREECODE_PREVIEW_HOST,
    process.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS,
  ]) {
    for (const host of (value ?? '').split(',')) {
      const trimmed = host.trim()
      if (trimmed) hosts.add(trimmed)
    }
  }
  /* A leading dot allows every subdomain of that domain in Vite. */
  if (hosts.size > 0) {
    hosts.add('.freecode.build')
    hosts.add('.freecode.sh')
  }
  return [...hosts]
}

/**
 * Writes `dist/sw.js` from `sw.template.js` once the build output exists.
 *
 * The shell files have hashed names, so the list of files to precache can only
 * be known after the build. The version is the hash of that exact list: a build
 * that changes nothing keeps its cache, a real change makes a new one, and the
 * page can tell the user a new version is waiting.
 *
 * Development has no build, so no service worker is registered there (see
 * `src/lib/pwa.ts`). That keeps hot reload free of cached files.
 */
function serviceWorker(): Plugin {
  return {
    name: 'min-dag-service-worker',
    apply: 'build',
    closeBundle() {
      const template = readFileSync('sw.template.js', 'utf8')
      const assets = readdirSync('dist/assets').sort()
      /* The start images are read from the build output, so a size added by
         `scripts/make-splash.mjs` is precached without touching this list. */
      const splash = existsSync('dist/splash')
        ? readdirSync('dist/splash')
            .sort()
            .map((file) => `/splash/${file}`)
        : []
      const precache = [
        '/',
        '/index.html',
        '/theme.js',
        '/manifest.webmanifest',
        '/favicon.svg',
        '/icon-192.png',
        '/icon-512.png',
        '/icon-maskable-512.png',
        '/apple-touch-icon.png',
        ...assets.map((file) => `/assets/${file}`),
        ...splash,
      ]
      const version = createHash('sha256')
        .update(precache.join('|'))
        .digest('hex')
        .slice(0, 12)
      const source = template
        .replaceAll('__SW_PRECACHE__', JSON.stringify(precache, null, 2))
        .replaceAll('__SW_VERSION__', version)
      /* A leftover placeholder means the file was not filled in. Fail the build
         instead of shipping a worker that silently caches nothing. */
      if (source.includes('__SW_')) {
        this.error('sw.template.js still contains a placeholder after filling it in')
      }
      writeFileSync('dist/sw.js', source)
      this.addWatchFile('sw.template.js')
      console.log(`  sw.js  version ${version}, ${precache.length} filer i cachen`)
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), serviceWorker()],
  server: {
    host: process.env.HOST,
    port: process.env.PORT ? Number(process.env.PORT) : undefined,
    strictPort: Boolean(process.env.PORT),
    allowedHosts: allowedHosts(),
    proxy: {
      // In production the Worker serves /api itself; locally we forward to wrangler dev.
      '/api': {
        // `localhost` rather than 127.0.0.1: recent wrangler binds IPv6 only in
        // this sandbox, so the IPv4 address gets connection refused.
        target: process.env.SYNC_TARGET ?? 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
})
