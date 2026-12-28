import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, expect, it } from 'vitest'
import { addMoneyIn, addEntries, applySplit, confirmRepeat, correctBalance, deleteEntry, replaceEntry, transferEntry } from './actions'
import { makeBackup, parseBackup, readAll, restoreBackup } from './backup'
import { completeSetup, PocketDb } from './db'
import { balances, type AccountId } from './domain/accounts'
import { DEFAULT_CATEGORIES } from './domain/categories'
import { emptyDraft, entryFromDraft } from './domain/purchase'
import { hashPasscode } from './passcode'

const T = '2026-01-14'
const start = { 'eur-spending': 10000, 'eur-saving': 5000, 'usd-spending': 2000, 'usd-saving': 0 }
let n = 0
let d: PocketDb
beforeEach(async () => {
  d = new PocketDb(`s${n++}`)
  await completeSetup(d, { start, budget: { EUR: 0, USD: 0 }, spent: { EUR: 0, USD: 0 } }, await hashPasscode('2580'), T)
})
const bal = async (a: AccountId) => balances(await d.accounts.toArray(), await d.entries.toArray())[a]
const purchase = (id: string) =>
  entryFromDraft({ ...emptyDraft('EUR', T), amount: '18.80', note: 'Made up', category: 'health', payback: { who: 'mom', name: '', amount: '18.80' } }, id, 1)

