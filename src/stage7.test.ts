import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { addEntries, deleteTrip, labelGoal, replaceEntry, sellThing, setAsideFor, settle, transferEntry } from './actions'
import { makeBackup, parseBackup, readAll, restoreBackup } from './backup'
import { completeSetup, PocketDb } from './db'
import { balances, type AccountId, type Entry } from './domain/accounts'
import { safeToSpend } from './domain/budget'
import { addDays } from './domain/dates'
import { monthOut, scope } from './domain/patterns'
import { ious } from './domain/people'
import { categoryTotals, draftFromEntry, emptyDraft, entryFromDraft, monthSpent, ownCost, type Draft } from './domain/purchase'
import { REPEAT_DEFAULTS, type Recurring } from './domain/repeats'
import { asideTotal, costAside, costMonthly, costRest, earned, flatMonthly, giftNext, makeItLast, myPart, nextReminder, perUse, saleEntry, type BigCost, type Gift, type Sale } from './domain/student'
import { onTrip, readNames, splitExpense, tripExpenseEntries, tripOn, tripProblem, viewTrip, type Trip, type TripExpense } from './domain/trips'

const T = '2026-03-11'
let n = 0
let d: PocketDb
beforeEach(async () => {
  d = new PocketDb(`t${n++}`)
  await completeSetup(d, { start: { 'eur-spending': 50000, 'eur-saving': 10000, 'usd-spending': 0, 'usd-saving': 0 }, budget: { EUR: 40000, USD: 0 }, spent: { EUR: 0, USD: 0 } }, { salt: 'a', hash: 'b', iterations: 1 }, '2026-01-01')
})
const id = () => `i${n++}`
const all = () => d.entries.toArray()
const bal = async (a: AccountId) => balances(await d.accounts.toArray(), await all())[a]
const buy = (date: string, amount: string, over: Partial<Draft> = {}): Entry => entryFromDraft({ ...emptyDraft('EUR', date), amount, note: 'Thing', ...over }, id(), n)
const trip: Trip = { id: 'lis', name: 'Lisbon', currency: 'EUR', from: '2026-03-10', to: '2026-03-13', cents: 40000, friends: ['Marta', 'Ana'], createdAt: 1 }
const spend = (over: Partial<TripExpense> = {}) => tripExpenseEntries({ trip, cents: 6000, note: 'Dinner', part: 'food', category: 'food', need: 'want', date: T, friends: [], paidBy: null, account: 'eur-spending', beforeStart: false, ...over }, id, 100)
const cost = (over: Partial<BigCost> = {}): BigCost => ({ id: 'fl', name: 'Flight home', currency: 'EUR', cents: 9000, date: '2026-06-20', category: 'travel', createdAt: 1, ...over })
const rep = (over: Partial<Recurring>): Recurring => ({ ...REPEAT_DEFAULTS, id: id(), kind: 'purchase', note: 'Rent', amountCents: 10000, account: 'eur-spending', category: 'home', need: 'need', nextDate: '2026-04-01', day: 1, active: true, snoozedOn: null, ...over })

