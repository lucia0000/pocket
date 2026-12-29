import { useState } from 'react'
import { ACCOUNT_IDS, ACCOUNT_LABEL, currencyOf, MOODS, TIMES, type AccountId } from '../domain/accounts'
import type { Category } from '../domain/categories'
import { formatMoney, parseMoney } from '../domain/money'
import { plainAmount, type Draft } from '../domain/purchase'
import { PARTS, sortTrips, type TripPart } from '../domain/trips'
import { useData } from '../hooks'
import { NameField } from './People'
import { Chip, Choice, MoneyField, Row, SelectField, TextField } from '../ui'

export const accountOptions = ACCOUNT_IDS.map((id): [string, string] => [id, ACCOUNT_LABEL[id]])
export const categoryChoices = (all: Category[], chosen: string | null) =>
  all.filter((c) => !c.hidden || c.id === chosen).sort((a, b) => a.order - b.order).map((c): [string, string] => [c.id, c.name])
export const NEED: ['need' | 'want', string, string][] = [['need', 'Need', 'need'], ['want', 'Want', 'want']]
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function PurchaseFields(p: {
  draft: Draft; onChange: (d: Draft) => void; categories: Category[]; today: string; setupDate: string; open?: boolean
}) {
  const { draft: d } = p
  const trips = useData()?.trips ?? []
  const [more, setMore] = useState(p.open ?? false)
  const set = (change: Partial<Draft>) => p.onChange({ ...d, ...change })
  const currency = currencyOf(d.account)
  const price = parseMoney(d.amount) ?? 0
  const half = plainAmount(Math.floor(price / 2))
  const share = d.payback && (parseMoney(d.payback.amount) ?? 0)
  // "All" keeps following the price while it is being typed.
  const setAmount = (amount: string) =>
    set({ amount, ...(d.payback && d.payback.amount === d.amount ? { payback: { ...d.payback, amount } } : {}) })
  return (
    <div className="stack">
      <MoneyField label="Amount" currency={currency} value={d.amount} onChange={setAmount} />
      <TextField label="What was it?" value={d.note} onChange={(note) => set({ note })} />
      <TextField label="Date" type="date" value={d.date} max={p.today} onChange={(date) => set({ date, beforeStart: date !== '' && date < p.setupDate })} />
      {d.date !== '' && d.date < p.setupDate && (
        <Choice label="This is from before you set up Pocket. Was it already gone from your starting balance?"
          options={[['yes', 'Yes, already gone'], ['no', 'No, take it off now']]} value={d.beforeStart ? 'yes' : 'no'}
          onChange={(v) => { if (v) set({ beforeStart: v === 'yes' }) }} />
      )}
      <Choice label="Category" options={categoryChoices(p.categories, d.category)} value={d.category} onChange={(category) => set({ category })} />
      <Choice label="Need or want" options={NEED} value={d.need} onChange={(need) => set({ need })} />
      <Choice label="Does someone owe you for this?" options={[['mom', 'Mom owes', 'mom'], ['friend', 'A friend owes', 'mom']]} value={d.payback?.who ?? null}
        onChange={(who) => set({ payback: who ? { who, name: who === 'mom' ? 'Mom' : '', amount: d.payback?.amount ?? d.amount } : null })} />
      {d.payback && (
        <>
          {d.payback.who === 'friend' && (
            <NameField value={d.payback.name} onChange={(name) => set({ payback: { ...d.payback!, name } })} />
          )}
          <div className="chips">
            <Chip on={d.payback.amount === d.amount} onClick={() => set({ payback: { ...d.payback!, amount: d.amount } })}>All</Chip>
            <Chip on={d.payback.amount === half && half !== d.amount} onClick={() => set({ payback: { ...d.payback!, amount: half } })}>Half</Chip>
          </div>
          <MoneyField label="How much do they owe you?" currency={currency} value={d.payback.amount}
            onChange={(amount) => set({ payback: { ...d.payback!, amount } })} />
          <Row label="Your real cost" value={<b>{formatMoney(Math.max(0, price - (share ?? 0) - (parseMoney(d.refund) ?? 0)), currency)}</b>} />
        </>
      )}
      <button type="button" className="more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Fewer details' : 'More details'}</button>
      {more && (
        <>
          <SelectField label="Paid from" value={d.account} options={accountOptions} onChange={(v) => set({ account: v as AccountId, ...(currencyOf(v as AccountId) === currency ? {} : { tripId: null, tripPart: null }) })} />
          {trips.some((t) => t.currency === currency) && (
            <SelectField label="Trip" value={d.tripId ?? ''} options={[['', 'Not on a trip'], ...sortTrips(trips.filter((t) => t.currency === currency), p.today).map((t): [string, string] => [t.id, t.name])]}
              onChange={(v) => set({ tripId: v || null, tripPart: v ? d.tripPart : null })} />
          )}
          {d.tripId && <Choice label="Part of the trip" options={PARTS.map(([x, l]): [TripPart, string] => [x, l])} value={d.tripPart ?? null} onChange={(tripPart) => set({ tripPart })} />}
          <Choice label="How it happened" options={[['planned', 'Planned'], ['impulse', 'Impulse']]} value={d.how} onChange={(how) => set({ how })} />
          <Choice label="How it felt" options={[['worth', 'Worth it', 'worth'], ['meh', 'Meh'], ['regret', 'Regret', 'regret']]} value={d.worth} onChange={(worth) => set({ worth })} />
          <Choice label="Your mood" options={MOODS.map((m): [typeof m, string] => [m, title(m)])} value={d.mood} onChange={(mood) => set({ mood })} />
          <Choice label="Time of day" options={TIMES.map((t): [typeof t, string] => [t, title(t)])} value={d.time} onChange={(time) => set({ time })} />
          <div role="group" aria-label="Extra">
            <small>Extra</small>
            <div className="chips">
              <Chip on={d.treat} tone="treat" onClick={() => set({ treat: !d.treat })}>Treat</Chip>
              <Chip on={d.social} onClick={() => set({ social: !d.social })}>Social</Chip>
              <Chip on={d.subscription} onClick={() => set({ subscription: !d.subscription })}>Subscription</Chip>
              <Chip on={d.refundDue} onClick={() => set({ refundDue: !d.refundDue })}>Refund due</Chip>
              {!d.tripId && <Chip on={d.leaveOut} onClick={() => set({ leaveOut: !d.leaveOut })}>Leave out of budget</Chip>}
            </div>
            {d.tripId && <small>Trips have their own budget, so this stays out of your monthly one.</small>}
          </div>
          {(d.refundDue || d.refund !== '') && (
            <MoneyField label="Refund that has arrived" currency={currency} value={d.refund} onChange={(refund) => set({ refund })} />
          )}
        </>
      )}
    </div>
  )
}
