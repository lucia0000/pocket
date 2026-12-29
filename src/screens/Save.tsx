import { useEffect, useState, type ReactNode } from 'react'
import { decideWish, labelGoal, moveForChallenge, saveGoal, type Undo } from '../actions'
import type { BackupData } from '../backup'
import { budgetFor, db } from '../db'
import { accountId, balances, currencyOf } from '../domain/accounts'
import { addDays, dayInText, formatDay, isDay, monthName } from '../domain/dates'
import { formatMoney, parseMoney, type Currency } from '../domain/money'
import { habits, isLocked, scope, weekdays, type Scope } from '../domain/patterns'
import { plainAmount } from '../domain/purchase'
import { yearlyCents } from '../domain/repeats'
import { asideTotal } from '../domain/student'
import {
  aboutSaved, basicCosts, challengeMove, freeSaving, hoursLeft, incomeMonth, inDays, jar, labelled, lastDay, noSpend, overLabelled, perMonth, roundUps, skippedCents,
  togetherYearly, weekendCap, whatIfs, type Challenge, type Goal, type WhatIf, type Wish,
} from '../domain/saving'
import { useData, useToday } from '../hooks'
import { run, toast } from '../toast'
import { Button, Card, Chip, CurrencyToggle, go, LinkRow, MoneyField, Row, Screen, Segments, SelectField, TextField, useCurrency, type Route } from '../ui'
import { Bar } from './Budget'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

interface Ready {
  data: BackupData; c: Currency; today: string; now: number; s: Scope; saving: number; aside: number; spending: number; budget: number
  money: (n: number) => string; name: (id: string | null) => string
}
function SaveScreen(p: { title: ReactNode; back?: Route; children: (r: Ready) => ReactNode }) {
  const data = useData()
  const today = useToday()
  const [c, setC] = useCurrency()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  const setup = data?.settings[0]
  const b = data && balances(data.accounts, data.entries)
  return (
    <Screen section="save" back={p.back} title={p.title}>
      <CurrencyToggle value={c} onChange={setC} />
      {data && setup && b && p.children({
        data, c, today, now, s: scope(data.entries, c, today, setup.setupDate), saving: b[accountId(c, 'saving')], aside: asideTotal(data.bigCosts, data.entries, c), spending: b[accountId(c, 'spending')],
        budget: budgetFor(data.budgets, c, today.slice(0, 7)), money: (n) => formatMoney(n, c), name: (id) => data.categories.find((x) => x.id === id)?.name ?? 'Uncategorised',
      })}
    </Screen>
  )
}
/** Like `run`, for changes that can be refused because the numbers changed meanwhile. */
export async function attempt(text: string, refusal: string, action: () => Promise<Undo | null>): Promise<boolean> {
  let refused = false
  const ok = await run(text, async () => { const u = await action(); refused = u === null; return u ?? undefined })
  if (refused) toast(refusal)
  return ok && !refused
}

export function Save() {
  return (
    <SaveScreen title={<>Saving<br />ideas</>}>
      {({ data, c, now, s, saving, aside, money }) => {
        const goals = data.goals.filter((g) => g.currency === c), wishes = data.wishes.filter((w) => w.currency === c && w.status === 'waiting')
        const active = data.challenges.filter((x) => x.currency === c && !x.endedOn), ready = wishes.filter((w) => hoursLeft(w, now) === 0).length
        const year = togetherYearly(whatIfs(s, data.recurring, data.ideas, c).filter((x) => isOn(x.key)), s)
        const skipped = skippedCents(data.wishes, c)
        return (
          <>
            <Card tone="accent">
              <small>In Saving</small><b className="t-display money">{money(saving)}</b>
              {(goals.length > 0 || aside > 0) && <small>{goals.length > 0 && `${money(Math.min(Math.max(0, saving - aside), labelled(goals, c)))} for your goals, `}{aside > 0 && `${money(aside)} for big costs, `}{money(freeSaving(data.goals, c, saving - aside))} free</small>}
            </Card>
            <LinkRow to="whatif" label="What if you…" detail={year ? `Your ideas would keep ${money(Math.round(year / 12))} a month` : 'See what small changes add up to'} />
            <LinkRow to="goals" label="Goals" detail={goals.length ? count(goals.length, 'goal') : 'Save for something you want'} />
            <LinkRow to="wishes" label="48-hour wish list" detail={ready ? `${count(ready, 'wish', 'wishes')} ready to decide` : wishes.length ? `${wishes.length} waiting` : skipped ? `${money(skipped)} skipped so far` : 'Wait two days before you buy'} />
            <LinkRow to="challenges" label="Challenges" detail={active.length ? `${active.length} going` : 'Small games that save money'} />
            <LinkRow to="lessons" label="Learn with your numbers" detail="Short and plain" />
          </>
        )
      }}
    </SaveScreen>
  )
}

