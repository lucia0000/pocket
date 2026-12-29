import { useState, type ReactNode } from 'react'
import { replaceEntry } from '../actions'
import type { BackupData } from '../backup'
import { budgetFor, db } from '../db'
import { balances, MOODS, TIMES, accountId, currencyOf, type Entry } from '../domain/accounts'
import { spendingOf, upcomingCents, type SetupInfo } from '../domain/budget'
import { addDays, addMonths, dayInText, formatDay, isDay, monthEnd, monthName } from '../domain/dates'
import { formatMoney, parseMoney, type Currency } from '../domain/money'
import {
  afterMoney, byCategory, canAfford, compareMonths, examEffect, feel, forecast, habits, heatMap, idea, impulse, isLocked, limitForecast, monthOut, moods,
  needWantTreat, savingsBy, scope, story, trend, weekdays, weeksOfMonth, type Forecast, type Idea, type Scope,
} from '../domain/patterns'
import { monthSpent } from '../domain/purchase'
import { skippedCents } from '../domain/saving'
import { yearlyCents } from '../domain/repeats'
import { useData, useFiles, useToday } from '../hooks'
import { storyDrawing, type StoryDoc } from '../picture'
import { shareFile } from '../platform'
import { run, toast } from '../toast'
import { Button, Card, Chip, CurrencyToggle, go, LinkRow, MoneyField, Row, Screen, Segments, TextField, useCurrency, type Route } from '../ui'
import { Bar } from './Budget'
import { EntryRow } from './Entries'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const times = (n: number) => `${n} ${n === 1 ? 'time' : 'times'}`

/** Entries behind the last insight that was tapped. */
let shown: { title: string; ids: string[] } | null = null
const see = (title: string, ids: string[]) => { shown = { title, ids }; go('behind') }

export function Behind() {
  const data = useData()
  const [what] = useState(shown)
  const ids = new Set(what?.ids)
  const list = (data?.entries ?? []).filter((e) => ids.has(e.id)).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
  return (
    <Screen section="patterns" title="What’s behind it">
      <button type="button" className="back" onClick={() => (what ? history.back() : go('patterns'))}><span aria-hidden="true">‹</span> Back</button>
      {data && (list.length ? (
        <Card><b>{what!.title}</b><small>{list.length === 1 ? '1 entry' : `${list.length} entries`}</small>{list.map((e) => <div key={e.id}><small>{formatDay(e.date)}</small><EntryRow e={e} categories={data.categories} /></div>)}</Card>
      ) : <Card><p>Open a pattern first, then tap it to see its entries here.</p></Card>)}
    </Screen>
  )
}

/** One finding. Tapping it shows the entries it comes from. */
function Insight(p: { title: string; children: ReactNode; ids?: string[]; tone?: 'accent' | 'soft' | 'success' | 'danger' }) {
  const body = <><b>{p.title}</b><span className="insight-text">{p.children}</span></>
  const look = `card ${p.tone ? `pastel ${p.tone}` : ''} insight`
  return p.ids?.length ? <button type="button" className={look} onClick={() => see(p.title, p.ids!)}>{body}<small>See what’s behind it ›</small></button> : <section className={look}>{body}</section>
}
const Waiting = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <Card><b>{title}</b><p className="waiting">Not enough yet. {text}</p>{children}</Card>
)
/** A row with a bar that opens its entries. */
const BarRow = (p: { label: string; value: string; part: number; whole: number; ids?: string[]; title?: string }) => (
  <button type="button" className="bar-row bar-tap" disabled={!p.ids?.length} onClick={() => see(p.title ?? p.label, p.ids!)}>
    <Row label={p.label} value={p.value} /><Bar label={p.label} part={p.part} whole={p.whole} />
  </button>
)
function Columns({ items, currency, label }: { items: { name: string; cents: number; on: boolean }[]; currency: Currency; label: string }) {
  const most = Math.max(1, ...items.map((i) => i.cents))
  // Whole amounts are enough here, and fit seven columns.
  const short = (c: number) => formatMoney(Math.round(c / 100) * 100, currency).replace('.00', '')
  return (
    <div className="columns" role="img" aria-label={`${label}: ${items.map((i) => `${i.name} ${formatMoney(i.cents, currency)}`).join(', ')}`}>
      {items.map((i) => <div key={i.name}><small className="money">{short(i.cents)}</small><i className={i.on ? 'on' : ''} style={{ height: `${Math.max(3, (80 * i.cents) / most)}px` }} /><small>{i.name}</small></div>)}
    </div>
  )
}

