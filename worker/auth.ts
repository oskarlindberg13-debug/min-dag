/**
 * Google sign-in and device sessions.
 *
 * The flow is the ordinary server-side authorization code flow with PKCE: the
 * browser is sent to Google, Google sends it back with a one-time code, and the
 * code is exchanged for a token **on the server**, where the client secret
 * lives. Nothing secret ever reaches the browser.
 *
 * What the browser keeps is a random session token in an HttpOnly cookie. Only
 * a SHA-256 hash of that token is stored, so a leaked database cannot be used to
 * sign in as anyone. The account itself is identified by Google's stable `sub`,
 * never by the email address (which can change).
 *
 * `DEV_LOGIN=1` exists for local tests only and is refused unless the request
 * really comes from localhost. It never runs in production: the published Worker
 * has no such variable, and the hostname check fails there anyway.
 */

import { ensureSchema } from './db'

export type AuthEnv = {
  DB?: D1Database
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  DEV_LOGIN?: string
}

export type Account = {
  id: string
  email: string
  name: string
}

const SESSION_COOKIE = 'md_session'
const OAUTH_COOKIE = 'md_oauth'
const SESSION_DAYS = 90
const OAUTH_TTL_SECONDS = 600

const enc = new TextEncoder()

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function randomToken(size = 32): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(size)))
}

async function sha256(value: string): Promise<string> {
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(value))))
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const trimmed = part.trim()
    const cut = trimmed.indexOf('=')
    if (cut <= 0) continue
    if (trimmed.slice(0, cut) !== name) continue
    try {
      return decodeURIComponent(trimmed.slice(cut + 1))
    } catch {
      return null
    }
  }
  return null
}

/** Secure cookies are pointless over plain http during local tests. */
function cookie(request: Request, name: string, value: string, maxAge: number): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  })
}

function redirect(location: string, cookies: string[]): Response {
  const headers = new Headers({ location, 'cache-control': 'no-store' })
  for (const value of cookies) headers.append('set-cookie', value)
  return new Response(null, { status: 302, headers })
}

/* ---------- accounts and sessions ---------- */

async function findUser(db: D1Database, googleSub: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT id FROM users WHERE google_sub = ?1')
    .bind(googleSub)
    .first<{ id: string }>()
  return row?.id ?? null
}

async function upsertUser(
  db: D1Database,
  googleSub: string,
  email: string,
  name: string,
): Promise<string> {
  const now = Date.now()
  const existing = await findUser(db, googleSub)
  if (existing) {
    await db
      .prepare('UPDATE users SET email = ?2, name = ?3, last_seen = ?4 WHERE id = ?1')
      .bind(existing, email, name, now)
      .run()
    return existing
  }
  const id = randomToken(16)
  await db
    .prepare(
      'INSERT INTO users (id, google_sub, email, name, created_at, last_seen) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
    )
    .bind(id, googleSub, email, name, now, now)
    .run()
  return id
}

async function createSession(db: D1Database, request: Request, userId: string): Promise<string> {
  const token = randomToken()
  const id = await sha256(token)
  const now = Date.now()
  await db
    .prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(id, userId, now, now + SESSION_DAYS * 24 * 60 * 60 * 1000)
    .run()
  return cookie(request, SESSION_COOKIE, token, SESSION_DAYS * 24 * 60 * 60)
}

export async function currentAccount(request: Request, env: AuthEnv): Promise<Account | null> {
  const db = env.DB
  if (!db) return null
  const token = readCookie(request, SESSION_COOKIE)
  if (!token) return null

  await ensureSchema(db)
  const id = await sha256(token)
  const row = await db
    .prepare(
      'SELECT u.id AS id, u.email AS email, u.name AS name, s.expires_at AS expires_at ' +
        'FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?1',
    )
    .bind(id)
    .first<{ id: string; email: string; name: string; expires_at: number }>()
  if (!row) return null
  if (row.expires_at < Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE id = ?1').bind(id).run()
    return null
  }
  return { id: row.id, email: row.email, name: row.name }
}

async function signIn(
  request: Request,
  env: AuthEnv,
  googleSub: string,
  email: string,
  name: string,
): Promise<Response> {
  const db = env.DB as D1Database
  await ensureSchema(db)
  const userId = await upsertUser(db, googleSub, email, name)
  const session = await createSession(db, request, userId)
  /* The temporary flow cookie has done its job. */
  return redirect('/', [session, cookie(request, OAUTH_COOKIE, '', 0)])
}

