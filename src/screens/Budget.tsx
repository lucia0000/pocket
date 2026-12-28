import { useState } from 'react'
import { closeMonth } from '../actions'
import { budgetFor, db, saveBudget } from '../db'
import type { BackupData } from '../backup'
import { balances } from '../domain/accounts'
import { monthEndSuggestion, safeToSpend, spendingOf } from '../domain/budget'
import { addMonths, monthName } from '../domain/dates'
import { CURRENCIES, formatMoney, SYMBOL, type Currency } from '../domain/money'
import { categoryTotals, plainAmount } from '../domain/purchase'
import { useData, useToday } from '../hooks'
import { run } from '../toast'
import { Button, Card, CurrencyToggle, go, MoneyField, readAmount, Row, Screen, useCurrency } from '../ui'

export const Bar = ({ label, part, whole }: { label: string; part: number; whole: number }) => {
  const share = whole > 0 ? (part / whole) * 100 : 0
  return <div className="bar" role="img" aria-label={`${label}: ${Math.round(share)}%`}><i style={{ width: `${Math.max(0, Math.min(100, share))}%` }} /></div>
}

export function SafeCard({ data, currency, today }: { data: BackupData; currency: Currency; today: string }) {
  const budget = budgetFor(data.budgets, currency, today.slice(0, 7))
  const money = (c: number) => formatMoney(c, currency)
  if (budget <= 0)
    return (
      <Card>
        <span>Safe to spend today</span>
        <p>Set a monthly budget in {currency === 'EUR' ? 'euros' : 'dollars'} and Pocket works this out every day.</p>
        <Button quiet onClick={() => go('budget')}>Set a budget</Button>
      </Card>
    )
  const s = safeToSpend(budget, data.entries, data.recurring, currency, today, data.settings[0])
  const balance = spendingOf(currency, balances(data.accounts, data.entries))
  return (
    <>
      <Card>
        <span>Safe to spend today</span>
        <b className="t-display money">{money(Math.max(0, s.safe))}</b>
        {s.safe < 0 && <p>You’re {money(-s.safe)} over for today.{s.tomorrow !== null && ` Tomorrow starts at about ${money(s.tomorrow)}.`}</p>}
        {s.monthOver > 0 && <p>This month is {money(s.monthOver)} over your budget{s.upcoming > 0 ? ', counting bills to come' : ''}. A new month starts in {s.daysLeft} {s.daysLeft === 1 ? 'day' : 'days'}.</p>}
        <small>
          {s.daysLeft === 1 ? 'Last day of the month' : `${s.daysLeft} days left this month`}
          {s.upcoming > 0 ? `, ${money(s.upcoming)} set aside for bills` : ', no bills to come'}
        </small>
        <Bar label="Budget used" part={s.spent} whole={budget} />
        <a className="row tap" href="#/budget"><small>Spent {money(s.spent)} of {money(budget)}</small><small>Change ›</small></a>
      </Card>
      {/* Not while month end suggests the opposite move. */}
      {s.left > balance && s.left > 0 && !pendingMonthEnd(data, currency, today) && (
        <Card tone="soft">
          <b>Spending is lower than your budget</b>
          <p>Your budget still has {money(s.left)}, but {SYMBOL[currency]} Spending holds {money(balance)}.</p>
          <Button quiet onClick={() => go('transfer', 'from-saving')}>Move some from Saving</Button>
        </Card>
      )}
    </>
  )
}

export function CategoryBars({ data, currency, today }: { data: BackupData; currency: Currency; today: string }) {
  const totals = new Map(categoryTotals(data.entries, currency, today.slice(0, 7)))
  const limits = new Map(data.limits.filter((l) => l.currency === currency).map((l) => [l.category, l.cents]))
  const name = (id: string | null) => data.categories.find((c) => c.id === id)?.name ?? 'No category'
  const limited = [...limits].filter(([id]) => data.categories.some((c) => c.id === id))
    .map(([id, limit]) => ({ id: id as string | null, spent: totals.get(id) ?? 0, limit })).sort((a, b) => b.spent / b.limit - a.spent / a.limit)
  const rest = [...totals].filter(([id]) => id === null || !limits.has(id)).map(([id, spent]) => ({ id, spent, limit: 0 }))
  const rows = [...limited, ...rest.slice(0, Math.max(0, 5 - limited.length))]
  if (!rows.length) return null
  const most = Math.max(1, ...rows.map((r) => r.spent))
  return (
    <Card>
      {rows.map((r) => (
        <div key={r.id ?? 'none'} className="bar-row">
          <Row label={name(r.id)} value={r.limit ? `${formatMoney(r.spent, currency)} of ${formatMoney(r.limit, currency)}` : formatMoney(r.spent, currency)} />
          <Bar label={name(r.id)} part={r.spent} whole={r.limit || most} />
          {r.limit > 0 && r.spent > r.limit && <small>{formatMoney(r.spent - r.limit, currency)} over this limit</small>}
        </div>
      ))}
    </Card>
  )
}

