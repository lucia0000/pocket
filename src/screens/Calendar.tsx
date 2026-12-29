import { useState } from 'react'
import { replaceEntry } from '../actions'
import type { BackupData } from '../backup'
import { db } from '../db'
import { currencyOf, type Entry } from '../domain/accounts'
import { bigDayLimit, buysBetween, spentBetween } from '../domain/budget'
import { addDays, addMonths, dayInText, formatDay, monthEnd, monthName, weekday, weekStart } from '../domain/dates'
import { formatMoney } from '../domain/money'
import { ownCost } from '../domain/purchase'
import { datesUntil } from '../domain/repeats'
import { useData, useToday } from '../hooks'
import { run, toast } from '../toast'
import { Button, Card, Chip, Choice, CurrencyToggle, go, Row, Screen, TextField, useCurrency } from '../ui'
import { EntryRow } from './Entries'

const range = (from: string, to: string) => {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}
const toggleQuiet = (day: string, on: boolean) =>
  run(on ? `${formatDay(day)}: nothing spent.` : 'Cleared.', async () => {
    if (on) { await db.quietDays.put({ id: day }); return () => db.quietDays.delete(day) }
    await db.quietDays.delete(day)
    return async () => { await db.quietDays.put({ id: day }) }
  })
/** The week to look back on: this one, or on Mondays last week if it was not done yet. */
export const checkInWeek = (data: BackupData, today: string) => {
  const last = addDays(weekStart(today), -7)
  return weekday(today) === 1 && !data.checkIns.some((c) => c.id === last) ? last : weekStart(today)
}
export const checkInDue = (data: BackupData, today: string) => {
  const week = checkInWeek(data, today)
  const setup = data.settings[0]?.setupDate ?? today
  return !data.checkIns.some((c) => c.id === week) && addDays(week, 6) >= setup && (weekday(today) === 0 || week < weekStart(today))
}

function Week({ data, week, today }: { data: BackupData; week: string; today: string }) {
  const [currency] = useCurrency()
  const end = addDays(week, 6)
  const now = spentBetween(data.entries, currency, week, end)
  const before = spentBetween(data.entries, currency, addDays(week, -7), addDays(week, -1))
  const known = (data.settings[0]?.setupDate ?? today) <= addDays(week, -7)
  const buys = new Set(buysBetween(data.entries, week, end).map((e) => e.date))
  const quiet = data.quietDays.filter((q) => q.id >= week && q.id <= end && !buys.has(q.id)).length
  return (
    <Card>
      <Row label={end >= today ? 'Spent this week' : 'Spent that week'} value={formatMoney(now, currency)} />
      <Row label="Compared with the week before" value={!known ? 'Not enough weeks yet' : now === before ? 'The same' : `${formatMoney(Math.abs(now - before), currency)} ${now < before ? 'less' : 'more'}`} />
      <Row label="No-spend days" value={quiet} />
      <small>Your own cost, without bills.</small>
    </Card>
  )
}

