import { accountId, currencyOf, type Entry } from './accounts'
import { isBuy, spentBetween } from './budget'
import { addDays, addMonths, daysBetween, monthEnd } from './dates'
import type { Currency } from './money'
import { feel, habits, impulse, isLocked, mondayFirst, savingsBy, weekdays, type Scope } from './patterns'
import { monthIn, ownCost } from './purchase'
import { yearlyCents, type Recurring } from './repeats'

const divide = (a: number, b: number) => (b ? Math.round(a / b) : 0)

/* Goals */
/** `savedCents` is only a label on part of Saving. It moves nothing. */
export interface Goal { id: string; name: string; currency: Currency; targetCents: number; savedCents: number; date: string | null; createdAt: number }
export const labelled = (goals: Goal[], c: Currency) => goals.reduce((s, g) => (g.currency === c ? s + g.savedCents : s), 0)
/** Saving that belongs to no goal yet. Pass Saving without what is put aside for big costs. */
export const freeSaving = (goals: Goal[], c: Currency, saving: number) => Math.max(0, saving - labelled(goals, c))
/** How far the labels are above what Saving really holds, after money left it. */
export const overLabelled = (goals: Goal[], c: Currency, saving: number) => Math.max(0, labelled(goals, c) - Math.max(0, saving))
export function perMonth(g: Goal, today: string): { months: number; cents: number } | null {
  const rest = g.targetCents - g.savedCents
  if (rest <= 0 || !g.date || g.date <= today) return null
  const months = Math.max(1, savingsBy(0, 0, today, g.date).times)
  return { months, cents: Math.ceil(rest / months) }
}

/* 48-hour wish list */
export interface Wish {
  id: string; name: string; currency: Currency; cents: number; category: string | null; createdAt: number
  status: 'waiting' | 'bought' | 'skipped'; decidedOn: string | null
}
const WAIT = 48 * 3_600_000
/** Never above 48: the screen's clock can be a little behind the moment a wish was added. */
export const hoursLeft = (w: Wish, now: number) => Math.min(48, Math.max(0, Math.ceil((w.createdAt + WAIT - now) / 3_600_000)))
export const skippedCents = (wishes: Wish[], c: Currency, month = '') =>
  wishes.reduce((s, w) => (w.status === 'skipped' && w.currency === c && w.decidedOn!.startsWith(month) ? s + w.cents : s), 0)
/** Price as days of my monthly budget. Null without a budget. */
export const inDays = (cents: number, budget: number, today: string): number | null =>
  budget > 0 ? Math.round((cents * Number(monthEnd(today.slice(0, 7)).slice(8))) / budget) : null

/* Challenges */
export interface Challenge {
  id: string
  kind: 'no-spend' | 'coffee' | 'weekend' | 'jar' | 'round-up'
  currency: Currency
  from: string
  /** No-spend: Monday is 0, null means any day. */
  weekday: number | null
  /** No-spend and coffee: days to reach. */
  target: number
  /** Weekend: the cap. Jar: what week 1 costs. */
  cents: number
  /** Coffee: days I made it at home. */
  days: string[]
  endedOn: string | null
}
export const LENGTH: Record<Challenge['kind'], number | null> = { 'no-spend': 28, coffee: 7, weekend: null, jar: 364, 'round-up': null }
export const lastDay = (c: Challenge): string | null => {
  if (c.kind === 'weekend') return addDays(weekends(c)[3]!, 1)
  const n = LENGTH[c.kind]
  return n === null ? null : addDays(c.from, n - 1)
}
const spentDays = (entries: Entry[]) => new Set(entries.filter(isBuy).map((e) => e.date))

