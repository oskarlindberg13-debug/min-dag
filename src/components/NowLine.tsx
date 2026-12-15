import { useClock } from '../hooks/useClock'

type Props = {
  /** True when this column is today. */
  show: boolean
}

/**
 * A thin line at the current time, drawn inside today's day column only, the
 * way the reference calendar marks "now". It keeps its own clock, so the grid
 * and the events are not redrawn every minute.
 *
 * Decorative on purpose: the Now strip above the calendar already says the
 * same thing in words, so a screen reader must not hear it twice.
 */
export function NowLine({ show }: Props) {
  const now = useClock()
  if (!show) return null
  const minutes = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60
  const hours = minutes / 60

  return (
    <div
      className="tl__now"
      aria-hidden="true"
      style={{ '--now-hours': hours.toFixed(3) } as React.CSSProperties}
    >
      <span className="tl__now-dot" />
      <span className="tl__now-line" />
    </div>
  )
}
