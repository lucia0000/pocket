import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { addEntries, changeBill, deleteEntry, makeBill, removeBill, replaceEntry, saveIou, settle } from './actions'
import { makeBackup, parseBackup, readAll, restoreBackup } from './backup'
import { completeSetup, PocketDb } from './db'
import { balances, type AccountId, type Entry } from './domain/accounts'
import { safeToSpend, spentBetween } from './domain/budget'
import { billDoc, billText, carryable, ious, momList, momOwes, owed, people, reminderText, viewBill, viewBills, type Bill, type NewSettlement } from './domain/people'
import { categoryTotals, draftFromEntry, emptyDraft, entryFromDraft, monthSpent, type Draft } from './domain/purchase'
import { makePdf } from './pdf'

const T = '2026-01-14'
let n = 0
let d: PocketDb
beforeEach(async () => {
  d = new PocketDb(`q${n++}`)
  await completeSetup(d, {
    start: { 'eur-spending': 10000, 'eur-saving': 5000, 'usd-spending': 2000, 'usd-saving': 0 }, budget: { EUR: 40000, USD: 0 }, spent: { EUR: 0, USD: 0 },
  }, { salt: 'a', hash: 'b', iterations: 1 }, '2026-01-01')
})
const buy = (id: string, amount: string, over: Partial<Draft> = {}): Entry => entryFromDraft({ ...emptyDraft('EUR', T), amount, note: id, category: 'health', ...over }, id, n++)
const mom = (amount: string) => ({ payback: { who: 'mom' as const, name: '', amount } })
const friend = (name: string, amount: string) => ({ payback: { who: 'friend' as const, name, amount } })
const bill = (id: string, month = '2026-01'): Bill => ({ id, month, createdOn: T, createdAt: n++, sentOn: null, from: 'Sam', thanks: 'Thank you, Mom!', carriedTo: null })
const pay = (target: string, cents: number, over: Partial<NewSettlement> = {}): NewSettlement =>
  ({ type: 'payback', target, currency: 'EUR', cents, person: 'Mom', label: 'x', date: T, ...over })
const bal = async (a: AccountId) => balances(await d.accounts.toArray(), await d.entries.toArray())[a]
const spent = async () => monthSpent(await d.entries.toArray(), 'EUR', '2026-01')
const view = async (id: string) => viewBill((await d.bills.get(id))!, await d.bills.toArray(), await d.entries.toArray())
const owes = async () => momOwes(await d.entries.toArray(), await d.bills.toArray(), 'EUR')