/** Recent purchases without this tag, to fill in with one tap. */
function QuickTag({ data, s, field }: { data: BackupData; s: Scope; field: 'time' | 'mood' | 'worth' | 'how' }) {
  const today = useToday()
  const options: [string, string][] = field === 'time' ? TIMES.map((t) => [t, cap(t)]) : field === 'mood' ? MOODS.map((m) => [m, cap(m)])
    : field === 'how' ? [['planned', 'Planned'], ['impulse', 'Impulse']] : [['worth', 'Worth it'], ['meh', 'Meh'], ['regret', 'Regret']]
  const list = s.all.filter((e) => !e[field] && e.date >= addDays(today, -13)).reverse().slice(0, 3)
  if (!list.length) return null
  const ask = { time: 'When was it?', mood: 'How did you feel?', worth: 'Was it worth it?', how: 'How did it happen?' }[field]
  const tag = (e: Entry, v: string) => run('Saved.', () => replaceEntry(db, { ...e, [field]: v, updatedAt: Date.now() } as Entry))
  return (
    <div className="stack">
      {list.map((e) => (
        <div key={e.id} className="rate" role="group" aria-label={`${ask} ${e.note}`}>
          <Row label={e.note || 'No name'} value={formatMoney(e.amountCents!, currencyOf(e.account!))} />
          <small>{formatDay(e.date, today)} · {data.categories.find((c) => c.id === e.category)?.name ?? 'No category'} · {ask}</small>
          <div className="chips">{options.map(([v, t]) => <Chip key={v} onClick={() => void tag(e, v)}>{t}</Chip>)}</div>
        </div>
      ))}
    </div>
  )
}

interface Ready { data: BackupData; c: Currency; today: string; s: Scope; setup: SetupInfo; name: (id: string | null) => string; money: (n: number) => string }
function PatternScreen(p: { title: ReactNode; back?: Route; children: (r: Ready) => ReactNode }) {
  const data = useData()
  const today = useToday()
  const [c, setC] = useCurrency()
  const setup = data?.settings[0]
  return (
    <Screen section="patterns" back={p.back} title={p.title}>
      <CurrencyToggle value={c} onChange={setC} />
      {data && setup && p.children({
        data, c, today, setup, s: scope(data.entries, c, today, setup.setupDate), money: (n) => formatMoney(n, c),
        name: (id) => data.categories.find((x) => x.id === id)?.name ?? 'Uncategorised',
      })}
    </Screen>
  )
}
const period = (s: Scope) => (s.days >= 90 ? 'Last 90 days' : `Since ${dayInText(s.from, s.to)}`)

const ideaText = (i: Idea, { money, name }: Pick<Ready, 'money' | 'name'>): string =>
  i.kind === 'weekend' ? `Fridays and Saturdays usually cost ${money(i.usual)} together. Try staying under ${money(i.cap)}.`
    : i.kind === 'regret' ? `You regretted ${i.count} of ${i.of} in ${name(i.category)}. Next time, wait one day before you buy.`
      : i.category ? `Skip one ${name(i.label)} purchase. That keeps about ${money(i.average)}.` : `Skip “${i.label}” once. That keeps about ${money(i.average)}.`

