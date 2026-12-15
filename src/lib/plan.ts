/**
 * The shared shape of an AI plan request and its answer.
 *
 * The Worker asks the model for JSON, and this module decides what a valid
 * answer is. Both sides use it, so a reply that reaches the browser is already
 * known to be sane: a list of short suggestions with a real day or none.
 */
import { isValidDayKey } from './days'

export type PlanTaskInput = { text: string; day: string | null }

export type PlanRequest = {
  /** What the user typed in the panel. Nothing else from the page. */
  message: string
  /** Only the task texts and days, never codes, PINs or the calendar link. */
  tasks: PlanTaskInput[]
  /** The user's own date key. The Worker's clock is UTC, this is not. */
  today: string
}

export type PlanSuggestion = {
  title: string
  /** A real date key, or null for "no particular day". */
  day: string | null
  /** One short sentence on why this is worth doing. */
  reason: string
}

export const MAX_MESSAGE_LENGTH = 1000
export const MAX_SUGGESTIONS = 8
export const MAX_TITLE_LENGTH = 160
export const MAX_REASON_LENGTH = 200

/**
 * Validate a request body from the browser. Returns null for anything the
 * route must refuse, so a malformed call never reaches the model (and never
 * costs money).
 */
export function cleanPlanRequest(value: unknown): PlanRequest | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as { message?: unknown; tasks?: unknown; today?: unknown }

  if (typeof candidate.message !== 'string') return null
  const message = candidate.message.trim().replace(/\s+/g, ' ')
  if (!message || message.length > MAX_MESSAGE_LENGTH) return null

  const today = typeof candidate.today === 'string' && isValidDayKey(candidate.today) ? candidate.today : null

  if (!Array.isArray(candidate.tasks) || candidate.tasks.length > 500) return null
  const tasks: PlanTaskInput[] = []
  for (const raw of candidate.tasks) {
    if (!raw || typeof raw !== 'object') continue
    const task = raw as { text?: unknown; day?: unknown }
    if (typeof task.text !== 'string' || !task.text.trim()) continue
    tasks.push({
      text: task.text.trim().slice(0, 280),
      // A day the app cannot understand is sent as "no day" rather than
      // dropped, so the model still sees that the task exists.
      day: typeof task.day === 'string' && isValidDayKey(task.day) ? task.day : null,
    })
  }

  return { message, tasks, today: today ?? '' }
}

/** Strip a Markdown code fence, which models add even when told not to. */
function unwrapFence(raw: string): string {
  const trimmed = raw.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
  return fenced ? fenced[1].trim() : trimmed
}

/**
 * Turn the model's answer into suggestions.
 *
 * Models sometimes wrap the JSON in prose or a fence, use a string "null" for
 * a missing day, or return a single object instead of a list. All of that is
 * normalised here instead of failing the whole answer. Anything that is not a
 * usable suggestion is dropped; an empty list means "nothing to offer", which
 * the panel shows as such rather than as an error.
 */
export function parsePlanReply(raw: string): PlanSuggestion[] {
  const text = unwrapFence(raw)

  /* Take the outermost array or object in the text, so a leading sentence
     cannot hide the JSON. */
  const start = text.search(/[[{]/)
  if (start === -1) return []
  const end = Math.max(text.lastIndexOf(']'), text.lastIndexOf('}'))
  if (end < start) return []

  let parsed: unknown
  try {
    parsed = JSON.parse(text.slice(start, end + 1))
  } catch {
    return []
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { suggestions?: unknown }).suggestions)
      ? ((parsed as { suggestions: unknown[] }).suggestions)
      : [parsed]

  const suggestions: PlanSuggestion[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const entry = item as { title?: unknown; text?: unknown; day?: unknown; reason?: unknown; why?: unknown }
    const rawTitle = typeof entry.title === 'string' ? entry.title : typeof entry.text === 'string' ? entry.text : ''
    const title = rawTitle.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE_LENGTH)
    if (!title) continue

    /* "null", "ingen dag" and an empty string all mean the undated pile. */
    const rawDay = typeof entry.day === 'string' ? entry.day.trim() : null
    const day = rawDay && isValidDayKey(rawDay) ? rawDay : null

    const rawReason = typeof entry.reason === 'string' ? entry.reason : typeof entry.why === 'string' ? entry.why : ''
    const reason = rawReason.trim().replace(/\s+/g, ' ').slice(0, MAX_REASON_LENGTH)

    suggestions.push({ title, day, reason })
    if (suggestions.length >= MAX_SUGGESTIONS) break
  }
  return suggestions
}

/** The instruction the Worker sends ahead of the user's message. */
export const PLAN_SYSTEM_PROMPT = `Du är en lugn och praktisk planerare inuti en svensk att-göra-app.

Användaren beskriver vad den vill planera. Du får också deras nuvarande uppgifter
med text och datum (ÅÅÅÅ-MM-DD, eller null för "ingen dag"). Dagens datum finns i
meddelandet.

Svara ENDAST med JSON, utan kodstaket och utan text före eller efter, i formen:
[{"title": "...", "day": "ÅÅÅÅ-MM-DD" eller null, "reason": "..."}]

Regler:
- Ge 3 till 6 förslag. Färre är bättre än utfyllnad.
- "title" är en kort uppgift på svenska, högst 80 tecken, börjar med verb.
- "day" är en riktig framtida dag om användaren nämner en dag eller vecka,
  annars null. Hitta aldrig på ett datum som inte sagts.
- "reason" är en kort motivering på svenska, högst 120 tecken.
- Föreslå inte uppgifter som redan finns i listan.
- Dela inte upp en befintlig uppgift om användaren inte ber om det.
- Om underlaget är för tunt: ge ett enda förslag som är en fråga tillbaka,
  till exempel "Vad vill du hinna den här veckan?".
- Hitta aldrig på att du läst användarens kalender. Du ser bara uppgifterna
  ovan och det användaren skriver.`