export function CalendarScreen() {
  const data = useData()
  const today = useToday()
  const [currency, setCurrency] = useCurrency()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [picked, setPicked] = useState<string | null>(null)
  if (!data) return <Screen section="home" back="home" title={monthName(month)}>{null}</Screen>
  const first = `${month}-01`, end = monthEnd(month)
  const setup = data.settings[0]?.setupDate ?? today
  const buys = new Map<string, Entry[]>()
  for (const e of buysBetween(data.entries, first, end)) buys.set(e.date, [...(buys.get(e.date) ?? []), e])
  const bills = data.recurring.filter((r) => r.kind === 'purchase').flatMap((r) => datesUntil(r, end).map((date) => ({ r, date })))
    .filter((b) => b.date >= first || month === today.slice(0, 7)).sort((a, b) => a.date.localeCompare(b.date))
  const big = bigDayLimit(data.entries, currency, today)
  const quiet = new Set(data.quietDays.map((q) => q.id))
  const cost = (d: string) => (buys.get(d) ?? []).filter((e) => currencyOf(e.account!) === currency).reduce((s, e) => s + ownCost(e), 0)
  const kind = (d: string) => (buys.has(d) ? (big !== null && cost(d) >= big ? 'big' : 'spent') : quiet.has(d) ? 'quiet' : 'blank')
  const words = { big: 'big day', spent: 'something spent', quiet: 'no-spend day', blank: 'nothing logged' }
  const move = (n: number) => { setMonth(addMonths(first, n).slice(0, 7)); setPicked(null) }
  const dayEntries = picked ? data.entries.filter((e) => e.date === picked) : []
  return (
    <Screen section="home" back="home" title={<>{monthName(month)}{month.slice(0, 4) !== today.slice(0, 4) && ` ${month.slice(0, 4)}`}</>}>
      <CurrencyToggle value={currency} onChange={setCurrency} />
      <div className="row month-nav">
        <button type="button" className="more" onClick={() => move(-1)}>‹ Earlier</button>
        {month !== today.slice(0, 7) && <button type="button" className="more" onClick={() => { setMonth(today.slice(0, 7)); setPicked(null) }}>Today</button>}
        <button type="button" className="more" onClick={() => move(1)}>Later ›</button>
      </div>
      <div className="grid" role="group" aria-label={`Days of ${monthName(month)}`}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <small key={i} aria-hidden="true">{d}</small>)}
        {range(first, end).map((d, i) => {
          const due = bills.some((b) => b.date === d)
          return (
            <button key={d} type="button" className={`day ${kind(d)}${due ? ' due' : ''}${d === today ? ' today' : ''}`} aria-pressed={picked === d}
              aria-label={`${formatDay(d, today)}, ${d > today ? 'to come' : words[kind(d)]}${due ? ', bill due' : ''}`}
              style={i === 0 ? { gridColumnStart: ((weekday(d) + 6) % 7) + 1 } : undefined} onClick={() => setPicked(picked === d ? null : d)}>
              {Number(d.slice(8))}
            </button>
          )
        })}
      </div>
      <p className="note">Green: no-spend day · Filled: big day · Dot: bill to come{big === null ? '. Big days appear after 5 days with spending.' : ''}</p>
      {picked && (
        <Card>
          <b>{formatDay(picked, today)}</b>
          {dayEntries.map((e) => <EntryRow key={e.id} e={e} categories={data.categories} />)}
          {bills.filter((b) => b.date === picked).map((b) => <Row key={b.r.id} label={`${b.r.note} (to come)`} value={formatMoney(b.r.amountCents, currencyOf(b.r.account))} />)}
          {picked > today ? (!bills.some((b) => b.date === picked) && <p>Nothing planned.</p>)
            : !buys.has(picked) && (
              <>
                {dayEntries.length === 0 && <p>{quiet.has(picked) ? 'You said you spent nothing. Nice.' : 'Nothing logged. Did you spend nothing, or forget something?'}</p>}
                {picked >= setup && <Button quiet onClick={() => void toggleQuiet(picked, !quiet.has(picked))}>{quiet.has(picked) ? 'Not a no-spend day' : 'I spent nothing'}</Button>}
              </>
            )}
        </Card>
      )}
      {bills.length > 0 && (
        <Card tone="soft"><b>Coming up</b>{bills.map((b) => <Row key={b.r.id + b.date} label={`${b.r.note} · ${formatDay(b.date, today)}`} value={formatMoney(b.r.amountCents, currencyOf(b.r.account))} />)}</Card>
      )}
      <Week data={data} week={weekStart(today)} today={today} />
      <Button onClick={() => go('checkin')}>{checkInDue(data, today) ? 'Start check-in' : 'Weekly check-in'}</Button>
    </Screen>
  )
}