describe('trips', () => {
  it('left, day and left per day, today included', () => {
    const list = [...spend({ cents: 9600, part: 'stay' }), ...spend({ cents: 5800 }), ...spend({ cents: 3400, part: 'around' }), ...spend({ cents: 2600, part: 'fun' })]
    const v = viewTrip(trip, list, T)
    expect([v.state, v.spent, v.left, v.day, v.days, v.daysLeft, v.perDay]).toEqual(['now', 21400, 18600, 2, 4, 3, 6200])
    expect(v.parts.map((p) => p.cents)).toEqual([9600, 5800, 3400, 2600])
    expect([viewTrip(trip, [], '2026-03-08').startsIn, viewTrip(trip, [], '2026-03-08').perDay, viewTrip(trip, [], '2026-03-14').state]).toEqual([2, 10000, 'over'])
    expect([tripOn([trip], 'EUR', T)?.id, tripOn([trip], 'USD', T), tripOn([trip], 'EUR', '2026-03-14')]).toEqual(['lis', undefined, undefined])
  })
  it('stays out of the budget, limits and everyday patterns, but not out of the month’s total', () => {
    const list = [...spend(), buy(T, '10', { category: 'food' })], s = { setupDate: '2026-01-01', spentBeforeSetup: { EUR: 0, USD: 0 } }
    expect(monthSpent(list, 'EUR', '2026-03')).toBe(1000)
    expect(safeToSpend(40000, list, [], 'EUR', T, s).spentToday).toBe(1000)
    expect(categoryTotals(list, 'EUR', '2026-03')).toEqual([['food', 1000]])
    expect(scope(list, 'EUR', T, '2026-01-01').buys).toHaveLength(1)
    expect(monthOut(list, 'EUR', '2026-03', s)).toBe(7000)
  })
  it('splits equally between several friends, to the cent', async () => {
    const list = spend({ cents: 10000, friends: ['Marta', 'Ana'] })
    await addEntries(d, list)
    expect(list.map((e) => [e.note, e.amountCents, e.payback?.name, e.payback?.cents, ownCost(e)])).toEqual([['Dinner', 6667, 'Marta', 3333, 3334], ['Dinner (Ana’s part)', 3333, 'Ana', 3333, 0]])
    expect([await bal('eur-spending'), viewTrip(trip, list, T).spent]).toEqual([40000, 3334])
    expect(viewTrip(trip, list, T).owed.map((o) => [o.person, o.owes, o.cents])).toEqual([['Marta', 'they', 3333], ['Ana', 'they', 3333]])
  })
  it('a friend paid: only my part counts, and no balance moves', async () => {
    const [mine] = spend({ cents: 10000, friends: ['Marta', 'Ana'], paidBy: 'Marta' }), [whole] = spend({ paidBy: 'Marta' })
    await addEntries(d, [mine!, whole!])
    expect([mine!.type, mine!.amountCents, whole!.amountCents, await bal('eur-spending'), viewTrip(trip, await all(), T).spent]).toEqual(['debt', 3333, 6000, 50000, 9333])
    expect([ious(await all()).every((i) => i.owes === 'me'), monthSpent(await all(), 'EUR', '2026-03')]).toEqual([true, 0])
    expect(splitExpense({ cents: 1000, friends: [], paidBy: null })).toEqual({ each: 1000, mine: 1000 })
  })
  it('written-off money stays with the trip, also when the purchase leaves it', async () => {
    const [e] = spend({ friends: ['Marta'] })
    await addEntries(d, [e!])
    await settle(d, [{ type: 'write-off', target: e!.id, currency: 'EUR', cents: 3000, person: 'Marta', label: 'Dinner', date: T, category: 'food' }])
    expect([viewTrip(trip, await all(), T).spent, monthSpent(await all(), 'EUR', '2026-03')]).toEqual([6000, 0])
    const undo = await replaceEntry(d, entryFromDraft({ ...draftFromEntry(e!), tripId: null }, e!.id, 200, e))
    expect([viewTrip(trip, await all(), T).spent, monthSpent(await all(), 'EUR', '2026-03')]).toEqual([0, 6000])
    await undo()
    expect([viewTrip(trip, await all(), T).spent, monthSpent(await all(), 'EUR', '2026-03')]).toEqual([6000, 0])
  })
  it('deleting a trip keeps its purchases and the budget; undo brings it back', async () => {
    await d.trips.add(trip); await addEntries(d, spend())
    const before = await readAll(d), undo = await deleteTrip(d, 'lis')
    expect([(await all())[0]!.tripId, monthSpent(await all(), 'EUR', '2026-03'), await d.trips.count(), await bal('eur-spending')]).toEqual([undefined, 0, 0, 44000])
    await undo()
    expect(await readAll(d)).toEqual(before)
  })
  it('editing keeps the trip, and small checks', () => {
    const [e] = spend()
    expect(entryFromDraft(draftFromEntry(e!), e!.id, e!.updatedAt, e)).toEqual(e)
    expect(draftFromEntry(e!).leaveOut).toBe(false)
    expect(onTrip(buy(T, '1', { leaveOut: true }), undefined, null).leaveOut).toBe(true)
    expect(readNames(' Marta, ana,marta ,, Ana ')).toEqual(['Marta', 'ana'])
    expect([tripProblem(trip), tripProblem({ ...trip, to: '2026-03-01' }), tripProblem({ ...trip, cents: 0 })]).toEqual([null, 'The last day is before the first', 'Type a budget above zero'])
  })
})
describe('big costs', () => {
  it('sets money aside once, and paying it clears that', async () => {
    const c = cost()
    await d.bigCosts.add(c)
    expect(costMonthly(c, [], T)).toBe(3000) // 90 in 3 whole months
    const both = await Promise.all([setAsideFor(d, c, 3000, 0, T), setAsideFor(d, c, 3000, 0, T)])
    expect(both.filter(Boolean)).toHaveLength(1)
    expect([await bal('eur-spending'), await bal('eur-saving'), costAside(c, await all()), costRest(c, await all()), asideTotal([c], await all(), 'USD')]).toEqual([47000, 13000, 3000, 6000, 0])
    const moved = (await all())[0]!
    await replaceEntry(d, transferEntry({ from: 'eur-spending', to: 'eur-saving', outCents: 2000, inCents: 2000, date: T, note: '' }, moved))
    expect(costAside(c, await all())).toBe(2000)
    // Goals can't use what is put aside: 120 in Saving, 20 of it for the flight.
    await d.goals.add({ id: 'g', name: 'Trip', currency: 'EUR', targetCents: 90000, savedCents: 0, date: null, createdAt: 1 })
    expect(await labelGoal(d, 'g', 10001)).toBeNull()
    expect(await labelGoal(d, 'g', 10000)).not.toBeNull()
    await addEntries(d, [{ ...buy(T, '90', { leaveOut: true }), bigCostId: 'fl' }])
    expect([costAside(c, await all()), costRest(c, await all()), await setAsideFor(d, c, 100, 0, T)]).toEqual([0, 0, null])
  })
})
it('make it last: balance plus money in, minus bills, big costs and trips', async () => {
  const rows = [rep({}), rep({ kind: 'money-in', amountCents: 30000, nextDate: '2026-04-05', day: 5 }), rep({ account: 'eur-saving', amountCents: 999 }), rep({ active: false })]
  await addEntries(d, spend({ cents: 10000 })) // trip has 300 left
  const run = (until: string, extra = 0) => async () => makeItLast({ spending: 40000, extra, until }, 'EUR', T, await all(), rows, [cost(), cost({ id: 'x', date: '2026-04-20', cents: 5000 })], [trip])
  // 11 March to 5 May is 56 days: rent on 1 April and 1 May, money on 5 April and 5 May
  const v = await run('2026-05-05', 1000)()
  expect([v.moneyIn, v.bills, v.big, v.trips, v.total, v.days, v.perWeek]).toEqual([61000, 20000, 5000, 30000, 46000, 56, 5750])
  const short = await run('2026-04-01')()
  expect([short.total, (await run('2026-04-04')()).total, makeItLast({ spending: 500, extra: 0, until: T }, 'EUR', T, [], [rep({ nextDate: T })], [], []).perWeek]).toEqual([0, 0, 0])
  expect(makeItLast({ spending: 500, extra: 0, until: T }, 'EUR', T, [], [rep({ nextDate: T })], [], []).total).toBe(-9500)
})
it('gifts come back every year, and one bought late still counts for this one', () => {
  const g: Gift = { id: 'm', name: 'Mom', currency: 'EUR', cents: 3000, date: '2025-02-20', yearly: true, createdAt: 1 }
  const got = (date: string) => [{ ...buy(date, '25'), giftId: 'm' }]
  expect(giftNext(g, [], '2026-02-01')).toEqual({ date: '2026-02-20', spent: 0, bought: false })
  expect(giftNext(g, got('2026-02-10'), '2026-02-15')).toEqual({ date: '2026-02-20', spent: 2500, bought: true })
  expect(giftNext(g, [], '2026-02-25').date).toBe('2026-02-20')
  expect(giftNext(g, got('2026-02-25'), '2026-02-25')).toEqual({ date: '2027-02-20', spent: 0, bought: false })
  expect(giftNext(g, [], T).date).toBe('2027-02-20')
  expect(giftNext({ ...g, yearly: false }, got('2025-03-20'), T)).toEqual({ date: '2025-02-20', spent: 2500, bought: true })
  expect(giftNext({ ...g, date: '2024-02-29' }, [], '2026-02-01').date).toBe('2026-02-28')
})
it('selling adds money in once; deleting that entry lists it again', async () => {
  const x: Sale = { id: 's', name: 'Lamp', currency: 'EUR', cents: 1500, listedOn: T, createdAt: 1 }
  const both = await Promise.all([sellThing(d, x, 1200, 'eur-saving', T), sellThing(d, x, 1200, 'eur-saving', T)])
  expect(both.filter(Boolean)).toHaveLength(1)
  expect([earned([x], await all(), 'EUR'), await bal('eur-saving')]).toEqual([1200, 11200])
  await both.find(Boolean)!()
  expect([saleEntry(x, await all()), await bal('eur-saving')]).toEqual([undefined, 10000])
})
it('flat share, cost per use and reminders', () => {
  expect([myPart(100000, 3), myPart(100, 1)]).toEqual([33334, 100])
  expect(flatMonthly([rep({ flat: true }), rep({ flat: true, every: 12, amountCents: 12000 }), rep({}), rep({ flat: true, active: false })], 'EUR')).toBe(11000)
  const u = { id: 'u', name: 'Trainers', currency: 'EUR' as const, cents: 6000, uses: 100, createdAt: 1 }
  expect([perUse(u), perUse({ ...u, uses: 0 })]).toEqual([60, null])
  const r = { id: 'r', name: 'Coat', returnBy: '2026-03-10', warrantyUntil: '2028-03-01', createdAt: 1 }
  expect([nextReminder(r, '2026-03-01'), nextReminder(r, T), nextReminder(r, '2029-01-01')]).toEqual(['2026-03-10', '2028-03-01', null])
})
it('updates from stage 6, and backs up everything new', async () => {
  await d.entries.add(buy(addDays(T, -1), '5')); await d.recurring.add(rep({}))
  const { trips: _0, bigCosts: _1, lasting: _2, gifts: _3, useful: _4, sales: _5, reminders: _6, discounts: _7, ...v6 } = await readAll(d)
  const old = new Dexie('old6')
  old.version(6).stores(Object.fromEntries([...Object.keys(v6), 'device'].map((t) => [t, t === 'device' ? 'key' : t === 'entries' ? 'id, date, type' : t === 'budgets' ? 'id, [currency+month]' : 'id'])))
  for (const [t, rows] of Object.entries(v6)) await old.table(t).bulkAdd(rows)
  old.close()
  const now = await readAll(new PocketDb('old6'))
  expect(now).toEqual({ ...v6, trips: [], bigCosts: [], lasting: [], gifts: [], useful: [], sales: [], reminders: [], discounts: [] })
  expect(parseBackup(JSON.stringify({ app: 'pocket', schema: 6, exportedAt: '2026-01-03T10:00:00.000Z', data: v6 })).data).toEqual(now)
  await d.trips.add(trip); await addEntries(d, spend({ friends: ['Marta', 'Ana'] })); await d.bigCosts.add(cost()); await setAsideFor(d, cost(), 100, 0, T)
  await d.lasting.add({ id: 'EUR', until: '2026-06-30', extraCents: 0 }); await d.recurring.add(rep({ flat: true }))
  await d.gifts.add({ id: 'g', name: 'Mom', currency: 'EUR', cents: 3000, date: '2026-02-20', yearly: true, createdAt: 1 })
  await d.useful.add({ id: 'u', name: 'Bag', currency: 'EUR', cents: 100, uses: 0, createdAt: 1 })
  await d.sales.add({ id: 's', name: 'Lamp', currency: 'EUR', cents: 1500, listedOn: T, createdAt: 1 })
  await d.reminders.add({ id: 'r', name: 'Coat', returnBy: T, warrantyUntil: null, createdAt: 1 }); await d.discounts.add({ id: 'c', name: 'Cinema', detail: '', createdAt: 1 })
  const file = JSON.stringify(makeBackup(await readAll(d))), fresh = new PocketDb('new7')
  await restoreBackup(fresh, parseBackup(file))
  expect(await readAll(fresh)).toEqual(await readAll(d))
  const bad = (change: (x: any) => void) => { const b = JSON.parse(file); change(b.data); return () => parseBackup(JSON.stringify(b)) }
  for (const change of [(x: any) => (x.trips[0].to = '2026-01-01'), (x: any) => (x.trips[0].friends = 'Marta'), (x: any) => (x.entries.at(-1).tripPart = 'x'), (x: any) => (x.lasting[0].id = 'GBP'), (x: any) => (x.sales[0].cents = 1.5), (x: any) => (x.reminders[0].returnBy = 'soon')]) expect(bad(change)).toThrow()
})
