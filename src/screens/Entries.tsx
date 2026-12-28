import { useMemo, useState } from 'react'
import { deleteEntry, moneyInEntry, replaceEntry, transferEntry } from '../actions'
import { db } from '../db'
import { ACCOUNT_LABEL, currencyOf, type Entry } from '../domain/accounts'
import type { Category } from '../domain/categories'
import { formatDay } from '../domain/dates'
import { formatMoney, parseMoney } from '../domain/money'
import { billName, settledCents } from '../domain/people'
import { draftFromEntry, draftProblem, entryFromDraft, ownCost, plainAmount } from '../domain/purchase'
import { NO_FILTERS, searchEntries, TAGS, type Filters, type When } from '../domain/search'
import { useData, useToday } from '../hooks'
import { run, toast } from '../toast'
import { Button, Card, go, goBack, MoneyField, Row, Screen, SelectField, TextField } from '../ui'
import { IouForm, SettlementForm } from './People'
import { accountOptions, PurchaseFields } from './PurchaseFields'
import { MoneyInFields, moneyInProblem, TransferFields, transferProblem, type MoneyInText, type TransferText } from './Money'

function describe(e: Entry, categories: Category[]): { amount: string; detail: string } {
  if (e.type === 'purchase') {
    const c = currencyOf(e.account!)
    const cost = ownCost(e)
    return {
      amount: formatMoney(-e.amountCents!, c),
      detail: [categories.find((x) => x.id === e.category)?.name ?? 'No category', e.payback && `${e.payback.name} owes`,
        cost !== e.amountCents && `your cost ${formatMoney(cost, c)}`, e.beforeStart && 'before setup'].filter(Boolean).join(' · '),
    }
  }
  if (e.type === 'transfer') {
    const [out, into] = e.postings
    return { amount: formatMoney(-out!.cents, currencyOf(out!.account)), detail: `${ACCOUNT_LABEL[out!.account]} → ${ACCOUNT_LABEL[into!.account]}` }
  }
  if (e.type !== 'money-in' && e.type !== 'adjustment') {
    const money = formatMoney(e.amountCents!, currencyOf(e.account!))
    const before = e.beforeStart ? ' · before setup' : ''
    if (e.type === 'payback') return { amount: `+${money}`, detail: `Paid back to you · ${ACCOUNT_LABEL[e.account!]}` }
    if (e.type === 'repayment') return { amount: `−${money}`, detail: `You paid back · ${ACCOUNT_LABEL[e.account!]}` }
    if (e.type === 'loan') return { amount: `−${money}`, detail: `Lent to ${e.person}${before}` }
    if (e.type === 'debt') return { amount: money, detail: `${categories.find((x) => x.id === e.category)?.name ?? 'No category'} · ${e.person} paid for you` }
    return { amount: money, detail: 'Written off · your own cost' }
  }
  const p = e.postings[0]!
  return { amount: `${p.cents > 0 ? '+' : ''}${formatMoney(p.cents, currencyOf(p.account))}`, detail: `${e.type === 'money-in' ? 'Money in' : 'Correction'} · ${ACCOUNT_LABEL[p.account]}` }
}

export function EntryRow({ e, categories }: { e: Entry; categories: Category[] }) {
  const { amount, detail } = describe(e, categories)
  return (
    <a className="entry-row" href={`#/entry/${encodeURIComponent(e.id)}`}>
      <span className="row"><span>{e.note || 'No name'}</span><span className="money">{amount}</span></span>
      <small>{detail}</small>
    </a>
  )
}

const PAGE = 100
/** Remembered while the app is open, so coming back from an entry keeps the search. */
let lastFilters: Filters = NO_FILTERS

