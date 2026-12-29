import { accountId, currencyOf, type AccountId, type Entry } from './accounts'
import { formatDay, monthName } from './dates'
import { CURRENCIES, formatMoney, type Currency } from './money'

/**
 * A bill for Mom. It holds no amounts: its lines are the purchases that carry its id,
 * so a bill, the budget and the balances can never disagree.
 */
export interface Bill {
  id: string
  /** Month in the title, YYYY-MM. */
  month: string
  createdOn: string
  createdAt: number
  sentOn: string | null
  /** My name on the bill. Optional. */
  from: string
  thanks: string
  /** The later bill that took over what was left unpaid. */
  carriedTo: string | null
}
type PerCurrency = Record<Currency, number>
const zero = (): PerCurrency => ({ EUR: 0, USD: 0 })
const byDate = (a: Entry, b: Entry) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt

const settled = (entries: Entry[], id: string, types: Entry['type'][], c?: Currency) =>
  entries.reduce((s, e) => (e.settles === id && types.includes(e.type) && (!c || currencyOf(e.account!) === c) ? s + e.amountCents! : s), 0)
/** Everything already paid or written off on one thing. */
export const settledCents = (entries: Entry[], id: string) => settled(entries, id, ['payback', 'repayment', 'write-off'])

export interface BillLine { id: string; label: string; date: string; currency: Currency; cents: number }
export type BillStatus = 'Not sent' | 'Sent' | 'Partly paid' | 'Paid' | 'Carried over' | 'Closed'
export interface BillView {
  bill: Bill
  lines: BillLine[]
  total: PerCurrency
  received: PerCurrency
  writtenOff: PerCurrency
  /** Unpaid on this bill, even when a later bill took it over. */
  left: PerCurrency
  /** What can still be paid here. */
  open: PerCurrency
  /** Paid beyond the total, after a purchase was changed. */
  over: PerCurrency
  status: BillStatus
}
export const billName = (b: Pick<Bill, 'month'>) => `${monthName(b.month)} bill`

export function viewBill(bill: Bill, bills: Bill[], entries: Entry[], seen: string[] = []): BillView {
  const lines: BillLine[] = entries
    .filter((e) => e.type === 'purchase' && e.payback?.who === 'mom' && e.billId === bill.id).sort(byDate)
    .map((e) => ({ id: e.id, label: e.note || 'No name', date: e.date, currency: currencyOf(e.account!), cents: e.payback!.cents }))
  for (const old of bills) {
    // `seen` only matters for a damaged backup where two bills point at each other.
    if (old.carriedTo !== bill.id || old.id === bill.id || seen.includes(old.id)) continue
    const { left } = viewBill(old, bills, entries, [...seen, bill.id])
    for (const c of CURRENCIES)
      if (left[c] > 0) lines.push({ id: `${old.id}:${c}`, label: `Left from the ${billName(old)}`, date: old.createdOn, currency: c, cents: left[c] })
  }
  const v = { total: zero(), received: zero(), writtenOff: zero(), left: zero(), open: zero(), over: zero() }
  const carried = bills.some((b) => b.id === bill.carriedTo)
  for (const c of CURRENCIES) {
    v.total[c] = lines.reduce((s, l) => (l.currency === c ? s + l.cents : s), 0)
    v.received[c] = settled(entries, bill.id, ['payback'], c)
    v.writtenOff[c] = settled(entries, bill.id, ['write-off'], c)
    const rest = v.total[c] - v.received[c] - v.writtenOff[c]
    v.left[c] = Math.max(0, rest)
    v.over[c] = Math.max(0, -rest)
    v.open[c] = carried ? 0 : v.left[c]
  }
  const any = (x: PerCurrency) => x.EUR > 0 || x.USD > 0
  const status: BillStatus = any(v.open)
    ? any(v.received) || any(v.writtenOff) ? 'Partly paid' : bill.sentOn ? 'Sent' : 'Not sent'
    : carried && any(v.left) ? 'Carried over' : any(v.writtenOff) ? 'Closed' : any(v.total) || any(v.received) ? 'Paid' : 'Not sent'
  return { bill, lines, ...v, status }
}
export const viewBills = (bills: Bill[], entries: Entry[]): BillView[] =>
  [...bills].sort((a, b) => b.createdAt - a.createdAt).map((b) => viewBill(b, bills, entries))

