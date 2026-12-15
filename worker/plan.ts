/**
 * The AI planner's server side.
 *
 * The browser never sees the API key: it posts a message and the task list to
 * `/api/plan`, and this module talks to Claude. It also owns the cost guards,
 * because a limit enforced in the page is a limit anyone can skip.
 *
 * Nothing here writes to the task list. It returns suggestions, and the user
 * decides what to keep.
 */
import {
  MAX_MESSAGE_LENGTH,
  PLAN_SYSTEM_PROMPT,
  cleanPlanRequest,
  parsePlanReply,
  type PlanSuggestion,
} from '../src/lib/plan'

/** One call a minute and a daily ceiling per connection, in memory per isolate. */
const PLAN_MIN_INTERVAL_MS = 60 * 1000
export const PLAN_DAILY_LIMIT = 20
const PLAN_DAY_MS = 24 * 60 * 60 * 1000
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'
const ANTHROPIC_VERSION = '2023-06-01'
const MODEL_FALLBACK = 'claude-3-5-haiku-latest'
const MAX_TOKENS = 900
const UPSTREAM_TIMEOUT_MS = 25_000

type LastCall = { at: number; dayStart: number; used: number }

const LAST_CALL = new Map<string, LastCall>()

export type PlanEnv = {
  /** Optional: the model id, so it can be changed without a rebuild. */
  CLAUDE_MODEL?: string
  /** Optional: the key. When absent the route answers "not_configured". */
  ANTHROPIC_API_KEY?: string
}

export type PlanResult =
  | { status: 200; suggestions: PlanSuggestion[] }
  | { status: 400 | 405 | 429 | 500 | 502 | 503; error: string; retryAfter?: number }

/** The guards, separated so they can be tested without a network call. */
export function checkPlanLimit(
  key: string,
  now = Date.now(),
): { ok: true } | { ok: false; reason: 'too_soon' | 'daily_limit'; retryAfter: number } {
  const record = LAST_CALL.get(key)
  if (!record || now - record.dayStart >= PLAN_DAY_MS) return { ok: true }
  if (now - record.at < PLAN_MIN_INTERVAL_MS) {
    return {
      ok: false,
      reason: 'too_soon',
      retryAfter: Math.ceil((PLAN_MIN_INTERVAL_MS - (now - record.at)) / 1000),
    }
  }
  if (record.used >= PLAN_DAILY_LIMIT) {
    return {
      ok: false,
      reason: 'daily_limit',
      retryAfter: Math.ceil((record.dayStart + PLAN_DAY_MS - now) / 1000),
    }
  }
  return { ok: true }
}

export function notePlanCall(key: string, now = Date.now()) {
  const record = LAST_CALL.get(key)
  if (!record || now - record.dayStart >= PLAN_DAY_MS) {
    LAST_CALL.set(key, { at: now, dayStart: now, used: 1 })
    return
  }
  record.at = now
  record.used += 1
}

/** Test seam: forget the counters between cases. */
export function resetPlanLimits() {
  LAST_CALL.clear()
}

function buildUserMessage(message: string, tasks: { text: string; day: string | null }[], today: string) {
  const lines = tasks.length
    ? tasks.map((task) => `- ${task.text} (${task.day ?? 'ingen dag'})`).join('\n')
    : '(listan är tom)'
  return [
    `Dagens datum: ${today}`,
    '',
    'Användarens nuvarande uppgifter:',
    lines,
    '',
    'Användarens meddelande:',
    message.slice(0, MAX_MESSAGE_LENGTH),
  ].join('\n')
}

/**
 * Ask Claude for a plan. `env.ANTHROPIC_API_KEY` is the only secret; absent or
 * empty means the feature is off, and the panel says so without pretending.
 */
export async function planRoute(
  body: unknown,
  env: PlanEnv,
  options: { clientKey: string; today: string; fetchImpl?: typeof fetch; now?: number },
): Promise<PlanResult> {
  const request = cleanPlanRequest(body)
  if (!request) return { status: 400, error: 'invalid_request' }

  const key = env.ANTHROPIC_API_KEY?.trim()
  if (!key) return { status: 503, error: 'not_configured' }

  const limit = checkPlanLimit(options.clientKey, options.now)
  if (!limit.ok) return { status: 429, error: limit.reason, retryAfter: limit.retryAfter }

  const model = env.CLAUDE_MODEL?.trim() || MODEL_FALLBACK
  const doFetch = options.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)

  /* Count the call before sending: a request that times out still costs. */
  notePlanCall(options.clientKey, options.now)

  try {
    const response = await doFetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model,
        max_tokens: MAX_TOKENS,
        temperature: 0.4,
        system: PLAN_SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: buildUserMessage(
              request.message,
              request.tasks,
              request.today || options.today,
            ),
          },
        ],
      }),
      signal: controller.signal,
    })

    if (response.status === 401 || response.status === 403) {
      return { status: 503, error: 'bad_key' }
    }
    if (response.status === 429) {
      return { status: 429, error: 'upstream_busy', retryAfter: 60 }
    }
    if (!response.ok) {
      return { status: 502, error: 'upstream_error' }
    }

    const data = (await response.json()) as {
      content?: { type?: string; text?: string }[]
    }
    const text = (data.content ?? [])
      .filter((part) => part.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text as string)
      .join('\n')

    const suggestions = parsePlanReply(text)
    if (suggestions.length === 0) return { status: 502, error: 'unreadable_reply' }
    return { status: 200, suggestions }
  } catch {
    return { status: 502, error: 'upstream_error' }
  } finally {
    clearTimeout(timer)
  }
}