const v1Data = {
  accounts: [
    { id: 'eur-spending', currency: 'EUR', kind: 'spending', startCents: 123456 }, { id: 'eur-saving', currency: 'EUR', kind: 'saving', startCents: 7 },
    { id: 'usd-spending', currency: 'USD', kind: 'spending', startCents: 0 }, { id: 'usd-saving', currency: 'USD', kind: 'saving', startCents: -5 },
  ],
  entries: [],
  budgets: [{ id: 'EUR:2026-01', currency: 'EUR', month: '2026-01', cents: 40000 }],
  settings: [{ id: 'main', setupDate: '2026-01-02', spentBeforeSetup: { EUR: 1, USD: 2 }, usdRateMicros: 920000 }],
}
it('updating from stage 1 keeps every number and the passcode', async () => {
  const old = new Dexie('phone')
  old.version(1).stores({ accounts: 'id', entries: 'id, date, type', budgets: 'id, [currency+month]', settings: 'id', device: 'key' })
  for (const [t, rows] of Object.entries(v1Data)) await old.table(t).bulkAdd(rows)
  const pass = { key: 'passcode', value: await hashPasscode('2580') }
  await old.table('device').add(pass)
  old.close()
  const now = new PocketDb('phone')
  expect(await readAll(now)).toMatchObject({
    settings: v1Data.settings, budgets: v1Data.budgets, entries: [], shortcuts: [], recurring: [],
    accounts: expect.arrayContaining(v1Data.accounts.map((a) => expect.objectContaining(a))),
  })
  expect((await now.categories.toArray()).length).toBe(DEFAULT_CATEGORIES.length)
  expect(await now.device.get('passcode')).toEqual(pass)
})
it('restores a stage 1 backup', async () => {
  const b = parseBackup(JSON.stringify({ app: 'pocket', schema: 1, exportedAt: '2026-01-03T10:00:00.000Z', data: v1Data }))
  await restoreBackup(d, b)
  expect(await bal('eur-spending')).toBe(123456)
  expect(await d.categories.count()).toBe(13)
})
it('backs up and restores everything new, and refuses damaged new parts', async () => {
  await addEntries(d, [purchase('p')])
  await addMoneyIn(d, { cents: 50000, source: 'Pretend job', date: '2026-01-01', account: 'eur-spending' }, true)
  await d.shortcuts.add({ id: 's', note: 'Bus', amountCents: 135, account: 'eur-spending', category: 'transport', need: 'need' })
  const file = JSON.stringify(makeBackup(await readAll(d)))
  const fresh = new PocketDb(`s${n++}`)
  await restoreBackup(fresh, parseBackup(file))
  expect(await readAll(fresh)).toEqual(await readAll(d))
  const bad = (change: (x: any) => void) => { const b = JSON.parse(file); change(b.data); return () => parseBackup(JSON.stringify(b)) }
  expect(bad((x) => (x.recurring[0].nextDate = '2026-02-31'))).toThrow()
  expect(bad((x) => (x.shortcuts[0].amountCents = 1.5))).toThrow()
  expect(bad((x) => (x.entries.find((e: any) => e.id === 'p').payback.cents = 'x'))).toThrow()
  expect(bad((x) => delete x.categories)).toThrow()
})
it('add, edit, delete and undo always leave the right balance', async () => {
  const undoAdd = await addEntries(d, [purchase('p'), purchase('q')])
  expect(await bal('eur-spending')).toBe(6240)
  const undoEdit = await replaceEntry(d, entryFromDraft({ ...emptyDraft('EUR', T), amount: '1' }, 'p', 2, purchase('p')))
  expect(await bal('eur-spending')).toBe(8020)
  const undoDelete = await deleteEntry(d, 'q')
  expect(await bal('eur-spending')).toBe(9900)
  await undoDelete(); await undoEdit()
  expect(await bal('eur-spending')).toBe(6240)
  await undoAdd()
  expect(await bal('eur-spending')).toBe(10000)
})
it('transfers move money between accounts, with two amounts between currencies', async () => {
  await addEntries(d, [
    transferEntry({ from: 'eur-spending', to: 'eur-saving', outCents: 1000, inCents: 0, date: T, note: '' }),
    transferEntry({ from: 'usd-spending', to: 'eur-spending', outCents: 1000, inCents: 920, date: T, note: '' }),
  ])
  expect([await bal('eur-spending'), await bal('eur-saving'), await bal('usd-spending')]).toEqual([9920, 6000, 1000])
})
it('corrects a balance with a visible entry', async () => {
  await addEntries(d, [purchase('p')])
  const undo = await correctBalance(d, 'eur-spending', 8000, T)
  expect(await bal('eur-spending')).toBe(8000)
  expect((await d.entries.where('type').equals('adjustment').toArray())[0]!.postings[0]!.cents).toBe(-120)
  await undo!()
  expect(await bal('eur-spending')).toBe(8120)
  expect(await correctBalance(d, 'eur-spending', 8120, T)).toBeNull()
})
it('a repeat changes the balance once, only when confirmed, and can be undone', async () => {
  const { undo } = await addMoneyIn(d, { cents: 5000, source: 'Pretend', date: '2025-12-31', account: 'eur-spending' }, true)
  const r = (await d.recurring.toArray())[0]!
  expect([r.nextDate, await bal('eur-spending')]).toEqual(['2026-01-31', 15000])
  const done = await confirmRepeat(d, r, 5500, '2026-02-01')
  expect(await confirmRepeat(d, r, 5500, '2026-02-01')).toBeNull()
  expect([await bal('eur-spending'), (await d.recurring.get(r.id))!.nextDate]).toEqual([20500, '2026-02-28'])
  await done!.undo()
  expect([await bal('eur-spending'), await d.recurring.get(r.id)]).toEqual([15000, r])
  await undo()
  expect([await bal('eur-spending'), await d.recurring.count()]).toEqual([10000, 0])
})
it('payday split moves savings and only labels the bills part', async () => {
  const { id } = await addMoneyIn(d, { cents: 50000, source: 'Pretend', date: T, account: 'eur-spending' }, false)
  const undo = await applySplit(d, (await d.entries.get(id))!, 5000, 14000, T)
  expect([await bal('eur-spending'), await bal('eur-saving'), (await d.entries.get(id))!.setAsideCents]).toEqual([55000, 10000, 14000])
  await undo()
  expect([await bal('eur-spending'), await bal('eur-saving')]).toEqual([60000, 5000])
})