describe('Mom', () => {
  it('spec example: 18.80 Mom owes in full, then pays into Saving', async () => {
    await addEntries(d, [buy('p', '18.80', mom('18.80'))])
    expect([await bal('eur-spending'), await spent(), await owes()]).toEqual([8120, 0, 1880])
    await makeBill(d, bill('b'), ['p'], [])
    expect([await owes(), momList(await d.entries.toArray(), await d.bills.toArray()).length]).toEqual([1880, 0])
    const undo = await settle(d, [pay('b', 1880)])
    expect([await bal('eur-saving'), await spent(), await owes(), (await view('b')).status]).toEqual([6880, 0, 0, 'Paid'])
    await undo!()
    expect([await bal('eur-saving'), (await view('b')).status]).toEqual([5000, 'Not sent'])
  })
  it('spec example: textbook 42, Mom owes 30, my cost 12', async () => {
    await addEntries(d, [buy('t', '42', mom('30'))])
    await makeBill(d, bill('b'), ['t'], [])
    expect([await spent(), (await view('b')).total.EUR]).toEqual([1200, 3000])
  })
  it('keeps currencies apart and goes through every status', async () => {
    await addEntries(d, [buy('a', '10', mom('10')), buy('u', '5', { account: 'usd-spending', ...mom('5') })])
    await makeBill(d, bill('b'), ['a', 'u'], [])
    expect((await view('b')).total).toEqual({ EUR: 1000, USD: 500 })
    await changeBill(d, 'b', { sentOn: T })
    expect((await view('b')).status).toBe('Sent')
    await settle(d, [pay('b', 1000)])
    expect(await view('b')).toMatchObject({ status: 'Partly paid', open: { EUR: 0, USD: 500 } })
    await settle(d, [pay('b', 500, { currency: 'USD' })])
    expect([(await view('b')).status, await bal('usd-saving')]).toEqual(['Paid', 500])
  })
  it('refuses more than is open, so a double tap counts once', async () => {
    await addEntries(d, [buy('a', '10', mom('10'))])
    await makeBill(d, bill('b'), ['a'], [])
    expect((await Promise.all([settle(d, [pay('b', 1000)]), settle(d, [pay('b', 1000)])])).filter(Boolean)).toHaveLength(1)
    expect(await bal('eur-saving')).toBe(6000)
  })
  it('carries what is left to the next bill as one line, counted once', async () => {
    await addEntries(d, [buy('a', '54', mom('54')), buy('c', '10', mom('10'))])
    await makeBill(d, bill('old', '2025-12'), ['a'], [])
    expect(carryable(viewBills(await d.bills.toArray(), await d.entries.toArray()))).toHaveLength(0)
    await settle(d, [pay('old', 4000)])
    expect(carryable(viewBills(await d.bills.toArray(), await d.entries.toArray()))).toHaveLength(1)
    const undo = await makeBill(d, bill('new'), ['c'], ['old'])
    expect(await view('old')).toMatchObject({ status: 'Carried over', open: { EUR: 0 } })
    expect((await view('new')).lines.map((l) => [l.label, l.cents])).toEqual([['c', 1000], ['Left from the December bill', 1400]])
    expect([await owes(), await settle(d, [pay('old', 100)]), await removeBill(d, 'old')]).toEqual([2400, null, null])
    await settle(d, [pay('new', 2400)])
    expect([await owes(), await bal('eur-saving'), await removeBill(d, 'new')]).toEqual([0, 11400, null])
    await d.entries.where('type').equals('payback').filter((e) => e.settles === 'new').delete()
    await undo()
    expect([await owes(), (await view('old')).status, await d.bills.count()]).toEqual([2400, 'Partly paid', 1])
  })
  it('a written-off rest becomes my cost that day and moves no balance', async () => {
    await addEntries(d, [buy('a', '54', mom('54'))])
    await makeBill(d, bill('b'), ['a'], [])
    await settle(d, [pay('b', 4000)])
    await settle(d, [pay('b', 1400, { type: 'write-off', date: '2026-02-03' })])
    const all = await d.entries.toArray()
    expect([await spent(), monthSpent(all, 'EUR', '2026-02'), await owes(), (await view('b')).status]).toEqual([0, 1400, 0, 'Closed'])
    expect(categoryTotals(all, 'EUR', '2026-02')).toEqual([[null, 1400]])
    expect([await bal('eur-spending'), await bal('eur-saving')]).toEqual([4600, 9000])
  })
  it('editing or deleting a purchase on a bill keeps both right', async () => {
    await addEntries(d, [buy('a', '10', mom('10')), buy('b2', '5', mom('5'))])
    await makeBill(d, bill('b'), ['a', 'b2'], [])
    const a = (await d.entries.get('a'))!
    await replaceEntry(d, entryFromDraft({ ...draftFromEntry(a), amount: '20', ...mom('20') }, 'a', 9, a))
    expect((await view('b')).total.EUR).toBe(2500)
    await settle(d, [pay('b', 2500)])
    const undo = await deleteEntry(d, 'b2')
    expect(await view('b')).toMatchObject({ status: 'Paid', over: { EUR: 500 }, open: { EUR: 0 } })
    await undo()
    const now = (await d.entries.get('a'))!
    expect(entryFromDraft({ ...draftFromEntry(now), payback: null }, 'a', 9, now).billId).toBeUndefined()
  })
  it('writes the bill as text', async () => {
    await addEntries(d, [buy('Textbook', '42', mom('30')), buy('Bagel', '3', { account: 'usd-spending', ...mom('3') })])
    await makeBill(d, bill('b'), ['Textbook', 'Bagel'], [])
    await settle(d, [pay('b', 1000)])
    expect(billText(billDoc(await view('b')))).toBe(
      'For Mom · January 2026\nFrom Sam · 14 Jan\n\n• Textbook (14 Jan): €30.00\nTotal: €30.00\nAlready paid: €10.00\nStill open: €20.00\n\n• Bagel (14 Jan): $3.00\nTotal: $3.00\n\nThank you, Mom!')
  })
})

