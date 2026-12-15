import { formatDate, getGreeting, isoWeek } from '../lib/time'
import type { Account } from '../hooks/useAccount'
import type { Theme } from '../hooks/useTheme'
import { usePwa } from '../hooks/usePwa'
import { askForAccount } from '../lib/dock'
import { UserIcon } from './Icons'
import { SegmentedControl } from './SegmentedControl'

type Props = {
  now: Date
  theme: Theme
  onSetTheme: (theme: Theme) => void
  /** Focus mode hides the other panels, so only the list is left. */
  focus: boolean
  onToggleFocus: () => void
  /** The page shows the day, or the vision board. */
  view: 'day' | 'board'
  onSetView: (view: 'day' | 'board') => void
  /** The account behind the chip in the header. */
  account: Account
}

/* Three modes in one switch, so the header keeps one row of controls:
   the day as it is, the day in focus, and the board. */
const MODES = [
  { value: 'day', label: 'Idag' },
  { value: 'focus', label: 'Fokus' },
  { value: 'board', label: 'Tavla' },
] as const
type Mode = (typeof MODES)[number]['value']

const THEMES = [
  { value: 'light', label: 'Ljust' },
  { value: 'dark', label: 'Mörkt' },
] as const

export function Header({
  now,
  theme,
  onSetTheme,
  focus,
  onToggleFocus,
  view,
  onSetView,
  account,
}: Props) {
  const { online } = usePwa()
  const greeting = getGreeting(now.getHours())
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const mode: Mode = view === 'board' ? 'board' : focus ? 'focus' : 'day'
  const initial = account.user?.email.trim().charAt(0).toUpperCase() ?? ''

  /* The switch is a radio group, so choosing the mode already chosen does
     nothing — like the template. */
  function chooseMode(next: Mode) {
    if (next === mode) return
    if (next === 'board') {
      onSetView('board')
      return
    }
    if (view === 'board') onSetView('day')
    if (next === 'focus' ? !focus : focus) onToggleFocus()
  }

  return (
    <header className="masthead">
      <div className="masthead__top">
        <div className="masthead__brand">
          <p className="wordmark">
            <span className="wordmark__dot" aria-hidden="true" />
            Min dag
          </p>
          {!online && (
            <span className="offline-pill" role="status">
              <span className="offline-pill__dot" aria-hidden="true" />
              Offline
            </span>
          )}
          {/* The account sits at the bottom of the page, and a page is long.
              This chip opens the same panel from the top. */}
          <button
            type="button"
            className="account-chip"
            data-guest={account.user ? undefined : 'true'}
            onClick={askForAccount}
            aria-label={
              account.user ? `Öppna kontot. Inloggad som ${account.user.email}` : 'Öppna kontot'
            }
            title="Konto"
          >
            <span className="account-chip__avatar" aria-hidden="true">
              {initial || <UserIcon size={17} />}
            </span>
          </button>
        </div>

        <div className="masthead__tools">
          <SegmentedControl<Theme>
            className="theme-switch"
            label="Färgläge"
            options={THEMES}
            value={theme}
            onValueChange={onSetTheme}
          />
          <SegmentedControl<Mode>
            className="view-tabs"
            label="Vy"
            options={MODES}
            value={mode}
            onValueChange={chooseMode}
          />
        </div>
      </div>

      <div className="masthead__main">
        <div className="greeting">
          <h1 className="greeting__title">
            {greeting.title}
            <span className="greeting__mark" aria-hidden="true" />
          </h1>
          <p className="greeting__note">{greeting.note}</p>
        </div>

        <div className="clock" role="timer" aria-label={`Klockan är ${time}`}>
          <time className="clock__time" dateTime={now.toISOString()}>
            {time}
          </time>
        </div>
      </div>

      <div className="dateline">
        <span className="dateline__date">{formatDate(now)}</span>
        <span className="dateline__rule" aria-hidden="true" />
        <span className="dateline__week">Vecka {isoWeek(now)}</span>
      </div>
    </header>
  )
}
