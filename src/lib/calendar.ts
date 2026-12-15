/**
 * Google Calendar gives you a full <iframe> snippet. Accept that snippet or a
 * bare URL and return only the src, so it is safe to put back into an iframe.
 * Only calendar.google.com is accepted, matching the check on the server.
 */
export function extractCalendarSrc(input: string): string | null {
  const value = input.trim()
  if (!value) return null

  let candidate = value
  const iframeMatch = value.match(/<iframe[^>]*\bsrc\s*=\s*["']([^"']+)["']/i)
  if (iframeMatch) candidate = iframeMatch[1]

  candidate = candidate.replace(/&amp;/g, '&').trim()
  if (!candidate) return null

  try {
    const url = new URL(candidate)
    const host = url.hostname.toLowerCase()
    if (url.protocol !== 'https:') return null
    if (host !== 'calendar.google.com' && !host.endsWith('.calendar.google.com')) return null
    return url.toString()
  } catch {
    return null
  }
}
