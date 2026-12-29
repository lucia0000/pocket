import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { addEntries, addMoneyIn, correctBalance, deleteEntry, replaceEntry, saveIou, settle, transferEntry, type Undo } from './actions'
import { makeBackup, parseBackup, readAll, restoreBackup } from './backup'
import { completeSetup, PocketDb } from './db'
import { accountId, ACCOUNT_IDS, balances, currencyOf, type AccountId, type Entry } from './domain/accounts'
import { safeToSpend } from './domain/budget'
import { addDays } from './domain/dates'
import { entriesCsv, monthReport, moved } from './domain/exports'
import { CURRENCIES } from './domain/money'
import { ious } from './domain/people'
import { emptyDraft, entryFromDraft, ownCost, plainAmount, type Draft } from './domain/purchase'

const START: Record<AccountId, number> = { 'eur-spending': 123456, 'eur-saving': 5000, 'usd-spending': 70000, 'usd-saving': 1 }
/** Same "random" numbers on every run, so a failure can be repeated. */
const dice = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
const fresh = async (name: string) => {
  const d = new PocketDb(name)
  await completeSetup(d, { start: START, budget: { EUR: 40000, USD: 9000 }, spent: { EUR: 1500, USD: 0 } }, { salt: 'a', hash: 'b', iterations: 1 }, '2026-01-10')
  return d
}
type Moves = Partial<Record<AccountId, number>>

/** Hundreds of random actions. `book` is kept by hand from the rules in the plan, without using the app's own sums. */
async function live(seed: number, steps: number) {
  const r = dice(seed), d = await fresh(`rules${seed}`), book = new Map<string, Moves>()
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!
  const day = () => addDays('2026-01-10', Math.floor(r() * 80)), cents = () => 1 + Math.floor(r() * 9000)
  const newest = async (before: Set<string>) => (await d.entries.toArray()).filter((e) => !before.has(e.id))
  const draft = (): Draft => {
    const price = cents(), paid = r() < 0.4 ? 1 + Math.floor(r() * price) : 0, refund = r() < 0.2 ? Math.floor(r() * (price - paid)) : 0, who = pick(['mom', 'friend'] as const)
    return {
      ...emptyDraft('EUR', day()), account: pick(ACCOUNT_IDS), amount: plainAmount(price), note: pick(['Matcha', '=1+1', 'Lunch; "big", with Ana', '-5 socks']), category: pick(['food', 'coffee', null]),
      need: pick(['need', 'want', null] as const), treat: r() < 0.1, leaveOut: r() < 0.1, refund: refund ? plainAmount(refund) : '', payback: paid ? { who, name: who === 'mom' ? 'Mom' : 'Ana', amount: plainAmount(paid) } : null,
    }
  }
  const purchaseMoves = (e: Entry): Moves => ({ [e.account!]: -e.amountCents! + (e.refundCents ?? 0) })
  const check = async () => {
    const want = { ...START }
    for (const m of book.values()) for (const [a, n] of Object.entries(m)) want[a as AccountId] += n
    expect(balances(await d.accounts.toArray(), await d.entries.toArray())).toEqual(want)
  }
  for (let i = 0; i < steps; i++) {
    const before = await d.entries.toArray(), known = new Set(before.map((e) => e.id)), saved = new Map(book)
    const settledIds = new Set(before.map((e) => e.settles))
    const free = before.filter((e) => e.type === 'purchase' && !settledIds.has(e.id))
    let undo: Undo | null = null
    const what = Math.floor(r() * 9)
    if (what <= 2) {
      const e = entryFromDraft(draft(), crypto.randomUUID(), i)
      undo = await addEntries(d, [e]); book.set(e.id, purchaseMoves(e))
    } else if (what === 3 && free.length) {
      const old = pick(free), next = entryFromDraft(draft(), old.id, i, old)
      undo = await replaceEntry(d, next); book.set(old.id, purchaseMoves(next))
    } else if (what === 4 && free.length) {
      const old = pick(free)
      undo = await deleteEntry(d, old.id); book.delete(old.id)
    } else if (what === 5) {
      const from = pick(ACCOUNT_IDS), to = pick(ACCOUNT_IDS.filter((a) => a !== from)), out = cents(), into = currencyOf(from) === currencyOf(to) ? out : cents()
      const e = transferEntry({ from, to, outCents: out, inCents: into, date: day(), note: '' })
      undo = await addEntries(d, [e]); book.set(e.id, { [from]: -out, [to]: into })
    } else if (what === 6) {
      const account = pick(ACCOUNT_IDS), n = cents(), x = await addMoneyIn(d, { cents: n, source: 'Pretend job', date: day(), account }, false)
      undo = x.undo; book.set(x.id, { [account]: n })
    } else if (what === 7) {
      const type = pick(['loan', 'debt'] as const), account = pick(ACCOUNT_IDS), n = cents()
      undo = await saveIou(d, { type, person: 'Marta', note: 'Taxi', date: day(), cents: n, account, category: 'food', need: 'want', beforeStart: false })
      for (const e of await newest(known)) book.set(e.id, type === 'loan' ? { [account]: -n } : {})
    } else {
      const open = ious(before).filter((x) => x.open > 0)
      if (open.length && r() < 0.8) {
        const x = pick(open), n = 1 + Math.floor(r() * x.open), type = r() < 0.25 && x.owes === 'they' ? 'write-off' : x.owes === 'they' ? 'payback' : 'repayment'
        undo = await settle(d, [{ type, target: x.entry.id, currency: x.currency, cents: n, person: x.person, label: 'x', date: day() }])
        const moves: Moves = type === 'write-off' ? {} : type === 'payback' ? { [accountId(x.currency, 'saving')]: n } : { [accountId(x.currency, 'spending')]: -n }
        for (const e of await newest(known)) book.set(e.id, moves)
      } else {
        const account = pick(ACCOUNT_IDS), now = balances(await d.accounts.toArray(), before)[account], real = cents()
        undo = await correctBalance(d, account, real, day())
        for (const e of await newest(known)) book.set(e.id, { [account]: real - now })
      }
    }
    await check()
    if (undo && r() < 0.3) {
      await undo()
      book.clear(); for (const [k, v] of saved) book.set(k, v)
      await check()
      const sort = (l: Entry[]) => [...l].sort((a, b) => a.id.localeCompare(b.id))
      expect(sort(await d.entries.toArray())).toEqual(sort(before))
    }
  }
  return d
}