/** Purchases Mom owes for that are on no bill yet. */
export function momList(entries: Entry[], bills: Bill[]): Entry[] {
  const known = new Set(bills.map((b) => b.id))
  return entries.filter((e) => e.type === 'purchase' && e.payback?.who === 'mom' && !(e.billId && known.has(e.billId))).sort(byDate)
}
/** Bills Mom already has, with something unpaid that the next bill can take over. */
export const carryable = (views: BillView[]) =>
  views.filter((v) => (v.open.EUR > 0 || v.open.USD > 0) && (v.bill.sentOn !== null || v.status === 'Partly paid'))

export const momOwes = (entries: Entry[], bills: Bill[], c: Currency): number =>
  momList(entries, bills).reduce((s, e) => (currencyOf(e.account!) === c ? s + e.payback!.cents : s), 0) +
  viewBills(bills, entries).reduce((s, v) => s + v.open[c], 0)

/** One thing between a friend and me. */
export interface Iou {
  entry: Entry
  person: string
  owes: 'they' | 'me'
  currency: Currency
  cents: number
  paid: number
  writtenOff: number
  open: number
}
export const personKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ')

export function ious(entries: Entry[]): Iou[] {
  const out: Iou[] = []
  for (const entry of entries) {
    const share = entry.type === 'purchase' && entry.payback?.who === 'friend' ? entry.payback : null
    if (!share && entry.type !== 'loan' && entry.type !== 'debt') continue
    const cents = share ? share.cents : entry.amountCents!
    const paid = settled(entries, entry.id, ['payback', 'repayment'])
    const writtenOff = settled(entries, entry.id, ['write-off'])
    out.push({
      entry, person: share ? share.name : entry.person!, owes: entry.type === 'debt' ? 'me' : 'they', currency: currencyOf(entry.account!),
      cents, paid, writtenOff, open: Math.max(0, cents - paid - writtenOff),
    })
  }
  return out.sort((a, b) => byDate(a.entry, b.entry))
}
export const owed = (list: Iou[], c: Currency, owes: Iou['owes']) =>
  list.reduce((s, i) => (i.currency === c && i.owes === owes ? s + i.open : s), 0)

export interface Person { key: string; name: string; items: Iou[] }
/** People with something open first, then by name. */
export function people(list: Iou[]): Person[] {
  const map = new Map<string, Person>()
  for (const i of list) {
    const key = personKey(i.person)
    const p = map.get(key) ?? { key, name: i.person, items: [] }
    p.items.push(i)
    map.set(key, p)
  }
  const open = (p: Person) => p.items.some((i) => i.open > 0)
  return [...map.values()].sort((a, b) => Number(open(b)) - Number(open(a)) || a.name.localeCompare(b.name))
}

export interface NewSettlement {
  type: 'payback' | 'repayment' | 'write-off'
  /** Bill or entry being settled. */
  target: string
  currency: Currency
  cents: number
  person: string
  label: string
  date: string
  /** Only for money I pay back; money I receive always goes to Saving. */
  account?: AccountId
  category?: string | null
}
export function settlementEntry(s: NewSettlement, id: string, now: number): Entry {
  const account = s.type === 'payback' ? accountId(s.currency, 'saving') : (s.type === 'repayment' && s.account) || accountId(s.currency, 'spending')
  const start = { payback: `From ${s.person}`, repayment: `To ${s.person}`, 'write-off': 'Written off' }[s.type]
  return {
    id, type: s.type, date: s.date, note: `${start}: ${s.label}`, amountCents: s.cents, account, person: s.person, settles: s.target,
    postings: s.type === 'write-off' ? [] : [{ account, cents: s.type === 'payback' ? s.cents : -s.cents }],
    ...(s.type === 'write-off' ? { category: s.category ?? null } : {}), createdAt: now, updatedAt: now,
  }
}
/** What is still unpaid on a bill or on one thing with a friend. */
export function openCents(target: string, c: Currency, entries: Entry[], bills: Bill[], evenIfCarried = false): number {
  const bill = bills.find((b) => b.id === target)
  if (bill) return viewBill(bill, bills, entries)[evenIfCarried ? 'left' : 'open'][c]
  const i = ious(entries).find((x) => x.entry.id === target)
  return i && i.currency === c ? i.open : 0
}

