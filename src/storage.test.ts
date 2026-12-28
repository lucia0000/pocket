import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { budgetFor, completeSetup, PocketDb, updateNumbers, type SetupNumbers } from './db'
import { makeBackup, parseBackup, readAll, restoreBackup } from './backup'
import { checkPasscode, hashPasscode, isValidPasscode, tryUnlock } from './passcode'
import { makeIcs } from './calendar'

const numbers: SetupNumbers = {
  start: { 'eur-spending': 11111, 'eur-saving': 22222, 'usd-spending': 333, 'usd-saving': 0 },
  budget: { EUR: 40000, USD: 1000 },
  spent: { EUR: 500, USD: 0 },
}
let n = 0
let d: PocketDb
beforeEach(async () => {
  d = new PocketDb(`t${n++}`)
  await completeSetup(d, numbers, await hashPasscode('2580'), '2026-01-15')
  await d.entries.add({
    id: 'x', type: 'adjustment', date: '2026-01-16', note: 'made up “ñ”', createdAt: 1, updatedAt: 2,
    postings: [{ account: 'eur-spending', cents: -250 }],
  })
})

describe('backup', () => {
  it('restores identical data on a fresh install, without the passcode', async () => {
    const file = JSON.stringify(makeBackup(await readAll(d)))
    expect(file).not.toMatch(/passcode|hash|salt/)
    const fresh = new PocketDb(`t${n++}`)
    await restoreBackup(fresh, parseBackup(file))
    expect(await readAll(fresh)).toEqual(await readAll(d))
    expect(await fresh.device.count()).toBe(0)
  })
  it('refuses damaged, foreign and newer files', async () => {
    const good = makeBackup(await readAll(d))
    const bad = (change: (b: any) => void) => {
      const b = structuredClone(good) as any
      change(b)
      return () => parseBackup(JSON.stringify(b))
    }
    expect(() => parseBackup('{oops')).toThrow()
    expect(() => parseBackup('null')).toThrow()
    expect(bad((b) => (b.app = 'other'))).toThrow()
    expect(bad((b) => (b.schema = 999))).toThrow(/newer/)
    expect(bad((b) => b.data.accounts.pop())).toThrow()
    expect(bad((b) => (b.data.accounts[0].startCents = 1.5))).toThrow()
    expect(bad((b) => (b.data.entries[0].postings[0].account = 'x'))).toThrow()
    expect(bad((b) => b.data.entries.push(b.data.entries[0]))).toThrow()
    expect(bad((b) => delete b.data.settings[0].spentBeforeSetup)).toThrow()
    expect(bad(() => {})).not.toThrow()
  })
  it('keeps the old data if restoring fails halfway', async () => {
    const before = await readAll(d)
    const broken = makeBackup(structuredClone(before))
    broken.data.budgets.push(broken.data.budgets[0]!)
    await expect(restoreBackup(d, broken)).rejects.toThrow()
    expect(await readAll(d)).toEqual(before)
  })
})

it('a new budget starts this month and leaves earlier months alone', async () => {
  await updateNumbers(d, { ...numbers, budget: { EUR: 45000, USD: 1000 } }, '2026-03-02')
  const all = await d.budgets.toArray()
  expect([budgetFor(all, 'EUR', '2026-02'), budgetFor(all, 'EUR', '2026-04'), all.length]).toEqual([40000, 45000, 3])
})

describe('passcode', () => {
  it('stores a salted hash only', async () => {
    const [a, b] = [await hashPasscode('1234'), await hashPasscode('1234')]
    expect(a.hash).not.toBe(b.hash)
    expect(JSON.stringify(a)).not.toContain('"1234"')
    expect(await checkPasscode('1234', a)).toBe(true)
    expect(await checkPasscode('1235', a)).toBe(false)
    expect(['123', '1234', '123456', '1234567', '12a4'].map(isValidPasscode)).toEqual([false, true, true, false, false])
  })
  it('waits after five wrong tries', async () => {
    for (let i = 0; i < 4; i++) expect(await tryUnlock(d, '0000', 1000)).toEqual({ ok: false, waitUntil: 0 })
    expect(await tryUnlock(d, '0000', 1000)).toEqual({ ok: false, waitUntil: 31000 })
    expect(await tryUnlock(d, '2580', 2000)).toEqual({ ok: false, waitUntil: 31000 })
    expect(await tryUnlock(d, '2580', 31000)).toEqual({ ok: true })
    expect(await d.device.get('attempts')).toBeUndefined()
  })
})

it('makes a calendar file with a reminder', () => {
  const ics = makeIcs({ uid: 'u', title: 'Gym, monthly; ' + 'é'.repeat(60), start: new Date(Date.UTC(2026, 0, 2, 9)), minutes: 30, reminderMinutesBefore: 1440 })
  expect(ics).toContain('DTSTART:20260102T090000Z\r\n')
  expect(ics).toContain('DTEND:20260102T093000Z')
  expect(ics).toContain('SUMMARY:Gym\\, monthly\\; ')
  expect(ics).toContain('TRIGGER:-PT1440M')
  expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true)
})
