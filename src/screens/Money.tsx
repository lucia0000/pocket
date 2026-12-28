import { useRef, useState } from 'react'
import { addEntries, addMoneyIn, applySplit, correctBalance, transferEntry } from '../actions'
import { db } from '../db'
import { ACCOUNT_IDS, ACCOUNT_LABEL, accountId, balances, currencyOf, type AccountId, type Entry } from '../domain/accounts'
import { upcomingCents } from '../domain/budget'
import { isDay, monthName } from '../domain/dates'
import { formatMoney, parseMoney } from '../domain/money'
import { monthIn, monthSpent, plainAmount } from '../domain/purchase'
import { useData, useToday } from '../hooks'
import { run } from '../toast'
import { Button, Card, Chip, CurrencyToggle, go, MoneyField, readAmount, Row, Screen, SelectField, TextField, useCurrency } from '../ui'
import { accountOptions } from './PurchaseFields'
import { EntryRow } from './Entries'

const dateProblem = (date: string, today: string) => (!isDay(date) ? 'Choose a date' : date > today ? 'This date is in the future' : null)

export interface MoneyInText { amount: string; source: string; date: string; account: AccountId }
export const moneyInProblem = (t: MoneyInText, today: string) =>
  (parseMoney(t.amount) ?? 0) <= 0 ? 'Type an amount above zero' : dateProblem(t.date, today)
export function MoneyInFields({ value: v, onChange, today }: { value: MoneyInText; onChange: (t: MoneyInText) => void; today: string }) {
  return (
    <>
      <MoneyField label="Amount" currency={currencyOf(v.account)} value={v.amount} onChange={(amount) => onChange({ ...v, amount })} />
      <TextField label="Where from?" value={v.source} placeholder="Parents, tutoring…" onChange={(source) => onChange({ ...v, source })} />
      <TextField label="Date" type="date" value={v.date} max={today} onChange={(date) => onChange({ ...v, date })} />
      <SelectField label="Into" value={v.account} options={accountOptions} onChange={(a) => onChange({ ...v, account: a as AccountId })} />
    </>
  )
}

export function MoneyInScreen() {
  const data = useData()
  const today = useToday()
  const [currency, setCurrency] = useCurrency()
  const [text, setText] = useState<MoneyInText>({ amount: '', source: '', date: today, account: accountId(currency, 'spending') })
  const [monthly, setMonthly] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const busy = useRef(false)
  if (!data) return <Screen section="add" back="add" title={<>Money<br />coming in</>}>{null}</Screen>
  const month = today.slice(0, 7)
  const total = monthIn(data.entries, currency, month)
  const out = monthSpent(data.entries.map((e) => ({ ...e, leaveOut: false })), currency, month, data.settings[0])
  const recent = data.entries.filter((e) => e.type === 'money-in' && currencyOf(e.account!) === currency)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 5)
  const save = async () => {
    const p = moneyInProblem(text, today)
    if (p) return setProblem(p)
    if (busy.current) return
    busy.current = true
    let id = ''
    const ok = await run('Money added.', async () => {
      const r = await addMoneyIn(db, { cents: parseMoney(text.amount)!, source: text.source, date: text.date, account: text.account }, monthly)
      id = r.id
      return r.undo
    })
    busy.current = false
    if (!ok) return
    setText({ ...text, amount: '', source: '' })
    setMonthly(false)
    setProblem(null)
    if (text.account.endsWith('spending')) go('split', id)
  }
  return (
    <Screen section="add" back="add" title={<>Money<br />coming in</>}>
      <CurrencyToggle value={currency} onChange={(c) => { setCurrency(c); setText({ ...text, account: accountId(c, text.account.endsWith('saving') ? 'saving' : 'spending') }) }} />
      <Card tone="success">
        <small>In this {monthName(month)}</small>
        <b className="t-hero money">{formatMoney(total, currency)}</b>
        <small>Your own spending: {formatMoney(out, currency)}</small>
      </Card>
      <Card>
        <MoneyInFields value={text} onChange={setText} today={today} />
        <div className="chips"><Chip on={monthly} onClick={() => setMonthly(!monthly)}>Comes every month</Chip></div>
        {monthly && <small>Pocket will ask each month whether it arrived.</small>}
      </Card>
      {problem && <p role="alert" className="note">{problem}.</p>}
      <Button onClick={() => void save()}>Add money in</Button>
      {recent.length > 0 && <Card><small>Latest</small>{recent.map((e) => <EntryRow key={e.id} e={e} categories={data.categories} />)}</Card>}
    </Screen>
  )
}

