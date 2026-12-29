import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { makeBackup, parseBackup, readAll, restoreBackup } from './backup'
import { completeSetup, PocketDb } from './db'
import type { Entry } from './domain/accounts'
import { addDays } from './domain/dates'
import {
  afterMoney, byCategory, canAfford, compareMonths, examEffect, feel, forecast, habits, heatMap, idea, impulse, isLocked, limitForecast, moods, needWantTreat,
  percents, savingsBy, scope, story, trend, weekdays, weeksOfMonth, type Locked,
} from './domain/patterns'
import { emptyDraft, entryFromDraft, type Draft } from './domain/purchase'

let n = 0
const buy = (date: string, amount: string, over: Partial<Draft> = {}): Entry => entryFromDraft({ ...emptyDraft('EUR', date), amount, note: 'Thing', ...over }, `e${n++}`, n)
const income = (date: string, cents: number): Entry =>
  ({ id: `i${n++}`, type: 'money-in', date, note: 'Pretend job', amountCents: cents, account: 'eur-spending', postings: [], createdAt: n, updatedAt: n })
const S = { setupDate: '2026-01-01', spentBeforeSetup: { EUR: 0, USD: 0 } }
const T = '2026-03-31' // Tuesday; 90 days from 1 January
const open = <X extends object>(x: X | Locked): X => { if (isLocked(x)) throw new Error(x.locked); return x }
const why = (x: object) => (isLocked(x) ? x.locked : 'open')
const daily = (from: string, count: number, amount: string, over: Partial<Draft> = {}) => Array.from({ length: count }, (_, i) => buy(addDays(from, i), amount, over))
const sc = (list: Entry[], today = T, setup = S.setupDate) => scope(list, 'EUR', today, setup)

