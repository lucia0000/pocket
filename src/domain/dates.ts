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
