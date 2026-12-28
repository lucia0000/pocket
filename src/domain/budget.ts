import { accountId, currencyOf, type AccountId, type Entry } from './accounts'
import { addDays, addMonths, daysBetween, monthEnd } from './dates'
import type { Currency } from './money'
import { monthSpent, ownCost } from './purchase'
import { datesUntil, type Recurring } from './repeats'

export interface SetupInfo { setupDate: string; spentBeforeSetup: Record<Currency, number> }

/** Bills and subscriptions still to be confirmed this month, late ones included. */
export const upcomingCents = (rows: Recurring[], c: Currency, today: string): number =>
  rows.filter((r) => r.kind === 'purchase' && currencyOf(r.account) === c)
    .reduce((sum, r) => sum + r.amountCents * datesUntil(r, monthEnd(today.slice(0, 7))).length, 0)

export interface Safe {
  daily: number
  spentToday: number
  /** daily minus today's spending; below zero means over for today. */
  safe: number
  upcoming: number
  daysLeft: number
  spent: number
  /** How far spending plus bills to come is above the whole budget. */
  monthOver: number
  /** What tomorrow would start with if nothing else is spent. Null on the last day. */
  tomorrow: number | null
  left: number
}

/** Works in whole cents and always rounds down. */
const share = (cents: number, days: number) => Math.floor(Math.max(0, cents) / days)

export function safeToSpend(budget: number, entries: Entry[], rows: Recurring[], c: Currency, today: string, s?: SetupInfo): Safe {
  const month = today.slice(0, 7)
  const spent = monthSpent(entries, c, month, s)
  // A bill confirmed today was already set aside, so it counts as spent before today.
  const isToday = (e: Entry) =>
    isBuy(e) && e.date === today && !e.leaveOut && !e.beforeStart && currencyOf(e.account!) === c
  const spentToday = entries.filter(isToday).reduce((sum, e) => sum + ownCost(e), 0)
  const upcoming = upcomingCents(rows, c, today)
  const daysLeft = daysBetween(today, monthEnd(month)) + 1
  const daily = share(budget - (spent - spentToday) - upcoming, daysLeft)
  return {
    daily, spentToday, safe: daily - spentToday, upcoming, daysLeft, spent,
    monthOver: Math.max(0, spent + upcoming - budget),
    tomorrow: daysLeft > 1 ? share(budget - spent - upcoming, daysLeft - 1) : null,
    left: budget - spent,
  }
}

/** What to suggest moving to Saving from last month, or 0. */
export function monthEndSuggestion(
  budget: number, entries: Entry[], rows: Recurring[], c: Currency, today: string, spendingBalance: number, s: SetupInfo,
): { month: string; cents: number } {
  const month = addMonths(`${today.slice(0, 7)}-01`, -1).slice(0, 7)
  if (s.setupDate.slice(0, 7) > month || budget <= 0) return { month, cents: 0 }
  // A bill from last month that is still open will need its money.
  const open = rows.filter((r) => r.kind === 'purchase' && currencyOf(r.account) === c)
    .reduce((sum, r) => sum + r.amountCents * datesUntil(r, monthEnd(month)).length, 0)
  return { month, cents: Math.max(0, Math.min(budget - monthSpent(entries, c, month, s) - open, spendingBalance)) }
}

/** Something I bought, or that a friend paid for me. Not a bill. */
export const isBuy = (e: Entry) => (e.type === 'purchase' || e.type === 'debt') && !e.recurringId
/** Everyday spending between two days, both included. Bills are left out. */
export const spentBetween = (entries: Entry[], c: Currency, from: string, to: string): number =>
  entries.reduce((sum, e) => (isBuy(e) && e.date >= from && e.date <= to && currencyOf(e.account!) === c ? sum + ownCost(e) : sum), 0)
export const buysBetween = (entries: Entry[], from: string, to: string): Entry[] =>
  entries.filter((e) => isBuy(e) && e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)

/**
 * A big day costs at least twice a usual spending day (the middle one of the last 90 days).
 * Returns null until there are 5 spending days to compare with.
 */
export function bigDayLimit(entries: Entry[], c: Currency, today: string): number | null {
  const perDay = new Map<string, number>()
  for (const e of buysBetween(entries, addDays(today, -89), today))
    if (currencyOf(e.account!) === c) perDay.set(e.date, (perDay.get(e.date) ?? 0) + ownCost(e))
  const costs = [...perDay.values()].filter((v) => v > 0).sort((a, b) => a - b)
  return costs.length < 5 ? null : 2 * costs[Math.floor((costs.length - 1) / 2)]!
}

export const spendingOf = (c: Currency, b: Record<AccountId, number>) => b[accountId(c, 'spending')]
