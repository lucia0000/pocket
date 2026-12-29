import { currencyOf, type AccountId, type Entry } from './accounts'
import { addDays, daysBetween, isDay } from './dates'
import type { Currency } from './money'
import { iouEntry, ious, personKey } from './people'
import { emptyDraft, entryFromDraft, ownCost, plainAmount } from './purchase'

export interface Trip { id: string; name: string; currency: Currency; from: string; to: string; cents: number; friends: string[]; createdAt: number }
export type TripPart = 'stay' | 'food' | 'around' | 'fun'
/** Part of a trip, its label, and the everyday category it also counts as. */
export const PARTS: [TripPart, string, string][] = [['stay', 'Stay', 'travel'], ['food', 'Food', 'food'], ['around', 'Getting around', 'transport'], ['fun', 'Fun', 'going-out']]

/** Puts an entry on a trip, which keeps it out of the monthly budget, or takes it off. */
export function onTrip(e: Entry, tripId: string | undefined, part: TripPart | null | undefined): Entry {
  const { tripId: old, tripPart: _, ...rest } = e
  return tripId ? { ...rest, tripId, tripPart: part ?? null, leaveOut: true } : { ...rest, ...(old ? { leaveOut: false } : {}) }
}
export const tripEntries = (entries: Entry[], id: string) =>
  entries.filter((e) => e.tripId === id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)

export interface TripView {
  state: 'coming' | 'now' | 'over'
  spent: number
  /** Below zero when over the trip's budget. */
  left: number
  days: number
  /** Day of the trip, from 1. Only while it is on. */
  day: number
  startsIn: number
  daysLeft: number
  /** What is left, shared over the days still to come, today included. */
  perDay: number
  parts: { part: TripPart | null; cents: number }[]
  owed: { person: string; key: string; owes: 'they' | 'me'; cents: number }[]
}
export function viewTrip(t: Trip, entries: Entry[], today: string): TripView {
  const mine = tripEntries(entries, t.id)
  const sum = (list: Entry[]) => list.reduce((s, e) => s + ownCost(e), 0)
  const spent = sum(mine), left = t.cents - spent, days = daysBetween(t.from, t.to) + 1
  const state = today < t.from ? 'coming' : today > t.to ? 'over' : 'now'
  const daysLeft = state === 'over' ? 0 : state === 'coming' ? days : daysBetween(today, t.to) + 1
  const owed = new Map<string, TripView['owed'][number]>()
  const ids = new Set(mine.map((e) => e.id))
  for (const i of ious(entries)) {
    if (!ids.has(i.entry.id) || !i.open) continue
    const key = personKey(i.person), k = `${key}:${i.owes}`, x = owed.get(k) ?? { person: i.person, key, owes: i.owes, cents: 0 }
    owed.set(k, { ...x, cents: x.cents + i.open })
  }
  return {
    state, spent, left, days, daysLeft, day: state === 'now' ? daysBetween(t.from, today) + 1 : 0, startsIn: state === 'coming' ? daysBetween(today, t.from) : 0,
    perDay: daysLeft ? Math.floor(Math.max(0, left) / daysLeft) : 0,
    parts: [...PARTS.map(([p]) => p), null].map((part) => ({ part, cents: sum(mine.filter((e) => (e.tripPart ?? null) === part)) })).filter((x) => x.part !== null || x.cents > 0),
    owed: [...owed.values()],
  }
}
/** Trips that are on that day, in that currency. */
export const tripOn = (trips: Trip[], c: Currency, day: string) => trips.find((t) => t.currency === c && t.from <= day && t.to >= day)
/** Now first, then the next ones, then the latest past ones. */
export function sortTrips(trips: Trip[], today: string): Trip[] {
  const past = (t: Trip) => t.to < today
  return [...trips].sort((a, b) => Number(past(a)) - Number(past(b)) || (past(a) ? b.from.localeCompare(a.from) : a.from.localeCompare(b.from)))
}
export const tripProblem = (t: Pick<Trip, 'name' | 'from' | 'to' | 'cents'>): string | null =>
  !t.name.trim() ? 'Give the trip a name' : !isDay(t.from) || !isDay(t.to) ? 'Choose both dates' : t.to < t.from ? 'The last day is before the first'
    : t.to > addDays(t.from, 730) ? 'A trip can be two years at most' : t.cents <= 0 ? 'Type a budget above zero' : null
/** "Marta, Ana" as separate names, each once. */
export const readNames = (text: string): string[] => {
  const out = new Map<string, string>()
  for (const n of text.split(',')) if (n.trim() && !out.has(personKey(n))) out.set(personKey(n), n.trim())
  return [...out.values()]
}

export interface TripExpense {
  trip: Trip; cents: number; note: string; part: TripPart | null; category: string | null; need: 'need' | 'want' | null; date: string
  /** Friends sharing equally with me. */
  friends: string[]
  /** The friend who paid, or null when I did. */
  paidBy: string | null
  account: AccountId
  beforeStart: boolean
}
/** Equal parts, rounded down. Whoever paid keeps the odd cents. */
export function splitExpense(x: Pick<TripExpense, 'cents' | 'friends' | 'paidBy'>): { each: number; mine: number } {
  const each = Math.floor(x.cents / (x.friends.length + 1))
  if (x.paidBy !== null) return { each, mine: x.friends.length ? each : x.cents }
  return { each, mine: x.cents - each * x.friends.length }
}
/**
 * One entry per friend who owes me, so each can pay back separately. Together they are exactly what I paid.
 * When a friend paid, only my own part is saved, as something I owe them.
 */
export function tripExpenseEntries(x: TripExpense, newId: () => string, now: number): Entry[] {
  const { each, mine } = splitExpense(x)
  if (x.paidBy !== null)
    return [onTrip(iouEntry({ type: 'debt', person: x.paidBy, note: x.note, date: x.date, cents: mine, account: x.account, category: x.category, need: x.need, beforeStart: false }, newId(), now), x.trip.id, x.part)]
  const make = (cents: number, note: string, friend: string | undefined, n: number) =>
    entryFromDraft({
      ...emptyDraft(currencyOf(x.account), x.date), amount: plainAmount(cents), note, account: x.account, category: x.category, need: x.need, social: x.friends.length > 0,
      payback: friend ? { who: 'friend', name: friend, amount: plainAmount(each) } : null, beforeStart: x.beforeStart, tripId: x.trip.id, tripPart: x.part,
    }, newId(), now + n)
  const [first, ...others] = x.friends
  return [make(mine + (first ? each : 0), x.note, first, 0), ...others.map((f, i) => make(each, `${x.note.trim() || 'Shared'} (${f}’s part)`, f, i + 1))]
}
