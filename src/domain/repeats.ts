import type { AccountId, Entry } from './accounts'
import { addDays, addMonths } from './dates'

export interface Shortcut {
  id: string
  note: string
  amountCents: number
  account: AccountId
  category: string | null
  need: 'need' | 'want' | null
}
/** Something that comes back regularly. It never changes a balance until it is confirmed. */
export interface Recurring extends Shortcut {
  kind: 'purchase' | 'money-in'
  nextDate: string
  /** Day of the month it belongs to, so the 31st survives February. */
  day: number
  active: boolean
  snoozedOn: string | null
  subscription: boolean
  /** Every `every` weeks or months; a year is 12 months. */
  every: number
  unit: 'week' | 'month'
  /** Day a free trial ends. The first charge is that same day, so it equals `nextDate`. */
  trialEnd: string | null
  /** Month (YYYY-MM) of the last "Still using it?" question. */
  askedMonth: string | null
  unused: boolean
  /** My part of a flat bill. */
  flat?: boolean
}
export const REPEAT_DEFAULTS = {
  subscription: false, every: 1, unit: 'month', trialEnd: null, askedMonth: null, unused: false,
} satisfies Partial<Recurring>

export const dueRepeats = (rows: Recurring[], today: string) =>
  rows
    .filter((r) => r.active && r.nextDate <= today && r.snoozedOn !== today)
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate))

const after = (r: Recurring, date: string) =>
  r.unit === 'week' ? addDays(date, 7 * r.every) : addMonths(date, r.every, r.day)

export const advance = (r: Recurring): Recurring => ({ ...r, nextDate: after(r, r.nextDate), snoozedOn: null, trialEnd: null })

/** Every charge not confirmed yet, up to and including `end`. */
export function datesUntil(r: Recurring, end: string): string[] {
  const out: string[] = []
  if (r.active) for (let d = r.nextDate; d <= end && out.length < 400; d = after(r, d)) out.push(d)
  return out
}
const divide = (a: number, b: number) => Math.trunc((2 * a + b) / (2 * b))
export const yearlyCents = (r: Recurring) => divide(r.amountCents * (r.unit === 'week' ? 52 : 12), r.every)
export const monthlyCents = (r: Recurring) => divide(r.amountCents * (r.unit === 'week' ? 52 : 12), r.every * 12)

export const everyText = (r: Pick<Recurring, 'every' | 'unit'>) =>
  r.unit === 'month' && r.every === 12 ? 'Every year' : r.every === 1 ? `Every ${r.unit}` : `Every ${r.every} ${r.unit}s`

/** Once a month. Free trials have their own reminder, and unused ones were already answered. */
export const askStillUsing = (rows: Recurring[], today: string) =>
  rows.filter((r) => r.subscription && r.active && !r.unused && !r.trialEnd && r.askedMonth !== today.slice(0, 7))

export function entryFromRepeat(r: Recurring, cents: number, today: string, id: string, now: number): Entry {
  return {
    id, type: r.kind, date: r.nextDate, note: r.note, amountCents: cents, account: r.account,
    ...(r.kind === 'purchase' ? { category: r.category, need: r.need, subscription: r.subscription } : {}),
    postings: [{ account: r.account, cents: r.kind === 'purchase' ? -cents : cents }],
    recurringId: r.id, confirmedOn: today, createdAt: now, updatedAt: now,
  }
}
