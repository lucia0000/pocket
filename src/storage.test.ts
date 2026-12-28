import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { budgetFor, completeSetup, PocketDb, updateNumbers, type SetupNumbers } from './db'
import { makeBackup, parseBackup, readAll, restoreBackup } from './backup'
import { checkPasscode, hashPasscode, isValidPasscode, tryUnlock } from './passcode'
import { makeIcs, repeatEvents } from './calendar'
import { REPEAT_DEFAULTS, type Recurring } from './domain/repeats'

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

describe('calendar files', () => {
  const NOW = new Date(Date.UTC(2026, 0, 1))
  it('uses local time, a reminder, and folded lines', () => {
    const ics = makeIcs([{ uid: 'u', title: 'Gym, monthly; ' + 'é'.repeat(60), day: '2026-01-02', hour: 9, minutes: 30, reminderMinutesBefore: 1440 }], NOW)
    expect(ics).toContain('DTSTART:20260102T090000\r\n')
    expect(ics).toContain('DTEND:20260102T093000\r\n')
    expect(ics).toContain('SUMMARY:Gym\\, monthly\\; ')
    expect(ics).toContain('TRIGGER:-PT1440M')
    expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true)
  })
  it('repeats like Pocket does, and warns before a trial ends', () => {
    const r: Recurring = {
      ...REPEAT_DEFAULTS, id: 'r', kind: 'purchase', note: 'Study app', amountCents: 499, account: 'usd-spending', category: null, need: null,
      nextDate: '2026-01-31', day: 31, active: true, snoozedOn: null, trialEnd: '2026-01-31',
    }
    const ics = makeIcs(repeatEvents(r, '$4.99', '2026-01-10'), NOW)
    expect(ics).toContain('RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29,30,31;BYSETPOS=-1')
    expect(ics).toContain('DTSTART:20260129T100000')
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(repeatEvents(r, '$4.99', '2026-01-30')).toHaveLength(1)
    expect(makeIcs(repeatEvents({ ...r, day: 5, nextDate: '2026-02-05', every: 12, trialEnd: null }, 'x', '2026-01-10'), NOW)).toContain('INTERVAL=12\r\n')
  })
})
