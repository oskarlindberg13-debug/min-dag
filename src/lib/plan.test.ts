/**
 * Checks the planner without a browser or an API key.
 *
 * Run: bun src/lib/plan.test.ts
 *
 * The model is never called: a fake `fetch` stands in for Anthropic, so the
 * whole route — guards, prompt, reply parsing, error codes — is exercised
 * offline and for free.
 */
import {
  MAX_MESSAGE_LENGTH,
  cleanPlanRequest,
  parsePlanReply,
} from './plan'
import {
  PLAN_DAILY_LIMIT as DAILY,
  checkPlanLimit,
  notePlanCall,
  planRoute,
  resetPlanLimits,
} from '../../worker/plan'

let passed = 0
let failed = 0

function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  PASS  ${name}${detail ? ` (${detail})` : ''}`)
  } else {
    failed += 1
    console.log(`  FAIL  ${name}${detail ? ` (${detail})` : ''}`)
  }
}

/* ---------- request validation ---------- */

check(
  'a plain request is accepted',
  cleanPlanRequest({ message: 'planera min vecka', tasks: [], today: '2026-12-03' })?.message ===
    'planera min vecka',
)
check(
  'whitespace is collapsed',
  cleanPlanRequest({ message: '  planera   min  vecka ', tasks: [] })?.message === 'planera min vecka',
)
check('an empty message is refused', cleanPlanRequest({ message: '   ', tasks: [] }) === null)
check('a missing message is refused', cleanPlanRequest({ tasks: [] }) === null)
check('a non-string message is refused', cleanPlanRequest({ message: 42, tasks: [] }) === null)
check(
  'an overlong message is refused',
  cleanPlanRequest({ message: 'a'.repeat(MAX_MESSAGE_LENGTH + 1), tasks: [] }) === null,
)
check(
  'a task without text is skipped',
  cleanPlanRequest({ message: 'x', tasks: [{ text: '', day: null }, { text: 'Ring', day: null }] })
    ?.tasks.length === 1,
)
check(
  'a task text is capped at 280 characters',
  cleanPlanRequest({ message: 'x', tasks: [{ text: 'a'.repeat(400), day: null }] })?.tasks[0].text
    .length === 280,
)
check(
  'an impossible day becomes no day',
  cleanPlanRequest({ message: 'x', tasks: [{ text: 'a', day: '2026-02-31' }] })?.tasks[0].day === null,
)
check(
  'a real day is kept',
  cleanPlanRequest({ message: 'x', tasks: [{ text: 'a', day: '2026-12-09' }] })?.tasks[0].day ===
    '2026-12-09',
)
check(
  'the local date is kept',
  cleanPlanRequest({ message: 'x', tasks: [], today: '2026-12-09' })?.today === '2026-12-09',
)
check(
  'a bad local date becomes empty',
  cleanPlanRequest({ message: 'x', tasks: [], today: 'imorgon' })?.today === '',
)

/* ---------- reply parsing ---------- */

const ok = parsePlanReply('[{"title":"Ring mamma","day":"2026-12-04","reason":"Fredag är lugn"}]')
check('a plain JSON array is read', ok.length === 1 && ok[0].title === 'Ring mamma', ok[0]?.title)
check('a suggested day is kept', ok[0]?.day === '2026-12-04')
check('the reason is kept', ok[0]?.reason === 'Fredag är lugn')

check(
  'a fenced reply is read',
  parsePlanReply('```json\n[{"title":"A"}]\n```').length === 1,
)
check(
  'prose before the JSON is tolerated',
  parsePlanReply('Här är förslagen:\n[{"title":"A"}]').length === 1,
)
check(
  'an object with suggestions is read',
  parsePlanReply('{"suggestions":[{"title":"A"},{"title":"B"}]}').length === 2,
)
check(
  'a single object is read as one suggestion',
  parsePlanReply('{"title":"A"}').length === 1,
)
check(
  'the string "null" becomes no day',
  parsePlanReply('[{"title":"A","day":"null"}]')[0]?.day === null,
)
check(
  'an invented day is dropped',
  parsePlanReply('[{"title":"A","day":"2026-02-31"}]')[0]?.day === null,
)
check(
  '"why" is accepted as the reason',
  parsePlanReply('[{"title":"A","why":"för att"}]')[0]?.reason === 'för att',
)
check('"text" is accepted as the title', parsePlanReply('[{"text":"A"}]')[0]?.title === 'A')
check('an empty title is dropped', parsePlanReply('[{"title":"  "}]').length === 0)
check('garbage is not a suggestion', parsePlanReply('hej').length === 0)
check('broken JSON is not a suggestion', parsePlanReply('[{"title":').length === 0)
check('an empty array is empty', parsePlanReply('[]').length === 0)
check(
  'the list is capped at eight',
  parsePlanReply(JSON.stringify(Array.from({ length: 20 }, (_, index) => ({ title: `T${index}` }))))
    .length === 8,
)
check(
  'a long title is shortened',
  parsePlanReply(JSON.stringify([{ title: 'a'.repeat(400) }]))[0].title.length === 160,
)

/* ---------- the cost guards ---------- */

resetPlanLimits()
const t0 = Date.UTC(2026, 11, 3, 8, 0, 0)
check('the first call is allowed', checkPlanLimit('a', t0).ok)
notePlanCall('a', t0)
const soon = checkPlanLimit('a', t0 + 1000)
check('a second call within a minute is refused', !soon.ok && soon.reason === 'too_soon')
check('it says how long to wait', !soon.ok && soon.retryAfter === 59, String(!soon.ok && soon.retryAfter))
check('another client is not affected', checkPlanLimit('b', t0 + 1000).ok)
check('a call after a minute is allowed', checkPlanLimit('a', t0 + 61_000).ok)

resetPlanLimits()
notePlanCall('c', t0)
for (let index = 1; index < DAILY; index += 1) {
  notePlanCall('c', t0 + index * 61_000)
}
const over = checkPlanLimit('c', t0 + DAILY * 61_000)
check('the daily ceiling is enforced', !over.ok && over.reason === 'daily_limit', String(DAILY))
check('the ceiling resets the next day', checkPlanLimit('c', t0 + 24 * 60 * 60 * 1000 + 1).ok)

/* ---------- the route, with a fake model ---------- */

function fakeFetch(reply: unknown, status = 200) {
  return (async () =>
    new Response(JSON.stringify(reply), {
      status,
      headers: { 'content-type': 'application/json' },
    })) as unknown as typeof fetch
}

const body = { message: 'planera min vecka', tasks: [{ text: 'Handla', day: null }], today: '2026-12-03' }

resetPlanLimits()
const missingKey = await planRoute(body, {}, { clientKey: 'k1', today: '2026-12-03' })
check('no key means not configured, not a crash', missingKey.status === 503 && missingKey.error === 'not_configured')

const invalid = await planRoute({ message: '' }, { ANTHROPIC_API_KEY: 'k' }, { clientKey: 'k2', today: '2026-12-03' })
check('an invalid request is refused before any call', invalid.status === 400)

resetPlanLimits()
const good = await planRoute(
  body,
  { ANTHROPIC_API_KEY: 'k' },
  {
    clientKey: 'k3',
    today: '2026-12-03',
    fetchImpl: fakeFetch({
      content: [{ type: 'text', text: '[{"title":"Handla mat","day":"2026-12-04","reason":"Nu"}]' }],
    }),
  },
)
check('a good reply becomes suggestions', good.status === 200 && good.suggestions.length === 1)
check('the suggestion keeps its day', good.status === 200 && good.suggestions[0].day === '2026-12-04')

resetPlanLimits()
const oneMinute = await planRoute(body, { ANTHROPIC_API_KEY: 'k' }, { clientKey: 'k4', today: '2026-12-03', fetchImpl: fakeFetch({ content: [] }) })
const tooSoon = await planRoute(body, { ANTHROPIC_API_KEY: 'k' }, { clientKey: 'k4', today: '2026-12-03', fetchImpl: fakeFetch({ content: [] }) })
check('the second call in a minute is refused', tooSoon.status === 429 && tooSoon.error === 'too_soon')
check('the first call was actually attempted', oneMinute.status !== 503)

resetPlanLimits()
const unreadable = await planRoute(
  body,
  { ANTHROPIC_API_KEY: 'k' },
  { clientKey: 'k5', today: '2026-12-03', fetchImpl: fakeFetch({ content: [{ type: 'text', text: 'hej' }] }) },
)
check('an unreadable reply is an error, not an empty list', unreadable.status === 502 && unreadable.error === 'unreadable_reply')

resetPlanLimits()
const badKey = await planRoute(
  body,
  { ANTHROPIC_API_KEY: 'k' },
  { clientKey: 'k6', today: '2026-12-03', fetchImpl: fakeFetch({ error: 'x' }, 401) },
)
check('a rejected key is reported as bad_key', badKey.status === 503 && badKey.error === 'bad_key')

resetPlanLimits()
const busy = await planRoute(
  body,
  { ANTHROPIC_API_KEY: 'k' },
  { clientKey: 'k7', today: '2026-12-03', fetchImpl: fakeFetch({}, 429) },
)
check('an overloaded upstream is explained', busy.status === 429 && busy.error === 'upstream_busy')

resetPlanLimits()
const down = await planRoute(
  body,
  { ANTHROPIC_API_KEY: 'k' },
  { clientKey: 'k8', today: '2026-12-03', fetchImpl: fakeFetch({}, 500) },
)
check('an upstream failure is explained', down.status === 502 && down.error === 'upstream_error')

resetPlanLimits()
let sentBody = ''
const capture = (async (_url: string, init: RequestInit) => {
  sentBody = String(init.body)
  return new Response(JSON.stringify({ content: [{ type: 'text', text: '[{"title":"A"}]' }] }), { status: 200 })
}) as unknown as typeof fetch
await planRoute(
  { message: 'planera', tasks: [{ text: 'Hemligt? Nej', day: null }], today: '2026-12-09' },
  { ANTHROPIC_API_KEY: 'k' },
  { clientKey: 'k9', today: '2026-12-03', fetchImpl: capture },
)
const sent = JSON.parse(sentBody) as { system: string; messages: { content: string }[] }
check('the system prompt is sent', typeof sent.system === 'string' && sent.system.includes('JSON'))
check('the local date wins over the Worker clock', sent.messages[0].content.includes('2026-12-09'))
check('the task text is sent', sent.messages[0].content.includes('Hemligt? Nej'))
check('nothing else is sent', !sentBody.includes('syncCode') && !sentBody.includes('calendar'))

console.log(`\npassed: ${passed}   failed: ${failed}`)
if (failed > 0) process.exit(1)
