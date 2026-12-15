/**
 * Checks the timer state machine without a browser.
 * Run: bun src/lib/timer.test.ts
 */
import {
  createTimer,
  dismissTimer,
  durationFromParts,
  formatClock,
  pauseTimer,
  progressAt,
  remainingAt,
  resetTimer,
  resumeTimer,
  startTimer,
  tickTimer,
} from './timer'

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

const T0 = 1_700_000_000_000

console.log('== start and count down ==')
let timer = startTimer(createTimer(), 60_000, T0)
check('running after start', timer.phase === 'running')
check('full time left at start', remainingAt(timer, T0) === 60_000)
timer = tickTimer(timer, T0 + 15_000)
check('after 15 s, 45 s left', remainingAt(timer, T0 + 15_000) === 45_000)
check('ring shows 75%', Math.round(progressAt(timer, T0 + 15_000) * 100) === 75)

console.log('== pause freezes, resume continues ==')
let paused = pauseTimer(timer, T0 + 20_000)
check('paused', paused.phase === 'paused')
check('paused keeps 40 s', remainingAt(paused, T0 + 500_000) === 40_000)
check('paused does not tick', tickTimer(paused, T0 + 600_000) === paused)
const resumed = resumeTimer(paused, T0 + 600_000)
check('resumed gives 40 s more', remainingAt(resumed, T0 + 600_000) === 40_000)
check('resumed ends at the right moment', remainingAt(resumed, T0 + 640_000) === 0)

console.log('== reaching zero ==')
const nearEnd = startTimer(createTimer(), 5_000, T0)
const finished = tickTimer(nearEnd, T0 + 5_000)
check('finished at zero', finished.phase === 'finished')
check('finished shows 00:00', formatClock(remainingAt(finished, T0 + 9_000)) === '00:00')
check('finished stamps the moment once', typeof finished.finishedAt === 'number')
check('a finished timer stays finished', tickTimer(finished, T0 + 999_999) === finished)

console.log('== reload after the end ==')
const lateTick = tickTimer(startTimer(createTimer(), 5_000, T0), T0 + 60 * 60_000)
check('a long absence still ends at zero', lateTick.phase === 'finished')

console.log('== reset keeps the chosen length ==')
const reset = resetTimer(finished)
check('back to idle', reset.phase === 'idle')
check('chosen length remembered', reset.durationMs === 5_000)
check('ready to start again', reset.remainingMs === 5_000)
const again = startTimer(reset, reset.durationMs, T0)
check('restart runs the same length', remainingAt(again, T0) === 5_000)

console.log('== dismiss clears it ==')
const dismissed = dismissTimer(finished)
check('idle after dismiss', dismissed.phase === 'idle')
check('length cleared', dismissed.durationMs === 0)

console.log('== add time ==')
const plus = startTimer(createTimer(), 10_000, T0)
const withExtra = tickTimer(timerAdd(plus, T0 + 2_000), T0 + 2_000)
check('+1 min gives 68 s left', remainingAt(withExtra, T0 + 2_000) === 68_000)

function timerAdd(state: typeof plus, now: number) {
  // mirror of addTime in the component, kept here to test the same math
  return { ...state, endsAt: (state.endsAt ?? now) + 60_000, durationMs: state.durationMs + 60_000 }
}

console.log('== formatting ==')
check('mm:ss', formatClock(24 * 60_000 + 25_000) === '24:25')
check('rounds up so 0.4 s shows 00:01', formatClock(400) === '00:01')
check('hours when needed', formatClock(3_600_000 + 2 * 60_000 + 3_000) === '1:02:03')
check('never negative', formatClock(-5_000) === '00:00')

console.log('== custom fields ==')
check('1 min 30 s', durationFromParts('', '1', '30') === 90_000)
check('2 hours', durationFromParts('2', '0', '0') === 7_200_000)
check('empty is rejected', durationFromParts('', '', '') === null)
check('minutes clamp at 59', durationFromParts('', '75', '') === 59 * 60_000)

console.log()
console.log(`passed: ${passed}   failed: ${failed}`)
process.exit(failed === 0 ? 0 : 1)
