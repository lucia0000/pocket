import type { AccountId, Entry } from './accounts'
import { addMonths } from './dates'

export interface Shortcut {
  id: string
  note: string
  amountCents: number
  account: AccountId
  category: string | null
  need: 'need' | 'want' | null
}
/** Something that comes back every month. It never changes a balance until it is confirmed. */
export interface Recurring extends Shortcut {
  kind: 'purchase' | 'money-in'
  nextDate: string
  /** Day of the month it belongs to, so the 31st survives February. */
  day: number
  active: boolean
  snoozedOn: string | null
}

export const dueRepeats = (rows: Recurring[], today: string) =>
  rows
    .filter((r) => r.active && r.nextDate <= today && r.snoozedOn !== today)
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate))

export const advance = (r: Recurring): Recurring => ({ ...r, nextDate: addMonths(r.nextDate, 1, r.day), snoozedOn: null })

export function entryFromRepeat(r: Recurring, cents: number, today: string, id: string, now: number): Entry {
  return {
    id, type: r.kind, date: r.nextDate, note: r.note, amountCents: cents, account: r.account,
    ...(r.kind === 'purchase' ? { category: r.category, need: r.need } : {}),
    postings: [{ account: r.account, cents: r.kind === 'purchase' ? -cents : cents }],
    recurringId: r.id, confirmedOn: today, createdAt: now, updatedAt: now,
  }
}