/* What if */
const ON_KEY = 'pocket-whatif'
const readOn = (): string[] => { try { const x: unknown = JSON.parse(localStorage.getItem(ON_KEY) ?? '[]'); return Array.isArray(x) ? x.map(String) : [] } catch { return [] } }
const isOn = (key: string) => readOn().includes(key)
function whatIfLabel(x: WhatIf, name: Ready['name']): string {
  switch (x.kind) {
    case 'half': return x.category ? `Half as much ${name(x.name)}` : `“${x.name}” half as often`
    case 'weekend': return 'Fridays and Saturdays 20% cheaper'
    case 'regret': return 'Skip what you regretted'
    case 'impulse': return 'Half of your impulse buys'
    case 'subscription': return x.unused ? `Cancel ${x.name}, which you don’t use` : `Cancel ${x.name}`
    case 'own': return `Skip ${x.name}`
  }
}
export function WhatIfScreen() {
  const [on, setOn] = useState(readOn)
  const [adding, setAdding] = useState(false)
  const toggle = (key: string) => { const next = on.includes(key) ? on.filter((k) => k !== key) : [...on, key]; localStorage.setItem(ON_KEY, JSON.stringify(next)); setOn(next) }
  return (
    <SaveScreen back="save" title={<>What if<br />you…</>}>
      {({ data, c, s, money, name }) => {
        const list = whatIfs(s, data.recurring, data.ideas, c), year = togetherYearly(list.filter((x) => on.includes(x.key)), s), month = Math.round(year / 12)
        const goal = data.goals.filter((g) => g.currency === c && g.savedCents < g.targetCents).sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'))[0]
        const locked = habits(s, true)
        return (
          <>
            {list.length > 0 && <p className="note">Tap to try an idea</p>}
            {list.map((x) => (
              <Card key={x.key} tone={on.includes(x.key) ? 'accent' : undefined}>
                <button type="button" role="checkbox" aria-checked={on.includes(x.key)} className="tick" onClick={() => toggle(x.key)}>
                  <i aria-hidden="true">{on.includes(x.key) ? '✓' : ''}</i><span>{whatIfLabel(x, name)}</span><span className="money">{money(Math.round(x.yearly / 12))}<small>a month</small></span>
                </button>
                {x.kind === 'own' && <div className="chips"><Chip onClick={() => void run('Removed.', async () => { const old = await db.ideas.get(x.key.slice(4)); await db.ideas.delete(x.key.slice(4)); return async () => { if (old) await db.ideas.put(old) } })}>Remove</Chip></div>}
              </Card>
            ))}
            {list.length > 0 && (
              <Card tone="success">
                <small>You would keep</small><b className="t-display money">{money(month)}</b><small>a month, {money(year)} a year</small>
                {goal && month > 0 && <p>That alone fills “{goal.name}” in {count(Math.ceil((goal.targetCents - goal.savedCents) / month), 'month')}.</p>}
              </Card>
            )}
            {list.length > 0 && s.days >= 28 && <p className="note">Worked out from your last {s.days} days. Something that fits two ideas is only counted once in the total.</p>}
            {isLocked(locked) && <Card><b>Ideas from your own habits</b><p className="waiting">Not enough yet. {locked.locked}</p></Card>}
            {adding ? <OwnIdeaForm key={c} c={c} onDone={() => setAdding(false)} /> : <Button quiet onClick={() => setAdding(true)}>Add your own idea</Button>}
          </>
        )
      }}
    </SaveScreen>
  )
}
function OwnIdeaForm({ c, onDone }: { c: Currency; onDone: () => void }) {
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [perWeek, setPerWeek] = useState('1')
  const cents = parseMoney(text)
  const ok = name.trim() !== '' && cents !== null && cents > 0
  const add = async () => {
    const o = { id: crypto.randomUUID(), name: name.trim(), currency: c, cents: cents!, perWeek: Number(perWeek) }
    if (await run('Idea added.', async () => { await db.ideas.add(o); return () => db.ideas.delete(o.id) })) onDone()
  }
  return (
    <Card>
      <TextField label="What would you skip?" value={name} onChange={setName} placeholder="A taxi" />
      <MoneyField label="What does it cost each time?" currency={c} value={text} onChange={setText} />
      <SelectField label="How often would you skip it?" value={perWeek} onChange={setPerWeek} options={[1, 2, 3, 4, 5, 6, 7].map((n) => [String(n), n === 1 ? 'Once a week' : n === 7 ? 'Every day' : `${n} times a week`])} />
      <Button quiet disabled={!ok} onClick={() => void add()}>Add idea</Button>
    </Card>
  )
}