describe('hundreds of random actions, undos included', () => {
  it.each([1, 22, 333, 4444])('leave every balance exact, and every export agrees (seed %i)', async (seed) => {
    const d = await live(seed, 150), data = await readAll(d), b = balances(data.accounts, data.entries), s = data.settings[0]!
    expect(data.entries.length).toBeGreaterThan(40)

    // Backup, then restore on a fresh phone: identical.
    const other = await fresh(`other${seed}`)
    await restoreBackup(other, parseBackup(JSON.stringify(makeBackup(data))))
    expect(await readAll(other)).toEqual(data)

    // The spreadsheet's account columns add up to the balances, in both ways of writing money.
    for (const comma of [false, true]) {
      const rows = readCsv(entriesCsv(data, s.setupDate, comma), comma ? ';' : ',')
      expect(rows).toHaveLength(data.entries.length + 2)
      expect(new Set(rows.map((x) => x.length)).size).toBe(1)
      ACCOUNT_IDS.forEach((id, i) => {
        const total = rows.slice(1).reduce((t, x) => t + (x[6 + i] ? Math.round(Number(x[6 + i]!.replace(',', '.')) * 100) : 0), 0)
        expect(total).toBe(b[id])
      })
      expect(rows.every((x) => !/^[=+@]/.test(x[2]!))).toBe(true)
    }

    // Month reports: every way of splitting money out gives the same total, and balances chain from month to month.
    for (const c of CURRENCIES) for (const month of ['2026-01', '2026-02', '2026-03']) {
      const m = monthReport(data, c, month, '2026-04-02', 40000, s)
      expect(m.categories.reduce((t, x) => t + x.cents, 0) + m.typed).toBe(m.out)
      expect(m.needs + m.wants + m.treats + m.unmarked + m.typed).toBe(m.out)
      expect(m.kept).toBe(m.in - m.out)
      if (month === '2026-03') expect([m.spending, m.saving]).toEqual([b[accountId(c, 'spending')], b[accountId(c, 'saving')]])
      if (month !== '2026-01') {
        const p = monthReport(data, c, month === '2026-02' ? '2026-01' : '2026-02', '2026-04-02', 40000, s)
        expect(p.spending + p.saving + m.entries.reduce((t, e) => t + (moved(e, c) ?? 0), 0)).toBe(m.spending + m.saving)
      }
      // Safe to spend, written out again from section 4 of the plan.
      const today = month === '2026-02' ? '2026-02-17' : `${month}-28`, last = month === '2026-02' ? 28 : 31
      const own = data.entries.filter((e) => ['purchase', 'debt', 'write-off'].includes(e.type) && currencyOf(e.account!) === c && !e.leaveOut && e.date.startsWith(month))
      const now = own.filter((e) => e.date === today && e.type !== 'write-off').reduce((t, e) => t + ownCost(e), 0)
      const earlier = own.reduce((t, e) => t + ownCost(e), 0) - now + (month === '2026-01' ? s.spentBeforeSetup[c] : 0)
      expect(safeToSpend(90000, data.entries, [], c, today, s).safe).toBe(Math.floor(Math.max(0, 90000 - earlier) / (last - Number(today.slice(8)) + 1)) - now)
    }
  })
})

/** A tiny independent CSV reader. */
function readCsv(file: string, separator: string): string[][] {
  const rows: string[][] = [['']]
  let quoted = false
  const text = file.replace(/^\uFEFF/, '').replace(/\r\n$/, '')
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!, row = rows.at(-1)!
    if (quoted && ch === '"' && text[i + 1] === '"') { row[row.length - 1] += '"'; i++ }
    else if (ch === '"') quoted = !quoted
    else if (!quoted && ch === separator) row.push('')
    else if (!quoted && ch === '\r') { rows.push(['']); i++ }
    else row[row.length - 1] += ch
  }
  return rows
}
it('writes notes safely and money the way the spreadsheet does', async () => {
  const d = await fresh('csv')
  await addEntries(d, [entryFromDraft({ ...emptyDraft('EUR', '2026-01-12'), amount: '12.50', note: 'Say "hi"; ok, =x', category: 'food', payback: { who: 'mom', name: 'Mom', amount: '2.50' } }, 'a', 1)])
  const data = await readAll(d)
  expect(entriesCsv(data, '2026-01-10', true).split('\r\n')[2]).toBe('2026-01-12;Purchase;"Say ""hi""; ok, =x";EUR;12,50;10,00;-12,50;;;;€ Spending;Food;;;;;;;;Mom;2,50;;;;')
  expect(entriesCsv(data, '2026-01-10', false).split('\r\n')[1]).toMatch(/^2026-01-10,Starting balance,,,,,1234\.56,50\.00,700\.00,0\.01,/)
})