export function Entries() {
  const data = useData()
  const today = useToday()
  const [f, setF] = useState(lastFilters)
  const [showFilters, setShow] = useState(() => Object.entries(lastFilters).some(([k, v]) => k !== 'text' && v !== NO_FILTERS[k as keyof Filters]))
  const [limit, setLimit] = useState(PAGE)
  const set = (c: Partial<Filters>) => { lastFilters = { ...f, ...c }; setF(lastFilters); setLimit(PAGE) }
  const found = useMemo(() => (data ? searchEntries(data.entries, f, today) : []), [data, f, today])
  if (!data) return <Screen section="home" back="home" title="Everything">{null}</Screen>
  const days = new Map<string, Entry[]>()
  for (const e of found.slice(0, limit)) days.set(e.date, [...(days.get(e.date) ?? []), e])
  const active = JSON.stringify(f) !== JSON.stringify(NO_FILTERS)
  const categories = [...data.categories].sort((a, b) => a.order - b.order)
  return (
    <Screen section="home" back="home" title="Everything">
      <Card>
        <TextField label="Search" type="search" value={f.text} placeholder="Matcha, Mom…" onChange={(text) => set({ text })} />
        <button type="button" className="more" aria-expanded={showFilters} onClick={() => setShow(!showFilters)}>{showFilters ? 'Hide filters' : 'Filters'}</button>
        {showFilters && (
          <>
            <SelectField label="When" value={f.when} onChange={(v) => set({ when: v as When })}
              options={[['all', 'Any time'], ['month', 'This month'], ['last-month', 'Last month'], ['custom', 'Choose dates']]} />
            {f.when === 'custom' && (
              <div className="pair">
                <TextField label="From" type="date" value={f.from} max={f.to || today} onChange={(from) => set({ from })} />
                <TextField label="To" type="date" value={f.to} min={f.from} onChange={(to) => set({ to })} />
              </div>
            )}
            <SelectField label="Category" value={f.category} onChange={(category) => set({ category })}
              options={[['', 'All'], ...categories.map((c): [string, string] => [c.id, c.name]), ['none', 'No category']]} />
            <SelectField label="Account" value={f.account} onChange={(account) => set({ account })} options={[['', 'All'], ...accountOptions]} />
            <SelectField label="Tag" value={f.tag} onChange={(tag) => set({ tag })} options={[['', 'All'], ...TAGS.map(([v, t]): [string, string] => [v, t])]} />
          </>
        )}
        {active && <Button quiet onClick={() => set(NO_FILTERS)}>Clear search and filters</Button>}
      </Card>
      {found.length === 0 && (
        <Card tone="soft">
          <b>{active ? 'Nothing matches' : 'Nothing here yet'}</b>
          <p>{active ? 'Try fewer filters or another word.' : 'Your purchases, transfers and money in will be listed here.'}</p>
        </Card>
      )}
      {active && found.length > 0 && <p className="note" role="status">{found.length} found</p>}
      {[...days].map(([day, list]) => (
        <Card key={day}><small>{formatDay(day, today)}</small>{list.map((e) => <EntryRow key={e.id} e={e} categories={data.categories} />)}</Card>
      ))}
      {found.length > limit && <Button quiet onClick={() => setLimit(limit + PAGE)}>Show more</Button>}
    </Screen>
  )
}

export function EntryScreen({ id }: { id: string }) {
  const data = useData()
  const today = useToday()
  const e = data?.entries.find((x) => x.id === id)
  if (!data) return <Screen section="add" back="entries" title="Entry">{null}</Screen>
  if (!e) return <Screen section="add" back="entries" title="Entry"><Card><p>This entry is no longer here.</p></Card></Screen>
  return <EditEntry key={`${e.id}:${e.updatedAt}`} e={e} data={data} today={today} />
}