/* Goals */
export function GoalsScreen() {
  const [adding, setAdding] = useState(false)
  return (
    <SaveScreen back="save" title={<>Your<br />goals</>}>
      {(r) => {
        const { data, c, saving, aside, money } = r
        const goals = data.goals.filter((g) => g.currency === c).sort((a, b) => a.createdAt - b.createdAt), over = overLabelled(data.goals, c, saving - aside)
        return (
          <>
            <Card tone="accent">
              <Row label="In Saving" value={money(saving)} />
              {aside > 0 && <Row label="Set aside for big costs" value={money(aside)} />}
              <Row label={<b>Not for a goal yet</b>} value={<b>{money(freeSaving(data.goals, c, saving - aside))}</b>} />
              <small>A goal is a label on money in Saving. It never moves anything.</small>
            </Card>
            {over > 0 && <Card tone="soft"><b>Your goals hold {money(over)} too much</b><p>Money has left Saving since. Take some back from a goal below.</p></Card>}
            {goals.length === 0 && !adding && <Card><b>No goals yet</b><p>A trip, a laptop, or a small cushion for bad days.</p></Card>}
            {goals.map((g) => <GoalCard key={g.id} g={g} r={r} />)}
            {adding ? <GoalForm key={c} c={c} onDone={() => setAdding(false)} /> : <Button onClick={() => setAdding(true)}>Add a goal</Button>}
          </>
        )
      }}
    </SaveScreen>
  )
}
function GoalCard({ g, r: { data, c, today, saving, aside, money } }: { g: Goal; r: Ready }) {
  const [mode, setMode] = useState<'closed' | 'add' | 'take' | 'edit'>('closed')
  const [text, setText] = useState('')
  const need = perMonth(g, today), free = freeSaving(data.goals, c, saving - aside), rest = g.targetCents - g.savedCents
  const cents = parseMoney(text)
  const most = mode === 'take' ? g.savedCents : free
  const problem = cents === null || cents <= 0 ? 'Type an amount above zero' : cents > most ? `The most is ${money(most)}` : null
  const open = (m: typeof mode, start = '') => { setMode(mode === m ? 'closed' : m); setText(start) }
  const save = async () => {
    const ok = await attempt(mode === 'add' ? `${money(cents!)} is now for ${g.name}.` : `${money(cents!)} is free again.`, 'Saving doesn’t have that much free money.', () => labelGoal(db, g.id, mode === 'add' ? cents! : -cents!))
    if (ok) setMode('closed')
  }
  const remove = () => run(`${g.name} removed. The money is still in Saving.`, async () => { await db.goals.delete(g.id); return async () => { await db.goals.put(g) } })
  if (mode === 'edit') return <GoalForm c={c} old={g} onDone={() => setMode('closed')} />
  return (
    <Card tone={rest <= 0 ? 'success' : undefined}>
      <Row label={<b>{g.name}</b>} value={`${money(g.savedCents)} of ${money(g.targetCents)}`} />
      <Bar label={g.name} part={g.savedCents} whole={g.targetCents} />
      <small>
        {rest <= 0 ? 'You did it. Enjoy it.' : need ? `${money(need.cents)} a month gets you there by ${dayInText(g.date!, today)}` : g.date && g.date <= today ? `${money(rest)} to go. The date has passed, so you could choose a new one.` : `${money(rest)} to go`}
      </small>
      <div className="chips">
        {rest > 0 && <Chip on={mode === 'add'} onClick={() => open('add', free > 0 ? plainAmount(Math.min(free, need?.cents ?? rest, rest)) : '')}>Add from Saving</Chip>}
        {g.savedCents > 0 && <Chip on={mode === 'take'} onClick={() => open('take')}>Take back</Chip>}
        <Chip onClick={() => open('edit')}>Change</Chip>
        <Chip onClick={() => void remove()}>{rest <= 0 ? 'Finish' : 'Delete'}</Chip>
      </div>
      {mode === 'add' && free === 0 && <><p>Saving has no free money right now. Move some there first.</p><Button quiet onClick={() => go('transfer')}>Move money to Saving</Button></>}
      {(mode === 'take' || (mode === 'add' && free > 0)) && (
        <>
          <MoneyField label={mode === 'add' ? 'How much is for this goal?' : 'How much to take back?'} currency={c} value={text} onChange={setText} />
          {text !== '' && problem && <small role="alert">{problem}.</small>}
          <Button quiet disabled={problem !== null} onClick={() => void save()}>{mode === 'add' ? 'Add to goal' : 'Take back'}</Button>
        </>
      )}
    </Card>
  )
}
function GoalForm({ c, old, onDone }: { c: Currency; old?: Goal; onDone: () => void }) {
  const today = useToday()
  const [name, setName] = useState(old?.name ?? '')
  const [text, setText] = useState(old ? plainAmount(old.targetCents) : '')
  const [date, setDate] = useState(old?.date ?? '')
  const cents = parseMoney(text)
  const ok = name.trim() !== '' && cents !== null && cents > 0 && (date === '' || isDay(date))
  const save = async () => {
    const g: Goal = { id: old?.id ?? crypto.randomUUID(), name: name.trim(), currency: c, targetCents: cents!, savedCents: old?.savedCents ?? 0, date: date || null, createdAt: old?.createdAt ?? Date.now() }
    if (await run('Goal saved.', () => saveGoal(db, g))) onDone()
  }
  return (
    <Card>
      <TextField label="What for?" value={name} onChange={setName} placeholder="Summer trip" />
      <MoneyField label="How much do you need?" currency={c} value={text} onChange={setText} />
      <TextField label="By when? (optional)" type="date" value={date} min={addDays(today, 1)} onChange={setDate} />
      <Button disabled={!ok} onClick={() => void save()}>Save goal</Button>
      <Button quiet onClick={onDone}>Cancel</Button>
    </Card>
  )
}

