/**
 * Checks the calendar maths without a browser.
 * Run: bun src/lib/events.test.ts
 */
import {
  clockLabel,
  countInMonth,
  countInWeek,
  durationLabel,
  eventCountLabel,
  eventCoversDay,
  eventTint,
  eventTintFor,
  EVENT_TINT_COUNT,
  hourLabel,
  hourRows,
  minutesOf,
  isClockTime,
  isMultiDayEvent,
  isPastOn,
  nowLine,
  nowLineText,
  occursOn,
  placeSpan,
  sortedDayEvents,
  dayTitle,
  weekRangeLabel,
  startHour,
  stepTime,
  taskCountLabel,
  dayHeading,
  dayInMonth,
  completeTime,
  eventSpan,
  eventsForDay,
  formatTimeTyping,
  longDayLabel,
  monthGrid,
  monthLabel,
  monthOf,
  monthStart,
  shiftMonth,
  timeLabel,
  weekLoad,
  weekdayHeaders,
  wholeDayEvents,
} from './events'
import type { SyncEvent } from './merge'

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

function event(id: string, day: string, time: string | null, title = id): SyncEvent {
  return { id, title, day, time, endTime: null, note: '', updatedAt: 1 }
}

/* ---------- months ---------- */
check('a day gives its month', monthOf('2026-12-03') === '2026-12', monthOf('2026-12-03'))
check('a month starts on the first', monthStart('2026-12') === '2026-12-01')
check('the month label is capitalised', monthLabel('2026-12') === 'December 2026', monthLabel('2026-12'))
check('a one-digit month is labelled too', monthLabel('2027-01') === 'Januari 2027', monthLabel('2027-01'))

check('next month rolls the year', shiftMonth('2026-12', 1) === '2027-01', shiftMonth('2026-12', 1))
check('previous month rolls the year back', shiftMonth('2027-01', -1) === '2026-12', shiftMonth('2027-01', -1))
check('twelve months forward is a year', shiftMonth('2026-03', 12) === '2027-03', shiftMonth('2026-03', 12))
check('a month in the middle is unchanged', shiftMonth('2026-12', 0) === '2026-12')

/* ---------- the grid ---------- */
const december = monthGrid('2026-12', '2026-12-03')
check('the grid is whole weeks', december.length % 7 === 0, String(december.length))
check('the grid is never more than six weeks', december.length <= 42, String(december.length))
check('it starts on a Sunday', december[0].key === '2026-11-29', december[0].key)
check('the first of December is in the month', december.find((cell) => cell.key === '2026-12-01')?.inMonth === true)
check('the borrowed days are marked out of month', december[0].inMonth === false)
check('today is marked', december.filter((cell) => cell.isToday).length === 1, String(december.filter((c) => c.isToday).length))
check('the last of December is present', december.some((cell) => cell.key === '2026-12-31'))

/* A month that starts on a Monday and has 28 days needs exactly four weeks. */
const february = monthGrid('2027-02', '2027-02-10')
check('February 2027 needs five Sunday weeks', february.length === 35, String(february.length))
check('and starts on the Sunday before Monday the first', february[0].key === '2027-01-31', february[0].key)

/* A 31-day month starting on a Sunday needs six rows. */
const august = monthGrid('2026-08', '2026-08-01')
check('a long month gets six rows when needed', august.length === 42, String(august.length))
check('August 2026 starts on the Sunday before', august[0].key === '2026-07-26', august[0].key)

check('all seven weekday headers are there', weekdayHeaders().length === 7)
check('the week starts on Sunday', weekdayHeaders()[0] === 'sön', weekdayHeaders().join(' '))
check('and ends on Saturday', weekdayHeaders()[6] === 'lör')
check('the day title says weekday, date, month and year', dayTitle('2026-12-15') === 'tis 15 december 2026', dayTitle('2026-12-15'))
check('a week inside one month names the month', weekRangeLabel('2026-12-13') === 'December 2026', weekRangeLabel('2026-12-13'))
check('a week across months is a range', weekRangeLabel('2026-12-27') === 'Dec – Jan 2027', weekRangeLabel('2026-12-27'))

