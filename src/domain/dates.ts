const pad = (n: number) => String(n).padStart(2, '0')

/** The phone's local calendar day. */
export const localDay = (d = new Date()): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const formatDateTime = (ms: number): string =>
  new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export function daysAgo(ms: number, now = Date.now()): number {
  const day = (t: number) => {
    const d = new Date(t)
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  }
  return Math.max(0, Math.round((day(now) - day(ms)) / 86_400_000))
}

const at = (day: string) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), 12)

/** True only for dates that exist, so 31 February is refused. */
export const isDay = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && localDay(at(s)) === s

export function addDays(day: string, n: number): string {
  const d = at(day)
  d.setDate(d.getDate() + n)
  return localDay(d)
}
/** 0 is Sunday. */
export const weekday = (day: string): number => at(day).getDay()

/** Same day n months later; the 31st becomes the last day of shorter months. */
export function addMonths(day: string, n: number, anchor = Number(day.slice(8, 10))): string {
  const first = new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, 1, 12)
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 12).getDate()
  first.setDate(Math.min(anchor, last))
  return localDay(first)
}
export function formatDay(day: string, today = localDay()): string {
  if (day === today) return 'Today'
  if (day === addDays(today, -1)) return 'Yesterday'
  return at(day).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
  })
}
/** The same day in the middle of a sentence: "until today". */
export const dayInText = (day: string, today = localDay()): string => formatDay(day, today).replace(/^(Today|Yesterday)$/, (w) => w.toLowerCase())
export const monthName = (month: string) => at(`${month}-01`).toLocaleDateString('en-GB', { month: 'long' })

export const monthEnd = (month: string): string => addDays(addMonths(`${month}-01`, 1), -1)
export const daysBetween = (from: string, to: string): number => Math.round((at(to).getTime() - at(from).getTime()) / 86_400_000)
/** The Monday that starts this day's week. */
export const weekStart = (day: string): string => addDays(day, -((weekday(day) + 6) % 7))
