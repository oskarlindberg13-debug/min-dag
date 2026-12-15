import { useClock } from '../hooks/useClock'
import { nowLine, nowLineText } from '../lib/events'
import type { SyncEvent } from '../lib/merge'

type Props = {
  events: SyncEvent[]
  todayKey: string
}

/**
 * The "Nu" line: what is happening right now, what comes next, and how much is
 * left of the day. It keeps its own clock so only this line is redrawn every
 * minute, not the month grid beside it.
 */
export function NowStrip({ events, todayKey }: Props) {
  const now = useClock()
  const minutes = now.getHours() * 60 + now.getMinutes()
  const line = nowLine(events, todayKey, minutes)

  return (
    <p className="cal__now">
      <span className="cal__now-dot" aria-hidden="true" />
      <span>{nowLineText(line, minutes)}</span>
    </p>
  )
}
