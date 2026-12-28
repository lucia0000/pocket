import { useState, type ReactNode } from 'react'
import { balances, accountId, type AccountId } from '../domain/accounts'
import { formatMoney, parseRate, usdToEurCents, type Currency } from '../domain/money'
import { addDays, daysAgo, weekStart } from '../domain/dates'
import { db } from '../db'
import { askStillUsing, dueRepeats } from '../domain/repeats'
import { useData, useLastBackup, useToday } from '../hooks'
import { DueCard } from './Repeats'
import { CategoryBars, MonthEnd, SafeCard } from './Budget'
import { OwedOnHome } from './People'
import { checkInDue } from './Calendar'
import { StillUsing } from './Subs'
import { Button, Card, CurrencyToggle, go, LinkRow, Row, Screen, useCurrency, type Section } from '../ui'

export function Home() {
  const data = useData()
  const last = useLastBackup()
  const today = useToday()
  const [currency, setCurrency] = useCurrency()
  if (!data || last === undefined) return <Screen section="home" hero title={<>Hi, here’s<br />your money</>}>{null}</Screen>
  const b = balances(data.accounts, data.entries)
  const due = dueRepeats(data.recurring, today)
  const unsure = askStillUsing(data.recurring, today)[0]
  const goal = data.checkIns.find((c) => c.id === addDays(weekStart(today), -7))?.goal
  const age = last === null ? null : daysAgo(last)
  return (
    <Screen section="home" hero title={<>Hi, here’s<br />your money</>}>
      <CurrencyToggle value={currency} onChange={setCurrency} />
      <div className="pair">
        <Card tone="accent"><span>Spending</span><b className="t-figure money">{formatMoney(b[accountId(currency, 'spending')], currency)}</b></Card>
        <Card><span>Saving</span><b className="t-figure money">{formatMoney(b[accountId(currency, 'saving')], currency)}</b></Card>
      </div>
      <SafeCard data={data} currency={currency} today={today} />
      {due.slice(0, 2).map((r) => <DueCard key={`${r.id}:${r.nextDate}`} r={r} today={today} />)}
      {due.length > 2 && <p className="note">{due.length - 2} more to answer after these.</p>}
      <MonthEnd data={data} today={today} />
      {checkInDue(data, today) && (
        <Card tone="soft"><b>Sunday check-in, 2 minutes</b><p>Add what’s missing, rate the week and pick one small goal.</p><Button onClick={() => go('checkin')}>Start check-in</Button></Card>
      )}
      {unsure && <StillUsing key={unsure.id} r={unsure} today={today} />}
      {goal && <Card><small>This week’s goal</small><b>{goal}</b></Card>}
      <OwedOnHome data={data} currency={currency} />
      <CategoryBars data={data} currency={currency} today={today} />
      {(age === null || age >= 7) && (
        <a className="card pastel soft link-row" href="#/backup">
          <span>{age === null ? 'Make your first backup' : 'Time for your weekly backup'}<small>{age === null ? 'So nothing gets lost' : `Last one ${age} days ago`}</small></span>
          <span aria-hidden="true">›</span>
        </a>
      )}
      <LinkRow to="subs" label="Subscriptions" detail="What renews, and when" />
      <LinkRow to="calendar" label="Calendar" detail="No-spend days and bills to come" />
      <LinkRow to="budget" label="Budget and limits" />
      <LinkRow to="entries" label="Everything" detail="Search, change or delete" />
      <LinkRow to="accounts" label="Accounts" detail="All four balances" />
      <LinkRow to="settings" label="Settings" detail="Look, passcode, backup" />
    </Screen>
  )
}

const CARDS: [AccountId, string, Currency, 'accent' | 'soft' | 'card'][] = [
  ['eur-spending', '€ Spending', 'EUR', 'accent'], ['eur-saving', '€ Saving', 'EUR', 'card'],
  ['usd-spending', '$ Spending', 'USD', 'soft'], ['usd-saving', '$ Saving', 'USD', 'card'],
]
export function Accounts() {
  const data = useData()
  const [rate, setRate] = useState<string | null>(null)
  if (!data) return <Screen section="home" back="home" title={<>Your four<br />accounts</>}>{null}</Screen>
  const b = balances(data.accounts, data.entries)
  const saved = data.settings[0]?.usdRateMicros ?? null
  const typed = rate ?? (saved === null ? '' : String(saved / 1_000_000))
  const micros = parseRate(typed)
  const total = saved === null ? null
    : b['eur-spending'] + b['eur-saving'] + usdToEurCents(b['usd-spending'] + b['usd-saving'], saved)
  const change = (v: string) => {
    setRate(v)
    const m = parseRate(v)
    if (m !== null || v.trim() === '') void db.settings.update('main', { usdRateMicros: m })
  }
  return (
    <Screen section="home" back="home" title={<>Your four<br />accounts</>}>
      {CARDS.map(([id, label, c, tone]) => (
        <Card key={id} tone={tone}><small>{label}</small><b className="t-title money">{formatMoney(b[id], c)}</b></Card>
      ))}
      <Card>
        <Row label="Everything together" value={total === null ? 'Add a rate' : `about ${formatMoney(total, 'EUR')}`} />
        <div className="field">
          <label htmlFor="rate">How many euros is $1?</label>
          <input id="rate" inputMode="decimal" autoComplete="off" placeholder="0.00" value={typed}
            aria-invalid={typed.trim() !== '' && micros === null} onChange={(e) => change(e.target.value)} />
          <small>{typed.trim() !== '' && micros === null ? 'Type a rate like 0.92' : 'Optional. Your accounts stay separate.'}</small>
        </div>
      </Card>
      <Button onClick={() => go('transfer')}>Move money</Button>
      <LinkRow to="correct" label="Correct my balance" detail="When Pocket and your bank disagree" />
      <LinkRow to="numbers" label="Fix starting balances or budget" />
    </Screen>
  )
}

export function Soon(p: { section: Section; title: ReactNode; text: string; points: string[] }) {
  return (
    <Screen section={p.section} title={p.title}>
      <Card tone="accent"><b>Not here yet</b><p>{p.text}</p></Card>
      <Card><b>What will live here</b><ul>{p.points.map((x) => <li key={x}>{x}</li>)}</ul></Card>
      <div className="end"><Button onClick={() => go('home')}>Back to Home</Button></div>
    </Screen>
  )
}