export function Patterns() {
  return (
    <PatternScreen title={<>What I’ve<br />noticed</>}>
      {(r) => {
        const { data, c, today, s, setup, name, money } = r
        const month = today.slice(0, 7)
        const w = weekdays(s), h = habits(s, true), f = feel(s), imp = impulse(s), heat = heatMap(s), mood = moods(s), change = compareMonths(data.entries, c, month, today, setup.setupDate)
        const best = !isLocked(w) ? w.average.indexOf(Math.max(...w.average)) : -1
        const weekend = !isLocked(w) && w.weekendShare >= 40
        const down = isLocked(change) ? undefined : change.changes.find((x) => x.diff < 0)
        const quiet = story(data.entries, c, month, today, data.quietDays.map((q) => q.id), setup).noSpendDays
        const habit = isLocked(h) ? undefined : h[0]
        const good = down && !isLocked(change) ? { ids: down.ids, text: `${name(down.category)} is down ${money(-down.diff)} from ${change.sameDays ? `the same days of ${monthName(change.previous)}` : monthName(change.previous)}.` }
          : quiet > 0 ? { ids: [], text: `${quiet} no-spend ${quiet === 1 ? 'day' : 'days'} this month.` }
            : !isLocked(f) && f.shares[0] >= 50 ? { ids: f.idsBy[0], text: `${f.shares[0]}% of what you rated was worth it.` } : null
        const next = idea(s)
        const locks = ([['Your week', w], ['Your hours', heat], ['Worth it or not', f], ['Moods', mood], ['Impulse', imp], ['Month against month', change]] as [string, object][])
          .flatMap(([t, x]) => (isLocked(x) ? [[t, x.locked]] : []))
        return (
          <>
            {!isLocked(w) && (
              <Card>
                <b>{weekend ? 'Weekends cost you most' : `${DAYS[best]} costs you most`}</b>
                <Columns currency={c} label="Usual cost per weekday" items={w.average.map((cents, i) => ({ name: DAYS[i]!.slice(0, 3), cents, on: weekend ? i === 4 || i === 5 : i === best }))} />
                <small>{w.weekendShare}% of a usual week goes out on Friday and Saturday</small>
              </Card>
            )}
            {habit && <Insight title="Small things add up" tone="soft" ids={habit.ids}>{habit.kind === 'category' ? name(habit.key) : habit.label}: {times(habit.times)}, {money(habit.cents)} in {s.days} days.</Insight>}
            {!isLocked(imp) && imp.count > 0 && <Insight title="Impulse buys" ids={imp.ids}>{times(imp.count)}, {money(imp.cents)} in total{imp.night.count > 0 ? `. ${imp.night.count} at night` : ''}.</Insight>}
            {good && <Insight title="Good news" tone="success" ids={good.ids}>{good.text}</Insight>}
            {next && <Insight title="Try this week" tone="accent">{ideaText(next, r)}</Insight>}
            {locks.length > 0 && (
              <Card tone={locks.length === 6 ? 'accent' : undefined}>
                <b>{locks.length === 6 ? 'Still getting to know you' : 'Still learning'}</b>
                <p>Pocket only shows a pattern when your own entries prove it.</p>
                {locks.map(([t, text]) => <div key={t} className="lock"><span>{t}</span><small>{text}</small></div>)}
              </Card>
            )}
            <LinkRow to="when" label="When you spend" detail="Days, hours and weeks" />
            <LinkRow to="where" label="Where it goes" detail="Categories, months and habits" />
            <LinkRow to="feel" label="Was it worth it?" detail="Loved, meh and regretted" />
            <LinkRow to="why" label="What sets it off" detail="Moods, exams and impulse" />
            <LinkRow to="forecast" label="Where you’re heading" detail="Forecast and “Can I afford this?”" />
            <LinkRow to="story" label="Your monthly story" detail="Save it as an image or PDF" />
          </>
        )
      }}
    </PatternScreen>
  )
}

export function WhenScreen() {
  return (
    <PatternScreen back="patterns" title={<>When you<br />spend</>}>
      {({ data, c, s, money }) => {
        const heat = heatMap(s), w = weekdays(s), weeks = weeksOfMonth(s), pay = afterMoney(data.entries, c, s)
        const most = isLocked(heat) ? 1 : Math.max(1, ...heat.cells.flat())
        const level = (n: number) => (n === 0 ? 0 : n * 3 <= most ? 1 : n * 3 <= most * 2 ? 2 : 3)
        return (
          <>
            <p className="note">{period(s)}, your own cost, without bills.</p>
            {isLocked(heat) ? <Waiting title="Your hours" text={heat.locked}><QuickTag data={data} s={s} field="time" /></Waiting> : (
              <>
                <Card>
                  <div className="heat" role="img" aria-label={`Money by time and weekday. Most: ${heat.top.map((m) => `${DAYS[m.day]} ${m.time} ${money(m.cents)}`).join(', ')}`}>
                    <span />{DAYS.map((d) => <small key={d}>{d[0]}</small>)}
                    {TIMES.map((t, row) => [<small key={t} className="heat-label">{cap(t)}</small>, ...heat.cells[row]!.map((n, i) => <i key={`${t}${i}`} data-level={level(n)} />)])}
                  </div>
                  <small>A stronger colour means more money</small>
                </Card>
                <Card tone="soft">
                  <b>Your most expensive moments</b>
                  {heat.top.map((m) => <button key={`${m.time}${m.day}`} type="button" className="row tap plain" onClick={() => see(`${DAYS[m.day]} ${m.time}`, m.ids)}><span>{DAYS[m.day]} {m.time}</span><span className="money">{money(m.cents)} ›</span></button>)}
                </Card>
                <QuickMore data={data} s={s} field="time" />
              </>
            )}
            {isLocked(w) ? <Waiting title="Your week" text={w.locked} /> : (
              <Card>
                <b>A usual week</b>
                <Columns currency={c} label="Usual cost per weekday" items={w.average.map((cents, i) => ({ name: DAYS[i]!.slice(0, 3), cents, on: cents === Math.max(...w.average) }))} />
              </Card>
            )}
            {isLocked(weeks) ? <Waiting title="Across the month" text={weeks.locked} /> : (
              <>
                <Card>
                  <b>Across the month</b>
                  <Columns currency={c} label="Cost per seven days" items={weeks.perWeek.map((cents, i) => ({ name: ['1st–7th', '8th–14th', '15th–21st', '22nd on'][i]!, cents, on: i === weeks.top }))} />
                </Card>
                <Insight title="Your most expensive week" ids={weeks.ids}>{['The first', 'The second', 'The third', 'The last'][weeks.top]} part of the month, about {money(weeks.perWeek[weeks.top]!)} a week.</Insight>
              </>
            )}
            {isLocked(pay) ? <Waiting title="After money arrives" text={pay.locked} /> : (
              <Insight title="After money arrives" tone={pay.after > pay.other ? 'accent' : 'success'} ids={pay.ids}>
                {money(pay.after)} a day in the first week, {money(pay.other)} a day otherwise.
                {pay.after * 5 > pay.other * 6 && ' Moving savings out the day money arrives could help.'}
              </Insight>
            )}
          </>
        )
      }}
    </PatternScreen>
  )
}
function QuickMore(p: { data: BackupData; s: Scope; field: 'time' | 'mood' | 'worth' | 'how' }) {
  const [open, setOpen] = useState(false)
  const left = p.s.all.filter((e) => !e[p.field] && e.date >= addDays(p.s.to, -13)).length
  if (!left) return null
  return (
    <Card>
      <button type="button" className="more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : `Add this to ${left} recent ${left === 1 ? 'purchase' : 'purchases'}`}</button>
      {open && <QuickTag {...p} />}
    </Card>
  )
}

