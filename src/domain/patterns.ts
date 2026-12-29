import { currencyOf, MOODS, TIMES, type Entry, type Mood, type TimeOfDay } from './accounts'
import { isBuy, type SetupInfo } from './budget'
import { plainNote } from './categories'
import { addDays, addMonths, daysBetween, monthEnd, monthName, weekday } from './dates'
import type { Currency } from './money'
import { monthIn, monthSpent, ownCost } from './purchase'

/** Weeks I marked as exams. */
export interface ExamWeek { id: string; name: string; from: string; to: string }

/** Not enough real data yet. `locked` says what to log to unlock it. */
export interface Locked { locked: string }
export const isLocked = (x: object): x is Locked => 'locked' in x

const WINDOW = 90
const MIN = 10
const average = (cents: number, n: number) => (n ? Math.round(cents / n) : 0)
const sum = (list: Entry[]) => list.reduce((s, e) => s + ownCost(e), 0)
const ids = (list: Entry[]) => list.map((e) => e.id)
/** Monday is 0. */
export const mondayFirst = (day: string) => (weekday(day) + 6) % 7
const plural = (n: number, one: string, many = `${one}s`) => `${n} more ${n === 1 ? one : many}`

/** Whole percentages that always add up to 100. */
export function percents(parts: number[]): number[] {
  const total = parts.reduce((a, b) => a + b, 0)
  if (!total) return parts.map(() => 0)
  const out = parts.map((p) => Math.floor((100 * p) / total))
  const order = parts.map((p, i) => [(100 * p) % total, i] as const).sort((a, b) => b[0] - a[0])
  for (let k = 0, left = 100 - out.reduce((a, b) => a + b, 0); k < left; k++) out[order[k]![1]]!++
  return out
}