it('percentages always add up to 100', () => {
  expect([percents([1, 1, 1]), percents([0, 0]), percents([68, 22, 10])]).toEqual([[34, 33, 33], [0, 0], [68, 22, 10]])
})
describe('nothing is claimed too early', () => {
  it('says what is missing', () => {
    const s = sc([buy('2026-01-02', '5')], '2026-01-03')
    expect([why(weekdays(s)), why(heatMap(s)), why(feel(s)), why(moods(s))]).toEqual([
      'Needs 9 more purchases and 11 more days.', 'Add the time of day to 10 more purchases.', 'Rate 10 more purchases.', 'Add a mood to 10 more purchases.'])
    expect([idea(s), why(habits(s)), why(needWantTreat(s)), why(impulse(s))]).toEqual([
      null, 'Needs 9 more purchases and 25 more days.', 'Mark need or want on 10 more purchases.', 'Mark planned or impulse on 10 more purchases.'])
  })
  it('leaves out bills, the other currency, what others paid, and time before setup', () => {
    const s = sc([buy(T, '5'), { ...buy(T, '300'), recurringId: 'r' }, buy(T, '5', { account: 'usd-spending' }),
      buy(T, '5', { payback: { who: 'mom', name: '', amount: '5' } }), buy('2025-12-30', '5')])
    expect([s.buys.length, s.all.length, s.days]).toEqual([1, 2, 90])
  })
})
describe('when', () => {
  it('compares weekdays by their usual day, whatever the window holds', () => {
    // 2 euros every day, and 10 more on Fridays and Saturdays.
    const list = [...daily('2026-01-01', 90, '2'), ...daily('2026-01-01', 90, '10').filter((e) => [5, 6].includes(new Date(`${e.date}T12:00`).getDay()))]
    const w = open(weekdays(sc(list)))
    expect([w.average, w.weekendUsual, w.weekendShare]).toEqual([[200, 200, 200, 200, 1200, 1200, 200], 2400, 71])
    expect(idea(sc(list))).toEqual({ kind: 'weekend', usual: 2400, cap: 1900 })
  })
  it('fills the heat map only from the time I chose', () => {
    const h = open(heatMap(sc([...daily('2026-03-02', 9, '1', { time: 'morning' }), buy('2026-03-06', '30', { time: 'night' }), buy('2026-03-06', '99')])))
    expect(h.top[0]).toMatchObject({ time: 'night', day: 4, cents: 3000 })
    expect(h.cells[0]).toEqual([200, 200, 100, 100, 100, 100, 100])
  })
  it('weeks of the month are per seven days', () => {
    expect(open(weeksOfMonth(sc(daily('2026-01-01', 90, '1')))).perWeek).toEqual([700, 700, 700, 700])
    expect(why(weeksOfMonth(sc(daily('2026-01-01', 20, '1'), '2026-01-20')))).toBe('Needs 8 more days.')
  })
  it('compares the week after money arrives', () => {
    const list = [income('2026-02-01', 1), income('2026-03-01', 1), ...daily('2026-02-01', 7, '10'), ...daily('2026-03-01', 7, '10')]
    expect(open(afterMoney(list, 'EUR', sc(list)))).toMatchObject({ after: 1000, other: 0 })
    expect(why(afterMoney(list.slice(1), 'EUR', sc(list)))).toBe('Needs money to come in 1 more time, and a week after that.')
  })
})
describe('where', () => {
  const list = [buy('2026-02-03', '20', { category: 'food' }), buy('2026-02-25', '50', { category: 'food' }), buy('2026-03-04', '5', { category: 'food' }), buy('2026-03-05', '7', { category: 'coffee' })]
  it('compares a running month with the same days only', () => {
    expect(open(compareMonths(list, 'EUR', '2026-03', '2026-03-10', S.setupDate))).toMatchObject({
      sameDays: true, previous: '2026-02', changes: [{ category: 'food', diff: -1500 }, { category: 'coffee', diff: 700 }] })
    expect(open(compareMonths(list, 'EUR', '2026-03', T, S.setupDate)).changes[0]).toMatchObject({ category: 'food', diff: -6500 })
    // 31 March against February, which has no 31st.
    expect(open(compareMonths(list, 'EUR', '2026-03', '2026-03-30', S.setupDate)).changes[0]!.diff).toBe(-6500)
  })
  it('waits for two whole months', () => {
    expect(why(compareMonths(list, 'EUR', '2027-01', '2027-01-20', '2026-12-26'))).toBe('Needs two whole months. The first comparison comes in February.')
    expect(isLocked(compareMonths(list, 'EUR', '2027-02', '2027-02-02', '2026-12-26'))).toBe(false)
    expect(why(trend(list, 'EUR', '2026-12', { ...S, setupDate: '2026-12-26' }))).toContain('January')
  })
  it('keeps the entries behind each category, and month totals include setup', () => {
    expect(byCategory(list, 'EUR', '2026-02-01', '2026-02-28')).toMatchObject([{ category: 'food', cents: 7000, ids: [list[0]!.id, list[1]!.id] }])
    expect(open(trend(list, 'EUR', '2026-03', { setupDate: '2026-02-01', spentBeforeSetup: { EUR: 100, USD: 0 } }))).toEqual([{ month: '2026-02', cents: 7100 }, { month: '2026-03', cents: 1200 }])
  })
  it('works out a year of a habit', () => {
    const h = open(habits(sc([...daily('2026-01-01', 45, '4', { note: 'Matcha', category: 'coffee' }), buy(T, '4', { note: 'latte', category: 'coffee' })])))
    expect(h.map((x) => [x.kind, x.label, x.times, x.yearly])).toEqual([['category', 'coffee', 46, 74622], ['note', 'Matcha', 45, 73000]])
  })
})
it('never calls a need a leak or something to skip', () => {
  const list = [...daily('2026-01-01', 90, '6', { need: 'need', category: 'food', note: 'Lunch' }), ...daily('2026-03-01', 5, '4', { need: 'want', category: 'coffee', note: 'Matcha' })]
  expect(open(habits(sc(list)))[0]!.label).toBe('food')
  const jeans = daily('2026-02-01', 4, '30', { need: 'want', category: 'clothes', note: 'Jeans' })
  expect(open(habits(sc([...list, ...jeans]), true)).map((h) => h.label)).toEqual(['Matcha', 'Jeans'])
  expect(idea(sc(list))).toMatchObject({ kind: 'habit', label: 'Matcha' })
  expect(story(list, 'EUR', '2026-03', T, [], S).often).toMatchObject({ category: 'coffee', times: 5 })
})
describe('worth it and triggers', () => {
  it('ratings, treats and impulse', () => {
    const list = [...daily('2026-03-01', 6, '10', { worth: 'worth', category: 'sport', need: 'need', how: 'planned' }),
      ...daily('2026-03-01', 3, '20', { worth: 'regret', category: 'clothes', need: 'want', how: 'impulse', time: 'night' }), buy('2026-03-09', '20', { worth: 'meh', category: 'clothes', need: 'want', treat: true, how: 'planned' })]
    const f = open(feel(sc(list)))
    expect([f.shares, f.regretCents, f.loved[0]!.category, f.regretted[0]]).toMatchObject([[60, 10, 30], 6000, 'sport', { category: 'clothes', count: 3, of: 4, share: 75 }])
    expect(open(needWantTreat(sc(list))).map((p) => [p.label, p.share])).toEqual([['Need', 43], ['Want', 43], ['Treat', 14]])
    expect(open(impulse(sc(list)))).toMatchObject({ share: 43, count: 3, night: { count: 3, cents: 6000 } })
    expect(idea(sc(list))).toMatchObject({ kind: 'regret', category: 'clothes' })
  })
  it('moods need three purchases each', () => {
    const list = [...daily('2026-03-01', 8, '10', { mood: 'stressed' }), ...daily('2026-03-01', 2, '90', { mood: 'happy' }), ...daily('2026-03-01', 3, '4')]
    expect(open(moods(sc(list))).map((m) => [m.mood, m.average])).toEqual([['stressed', 1000], [null, 400]])
  })
  it('exam days against other days', () => {
    const list = [...daily('2026-03-02', 7, '10', { category: 'going-out' }), ...daily('2026-01-05', 83 - 7, '2', { category: 'food' })]
    const e = open(examEffect(sc(list), [{ id: 'x', name: '', from: '2026-03-02', to: '2026-03-08' }]))
    expect(e).toMatchObject({ exam: 1100 + 100, category: { category: 'going-out', exam: 7000, other: 0 } })
    expect(why(examEffect(sc(list), []))).toBe('Mark your exam dates below.')
    expect(why(examEffect(sc(list), [{ id: 'x', name: '', from: T, to: '2026-04-05' }]))).toBe('Needs 4 more exam days to pass.')
  })
})
describe('forecast', () => {
  it('adds my usual pace and the bills to come', () => {
    const list = daily('2026-02-01', 44, '10') // up to 16 March, every day
    const f = open(forecast(list, 'EUR', '2026-03-16', 40000, 3000, S))
    // 160 so far + 30 bills + 15 days at 10
    expect([f.pace, f.estimate, f.left, f.soFar.length, f.soFar[15]]).toEqual([1000, 34000, 6000, 16, 16000])
  })
  it('counts the setup figure once, on the setup day', () => {
    const s = { setupDate: '2026-03-02', spentBeforeSetup: { EUR: 5000, USD: 0 } }
    const f = open(forecast([...daily('2026-03-02', 15, '10'), buy('2026-03-01', '50', { beforeStart: true })], 'EUR', '2026-03-16', 40000, 0, s))
    expect([f.soFar[0], f.soFar[1], f.soFar[15]]).toEqual([0, 6000, 20000])
  })
  it('says when a limit will be reached', () => {
    const list = daily('2026-02-01', 44, '10', { category: 'coffee' })
    const at = (cents: number) => limitForecast(list, 'EUR', '2026-03-16', S.setupDate, [{ category: 'coffee', cents }])
    expect([at(20000)[0], at(15000)[0]?.over, at(90000).length]).toMatchObject([{ days: 4, over: false }, true, 0])
  })
  it('can I afford it', () => {
    expect(canAfford(4000, 20000, 40000, 30000, 2990, '2026-12-28')).toEqual({ answer: 'yes', perDay: 752, daysLeft: 4 })
    expect(canAfford(9000, 20000, 40000, 30000, 2990, '2026-12-28')).toEqual({ answer: 'over', by: 1990 })
    expect(canAfford(30000, 20000, 40000, 0, 0, '2026-12-28')).toEqual({ answer: 'balance', holds: 20000 })
  })
  it('savings by a date', () => {
    expect(savingsBy(50000, 10000, '2026-01-31', '2026-06-30')).toEqual({ times: 5, total: 100000 })
    expect(savingsBy(500, 100, '2026-01-31', '2026-02-01').times).toBe(0)
  })
})
it('tells the story of a month', () => {
  const list = [income('2026-03-01', 62000), ...daily('2026-03-01', 5, '4', { category: 'coffee', note: 'Matcha' }), buy('2026-03-05', '60', { category: 'clothes', worth: 'regret', leaveOut: true }), buy('2026-02-03', '20', { category: 'food' })]
  const s = story(list, 'EUR', '2026-03', T, ['2026-03-05', '2026-03-10', '2026-03-11', '2026-03-20'], S)
  expect(s).toMatchObject({
    in: 62000, out: 8000, kept: 54000, soFar: false, noSpendDays: 3, longestRun: 2, biggestDay: { day: '2026-03-05', cents: 6400 },
    down: { category: 'food', diff: -2000 }, often: { category: 'coffee', times: 5, cents: 2000 }, regrets: { count: 1, cents: 6000 } })
  expect(s.biggestBuy!.amountCents).toBe(6000)
})
it('updates from stage 4, and backs up exam weeks', async () => {
  const d = new PocketDb('p5')
  await completeSetup(d, { start: { 'eur-spending': 1, 'eur-saving': 2, 'usd-spending': 3, 'usd-saving': 4 }, budget: { EUR: 5, USD: 6 }, spent: { EUR: 0, USD: 0 } }, { salt: 'a', hash: 'b', iterations: 1 }, T)
  await d.entries.add(buy(T, '5'))
  const { examWeeks: _, goals: _3, wishes: _4, challenges: _5, ideas: _6, trips: _t0, bigCosts: _t1, lasting: _t2, gifts: _t3, useful: _t4, sales: _t5, reminders: _t6, discounts: _t7, ...v4 } = await readAll(d)
  const old = new Dexie('p4')
  old.version(4).stores({
    accounts: 'id', entries: 'id, date, type', budgets: 'id, [currency+month]', settings: 'id', device: 'key', categories: 'id', shortcuts: 'id',
    recurring: 'id', limits: 'id', quietDays: 'id', checkIns: 'id', bills: 'id',
  })
  for (const [t, rows] of Object.entries(v4)) await old.table(t).bulkAdd(rows)
  old.close()
  const all = await readAll(new PocketDb('p4'))
  expect(all).toEqual({ ...v4, examWeeks: [], goals: [], wishes: [], challenges: [], ideas: [], trips: [], bigCosts: [], lasting: [], gifts: [], useful: [], sales: [], reminders: [], discounts: [] })
  expect(parseBackup(JSON.stringify({ app: 'pocket', schema: 4, exportedAt: '2026-01-03T10:00:00.000Z', data: v4 })).data).toEqual(all)
  await d.examWeeks.add({ id: 'x', name: 'Finals', from: '2026-06-01', to: '2026-06-14' })
  const file = JSON.stringify(makeBackup(await readAll(d)))
  const fresh = new PocketDb('p6')
  await restoreBackup(fresh, parseBackup(file))
  expect(await readAll(fresh)).toEqual(await readAll(d))
  expect(() => parseBackup(file.replace('"to":"2026-06-14"', '"to":"2026-05-14"'))).toThrow()
})
