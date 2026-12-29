import { accountId, currencyOf, type AccountId, type Entry, type Mood, type TimeOfDay } from './accounts'
import { parseMoney, type Currency } from './money'
import { isDay } from './dates'
import type { Shortcut } from './repeats'

/** A purchase as typed on screen, before it is checked and saved. */
export interface Draft {
  amount: string
  note: string
  date: string
  account: AccountId
  category: string | null
  need: 'need' | 'want' | null
  treat: boolean
  how: 'planned' | 'impulse' | null
  social: boolean
  worth: 'worth' | 'meh' | 'regret' | null
  mood: Mood | null
  time: TimeOfDay | null
  payback: { who: 'mom' | 'friend'; name: string; amount: string } | null
  subscription: boolean
  refundDue: boolean
  refund: string
  leaveOut: boolean
  beforeStart: boolean
  tripId: string | null
  tripPart: Entry['tripPart']
}
export const plainAmount = (c: number) =>
  `${c < 0 ? '-' : ''}${Math.trunc(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`

export const emptyDraft = (currency: Currency, today: string): Draft => ({
  amount: '', note: '', date: today, account: accountId(currency, 'spending'), category: null, need: null, treat: false,
  how: null, social: false, worth: null, mood: null, time: null, payback: null, subscription: false, refundDue: false,
  refund: '', leaveOut: false, beforeStart: false, tripId: null, tripPart: null,
})
export const draftFromEntry = (e: Entry): Draft => ({
  amount: plainAmount(e.amountCents ?? 0), note: e.note, date: e.date, account: e.account ?? 'eur-spending',
  category: e.category ?? null, need: e.need ?? null, treat: e.treat ?? false, how: e.how ?? null, social: e.social ?? false,
  worth: e.worth ?? null, mood: e.mood ?? null, time: e.time ?? null,
  payback: e.payback ? { who: e.payback.who, name: e.payback.name, amount: plainAmount(e.payback.cents) } : null,
  subscription: e.subscription ?? false, refundDue: e.refundDue ?? false, refund: e.refundCents ? plainAmount(e.refundCents) : '',
  leaveOut: !e.tripId && (e.leaveOut ?? false), beforeStart: e.beforeStart ?? false, tripId: e.tripId ?? null, tripPart: e.tripPart ?? null,
})

export function draftProblem(d: Draft, today: string): string | null {
  const amount = parseMoney(d.amount)
  if (amount === null || amount <= 0) return 'Type an amount above zero'
  if (!isDay(d.date)) return 'Choose a date'
  if (d.date > today) return 'This date is in the future'
  let other = 0
  if (d.payback) {
    const p = parseMoney(d.payback.amount)
    if (p === null || p <= 0) return 'Type how much they are paying back'
    if (d.payback.who === 'friend' && !d.payback.name.trim()) return 'Type your friend’s name'
    other += p
  }
  if (d.refund.trim()) {
    const r = parseMoney(d.refund)
    if (r === null || r < 0) return 'Check the refund amount'
    other += r
  }
  if (other > amount) return 'Paid back plus refunded is more than the price'
  return null
}

/** The full price leaves the account; a shop refund returns to the same one. */
export const purchasePostings = (account: AccountId, amount: number, refund: number, beforeStart: boolean) => [
  ...(beforeStart ? [] : [{ account, cents: -amount }]),
  ...(refund > 0 ? [{ account, cents: refund }] : []),
]

/** Call only when draftProblem is null. `old` keeps the identity and links of an entry being edited. */
export function entryFromDraft(d: Draft, id: string, now: number, old?: Entry): Entry {
  const amountCents = parseMoney(d.amount)!
  const refundCents = d.refund.trim() ? parseMoney(d.refund)! : 0
  return {
    id, type: 'purchase', date: d.date, note: d.note.trim(), amountCents, account: d.account,
    postings: purchasePostings(d.account, amountCents, refundCents, d.beforeStart),
    category: d.category, need: d.need, treat: d.treat, how: d.how, social: d.social, worth: d.worth, mood: d.mood, time: d.time,
    payback: d.payback
      ? { who: d.payback.who, name: d.payback.who === 'mom' ? 'Mom' : d.payback.name.trim(), cents: parseMoney(d.payback.amount)! }
      : null,
    subscription: d.subscription, refundDue: d.refundDue, refundCents, leaveOut: d.leaveOut || d.tripId !== null, beforeStart: d.beforeStart,
    ...(d.tripId ? { tripId: d.tripId, tripPart: d.tripPart ?? null } : {}),
    ...(old?.bigCostId ? { bigCostId: old.bigCostId } : {}), ...(old?.giftId ? { giftId: old.giftId } : {}),
    ...(old?.recurringId ? { recurringId: old.recurringId } : {}), ...(old?.confirmedOn ? { confirmedOn: old.confirmedOn } : {}),
    ...(old?.billId && d.payback?.who === 'mom' ? { billId: old.billId } : {}),
    createdAt: old?.createdAt ?? now, updatedAt: now,
  }
}
export const draftFromShortcut = (s: Shortcut, today: string): Draft => ({
  ...emptyDraft(currencyOf(s.account), today), amount: plainAmount(s.amountCents), note: s.note, account: s.account,
  category: s.category, need: s.need,
})

/**
 * What something really cost me: the price minus what others pay and what the shop returned.
 * A debt is my spending on the day a friend paid for me; money I give up on counts on the day I write it off.
 */
export const ownCost = (e: Entry): number =>
  e.type === 'debt' || e.type === 'write-off' ? (e.amountCents ?? 0) : e.type === 'purchase' ? (e.amountCents ?? 0) - (e.payback?.cents ?? 0) - (e.refundCents ?? 0) : 0

const inMonth = (e: Entry, c: Currency, month: string) =>
  e.date.startsWith(month) && e.account !== undefined && currencyOf(e.account) === c

/** Own cost that counts in a month's budget, including what was typed at setup. */
export function monthSpent(
  entries: Entry[], c: Currency, month: string, s?: { setupDate: string; spentBeforeSetup: Record<Currency, number> },
): number {
  const typed = s && s.setupDate.startsWith(month) ? s.spentBeforeSetup[c] : 0
  // Setup's "already spent" figure covers entries from before setup in that same month.
  const covered = (e: Entry) => e.beforeStart && typed > 0
  return entries.reduce((sum, e) => (inMonth(e, c, month) && !e.leaveOut && !covered(e) ? sum + ownCost(e) : sum), typed)
}
export const monthIn = (entries: Entry[], c: Currency, month: string): number =>
  entries.reduce((sum, e) => (e.type === 'money-in' && inMonth(e, c, month) ? sum + (e.amountCents ?? 0) : sum), 0)

/** Trips are left out: they have their own budget and never use up a category limit. */
export function categoryTotals(entries: Entry[], c: Currency, month: string): [string | null, number][] {
  const out = new Map<string | null, number>()
  for (const e of entries)
    if (['purchase', 'debt', 'write-off'].includes(e.type) && !e.tripId && inMonth(e, c, month)) out.set(e.category ?? null, (out.get(e.category ?? null) ?? 0) + ownCost(e))
  return [...out].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
}