export function Split({ id }: { id: string }) {
  const data = useData()
  const today = useToday()
  const e = data?.entries.find((x) => x.id === id && x.type === 'money-in')
  if (!data) return <Screen section="add" back="money-in" title="Payday split">{null}</Screen>
  if (!e) return <Screen section="add" back="money-in" title="Payday split"><Card><p>This money is no longer here.</p></Card></Screen>
  const last = data.entries.filter((x) => x.type === 'transfer' && x.note === 'Payday saving' && x.postings[0]?.account === e.account)
    .sort((a, b) => b.createdAt - a.createdAt)[0]
  const bills = upcomingCents(data.recurring, currencyOf(e.account!), today)
  return <SplitForm key={e.id} e={e} lastSaving={last?.postings[1]?.cents ?? null} bills={bills} />
}
function SplitForm({ e, lastSaving, bills }: { e: Entry; lastSaving: number | null; bills: number }) {
  const today = useToday()
  const total = e.amountCents!
  const currency = currencyOf(e.account!)
  const aside0 = Math.min(bills, total)
  // Last time's amount, or a tenth in whole euros or dollars.
  const save0 = Math.min(lastSaving ?? Math.floor(total / 1000) * 100, total - aside0)
  const [save, setSave] = useState(plainAmount(save0))
  const [aside, setAside] = useState(plainAmount(e.setAsideCents || aside0))
  const s = readAmount(save), a = readAmount(aside)
  const rest = s === null || a === null ? null : total - s - a
  const ok = rest !== null && rest >= 0
  const confirm = async () => {
    if (!ok) return
    if (await run(s! > 0 ? `${formatMoney(s!, currency)} moved to Saving.` : 'Split saved.', () => applySplit(db, e, s!, a!, today))) go('home')
  }
  return (
    <Screen section="add" back="money-in" title={<>Payday<br />split</>}>
      <Card tone="soft"><Row label={e.note || 'Money in'} value={<b>{formatMoney(total, currency)}</b>} /><p>A suggestion. Change it however you like.</p></Card>
      <Card>
        <MoneyField label="Move to Saving" currency={currency} value={save} onChange={setSave} />
        <MoneyField label="Set aside for bills" currency={currency} value={aside} onChange={setAside} />
        <small>{bills > 0 ? `Bills still to come this month: ${formatMoney(bills, currency)}. ` : ''}This part is a label. It stays in Spending.</small>
        <Row label="Free to spend" value={<b>{rest === null ? '' : formatMoney(rest, currency)}</b>} />
      </Card>
      {rest !== null && rest < 0 && <p role="alert" className="note">That’s more than what came in.</p>}
      <Button disabled={!ok} onClick={() => void confirm()}>Confirm</Button>
      <Button quiet onClick={() => go('home')}>Not this time</Button>
    </Screen>
  )
}

