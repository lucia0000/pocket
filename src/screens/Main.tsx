import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { balances, accountId, type AccountId } from '../domain/accounts'
import { formatMoney, parseRate, usdToEurCents, type Currency } from '../domain/money'
import { daysAgo, localDay } from '../domain/dates'
import { budgetFor, db } from '../db'
import { readAll } from '../backup'
import { Button, Card, CurrencyToggle, LinkRow, Row, Screen, useCurrency, type Section } from '../ui'

const useData = () => useLiveQuery(() => readAll(db))
export const useLastBackup = () =>
  useLiveQuery(async () => {
    const r = await db.device.get('lastBackupAt')
    return r?.key === 'lastBackupAt' ? r.value : null
  })

export function Home() {
  const data = useData()
  const last = useLastBackup()
  const [currency, setCurrency] = useCurrency()
  if (!data || last === undefined) return <Screen section="home" hero title={<>Hi, here’s<br />your money</>}>{null}</Screen>
  const b = balances(data.accounts, data.entries)
  const budget = budgetFor(data.budgets, currency, localDay().slice(0, 7))
  const age = last === null ? null : daysAgo(last)
  return (
    <Screen section="home" hero title={<>Hi, here’s<br />your money</>}>
      <CurrencyToggle value={currency} onChange={setCurrency} />
      <div className="pair">
        <Card tone="accent"><span>Spending</span><b className="t-figure money">{formatMoney(b[accountId(currency, 'spending')], currency)}</b></Card>
        <Card><span>Saving</span><b className="t-figure money">{formatMoney(b[accountId(currency, 'saving')], currency)}</b></Card>
      </div>
      <Card>
        <span>Monthly budget</span>
        <b className="t-display money">{formatMoney(budget, currency)}</b>
        <small>“Safe to spend today” takes this place once you can add purchases.</small>
      </Card>
      {(age === null || age >= 7) && (
        <a className="card pastel soft link-row" href="#/backup">
          <span>{age === null ? 'Make your first backup' : 'Time for your weekly backup'}<small>{age === null ? 'So nothing gets lost' : `Last one ${age} days ago`}</small></span>
          <span aria-hidden="true">›</span>
        </a>
      )}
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
      <LinkRow to="numbers" label="Fix starting balances or budget" />
    </Screen>
  )
}

export function Soon(p: { section: Section; title: ReactNode; text: string; points: string[] }) {
  return (
    <Screen section={p.section} title={p.title}>
      <Card tone="accent"><b>Not here yet</b><p>{p.text}</p></Card>
      <Card><b>What will live here</b><ul>{p.points.map((x) => <li key={x}>{x}</li>)}</ul></Card>
      <div className="end"><Button onClick={() => { location.hash = '/home' }}>Back to Home</Button></div>
    </Screen>
  )
}
