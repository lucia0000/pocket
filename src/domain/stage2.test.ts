import { describe, expect, it } from 'vitest'
import { balances, makeAccounts, type Entry } from './accounts'
import { DEFAULT_CATEGORIES } from './categories'
import { addMonths, isDay } from './dates'
import { buildMemory, readLine, readLines } from './lines'
import { draftFromEntry, draftProblem, emptyDraft, entryFromDraft, monthIn, monthSpent, ownCost, categoryTotals, type Draft } from './purchase'
import { advance, dueRepeats, entryFromRepeat, REPEAT_DEFAULTS, type Recurring } from './repeats'

const TODAY = '2026-01-14' // a Wednesday
const accounts = makeAccounts({ 'eur-spending': 10000, 'eur-saving': 5000, 'usd-spending': 0, 'usd-saving': 0 })
const buy = (over: Partial<Draft>, id = 'a') => {
  const d = { ...emptyDraft('EUR', TODAY), ...over }
  expect(draftProblem(d, TODAY)).toBeNull()
  return entryFromDraft(d, id, 1)
}
const spending = (list: Entry[]) => balances(accounts, list)['eur-spending']

describe('purchases', () => {
  it('Mom pays all: Spending drops by the price, my cost is 0', () => {
    const e = buy({ amount: '18.80', payback: { who: 'mom', name: '', amount: '18.80' } })
    expect([spending([e]), ownCost(e), e.payback?.name]).toEqual([10000 - 1880, 0, 'Mom'])
  })
  it('Mom pays 30 of 42: my cost is 12', () => {
    const e = buy({ amount: '42', payback: { who: 'mom', name: '', amount: '30' } })
    expect([spending([e]), ownCost(e), monthSpent([e], 'EUR', '2026-01')]).toEqual([5800, 1200, 1200])
  })
  it('a shop refund returns to the account that paid and lowers my cost', () => {
    const e = buy({ amount: '40', refund: '15', account: 'eur-saving' })
    expect([balances(accounts, [e])['eur-saving'], ownCost(e), monthIn([e], 'EUR', '2026-01')]).toEqual([2500, 2500, 0])
  })
  it('editing replaces the old amount and account; keeps identity', () => {
    const e = buy({ amount: '20' })
    const edited = entryFromDraft({ ...draftFromEntry(e), amount: '5,50', account: 'eur-saving' }, e.id, 9, e)
    expect(balances(accounts, [edited])).toMatchObject({ 'eur-spending': 10000, 'eur-saving': 4450 })
    expect([edited.id, edited.createdAt, edited.updatedAt]).toEqual(['a', 1, 9])
    expect(entryFromDraft(draftFromEntry(edited), 'a', 9, edited)).toEqual(edited)
  })
  it('refuses impossible purchases', () => {
    const d = emptyDraft('EUR', TODAY)
    const bad: Partial<Draft>[] = [
      { amount: '' }, { amount: '0' }, { amount: '-3' }, { amount: '3', date: '2026-01-15' }, { amount: '3', date: '' },
      { amount: '3', payback: { who: 'mom', name: '', amount: '4' } }, { amount: '3', payback: { who: 'friend', name: ' ', amount: '1' } },
      { amount: '10', refund: '6', payback: { who: 'mom', name: '', amount: '5' } }, { amount: '3', refund: 'x' },
    ]
    for (const b of bad) expect(draftProblem({ ...d, ...b }, TODAY)).not.toBeNull()
  })
  it('counts the month: setup figure, left-out and before-setup purchases', () => {
    const s = { setupDate: '2026-01-10', spentBeforeSetup: { EUR: 5000, USD: 0 } }
    const list = [
      buy({ amount: '10' }, 'a'), buy({ amount: '99', leaveOut: true }, 'b'),
      buy({ amount: '7', date: '2026-01-03', beforeStart: true }, 'c'), buy({ amount: '4', date: '2025-12-31' }, 'd'),
      buy({ amount: '3', account: 'usd-spending' }, 'e'),
    ]
    expect(monthSpent(list, 'EUR', '2026-01', s)).toBe(6000)
    expect(monthSpent(list, 'EUR', '2025-12', s)).toBe(400)
    expect(monthSpent(list, 'USD', '2026-01', s)).toBe(300)
    expect(list[2]!.postings).toEqual([])
    expect(categoryTotals(list, 'EUR', '2026-01')).toEqual([[null, 11600]])
  })
})