export interface TransferText { from: AccountId; to: AccountId; out: string; into: string; date: string; note: string }
const sameCurrency = (t: TransferText) => currencyOf(t.from) === currencyOf(t.to)
export function transferProblem(t: TransferText, today: string): string | null {
  if (t.from === t.to) return 'Choose two different accounts'
  if ((parseMoney(t.out) ?? 0) <= 0) return 'Type the amount that left'
  if (!sameCurrency(t) && (parseMoney(t.into) ?? 0) <= 0) return 'Type the amount that arrived'
  return dateProblem(t.date, today)
}
export function TransferFields({ value: v, onChange, today }: { value: TransferText; onChange: (t: TransferText) => void; today: string }) {
  const same = sameCurrency(v)
  return (
    <>
      <SelectField label="From" value={v.from} options={accountOptions} onChange={(a) => onChange({ ...v, from: a as AccountId })} />
      <SelectField label="To" value={v.to} options={accountOptions} onChange={(a) => onChange({ ...v, to: a as AccountId })} />
      <MoneyField label={same ? 'Amount' : 'Amount that left'} currency={currencyOf(v.from)} value={v.out} onChange={(out) => onChange({ ...v, out })} />
      {!same && <MoneyField label="Amount that arrived" currency={currencyOf(v.to)} value={v.into} onChange={(into) => onChange({ ...v, into })} />}
      <TextField label="Date" type="date" value={v.date} max={today} onChange={(date) => onChange({ ...v, date })} />
      <TextField label="Note (optional)" value={v.note} onChange={(note) => onChange({ ...v, note })} />
    </>
  )
}
export function TransferScreen({ fromSaving }: { fromSaving: boolean }) {
  const today = useToday()
  const [currency] = useCurrency()
  const [text, setText] = useState<TransferText>({
    from: accountId(currency, fromSaving ? 'saving' : 'spending'), to: accountId(currency, fromSaving ? 'spending' : 'saving'), out: '', into: '', date: today, note: '' })
  const [problem, setProblem] = useState<string | null>(null)
  const save = async () => {
    const p = transferProblem(text, today)
    if (p) return setProblem(p)
    const e = transferEntry({ ...text, outCents: parseMoney(text.out)!, inCents: parseMoney(text.into) ?? 0 })
    if (await run('Money moved.', () => addEntries(db, [e]))) go('accounts')
  }
  return (
    <Screen section="add" back="add" title={<>Move<br />money</>}>
      <Card tone="soft"><p>Between your own accounts. It isn’t counted as spending or income.</p></Card>
      <Card><TransferFields value={text} onChange={setText} today={today} /></Card>
      {problem && <p role="alert" className="note">{problem}.</p>}
      <Button onClick={() => void save()}>Move it</Button>
    </Screen>
  )
}

export function Correct({ account }: { account: string }) {
  const data = useData()
  const today = useToday()
  const [id, setId] = useState<AccountId>(ACCOUNT_IDS.find((a) => a === account) ?? 'eur-spending')
  const [real, setReal] = useState('')
  if (!data) return <Screen section="home" back="accounts" title={<>Correct my<br />balance</>}>{null}</Screen>
  const now = balances(data.accounts, data.entries)[id]
  const typed = real.trim() ? readAmount(real, true) : null
  const c = currencyOf(id)
  const save = async () => {
    if (typed === null || typed === now) return
    if (await run(`${ACCOUNT_LABEL[id]} is now ${formatMoney(typed, c)}.`, async () => (await correctBalance(db, id, typed, today)) ?? undefined)) go('accounts')
  }
  return (
    <Screen section="home" back="accounts" title={<>Correct my<br />balance</>}>
      <Card>
        <SelectField label="Account" value={id} options={accountOptions} onChange={(v) => { setId(v as AccountId); setReal('') }} />
        <Row label="Pocket says" value={formatMoney(now, c)} />
        <MoneyField label="What’s really there?" currency={c} value={real} onChange={setReal} allowNegative />
        {typed !== null && <Row label="Difference" value={<b>{typed > now ? '+' : ''}{formatMoney(typed - now, c)}</b>} />}
      </Card>
      <Card tone="soft"><p>This adds a visible “Balance correction”. It isn’t spending or income.</p></Card>
      <Button disabled={typed === null || typed === now} onClick={() => void save()}>Correct it</Button>
    </Screen>
  )
}
