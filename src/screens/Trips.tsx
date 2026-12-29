import { useRef, useState } from 'react'
import { addEntries, deleteTrip } from '../actions'
import type { BackupData } from '../backup'
import { db } from '../db'
import { ACCOUNT_LABEL, accountId, type AccountId } from '../domain/accounts'
import { addDays, formatDay, isDay } from '../domain/dates'
import { formatMoney, parseMoney, type Currency } from '../domain/money'
import { plainAmount } from '../domain/purchase'
import { PARTS, readNames, sortTrips, splitExpense, tripEntries, tripExpenseEntries, tripProblem, viewTrip, type Trip, type TripPart } from '../domain/trips'
import { useData, useToday } from '../hooks'
import { run } from '../toast'
import { Button, Card, Chip, Choice, CurrencyToggle, go, LinkRow, MoneyField, Row, Screen, SelectField, TextField, useCurrency } from '../ui'
import { Bar } from './Budget'
import { EntryRow } from './Entries'
import { categoryChoices, NEED } from './PurchaseFields'

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
const partName = (p: TripPart | null) => PARTS.find(([x]) => x === p)?.[1] ?? 'Not sorted'
/** Real dates, never "yesterday"; the year only when it is another one. */
const dates = (t: Trip, today: string) => [...new Set([t.from, t.to])].map((d) => formatDay(d, `${today.slice(0, 4)}-00-00`)).join(' to ')

function dayLine(t: Trip, data: BackupData, today: string): string {
  const v = viewTrip(t, data.entries, today), money = (n: number) => formatMoney(n, t.currency)
  if (v.state === 'over') return v.left >= 0 ? 'The trip is over, and you stayed inside its budget.' : 'The trip is over.'
  const start = v.state === 'now' ? `Day ${v.day} of ${v.days}` : v.startsIn === 1 ? 'Starts tomorrow' : `Starts in ${v.startsIn} days`
  if (v.left <= 0) return start
  return v.state === 'now' ? `${start} · ${v.daysLeft === 1 ? `${money(v.perDay)} for the last day` : `about ${money(v.perDay)} a day left`}` : `${start} · about ${money(v.perDay)} a day for ${count(v.days, 'day')}`
}

export function TripsScreen() {
  const data = useData()
  const today = useToday()
  const [adding, setAdding] = useState(false)
  return (
    <Screen section="sorbet" back="home" title={<>Your<br />trips</>}>
      {data && data.trips.length === 0 && !adding && <Card><b>No trips yet</b><p>Give a trip its own budget, so it doesn’t spoil your normal month.</p></Card>}
      {data && sortTrips(data.trips, today).map((t) => {
        const v = viewTrip(t, data.entries, today)
        return <LinkRow key={t.id} to="trip" param={t.id} label={t.name} detail={`${v.state === 'now' ? 'Now · ' : ''}${dates(t, today)}`} value={v.left >= 0 ? `${formatMoney(v.left, t.currency)} left` : `${formatMoney(-v.left, t.currency)} over`} />
      })}
      {adding ? <Card><TripForm onDone={(id) => { setAdding(false); if (id) go('trip', id) }} /></Card> : data && <Button onClick={() => setAdding(true)}>Plan a trip</Button>}
    </Screen>
  )
}

function TripForm({ old, used, onDone }: { old?: Trip; used?: boolean; onDone: (id: string | null) => void }) {
  const today = useToday()
  const [last] = useCurrency()
  const [c, setC] = useState<Currency>(old?.currency ?? last)
  const [name, setName] = useState(old?.name ?? '')
  const [from, setFrom] = useState(old?.from ?? today)
  const [to, setTo] = useState(old?.to ?? addDays(today, 3))
  const [text, setText] = useState(old ? plainAmount(old.cents) : '')
  const [friends, setFriends] = useState(old?.friends.join(', ') ?? '')
  const [tried, setTried] = useState(false)
  const next: Trip = { id: old?.id ?? '', name: name.trim(), currency: c, from, to, cents: parseMoney(text) ?? 0, friends: readNames(friends), createdAt: old?.createdAt ?? 0 }
  const problem = tripProblem(next)
  const save = async () => {
    if (problem) return setTried(true)
    const t = old ? next : { ...next, id: crypto.randomUUID(), createdAt: Date.now() }
    if (await run('Trip saved.', async () => { await db.trips.put(t); return async () => { await (old ? db.trips.put(old) : db.trips.delete(t.id)) } })) onDone(t.id)
  }
  return (
    <>
      <TextField label="Where to?" value={name} onChange={setName} placeholder="Lisbon" />
      {used ? <small>The currency stays, because this trip has expenses.</small> : <CurrencyToggle value={c} onChange={setC} />}
      <TextField label="First day" type="date" value={from} onChange={(v) => { setFrom(v); if (isDay(v) && to < v) setTo(v) }} />
      <TextField label="Last day" type="date" value={to} min={from} onChange={setTo} />
      <MoneyField label="Budget for the whole trip" currency={c} value={text} onChange={setText} />
      <TextField label="Friends to split with (optional)" value={friends} onChange={setFriends} placeholder="Marta, Ana" />
      {tried && problem && <p role="alert">{problem}.</p>}
      <Button onClick={() => void save()}>Save trip</Button>
      <Button quiet onClick={() => onDone(null)}>Cancel</Button>
    </>
  )
}

