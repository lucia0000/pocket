import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { addEntries, buyWish, decideWish, labelGoal, moveForChallenge, replaceEntry, transferEntry } from './actions'
import { makeBackup, parseBackup, readAll, restoreBackup } from './backup'
import { completeSetup, PocketDb } from './db'
import { balances, type AccountId, type Entry } from './domain/accounts'
import { addDays } from './domain/dates'
import { scope } from './domain/patterns'
import { emptyDraft, entryFromDraft, type Draft } from './domain/purchase'
import { REPEAT_DEFAULTS, type Recurring } from './domain/repeats'
import {
  aboutSaved, basicCosts, freeSaving, hoursLeft, incomeMonth, inDays, jar, lastDay, noSpend, overLabelled, perMonth, roundUp, roundUps, skippedCents, togetherYearly,
  weekendCap, weekends, whatIfs, type Challenge, type Goal, type Wish,
} from './domain/saving'

const T = '2026-03-31' // a Tuesday
let n = 0
let d: PocketDb
beforeEach(async () => {
  d = new PocketDb(`r${n++}`)
  await completeSetup(d, { start: { 'eur-spending': 10000, 'eur-saving': 5000, 'usd-spending': 0, 'usd-saving': 0 }, budget: { EUR: 31000, USD: 0 }, spent: { EUR: 0, USD: 0 } }, { salt: 'a', hash: 'b', iterations: 1 }, '2026-01-01')
})
const bal = async (a: AccountId) => balances(await d.accounts.toArray(), await d.entries.toArray())[a]
const buy = (date: string, amount: string, over: Partial<Draft> = {}): Entry => entryFromDraft({ ...emptyDraft('EUR', date), amount, note: 'Thing', ...over }, `e${n++}`, n)
const daily = (from: string, count: number, amount: string, over: Partial<Draft> = {}) => Array.from({ length: count }, (_, i) => buy(addDays(from, i), amount, over))
const goal = (over: Partial<Goal> = {}): Goal => ({ id: 'g', name: 'Trip', currency: 'EUR', targetCents: 80000, savedCents: 0, date: null, createdAt: 1, ...over })
const ch = (kind: Challenge['kind'], over: Partial<Challenge> = {}): Challenge => ({ id: 'c', kind, currency: 'EUR', from: '2026-03-02', weekday: null, target: 4, cents: 0, days: [], endedOn: null, ...over })
const wish = (over: Partial<Wish> = {}): Wish => ({ id: 'w', name: 'Lamp', currency: 'EUR', cents: 8900, category: 'home', createdAt: 0, status: 'waiting', decidedOn: null, ...over })