describe('typed lines', () => {
  const read = (t: string, memory = new Map<string, Entry>()) => readLine(t, TODAY, 'EUR', DEFAULT_CATEGORIES, memory)
  it.each([
    ['4.50 matcha', '4.50', 'Matcha', TODAY, 'coffee'],
    ['12 dinner yesterday', '12.00', 'Dinner', '2026-01-13', 'going-out'],
    ['12,50 lunch monday', '12.50', 'Lunch', '2026-01-12', 'food'],
    ['groceries 23.10 last friday', '23.10', 'Groceries', '2026-01-09', 'food'],
    ['9 bus wed', '9.00', 'Bus', TODAY, 'transport'],
    ['20 sun cream', '20.00', 'Sun cream', TODAY, null],
    ['30 jeans 3 jan', '30.00', 'Jeans', '2026-01-03', 'clothes'],
    ['3 dec 12 dinner', '12.00', 'Dinner', '2025-12-03', 'going-out'],
    ['12.50 socks 24/12', '12.50', 'Socks', '2025-12-24', 'clothes'],
    ['5 thing 01/02/25', '5.00', 'Thing', '2025-02-01', null],
    ['5 thing 2026-01-02', '5.00', 'Thing', '2026-01-02', null],
    ['2 coffees 3.20', '3.20', '2 coffees', TODAY, null],
    ['1.250 laptop', '1250.00', 'Laptop', TODAY, null],
    ['café 2,20€', '2.20', 'Café', TODAY, 'coffee'],
    ['7', '7.00', '', TODAY, null],
  ])('%s', (t, amount, note, date, category) =>
    expect(read(t).draft).toMatchObject({ amount, note, date, category, payback: null, account: 'eur-spending' }))
  it.each(['$4 bagel', '4$ bagel', '4 usd bagel', '$ 4 bagel', 'bagel 4 dollars'])('dollars: %s', (t) =>
    expect(read(t).draft).toMatchObject({ amount: '4.00', note: 'Bagel', account: 'usd-spending' }))
  it('understands mom', () => {
    expect(read('18.80 pharmacy mom').draft).toMatchObject({ amount: '18.80', note: 'Pharmacy', payback: { who: 'mom', amount: '18.80' } })
    expect(read('42 textbook mom 30').draft).toMatchObject({ amount: '42.00', note: 'Textbook', payback: { amount: '30.00' } })
    expect(read('mom 18.80 pharmacy yesterday').draft).toMatchObject({ amount: '18.80', date: '2026-01-13', payback: { amount: '18.80' } })
    expect(read('25 gift for mom').draft).toMatchObject({ note: 'Gift for mom', payback: null })
  })
  it('says when it can’t find an amount', () => {
    expect(read('matcha').readable).toBe(false)
    expect(read('dinner 3 jan').readable).toBe(false)
  })
  it('remembers the last tags for a note, in the same currency', () => {
    const memory = buildMemory([
      { ...buy({ amount: '4', note: 'Matcha', category: 'coffee', need: 'want' }, 'x'), createdAt: 1 },
      { ...buy({ amount: '4', note: 'matcha ', category: 'food', need: 'need', account: 'eur-saving' }, 'y'), createdAt: 2 },
    ])
    expect(read('5.20 MATCHA', memory)).toMatchObject({ source: 'remembered', draft: { category: 'food', need: 'need', account: 'eur-saving', amount: '5.20' } })
    expect(read('$5 matcha', memory).draft.account).toBe('usd-spending')
  })
  it('gives equal lines different keys', () => {
    const l = readLines('4 bus\n\n 4 bus \n5 bus', TODAY, 'EUR', DEFAULT_CATEGORIES, new Map())
    expect(new Set(l.map((x) => x.key)).size).toBe(3)
  })
})

describe('repeats', () => {
  const rent: Recurring = {
    ...REPEAT_DEFAULTS,
    id: 'r', kind: 'purchase', note: 'Rent', amountCents: 30000, account: 'eur-spending', category: 'home', need: 'need',
    nextDate: '2026-01-31', day: 31, active: true, snoozedOn: null,
  }
  it('keeps the 31st across short months', () => {
    const feb = advance(rent)
    expect([feb.nextDate, advance(feb).nextDate]).toEqual(['2026-02-28', '2026-03-31'])
    expect(addMonths('2027-12-15', 1)).toBe('2028-01-15')
    expect([isDay('2026-02-29'), isDay('2028-02-29')]).toEqual([false, true])
  })
  it('asks only when due, active and not put off today', () => {
    expect(dueRepeats([rent], '2026-01-30')).toEqual([])
    expect(dueRepeats([rent], '2026-02-01')).toHaveLength(1)
    expect(dueRepeats([{ ...rent, snoozedOn: '2026-02-01' }], '2026-02-01')).toEqual([])
    expect(dueRepeats([{ ...rent, snoozedOn: '2026-02-01' }], '2026-02-02')).toHaveLength(1)
    expect(dueRepeats([{ ...rent, active: false }], '2026-02-02')).toEqual([])
  })
  it('makes an entry on the due day', () => {
    const e = entryFromRepeat(rent, 31000, '2026-02-02', 'e', 5)
    expect(e).toMatchObject({ date: '2026-01-31', confirmedOn: '2026-02-02', recurringId: 'r', postings: [{ account: 'eur-spending', cents: -31000 }] })
    expect(entryFromRepeat({ ...rent, kind: 'money-in' }, 100, '2026-02-02', 'e', 5).postings[0]!.cents).toBe(100)
  })
})

describe('search', async () => {
  const { searchEntries, NO_FILTERS } = await import('./search')
  const list = [
    buy({ amount: '4', note: 'Café con leche', category: 'coffee', need: 'want', date: '2026-01-02' }, 'a'),
    buy({ amount: '9', note: 'Bus', category: 'transport', date: '2025-12-20', payback: { who: 'friend', name: 'Pretend Pal', amount: '3' } }, 'b'),
    buy({ amount: '9', note: 'Thing', account: 'usd-saving' }, 'c'),
  ]
  const ids = (f: object) => searchEntries(list, { ...NO_FILTERS, ...f }, TODAY).map((e) => e.id).join('')
  it('finds by text, date, category, account and tag', () => {
    expect(ids({})).toBe('cab')
    expect(ids({ text: 'cafe' })).toBe('a')
    expect(ids({ text: 'pal' })).toBe('b')
    expect(ids({ when: 'last-month' })).toBe('b')
    expect(ids({ when: 'custom', from: '2026-01-01', to: '2026-01-02' })).toBe('a')
    expect(ids({ category: 'none' })).toBe('c')
    expect(ids({ account: 'usd-saving' })).toBe('c')
    expect(ids({ tag: 'want', when: 'month' })).toBe('a')
    expect(ids({ tag: 'friend', category: 'coffee' })).toBe('')
  })
})