describe('friends', () => {
  it('a shared purchase, a loan and partial payments', async () => {
    await addEntries(d, [buy('Concert', '48', friend('Ana', '24'))])
    await saveIou(d, { type: 'loan', person: 'ana ', note: 'Cash', date: T, cents: 1000, account: 'eur-spending', category: null, need: null, beforeStart: false })
    expect([await spent(), await bal('eur-spending')]).toEqual([2400, 4200])
    await settle(d, [pay('Concert', 1200, { person: 'Ana' })])
    const list = ious(await d.entries.toArray())
    expect([owed(list, 'EUR', 'they'), await bal('eur-saving'), people(list).length]).toEqual([2200, 6200, 1])
    expect(reminderText(people(list)[0]!)).toBe('Hi Ana! A little reminder:\n• €12.00 for Concert (14 Jan)\n• €10.00 for Cash (14 Jan)\nTotal: €22.00. Thank you!')
    await settle(d, [pay('Concert', 1200, { type: 'write-off', category: 'going-out' })])
    expect([await spent(), owed(ious(await d.entries.toArray()), 'EUR', 'they')]).toEqual([3600, 1000])
  })
  it('a debt is my spending that day; my balance drops only when I pay', async () => {
    await saveIou(d, { type: 'debt', person: 'Ana', note: 'Taxi', date: T, cents: 725, account: 'eur-spending', category: 'transport', need: 'want', beforeStart: false })
    const all = await d.entries.toArray()
    expect([await spent(), await bal('eur-spending'), owed(ious(all), 'EUR', 'me'), spentBetween(all, 'EUR', T, T)]).toEqual([725, 10000, 725, 725])
    expect(safeToSpend(40000, all, [], 'EUR', T).spentToday).toBe(725)
    await settle(d, [pay(all[0]!.id, 725, { type: 'repayment', person: 'Ana', account: 'eur-spending' })])
    expect([await spent(), await bal('eur-spending'), owed(ious(await d.entries.toArray()), 'EUR', 'me')]).toEqual([725, 9275, 0])
  })
  it('a loan from before setup moves nothing until it is repaid', async () => {
    await saveIou(d, { type: 'loan', person: 'Leo', note: '', date: '2025-12-01', cents: 500, account: 'eur-spending', category: null, need: null, beforeStart: true })
    expect(await bal('eur-spending')).toBe(10000)
    await settle(d, [pay((await d.entries.toArray())[0]!.id, 500, { person: 'Leo' })])
    expect(await bal('eur-saving')).toBe(5500)
  })
  it('settles several together or not at all', async () => {
    await addEntries(d, [buy('x', '4', friend('Leo', '4')), buy('y', '6', friend('Leo', '6'))])
    expect(await settle(d, [pay('x', 400), pay('y', 700)])).toBeNull()
    expect(await d.entries.count()).toBe(2)
    expect(await settle(d, [pay('x', 400), pay('y', 600)])).not.toBeNull()
    expect(await bal('eur-saving')).toBe(6000)
  })
})

it('backs up and restores bills and debts, and refuses damaged ones', async () => {
  await addEntries(d, [buy('a', '10', mom('10'))])
  await makeBill(d, bill('b'), ['a'], [])
  await settle(d, [pay('b', 300)])
  await saveIou(d, { type: 'debt', person: 'Ana', note: 'Taxi', date: T, cents: 725, account: 'eur-spending', category: null, need: null, beforeStart: false })
  const file = JSON.stringify(makeBackup(await readAll(d)))
  const fresh = new PocketDb(`q${n++}`)
  await restoreBackup(fresh, parseBackup(file))
  expect(await readAll(fresh)).toEqual(await readAll(d))
  const bad = (change: (x: any) => void) => { const b = JSON.parse(file); change(b.data); return () => parseBackup(JSON.stringify(b)) }
  expect(bad((x) => (x.bills[0].month = '2026-13'))).toThrow()
  expect(bad((x) => delete x.entries.find((e: any) => e.type === 'payback').settles)).toThrow()
  expect(bad((x) => delete x.entries.find((e: any) => e.type === 'debt').person)).toThrow()
})
it('updating from stage 3 keeps purchases Mom owes, and old backups match', async () => {
  const { bills: _, examWeeks: _2, goals: _3, wishes: _4, challenges: _5, ideas: _6, trips: _t0, bigCosts: _t1, lasting: _t2, gifts: _t3, useful: _t4, sales: _t5, reminders: _t6, discounts: _t7, ...v3 } = await (async () => { await addEntries(d, [buy('a', '10', mom('10'))]); return readAll(d) })()
  const old = new Dexie(`old${n}`)
  old.version(3).stores({
    accounts: 'id', entries: 'id, date, type', budgets: 'id, [currency+month]', settings: 'id', device: 'key',
    categories: 'id', shortcuts: 'id', recurring: 'id', limits: 'id', quietDays: 'id', checkIns: 'id',
  })
  for (const [t, rows] of Object.entries(v3)) await old.table(t).bulkAdd(rows)
  old.close()
  const all = await readAll(new PocketDb(`old${n}`))
  expect(all).toEqual({ ...v3, bills: [], examWeeks: [], goals: [], wishes: [], challenges: [], ideas: [], trips: [], bigCosts: [], lasting: [], gifts: [], useful: [], sales: [], reminders: [], discounts: [] })
  expect(momOwes(all.entries, all.bills, 'EUR')).toBe(1000)
  expect(parseBackup(JSON.stringify({ app: 'pocket', schema: 3, exportedAt: '2026-01-03T10:00:00.000Z', data: v3 })).data).toEqual(all)
})
it('makes a valid PDF file', () => {
  const page = { jpeg: new Uint8Array([1, 2, 3, 250]), width: 10, height: 20 }
  const bytes = makePdf([page, page])
  const s = String.fromCharCode(...bytes)
  const at = Number(/startxref\n(\d+)/.exec(s)![1])
  expect(s.slice(at, at + 4)).toBe('xref')
  const offsets = [...s.slice(at).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]))
  offsets.forEach((o, i) => expect(s.slice(o, o + 8)).toMatch(new RegExp(`^${i + 1} 0 obj`)))
  expect([s.startsWith('%PDF-1.4'), offsets.length, s.includes('/Count 2')]).toEqual([true, 8, true])
})