export function TripScreen({ id }: { id: string }) {
  const data = useData()
  const today = useToday()
  const [mode, setMode] = useState<'closed' | 'edit' | 'delete'>('closed')
  const [all, setAll] = useState(false)
  const t = data?.trips.find((x) => x.id === id)
  if (!data || !t) return <Screen section="sorbet" back="trips" title="Trip">{data && <Card><p>This trip is no longer here.</p></Card>}</Screen>
  const money = (n: number) => formatMoney(n, t.currency)
  const v = viewTrip(t, data.entries, today), list = tripEntries(data.entries, id)
  const remove = async () => { if (await run(`${t.name} deleted.`, () => deleteTrip(db, id))) go('trips') }
  return (
    <Screen section="sorbet" back="trips" title={<>Trip mode:<br />{t.name}</>}>
      <Card tone="accent">
        <small>{v.left >= 0 ? 'Left for the trip' : 'Over the trip’s budget'}</small>
        <b className="t-display money">{money(Math.abs(v.left))}</b>
        <Row label="Spent" value={`${money(v.spent)} of ${money(t.cents)}`} />
        <Bar label="Trip budget used" part={v.spent} whole={t.cents} />
        <small>{dayLine(t, data, today)}</small>
        <small>{dates(t, today)}</small>
      </Card>
      <Button onClick={() => go('trip-add', id)}>Add a trip expense</Button>
      <Card>
        {v.parts.map((p) => (
          <div key={p.part ?? 'none'} className="bar-row"><Row label={partName(p.part)} value={money(p.cents)} /><Bar label={partName(p.part)} part={p.cents} whole={Math.max(1, ...v.parts.map((x) => x.cents))} /></div>
        ))}
      </Card>
      {v.owed.length > 0 && (
        <Card>
          <b>Split with friends</b>
          {v.owed.map((o) => <a key={o.key + o.owes} className="row tap" href={`#/friend/${encodeURIComponent(o.key)}`}><span>{o.owes === 'they' ? `${o.person} owes you` : `You owe ${o.person}`}</span><b className="money">{money(o.cents)} ›</b></a>)}
          <small>These are on your People tab too.</small>
        </Card>
      )}
      <p className="note">This is your own cost, without what friends owe you. It stays out of your monthly budget.</p>
      {list.length > 0 && (
        <Card>
          <b>{count(list.length, 'expense')}</b>
          {(all ? list : list.slice(0, 10)).map((e) => <EntryRow key={e.id} e={e} categories={data.categories} />)}
          {!all && list.length > 10 && <button type="button" className="more" onClick={() => setAll(true)}>Show all</button>}
        </Card>
      )}
      {mode === 'edit' && <Card><TripForm old={t} used={list.length > 0} onDone={() => setMode('closed')} /></Card>}
      {mode === 'delete' && (
        <Card tone="danger"><b>Delete this trip?</b><p>{list.length ? 'Its expenses stay in Everything, still outside your monthly budget.' : 'It has no expenses yet.'}</p>
          <Button onClick={() => void remove()}>Delete trip</Button><Button quiet onClick={() => setMode('closed')}>Keep it</Button>
        </Card>
      )}
      {mode === 'closed' && <><Button quiet onClick={() => setMode('edit')}>Change trip</Button><Button quiet onClick={() => setMode('delete')}>Delete trip</Button></>}
    </Screen>
  )
}