/* Wish list */
export function WishesScreen() {
  const [adding, setAdding] = useState(false)
  return (
    <SaveScreen back="save" title={<>Wait<br />48 hours</>}>
      {(r) => {
        const { data, c, now, today, money } = r
        const mine = data.wishes.filter((w) => w.currency === c), waiting = mine.filter((w) => w.status === 'waiting').sort((a, b) => a.createdAt - b.createdAt)
        const decided = mine.filter((w) => w.status !== 'waiting').sort((a, b) => b.decidedOn!.localeCompare(a.decidedOn!) || b.createdAt - a.createdAt)
        const skipped = skippedCents(data.wishes, c)
        const decide = (w: Wish, status: 'skipped' | 'waiting', text: string) => void run(text, () => decideWish(db, w, status, today))
        return (
          <>
            {skipped > 0 && <Card tone="success"><small>Skipped so far</small><b className="t-display money">{money(skipped)}</b></Card>}
            {waiting.length === 0 && !adding && <Card><b>Nothing waiting</b><p>Want something? Put it here first. Two days later, decide if you still want it.</p></Card>}
            {waiting.map((w) => {
              const hours = hoursLeft(w, now), days = inDays(w.cents, r.budget, today)
              return (
                <Card key={w.id} tone={hours === 0 ? 'accent' : undefined}>
                  <Row label={<b>{w.name}</b>} value={<b>{money(w.cents)}</b>} />
                  <small>{hours === 0 ? 'Time is up. Do you still want it?' : `${count(hours, 'hour')} left`}{days !== null && ` · ${days === 0 ? 'less than a day' : `about ${count(days, 'day')}`} of your budget`}</small>
                  <Button quiet={hours > 0} onClick={() => decide(w, 'skipped', `Skipped. That’s ${money(w.cents)} you didn’t spend.`)}>Skip it, keep {money(w.cents)}</Button>
                  {hours === 0 ? <Button quiet onClick={() => go('add', `wish:${w.id}`)}>Buy it</Button> : <div className="chips"><Chip onClick={() => go('add', `wish:${w.id}`)}>I can’t wait, buy it now</Chip></div>}
                </Card>
              )
            })}
            {adding ? <WishForm key={c} r={r} onDone={() => setAdding(false)} /> : <Button onClick={() => setAdding(true)}>Add a wish</Button>}
            {decided.length > 0 && (
              <Card>
                <b>Decided</b>
                {decided.slice(0, 20).map((w) => (
                  <div key={w.id} className="row tap">
                    <span className="start">{w.name}<small className="block">{w.status === 'skipped' ? 'Skipped' : 'Bought'} {dayInText(w.decidedOn!, today)} · {money(w.cents)}</small></span>
                    {w.status === 'skipped' && <Chip onClick={() => decide(w, 'waiting', 'Back on the list.')}>Put back</Chip>}
                  </div>
                ))}
              </Card>
            )}
          </>
        )
      }}
    </SaveScreen>
  )
}
function WishForm({ r: { c, data }, onDone }: { r: Ready; onDone: () => void }) {
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [category, setCategory] = useState('')
  const cents = parseMoney(text)
  const add = async () => {
    const w: Wish = { id: crypto.randomUUID(), name: name.trim(), currency: c, cents: cents!, category: category || null, createdAt: Date.now(), status: 'waiting', decidedOn: null }
    if (await run('On the list. Decide in 48 hours.', async () => { await db.wishes.add(w); return () => db.wishes.delete(w.id) })) onDone()
  }
  return (
    <Card>
      <TextField label="What do you want?" value={name} onChange={setName} placeholder="Headphones" />
      <MoneyField label="What does it cost?" currency={c} value={text} onChange={setText} />
      <SelectField label="Category" value={category} onChange={setCategory} options={[['', 'Choose later'], ...data.categories.filter((x) => !x.hidden).sort((a, b) => a.order - b.order).map((x): [string, string] => [x.id, x.name])]} />
      <Button disabled={!name.trim() || cents === null || cents <= 0} onClick={() => void add()}>Start the 48 hours</Button>
      <Button quiet onClick={onDone}>Cancel</Button>
    </Card>
  )
}

