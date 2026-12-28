import { useState } from 'react'
import { changeRepeat, confirmRepeat } from '../actions'
import { db } from '../db'
import { ACCOUNT_LABEL, currencyOf, type AccountId } from '../domain/accounts'
import { formatDay, isDay } from '../domain/dates'
import { formatMoney, parseMoney } from '../domain/money'
import { plainAmount } from '../domain/purchase'
import { advance, everyText, REPEAT_DEFAULTS, type Recurring, type Shortcut } from '../domain/repeats'
import type { Category } from '../domain/categories'
import { useData, useToday } from '../hooks'
import { run } from '../toast'
import { Button, Card, Chip, Choice, go, goBack, LinkRow, MoneyField, Screen, SelectField, TextField, useCurrency } from '../ui'
import { addToCalendar } from './Subs'
import { accountOptions, categoryChoices, NEED } from './PurchaseFields'

export function Repeats() {
  const data = useData()
  const today = useToday()
  const title = <>Things that<br />repeat</>
  if (!data) return <Screen section="add" back="add" title={title}>{null}</Screen>
  const regular = data.recurring.filter((r) => !r.subscription)
  const name = (id: string | null) => data.categories.find((c) => c.id === id)?.name
  return (
    <Screen section="add" back="add" title={title}>
      <h2 className="t-body"><b>One tap shortcuts</b></h2>
      {data.shortcuts.length === 0 && <Card><p>For things you often buy at the same price, like a bus ticket. One tap adds it for today.</p></Card>}
      {data.shortcuts.map((s) => (
        <LinkRow key={s.id} to="shortcut" param={s.id} label={s.note} value={formatMoney(s.amountCents, currencyOf(s.account))}
          detail={[name(s.category), s.need && (s.need === 'need' ? 'Need' : 'Want')].filter(Boolean).join(' · ')} />
      ))}
      <Button quiet onClick={() => go('shortcut', 'new')}>New shortcut</Button>
      <h2 className="t-body"><b>Rent, bills and money from home</b></h2>
      {regular.length === 0 && <Card><p>Rent, your part of the flat bills, or money from home. Pocket asks “Did this go through?” and changes nothing until you say yes.</p></Card>}
      {[...regular].sort((a, b) => a.nextDate.localeCompare(b.nextDate)).map((r) => (
        <LinkRow key={r.id} to="recurring" param={r.id} label={r.note || 'No name'} value={`${r.kind === 'money-in' ? '+' : ''}${formatMoney(r.amountCents, currencyOf(r.account))}`}
          detail={r.active ? `Next: ${formatDay(r.nextDate, today)} · ${everyText(r).toLowerCase()}` : 'Paused'} />
      ))}
      <Button quiet onClick={() => go('recurring', 'new')}>New repeat</Button>
      <LinkRow to="subs" label="Subscriptions" />
    </Screen>
  )
}