export const MonthNav = ({ month, setMonth, first, last }: { month: string; setMonth: (m: string) => void; first: string; last: string }) => {
  const move = (n: number) => setMonth(addMonths(`${month}-01`, n).slice(0, 7))
  return (
    <div className="row month-nav">
      {month > first ? <button type="button" className="more" onClick={() => move(-1)}>‹ {monthName(addMonths(`${month}-01`, -1).slice(0, 7))}</button> : <span />}
      {month < last ? <button type="button" className="more" onClick={() => move(1)}>{monthName(addMonths(`${month}-01`, 1).slice(0, 7))} ›</button> : <span />}
    </div>
  )
}

export function WhereScreen() {
  const today = useToday()
  const [month, setMonth] = useState(today.slice(0, 7))
  return (
    <PatternScreen back="patterns" title={<>Where it<br />goes</>}>
      {({ data, c, s, setup, name, money }) => {
        const rows = byCategory(data.entries, c, `${month}-01`, monthEnd(month))
        const change = compareMonths(data.entries, c, month, today, setup.setupDate), months = trend(data.entries, c, month, setup), year = habits(s)
        return (
          <>
            <MonthNav month={month} setMonth={setMonth} first={setup.setupDate.slice(0, 7)} last={today.slice(0, 7)} />
            <Card>
              <Row label={<b>{monthName(month)}</b>} value={<b>{money(monthOut(data.entries, c, month, setup))}</b>} />
              {rows.map((x) => <BarRow key={x.category ?? 'none'} label={name(x.category)} value={money(x.cents)} part={x.cents} whole={rows[0]!.cents} ids={x.ids} title={`${name(x.category)} in ${monthName(month)}`} />)}
              {rows.length === 0 && <p>Nothing here in {monthName(month)}.</p>}
              {rows.length > 0 && <small>Your own cost, bills and trips included. Tap one to see its entries.</small>}
            </Card>
            {isLocked(change) ? <Waiting title="Month against month" text={change.locked} /> : (
              <Card>
                <b>Compared with {monthName(change.previous)}</b>
                {change.sameDays && <small>The same days of both months</small>}
                {change.changes.length === 0 && <p>Exactly the same.</p>}
                {change.changes.slice(0, 5).map((x) => <button key={x.category ?? 'none'} type="button" className="row tap plain" onClick={() => see(`${name(x.category)}, two months`, x.ids)}><span>{name(x.category)}</span><span className="money">{x.diff > 0 ? 'up' : 'down'} {money(Math.abs(x.diff))} ›</span></button>)}
              </Card>
            )}
            {isLocked(months) ? <Waiting title="Your last months" text={months.locked} /> : (
              <Card>
                <b>Your last {months.length} months</b>
                <Columns currency={c} label="Cost per month" items={months.map((m) => ({ name: monthName(m.month).slice(0, 3), cents: m.cents, on: m.month === month }))} />
                {(month === today.slice(0, 7) && today < monthEnd(month)) && <small>{monthName(month)} is not over yet</small>}
                {months[0]!.month === setup.setupDate.slice(0, 7) && !setup.setupDate.endsWith('-01') && <small>You started Pocket on {dayInText(setup.setupDate, today)}, so {monthName(months[0]!.month)} may miss some spending</small>}
              </Card>
            )}
            {isLocked(year) ? <Waiting title="A year of your habits" text={year.locked} /> : (
              <Card tone="accent">
                <b>A year of your habits</b>
                {year.length === 0 && <p>Nothing you buy again and again yet.</p>}
                {year.map((h) => <button key={h.kind + h.key} type="button" className="row tap plain" onClick={() => see(h.kind === 'category' ? name(h.key) : h.label, h.ids)}><span>{h.kind === 'category' ? name(h.key) : h.label}<small className="block">{times(h.times)} in {s.days} days</small></span><span className="money">{money(h.yearly)} ›</span></button>)}
                {year.length > 0 && <small>If you keep going like the last {s.days} days</small>}
              </Card>
            )}
          </>
        )
      }}
    </PatternScreen>
  )
}