const GOALS = ['One no-spend day', 'Coffee at home twice', 'Spend less than this week']
export function CheckInScreen() {
  const data = useData()
  const today = useToday()
  const [week, setWeek] = useState<string | null>(null)
  if (!data) return <Screen section="home" back="calendar" title={<>Sunday<br />check-in</>}>{null}</Screen>
  // Fixed on arrival, so finishing it does not jump to another week.
  const w = week ?? checkInWeek(data, today)
  if (week === null) setWeek(w)
  return <CheckInForm key={w} data={data} week={w} today={today} />
}
function CheckInForm({ data, week, today }: { data: BackupData; week: string; today: string }) {
  const [currency, setCurrency] = useCurrency()
  const old = data.checkIns.find((c) => c.id === week)
  const [goal, setGoal] = useState(old?.goal ?? '')
  const end = addDays(week, 6)
  const buys = buysBetween(data.entries, week, end)
  const spentOn = new Set(buys.map((e) => e.date))
  const setup = data.settings[0]?.setupDate ?? today
  const empty = range(week, end).filter((d) => d <= today && d >= setup && !spentOn.has(d))
  const quiet = new Set(data.quietDays.map((q) => q.id))
  const lastGoal = data.checkIns.find((c) => c.id === addDays(week, -7))?.goal
  const rate = async (e: Entry, worth: Entry['worth']) => {
    try { await replaceEntry(db, { ...e, worth: worth ?? null, updatedAt: Date.now() }) } catch { toast('That could not be saved. Please try again.') }
  }
  const finish = async () => {
    const ok = await run('Check-in done. See you next Sunday.', async () => {
      await db.checkIns.put({ id: week, goal: goal.trim(), doneAt: Date.now() })
      return async () => { if (old) await db.checkIns.put(old); else await db.checkIns.delete(week) }
    })
    if (ok) go('home')
  }
  return (
    <Screen section="home" back="calendar" title={<>Sunday<br />check-in</>}>
      <p className="note">{dayInText(week, today)} to {dayInText(end, today)}</p>
      <CurrencyToggle value={currency} onChange={setCurrency} />
      <Card>
        <b>1. Add anything missing</b>
        {empty.length > 0 ? (
          <>
            <p>Nothing is logged for these days. Tap the ones when you really spent nothing.</p>
            <div className="chips">
              {empty.map((d) => <Chip key={d} on={quiet.has(d)} tone="worth" onClick={() => void toggleQuiet(d, !quiet.has(d))}>{formatDay(d, today)}</Chip>)}
            </div>
          </>
        ) : <p>{end < setup ? 'This week was before you set up Pocket, so nothing is missing.' : 'Every day has something. Anything else?'}</p>}
        <Button quiet onClick={() => go('add')}>Add purchases</Button>
      </Card>
      <Card>
        <b>2. Was it worth it?</b>
        {buys.length === 0 && <p>No purchases this week.</p>}
        {buys.map((e) => (
          <div key={e.id} className="rate">
            <Row label={e.note || 'No name'} value={formatMoney(e.amountCents!, currencyOf(e.account!))} />
            <Choice label={formatDay(e.date, today)} options={[['worth', 'Worth it', 'worth'], ['meh', 'Meh'], ['regret', 'Regret', 'regret']]}
              value={e.worth ?? null} onChange={(v) => void rate(e, v)} />
          </div>
        ))}
      </Card>
      <Week data={data} week={week} today={today} />
      <Card tone="soft">
        <b>3. One small goal for next week</b>
        {lastGoal && <p>Your last one: {lastGoal}</p>}
        <div className="chips">{GOALS.map((g) => <Chip key={g} on={goal === g} onClick={() => setGoal(goal === g ? '' : g)}>{g}</Chip>)}</div>
        <TextField label="Or your own" value={goal} onChange={setGoal} />
      </Card>
      <Button onClick={() => void finish()}>{old ? 'Save check-in' : 'Finish check-in'}</Button>
    </Screen>
  )
}
