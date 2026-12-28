import { useState, type ReactNode } from 'react'
import { balances, accountId, type AccountId } from '../domain/accounts'
import { formatMoney, parseRate, usdToEurCents, type Currency } from '../domain/money'
import { daysAgo } from '../domain/dates'
import { budgetFor, db } from '../db'
import { dueRepeats } from '../domain/repeats'
import { categoryTotals, monthSpent } from '../domain/purchase'
import { useData, useLastBackup, useToday } from '../hooks'
import { DueCard } from './Repeats'
import { Button, Card, CurrencyToggle, go, LinkRow, Row, Screen, useCurrency, type Section } from '../ui'

const Bar = ({ label, part, whole }: { label: string; part: number; whole: number }) => (
  <div className="bar" role="img" aria-label={`${label}: ${Math.round((part / whole) * 100)}%`}>
    <i style={{ width: `${Math.max(0, Math.min(100, (part / whole) * 100))}%` }} />
  </div>
)

export function Home() {
  const data = useData()
  const last = useLastBackup()
  const today = useToday()
  const [currency, setCurrency] = useCurrency()
  if (!data || last === undefined) return <Screen section="home" hero title={<>Hi, here’s<br />your money</>}>{null}</Screen>
  const b = balances(data.accounts, data.entries)
  const budget = budgetFor(data.budgets, currency, today.slice(0, 7))
  const spent = monthSpent(data.entries, currency, today.slice(0, 7), data.settings[0])
  const top = categoryTotals(data.entries, currency, today.slice(0, 7)).slice(0, 4)
  const age = last === null ? null : daysAgo(last)
  return (
    <Screen section="home" hero title={<>Hi, here’s<br />your money</>}>
      <CurrencyToggle value={currency} onChange={setCurrency} />
      <div className="pair">
        <Card tone="accent"><span>Spending</span><b className="t-figure money">{formatMoney(b[accountId(currency, 'spending')], currency)}</b></Card>
        <Card><span>Saving</span><b className="t-figure money">{formatMoney(b[accountId(currency, 'saving')], currency)}</b></Card>
      </div>
      {dueRepeats(data.recurring, today).map((r) => <DueCard key={`${r.id}:${r.nextDate}`} r={r} today={today} />)}
      <Card>
        <span>Spent this month</span>
        <b className="t-display money">{formatMoney(spent, currency)}</b>
        {budget > 0 && <Bar label="Share of the monthly budget" part={spent} whole={budget} />}
        <small>{budget > 0 ? `of your ${formatMoney(budget, currency)} budget. ` : ''}“Safe to spend today” comes in the next update.</small>
      </Card>
      {top.length > 0 && (
        <Card>
          {top.map(([id, cents]) => {
            const name = data.categories.find((c) => c.id === id)?.name ?? 'No category'
            return <div key={id ?? 'none'} className="bar-row"><Row label={name} value={formatMoney(cents, currency)} /><Bar label={name} part={cents} whole={top[0]![1]} /></div>
          })}
        </Card>
      )}
      {(age === null || age >= 7) && (
        <a className="card pastel soft link-row" href="#/backup">
          <span>{age === null ? 'Make your first backup' : 'Time for your weekly backup'}<small>{age === null ? 'So nothing gets lost' : `Last one ${age} days ago`}</small></span>
          <span aria-hidden="true">›</span>
        </a>
      )}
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