/** `ask` holds recent days with nothing logged, so I can say whether I really spent nothing. */
export function noSpend(c: Challenge, entries: Entry[], quiet: string[], today: string): { done: string[]; ask: string[] } {
  const spent = spentDays(entries), said = new Set(quiet)
  const days: string[] = []
  for (let i = 0; i < 28; i++) { const d = addDays(c.from, i); if (d <= today && (c.weekday === null || mondayFirst(d) === c.weekday)) days.push(d) }
  const free = days.filter((d) => !spent.has(d))
  return { done: free.filter((d) => said.has(d)), ask: free.filter((d) => !said.has(d) && d >= addDays(today, -7)) }
}
/** The four Fridays of a weekend challenge. */
export function weekends(c: Challenge): string[] {
  const first = addDays(c.from, (4 - mondayFirst(c.from) + 7) % 7)
  return [0, 7, 14, 21].map((n) => addDays(first, n))
}
/** Friday and Saturday, my own cost, without bills. */
export const weekendCap = (c: Challenge, entries: Entry[], today: string) =>
  weekends(c).map((friday) => {
    const cents = spentBetween(entries, c.currency, friday, addDays(friday, 1))
    const state = cents > c.cents ? 'over' : today > addDays(friday, 1) ? 'kept' : today >= friday ? 'now' : 'later'
    return { friday, cents, state } as const
  })
const moves = (c: Challenge, entries: Entry[]) => entries.filter((e) => e.type === 'transfer' && e.challengeId === c.id)
export const movedCents = (c: Challenge, entries: Entry[]) => moves(c, entries).reduce((s, e) => s - e.postings[0]!.cents, 0)
export function jar(c: Challenge, entries: Entry[], today: string): { done: number; moved: number; week: number; next: number } {
  const done = moves(c, entries).length
  const week = Math.min(52, Math.floor(Math.max(0, daysBetween(c.from, today)) / 7) + 1)
  return { done, moved: movedCents(c, entries), week, next: done < week ? (done + 1) * c.cents : 0 }
}
/** 4.50 counts as 5.00; an exact 5.00 adds nothing. */
export const roundUp = (cents: number) => (100 - (cents % 100)) % 100
export function roundUps(c: Challenge, entries: Entry[]): { count: number; toMove: number; moved: number } {
  const list = entries.filter((e) => e.type === 'purchase' && isBuy(e) && !e.tripId && !e.beforeStart && e.date >= c.from && e.account === accountId(c.currency, 'spending') && roundUp(e.amountCents!) > 0)
  const moved = movedCents(c, entries)
  return { count: list.length, moved, toMove: Math.max(0, list.reduce((s, e) => s + roundUp(e.amountCents!), 0) - moved) }
}
/** What one tap would move to Saving now. */
export const challengeMove = (c: Challenge, entries: Entry[], today: string): number =>
  c.kind === 'jar' ? jar(c, entries, today).next : c.kind === 'round-up' ? roundUps(c, entries).toMove : 0
/** Rough saving, only from my own usual costs. Null without enough of them. */
export function aboutSaved(c: Challenge, s: Scope, times: number): number | null {
  if (!times) return null
  if (c.kind === 'no-spend') { const w = weekdays(s); return isLocked(w) ? null : times * (c.weekday === null ? divide(w.average.reduce((a, b) => a + b, 0), 7) : w.average[c.weekday]!) }
  const coffees = s.buys.filter((e) => e.category === 'coffee')
  return c.kind === 'coffee' && coffees.length >= 3 ? times * divide(coffees.reduce((a, e) => a + ownCost(e), 0), coffees.length) : null
}