/* Challenges */
const KINDS: [Challenge['kind'], string, string][] = [
  ['no-spend', 'No-spend days', 'Four weeks. Pick one weekday, or any days.'],
  ['coffee', 'Coffee at home', 'One week. Tap each day you make it yourself.'],
  ['weekend', 'Weekend cap', 'Keep Friday and Saturday under an amount, four times.'],
  ['jar', '52-week jar', 'Week 1 a little, each week a little more.'],
  ['round-up', 'Round it up', '4.50 counts as 5. The 50 cents wait to go to Saving.'],
]
const challengeName = (x: Challenge, money: Ready['money']) =>
  x.kind === 'no-spend' ? (x.weekday === null ? 'No-spend days' : `No-spend ${DAYS[x.weekday]}s`) : x.kind === 'weekend' ? `Weekend under ${money(x.cents)}` : KINDS.find(([k]) => k === x.kind)![1]

export function ChallengesScreen() {
  const [setup, setSetup] = useState<Challenge['kind'] | null>(null)
  return (
    <SaveScreen back="save" title={<>Saving<br />challenges</>}>
      {(r) => {
        const mine = r.data.challenges.filter((x) => x.currency === r.c), active = mine.filter((x) => !x.endedOn), ended = mine.filter((x) => x.endedOn).sort((a, b) => b.endedOn!.localeCompare(a.endedOn!))
        const others = KINDS.filter(([k]) => !active.some((x) => x.kind === k))
        return (
          <>
            {active.length === 0 && <p className="note">Pick one to start. You can stop at any time.</p>}
            {active.map((x) => <ChallengeCard key={x.id} x={x} r={r} />)}
            {active.length > 0 && others.length > 0 && <h2 className="t-section">Start another</h2>}
            {others.map(([k, title, text]) => setup === k ? <ChallengeForm key={k + r.c} kind={k} title={title} r={r} onDone={() => setSetup(null)} /> : (
              <Card key={k}><b>{title}</b><p>{text}</p><Button quiet onClick={() => setSetup(k)}>Start</Button></Card>
            ))}
            {ended.length > 0 && <Card><b>Finished</b>{ended.slice(0, 10).map((x) => <Row key={x.id} label={challengeName(x, r.money)} value={result(x, r)} />)}</Card>}
          </>
        )
      }}
    </SaveScreen>
  )
}
const quietIds = (d: BackupData) => d.quietDays.map((q) => q.id)
function result(x: Challenge, { data, today, money }: Ready): string {
  const end = lastDay(x), upTo = [today, x.endedOn, end].filter((d): d is string => !!d).sort()[0]!
  if (x.kind === 'no-spend') return `${noSpend(x, data.entries, quietIds(data), upTo).done.length} of ${x.target}`
  if (x.kind === 'coffee') return `${x.days.length} of ${x.target}`
  if (x.kind === 'weekend') return `${weekendCap(x, data.entries, addDays(upTo, 1)).filter((w) => w.state === 'kept').length} of 4`
  return `${money(x.kind === 'jar' ? jar(x, data.entries, upTo).moved : roundUps(x, data.entries).moved)} saved`
}
function ChallengeCard({ x, r }: { x: Challenge; r: Ready }) {
  const { data, today, s, spending, money } = r
  const end = lastDay(x), over = end !== null && today > end
  const change = (text: string, to: Partial<Challenge>) => run(text, async () => { await db.challenges.update(x.id, to); return async () => { await db.challenges.put(x) } })
  const cash = challengeMove(x, data.entries, today)
  const move = (note: string) => attempt(`${money(cash)} moved to Saving.`, 'That was already moved.', () => moveForChallenge(db, x, cash, note, today))
  const moveButton = (text: string, note: string) => cash > spending
    ? <p>Spending holds {money(spending)}, so this can wait.</p> : <Button onClick={() => void move(note)}>{text}</Button>
  let body: ReactNode = null
  let value = result(x, r)
  let won = false
  if (x.kind === 'no-spend') {
    const p = noSpend(x, data.entries, quietIds(data), today), saved = aboutSaved(x, s, p.done.length)
    won = p.done.length >= x.target
    body = (
      <>
        <Bar label="Days reached" part={p.done.length} whole={x.target} />
        {saved !== null && <small>Saved about {money(saved)}, going by your usual days</small>}
        {!over && p.ask.length > 0 && (
          <>
            <small>Did you really spend nothing? Tap the days when you did.</small>
            <div className="chips">{p.ask.map((d) => <Chip key={d} onClick={() => void run(`${formatDay(d, today)}: nothing spent.`, async () => { await db.quietDays.put({ id: d }); return () => db.quietDays.delete(d) })}>{formatDay(d, today)}</Chip>)}</div>
          </>
        )}
      </>
    )
  } else if (x.kind === 'coffee') {
    const saved = aboutSaved(x, s, x.days.length)
    won = x.days.length >= x.target
    body = (
      <>
        <Bar label="Days reached" part={x.days.length} whole={x.target} />
        {saved !== null && <small>Saved about {money(saved)}, going by your usual coffee</small>}
        <div className="chips" role="group" aria-label="Days with coffee at home">
          {[0, 1, 2, 3, 4, 5, 6].map((n) => addDays(x.from, n)).filter((d) => d <= today).map((d) => (
            <Chip key={d} on={x.days.includes(d)} tone="worth" onClick={() => void db.challenges.update(x.id, { days: x.days.includes(d) ? x.days.filter((y) => y !== d) : [...x.days, d] })}>{formatDay(d, today)}</Chip>
          ))}
        </div>
      </>
    )
  } else if (x.kind === 'weekend') {
    const list = weekendCap(x, data.entries, today), now = list.find((w) => w.state === 'now' || (w.state === 'over' && today <= addDays(w.friday, 1)))
    won = list.every((w) => w.state === 'kept')
    if (now) value = `${money(now.cents)} so far`
    const words = { kept: 'Kept', over: 'Over', now: 'Now', later: 'To come' }
    body = (
      <>
        {now && <Bar label="This weekend" part={now.cents} whole={x.cents} />}
        {list.map((w) => <Row key={w.friday} label={<small>{formatDay(w.friday, today)}</small>} value={<small>{words[w.state]}{w.state !== 'later' && ` · ${money(w.cents)}`}</small>} />)}
        <small>Friday and Saturday, your own cost, without bills</small>
      </>
    )
  } else if (x.kind === 'jar') {
    const j = jar(x, data.entries, today)
    won = j.done >= 52
    body = (
      <>
        <Bar label="Weeks done" part={j.done} whole={52} />
        <small>{j.done} of 52 weeks · {money((52 * 53 / 2) * x.cents)} at the end</small>
        {j.next > 0 ? moveButton(`Move ${money(j.next)} for week ${j.done + 1}`, `52-week jar, week ${j.done + 1}`) : j.done < 52 && <p>You’re up to date. Next week: {money((j.done + 1) * x.cents)}.</p>}
        {j.week - j.done > 1 && <small>{j.week - j.done} weeks to catch up, one tap each</small>}
      </>
    )
  } else {
    const p = roundUps(x, data.entries)
    body = (
      <>
        <Row label="To move" value={<b>{money(p.toMove)}</b>} />
        <small>From {count(p.count, 'purchase')} since {dayInText(x.from, today)}, paid from Spending</small>
        {p.toMove > 0 && moveButton(`Move ${money(p.toMove)} to Saving`, 'Round-ups')}
      </>
    )
  }
  return (
    <Card tone={won ? 'success' : over ? 'soft' : undefined}>
      <Row label={<b>{challengeName(x, money)}</b>} value={value} />
      {body}
      {won && <b>You did it.</b>}
      {over && !won && <p>Time is up. Every one of them counted.</p>}
      {!over && end && x.kind !== 'jar' && <small>Until {dayInText(end, today)}</small>}
      <div className="chips"><Chip onClick={() => void change(won || over ? 'Finished.' : 'Stopped.', { endedOn: today })}>{won || over ? 'Finish' : 'Stop'}</Chip></div>
    </Card>
  )
}
function ChallengeForm({ kind, title, r: { c, s, today, money }, onDone }: { kind: Challenge['kind']; title: string; r: Ready; onDone: () => void }) {
  const [weekday, setWeekday] = useState('1')
  const [target, setTarget] = useState(kind === 'coffee' ? '5' : '8')
  const [text, setText] = useState('')
  const [half, setHalf] = useState<'full' | 'half'>('half')
  const cents = kind === 'jar' ? (half === 'full' ? 100 : 50) : kind === 'weekend' ? parseMoney(text) : 0
  const any = weekday === 'any'
  const start = async () => {
    const x: Challenge = {
      id: crypto.randomUUID(), kind, currency: c, from: today, weekday: kind === 'no-spend' && !any ? Number(weekday) : null,
      target: kind === 'no-spend' && !any ? 4 : Number(target), cents: cents!, days: [], endedOn: null,
    }
    if (await run('Challenge started.', async () => { await db.challenges.add(x); return () => db.challenges.delete(x.id) })) onDone()
  }
  return (
    <Card>
      <b>{title}</b>
      {kind === 'no-spend' && <SelectField label="Which days?" value={weekday} onChange={setWeekday} options={[...DAYS.map((d, i): [string, string] => [String(i), `${d}s`]), ['any', 'Any days']]} />}
      {kind === 'no-spend' && any && <SelectField label="How many in four weeks?" value={target} onChange={setTarget} options={[4, 6, 8, 10, 12].map((n) => [String(n), String(n)])} />}
      {kind === 'coffee' && <SelectField label="How many days this week?" value={target} onChange={setTarget} options={[3, 4, 5, 6, 7].map((n) => [String(n), String(n)])} />}
      {kind === 'weekend' && <MoneyField label="Most for Friday and Saturday together" currency={c} value={text} onChange={setText} />}
      {kind === 'weekend' && <WeekendHint s={s} money={money} />}
      {kind === 'jar' && (
        <>
          <Segments label="Jar" value={half} onChange={setHalf} options={[['half', 'Gentle'], ['full', 'Full']]} />
          <small>Week 1: {money(cents!)}, week 2: {money(2 * cents!)}, and so on. {money(1378 * cents!)} after a year. The last week is {money(52 * cents!)}.</small>
        </>
      )}
      {kind === 'round-up' && <small>Counts purchases from today on that you pay from Spending. Nothing moves until you tap.</small>}
      <Button disabled={cents === null || (kind === 'weekend' && cents <= 0)} onClick={() => void start()}>Start challenge</Button>
      <Button quiet onClick={onDone}>Cancel</Button>
    </Card>
  )
}
function WeekendHint({ s, money }: { s: Scope; money: Ready['money'] }) {
  const w = weekdays(s)
  return isLocked(w) ? null : <small>You usually spend about {money(w.weekendUsual)}</small>
}

