import { useEffect, useState } from 'react'

/**
 * True while the viewport matches the query.
 *
 * The week has two honest shapes: columns with hour rows on a wide screen, and
 * a day-by-day agenda on a phone, where seven columns would be far too narrow
 * to read. Both are the same data, so the panel picks the shape in one place
 * instead of the CSS trying to morph a grid into a list.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)

  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])

  return matches
}