export function FeelScreen() {
  return (
    <PatternScreen back="patterns" title={<>Was it<br />worth it?</>}>
      {({ data, s, name, money }) => {
        const f = feel(s), parts = needWantTreat(s), imp = impulse(s)
        return (
          <>
            <p className="note">{period(s)}, without bills.</p>
            {isLocked(f) ? <Waiting title="Worth it, meh or regret" text={f.locked}><QuickTag data={data} s={s} field="worth" /></Waiting> : (
              <>
                <Card>{['Worth it', 'Meh', 'Regret'].map((t, i) => <BarRow key={t} label={t} value={`${f.shares[i]}%`} part={f.shares[i]!} whole={100} ids={f.idsBy[i]} />)}</Card>
                {f.loved.length > 0 && <Card tone="success"><b>Loved</b>{f.loved.map((r) => <button key={r.category ?? 'none'} type="button" className="row tap plain" onClick={() => see(`Loved: ${name(r.category)}`, r.ids)}><span>{name(r.category)}</span><span>{r.share}% worth it ›</span></button>)}</Card>}
                {f.regretted.length > 0 && <Card tone="danger"><b>Often regretted</b>{f.regretted.map((r) => <button key={r.category ?? 'none'} type="button" className="row tap plain" onClick={() => see(`Regretted: ${name(r.category)}`, r.ids)}><span>{name(r.category)}</span><span>{r.count} of {r.of} ›</span></button>)}</Card>}
                <Card><b>What this means</b><p>{f.regretCents > 0 ? `What you regretted cost ${money(f.regretCents)} in ${s.days} days. Keep what you love, and wait a day with the rest.` : 'No regrets so far. Keep what you love.'}</p></Card>
                <QuickMore data={data} s={s} field="worth" />
              </>
            )}
            {isLocked(parts) ? <Waiting title="Need, want and treat" text={parts.locked} /> : <Card><b>Need, want and treat</b>{parts.map((p) => <BarRow key={p.label} label={p.label} value={`${p.share}% · ${money(p.cents)}`} part={p.share} whole={100} ids={p.ids} />)}</Card>}
            {isLocked(imp) ? <Waiting title="Impulse" text={imp.locked}><QuickTag data={data} s={s} field="how" /></Waiting> : <Insight title="Impulse" ids={imp.ids}>{imp.share}% of the money you marked was impulse: {money(imp.cents)}.</Insight>}
          </>
        )
      }}
    </PatternScreen>
  )
}

export function WhyScreen() {
  return (
    <PatternScreen back="patterns" title={<>What sets<br />it off</>}>
      {({ data, s, name, money }) => {
        const m = moods(s), exam = examEffect(s, data.examWeeks), imp = impulse(s)
        const most = isLocked(m) ? 1 : Math.max(1, ...m.map((x) => x.average))
        return (
          <>
            <p className="note">{period(s)}, your own cost, without bills.</p>
            {isLocked(m) ? <Waiting title="Your moods" text={m.locked}><QuickTag data={data} s={s} field="mood" /></Waiting> : (
              <>
                <Card>
                  <b>Average purchase when</b>
                  {m.map((x) => <BarRow key={x.mood ?? 'none'} label={x.mood ? cap(x.mood) : 'No mood marked'} value={money(x.average)} part={x.average} whole={most} ids={x.ids} />)}
                  <small>Shows moods with at least 3 purchases</small>
                </Card>
                <QuickMore data={data} s={s} field="mood" />
              </>
            )}
            {isLocked(exam) ? <Waiting title="Exam weeks" text={exam.locked} /> : (
              <Insight title="Exam weeks" tone="accent" ids={exam.ids}>
                {money(exam.exam)} a day during exams, {money(exam.other)} a day otherwise.
                {exam.category && ` ${name(exam.category.category)} goes from ${money(exam.category.other)} to ${money(exam.category.exam)} a week.`}
              </Insight>
            )}
            <ExamWeeks data={data} />
            {!isLocked(imp) && imp.night.count > 0 && <Insight title="At night" tone="soft" ids={imp.night.ids}>{imp.night.count} impulse {imp.night.count === 1 ? 'buy' : 'buys'}, {money(imp.night.cents)} in total.</Insight>}
            {isLocked(imp) && <Waiting title="Impulse" text={imp.locked}><QuickTag data={data} s={s} field="how" /></Waiting>}
          </>
        )
      }}
    </PatternScreen>
  )
}
function ExamWeeks({ data }: { data: BackupData }) {
  const today = useToday()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const ok = isDay(from) && isDay(to) && from <= to
  const add = async () => {
    const w = { id: crypto.randomUUID(), name: name.trim(), from, to }
    if (await run('Exam dates saved.', async () => { await db.examWeeks.add(w); return () => db.examWeeks.delete(w.id) })) { setOpen(false); setName(''); setFrom(''); setTo('') }
  }
  return (
    <Card>
      <b>Your exam dates</b>
      {[...data.examWeeks].sort((a, b) => b.from.localeCompare(a.from)).map((w) => (
        <div key={w.id} className="row tap">
          <span>{w.name || 'Exams'}<small className="block">{formatDay(w.from, today)} to {formatDay(w.to, today)}</small></span>
          <Chip onClick={() => void run('Removed.', async () => { await db.examWeeks.delete(w.id); return async () => { await db.examWeeks.put(w) } })}>Remove</Chip>
        </div>
      ))}
      {open ? (
        <>
          <TextField label="Name (optional)" value={name} onChange={setName} placeholder="Finals" />
          <TextField label="First day" type="date" value={from} max={to || undefined} onChange={setFrom} />
          <TextField label="Last day" type="date" value={to} min={from || undefined} onChange={setTo} />
          <Button quiet disabled={!ok} onClick={() => void add()}>Save dates</Button>
        </>
      ) : <Button quiet onClick={() => setOpen(true)}>Add exam dates</Button>}
    </Card>
  )
}