/** The month-end suggestion still waiting for an answer, if any. */
function pendingMonthEnd(data: BackupData, c: Currency, today: string) {
  const s = data.settings[0]
  if (!s) return null
  const month = addMonths(`${today.slice(0, 7)}-01`, -1).slice(0, 7)
  if (s.closedMonth[c] === month) return null
  const balance = spendingOf(c, balances(data.accounts, data.entries))
  const { cents } = monthEndSuggestion(budgetFor(data.budgets, c, month), data.entries, data.recurring, c, today, balance, s)
  return cents > 0 ? { month, cents, balance } : null
}

/** First opening of a new month: offers to move what was left to Saving. */
export function MonthEnd({ data, today }: { data: BackupData; today: string }) {
  return CURRENCIES.map((c) => {
    const r = pendingMonthEnd(data, c, today)
    return r && <MonthEndCard key={`${c}${r.month}`} currency={c} {...r} today={today} />
  })
}
function MonthEndCard({ currency: c, month, cents, balance, today }: { currency: Currency; month: string; cents: number; balance: number; today: string }) {
  const [amount, setAmount] = useState(plainAmount(cents))
  const typed = readAmount(amount)
  const ok = typed !== null && typed > 0 && typed <= balance
  return (
    <Card tone="success">
      <b>You had {formatMoney(cents, c)} left in {monthName(month)}</b>
      <p>Move it to {SYMBOL[c]} Saving?</p>
      <MoneyField label="Amount to move" currency={c} value={amount} onChange={setAmount} />
      {typed !== null && typed > balance && <small>{SYMBOL[c]} Spending holds {formatMoney(balance, c)}.</small>}
      <Button disabled={!ok} onClick={() => void run(`${formatMoney(typed!, c)} moved to Saving.`, () => closeMonth(db, c, month, typed!, today))}>Move to Saving</Button>
      <Button quiet onClick={() => void run('Skipped.', () => closeMonth(db, c, month, 0, today))}>Leave it where it is</Button>
    </Card>
  )
}

export function BudgetScreen() {
  const data = useData()
  const [currency, setCurrency] = useCurrency()
  return (
    <Screen section="home" back="home" title={<>Your monthly<br />budget</>}>
      <CurrencyToggle value={currency} onChange={setCurrency} />
      {data && <BudgetForm key={currency} data={data} currency={currency} />}
    </Screen>
  )
}
function BudgetForm({ data, currency }: { data: BackupData; currency: Currency }) {
  const today = useToday()
  const [budget, setBudget] = useState(() => plainAmount(budgetFor(data.budgets, currency, today.slice(0, 7))))
  const [limits, setLimits] = useState<Record<string, string>>(() =>
    Object.fromEntries(data.limits.filter((l) => l.currency === currency).map((l) => [l.category, plainAmount(l.cents)])))
  const list = data.categories.filter((c) => !c.hidden || limits[c.id]).sort((a, b) => a.order - b.order)
  const cents = readAmount(budget)
  const values = Object.entries(limits).map(([id, t]) => [id, readAmount(t)] as const)
  const bad = cents === null || values.some(([, v]) => v === null)
  const save = async () => {
    if (bad) return
    if (await run('Budget saved.', () => saveBudget(db, currency, cents, Object.fromEntries(values) as Record<string, number>, today))) go('home')
  }
  return (
    <>
      <Card>
        <MoneyField label="For the whole month" currency={currency} value={budget} onChange={setBudget} />
        <small>Include rent, bills and subscriptions. It counts from this month on.</small>
      </Card>
      <Card>
        <b>Limits per category</b>
        <small>Optional. Leave empty for no limit.</small>
        {list.map((c) => (
          <MoneyField key={c.id} label={c.name} currency={currency} placeholder="No limit" value={limits[c.id] ?? ''}
            onChange={(v) => setLimits({ ...limits, [c.id]: v })} />
        ))}
      </Card>
      <Button disabled={bad} onClick={() => void save()}>Save budget</Button>
    </>
  )
}
