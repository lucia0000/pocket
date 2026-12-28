import { addDays } from './domain/dates'
import type { Recurring } from './domain/repeats'

export interface CalendarEvent {
  uid: string
  title: string
  description?: string
  /** Local day, and hour on the phone. Kept as local time so summer time never shifts a reminder. */
  day: string
  hour: number
  minutes: number
  repeat?: { every: number; unit: 'week' | 'month'; dayOfMonth: number }
  reminderMinutesBefore: number
}

const pad = (n: number) => String(n).padStart(2, '0')
const utc = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`
const local = (day: string, hour: number, minutes: number) => `${day.replace(/-/g, '')}T${pad(hour)}${pad(minutes)}00`

/** The 29th, 30th and 31st fall back to the last day of shorter months, like Pocket itself does. */
function rule(r: NonNullable<CalendarEvent['repeat']>): string {
  if (r.unit === 'week') return `RRULE:FREQ=WEEKLY;INTERVAL=${r.every}`
  const days = r.dayOfMonth <= 28 ? '' : `;BYMONTHDAY=${[28, 29, 30, 31].filter((d) => d <= r.dayOfMonth).join(',')};BYSETPOS=-1`
  return `RRULE:FREQ=MONTHLY;INTERVAL=${r.every}${days}`
}
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')

/** Lines longer than 75 bytes must be folded in calendar files. */
function fold(line: string): string {
  const out: string[] = []
  let current = ''
  let size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > 74) {
      out.push(current)
      current = ' '
      size = 1
    }
    current += ch
    size += n
  }
  return [...out, current].join('\r\n')
}

const eventLines = (e: CalendarEvent, now: Date) => [
  'BEGIN:VEVENT', `UID:${e.uid}@pocket`, `DTSTAMP:${utc(now)}`, `DTSTART:${local(e.day, e.hour, 0)}`,
  `DTEND:${local(e.day, e.hour, e.minutes)}`, ...(e.repeat ? [rule(e.repeat)] : []), `SUMMARY:${esc(e.title)}`,
  ...(e.description ? [`DESCRIPTION:${esc(e.description)}`] : []),
  'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-PT${e.reminderMinutesBefore}M`, 'END:VALARM', 'END:VEVENT',
]
export function makeIcs(events: CalendarEvent[], now = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pocket//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...events.flatMap((e) => eventLines(e, now)), 'END:VCALENDAR',
  ]
  return lines.map(fold).join('\r\n') + '\r\n'
}

/** A reminder the day before each charge, plus one two days before a free trial ends. */
export function repeatEvents(r: Recurring, amount: string, today: string): CalendarEvent[] {
  const name = r.note || 'Payment'
  const events: CalendarEvent[] = [{
    uid: `${r.id}-charge-${r.nextDate}`, title: `${name}: ${amount}`, day: r.nextDate, hour: 10, minutes: 15, reminderMinutesBefore: 1440,
    description: r.kind === 'money-in' ? 'Open Pocket when it arrives.' : 'Open Pocket when it has gone through.',
    repeat: { every: r.every, unit: r.unit, dayOfMonth: r.day },
  }]
  const warn = r.trialEnd ? addDays(r.trialEnd, -2) : null
  if (warn && warn >= today)
    events.unshift({
      uid: `${r.id}-trial-${r.trialEnd}`, title: `${name}: free trial ends in 2 days`, day: warn, hour: 10, minutes: 15,
      reminderMinutesBefore: 0, description: `Cancel now if you don’t want to pay ${amount}.`,
    })
  return events
}
