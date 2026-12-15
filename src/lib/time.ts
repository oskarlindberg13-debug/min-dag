export type Greeting = {
  title: string
  note: string
}

export function getGreeting(hour: number): Greeting {
  if (hour >= 5 && hour < 10) {
    return { title: 'God morgon', note: 'Dagen är ung. Börja med det som betyder mest.' }
  }
  if (hour >= 10 && hour < 12) {
    return { title: 'God förmiddag', note: 'Ett bra läge att göra undan det viktigaste först.' }
  }
  if (hour >= 12 && hour < 17) {
    return { title: 'God eftermiddag', note: 'Ta en sak i taget. Resten kan vänta.' }
  }
  if (hour >= 17 && hour < 22) {
    return { title: 'God kväll', note: 'Dagen börjar luta. Kanske dags att varva ner?' }
  }
  return { title: 'God natt', note: 'Sent nu. Mörkt läge passar bättre för ögonen.' }
}

const dateFormatter = new Intl.DateTimeFormat('sv-SE', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

export function formatDate(date: Date): string {
  const text = dateFormatter.format(date)
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function isoWeek(date: Date): number {
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const dayNumber = (target.getDay() + 6) % 7
  target.setDate(target.getDate() - dayNumber + 3)
  const firstThursday = new Date(target.getFullYear(), 0, 4)
  const firstDayNumber = (firstThursday.getDay() + 6) % 7
  firstThursday.setDate(firstThursday.getDate() - firstDayNumber + 3)
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / 604800000)
}