/* ---------- labels ---------- */
check('a long day label reads well', longDayLabel('2026-12-03') === 'torsdag 3 december', longDayLabel('2026-12-03'))
check('today is named', dayHeading('2026-12-03', '2026-12-03').startsWith('Idag'), dayHeading('2026-12-03', '2026-12-03'))
check('tomorrow is named', dayHeading('2026-12-04', '2026-12-03').startsWith('Imorgon'), dayHeading('2026-12-04', '2026-12-03'))
check('a distant day keeps its date', dayHeading('2027-01-20', '2026-12-03') === 'onsdag 20 januari', dayHeading('2027-01-20', '2026-12-03'))
check('a time reads as a clock', timeLabel('14:30') === '14:30')
check('no time means the whole day', timeLabel(null) === 'Hela dagen')
check(
  'start and end read as a range',
  timeLabel('18:45', '19:30') === '18:45–19:30',
  timeLabel('18:45', '19:30'),
)
check('a start without an end is just the clock', timeLabel('18:45', null) === '18:45')
check('an end without a start stays whole-day', timeLabel(null, '19:30') === 'Hela dagen')

/* ---------- events of a day ---------- */
const day = [
  event('c', '2026-12-03', '14:30'),
  event('a', '2026-12-03', null),
  event('b', '2026-12-03', '09:00'),
  event('other', '2026-12-04', '10:00'),
]
const sorted = eventsForDay(day, '2026-12-03')
check('only the day asked for is returned', sorted.length === 3, String(sorted.length))
check('the whole-day event comes first', sorted[0].id === 'a', sorted[0].id)
check('then the earliest time', sorted[1].id === 'b', sorted[1].id)
check('then the later time', sorted[2].id === 'c', sorted[2].id)
check('a day without events is empty', eventsForDay(day, '2026-12-10').length === 0)

check('a month counts its events', countInMonth(day, '2026-12') === 4, String(countInMonth(day, '2026-12')))
check('another month counts none', countInMonth(day, '2027-01') === 0)

check('a day in a month is built correctly', dayInMonth('2026-12', 3) === '2026-12-03', dayInMonth('2026-12', 3))
check('a one-digit day is padded', dayInMonth('2026-12', 9) === '2026-12-09')

/* ---------- the timeline ---------- */
check('the day is drawn from 00', hourRows()[0] === 0, String(hourRows()[0]))
check('the last row is 23', hourRows()[hourRows().length - 1] === 23, String(hourRows()[hourRows().length - 1]))
check('there are twenty-four rows', hourRows().length === 24, String(hourRows().length))
check('an hour is padded', hourLabel(0) === '00' && hourLabel(23) === '23')

check('a timed event knows its hour', startHour(event('x', '2026-12-03', '14:30')) === 14)
check('a whole-day event has no hour', startHour(event('y', '2026-12-03', null)) === null)

const morning = [
  event('a', '2026-12-03', '09:10'),
  event('b', '2026-12-03', '09:40'),
  event('c', '2026-12-03', '11:00'),
  event('d', '2026-12-03', null),
]
const blocks = placeSpan(morning)
check('every timed event in the grid becomes a block', blocks.length === 3, String(blocks.length))
check('an event without an end runs half an hour', blocks[0].span === 30, String(blocks[0].span))
check(
  'a block starts at its minute from midnight',
  blocks[0].offset === 9 * 60 + 10,
  String(blocks[0].offset),
)
check('events that follow each other keep lane 0', blocks.every((block) => block.column === 0))
check('a whole-day event has no block', blocks.every((block) => block.event.id !== 'd'))

const ranged = [
  { ...event('p', '2026-12-03', '17:00'), endTime: '19:00' },
  { ...event('q', '2026-12-03', '17:30'), endTime: '18:30' },
]
const rangedBlocks = placeSpan(ranged)
check('a range covers all its hours', rangedBlocks[0].span === 120, String(rangedBlocks[0].span))
check(
  'the range starts at 17:00 from midnight',
  rangedBlocks[0].offset === 17 * 60,
  String(rangedBlocks[0].offset),
)
check(
  'overlapping events cascade instead of splitting evenly',
  rangedBlocks[0].column === 0 && rangedBlocks[1].column === 1,
  `${rangedBlocks[0].column}/${rangedBlocks[1].column}`,
)
check(
  'the two ends read from the clock',
  eventSpan(ranged[0])?.end === 19 * 60,
  String(eventSpan(ranged[0])?.end),
)