/** Loan: I gave money. Debt: a friend paid for me, which is my spending on that day. */
export interface NewIou {
  type: 'loan' | 'debt'
  person: string
  note: string
  date: string
  cents: number
  account: AccountId
  category: string | null
  need: 'need' | 'want' | null
  beforeStart: boolean
}
export const iouEntry = (n: NewIou, id: string, now: number, old?: Entry): Entry => ({
  ...old, id, type: n.type, date: n.date, note: n.note.trim(), person: n.person.trim(), amountCents: n.cents, account: n.account,
  postings: n.type === 'loan' && !n.beforeStart ? [{ account: n.account, cents: -n.cents }] : [],
  category: n.type === 'debt' ? n.category : null, need: n.type === 'debt' ? n.need : null,
  beforeStart: n.type === 'loan' && n.beforeStart, createdAt: old?.createdAt ?? now, updatedAt: now,
  // A trip has one currency, so changing the currency takes it off the trip.
  ...(old?.tripId && currencyOf(old.account!) !== currencyOf(n.account) ? { tripId: undefined, tripPart: undefined, leaveOut: false } : {}),
})

/** The bill as it is drawn and shared. */
export interface BillDoc {
  title: string
  meta: string
  groups: { currency: Currency; lines: { label: string; cents: number }[]; total: number; received: number; open: number }[]
  thanks: string
}
const shortDay = (day: string) => formatDay(day, '').replace(/^\S+,? /, '').replace(/ \d{4}$/, '')
export function billDoc(v: BillView): BillDoc {
  return {
    title: `For Mom · ${monthName(v.bill.month)} ${v.bill.month.slice(0, 4)}`,
    meta: [v.bill.from.trim() && `From ${v.bill.from.trim()}`, shortDay(v.bill.createdOn)].filter(Boolean).join(' · '),
    groups: CURRENCIES.filter((c) => v.total[c] > 0).map((c) => ({
      currency: c, total: v.total[c], received: v.received[c], open: v.left[c],
      lines: v.lines.filter((l) => l.currency === c).map((l) => ({ label: `${l.label} (${shortDay(l.date)})`, cents: l.cents })),
    })),
    thanks: v.bill.thanks.trim(),
  }
}
export function billText(d: BillDoc): string {
  const parts = d.groups.map((g) => [
    ...g.lines.map((l) => `• ${l.label}: ${formatMoney(l.cents, g.currency)}`), `Total: ${formatMoney(g.total, g.currency)}`,
    ...(g.received > 0 ? [`Already paid: ${formatMoney(g.received, g.currency)}`, `Still open: ${formatMoney(g.open, g.currency)}`] : []),
  ].join('\n'))
  return [`${d.title}\n${d.meta}`, ...parts, d.thanks].filter(Boolean).join('\n\n')
}
export function reminderText(p: Person): string {
  const open = p.items.filter((i) => i.owes === 'they' && i.open > 0)
  const list = open.map((i) => `${formatMoney(i.open, i.currency)} for ${i.entry.note || 'what I lent you'} (${shortDay(i.entry.date)})`)
  const totals = CURRENCIES.map((c) => [owed(open, c, 'they'), c] as const).filter(([n]) => n > 0).map(([n, c]) => formatMoney(n, c)).join(' and ')
  return list.length === 1 ? `Hi ${p.name}! A little reminder about ${list[0]}. Thank you!`
    : `Hi ${p.name}! A little reminder:\n${list.map((l) => `• ${l}`).join('\n')}\nTotal: ${totals}. Thank you!`
}
