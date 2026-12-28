import { describe, expect, it } from 'vitest'
import type { Entry } from './accounts'
import { bigDayLimit, monthEndSuggestion, safeToSpend, spentBetween, upcomingCents } from './budget'
import { monthEnd, weekStart } from './dates'
import { emptyDraft, entryFromDraft, type Draft } from './purchase'
import { advance, askStillUsing, datesUntil, entryFromRepeat, monthlyCents, REPEAT_DEFAULTS, yearlyCents, type Recurring } from './repeats'

let n = 0
const buy = (date: string, amount: string, over: Partial<Draft> = {}): Entry =>
  entryFromDraft({ ...emptyDraft('EUR', date), amount, ...over }, `e${n++}`, n)
const bill = (over: Partial<Recurring>): Recurring => ({
  ...REPEAT_DEFAULTS, id: 'b', kind: 'purchase', note: 'Made up', amountCents: 2990, account: 'eur-spending', category: null, need: null,
  nextDate: '2026-12-29', day: 29, active: true, snoozedOn: null, ...over,
})
const T = '2026-12-28' // 4 days left, today included

describe('safe to spend today', () => {
  const before = [buy('2026-12-05', '300')]
  it('matches the example in the spec: 17.52', () => {
    const s = safeToSpend(40000, before, [bill({})], 'EUR', T)
    expect([s.daysLeft, s.upcoming, s.daily, s.safe, s.monthOver]).toEqual([4, 2990, 1752, 1752, 0])
  })
  it('takes off what I spent today, my own cost only', () => {
    const s = safeToSpend(40000, [...before, buy(T, '10', { payback: { who: 'mom', name: '', amount: '6' } })], [bill({})], 'EUR', T)
    expect([s.daily, s.spentToday, s.safe]).toEqual([1752, 400, 1352])
  })
  it('says how far over today is, and what tomorrow starts with', () => {
    const s = safeToSpend(40000, [...before, buy(T, '20')], [bill({})], 'EUR', T)
    expect([s.safe, s.monthOver, s.tomorrow]).toEqual([-248, 0, 1670])
  })
  it('does not change when a bill is confirmed today', () => {
    const b = bill({ nextDate: T, day: 28 })
    const paid = entryFromRepeat(b, b.amountCents, T, 'p', 1)
    expect(safeToSpend(40000, before, [b], 'EUR', T).safe).toBe(1752)
    expect(safeToSpend(40000, [...before, paid], [advance(b)], 'EUR', T)).toMatchObject({ safe: 1752, spentToday: 0, upcoming: 0 })
  })
  it('shows a month that is over instead of hiding it behind zero', () => {
    expect(safeToSpend(40000, [buy('2026-12-05', '420')], [], 'EUR', T)).toMatchObject({ daily: 0, safe: 0, monthOver: 2000 })
  })
  it('works on the last day, and includes the setup figure', () => {
    const s = safeToSpend(40000, [], [], 'EUR', '2026-12-31', { setupDate: '2026-12-20', spentBeforeSetup: { EUR: 39000, USD: 0 } })
    expect([s.daysLeft, s.safe, s.tomorrow]).toEqual([1, 1000, null])
  })
  it('ignores the other currency, left-out purchases, income and paused bills', () => {
    const rows = [bill({ account: 'usd-spending' }), bill({ kind: 'money-in' }), bill({ active: false }), bill({ nextDate: '2027-01-01' })]
    const list = [buy(T, '5', { leaveOut: true }), buy(T, '5', { account: 'usd-spending' })]
    expect(safeToSpend(4000, list, rows, 'EUR', T)).toMatchObject({ safe: 1000, spentToday: 0, upcoming: 0 })
  })
  it('counts late bills and every weekly charge left this month', () => {
    expect(upcomingCents([bill({ nextDate: '2026-11-30', day: 30 })], 'EUR', T)).toBe(2990 * 2)
    expect(upcomingCents([bill({ nextDate: '2026-12-10', unit: 'week' })], 'EUR', '2026-12-10')).toBe(2990 * 4)
  })
})

describe('month end', () => {
  const s = { setupDate: '2026-12-10', spentBeforeSetup: { EUR: 10000, USD: 0 } }
  const spent = [buy('2026-12-15', '200')]
  const at = (day: string, balance: number, rows: Recurring[] = []) => monthEndSuggestion(40000, spent, rows, 'EUR', day, balance, s)
  it('suggests what was left, but never more than Spending holds', () => {
    expect(at('2027-01-01', 99999)).toEqual({ month: '2026-12', cents: 10000 })
    expect(at('2027-01-04', 2500).cents).toBe(2500)
    expect(at('2027-01-04', -50).cents).toBe(0)
  })
  it('keeps money for a late bill, and says nothing for months before setup', () => {
    expect(at('2027-01-01', 99999, [bill({})]).cents).toBe(7010)
    expect(at('2026-12-31', 99999).cents).toBe(0)
  })
})

describe('subscriptions', () => {
  it('works out monthly and yearly cost', () => {
    const cost = (o: Partial<Recurring>) => [monthlyCents(bill(o)), yearlyCents(bill(o))]
    expect(cost({ amountCents: 899 })).toEqual([899, 10788])
    expect(cost({ amountCents: 5000, every: 12 })).toEqual([417, 5000])
    expect(cost({ amountCents: 1000, every: 3 })).toEqual([333, 4000])
    expect(cost({ amountCents: 300, unit: 'week' })).toEqual([1300, 15600])
  })
  it('moves on by its own rhythm and ends a trial', () => {
    expect(advance(bill({ every: 12, trialEnd: '2026-12-29' }))).toMatchObject({ nextDate: '2027-12-29', trialEnd: null })
    expect(advance(bill({ unit: 'week', every: 2 })).nextDate).toBe('2027-01-12')
    expect(datesUntil(bill({ nextDate: '2026-12-31', day: 31 }), '2027-03-31')).toEqual(['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31'])
  })
  it('asks "Still using it?" once a month', () => {
    const sub = bill({ subscription: true, askedMonth: '2026-11' })
    expect(askStillUsing([sub], T)).toHaveLength(1)
    expect(askStillUsing([{ ...sub, askedMonth: '2026-12' }, { ...sub, unused: true }, { ...sub, active: false }, { ...sub, trialEnd: '2027-01-04' }, bill({})], T)).toHaveLength(0)
  })
})

describe('weeks and big days', () => {
  it('starts weeks on Monday', () => {
    expect([weekStart('2026-12-27'), weekStart('2026-12-28'), monthEnd('2028-02')]).toEqual(['2026-12-21', '2026-12-28', '2028-02-29'])
  })
  it('adds up everyday spending without bills', () => {
    const list = [buy('2026-12-21', '5'), buy('2026-12-27', '7'), buy('2026-12-28', '9'), entryFromRepeat(bill({ nextDate: '2026-12-22' }), 2990, T, 'z', 1)]
    expect(spentBetween(list, 'EUR', '2026-12-21', '2026-12-27')).toBe(1200)
  })
  it('needs five spending days before calling one big', () => {
    const list = ['10', '10', '12', '40'].map((a, i) => buy(`2026-12-0${i + 1}`, a))
    expect(bigDayLimit(list, 'EUR', T)).toBeNull()
    expect(bigDayLimit([...list, buy('2026-12-09', '14')], 'EUR', T)).toBe(2400)
  })
})