const cascade = placeSpan([
  { ...event('x', '2026-12-03', '09:00'), endTime: '10:00' },
  { ...event('y', '2026-12-03', '09:00'), endTime: '11:00' },
  { ...event('z', '2026-12-03', '09:15'), endTime: '09:45' },
])
check('longest first gets the base lane', cascade[0].event.id === 'y' && cascade[0].column === 0)
check('an earlier start beats a shorter block', cascade[1].event.id === 'x' && cascade[1].column === 1)
check('the third overlap gets the third lane', cascade[2].event.id === 'z' && cascade[2].column === 2)

const overrun = placeSpan([{ ...event('o', '2026-12-03', '21:30'), endTime: '23:00' }])
check('the whole day is in the grid', overrun[0].offset === 21 * 60 + 30 && overrun[0].span === 90)
check(
  'early and late events both get blocks now',
  placeSpan([event('e', '2026-12-03', '05:30'), event('l', '2026-12-03', '23:15')]).length === 2,
)
check(
  'an end before the start runs half an hour',
  placeSpan([{ ...event('r2', '2026-12-03', '10:00'), endTime: '09:00' }])[0].span === 30,
)

check('whole-day events are separate', wholeDayEvents(morning).length === 1)
check('and keep their order', wholeDayEvents(morning)[0].id === 'd')

/* ---------- multi-day and all-day ---------- */
const multi = { ...event('m', '2026-12-22', null, 'Workshop'), endDay: '2026-12-24' }
check('a later endDay makes it multi-day', isMultiDayEvent(multi))
check('it covers its first day', eventCoversDay(multi, '2026-12-22'))
check('it covers a middle day', eventCoversDay(multi, '2026-12-23'))
check('it covers its last day', eventCoversDay(multi, '2026-12-24'))
check('it does not cover the day after', !eventCoversDay(multi, '2026-12-25'))
check('it does not cover the day before', !eventCoversDay(multi, '2026-12-21'))
const sortedMulti = sortedDayEvents(
  [
    event('t', '2026-12-22', '10:00'),
    multi,
    event('w', '2026-12-22', null),
  ],
  '2026-12-22',
)
check('a multi-day event sorts before whole-day and timed', sortedMulti[0].id === 'm')
check('whole-day sorts before timed', sortedMulti[1].id === 'w' && sortedMulti[2].id === 't')
check('a multi-day event is listed on each day', eventsForDay([multi], '2026-12-23').length === 1)
check(
  'wholeDayEvents now includes multi-day events',
  wholeDayEvents([multi, event('w', '2026-12-22', null)]).length === 2,
)
const repeatMulti = { ...multi, repeat: { kind: 'weekly' as const, weekday: 2 } }
check('a repeating multi-day event covers its next span', eventCoversDay(repeatMulti, '2026-12-30'))
check('and not a day between spans', !eventCoversDay(repeatMulti, '2026-12-26'))

/* ---------- categories and the past ---------- */
const colored = { ...event('c', '2026-12-03', '09:00'), color: 'holiday' as const }
check('a chosen category picks its tint', eventTintFor(colored) === 4, String(eventTintFor(colored)))
check('an older event keeps its hash colour', eventTintFor(event('c', '2026-12-03', '09:00')) === eventTint('c'))
check('an event earlier today is past', isPastOn(event('p1', '2026-12-03', '09:00'), '2026-12-03', '2026-12-03', 10 * 60))
check('an event later today is not past', !isPastOn(event('p2', '2026-12-03', '11:00'), '2026-12-03', '2026-12-03', 10 * 60))
check('a whole-day event today stays current all day', !isPastOn(event('p3', '2026-12-03', null), '2026-12-03', '2026-12-03', 1439))
check('a multi-day event ending today is not past yet', !isPastOn({ ...event('p3b', '2026-12-01', null), endDay: '2026-12-03' }, '2026-12-03', '2026-12-03', 1439))
check('a multi-day event that ended yesterday is past', isPastOn({ ...event('p3c', '2026-12-01', null), endDay: '2026-12-02' }, '2026-12-02', '2026-12-03', 1))
check('yesterday is past', isPastOn(event('p4', '2026-12-02', '11:00'), '2026-12-02', '2026-12-03', 1))
check('tomorrow is never past', !isPastOn(event('p5', '2026-12-04', '09:00'), '2026-12-04', '2026-12-03', 1439))

