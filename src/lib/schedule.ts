import type { SyncEvent, SyncTask } from './merge'

/**
 * A task that has a day and a clock time is drawn in the calendar. This module
 * holds the small rules for that: the prefix that marks a task block, the
 * default length of a booked hour, and the time step the dialog moves in.
 */

/** Marks a calendar block that is a task rather than an event. */
export const TASK_EVENT_PREFIX = 'task:'

/** The dialog's two buttons move a time a quarter of an hour. */
export const SCHEDULE_STEP_MINUTES = 15

/** A dropped task starts with an hour booked, the way a calendar usually does. */
export const DEFAULT_SCHEDULE_MINUTES = 60

export function isTaskEvent(event: SyncEvent): boolean {
  return event.id.startsWith(TASK_EVENT_PREFIX)
}

/**
 * The scheduled tasks as calendar rows, so the views can place them with the
 * same block code as the events. They keep their own id behind the prefix, and
 * they never repeat: a task is one row on one day.
 */
export function tasksAsEvents(tasks: SyncTask[]): SyncEvent[] {
  return tasks
    .filter(
      (task): task is SyncTask & { day: string; time: string } =>
        Boolean(task.day && task.time),
    )
    .map((task) => ({
      id: `${TASK_EVENT_PREFIX}${task.id}`,
      title: task.text,
      day: task.day,
      time: task.time,
      endTime: task.endTime ?? null,
      note: '',
      repeat: null,
      updatedAt: task.updatedAt,
    }))
}