export function EditRepeat({ monthly, id }: { monthly: boolean; id: string }) {
  const data = useData()
  if (!data) return <Screen section="add" back="repeats" title="Repeat">{null}</Screen>
  const old = (monthly ? data.recurring : data.shortcuts).find((x) => x.id === id)
  if (!old && !id.startsWith('new')) return <Screen section="add" back="repeats" title="Repeat"><Card><p>This one is no longer here.</p></Card></Screen>
  return <RepeatForm key={id} monthly={monthly} newSub={id === 'new-sub'} old={old} categories={data.categories} />
}
function RepeatForm({ monthly, newSub, old, categories }: { monthly: boolean; newSub: boolean; old: Shortcut | Recurring | undefined; categories: Category[] }) {
  const today = useToday()
  const [currency] = useCurrency()
  const oldR = monthly ? (old as Recurring | undefined) : undefined
  const [note, setNote] = useState(old?.note ?? '')
  const [amount, setAmount] = useState(old ? plainAmount(old.amountCents) : '')
  const [account, setAccount] = useState<AccountId>(old?.account ?? (currency === 'EUR' ? 'eur-spending' : 'usd-spending'))
  const [category, setCategory] = useState(old?.category ?? null)
  const [need, setNeed] = useState(old?.need ?? null)
  const [kind, setKind] = useState<Recurring['kind'] | 'subscription'>(newSub || oldR?.subscription ? 'subscription' : (oldR?.kind ?? 'purchase'))
  const [rhythm, setRhythm] = useState<'month' | 'year' | 'other'>(
    !oldR || (oldR.unit === 'month' && oldR.every === 1) ? 'month' : oldR.unit === 'month' && oldR.every === 12 ? 'year' : 'other')
  const [every, setEvery] = useState(String(oldR?.every ?? 2))
  const [unit, setUnit] = useState<Recurring['unit']>(oldR?.unit ?? 'month')
  const [trial, setTrial] = useState(!!oldR?.trialEnd)
  const [nextDate, setNext] = useState(oldR?.nextDate ?? today)
  const [active, setActive] = useState(oldR?.active ?? true)
  const [problem, setProblem] = useState('')
  const spending = !monthly || kind !== 'money-in'
  const sub = monthly && kind === 'subscription'
  const cadence: Pick<Recurring, 'every' | 'unit'> =
    rhythm === 'month' ? { every: 1, unit: 'month' } : rhythm === 'year' ? { every: 12, unit: 'month' } : { every: Number(every), unit }
  const home = sub ? 'subs' : 'repeats'

  const save = async () => {
    const cents = parseMoney(amount)
    if (!note.trim()) return setProblem('Give it a name')
    if (!cents || cents <= 0) return setProblem('Type an amount above zero')
    if (monthly && !isDay(nextDate)) return setProblem('Choose the next date')
    if (monthly && nextDate < today && nextDate !== oldR?.nextDate) return setProblem('The next date can’t be in the past')
    if (monthly && !(/^\d{1,2}$/.test(String(cadence.every)) && cadence.every >= 1)) return setProblem('Type how often, from 1 to 99')
    const base: Shortcut = { id: old?.id ?? crypto.randomUUID(), note: note.trim(), amountCents: cents, account, category: spending ? category : null, need: spending ? need : null }
    const ok = await run('Saved.', async () => {
      if (!monthly) { await db.shortcuts.put(base); return }
      // Moving the date sets a new day of the month; otherwise the original day is kept.
      const day = oldR && nextDate === oldR.nextDate ? oldR.day : Number(nextDate.slice(8, 10))
      await db.recurring.put({
        ...REPEAT_DEFAULTS, askedMonth: today.slice(0, 7), ...oldR, ...base, kind: spending ? 'purchase' : 'money-in', subscription: sub, ...cadence,
        nextDate, day, active, snoozedOn: null, trialEnd: sub && trial ? nextDate : null,
      })
    })
    if (ok) goBack(home)
  }
  const remove = async () => {
    if (!old) return
    const table = monthly ? db.recurring : db.shortcuts
    if (await run('Deleted.', async () => { await table.delete(old.id); return async () => { await (table.put as (x: unknown) => Promise<unknown>)(old) } })) goBack(home)
  }
  return (
    <Screen section="add" back={home} title={sub ? 'Subscription' : monthly ? 'Repeat' : 'Shortcut'}>
      <Card>
        {monthly && (
          <Choice label="What is it?" value={kind} onChange={(k) => { if (k) setKind(k) }} options={[['purchase', 'A bill'], ['subscription', 'A subscription'], ['money-in', 'Money coming in']]} />
        )}
        <TextField label="Name" value={note} onChange={setNote} placeholder={sub ? 'Music' : monthly ? 'Rent' : 'Bus ticket'} />
        <MoneyField label="Amount" currency={currencyOf(account)} value={amount} onChange={setAmount} />
        <SelectField label={spending ? 'Paid from' : 'Into'} value={account} options={accountOptions} onChange={(a) => setAccount(a as AccountId)} />
        {monthly && (
          <Choice label="How often?" value={rhythm} onChange={(v) => { if (v) setRhythm(v) }} options={[['month', 'Monthly'], ['year', 'Yearly'], ['other', 'Other']]} />
        )}
        {monthly && rhythm === 'other' && (
          <div className="pair">
            <TextField label="Every" value={every} onChange={setEvery} />
            <SelectField label="Weeks or months" value={unit} onChange={(v) => setUnit(v as Recurring['unit'])} options={[['week', 'weeks'], ['month', 'months']]} />
          </div>
        )}
        {sub && <div className="chips"><Chip on={trial} onClick={() => setTrial(!trial)}>I’m on a free trial</Chip></div>}
        {monthly && <TextField label={sub && trial ? 'Trial ends on' : 'Next date'} type="date" value={nextDate} min={today} onChange={setNext} />}
        {monthly && isDay(nextDate) && <small>{sub && trial ? 'The amount above starts that day. ' : ''}Then {everyText({ ...cadence, every: cadence.every || 1 }).toLowerCase()}.</small>}
        {spending && <Choice label="Category" options={categoryChoices(categories, category)} value={category} onChange={setCategory} />}
        {spending && <Choice label="Need or want" options={NEED} value={need} onChange={setNeed} />}
        {monthly && old && <div className="chips"><Chip on={!active} onClick={() => setActive(!active)}>{sub ? 'Stopped' : 'Paused'}</Chip></div>}
      </Card>
      {problem && <p role="alert" className="note">{problem}.</p>}
      <Button onClick={() => void save()}>Save</Button>
      {oldR?.active && <Button quiet onClick={() => addToCalendar(oldR)}>Add to iPhone calendar</Button>}
      {old && <Button quiet onClick={() => void remove()}>Delete</Button>}
    </Screen>
  )
}

/** "Did this go through?" Nothing changes until Yes. */
export function DueCard({ r, today }: { r: Recurring; today: string }) {
  const [amount, setAmount] = useState(plainAmount(r.amountCents))
  const [change, setChange] = useState(false)
  const c = currencyOf(r.account)
  const cents = parseMoney(amount)
  const income = r.kind === 'money-in'
  const yes = async () => {
    if (!cents || cents <= 0) return
    let id = ''
    const ok = await run(income ? 'Money added.' : `${r.note} counted.`, async () => {
      const done = await confirmRepeat(db, r, cents, today)
      id = done?.id ?? ''
      return done?.undo
    })
    if (ok && id && income && r.account.endsWith('spending')) go('split', id)
  }
  return (
    <Card tone="soft">
      <b>{income ? 'Did this arrive?' : 'Did this go through?'}</b>
      <span className="row"><span>{r.note || 'No name'}</span><b className="money">{formatMoney(cents ?? r.amountCents, c)}</b></span>
      <small>{r.trialEnd ? 'Free trial ended · ' : ''}{formatDay(r.nextDate, today)} · {ACCOUNT_LABEL[r.account]}</small>
      {change && <MoneyField label="Amount this time" currency={c} value={amount} onChange={setAmount} />}
      <Button disabled={!cents || cents <= 0} onClick={() => void yes()}>Yes</Button>
      <div className="chips">
        <Chip onClick={() => void run('I’ll ask again tomorrow.', () => changeRepeat(db, r, { ...r, snoozedOn: today }))}>Not yet</Chip>
        <Chip onClick={() => void run(`Skipped until ${formatDay(advance(r).nextDate, today)}.`, () => changeRepeat(db, r, advance(r)))}>Skip this time</Chip>
        {!change && <Chip onClick={() => setChange(true)}>Different amount</Chip>}
      </div>
    </Card>
  )
}
