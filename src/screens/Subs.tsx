import { changeRepeat } from '../actions'
import { makeIcs, repeatEvents } from '../calendar'
import { db } from '../db'
import { currencyOf } from '../domain/accounts'
import { dayInText, daysBetween, formatDay, localDay } from '../domain/dates'
import { CURRENCIES, formatMoney } from '../domain/money'
import { askStillUsing, everyText, monthlyCents, yearlyCents, type Recurring } from '../domain/repeats'
import { useData, useToday } from '../hooks'
import { openFile } from '../platform'
import { run, toast } from '../toast'
import { Button, Card, Chip, go, LinkRow, Screen } from '../ui'

export function addToCalendar(r: Recurring) {
  const events = repeatEvents(r, formatMoney(r.amountCents, currencyOf(r.account)), localDay())
  openFile(new File([makeIcs(events)], 'pocket-reminder.ics', { type: 'text/calendar' }))
  toast('Choose Add in the calendar window.')
}
const when = (r: Recurring, today: string) => {
  const n = daysBetween(today, r.nextDate)
  return n < 0 ? 'Waiting for your answer' : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`
}

export function StillUsing({ r, today }: { r: Recurring; today: string }) {
  const month = today.slice(0, 7)
  const c = currencyOf(r.account)
  return (
    <Card tone="soft">
      <b>Still using {r.note}?</b>
      <small>{formatMoney(r.amountCents, c)} · {everyText(r).toLowerCase()}</small>
      <div className="chips">
        <Chip onClick={() => void run('Good. I’ll ask again next month.', () => changeRepeat(db, r, { ...r, askedMonth: month }))}>Yes, I use it</Chip>
        <Chip onClick={() => void run('Marked as unused.', () => changeRepeat(db, r, { ...r, askedMonth: month, unused: true }))}>Not really</Chip>
      </div>
    </Card>
  )
}

export function Subscriptions() {
  const data = useData()
  const today = useToday()
  if (!data) return <Screen section="sorbet" back="home" title="Subscriptions">{null}</Screen>
  const all = data.recurring.filter((r) => r.subscription)
  const active = all.filter((r) => r.active).sort((a, b) => a.nextDate.localeCompare(b.nextDate) || a.note.localeCompare(b.note))
  const stopped = all.filter((r) => !r.active)
  const others = data.recurring.filter((r) => !r.subscription).length
  const ask = new Set(askStillUsing(active, today).map((r) => r.id))
  return (
    <Screen section="sorbet" back="home" title="Subscriptions">
      {active.length === 0 && <Card tone="accent"><b>Nothing here yet</b><p>Add what you pay for regularly. Pocket sets the money aside and asks when each one is due.</p></Card>}
      {CURRENCIES.map((c) => {
        const mine = active.filter((r) => currencyOf(r.account) === c)
        if (!mine.length) return null
        const paid = mine.filter((r) => !r.trialEnd), trials = mine.filter((r) => r.trialEnd)
        const sum = (rows: Recurring[], f: (r: Recurring) => number) => rows.reduce((s, r) => s + f(r), 0)
        return (
          <Card key={c} tone="accent">
            <small>Every month</small>
            <b className="t-hero money">{formatMoney(sum(paid, monthlyCents), c)}</b>
            <small>{formatMoney(sum(paid, yearlyCents), c)} a year{trials.length > 0 && ` · plus ${formatMoney(sum(trials, monthlyCents), c)} a month after free trials`}</small>
          </Card>
        )
      })}
      {active.map((r) => {
        const c = currencyOf(r.account)
        return (
          <Card key={r.id}>
            <a className="row tap" href={`#/recurring/${encodeURIComponent(r.id)}`}>
              <b>{r.note}</b><b className="money">{formatMoney(r.trialEnd ? 0 : r.amountCents, c)}</b>
            </a>
            <small>
              {r.trialEnd ? `Free until ${dayInText(r.trialEnd, today)}, then ${formatMoney(r.amountCents, c)} ${everyText(r).toLowerCase()}`
                : `${when(r, today)} · ${formatDay(r.nextDate, today)} · ${everyText(r).toLowerCase()}`}
            </small>
            {ask.has(r.id) && (
              <div className="chips" role="group" aria-label={`Still using ${r.note}?`}>
                <small className="chip-label">Still using it?</small>
                <Chip onClick={() => void run('Good. I’ll ask again next month.', () => changeRepeat(db, r, { ...r, askedMonth: today.slice(0, 7) }))}>Yes</Chip>
                <Chip onClick={() => void run('Marked as unused.', () => changeRepeat(db, r, { ...r, askedMonth: today.slice(0, 7), unused: true }))}>Not really</Chip>
              </div>
            )}
            {r.unused && <p className="flag">You said you don’t use this. Cancelling it keeps {formatMoney(yearlyCents(r), c)} a year.</p>}
            <div className="chips">
              <Chip onClick={() => addToCalendar(r)}>Add to iPhone calendar</Chip>
              <Chip onClick={() => go('recurring', r.id)}>Change</Chip>
              {r.unused && <Chip onClick={() => void run(`${r.note} stopped.`, () => changeRepeat(db, r, { ...r, active: false }))}>I cancelled it</Chip>}
              {r.unused && <Chip onClick={() => void run('Kept.', () => changeRepeat(db, r, { ...r, unused: false }))}>I use it again</Chip>}
            </div>
          </Card>
        )
      })}
      <Button onClick={() => go('recurring', 'new-sub')}>Add subscription</Button>
      {stopped.map((r) => <LinkRow key={r.id} to="recurring" param={r.id} label={r.note} detail="Stopped" value={formatMoney(r.amountCents, currencyOf(r.account))} />)}
      <LinkRow to="repeats" label="Rent and other bills" detail={others ? `${others} repeating` : 'Anything else that comes back'} />
    </Screen>
  )
}
