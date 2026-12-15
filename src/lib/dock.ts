/**
 * The quick actions at the bottom of the screen.
 *
 * The floating dock opens the same fields and forms the page already has:
 * the task field, the event form, the habit form and the account panel. No
 * shortcut writes anything on its own.
 */

export const COMPOSE_TASK_EVENT = 'min-dag:compose-task'
export const COMPOSE_EVENT_EVENT = 'min-dag:compose-event'
export const COMPOSE_HABIT_EVENT = 'min-dag:compose-habit'
/** The header's account chip and the dock's Users button open the panel. */
export const OPEN_ACCOUNT_EVENT = 'min-dag:open-account'

export function askForNewTask() {
  window.dispatchEvent(new CustomEvent(COMPOSE_TASK_EVENT))
}

export function askForNewEvent() {
  window.dispatchEvent(new CustomEvent(COMPOSE_EVENT_EVENT))
}

export function askForNewHabit() {
  window.dispatchEvent(new CustomEvent(COMPOSE_HABIT_EVENT))
}

export function askForAccount() {
  window.dispatchEvent(new CustomEvent(OPEN_ACCOUNT_EVENT))
}

/** Bring a panel into view without jumping the whole page. */
export function scrollToPanel(selector: string) {
  const target = document.querySelector<HTMLElement>(selector)
  if (!target) return
  target.scrollIntoView({ block: 'start', behavior: 'smooth' })
}