function ForecastChart({ f, budget, today, money }: { f: Forecast; budget: number; today: string; money: (n: number) => string }) {
  const [W, H] = [320, 130]
  const month = today.slice(0, 7), days = Number(monthEnd(month).slice(8))
  const top = Math.max(1, budget, f.estimate, ...f.soFar) * 1.08
  const x = (i: number) => 2 + ((W - 4) * i) / Math.max(1, days - 1), y = (n: number) => H - 3 - ((H - 6) * n) / top
  const last = f.soFar.length - 1
  return (
    <>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${money(f.soFar[last]!)} so far, about ${money(f.estimate)} by the end of ${monthName(month)}${budget > 0 ? `, budget ${money(budget)}` : ''}`}>
        {budget > 0 && <line x1="0" x2={W} y1={y(budget)} y2={y(budget)} strokeDasharray="7 6" strokeWidth="1.5" opacity=".6" />}
        <polyline points={f.soFar.map((n, i) => `${x(i)},${y(n)}`).join(' ')} strokeWidth="3.5" />
        {last < days - 1 && <line x1={x(last)} y1={y(f.soFar[last]!)} x2={x(days - 1)} y2={y(f.estimate)} strokeWidth="3.5" strokeDasharray="1 7" />}
      </svg>
      <div className="row"><small>1 {monthName(month).slice(0, 3)}</small><small>{days} {monthName(month).slice(0, 3)}</small></div>
      <small>Line: so far. Dots: your usual pace{budget > 0 ? '. Dashes: your budget' : ''}.</small>
    </>
  )
}
export function ForecastScreen() {
  return (
    <PatternScreen back="patterns" title={<>Where you’re<br />heading</>}>
      {({ data, c, today, setup, name, money }) => {
        const month = today.slice(0, 7), budget = budgetFor(data.budgets, c, month), upcoming = upcomingCents(data.recurring, c, today)
        const f = forecast(data.entries, c, today, budget, upcoming, setup)
        const limits = limitForecast(data.entries, c, today, setup.setupDate, data.limits.filter((l) => l.currency === c))
        const b = balances(data.accounts, data.entries)
        const end = `${Number(monthEnd(month).slice(8))} ${monthName(month)}`
        return (
          <>
            {isLocked(f) ? <Waiting title="The end of the month" text={f.locked} /> : (
              <>
                <Card tone={budget > 0 && f.left < 0 ? 'soft' : 'success'}>
                  <small>If you keep this pace</small>
                  <b className="t-display money">{budget > 0 ? money(Math.abs(f.left)) : money(f.estimate)}</b>
                  <small>{budget > 0 ? (f.left >= 0 ? 'left' : 'over your budget') : 'spent'} on {end}</small>
                </Card>
                <Card><b>This month{budget > 0 && ' against your budget'}</b><ForecastChart f={f} budget={budget} today={today} money={money} /></Card>
                <Insight title="How Pocket works this out" ids={f.ids}>Spent so far, plus {money(f.pace)} a day (your last {f.paceDays} days){upcoming > 0 ? `, plus ${money(upcoming)} of bills to come` : ''}. It’s an estimate.</Insight>
              </>
            )}
            {limits.map((l) => (
              <Insight key={l.category} title={name(l.category)} tone="accent" ids={l.ids}>
                {l.over ? `${money(l.spent - l.limit)} over its ${money(l.limit)} limit.` : `Reaches its ${money(l.limit)} limit in about ${l.days} ${l.days === 1 ? 'day' : 'days'}.`}
              </Insight>
            ))}
            {data.limits.every((l) => l.currency !== c) && <LinkRow to="budget" label="Set a category limit" detail="Pocket can then warn you before you reach it" />}
            <AffordCard key={`a${c}`} c={c} answer={(price) => canAfford(price, spendingOf(c, b), budget, monthSpent(data.entries, c, month, setup), upcoming, today)} money={money} end={end} />
            <SavingsCard key={`s${c}`} c={c} balance={b[accountId(c, 'saving')]} today={today} money={money} />
          </>
        )
      }}
    </PatternScreen>
  )
}
function AffordCard({ c, answer, money, end }: { c: Currency; answer: (price: number) => ReturnType<typeof canAfford>; money: (n: number) => string; end: string }) {
  const [text, setText] = useState('')
  const price = parseMoney(text)
  const a = price !== null && price > 0 ? answer(price) : null
  return (
    <Card>
      <b>Can I afford this?</b>
      <MoneyField label="What does it cost?" currency={c} value={text} onChange={setText} />
      {a && (
        <p role="status" className="answer">
          {a.answer === 'yes' ? `Yes. After it you’d have ${money(a.perDay)} a day until ${end}, bills included.`
            : a.answer === 'over' ? `You have the money, but it would put this month ${money(a.by)} over your budget.`
              : a.answer === 'balance' ? `Not from Spending: it holds ${money(a.holds)}.` : `Yes, Spending would still hold ${money(a.after)}. Set a budget for a better answer.`}
        </p>
      )}
    </Card>
  )
}
function SavingsCard({ c, balance, today, money }: { c: Currency; balance: number; today: string; money: (n: number) => string }) {
  const [text, setText] = useState('')
  const [date, setDate] = useState(() => addMonths(today, 6))
  const each = parseMoney(text)
  const r = each !== null && each > 0 && isDay(date) && date > today ? savingsBy(balance, each, today, date) : null
  return (
    <Card>
      <b>Savings by a date</b>
      <MoneyField label="How much each month?" currency={c} value={text} onChange={setText} />
      <TextField label="Until" type="date" value={date} min={addDays(today, 1)} onChange={setDate} />
      {r && <p role="status" className="answer">{r.times === 0 ? 'That’s less than a month away, so nothing would be added yet.' : `${money(r.total)}: the ${money(balance)} in Saving now, plus ${r.times} × ${money(each!)}.`}</p>}
    </Card>
  )
}

const drawStory = (key: string) => storyDrawing(JSON.parse(key))
export function StoryScreen() {
  const today = useToday()
  const [month, setMonth] = useState(today.slice(0, 7))
  return (
    <PatternScreen back="patterns" title={<>Your {monthName(month)}<br />story</>}>
      {(r) => <StoryBody key={`${month}${r.c}`} r={r} month={month} nav={<MonthNav month={month} setMonth={setMonth} first={r.setup.setupDate.slice(0, 7)} last={today.slice(0, 7)} />} />}
    </PatternScreen>
  )
}
function StoryBody({ r, month, nav }: { r: Ready; month: string; nav: ReactNode }) {
  const { data, c, today, setup, name, money } = r
  const [kind, setKind] = useState<'image' | 'pdf'>('image')
  const t = story(data.entries, c, month, today, data.quietDays.map((q) => q.id), setup)
  const enough = t.buys >= 10
  const before = monthName(addMonths(`${month}-01`, -1).slice(0, 7))
  const unused = data.recurring.filter((x) => x.subscription && x.active && x.unused && currencyOf(x.account) === c)
  // The idea looks at the days up to the end of the month in the story.
  const next = idea(scope(data.entries, c, monthEnd(month) < today ? monthEnd(month) : today, setup.setupDate))
  const skipped = skippedCents(data.wishes, c, month)
  const wins: [string, string[]][] = [
    ...(skipped ? [[`Skipped ${money(skipped)} from your wish list`, []] as [string, string[]]] : []),
    ...(t.noSpendDays ? [[`${t.noSpendDays} no-spend ${t.noSpendDays === 1 ? 'day' : 'days'}`, []] as [string, string[]]] : []),
    ...(enough && t.down ? [[`${name(t.down.category)} down ${money(-t.down.diff)} from ${before}`, t.down.ids] as [string, string[]]] : []),
    ...(!t.soFar && t.in > 0 && t.kept > 0 ? [[`You kept ${money(t.kept)}`, []] as [string, string[]]] : []),
  ]
  const leaks: [string, string[]][] = [
    ...(enough && t.often ? [[`${name(t.often.category)}: ${times(t.often.times)}, ${money(t.often.cents)}`, t.often.ids] as [string, string[]]] : []),
    ...(enough && t.up ? [[`${name(t.up.category)} up ${money(t.up.diff)} from ${before}`, t.up.ids] as [string, string[]]] : []),
    ...(t.regrets.count ? [[`Regretted: ${money(t.regrets.cents)}`, t.regrets.ids] as [string, string[]]] : []),
    ...unused.map((x): [string, string[]] => [`${x.note}, which you don’t use: ${money(yearlyCents(x))} a year`, []]),
  ]
  const records: [string, string, string[]][] = enough ? [
    ...(t.biggestDay ? [[`Biggest day (${formatDay(t.biggestDay.day, '').replace(/ \d{4}$/, '')})`, money(t.biggestDay.cents), t.biggestDay.ids] as [string, string, string[]]] : []),
    ...(t.biggestBuy ? [[`Biggest purchase (${t.biggestBuy.note || 'No name'})`, money(byCategory([t.biggestBuy], c, t.biggestBuy.date, t.biggestBuy.date)[0]?.cents ?? 0), [t.biggestBuy.id]] as [string, string, string[]]] : []),
    ...(t.longestRun ? [['Longest no-spend run', `${t.longestRun} ${t.longestRun === 1 ? 'day' : 'days'}`, []] as [string, string, string[]]] : []),
  ] : []
  const tip = next ? ideaText(next, r) : null
  const doc: StoryDoc = {
    title: `My ${monthName(month)} ${month.slice(0, 4)}`, meta: `${c === 'EUR' ? 'Euros' : 'Dollars'}${t.soFar ? ` · up to ${formatDay(today, '').replace(/ \d{4}$/, '')}` : ''}`,
    parts: [
      { title: 'Money', rows: [['In', money(t.in)], ['Out', money(t.out)], ['Kept', money(t.kept)]] as [string, string][] },
      { title: 'Wins', rows: wins.map(([x]): [string] => [x]) }, { title: 'Leaks', rows: leaks.map(([x]): [string] => [x]) },
      { title: 'Records', rows: records.map(([a, b]): [string, string] => [a, b]) }, { title: 'One idea', rows: tip ? [[tip] as [string]] : [] },
    ].filter((p) => p.rows.length > 0),
  }
  const { ready, failed } = useFiles(JSON.stringify(doc), `story-${month}`, drawStory)
  const save = async () => {
    try { if ((await shareFile(ready![kind])) === 'downloaded') toast('Saved as a file.') } catch { toast('Sharing didn’t work. Please try again.') }
  }
  const line = ([text, ids]: [string, string[]]) => ids.length
    ? <button key={text} type="button" className="row tap plain" onClick={() => see(text, ids)}><span>{text}</span><span aria-hidden="true">›</span></button> : <p key={text}>{text}</p>
  return (
    <>
      {nav}
      <Card tone="accent">
        <button type="button" className="row tap plain" disabled={!t.inIds.length} onClick={() => see(`Money in, ${monthName(month)}`, t.inIds)}><span>Money in</span><span className="money">{money(t.in)}</span></button>
        <button type="button" className="row tap plain" disabled={!t.outIds.length} onClick={() => see(`Money out, ${monthName(month)}`, t.outIds)}><span>Money out</span><span className="money">{money(t.out)}</span></button>
        <Row label={<b>Kept{t.soFar && ' so far'}</b>} value={<b>{money(t.kept)}</b>} />
        <small>Out is your own cost, bills and trips included.</small>
      </Card>
      {!enough && <Waiting title="The rest of the story" text={`Needs ${10 - t.buys} more ${10 - t.buys === 1 ? 'purchase' : 'purchases'} in ${monthName(month)}.`} />}
      {wins.length > 0 && <Card tone="success"><b>Wins</b>{wins.map(line)}</Card>}
      {leaks.length > 0 && <Card tone="soft"><b>Leaks</b>{leaks.map(line)}</Card>}
      {records.length > 0 && <Card><b>Records</b>{records.map(([a, b, ids]) => ids.length ? <button key={a} type="button" className="row tap plain" onClick={() => see(a, ids)}><span>{a}</span><span className="money">{b} ›</span></button> : <Row key={a} label={a} value={b} />)}</Card>}
      {tip && <Insight title="One idea" tone="accent">{tip}</Insight>}
      <Card>
        <b>Save the story</b>
        <Segments label="Save as" value={kind} onChange={setKind} options={[['image', 'Image'], ['pdf', 'PDF']]} />
        {failed && <small role="alert">The file could not be made.</small>}
        <Button disabled={!ready} onClick={() => void save()}>Save story</Button>
      </Card>
    </>
  )
}