check(
  'a week counts its events',
  countInWeek(
    [
      event('w', '2026-12-07', '10:00'),
      event('x', '2026-12-13', '10:00'),
      event('y', '2026-12-14', '10:00'),
      event('z', '2026-12-06', '10:00'),
    ],
    '2026-12-07',
  ) === 2,
)

/* ---------- typing a time ---------- */
check('a real clock time is accepted', isClockTime('14:30') && isClockTime('00:00') && isClockTime('23:59'))
check('an impossible hour is refused', !isClockTime('24:00') && !isClockTime('99:99'))
check('an impossible minute is refused', !isClockTime('12:60'))
check('a half-typed time is not a time', !isClockTime('14:3') && !isClockTime(''))

check('digits are formatted while typing', formatTimeTyping('1430') === '14:30', formatTimeTyping('1430'))
check('a short start stays short', formatTimeTyping('14') === '14', formatTimeTyping('14'))
check('a colon typed by hand is kept', formatTimeTyping('14:30') === '14:30', formatTimeTyping('14:30'))
check('letters and spaces are dropped', formatTimeTyping('1a4:3 0') === '14:30', formatTimeTyping('1a4:3 0'))
check('a fifth digit is ignored', formatTimeTyping('143099') === '14:30', formatTimeTyping('143099'))
check('a one-digit hour gets its colon in the right place', formatTimeTyping('930') === '9:30', formatTimeTyping('930'))

check('a lone digit becomes an hour', completeTime('9') === '09:00', completeTime('9'))
check('three digits become minutes', completeTime('143') === '14:03', completeTime('143'))
check('a one-digit hour and two minutes work too', completeTime('930') === '09:30', completeTime('930'))
check('a typed colon is the same as digits', completeTime('9:30') === '09:30', completeTime('9:30'))
check('four digits are a full time', completeTime('1430') === '14:30', completeTime('1430'))
check('an empty field stays empty', completeTime('') === '')
check('an impossible time is kept for the error', completeTime('9999') === '9999', completeTime('9999'))

check('a quarter later is a quarter later', stepTime('14:30', 15) === '14:45', stepTime('14:30', 15))
check('a step goes back over the hour', stepTime('14:10', -15) === '13:55', stepTime('14:10', -15))
check('a step wraps over midnight', stepTime('23:50', 15) === '00:05', stepTime('23:50', 15))
check('an empty field has nothing to step', stepTime('', 15) === '')

/* ---------- the now line ---------- */
check('minutes come from the clock', minutesOf('14:30') === 870, String(minutesOf('14:30')))
check('no time gives no minutes', minutesOf(null) === null)
check('a clock label is padded', clockLabel(870) === '14:30', clockLabel(870))
check('midnight is 00:00', clockLabel(0) === '00:00', clockLabel(0))
check('a short wait reads in minutes', durationLabel(45) === '45 min', durationLabel(45))
check('an hour and a bit reads in hours', durationLabel(65) === '1 tim 5 min', durationLabel(65))
check('a whole hour has no minutes', durationLabel(120) === '2 tim', durationLabel(120))

const today = [
  { ...event('a', '2026-12-03', '14:00'), endTime: '15:00' },
  { ...event('b', '2026-12-03', '17:00'), title: 'Handla' },
  event('c', '2026-12-03', null),
]
const atHalfPastTwo = nowLine(today, '2026-12-03', 14 * 60 + 30)
check('the running event is found', atHalfPastTwo.current?.event.id === 'a')
check(
  'and its remaining minutes are counted',
  atHalfPastTwo.current?.minutesLeft === 30,
  String(atHalfPastTwo.current?.minutesLeft),
)
check('the next event is the later one', atHalfPastTwo.next?.id === 'b')
check('the rest of the day is counted', atHalfPastTwo.remaining === 1, String(atHalfPastTwo.remaining))

const atFour = nowLine(today, '2026-12-03', 16 * 60)
check('between events there is nothing running', atFour.current === null)
check('but the next one is named', atFour.next?.id === 'b')
check('the text names the next event', nowLineText(atFour, 960).includes('nästa Handla 17:00'), nowLineText(atFour, 960))
check(
  'the text names the running event',
  nowLineText(atHalfPastTwo, 14 * 60 + 30).startsWith('Nu 14:30 · a till 15:00'),
  nowLineText(atHalfPastTwo, 14 * 60 + 30),
)
check('the rest of the day is in the text', nowLineText(atHalfPastTwo, 14 * 60 + 30).includes('1 kvar i dag'))