export function TripAdd({ id }: { id: string }) {
  const data = useData()
  const t = data?.trips.find((x) => x.id === id)
  return (
    <Screen section="sorbet" back="trips" title={<>Trip<br />expense</>}>
      {data && !t && <Card><p>This trip is no longer here.</p></Card>}
      {data && t && <ExpenseForm key={t.id} t={t} data={data} />}
    </Screen>
  )
}
function ExpenseForm({ t, data }: { t: Trip; data: BackupData }) {
  const today = useToday()
  const setupDate = data.settings[0]?.setupDate ?? today
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [part, setPart] = useState<TripPart | null>(null)
  const [category, setCategory] = useState<string | null>(null)
  const [need, setNeed] = useState<'need' | 'want' | null>(null)
  const [date, setDate] = useState(today)
  const [friends, setFriends] = useState<string[]>([])
  const [paidBy, setPaidBy] = useState<string | null>(null)
  const [account, setAccount] = useState<AccountId>(accountId(t.currency, 'spending'))
  const [gone, setGone] = useState(true)
  const [tried, setTried] = useState(false)
  const busy = useRef(false)
  const money = (n: number) => formatMoney(n, t.currency)
  const cents = parseMoney(text) ?? 0
  const early = isDay(date) && date < setupDate && paidBy === null
  const { each, mine } = splitExpense({ cents, friends, paidBy })
  const problem = cents <= 0 ? 'Type an amount above zero' : !isDay(date) || date > today ? 'Choose a date up to today' : each <= 0 ? 'This is too little to split' : null
  // The part fills in the everyday category, which stays visible and can be changed.
  const choosePart = (p: TripPart | null) => {
    setPart(p)
    const c = PARTS.find(([x]) => x === p)?.[2]
    if (c && data.categories.some((x) => x.id === c && !x.hidden)) setCategory(c)
  }
  const save = async () => {
    if (problem) return setTried(true)
    if (busy.current) return
    busy.current = true
    const list = tripExpenseEntries({ trip: t, cents, note, part, category, need, date, friends, paidBy, account, beforeStart: early && gone }, () => crypto.randomUUID(), Date.now())
    if (await run('Added to the trip.', () => addEntries(db, list))) go('trip', t.id)
    busy.current = false
  }
  return (
    <>
      <Card>
        <MoneyField label="The whole amount" currency={t.currency} value={text} onChange={setText} />
        <TextField label="What was it?" value={note} onChange={setNote} placeholder="Tapas" />
        <Choice label="Part of the trip" options={PARTS.map(([p, l]): [TripPart, string] => [p, l])} value={part} onChange={choosePart} />
        <TextField label="Date" type="date" value={date} max={today} onChange={setDate} />
        {t.friends.length > 0 && (
          <>
            <Choice label="Who paid?" options={[['me', 'Me'], ...t.friends.map((f): [string, string] => [f, f])]} value={paidBy ?? 'me'} onChange={(v) => setPaidBy(!v || v === 'me' ? null : v)} />
            <div role="group" aria-label="Split equally with"><small>Split equally with</small>
              <div className="chips">{t.friends.map((f) => <Chip key={f} on={friends.includes(f)} tone="mom" onClick={() => setFriends(friends.includes(f) ? friends.filter((x) => x !== f) : [...friends, f])}>{f}</Chip>)}</div>
            </div>
          </>
        )}
        {cents > 0 && (friends.length > 0 || paidBy) && (
          <div role="status">
            <Row label="Your part" value={<b>{money(mine)}</b>} />
            {paidBy ? <Row label={`You owe ${paidBy}`} value={money(mine)} /> : friends.map((f) => <Row key={f} label={`${f} owes you`} value={money(each)} />)}
            {friends.length > 1 && !paidBy && <small>Saved as one entry per friend, so each can pay you back separately.</small>}
          </div>
        )}
        {early && <Choice label="This is from before you set up Pocket. Was it already gone from your starting balance?" value={gone ? 'yes' : 'no'} onChange={(v) => { if (v) setGone(v === 'yes') }} options={[['yes', 'Yes, already gone'], ['no', 'No, take it off now']]} />}
        {!paidBy && <SelectField label="Paid from" value={account} onChange={(v) => setAccount(v as AccountId)} options={(['spending', 'saving'] as const).map((k) => [accountId(t.currency, k), ACCOUNT_LABEL[accountId(t.currency, k)]])} />}
        <Choice label="Everyday category" options={categoryChoices(data.categories, category)} value={category} onChange={setCategory} />
        <Choice label="Need or want" options={NEED} value={need} onChange={setNeed} />
      </Card>
      {tried && problem && <p role="alert" className="note">{problem}.</p>}
      <Button onClick={() => void save()}>Save expense</Button>
    </>
  )
}

/** Shown on Home while a trip is on, and in the week before it. */
export function TripOnHome({ data, today }: { data: BackupData; today: string }) {
  const soon = data.trips.filter((t) => t.to >= today && t.from <= addDays(today, 7)).sort((a, b) => a.from.localeCompare(b.from))
  return (
    <>
      {soon.map((t) => {
        const v = viewTrip(t, data.entries, today)
        return (
          <Card key={t.id} tone="soft">
            <a className="row tap" href={`#/trip/${encodeURIComponent(t.id)}`}><b>{t.name}</b><b className="money">{formatMoney(Math.abs(v.left), t.currency)} {v.left >= 0 ? 'left' : 'over'} ›</b></a>
            <small>{dayLine(t, data, today)}</small>
            <Button quiet onClick={() => go('trip-add', t.id)}>Add a trip expense</Button>
          </Card>
        )
      })}
    </>
  )
}