function EditEntry({ e, data, today }: { e: Entry; data: NonNullable<ReturnType<typeof useData>>; today: string }) {
  const [draft, setDraft] = useState(() => draftFromEntry(e))
  const [income, setIncome] = useState<MoneyInText>({ amount: plainAmount(e.amountCents ?? 0), source: e.note, date: e.date, account: e.account ?? 'eur-spending' })
  const [move, setMove] = useState<TransferText>({
    from: e.postings[0]?.account ?? 'eur-spending', to: e.postings[1]?.account ?? 'eur-saving',
    out: plainAmount(-(e.postings[0]?.cents ?? 0)), into: plainAmount(e.postings[1]?.cents ?? 0), date: e.date, note: e.note,
  })
  const [fix, setFix] = useState(plainAmount(e.postings[0]?.cents ?? 0))
  const [problem, setProblem] = useState<string | null>(null)

  const paid = settledCents(data.entries, e.id)
  const bill = e.type === 'purchase' && e.payback?.who === 'mom' ? data.bills.find((b) => b.id === e.billId) : undefined
  /** Money a friend already paid must stay attached to something that is at least that big. */
  const clash = (next: Entry) =>
    paid > 0 && (next.payback?.who !== 'friend' || next.payback.cents < paid || currencyOf(next.account!) !== currencyOf(e.account!))
      ? `${e.payback?.name} already settled ${formatMoney(paid, currencyOf(e.account!))}. Delete that payment first, or keep at least that much` : null
  const build = (): Entry | string => {
    const now = Date.now()
    if (e.type === 'purchase') {
      const typed = draftProblem(draft, today)
      if (typed) return typed
      const next = entryFromDraft(draft, e.id, now, e)
      return clash(next) ?? next
    }
    if (e.type === 'money-in') return moneyInProblem(income, today) ?? moneyInEntry({ ...income, cents: parseMoney(income.amount)! }, e, now)
    if (e.type === 'transfer') return transferProblem(move, today) ?? transferEntry({ ...move, outCents: parseMoney(move.out)!, inCents: parseMoney(move.into) ?? 0 }, e, now)
    const cents = parseMoney(fix)
    return cents ? { ...e, postings: [{ ...e.postings[0]!, cents }], updatedAt: now } : 'Type an amount, or delete the correction'
  }
  const save = async () => {
    const next = build()
    if (typeof next === 'string') return setProblem(next)
    if (await run('Changes saved.', () => replaceEntry(db, next))) goBack('entries')
  }
  const remove = async () => {
    if (paid > 0) return setProblem('Payments belong to this. Delete those first')
    if (await run('Deleted.', () => deleteEntry(db, e.id))) goBack('entries') }
  const shortcut = async () => {
    const amountCents = parseMoney(draft.amount)
    if (!amountCents || amountCents <= 0 || !draft.note.trim()) return toast('A shortcut needs a name and an amount.')
    const s = { id: crypto.randomUUID(), note: draft.note.trim(), amountCents, account: draft.account, category: draft.category, need: draft.need }
    await run('Shortcut added to the Add screen.', async () => { await db.shortcuts.add(s); return () => db.shortcuts.delete(s.id) })
  }
  return (
    <Screen section="add" back="entries" title={{ purchase: 'Purchase', 'money-in': 'Money in', transfer: 'Transfer', adjustment: 'Correction', payback: 'Paid back', repayment: 'Paid back', 'write-off': 'Written off', loan: 'Money lent', debt: 'A friend paid' }[e.type as string] ?? 'Entry'}>
      {bill && <Card tone="soft"><p>This is on Mom’s {billName(bill)}. Changes here change that bill too.</p><Button quiet onClick={() => go('bill', bill.id)}>Open the bill</Button></Card>}
      {e.type === 'loan' || e.type === 'debt' ? <IouForm data={data} old={e} onSaved={() => goBack('entries')} />
        : e.settles ? <SettlementForm e={e} data={data} /> : (
          <>
          <Card>
            {e.type === 'purchase' && <PurchaseFields open draft={draft} onChange={setDraft} categories={data.categories} today={today} setupDate={data.settings[0]?.setupDate ?? today} />}
            {e.type === 'money-in' && (
              <>
                <MoneyInFields value={income} onChange={setIncome} today={today} />
                {!!e.setAsideCents && <Row label="Set aside for bills" value={formatMoney(e.setAsideCents, currencyOf(e.account!))} />}
              </>
            )}
            {e.type === 'transfer' && <TransferFields value={move} onChange={setMove} today={today} />}
            {e.type === 'adjustment' && (
              <>
                <p>A correction to {ACCOUNT_LABEL[e.postings[0]!.account]}. It isn’t spending or income.</p>
                <MoneyField label="Added or taken away" currency={currencyOf(e.postings[0]!.account)} value={fix} onChange={setFix} allowNegative />
              </>
            )}
          </Card>
          <Button onClick={() => void save()}>Save changes</Button>
          </>
        )}
      {problem && <p role="alert" className="note">{problem}.</p>}
      {e.type === 'purchase' && <Button quiet onClick={() => void shortcut()}>Make a one-tap shortcut</Button>}
      {e.type === 'money-in' && !e.account!.endsWith('saving') && <Button quiet onClick={() => go('split', e.id)}>Split this money</Button>}
      <Button quiet onClick={() => void remove()}>Delete</Button>
    </Screen>
  )
}
