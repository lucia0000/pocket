import { ACCOUNT_IDS, ACCOUNT_LABEL, balances, currencyOf, accountId, type Account, type Entry, type EntryType } from './accounts'
import type { SetupInfo } from './budget'
import type { Category } from './categories'
import { monthEnd } from './dates'
import type { Currency } from './money'
import { byCategory, monthOut } from './patterns'
import { monthIn, monthSpent, ownCost, plainAmount } from './purchase'
import type { Trip } from './trips'

/* Spreadsheet of everything */
const TYPE: Record<EntryType, string> = {
  purchase: 'Purchase', 'money-in': 'Money in', transfer: 'Transfer', adjustment: 'Balance correction', payback: 'Paid back to me', repayment: 'I paid back',
  'write-off': 'Written off', loan: 'Lent', debt: 'A friend paid',
}
const COLUMNS = [
  'Date', 'Type', 'Note', 'Currency', 'Amount', 'My own cost', ...ACCOUNT_IDS.map((id) => `Change in ${ACCOUNT_LABEL[id]}`), 'Paid from or into', 'Category', 'Need or want', 'Treat',
  'Planned or impulse', 'Social', 'How it felt', 'Mood', 'Time of day', 'Who owes or is owed', 'They owe', 'Refunded', 'Subscription', 'Left out of budget', 'Trip',
]
type Cell = string | { cents: number }
/**
 * One line per entry, after one line with the starting balances, so adding up a "Change in" column gives today's balance.
 * `comma` is for phones and spreadsheets that write 12,50.
 */
export function entriesCsv(d: { accounts: Account[]; entries: Entry[]; categories: Category[]; trips: Trip[] }, setupDate: string, comma: boolean): string {
  const separator = comma ? ';' : ','
  const cell = (x: Cell): string => {
    if (typeof x !== 'string') return comma ? plainAmount(x.cents).replace('.', ',') : plainAmount(x.cents)
    // A note that starts like a formula must stay text in a spreadsheet.
    const safe = /^[=+\-@\t\r]/.test(x) ? `'${x}` : x
    return /[",;\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  const yes = (v: unknown) => (v ? 'Yes' : '')
  const find = (list: { id: string; name: string }[], id: string | null | undefined) => list.find((x) => x.id === id)?.name ?? ''
  const start = new Map(d.accounts.map((a) => [a.id, a.startCents]))
  const first: Cell[] = [setupDate, 'Starting balance', '', '', '', '', ...ACCOUNT_IDS.map((id) => ({ cents: start.get(id) ?? 0 }))]
  const rows = [...d.entries].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).map((e): Cell[] => {
    const account = e.account ?? e.postings[0]?.account
    const spends = ['purchase', 'debt', 'write-off'].includes(e.type)
    return [
      e.date, TYPE[e.type], e.note, account ? currencyOf(account) : '', { cents: e.amountCents ?? Math.abs(e.postings[0]?.cents ?? 0) }, spends ? { cents: ownCost(e) } : '',
      ...ACCOUNT_IDS.map((id): Cell => { const mine = e.postings.filter((p) => p.account === id); return mine.length ? { cents: mine.reduce((s, p) => s + p.cents, 0) } : '' }),
      account ? ACCOUNT_LABEL[account] : '', find(d.categories, e.category), e.need ?? '', yes(e.treat), e.how ?? '', yes(e.social),
      { worth: 'worth it', meh: 'meh', regret: 'regret', '': '' }[e.worth ?? ''], e.mood ?? '', e.time ?? '', e.payback?.name ?? e.person ?? '', e.payback ? { cents: e.payback.cents } : '',
      e.refundCents ? { cents: e.refundCents } : '', yes(e.subscription), yes(e.leaveOut), find(d.trips, e.tripId),
    ]
  })
  const lines = [COLUMNS, ...[first, ...rows].map((r) => [...r, ...Array<Cell>(COLUMNS.length - r.length).fill('')])]
  // The first character tells spreadsheets that accents and the euro sign are UTF-8.
  return `\uFEFF${lines.map((r) => r.map(cell).join(separator)).join('\r\n')}\r\n`
}

/* Month report */
export interface MonthReport {
  in: number; out: number; kept: number
  budget: number; counted: number
  /** Typed at setup as already spent; it has no entries of its own. */
  typed: number
  categories: { category: string | null; cents: number }[]
  needs: number; wants: number; treats: number; unmarked: number
  trips: { name: string; cents: number }[]
  spending: number; saving: number
  entries: Entry[]
}
export function monthReport(d: { accounts: Account[]; entries: Entry[]; trips: Trip[] }, c: Currency, month: string, today: string, budget: number, s: SetupInfo): MonthReport {
  const end = monthEnd(month) < today ? monthEnd(month) : today
  const typed = s.setupDate.startsWith(month) ? s.spentBeforeSetup[c] : 0
  const inMonth = d.entries.filter((e) => e.date.startsWith(month) && e.date <= end)
  // The figure typed at setup already holds entries from before it.
  const mine = inMonth.filter((e) => ownCost(e) !== 0 && currencyOf(e.account!) === c && !(e.beforeStart && typed > 0))
  const sum = (f: (e: Entry) => boolean) => mine.reduce((t, e) => (f(e) ? t + ownCost(e) : t), 0)
  const got = monthIn(inMonth, c, month), out = monthOut(inMonth, c, month, s)
  const b = balances(d.accounts, d.entries.filter((e) => e.date <= end))
  return {
    in: got, out, kept: got - out, budget, counted: monthSpent(inMonth, c, month, s), typed,
    categories: byCategory(mine, c, `${month}-01`, end).map(({ category, cents }) => ({ category, cents })),
    needs: sum((e) => e.need === 'need' && !e.treat), wants: sum((e) => e.need === 'want' && !e.treat), treats: sum((e) => !!e.treat), unmarked: sum((e) => !e.need && !e.treat),
    trips: d.trips.map((t) => ({ name: t.name, cents: sum((e) => e.tripId === t.id) })).filter((t) => t.cents > 0),
    spending: b[accountId(c, 'spending')], saving: b[accountId(c, 'saving')],
    entries: inMonth.filter((e) => (e.account !== undefined && currencyOf(e.account) === c) || e.postings.some((p) => currencyOf(p.account) === c)).sort((a, x) => a.date.localeCompare(x.date) || a.createdAt - x.createdAt),
  }
}
/** What an entry did to my money in one currency. Null when no balance moved, or it only went between my own accounts. */
export function moved(e: Entry, c: Currency): number | null {
  const mine = e.postings.filter((p) => currencyOf(p.account) === c)
  const net = mine.reduce((s, p) => s + p.cents, 0)
  return mine.length === 0 || (e.type === 'transfer' && mine.length > 1) ? null : net
}