/* Lessons */
export function LessonsScreen() {
  const [n, setN] = useState(0)
  return (
    <SaveScreen back="save" title={<>Learn with<br />your numbers</>}>
      {(r) => {
        const list = lessons(r)
        const now = list[n]!
        return (
          <>
            <Card tone="accent"><small>Lesson {n + 1} of {list.length}</small><b className="t-section">{now.title}</b><p>{now.text}</p></Card>
            {now.yours && <Card><b>Yours</b>{now.yours}</Card>}
            <Button onClick={() => { setN((n + 1) % list.length); window.scrollTo(0, 0) }}>{n + 1 < list.length ? 'Next lesson' : 'Back to the first'}</Button>
            <Card>
              <b>All lessons</b>
              {list.map((l, i) => <button key={l.title} type="button" className="row tap plain" aria-current={i === n} onClick={() => { setN(i); window.scrollTo(0, 0) }}><span>{l.title}</span><span aria-hidden="true">{i === n ? '•' : '›'}</span></button>)}
            </Card>
            <p className="note">General ideas to learn from, not financial advice.</p>
          </>
        )
      }}
    </SaveScreen>
  )
}
function lessons(r: Ready): { title: string; text: string; yours?: ReactNode }[] {
  const { data, c, s, today, saving, money, name } = r
  const m = incomeMonth(data.entries, c, today), basics = basicCosts(data.entries, c, s), h = habits(s, true)
  const pct = (n: number) => `${Math.round((100 * n) / m!.in)}%`
  const noIncome = <p className="waiting">Add money coming in, and your own numbers appear here.</p>
  const subs = data.recurring.filter((x) => x.subscription && x.active && currencyOf(x.account) === c)
  const skipped = skippedCents(data.wishes, c)
  return [
    { title: 'Pay yourself first', text: 'Move money to Saving the day it arrives, before you spend any. What you don’t see is easier to keep.',
      yours: m ? <p>In {monthName(m.month)}, {money(m.saved)} of {money(m.in)} went to Saving. That’s {pct(m.saved)}.</p> : noIncome },
    { title: '50 / 30 / 20', text: 'A common rule of thumb: half for needs, 30% for wants, 20% for saving. Student life is often different, so use it as a mirror, not a test.',
      yours: m ? (
        <>
          <small>{monthName(m.month)}{m.month === today.slice(0, 7) && ', so far'}</small>
          <Row label="Needs" value={pct(m.needs)} /><Row label="Wants and treats" value={pct(m.wants)} />
          {m.unmarked > 0 && <Row label="Not marked" value={pct(m.unmarked)} />}
          <Row label={m.rest >= 0 ? 'Saved or unspent' : 'More than came in'} value={pct(Math.abs(m.rest))} />
        </>
      ) : noIncome },
    { title: 'A cushion for bad days', text: 'A broken phone or a sudden trip home hurts less with money put aside. Many people aim for a few months of basic costs, built slowly. One month is already a good start.',
      yours: basics ? <p>Your needs cost about {money(basics)} a month. Saving holds {saving > 0 ? `about ${(Math.floor((10 * saving) / basics) / 10).toFixed(1).replace('.0', '')} months of that` : 'nothing yet'}.</p>
        : <p className="waiting">Mark needs for four weeks, and your monthly basics appear here.</p> },
    { title: 'Cost per use', text: 'A higher price can be the cheaper one. 60.00 trainers worn 100 times cost 0.60 a wear. A 25.00 top worn twice costs 12.50.', yours: <CostPerUse c={c} /> },
    { title: 'Small and often', text: 'Small things don’t hurt one by one, so they’re easy to miss. Look at a whole year before you decide if they’re worth it. Often they are.',
      yours: isLocked(h) ? <p className="waiting">Not enough yet. {h.locked}</p> : h[0] ? <p>{h[0].kind === 'category' ? name(h[0].key) : h[0].label}: {money(h[0].average)} each time, about {money(h[0].yearly)} a year.</p> : <p>No small habit stands out.</p> },
    { title: 'Waiting works', text: 'Wanting something is strongest at the start. After two days it’s often gone, and if it isn’t, buying it feels better.',
      yours: <p>{skipped ? `You’ve skipped ${money(skipped)} from your wish list.` : 'Your wish list is ready when you want something.'}</p> },
    { title: 'Subscriptions are quiet', text: 'You decide once and pay every month. Check now and then if you’d sign up again today.',
      yours: subs.length ? <p>{count(subs.length, 'subscription')}, {money(subs.reduce((t, x) => t + yearlyCents(x), 0))} a year.</p> : <p>You have none in {c === 'EUR' ? 'euros' : 'dollars'}.</p> },
    { title: 'Spent is spent', text: 'Finishing a bad film doesn’t bring the ticket money back. Choose what’s good for you from now on, not what you already paid for.' },
    { title: 'Prices in hours', text: 'Divide a price by what you earn in an hour. It turns a number into something you can feel.', yours: <PriceInHours c={c} /> },
    { title: 'What borrowing costs', text: 'Interest is the price of using someone else’s money. If you borrow 100.00 at 20% a year and pay it back after a year, you pay 120.00. Paying later in parts can carry interest or late fees, so read that line first.' },
  ]
}
function CostPerUse({ c }: { c: Currency }) {
  const [price, setPrice] = useState('')
  const [uses, setUses] = useState('')
  const cents = parseMoney(price), n = /^\d{1,5}$/.test(uses) ? Number(uses) : 0
  return (
    <>
      <MoneyField label="Price" currency={c} value={price} onChange={setPrice} />
      <TextField label="How many times will you use it?" value={uses} onChange={setUses} />
      {cents !== null && cents > 0 && n > 0 && <p className="answer" role="status">{formatMoney(Math.round(cents / n), c)} each time</p>}
    </>
  )
}
function PriceInHours({ c }: { c: Currency }) {
  const [price, setPrice] = useState('')
  const [hour, setHour] = useState('')
  const a = parseMoney(price), b = parseMoney(hour)
  return (
    <>
      <MoneyField label="Price" currency={c} value={price} onChange={setPrice} />
      <MoneyField label="What you earn in an hour" currency={c} value={hour} onChange={setHour} />
      {a !== null && a > 0 && b !== null && b > 0 && <p className="answer" role="status">About {(Math.round((10 * a) / b) / 10).toFixed(1).replace('.0', '')} hours of work</p>}
    </>
  )
}