/** Everyday spending in one currency over the last 90 days, or since setup. Bills and trips are left out. */
export interface Scope {
  from: string
  to: string
  days: number
  /** Cost me something. */
  buys: Entry[]
  /** Also what others paid in full; used for ratings, not for money. */
  all: Entry[]
}
export function scope(entries: Entry[], c: Currency, today: string, setupDate: string): Scope {
  const first = addDays(today, 1 - WINDOW)
  const from = setupDate > first ? (setupDate > today ? today : setupDate) : first
  const all = entries.filter((e) => isBuy(e) && !e.tripId && currencyOf(e.account!) === c && e.date >= from && e.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
  return { from, to: today, days: daysBetween(from, today) + 1, all, buys: all.filter((e) => ownCost(e) > 0) }
}
/** What is still missing, as one sentence; null when there is enough. */
function missing(s: Scope, buys: number, days: number): Locked | null {
  const parts = [s.buys.length < buys && plural(buys - s.buys.length, 'purchase'), s.days < days && plural(days - s.days, 'day')].filter(Boolean)
  return parts.length ? { locked: `Needs ${parts.join(' and ')}.` } : null
}

/* When */
export interface Weekdays { average: number[]; weekendShare: number; weekendUsual: number; ids: string[] }
export function weekdays(s: Scope): Weekdays | Locked {
  const lock = missing(s, MIN, 14)
  if (lock) return lock
  const totals = Array<number>(7).fill(0), count = Array<number>(7).fill(0)
  for (let d = s.from; d <= s.to; d = addDays(d, 1)) count[mondayFirst(d)]!++
  for (const e of s.buys) totals[mondayFirst(e.date)]! += ownCost(e)
  const avg = totals.map((t, i) => average(t, count[i]!))
  const usual = avg[4]! + avg[5]!
  return {
    average: avg, weekendUsual: usual, weekendShare: Math.round((100 * usual) / Math.max(1, avg.reduce((a, b) => a + b, 0))),
    ids: ids(s.buys.filter((e) => [4, 5].includes(mondayFirst(e.date)))),
  }
}
export interface Moment { time: TimeOfDay; day: number; cents: number; ids: string[] }
export function heatMap(s: Scope): { cells: number[][]; top: Moment[] } | Locked {
  const timed = s.buys.filter((e) => e.time)
  if (timed.length < MIN) return { locked: `Add the time of day to ${plural(MIN - timed.length, 'purchase')}.` }
  const all = TIMES.flatMap((time) => [0, 1, 2, 3, 4, 5, 6].map((day): Moment => {
    const list = timed.filter((e) => e.time === time && mondayFirst(e.date) === day)
    return { time, day, cents: sum(list), ids: ids(list) }
  }))
  return {
    cells: TIMES.map((_, i) => all.slice(i * 7, i * 7 + 7).map((m) => m.cents)),
    top: all.filter((m) => m.cents > 0).sort((a, b) => b.cents - a.cents).slice(0, 3),
  }
}
const weekOf = (day: string) => Math.min(3, Math.floor((Number(day.slice(8)) - 1) / 7))
/** Days 1-7, 8-14, 15-21 and the rest, as cost per seven days so the longer last part compares fairly. */
export function weeksOfMonth(s: Scope): { perWeek: number[]; top: number; ids: string[] } | Locked {
  const lock = missing(s, MIN, 28)
  if (lock) return lock
  const totals = [0, 0, 0, 0], days = [0, 0, 0, 0]
  for (let d = s.from; d <= s.to; d = addDays(d, 1)) days[weekOf(d)]!++
  for (const e of s.buys) totals[weekOf(e.date)]! += ownCost(e)
  const perWeek = totals.map((t, i) => average(7 * t, days[i]!))
  const top = perWeek.indexOf(Math.max(...perWeek))
  return { perWeek, top, ids: ids(s.buys.filter((e) => weekOf(e.date) === top)) }
}
/** Cost per day in the week after money arrives, against all other days. */
export function afterMoney(entries: Entry[], c: Currency, s: Scope): { after: number; other: number; ids: string[] } | Locked {
  const arrivals = entries.filter((e) => e.type === 'money-in' && currencyOf(e.account!) === c && e.date >= s.from && addDays(e.date, 6) <= s.to)
  if (arrivals.length < 2) return { locked: `Needs money to come in ${plural(2 - arrivals.length, 'time')}, and a week after that.` }
  const lock = missing(s, MIN, 21)
  if (lock) return lock
  const near = new Set(arrivals.flatMap((e) => [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(e.date, n))))
  if (s.days - near.size < 7) return { locked: 'Money comes in too often to compare with other days.' }
  const list = s.buys.filter((e) => near.has(e.date))
  return { after: average(sum(list), near.size), other: average(sum(s.buys) - sum(list), s.days - near.size), ids: ids(list) }
}

/* Where */
export interface Slice { category: string | null; cents: number; ids: string[] }
/** Own cost per category between two days, bills included. */
export function byCategory(entries: Entry[], c: Currency, from: string, to: string): Slice[] {
  const map = new Map<string | null, Slice>()
  for (const e of entries) {
    if (e.date < from || e.date > to || ownCost(e) <= 0 || currencyOf(e.account!) !== c) continue
    const k = e.category ?? null
    const x = map.get(k) ?? { category: k, cents: 0, ids: [] }
    x.cents += ownCost(e)
    x.ids.push(e.id)
    map.set(k, x)
  }
  return [...map.values()].sort((a, b) => b.cents - a.cents)
}
export interface Change { category: string | null; now: number; before: number; diff: number; ids: string[] }
/** A month that is still going is compared with the same days of the month before. */
export function compareMonths(entries: Entry[], c: Currency, month: string, today: string, setupDate: string): { previous: string; sameDays: boolean; changes: Change[] } | Locked {
  const first = `${month}-01`
  const before = addMonths(first, -1)
  if (setupDate > before) {
    const from = setupDate.endsWith('-01') ? setupDate : addMonths(`${setupDate.slice(0, 7)}-01`, 1)
    return { locked: `Needs two whole months. The first comparison comes in ${monthName(addMonths(from, 1).slice(0, 7))}.` }
  }
  const sameDays = month === today.slice(0, 7) && today < monthEnd(month)
  const end = monthEnd(before.slice(0, 7))
  const upTo = sameDays ? `${before.slice(0, 8)}${today.slice(8)}` : end
  const now = byCategory(entries, c, first, monthEnd(month)), old = byCategory(entries, c, before, upTo < end ? upTo : end)
  const keys = new Set([...now, ...old].map((x) => x.category))
  const find = (l: Slice[], k: string | null) => l.find((x) => x.category === k)
  const changes = [...keys].map((k): Change => {
    const a = find(now, k), b = find(old, k)
    return { category: k, now: a?.cents ?? 0, before: b?.cents ?? 0, diff: (a?.cents ?? 0) - (b?.cents ?? 0), ids: [...(a?.ids ?? []), ...(b?.ids ?? [])] }
  }).filter((x) => x.diff !== 0).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
  return { previous: before.slice(0, 7), sameDays, changes }
}
/** Everything that was my own cost in a month, also what I left out of the budget. */
export const monthOut = (entries: Entry[], c: Currency, month: string, s?: SetupInfo) =>
  monthSpent(entries.map((e) => (e.leaveOut ? { ...e, leaveOut: false } : e)), c, month, s)

export function trend(entries: Entry[], c: Currency, month: string, s: SetupInfo): { month: string; cents: number }[] | Locked {
  const list = [-3, -2, -1, 0].map((n) => addMonths(`${month}-01`, n).slice(0, 7)).filter((m) => m >= s.setupDate.slice(0, 7))
  if (list.length < 2) return { locked: `Shows from ${monthName(addMonths(`${s.setupDate.slice(0, 7)}-01`, 1).slice(0, 7))}, when there are two months.` }
  return list.map((m) => ({ month: m, cents: monthOut(entries, c, m, s) }))
}
export interface Habit { kind: 'note' | 'category'; key: string; label: string; times: number; cents: number; yearly: number; average: number; ids: string[] }
/** Needs, like groceries, are never called a leak or something to skip. */
const notNeeded = (e: Entry) => e.need !== 'need'
/** Things bought at least 4 times, and categories used at least 8 times, carried on for a year. */
export function habits(s: Scope, withoutNeeds = false): Habit[] | Locked {
  const lock = missing(s, MIN, 28)
  if (lock) return lock
  const group = (kind: Habit['kind'], least: number, key: (e: Entry) => string | null) => {
    const map = new Map<string, Entry[]>()
    for (const e of s.buys) { const k = withoutNeeds && !notNeeded(e) ? null : key(e); if (k) map.set(k, [...(map.get(k) ?? []), e]) }
    return [...map].filter(([, l]) => l.length >= least).map(([k, l]): Habit => ({
      kind, key: k, label: kind === 'note' ? l[l.length - 1]!.note : k, times: l.length, cents: sum(l),
      yearly: average(365 * sum(l), s.days), average: average(sum(l), l.length), ids: ids(l),
    }))
  }
  const categories = group('category', 8, (e) => e.category ?? null)
  // A category that is only one thing would be the same line twice.
  const notes = group('note', 4, (e) => plainNote(e.note) || null).filter((n) => !categories.some((c) => c.cents === n.cents && c.times === n.times))
  // Small habits are about how often; the yearly list is about how much.
  return [...categories, ...notes].sort((a, b) => (withoutNeeds && b.times - a.times) || b.yearly - a.yearly).slice(0, 6)
}

/* Worth it */
export interface Rating { category: string | null; share: number; count: number; of: number; ids: string[] }
export interface Feel { shares: [number, number, number]; idsBy: [string[], string[], string[]]; loved: Rating[]; regretted: Rating[]; regretCents: number }
const WORTH = ['worth', 'meh', 'regret'] as const
export function feel(s: Scope): Feel | Locked {
  const rated = s.all.filter((e) => e.worth)
  if (rated.length < MIN) return { locked: `Rate ${plural(MIN - rated.length, 'purchase')}.` }
  const by = WORTH.map((w) => rated.filter((e) => e.worth === w))
  const rate = (w: 'worth' | 'regret', least: number, minShare: number) =>
    [...new Set(rated.map((e) => e.category ?? null))].map((category): Rating => {
      const of = rated.filter((e) => (e.category ?? null) === category), hit = of.filter((e) => e.worth === w)
      return { category, count: hit.length, of: of.length, share: Math.round((100 * hit.length) / of.length), ids: ids(hit) }
    }).filter((r) => r.of >= 3 && r.count >= least && r.share >= minShare).sort((a, b) => b.share - a.share || b.count - a.count).slice(0, 3)
  return {
    shares: percents(by.map((l) => l.length)) as Feel['shares'], idsBy: by.map(ids) as Feel['idsBy'],
    loved: rate('worth', 2, 60), regretted: rate('regret', 2, 30), regretCents: sum(by[2]!),
  }
}
export interface Part { label: string; cents: number; share: number; ids: string[] }
/** Money by need, want and treat. A treat is counted once, as a treat. */
export function needWantTreat(s: Scope): Part[] | Locked {
  const kind = (e: Entry) => (e.treat ? 'Treat' : e.need === 'need' ? 'Need' : e.need === 'want' ? 'Want' : null)
  const known = s.buys.filter(kind)
  if (known.length < MIN) return { locked: `Mark need or want on ${plural(MIN - known.length, 'purchase')}.` }
  const lists = ['Need', 'Want', 'Treat'].map((k) => known.filter((e) => kind(e) === k))
  const shares = percents(lists.map(sum))
  return lists.map((l, i) => ({ label: ['Need', 'Want', 'Treat'][i]!, cents: sum(l), share: shares[i]!, ids: ids(l) }))
}
export function impulse(s: Scope): { share: number; cents: number; count: number; night: { count: number; cents: number; ids: string[] }; ids: string[] } | Locked {
  const known = s.buys.filter((e) => e.how)
  if (known.length < MIN) return { locked: `Mark planned or impulse on ${plural(MIN - known.length, 'purchase')}.` }
  const hit = known.filter((e) => e.how === 'impulse'), night = hit.filter((e) => e.time === 'night')
  return { share: percents([sum(hit), sum(known) - sum(hit)])[0]!, cents: sum(hit), count: hit.length, night: { count: night.length, cents: sum(night), ids: ids(night) }, ids: ids(hit) }
}

/* Triggers */
export interface MoodRow { mood: Mood | null; average: number; count: number; ids: string[] }
/** Average purchase per mood with at least 3 purchases. A null mood is everything without one. */
export function moods(s: Scope): MoodRow[] | Locked {
  const known = s.buys.filter((e) => e.mood)
  if (known.length < MIN) return { locked: `Add a mood to ${plural(MIN - known.length, 'purchase')}.` }
  return [...MOODS, null].map((mood): MoodRow => {
    const l = s.buys.filter((e) => (e.mood ?? null) === mood)
    return { mood, average: average(sum(l), l.length), count: l.length, ids: ids(l) }
  }).filter((r) => r.count >= 3).sort((a, b) => b.average - a.average)
}
export function examEffect(s: Scope, weeks: ExamWeek[]): { exam: number; other: number; category: { category: string | null; exam: number; other: number } | null; ids: string[] } | Locked {
  if (!weeks.length) return { locked: 'Mark your exam dates below.' }
  const inExam = (d: string) => weeks.some((w) => d >= w.from && d <= w.to)
  let days = 0
  for (let d = s.from; d <= s.to; d = addDays(d, 1)) if (inExam(d)) days++
  if (days < 5) return { locked: `Needs ${plural(5 - days, 'exam day')} to pass.` }
  if (s.days - days < 14) return { locked: `Needs ${plural(14 - s.days + days, 'normal day')} to compare with.` }
  const lock = missing(s, MIN, 0)
  if (lock) return lock
  const during = s.buys.filter((e) => inExam(e.date)), rest = s.buys.filter((e) => !inExam(e.date))
  // The category that grows most, as cost per seven days.
  const week = (l: Entry[], k: string | null, n: number) => average(7 * sum(l.filter((e) => (e.category ?? null) === k)), n)
  const rows = [...new Set(during.map((e) => e.category ?? null))].filter((k) => during.filter((e) => (e.category ?? null) === k).length >= 2)
    .map((category) => ({ category, exam: week(during, category, days), other: week(rest, category, s.days - days) }))
    .filter((r) => r.exam > r.other).sort((a, b) => b.exam - b.other - (a.exam - a.other))
  return { exam: average(sum(during), days), other: average(sum(rest), s.days - days), category: rows[0] ?? null, ids: ids(during) }
}

/* Forecast */
export interface Forecast {
  /** Everyday cost per day over the last days. */
  pace: number
  paceDays: number
  estimate: number
  /** Budget minus the estimate; below zero means over. */
  left: number
  /** Own cost so far, day by day from the 1st to today. */
  soFar: number[]
  ids: string[]
}
/** This month so far, plus my usual everyday pace for the days after today, plus bills still to come. */
export function forecast(entries: Entry[], c: Currency, today: string, budget: number, upcoming: number, s: SetupInfo): Forecast | Locked {
  const p = paceScope(entries, c, today, s.setupDate)
  const lock = missing(p, MIN, 14)
  if (lock) return lock
  const month = today.slice(0, 7), first = `${month}-01`
  const counted = p.buys.filter((e) => !e.leaveOut)
  const after = daysBetween(today, monthEnd(month))
  const spent = monthSpent(entries, c, month, s)
  const estimate = spent + upcoming + average(sum(counted) * after, p.days)
  const soFar: number[] = []
  const own = entries.filter((e) => e.date >= first && e.date <= today && !e.leaveOut && ownCost(e) !== 0 && currencyOf(e.account!) === c)
  const typed = spent - sum(own.filter((e) => !(e.beforeStart && s.setupDate.startsWith(month) && s.spentBeforeSetup[c] > 0)))
  for (let d = first; d <= today; d = addDays(d, 1)) {
    const known = sum(own.filter((e) => e.date <= d && !(e.beforeStart && typed > 0)))
    // What was typed at setup has no days of its own, so it appears on the setup day.
    soFar.push(known + (d >= s.setupDate ? typed : 0))
  }
  return { pace: average(sum(counted), p.days), paceDays: p.days, estimate, left: budget - estimate, soFar, ids: ids(counted) }
}
/** The last 28 days are close enough to now, and always hold four of each weekday. */
const paceScope = (entries: Entry[], c: Currency, today: string, setupDate: string) => {
  const first = addDays(today, -27)
  return scope(entries, c, today, setupDate > first ? setupDate : first)
}
export interface LimitForecast { category: string; spent: number; limit: number; over: boolean; days: number; ids: string[] }
/** Limits already passed, or on the way to being passed this month. */
export function limitForecast(entries: Entry[], c: Currency, today: string, setupDate: string, limits: { category: string; cents: number }[]): LimitForecast[] {
  const p = paceScope(entries, c, today, setupDate)
  const month = today.slice(0, 7)
  const now = byCategory(entries.filter((e) => !e.tripId), c, `${month}-01`, today)
  return limits.flatMap((l): LimitForecast[] => {
    const x = now.find((n) => n.category === l.category)
    const spent = x?.cents ?? 0
    const base = { category: l.category, spent, limit: l.cents, ids: x?.ids ?? [] }
    if (spent > l.cents) return [{ ...base, over: true, days: 0 }]
    const list = p.buys.filter((e) => e.category === l.category)
    if (missing(p, MIN, 14) || list.length < 3) return []
    const days = Math.max(1, Math.ceil(((l.cents - spent) * p.days) / sum(list)))
    return days <= daysBetween(today, monthEnd(month)) ? [{ ...base, over: false, days }] : []
  }).sort((a, b) => a.days - b.days)
}
export type Afford = { answer: 'yes'; perDay: number; daysLeft: number } | { answer: 'over'; by: number } | { answer: 'balance'; holds: number } | { answer: 'no-budget'; after: number }
export function canAfford(price: number, balance: number, budget: number, spent: number, upcoming: number, today: string): Afford {
  if (price > balance) return { answer: 'balance', holds: balance }
  if (budget <= 0) return { answer: 'no-budget', after: balance - price }
  const left = budget - spent - upcoming - price
  const daysLeft = daysBetween(today, monthEnd(today.slice(0, 7))) + 1
  return left < 0 ? { answer: 'over', by: -left } : { answer: 'yes', perDay: Math.floor(left / daysLeft), daysLeft }
}
/** Saving once a month from a month from now, up to the chosen day. */
export function savingsBy(balance: number, perMonth: number, today: string, date: string): { times: number; total: number } {
  let times = 0
  while (times < 600 && addMonths(today, times + 1) <= date) times++
  return { times, total: balance + times * perMonth }
}

/* Monthly story */
export interface Story {
  month: string
  soFar: boolean
  in: number
  out: number
  kept: number
  inIds: string[]
  outIds: string[]
  buys: number
  noSpendDays: number
  longestRun: number
  biggestDay: { day: string; cents: number; ids: string[] } | null
  biggestBuy: Entry | null
  /** Null while months can't be compared. */
  down: Change | null
  up: Change | null
  /** The category bought most often, at least 4 times, not counting needs. */
  often: { category: string; times: number; cents: number; ids: string[] } | null
  regrets: { count: number; cents: number; ids: string[] }
}
export function story(entries: Entry[], c: Currency, month: string, today: string, quiet: string[], s: SetupInfo): Story {
  const end = monthEnd(month), first = `${month}-01`
  const inside = entries.filter((e) => e.date.startsWith(month) && e.date <= today && e.account !== undefined && currencyOf(e.account) === c)
  const buys = inside.filter((e) => isBuy(e) && ownCost(e) > 0)
  const group = <K,>(key: (e: Entry) => K) => {
    const m = new Map<K, Entry[]>()
    for (const e of buys) m.set(key(e), [...(m.get(key(e)) ?? []), e])
    return [...m]
  }
  const days = group((e) => e.date).sort((a, b) => sum(b[1]) - sum(a[1]))[0]
  // A no-spend day is about all my money, so a purchase in the other currency breaks it too.
  const spentOn = new Set(entries.filter(isBuy).map((e) => e.date))
  const free = new Set(quiet.filter((d) => d >= first && d <= end && !spentOn.has(d)))
  let run = 0, longest = 0
  for (let d = first; d <= end; d = addDays(d, 1)) { run = free.has(d) ? run + 1 : 0; longest = Math.max(longest, run) }
  const often = group((e) => (notNeeded(e) && !e.tripId ? (e.category ?? null) : null)).filter(([k, l]) => k !== null && l.length >= 4).sort((a, b) => b[1].length - a[1].length || sum(b[1]) - sum(a[1]))[0]
  const change = compareMonths(entries, c, month, today, s.setupDate)
  const changes = isLocked(change) ? [] : change.changes
  const regrets = buys.filter((e) => e.worth === 'regret')
  const got = monthIn(entries, c, month), out = monthOut(entries, c, month, s)
  return {
    month, soFar: month === today.slice(0, 7) && today < end, in: got, out, kept: got - out, buys: buys.length,
    inIds: ids(inside.filter((e) => e.type === 'money-in')), outIds: ids(inside.filter((e) => ownCost(e) > 0)),
    noSpendDays: free.size, longestRun: longest, biggestDay: days ? { day: days[0], cents: sum(days[1]), ids: ids(days[1]) } : null,
    biggestBuy: [...buys].sort((a, b) => ownCost(b) - ownCost(a))[0] ?? null,
    down: changes.find((x) => x.diff < 0) ?? null, up: changes.find((x) => x.diff > 0) ?? null,
    often: often ? { category: often[0]!, times: often[1].length, cents: sum(often[1]), ids: ids(often[1]) } : null,
    regrets: { count: regrets.length, cents: sum(regrets), ids: ids(regrets) },
  }
}

/** One small thing to try, taken from the strongest pattern. */
export type Idea =
  | { kind: 'weekend'; usual: number; cap: number }
  | { kind: 'regret'; category: string | null; count: number; of: number }
  | { kind: 'habit'; label: string; average: number; category: boolean }
export function idea(s: Scope): Idea | null {
  const f = feel(s), w = weekdays(s), h = habits(s, true)
  if (!isLocked(f) && f.regretted[0]) return { kind: 'regret', category: f.regretted[0].category, count: f.regretted[0].count, of: f.regretted[0].of }
  // Two days of seven are 29%; from 40% the weekend clearly stands out.
  if (!isLocked(w) && w.weekendShare >= 40) return { kind: 'weekend', usual: w.weekendUsual, cap: Math.floor((w.weekendUsual * 4) / 500) * 100 }
  if (!isLocked(h) && h[0]) return { kind: 'habit', label: h[0].label, average: h[0].average, category: h[0].kind === 'category' }
  return null
}