/* What if */
/** My own idea: something I buy a few times a week. */
export interface OwnIdea { id: string; name: string; currency: Currency; cents: number; perWeek: number }
export interface WhatIf {
  key: string
  kind: 'half' | 'weekend' | 'regret' | 'impulse' | 'subscription' | 'own'
  /** Category id for a category, otherwise a name. */
  name: string
  category: boolean
  unused: boolean
  yearly: number
  /** Part saved of each purchase, in percent. Empty for subscriptions and own ideas. */
  parts: Map<string, number>
}
export function whatIfs(s: Scope, rows: Recurring[], own: OwnIdea[], c: Currency): WhatIf[] {
  const cost = new Map(s.buys.map((e) => [e.id, ownCost(e)]))
  const year = (parts: Map<string, number>) => divide(365 * [...parts].reduce((t, [id, pct]) => t + cost.get(id)! * pct, 0), 100 * s.days)
  const of = (ids: string[], pct: number) => new Map(ids.map((id) => [id, pct]))
  const make = (key: string, kind: WhatIf['kind'], name: string, category: boolean, parts: Map<string, number>): WhatIf => ({ key, kind, name, category, unused: false, yearly: year(parts), parts })
  const h = habits(s, true), w = weekdays(s), f = feel(s), i = impulse(s)
  const wants = new Set(s.buys.filter((e) => e.need !== 'need').map((e) => e.id))
  const money = (ids: string[]) => ids.filter((id) => cost.has(id))
  return [
    ...rows.filter((r) => r.subscription && r.active && currencyOf(r.account) === c).map((r): WhatIf =>
      ({ key: `sub:${r.id}`, kind: 'subscription', name: r.note, category: false, unused: r.unused, yearly: yearlyCents(r), parts: new Map() })).sort((a, b) => Number(b.unused) - Number(a.unused) || b.yearly - a.yearly),
    ...(isLocked(h) ? [] : h.slice(0, 4).map((x) => make(`half:${x.kind}:${x.key}`, 'half', x.kind === 'category' ? x.key : x.label, x.kind === 'category', of(x.ids, 50)))),
    ...(isLocked(w) || s.days < 28 ? [] : [make('weekend', 'weekend', '', false, of(w.ids.filter((id) => wants.has(id)), 20))]),
    ...(isLocked(f) || s.days < 28 ? [] : [make('regret', 'regret', '', false, of(money(f.idsBy[2]), 100))]),
    ...(isLocked(i) || s.days < 28 ? [] : [make('impulse', 'impulse', '', false, of(money(i.ids), 50))]),
    ...own.filter((o) => o.currency === c).map((o): WhatIf => ({ key: `own:${o.id}`, kind: 'own', name: o.name, category: false, unused: false, yearly: o.cents * o.perWeek * 52, parts: new Map() })),
  ].filter((x) => x.yearly > 0)
}
/** Together, a purchase in two ideas counts once, with the bigger saving. */
export function togetherYearly(on: WhatIf[], s: Scope): number {
  const best = new Map<string, number>()
  for (const x of on) for (const [id, pct] of x.parts) best.set(id, Math.max(pct, best.get(id) ?? 0))
  const cost = new Map(s.buys.map((e) => [e.id, ownCost(e)]))
  return on.reduce((t, x) => (x.parts.size ? t : t + x.yearly), 0) + divide(365 * [...best].reduce((t, [id, pct]) => t + cost.get(id)! * pct, 0), 100 * s.days)
}

/* Numbers for the lessons */
/** The latest month with money coming in, this one or the one before. */
export function incomeMonth(entries: Entry[], c: Currency, today: string): { month: string; in: number; saved: number; needs: number; wants: number; unmarked: number; rest: number } | null {
  const month = [today.slice(0, 7), addMonths(`${today.slice(0, 7)}-01`, -1).slice(0, 7)].find((m) => monthIn(entries, c, m) > 0)
  if (!month) return null
  const got = monthIn(entries, c, month)
  const mine = entries.filter((e) => e.date.startsWith(month) && ownCost(e) > 0 && currencyOf(e.account!) === c)
  const part = (f: (e: Entry) => boolean) => mine.reduce((s, e) => (f(e) ? s + ownCost(e) : s), 0)
  const saving = accountId(c, 'saving'), spending = accountId(c, 'spending')
  const saved = entries.reduce((s, e) => {
    if (!e.date.startsWith(month)) return s
    if (e.type === 'money-in' && e.account === saving) return s + e.amountCents!
    const [out, into] = e.type === 'transfer' ? e.postings : []
    return out && into ? s + (out.account === spending && into.account === saving ? into.cents : out.account === saving && into.account === spending ? out.cents : 0) : s
  }, 0)
  const needs = part((e) => e.need === 'need' && !e.treat), wants = part((e) => !!e.treat || e.need === 'want')
  const unmarked = part(() => true) - needs - wants
  return { month, in: got, saved: Math.max(0, saved), needs, wants, unmarked, rest: got - needs - wants - unmarked }
}
/** What my needs cost in 30 days, bills included. Null in the first four weeks. */
export function basicCosts(entries: Entry[], c: Currency, s: Scope): number | null {
  if (s.days < 28) return null
  const cents = entries.reduce((t, e) => (e.need === 'need' && !e.treat && e.date >= s.from && e.date <= s.to && e.account && currencyOf(e.account) === c ? t + ownCost(e) : t), 0)
  return cents > 0 ? divide(30 * cents, s.days) : null
}
