import { accountId, currencyOf, type Entry } from './accounts'
import { addDays, addMonths, daysBetween, monthEnd } from './dates'
import type { Currency } from './money'
import { savingsBy } from './patterns'
import { ownCost } from './purchase'
import { datesUntil, monthlyCents, type Recurring } from './repeats'
import { viewTrip, type Trip } from './trips'

/* Big costs. Set aside and paid are read from the entries that carry `bigCostId`. */
export interface BigCost { id: string; name: string; currency: Currency; cents: number; date: string; category: string | null; createdAt: number }
export const costPaid = (x: BigCost, entries: Entry[]) => entries.find((e) => e.type === 'purchase' && e.bigCostId === x.id)
/** Already moved to Saving for it. Nothing once it is paid. */
export function costAside(x: BigCost, entries: Entry[]): number {
  if (costPaid(x, entries)) return 0
  const saving = accountId(x.currency, 'saving')
  return Math.max(0, entries.reduce((s, e) => (e.type === 'transfer' && e.bigCostId === x.id ? s + e.postings.reduce((t, p) => (p.account === saving ? t + p.cents : t), 0) : s), 0))
}
export const costRest = (x: BigCost, entries: Entry[]) => (costPaid(x, entries) ? 0 : Math.max(0, x.cents - costAside(x, entries)))
/** What to put aside each month to have it in time, rounded up. */
export const costMonthly = (x: BigCost, entries: Entry[], today: string) => Math.ceil(costRest(x, entries) / Math.max(1, savingsBy(0, 0, today, x.date).times))
export const asideTotal = (list: BigCost[], entries: Entry[], c: Currency) => list.reduce((s, x) => (x.currency === c ? s + costAside(x, entries) : s), 0)

/* Make it last */
export interface Lasting { id: Currency; until: string; extraCents: number }
export interface LastingView {
  moneyIn: number; bills: number; big: number; trips: number
  /** Below zero when it does not reach. */
  total: number
  days: number; perWeek: number; perDay: number
}
export function makeItLast(
  x: { spending: number; extra: number; until: string }, c: Currency, today: string, entries: Entry[], rows: Recurring[], costs: BigCost[], trips: Trip[],
): LastingView {
  const account = accountId(c, 'spending')
  // Only what moves the Spending account. Late ones that wait for an answer are still to come.
  const due = (kind: Recurring['kind']) => rows.filter((r) => r.kind === kind && r.account === account).reduce((s, r) => s + r.amountCents * datesUntil(r, x.until).length, 0)
  const moneyIn = due('money-in') + x.extra, bills = due('purchase')
  const big = costs.filter((b) => b.currency === c && b.date <= x.until).reduce((s, b) => s + costRest(b, entries), 0)
  const trip = trips.filter((t) => t.currency === c && t.to >= today && t.from <= x.until).reduce((s, t) => s + Math.max(0, viewTrip(t, entries, today).left), 0)
  const total = x.spending + moneyIn - bills - big - trip
  const days = Math.max(1, daysBetween(today, x.until) + 1), free = Math.max(0, total)
  return { moneyIn, bills, big, trips: trip, total, days, perWeek: Math.floor((free * 7) / days), perDay: Math.floor(free / days) }
}

/* Gifts and birthdays */
export interface Gift { id: string; name: string; currency: Currency; cents: number; date: string; yearly: boolean; createdAt: number }
/** A gift can still be bought two weeks late. */
const LATE = 14
export function giftNext(g: Gift, entries: Entry[], today: string): { date: string; spent: number; bought: boolean } {
  const mine = entries.filter((e) => e.type === 'purchase' && e.giftId === g.id)
  const at = (n: number) => addMonths(g.date, 12 * n)
  const look = (n: number) => {
    const date = at(n), from = g.yearly && n > 0 ? addDays(at(n - 1), LATE) : '', to = g.yearly ? addDays(date, LATE) : '9999'
    const list = mine.filter((e) => e.date > from && e.date <= to)
    return { date, spent: list.reduce((s, e) => s + ownCost(e), 0), bought: list.length > 0 }
  }
  let n = 0, now = look(0)
  while (g.yearly && n < 200 && (addDays(now.date, LATE) < today || (now.date < today && now.bought))) now = look(++n)
  return now
}

/* Flat share: ordinary repeats with `flat` on. */
export const flatRows = (rows: Recurring[], c: Currency) => rows.filter((r) => r.flat && r.kind === 'purchase' && currencyOf(r.account) === c)
export const flatMonthly = (rows: Recurring[], c: Currency) => flatRows(rows, c).filter((r) => r.active).reduce((s, r) => s + monthlyCents(r), 0)
/** My part of a shared bill, rounded up so the whole is always covered. */
export const myPart = (whole: number, people: number) => Math.ceil(whole / Math.max(1, people))

/* Cost per use */
export interface Useful { id: string; name: string; currency: Currency; cents: number; uses: number; createdAt: number }
export const perUse = (x: Useful) => (x.uses > 0 ? Math.round(x.cents / x.uses) : null)

/* Selling. Sold and earned are read from the money in that carries `saleId`. */
export interface Sale { id: string; name: string; currency: Currency; cents: number; listedOn: string; createdAt: number }
export const saleEntry = (x: Sale, entries: Entry[]) => entries.find((e) => e.type === 'money-in' && e.saleId === x.id)
export const earned = (list: Sale[], entries: Entry[], c: Currency) => list.reduce((s, x) => (x.currency === c ? s + (saleEntry(x, entries)?.amountCents ?? 0) : s), 0)

/* Returns and warranties, and places with a student price */
export interface Reminder { id: string; name: string; returnBy: string | null; warrantyUntil: string | null; createdAt: number }
export const nextReminder = (r: Reminder, today: string) => [r.returnBy, r.warrantyUntil].filter((d): d is string => !!d && d >= today).sort()[0] ?? null
export interface Discount { id: string; name: string; detail: string; createdAt: number }

/** This month's own cost in one category, without trips. */
export const categoryMonth = (entries: Entry[], c: Currency, category: string, today: string) =>
  entries.reduce((s, e) => (e.category === category && !e.tripId && e.account && currencyOf(e.account) === c && e.date.startsWith(today.slice(0, 7)) && e.date <= monthEnd(today.slice(0, 7)) ? s + ownCost(e) : s), 0)
