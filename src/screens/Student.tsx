import { useState, type ReactNode } from 'react'
import { sellThing, setAsideFor } from '../actions'
import type { BackupData } from '../backup'
import { makeIcs, type CalendarEvent } from '../calendar'
import { db, saveBudget, budgetFor } from '../db'
import { accountId, ACCOUNT_LABEL, balances, type AccountId } from '../domain/accounts'
import { addDays, dayInText, daysBetween, formatDay, isDay, monthName } from '../domain/dates'
import { formatMoney, parseMoney, type Currency } from '../domain/money'
import { plainAmount } from '../domain/purchase'
import { REPEAT_DEFAULTS, type Recurring } from '../domain/repeats'
import {
  categoryMonth, costAside, costMonthly, costPaid, costRest, earned, flatMonthly, flatRows, giftNext, makeItLast, myPart, nextReminder, perUse, saleEntry,
  type BigCost, type Discount, type Gift, type Reminder, type Sale, type Useful,
} from '../domain/student'
import { useData, useToday } from '../hooks'
import { openFile } from '../platform'
import { run, toast } from '../toast'
import { Button, Card, Chip, Choice, CurrencyToggle, go, LinkRow, MoneyField, readAmount, Row, Screen, SelectField, TextField, useCurrency, type Route } from '../ui'
import { Bar } from './Budget'
import { categoryChoices } from './PurchaseFields'
import { attempt } from './Save'

type TableName = 'bigCosts' | 'gifts' | 'useful' | 'sales' | 'reminders' | 'discounts' | 'lasting'
const put = (table: TableName, row: { id: string }, text: string) =>
  run(text, async () => {
    const t = db.table(table), old: unknown = await t.get(row.id)
    await t.put(row)
    return async () => { await (old ? t.put(old) : t.delete(row.id)) }
  })
const remove = (table: TableName, row: { id: string }, name: string) =>
  run(`${name} deleted.`, async () => { await db.table(table).delete(row.id); return async () => { await db.table(table).put(row) } })
const toCalendar = (events: CalendarEvent[]) => {
  openFile(new File([makeIcs(events)], 'pocket-reminder.ics', { type: 'text/calendar' }))
  toast('Choose Add in the calendar window.')
}
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const fresh = () => ({ id: crypto.randomUUID(), createdAt: Date.now() })
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