describe('goals', () => {
  it('label part of Saving, never more than it holds, and move nothing', async () => {
    await d.goals.bulkAdd([goal(), goal({ id: 'h', savedCents: 2000 })])
    expect(await labelGoal(d, 'g', 3001)).toBeNull()
    const undo = await labelGoal(d, 'g', 3000)
    expect([freeSaving(await d.goals.toArray(), 'EUR', 5000), await bal('eur-saving'), await labelGoal(d, 'g', 1)]).toEqual([0, 5000, null])
    expect([await labelGoal(d, 'g', -3001), overLabelled(await d.goals.toArray(), 'EUR', 4000)]).toEqual([null, 1000])
    await undo!()
    expect((await d.goals.get('g'))!.savedCents).toBe(0)
  })
  it('a month needed, rounded up', () => {
    expect(perMonth(goal({ savedCents: 34000, date: '2026-09-30' }), T)).toEqual({ months: 6, cents: 7667 })
    expect(perMonth(goal({ date: '2026-04-10' }), T)).toEqual({ months: 1, cents: 80000 })
    expect([perMonth(goal(), T), perMonth(goal({ savedCents: 80000, date: '2026-09-30' }), T), perMonth(goal({ date: T }), T)]).toEqual([null, null, null])
  })
})
describe('wish list', () => {
  it('counts down 48 hours and compares with my budget', () => {
    const h = 3_600_000
    expect([hoursLeft(wish(), -20_000), hoursLeft(wish(), 0), hoursLeft(wish(), 17 * h), hoursLeft(wish(), 47.5 * h), hoursLeft(wish(), 48 * h)]).toEqual([48, 48, 31, 1, 0])
    expect([inDays(8900, 31000, T), inDays(100, 31000, T), inDays(100, 0, T)]).toEqual([9, 0, null])
  })
  it('buying adds the purchase and closes the wish; undo reopens it', async () => {
    await d.wishes.add(wish())
    const undo = await buyWish(d, 'w', buy(T, '89'), T)
    expect([(await d.wishes.get('w'))!.status, await bal('eur-spending')]).toEqual(['bought', 1100])
    await undo()
    expect([(await d.wishes.get('w'))!.status, await bal('eur-spending')]).toEqual(['waiting', 10000])
    await decideWish(d, wish(), 'skipped', T)
    const all = await d.wishes.toArray()
    expect([skippedCents(all, 'EUR'), skippedCents(all, 'EUR', '2026-03'), skippedCents(all, 'EUR', '2026-02'), skippedCents(all, 'USD')]).toEqual([8900, 8900, 0, 0])
  })
})
describe('challenges', () => {
  it('no-spend Tuesdays count only what I confirmed', () => {
    const c = ch('no-spend', { weekday: 1 }) // 3, 10, 17, 24 March
    const r = noSpend(c, [buy('2026-03-10', '5')], ['2026-03-03', '2026-03-10', '2026-03-04'], '2026-03-24')
    expect([r.done, r.ask, lastDay(c)]).toEqual([['2026-03-03'], ['2026-03-17', '2026-03-24'], '2026-03-29'])
  })
  it('weekend cap adds Friday and Saturday', () => {
    const c = ch('weekend', { cents: 3500 })
    expect([weekends(c)[0], weekends(ch('weekend', { from: '2026-03-07' }))[0], lastDay(c)]).toEqual(['2026-03-06', '2026-03-13', '2026-03-28'])
    const r = weekendCap(c, [buy('2026-03-06', '20'), buy('2026-03-07', '15'), buy('2026-03-08', '99'), buy('2026-03-13', '36')], '2026-03-20')
    expect(r.map((x) => [x.cents, x.state])).toEqual([[3500, 'kept'], [3600, 'over'], [0, 'now'], [0, 'later']])
  })
  it('52-week jar: full is 1,378 and gentle is 689', async () => {
    const total = (unit: number) => Array.from({ length: 52 }, (_, i) => (i + 1) * unit).reduce((a, b) => a + b, 0)
    expect([total(100), total(50)]).toEqual([137800, 68900])
    const c = ch('jar', { cents: 100 }) // started 2 March, so 16 March is week 3
    const day = '2026-03-16'
    expect(jar(c, [], day)).toEqual({ done: 0, moved: 0, week: 3, next: 100 })
    const both = await Promise.all([moveForChallenge(d, c, 100, 'Jar, week 1', day), moveForChallenge(d, c, 100, 'Jar, week 1', day)])
    expect(both.filter(Boolean)).toHaveLength(1)
    expect([await bal('eur-spending'), await bal('eur-saving'), jar(c, await d.entries.toArray(), day).next]).toEqual([9900, 5100, 200])
    await both.find(Boolean)!()
    expect(jar(c, await d.entries.toArray(), day).done).toBe(0)
  })
  it('round-up keeps a total to move, and editing the transfer keeps it linked', async () => {
    expect([450, 500, 1, 999].map(roundUp)).toEqual([50, 0, 99, 1])
    const c = ch('round-up')
    await addEntries(d, [buy('2026-03-03', '4.50'), buy('2026-03-04', '5'), buy('2026-03-01', '1.10'), buy('2026-03-05', '2.20', { account: 'eur-saving' })])
    expect(roundUps(c, await d.entries.toArray())).toEqual({ count: 1, toMove: 50, moved: 0 })
    await moveForChallenge(d, c, 50, 'Round-ups', T)
    await addEntries(d, [buy(T, '9.99')])
    const all = await d.entries.toArray(), moved = all.find((e) => e.type === 'transfer')!
    expect(roundUps(c, all)).toEqual({ count: 2, toMove: 1, moved: 50 })
    await replaceEntry(d, transferEntry({ from: 'eur-spending', to: 'eur-saving', outCents: 40, inCents: 40, date: T, note: '' }, moved))
    expect(roundUps(c, await d.entries.toArray()).toMove).toBe(11)
  })
  it('guesses savings only from my own usual costs', () => {
    const s = scope([...daily('2026-01-01', 90, '3', { category: 'coffee' })], 'EUR', T, '2026-01-01')
    expect([aboutSaved(ch('no-spend', { weekday: 1 }), s, 3), aboutSaved(ch('coffee'), s, 2), aboutSaved(ch('coffee'), scope([], 'EUR', T, '2026-01-01'), 2)]).toEqual([900, 600, null])
  })
})
describe('what if', () => {
  const sub: Recurring = { ...REPEAT_DEFAULTS, id: 's', kind: 'purchase', note: 'Music', amountCents: 1000, account: 'eur-spending', category: null, need: null, nextDate: T, day: 31, active: true, snoozedOn: null, subscription: true }
  const s = scope([...daily('2026-01-01', 90, '4', { note: 'Matcha', category: 'coffee', need: 'want', worth: 'regret', how: 'impulse' }), ...daily('2026-01-01', 90, '9', { note: 'Lunch', category: 'food', need: 'need' })], 'EUR', T, '2026-01-01')
  it('uses my habits and never asks me to halve a need', () => {
    const list = whatIfs(s, [sub], [{ id: 'o', name: 'Taxi', currency: 'EUR', cents: 800, perWeek: 1 }], 'EUR')
    // 90 coffees at 4 = 360 in 90 days, 1,460 a year
    expect(list.map((x) => [x.key, x.yearly])).toEqual([['sub:s', 12000], ['half:category:coffee', 73000], ['weekend', 8436], ['regret', 146000], ['impulse', 73000], ['own:o', 41600]])
  })
  it('counts a purchase once when two ideas share it', () => {
    const list = whatIfs(s, [sub], [], 'EUR')
    expect(togetherYearly(list.filter((x) => ['half', 'impulse'].includes(x.kind)), s)).toBe(73000)
    expect(togetherYearly(list, s)).toBe(146000 + 12000)
    expect(togetherYearly([], s)).toBe(0)
  })
})
it('lesson numbers', () => {
  const list: Entry[] = [
    { id: 'i', type: 'money-in', date: '2026-02-01', note: '', amountCents: 62000, account: 'eur-spending', postings: [], createdAt: 1, updatedAt: 1 },
    transferEntry({ from: 'eur-spending', to: 'eur-saving', outCents: 12000, inCents: 12000, date: '2026-02-02', note: '' }),
    transferEntry({ from: 'eur-saving', to: 'eur-spending', outCents: 2000, inCents: 2000, date: '2026-02-03', note: '' }),
    buy('2026-02-04', '200', { need: 'need' }), buy('2026-02-05', '100', { need: 'want' }), buy('2026-02-06', '20'),
  ]
  expect(incomeMonth(list, 'EUR', T)).toEqual({ month: '2026-02', in: 62000, saved: 10000, needs: 20000, wants: 10000, unmarked: 2000, rest: 30000 })
  expect(incomeMonth(list, 'USD', T)).toBeNull()
  expect(basicCosts(list, 'EUR', scope(list, 'EUR', T, '2026-01-01'))).toBe(6667)
  expect(basicCosts(list, 'EUR', scope(list, 'EUR', '2026-01-10', '2026-01-01'))).toBeNull()
})
it('updates from stage 5, and backs up everything new', async () => {
  await d.entries.add(buy(T, '5'))
  const { goals: _3, wishes: _4, challenges: _5, ideas: _6, trips: _t0, bigCosts: _t1, lasting: _t2, gifts: _t3, useful: _t4, sales: _t5, reminders: _t6, discounts: _t7, ...v5 } = await readAll(d)
  const old = new Dexie('old5')
  old.version(5).stores({
    accounts: 'id', entries: 'id, date, type', budgets: 'id, [currency+month]', settings: 'id', device: 'key', categories: 'id', shortcuts: 'id',
    recurring: 'id', limits: 'id', quietDays: 'id', checkIns: 'id', bills: 'id', examWeeks: 'id',
  })
  for (const [t, rows] of Object.entries(v5)) await old.table(t).bulkAdd(rows)
  old.close()
  const all = await readAll(new PocketDb('old5'))
  expect(all).toEqual({ ...v5, goals: [], wishes: [], challenges: [], ideas: [], trips: [], bigCosts: [], lasting: [], gifts: [], useful: [], sales: [], reminders: [], discounts: [] })
  expect(parseBackup(JSON.stringify({ app: 'pocket', schema: 5, exportedAt: '2026-01-03T10:00:00.000Z', data: v5 })).data).toEqual(all)
  await d.goals.add(goal({ date: '2026-09-01' })); await d.wishes.add(wish()); await d.challenges.add(ch('coffee', { days: [T] })); await d.ideas.add({ id: 'o', name: 'Taxi', currency: 'EUR', cents: 800, perWeek: 1 })
  const file = JSON.stringify(makeBackup(await readAll(d)))
  const fresh = new PocketDb('new6')
  await restoreBackup(fresh, parseBackup(file))
  expect(await readAll(fresh)).toEqual(await readAll(d))
  const bad = (change: (x: any) => void) => { const b = JSON.parse(file); change(b.data); return () => parseBackup(JSON.stringify(b)) }
  for (const change of [(x: any) => (x.goals[0].savedCents = -1), (x: any) => (x.wishes[0].status = 'x'), (x: any) => (x.challenges[0].days = ['2026-02-31']), (x: any) => (x.ideas[0].perWeek = 0.5)]) expect(bad(change)).toThrow()
})