export async function signOut(request: Request, env: AuthEnv): Promise<Response> {
  const db = env.DB
  const token = readCookie(request, SESSION_COOKIE)
  if (db && token) {
    await ensureSchema(db)
    const id = await sha256(token)
    await db.prepare('DELETE FROM sessions WHERE id = ?1').bind(id).run()
  }
  return json({ ok: true }, 200, { 'set-cookie': cookie(request, SESSION_COOKIE, '', 0) })
}

/* ---------- Google OAuth ---------- */

export function authConfigured(env: AuthEnv): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)
}

export async function startGoogle(request: Request, env: AuthEnv): Promise<Response> {
  if (!authConfigured(env)) return json({ error: 'auth_not_configured' }, 503)

  const url = new URL(request.url)
  const state = randomToken(16)
  const verifier = randomToken(32)
  const challenge = bytesToBase64Url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))),
  )

  const target = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  target.searchParams.set('client_id', env.GOOGLE_CLIENT_ID as string)
  target.searchParams.set('redirect_uri', new URL('/api/auth/google/callback', url.origin).toString())
  target.searchParams.set('response_type', 'code')
  target.searchParams.set('scope', 'openid email profile')
  target.searchParams.set('state', state)
  target.searchParams.set('code_challenge', challenge)
  target.searchParams.set('code_challenge_method', 'S256')
  target.searchParams.set('prompt', 'select_account')

  const flowCookie = cookie(
    request,
    OAUTH_COOKIE,
    JSON.stringify({ state, verifier }),
    OAUTH_TTL_SECONDS,
  )
  return redirect(target.toString(), [flowCookie])
}

type GoogleTokens = { access_token?: string; error?: string }
type GoogleProfile = { sub?: string; email?: string; email_verified?: boolean; name?: string }

export async function finishGoogle(request: Request, env: AuthEnv): Promise<Response> {
  if (!authConfigured(env)) return json({ error: 'auth_not_configured' }, 503)
  const db = env.DB as D1Database
  await ensureSchema(db)

  const url = new URL(request.url)
  const state = url.searchParams.get('state') ?? ''
  const code = url.searchParams.get('code') ?? ''

  let flow: { state?: string; verifier?: string } | null = null
  const rawFlow = readCookie(request, OAUTH_COOKIE)
  if (rawFlow) {
    try {
      flow = JSON.parse(rawFlow) as { state?: string; verifier?: string }
    } catch {
      flow = null
    }
  }
  if (!code || !flow?.verifier || !state || flow.state !== state) {
    return json({ error: 'invalid_oauth_state' }, 400)
  }

  const redirectUri = new URL('/api/auth/google/callback', url.origin).toString()
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID as string,
      client_secret: env.GOOGLE_CLIENT_SECRET as string,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: flow.verifier,
    }),
  })
  if (!tokenResponse.ok) return json({ error: 'google_token_failed' }, 502)
  const tokens = (await tokenResponse.json()) as GoogleTokens
  if (!tokens.access_token) return json({ error: 'google_token_failed' }, 502)

  /* Read the profile from Google over the server-to-server call, so the email
     is one Google has just confirmed for this token. */
  const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  })
  if (!profileResponse.ok) return json({ error: 'google_profile_failed' }, 502)
  const profile = (await profileResponse.json()) as GoogleProfile
  if (!profile.sub || !profile.email) return json({ error: 'google_profile_failed' }, 502)
  if (profile.email_verified === false) return json({ error: 'email_not_verified' }, 403)

  return signIn(request, env, profile.sub, profile.email, profile.name ?? '')
}

/* ---------- local sign-in (never in production) ---------- */

function isLocalRequest(request: Request): boolean {
  const host = new URL(request.url).hostname
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
}

export async function devSignIn(request: Request, env: AuthEnv): Promise<Response> {
  if (env.DEV_LOGIN !== '1' || !isLocalRequest(request)) {
    return json({ error: 'not_found' }, 404)
  }
  return signIn(request, env, 'dev-local', 'dev@localhost', 'Lokal test')
}