/* An event with only a start time counts as running for a short while. */
const openEnded = [{ ...event('x', '2026-12-03', '14:00'), title: 'Möte' }]
check(
  'an event without an end runs a while',
  nowLine(openEnded, '2026-12-03', 14 * 60 + 10).current?.event.id === 'x',
)
check('and stops after that', nowLine(openEnded, '2026-12-03', 14 * 60 + 40).current === null)
check(
  'nothing left reads as an empty day',
  nowLineText(nowLine([], '2026-12-03', 600), 600).includes('inget mer i dag'),
  nowLineText(nowLine([], '2026-12-03', 600), 600),
)
check('a whole-day event is not on the clock', nowLine([event('d', '2026-12-03', null)], '2026-12-03', 600).next === null)

/* ---------- the week's load ---------- */
const load = weekLoad(
  [
    event('w', '2026-12-07', '10:00'),
    event('x', '2026-12-13', '10:00'),
    event('y', '2026-12-14', '10:00'),
  ],
  [
    { day: '2026-12-07', done: false },
    { day: '2026-12-08', done: true },
    { day: '2026-12-14', done: false },
    { day: null, done: false },
  ],
  '2026-12-07',
)
check('the week counts its events', load.events === 2, String(load.events))
check('and only its open tasks', load.openTasks === 1, String(load.openTasks))
check(
  'a count of none reads as words',
  eventCountLabel(0) === 'inga händelser' && taskCountLabel(0) === 'inga uppgifter kvar',
)
check(
  'one of each is singular',
  eventCountLabel(1) === '1 händelse' && taskCountLabel(1) === '1 uppgift kvar',
)
check(
  'several are plural',
  eventCountLabel(4) === '4 händelser' && taskCountLabel(4) === '4 uppgifter kvar',
)

/* ---------- repeating events ---------- */
const dailyEvent = { ...event('r', '2026-12-03', '09:00'), repeat: { kind: 'daily' as const } }
check('a daily event happens on its first day', occursOn(dailyEvent, '2026-12-03'))
check('and on the days after it', occursOn(dailyEvent, '2026-12-09'))
check('but not before the series started', !occursOn(dailyEvent, '2026-12-02'))
check('a one-off happens on its own day only', occursOn(event('o', '2026-12-03', '09:00'), '2026-12-03'))
check('and nowhere else', !occursOn(event('o', '2026-12-03', '09:00'), '2026-12-04'))

const weekdayEvent = {
  ...event('w3', '2026-12-04', '08:00'),
  repeat: { kind: 'weekdays' as const },
}
check('a weekday event skips the weekend', !occursOn(weekdayEvent, '2026-12-05'))
check('and returns on Monday', occursOn(weekdayEvent, '2026-12-07'))

const weeklyEvent = {
  ...event('w2', '2026-12-07', '08:00'),
  repeat: { kind: 'weekly' as const, weekday: 1 },
}
check('a weekly event comes back on its weekday', occursOn(weeklyEvent, '2026-12-14'))
check('and not on another day', !occursOn(weeklyEvent, '2026-12-15'))

check(
  'a repeating event is listed on every matching day',
  eventsForDay([dailyEvent], '2026-12-09').length === 1,
)
check(
  'a week counts each occurrence, not each row',
  countInWeek([dailyEvent], '2026-12-07') === 7,
  String(countInWeek([dailyEvent], '2026-12-07')),
)
check(
  'a month counts each occurrence too',
  countInMonth([dailyEvent], '2026-12') === 29,
  String(countInMonth([dailyEvent], '2026-12')),
)

/* ---------- event tints ---------- */
const tintIds = ['a', 'b', 'c', 'e1', 'event-171', 'x9', 'Lunch med Sara', '']
check(
  'every event id gives a tint inside the palette',
  tintIds.every((id) => {
    const tint = eventTint(id)
    return Number.isInteger(tint) && tint >= 0 && tint < EVENT_TINT_COUNT
  }),
)
check('the same id gives the same tint every time', eventTint('event-171') === eventTint('event-171'))
check(
  'the palette is used, not just one colour',
  new Set(tintIds.map(eventTint)).size > 1,
  String(new Set(tintIds.map(eventTint)).size),
)

console.log()
console.log(`passed: ${passed}   failed: ${failed}`)
process.exit(failed === 0 ? 0 : 1)