interface Ready { data: BackupData; c: Currency; today: string; money: (n: number) => string; spending: number; saving: number }
function StudentScreen(p: { title: ReactNode; back?: Route; plain?: boolean; children: (r: Ready) => ReactNode }) {
  const data = useData()
  const today = useToday()
  const [c, setC] = useCurrency()
  const b = data && balances(data.accounts, data.entries)
  return (
    <Screen section="home" back={p.back ?? 'student'} title={p.title}>
      {!p.plain && <CurrencyToggle value={c} onChange={setC} />}
      {data && b && p.children({ data, c, today, money: (n) => formatMoney(n, c), spending: b[accountId(c, 'spending')], saving: b[accountId(c, 'saving')] })}
    </Screen>
  )
}
/** A button that opens a form below the list. */
function Adding({ label, form }: { label: string; form: (done: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  return open ? <Card>{form(() => setOpen(false))}<Button quiet onClick={() => setOpen(false)}>Cancel</Button></Card> : <Button onClick={() => setOpen(true)}>{label}</Button>
}
const lastingFor = ({ data, c, today, spending }: Ready, until: string, extra: number) =>
  makeItLast({ spending, extra, until }, c, today, data.entries, data.recurring, data.bigCosts, data.trips)

export function Student() {
  return (
    <StudentScreen back="home" title={<>Student<br />life</>}>
      {(r) => {
        const { data, c, today, money } = r
        const plan = data.lasting.find((l) => l.id === c), last = plan && plan.until >= today ? lastingFor(r, plan.until, plan.extraCents) : null
        const costs = data.bigCosts.filter((x) => x.currency === c && !costPaid(x, data.entries)).sort((a, b) => a.date.localeCompare(b.date))
        const gifts = data.gifts.filter((g) => g.currency === c).map((g) => ({ g, n: giftNext(g, data.entries, today) })).filter((x) => !x.n.bought).sort((a, b) => a.n.date.localeCompare(b.n.date))
        const flat = flatMonthly(data.recurring, c), listed = data.sales.filter((s) => s.currency === c && !saleEntry(s, data.entries)).length, got = earned(data.sales, data.entries, c)
        const things = data.useful.filter((u) => u.currency === c).length
        const back = data.reminders.map((x) => ({ x, d: nextReminder(x, today) })).filter((x) => x.d).sort((a, b) => a.d!.localeCompare(b.d!))[0]
        return (
          <>
            {plan && last ? (
              <a className="card pastel accent" href="#/last"><small>{last.total < 0 ? 'Missing' : last.days < 7 ? 'Safe per day' : 'Safe per week'} until {dayInText(plan.until, today)}</small><b className="t-display money">{money(last.total < 0 ? -last.total : last.days < 7 ? last.perDay : last.perWeek)}</b><small>Counts bills, big costs and trips ›</small></a>
            ) : <LinkRow to="last" label="Make it last" detail="How much a week, until a day you choose" />}
            <LinkRow to="costs" label="Big costs" detail={costs[0] ? `${costs[0].name}, ${dayInText(costs[0].date, today)}` : 'Flights home, exam fees'} value={costs.length ? money(costs.reduce((s, x) => s + costRest(x, data.entries), 0)) : undefined} />
            <LinkRow to="gifts" label="Gifts and birthdays" detail={gifts[0] ? `Next: ${gifts[0].g.name}, ${dayInText(gifts[0].n.date, today)}` : 'Dates and small budgets'} />
            <LinkRow to="flat" label="Flat share" detail={flat ? `${money(flat)} a month, your part` : 'Your part of rent and bills'} />
            <BeautyCard key={c} r={r} />
            <LinkRow to="uses" label="Cost per use" detail={things ? count(things, 'thing') : 'Is it getting cheaper each time?'} />
            <LinkRow to="sell" label="Sell what you don’t use" detail={listed || got ? `${listed} listed, ${money(got)} earned` : 'List it, sell it, count it'} />
            <LinkRow to="returns" label="Returns and warranties" detail={back ? `${back.x.name}: ${back.d === back.x.returnBy ? 'return by' : 'warranty until'} ${dayInText(back.d!, today)}` : 'Never miss the last day'} />
            <LinkRow to="discounts" label="Student discounts" detail={data.discounts.length ? count(data.discounts.length, 'place') : 'Ask for the student price before you pay'} />
            <LinkRow to="why" label="Exam dates" detail="See what exams do to your spending" />
          </>
        )
      }}
    </StudentScreen>
  )
}

/** Beauty and self-care is the ordinary limit of the Beauty category, so it also shows on Home. */
function BeautyCard({ r: { data, c, today, money } }: { r: Ready }) {
  const limit = data.limits.find((l) => l.id === `${c}:beauty`)?.cents ?? 0
  const [text, setText] = useState<string | null>(null)
  const spent = categoryMonth(data.entries, c, 'beauty', today), cents = text === null ? null : readAmount(text)
  const save = async () => { if (cents !== null && await run(cents ? 'Budget saved.' : 'Budget removed.', () => saveBudget(db, c, budgetFor(data.budgets, c, today.slice(0, 7)), { beauty: cents }, today))) setText(null) }
  return (
    <Card>
      <Row label="Beauty and self-care" value={limit ? `${money(spent)} of ${money(limit)}` : money(spent)} />
      {limit > 0 && <Bar label="Beauty budget used" part={spent} whole={limit} />}
      <small>{limit > 0 && spent > limit ? `${money(spent - limit)} over this month. ` : limit > 0 ? `${money(limit - spent)} left in ${monthName(today.slice(0, 7))}. ` : 'Spent this month. '}Counts everything in the Beauty category.</small>
      {text === null ? <div className="chips"><Chip onClick={() => setText(limit ? plainAmount(limit) : '')}>{limit ? 'Change the budget' : 'Set a monthly budget'}</Chip></div>
        : <><MoneyField label="Each month" currency={c} value={text} onChange={setText} /><Button quiet disabled={cents === null} onClick={() => void save()}>Save</Button></>}
    </Card>
  )
}

/* Make it last */
export function LastScreen() {
  return <StudentScreen title={<>Make<br />it last</>}>{(r) => <LastForm key={r.c} r={r} />}</StudentScreen>
}
function LastForm({ r }: { r: Ready }) {
  const { data, c, today, money, spending } = r
  const plan = data.lasting.find((l) => l.id === c)
  const [until, setUntil] = useState(plan?.until ?? '')
  const [text, setText] = useState(plan?.extraCents ? plainAmount(plan.extraCents) : '')
  const extra = readAmount(text), ok = isDay(until) && until >= today && until <= addDays(today, 1100) && extra !== null
  const v = ok ? lastingFor(r, until, extra) : null
  const signed = (sign: string, n: number) => (n ? sign : '') + money(n)
  const changed = !plan || plan.until !== until || plan.extraCents !== extra
  return (
    <>
      <Card>
        <TextField label="Until when?" type="date" value={until} min={today} onChange={setUntil} />
        <MoneyField label="Other money you expect until then (optional)" currency={c} value={text} onChange={setText} />
      </Card>
      {v && (
        <>
          <Card tone={v.total > 0 ? 'accent' : 'soft'}>
            {v.total > 0 ? (
              <><small>{v.days < 7 ? 'Safe per day' : 'Safe per week'}</small><b className="t-display money">{money(v.days < 7 ? v.perDay : v.perWeek)}</b><small>until {dayInText(until, today)}, {v.days < 7 ? count(v.days, 'day') : `about ${count(Math.round(v.days / 7), 'week')}`}</small></>
            ) : <><b>{v.total < 0 ? `${money(-v.total)} is missing` : 'It just covers what’s coming'}</b><p>{v.total < 0 ? 'What’s coming costs more than you’ll have. Moving money from Saving, or making a trip or big cost smaller, would help.' : 'Nothing is left for everyday things.'}</p></>}
          </Card>
          <Card>
            <Row label="In Spending now" value={money(spending)} />
            <Row label="Money coming in" value={signed('+', v.moneyIn)} />
            <Row label="Bills and subscriptions" value={signed('−', v.bills)} />
            <Row label="Big costs" value={signed('−', v.big)} />
            {v.trips > 0 && <Row label="Left in trip budgets" value={`−${money(v.trips)}`} />}
            <Row label={<b>For everything else</b>} value={<b>{money(v.total)}</b>} />
            <small>Money in and bills come from your repeats. Money Mom and friends owe you isn’t counted, because it goes to Saving.</small>
          </Card>
          {changed && <Button onClick={() => void put('lasting', { id: c, until, extraCents: extra! } as { id: string }, 'Saved. You’ll see it in Student life.')}>Keep this plan</Button>}
        </>
      )}
      {plan && !changed && <Button quiet onClick={() => { setUntil(''); setText(''); void remove('lasting', plan, 'Plan') }}>Remove this plan</Button>}
      <LinkRow to="repeats" label="Repeats" detail="Rent, bills and money from home" />
      <LinkRow to="costs" label="Big costs" />
    </>
  )
}

/* Big costs */
export function CostsScreen() {
  return (
    <StudentScreen title={<>Big costs<br />coming</>}>
      {(r) => {
        const { data, c, today, money } = r
        const mine = data.bigCosts.filter((x) => x.currency === c).sort((a, b) => a.date.localeCompare(b.date)), open = mine.filter((x) => !costPaid(x, data.entries)), paid = mine.filter((x) => costPaid(x, data.entries))
        const monthly = open.reduce((s, x) => s + costMonthly(x, data.entries, today), 0)
        return (
          <>
            {open.length === 0 && <Card><b>Nothing big coming</b><p>A flight home, exam fees or a deposit. Pocket says how much to put aside each month.</p></Card>}
            {monthly > 0 && <Card tone="accent"><small>To be ready in time, set aside</small><b className="t-display money">{money(monthly)}</b><small>a month for now</small></Card>}
            {open.map((x) => <CostCard key={x.id} x={x} r={r} />)}
            <Adding label="Add a big cost" form={(done) => <CostForm r={r} onDone={done} />} />
            {paid.length > 0 && <Card><b>Paid</b>{paid.map((x) => { const e = costPaid(x, data.entries)!; return <a key={x.id} className="row tap" href={`#/entry/${encodeURIComponent(e.id)}`}><span>{x.name}<small className="block">{formatDay(e.date, today)}</small></span><span className="money">{money(e.amountCents!)} ›</span></a> })}</Card>}
          </>
        )
      }}
    </StudentScreen>
  )
}
function CostCard({ x, r: { data, c, today, money, spending } }: { x: BigCost; r: Ready }) {
  const [text, setText] = useState<string | null>(null)
  const [edit, setEdit] = useState(false)
  const aside = costAside(x, data.entries), rest = costRest(x, data.entries), monthly = costMonthly(x, data.entries, today), cents = text === null ? null : parseMoney(text)
  const problem = cents === null || cents <= 0 ? 'Type an amount above zero' : cents > rest ? `The most is ${money(rest)}` : cents > spending ? `Spending holds ${money(spending)}` : null
  const save = async () => { if (await attempt(`${money(cents!)} moved to Saving.`, 'That was already moved.', () => setAsideFor(db, x, cents!, aside, today))) setText(null) }
  if (edit) return <Card><CostForm r={{ data, c, today, money, spending, saving: 0 }} old={x} onDone={() => setEdit(false)} /><Button quiet onClick={() => setEdit(false)}>Cancel</Button></Card>
  return (
    <Card tone={rest === 0 ? 'success' : undefined}>
      <Row label={<b>{x.name}</b>} value={<b>{money(x.cents)}</b>} />
      <small>{x.date < today ? 'Was planned for' : 'By'} {dayInText(x.date, today)}</small>
      {aside > 0 && <><Bar label="Set aside" part={aside} whole={x.cents} /><small>{money(aside)} set aside in Saving</small></>}
      <small>{rest === 0 ? 'All set aside.' : `${money(monthly)} a month gets you there`}</small>
      {text !== null && (
        <><MoneyField label="Move from Spending to Saving" currency={c} value={text} onChange={setText} />{text !== '' && problem && <small role="alert">{problem}.</small>}
          <Button quiet disabled={problem !== null} onClick={() => void save()}>Set aside</Button></>
      )}
      <div className="chips">
        {rest > 0 && <Chip on={text !== null} onClick={() => setText(text === null ? plainAmount(monthly) : null)}>Set money aside</Chip>}
        <Chip onClick={() => go('add', `cost:${x.id}`)}>I paid it</Chip>
        <Chip onClick={() => setEdit(true)}>Change</Chip>
        <Chip onClick={() => void remove('bigCosts', x, x.name)}>Delete</Chip>
      </div>
    </Card>
  )
}
function CostForm({ r: { data, c, today }, old, onDone }: { r: Ready; old?: BigCost; onDone: () => void }) {
  const [name, setName] = useState(old?.name ?? '')
  const [text, setText] = useState(old ? plainAmount(old.cents) : '')
  const [date, setDate] = useState(old?.date ?? '')
  const [category, setCategory] = useState(old?.category ?? null)
  const cents = parseMoney(text)
  const save = async () => { if (await put('bigCosts', { ...(old ?? fresh()), name: name.trim(), currency: c, cents: cents!, date, category } as BigCost, 'Saved.')) onDone() }
  return (
    <>
      <TextField label="What is it?" value={name} onChange={setName} placeholder="Flight home" />
      <MoneyField label="About how much?" currency={c} value={text} onChange={setText} />
      <TextField label="When do you need it?" type="date" value={date} min={today} onChange={setDate} />
      <Choice label="Category (optional)" options={categoryChoices(data.categories, category)} value={category} onChange={setCategory} />
      <Button disabled={!name.trim() || !cents || cents <= 0 || !isDay(date)} onClick={() => void save()}>Save</Button>
    </>
  )
}

/* Gifts and birthdays */
const giftEvent = (g: Gift, date: string, money: string): CalendarEvent => ({
  uid: `gift-${g.id}-${date}`, title: `${g.name}: gift`, description: `Budget ${money}. Open Pocket when you’ve bought it.`, day: date, hour: 10, minutes: 15, reminderMinutesBefore: 7 * 1440,
  ...(g.yearly ? { repeat: { every: 12, unit: 'month' as const, dayOfMonth: Number(g.date.slice(8)) } } : {}),
})
export function GiftsScreen() {
  return (
    <StudentScreen title={<>Gifts and<br />birthdays</>}>
      {(r) => {
        const { data, c, today } = r
        const list = data.gifts.filter((g) => g.currency === c).map((g) => ({ g, n: giftNext(g, data.entries, today) })).sort((a, b) => a.n.date.localeCompare(b.n.date))
        const next = list.filter((x) => x.g.yearly || !x.n.bought), done = list.filter((x) => !x.g.yearly && x.n.bought)
        return (
          <>
            {list.length === 0 && <Card><b>No dates yet</b><p>Add a birthday and a small budget, so it never comes as a surprise.</p></Card>}
            {[...next, ...done].map((x) => <GiftCard key={x.g.id} g={x.g} n={x.n} r={r} />)}
            <Adding label="Add a date" form={(d) => <GiftForm c={c} onDone={d} />} />
          </>
        )
      }}
    </StudentScreen>
  )
}
function GiftCard({ g, n, r: { c, today, money } }: { g: Gift; n: ReturnType<typeof giftNext>; r: Ready }) {
  const [edit, setEdit] = useState(false)
  if (edit) return <Card><GiftForm c={c} old={g} onDone={() => setEdit(false)} /><Button quiet onClick={() => setEdit(false)}>Cancel</Button></Card>
  const days = daysBetween(today, n.date)
  return (
    <Card tone={n.bought ? 'success' : undefined}>
      <Row label={<b>{g.name}</b>} value={n.bought ? `${money(n.spent)} of ${money(g.cents)}` : money(g.cents)} />
      <small>{cap(dayInText(n.date, today))}{days > 0 ? `, in ${count(days, 'day')}` : ''}{g.yearly ? ' · every year' : ''}{n.bought ? ' · gift bought' : days < 0 ? ' · there’s still time' : ''}</small>
      <div className="chips">
        <Chip onClick={() => go('add', `gift:${g.id}`)}>{n.bought ? 'Bought something else' : 'I bought it'}</Chip>
        {days > 0 && <Chip onClick={() => toCalendar([giftEvent(g, n.date, money(g.cents))])}>Add to iPhone calendar</Chip>}
        <Chip onClick={() => setEdit(true)}>Change</Chip>
        <Chip onClick={() => void remove('gifts', g, g.name)}>Delete</Chip>
      </div>
    </Card>
  )
}
function GiftForm({ c, old, onDone }: { c: Currency; old?: Gift; onDone: () => void }) {
  const [name, setName] = useState(old?.name ?? '')
  const [date, setDate] = useState(old?.date ?? '')
  const [yearly, setYearly] = useState(old?.yearly ?? true)
  const [text, setText] = useState(old ? plainAmount(old.cents) : '')
  const cents = parseMoney(text)
  const save = async () => { if (await put('gifts', { ...(old ?? fresh()), name: name.trim(), currency: c, cents: cents!, date, yearly } as Gift, 'Saved.')) onDone() }
  return (
    <>
      <TextField label="Who or what for?" value={name} onChange={setName} placeholder="Marta’s birthday" />
      <TextField label="Date" type="date" value={date} onChange={setDate} />
      <div className="chips"><Chip on={yearly} onClick={() => setYearly(!yearly)}>Every year</Chip></div>
      <MoneyField label="Budget" currency={c} value={text} onChange={setText} />
      <Button disabled={!name.trim() || !cents || cents <= 0 || !isDay(date)} onClick={() => void save()}>Save</Button>
    </>
  )
}

/* Flat share */
export function FlatScreen() {
  return (
    <StudentScreen title={<>Flat<br />share</>}>
      {(r) => {
        const { data, c, today, money } = r, rows = flatRows(data.recurring, c).sort((a, b) => a.nextDate.localeCompare(b.nextDate))
        return (
          <>
            {rows.length > 0 ? <Card tone="accent"><small>Your part</small><b className="t-display money">{money(flatMonthly(data.recurring, c))}</b><small>a month</small></Card>
              : <Card><b>Rent, wifi, power</b><p>Add your part of each. Pocket asks “Did this go through?” on the day, and changes nothing until you say yes.</p></Card>}
            {rows.map((x) => <LinkRow key={x.id} to="recurring" param={x.id} label={x.note} detail={x.active ? `Next: ${dayInText(x.nextDate, today)}` : 'Paused'} value={money(x.amountCents)} />)}
            <Adding label="Add a flat bill" form={(d) => <FlatForm c={c} today={today} onDone={d} />} />
          </>
        )
      }}
    </StudentScreen>
  )
}
function FlatForm({ c, today, onDone }: { c: Currency; today: string; onDone: () => void }) {
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [people, setPeople] = useState('1')
  const [date, setDate] = useState(today)
  const [every, setEvery] = useState('1')
  const whole = parseMoney(text) ?? 0, part = myPart(whole, Number(people))
  const save = async () => {
    const row: Recurring = {
      ...REPEAT_DEFAULTS, id: crypto.randomUUID(), kind: 'purchase', note: name.trim(), amountCents: part, account: accountId(c, 'spending'), category: 'home', need: 'need',
      every: Number(every), nextDate: date, day: Number(date.slice(8)), active: true, snoozedOn: null, askedMonth: today.slice(0, 7), flat: true,
    }
    if (await run('Saved. Pocket will ask when it’s due.', async () => { await db.recurring.add(row); return () => db.recurring.delete(row.id) })) onDone()
  }
  return (
    <>
      <TextField label="What is it?" value={name} onChange={setName} placeholder="Rent" />
      <MoneyField label="Amount" currency={c} value={text} onChange={setText} />
      <SelectField label="Is that all yours, or shared equally?" value={people} onChange={setPeople} options={[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [String(n), n === 1 ? 'It’s my part already' : `Shared by ${n} people`])} />
      {whole > 0 && people !== '1' && <Row label="Your part" value={<b>{formatMoney(part, c)}</b>} />}
      <SelectField label="How often?" value={every} onChange={setEvery} options={[['1', 'Every month'], ['2', 'Every 2 months'], ['3', 'Every 3 months'], ['12', 'Every year']]} />
      <TextField label="Next date" type="date" value={date} min={today} onChange={setDate} />
      <Button disabled={!name.trim() || part <= 0 || !isDay(date) || date < today} onClick={() => void save()}>Save</Button>
    </>
  )
}

/* Cost per use */
export function UsesScreen() {
  return (
    <StudentScreen title={<>Cost<br />per use</>}>
      {({ data, c, money }) => {
        const list = data.useful.filter((u) => u.currency === c).sort((a, b) => b.createdAt - a.createdAt)
        return (
          <>
            {list.length === 0 && <Card><b>Nothing here yet</b><p>Add something you hope to use a lot, and tap each time you do. The price per use goes down.</p></Card>}
            {list.map((u) => {
              const each = perUse(u)
              return (
                <Card key={u.id}>
                  <Row label={<b>{u.name}</b>} value={money(u.cents)} />
                  {each === null ? <small>Not used yet</small> : <><b className="t-figure money">{money(each)}</b><small>each time, after {count(u.uses, 'use')}</small></>}
                  <Button quiet onClick={() => void run(`${u.name}: ${count(u.uses + 1, 'use')}.`, async () => {
                    // Counted inside the database, so quick taps are never lost.
                    const add = (n: number) => db.useful.where('id').equals(u.id).modify((x) => { x.uses = Math.max(0, x.uses + n) })
                    await add(1)
                    return async () => { await add(-1) }
                  })}>Used it</Button>
                  <div className="chips"><Chip onClick={() => void remove('useful', u, u.name)}>Delete</Chip></div>
                </Card>
              )
            })}
            <Adding label="Add a thing" form={(d) => <ThingForm c={c} onDone={d} />} />
          </>
        )
      }}
    </StudentScreen>
  )
}
function ThingForm({ c, onDone }: { c: Currency; onDone: () => void }) {
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [uses, setUses] = useState('')
  const cents = parseMoney(text), n = uses.trim() === '' ? 0 : /^\d{1,5}$/.test(uses.trim()) ? Number(uses) : null
  const save = async () => { if (await put('useful', { ...fresh(), name: name.trim(), currency: c, cents: cents!, uses: n! } as Useful, 'Saved.')) onDone() }
  return (
    <>
      <TextField label="What is it?" value={name} onChange={setName} placeholder="Trainers" />
      <MoneyField label="What did it cost?" currency={c} value={text} onChange={setText} />
      <TextField label="Times used already (optional)" value={uses} onChange={setUses} placeholder="0" />
      <small>This is only for counting. It doesn’t add a purchase.</small>
      <Button disabled={!name.trim() || !cents || cents <= 0 || n === null} onClick={() => void save()}>Save</Button>
    </>
  )
}

/* Selling */
export function SellScreen() {
  return (
    <StudentScreen title={<>Sell what you<br />don’t use</>}>
      {(r) => {
        const { data, c, today, money } = r
        const mine = data.sales.filter((s) => s.currency === c).sort((a, b) => b.createdAt - a.createdAt), listed = mine.filter((s) => !saleEntry(s, data.entries)), sold = mine.filter((s) => saleEntry(s, data.entries))
        const got = earned(data.sales, data.entries, c)
        return (
          <>
            {got > 0 && <Card tone="success"><small>Earned</small><b className="t-display money">{money(got)}</b><small>from {count(sold.length, 'thing')}</small></Card>}
            {listed.length === 0 && <Card><b>Nothing listed</b><p>Clothes you never wear, or last year’s textbooks. Write down what you put up for sale.</p></Card>}
            {listed.map((s) => <SaleCard key={s.id} s={s} r={r} />)}
            <Adding label="List something" form={(d) => <SaleForm c={c} today={today} onDone={d} />} />
            {sold.length > 0 && <Card><b>Sold</b>{sold.map((s) => { const e = saleEntry(s, data.entries)!; return <a key={s.id} className="row tap" href={`#/entry/${encodeURIComponent(e.id)}`}><span>{s.name}<small className="block">{formatDay(e.date, today)}</small></span><span className="money">+{money(e.amountCents!)} ›</span></a> })}</Card>}
          </>
        )
      }}
    </StudentScreen>
  )
}
function SaleCard({ s, r: { c, today, money } }: { s: Sale; r: Ready }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(plainAmount(s.cents))
  const [account, setAccount] = useState<AccountId>(accountId(c, 'saving'))
  const cents = parseMoney(text)
  return (
    <Card>
      <Row label={<b>{s.name}</b>} value={money(s.cents)} />
      <small>Listed {dayInText(s.listedOn, today)}</small>
      {open && (
        <>
          <MoneyField label="How much did you get?" currency={c} value={text} onChange={setText} />
          <SelectField label="Into" value={account} onChange={(v) => setAccount(v as AccountId)} options={(['saving', 'spending'] as const).map((k) => [accountId(c, k), ACCOUNT_LABEL[accountId(c, k)]])} />
          <Button disabled={!cents || cents <= 0} onClick={() => void attempt(`${money(cents!)} added.`, 'This was already sold.', () => sellThing(db, s, cents!, account, today))}>Add the money</Button>
        </>
      )}
      <div className="chips"><Chip on={open} onClick={() => setOpen(!open)}>Sold it</Chip><Chip onClick={() => void remove('sales', s, s.name)}>Delete</Chip></div>
    </Card>
  )
}
function SaleForm({ c, today, onDone }: { c: Currency; today: string; onDone: () => void }) {
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const cents = parseMoney(text)
  const save = async () => { if (await put('sales', { ...fresh(), name: name.trim(), currency: c, cents: cents!, listedOn: today } as Sale, 'Listed.')) onDone() }
  return (
    <>
      <TextField label="What are you selling?" value={name} onChange={setName} placeholder="Winter coat" />
      <MoneyField label="Asking price" currency={c} value={text} onChange={setText} />
      <Button disabled={!name.trim() || !cents || cents <= 0} onClick={() => void save()}>Save</Button>
    </>
  )
}

/* Returns and warranties */
const reminderEvents = (x: Reminder, today: string): CalendarEvent[] => [
  ...(x.returnBy && x.returnBy >= today ? [{ uid: `return-${x.id}-${x.returnBy}`, title: `${x.name}: last day to return`, day: x.returnBy, hour: 10, minutes: 15, reminderMinutesBefore: 2 * 1440 }] : []),
  ...(x.warrantyUntil && x.warrantyUntil >= today ? [{ uid: `warranty-${x.id}-${x.warrantyUntil}`, title: `${x.name}: warranty ends`, description: 'Check that everything still works.', day: x.warrantyUntil, hour: 10, minutes: 15, reminderMinutesBefore: 14 * 1440 }] : []),
]
export function ReturnsScreen() {
  return (
    <StudentScreen plain title={<>Returns and<br />warranties</>}>
      {({ data, today }) => {
        const list = [...data.reminders].sort((a, b) => (nextReminder(a, today) ?? '9').localeCompare(nextReminder(b, today) ?? '9'))
        const line = (label: string, d: string | null) => d && <Row label={label} value={d < today ? 'Passed' : dayInText(d, today)} />
        return (
          <>
            {list.length === 0 && <Card><b>No dates yet</b><p>Add the last day to return something, or the end of a warranty. Your iPhone calendar can remind you.</p></Card>}
            {list.map((x) => {
              const events = reminderEvents(x, today)
              return (
                <Card key={x.id}>
                  <b>{x.name}</b>
                  {line('Return by', x.returnBy)}{line('Warranty until', x.warrantyUntil)}
                  <div className="chips">
                    {events.length > 0 && <Chip onClick={() => toCalendar(events)}>Add to iPhone calendar</Chip>}
                    <Chip onClick={() => void remove('reminders', x, x.name)}>Delete</Chip>
                  </div>
                </Card>
              )
            })}
            <Adding label="Add something" form={(d) => <ReminderForm today={today} onDone={d} />} />
            <p className="note">The calendar reminds you 2 days before a return and 2 weeks before a warranty ends.</p>
          </>
        )
      }}
    </StudentScreen>
  )
}
function ReminderForm({ today, onDone }: { today: string; onDone: () => void }) {
  const [name, setName] = useState('')
  const [back, setBack] = useState('')
  const [warranty, setWarranty] = useState('')
  const fine = (d: string) => d === '' || (isDay(d) && d >= today)
  const save = async () => { if (await put('reminders', { ...fresh(), name: name.trim(), returnBy: back || null, warrantyUntil: warranty || null } as Reminder, 'Saved.')) onDone() }
  return (
    <>
      <TextField label="What did you buy?" value={name} onChange={setName} placeholder="Headphones" />
      <TextField label="Last day to return it (optional)" type="date" value={back} min={today} onChange={setBack} />
      <TextField label="Warranty until (optional)" type="date" value={warranty} min={today} onChange={setWarranty} />
      <Button disabled={!name.trim() || (!back && !warranty) || !fine(back) || !fine(warranty)} onClick={() => void save()}>Save</Button>
    </>
  )
}

/* Student discounts */
export function DiscountsScreen() {
  return (
    <StudentScreen plain title={<>Student<br />discounts</>}>
      {({ data }) => (
        <>
          <Card tone="soft"><b>Ask for the student price</b><p>Check before you pay, and keep your student card with you.</p></Card>
          {[...data.discounts].sort((a, b) => a.name.localeCompare(b.name)).map((x) => (
            <Card key={x.id}><b>{x.name}</b>{x.detail && <p>{x.detail}</p>}<div className="chips"><Chip onClick={() => void remove('discounts', x, x.name)}>Delete</Chip></div></Card>
          ))}
          <Adding label="Add a place" form={(d) => <DiscountForm onDone={d} />} />
        </>
      )}
    </StudentScreen>
  )
}
function DiscountForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('')
  const [detail, setDetail] = useState('')
  const save = async () => { if (await put('discounts', { ...fresh(), name: name.trim(), detail: detail.trim() } as Discount, 'Saved.')) onDone() }
  return (
    <>
      <TextField label="Where?" value={name} onChange={setName} placeholder="The cinema" />
      <TextField label="What do you get? (optional)" value={detail} onChange={setDetail} placeholder="Cheaper tickets on Wednesdays" />
      <Button disabled={!name.trim()} onClick={() => void save()}>Save</Button>
    </>
  )
}
