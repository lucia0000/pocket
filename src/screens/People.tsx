import { useEffect, useState } from 'react'
import { changeBill, makeBill, removeBill, saveIou, settle } from '../actions'
import type { BackupData } from '../backup'
import { billFiles } from '../billFile'
import { db } from '../db'
import { accountId, ACCOUNT_LABEL, currencyOf, type AccountId, type Entry } from '../domain/accounts'
import type { Category } from '../domain/categories'
import { dayInText, formatDay, isDay, monthName } from '../domain/dates'
import { CURRENCIES, formatMoney, parseMoney, type Currency } from '../domain/money'
import {
  billDoc, billName, billText, carryable, ious, momList, momOwes, openCents, owed, people, personKey, reminderText, settledCents, viewBill, viewBills,
  type BillView, type Iou, type NewSettlement, type Person,
} from '../domain/people'
import { plainAmount } from '../domain/purchase'
import { useData, useToday } from '../hooks'
import { shareFile, shareText } from '../platform'
import { run, toast } from '../toast'
import { Button, Card, Chip, Choice, CurrencyToggle, go, goBack, LinkRow, MoneyField, Row, Screen, Segments, SelectField, Tag, TextField, useCurrency } from '../ui'
import { categoryChoices, NEED } from './PurchaseFields'

/** "€12.00 and $3.00", or null when there is nothing. */
const both = (f: (c: Currency) => number) => CURRENCIES.filter((c) => f(c) > 0).map((c) => formatMoney(f(c), c)).join(' and ') || null

type Side = 'mom' | 'friends'
let lastSide: Side = 'mom'
export function People({ param }: { param: string }) {
  const data = useData()
  const [side, setSide] = useState<Side>(param === 'mom' || param === 'friends' ? param : lastSide)
  lastSide = side
  return (
    <Screen section="people" title={side === 'mom' ? <>Mom’s<br />list</> : <>Who owes<br />who</>}>
      <Segments label="People" value={side} onChange={setSide} options={[['mom', 'Mom'], ['friends', 'Friends']]} />
      {data && (side === 'mom' ? <MomSide data={data} /> : <FriendsSide data={data} />)}
    </Screen>
  )
}

const statusTone = (v: BillView) => (v.status === 'Paid' ? 'worth' : v.status === 'Partly paid' || v.status === 'Sent' ? 'mom' : undefined)

function MomSide({ data }: { data: BackupData }) {
  const today = useToday()
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const list = momList(data.entries, data.bills)
  const views = viewBills(data.bills, data.entries)
  const carry = carryable(views)
  const toggle = (id: string) => { const next = new Set(off); if (!next.delete(id)) next.add(id); setOff(next) }
  const chosen = list.filter((e) => !off.has(e.id))
  const carried = carry.filter((v) => !off.has(v.bill.id))
  const total = (c: Currency) =>
    chosen.reduce((s, e) => (currencyOf(e.account!) === c ? s + e.payback!.cents : s), 0) + carried.reduce((s, v) => s + v.open[c], 0)
  const all = both((c) => momOwes(data.entries, data.bills, c))
  const make = async () => {
    const newest = views[0]?.bill
    const bill = {
      id: crypto.randomUUID(), month: (chosen[chosen.length - 1]?.date ?? today).slice(0, 7), createdOn: today, createdAt: Date.now(), sentOn: null,
      from: newest?.from ?? '', thanks: newest?.thanks ?? 'Thank you, Mom!', carriedTo: null,
    }
    if (await run('Bill made.', () => makeBill(db, bill, chosen.map((e) => e.id), carried.map((v) => v.bill.id)))) go('bill', bill.id)
  }
  return (
    <>
      <Card tone="accent"><small>Mom owes you</small><b className="t-figure money">{all ?? 'Nothing right now'}</b></Card>
      {list.length === 0 && (
        <Card><b>Nothing waiting for a bill</b><p>When you add a purchase, tap “Mom owes” and it lands here.</p><Button quiet onClick={() => go('add')}>Add a purchase</Button></Card>
      )}
      {CURRENCIES.map((c) => {
        const mine = list.filter((e) => currencyOf(e.account!) === c)
        const older = carry.filter((v) => v.open[c] > 0)
        // Leftovers alone don't need a new bill: Mom can still pay the old one.
        if (!mine.length && !(older.length && list.length)) return null
        return (
          <Card key={c}>
            <b>{c === 'EUR' ? 'In euros' : 'In dollars'}</b>
            {mine.map((e) => (
              <div key={e.id} className="tick-row">
                <Tick on={!off.has(e.id)} onClick={() => toggle(e.id)} label={e.note || 'No name'} value={formatMoney(e.payback!.cents, c)}
                  detail={[formatDay(e.date, today), data.categories.find((x) => x.id === e.category)?.name, e.payback!.cents !== e.amountCents && `of ${formatMoney(e.amountCents!, c)}`].filter(Boolean).join(' · ')} />
                <a className="more-link" href={`#/entry/${encodeURIComponent(e.id)}`} aria-label={`Change ${e.note || 'this purchase'}`}>›</a>
              </div>
            ))}
            {older.map((v) => (
              <Tick key={v.bill.id} on={!off.has(v.bill.id)} onClick={() => toggle(v.bill.id)} label={`Left from the ${billName(v.bill)}`} value={formatMoney(v.open[c], c)} detail={`Made ${dayInText(v.bill.createdOn, today)} · moves to this bill`} />
            ))}
            <Row label={<b>Total to ask for</b>} value={<b>{formatMoney(total(c), c)}</b>} />
          </Card>
        )
      })}
      {list.length > 0 && <Button disabled={!chosen.length} onClick={() => void make()}>Make the bill</Button>}
      {views.length > 0 && <h2 className="t-section">Bills</h2>}
      {views.map((v) => <LinkRow key={v.bill.id} to="bill" param={v.bill.id} label={`${monthName(v.bill.month)} ${v.bill.month.slice(0, 4)}`} detail={`${v.status} · made ${dayInText(v.bill.createdOn, today)}`} value={both((c) => v.total[c]) ?? '€0.00'} />)}
    </>
  )
}
const Tick = (p: { on: boolean; onClick: () => void; label: string; detail: string; value: string }) => (
  <button type="button" role="checkbox" aria-checked={p.on} className="tick" onClick={p.onClick}>
    <i aria-hidden="true">{p.on ? '✓' : ''}</i><span>{p.label}<small>{p.detail}</small></span><span className="money">{p.value}</span>
  </button>
)

/** Pay all, pay a part, or give up on the rest. Used for bills and for friends. */
function SettleBox(p: {
  target: string; currency: Currency; open: number; person: string; label: string; owes: 'they' | 'me'; category?: string | null
}) {
  const today = useToday()
  const [mode, setMode] = useState<'closed' | 'part' | 'write-off'>('closed')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [from, setFrom] = useState<AccountId>(accountId(p.currency, 'spending'))
  const money = formatMoney(p.open, p.currency)
  const they = p.owes === 'they'
  const typed = parseMoney(amount)
  const problem = typed === null || typed <= 0 ? 'Type an amount above zero' : typed > p.open ? `Only ${money} is open. Add anything extra as money coming in`
    : !isDay(date) || date > today ? 'Choose a date up to today' : null
  const save = async (type: NewSettlement['type'], cents: number, day: string, text: string) => {
    let refused = false
    await run(text, async () => {
      const undo = await settle(db, [{ type, target: p.target, currency: p.currency, cents, person: p.person, label: p.label, date: day, account: from, category: p.category }])
      refused = undo === null
      return undo ?? undefined
    })
    if (refused) toast('That was already saved.')
    else { setMode('closed'); setAmount('') }
  }
  const type = they ? 'payback' : 'repayment'
  const done = (cents: number) => (they ? `${formatMoney(cents, p.currency)} added to Saving.` : `${formatMoney(cents, p.currency)} paid.`)
  return (
    <div className="stack">
      <Button onClick={() => void save(type, p.open, today, done(p.open))}>{they ? `${p.person} paid ${money}` : `I paid ${money}`}</Button>
      <div className="chips">
        <Chip on={mode === 'part'} onClick={() => setMode(mode === 'part' ? 'closed' : 'part')}>{they ? 'Part or another day' : 'Part, or from Saving'}</Chip>
        {they && <Chip on={mode === 'write-off'} onClick={() => setMode(mode === 'write-off' ? 'closed' : 'write-off')}>Won’t be paid</Chip>}
      </div>
      {mode === 'part' && (
        <>
          <MoneyField label={they ? 'How much arrived?' : 'How much did you pay?'} currency={p.currency} value={amount} onChange={setAmount} />
          <TextField label="When" type="date" value={date} max={today} onChange={setDate} />
          {!they && <SelectField label="Paid from" value={from} onChange={(v) => setFrom(v as AccountId)} options={(['spending', 'saving'] as const).map((k) => [accountId(p.currency, k), ACCOUNT_LABEL[accountId(p.currency, k)]])} />}
          {amount !== '' && problem && <small role="alert">{problem}.</small>}
          <Button quiet disabled={problem !== null} onClick={() => void save(type, typed!, date, done(typed!))}>Save payment</Button>
        </>
      )}
      {mode === 'write-off' && (
        <>
          <p>{money} becomes your own cost today and counts in this month’s budget. Your balances don’t change.</p>
          <Button quiet onClick={() => void save('write-off', p.open, today, `${money} is now your own cost.`)}>Yes, close it</Button>
        </>
      )}
    </div>
  )
}

const Payments = ({ entries, target, today }: { entries: Entry[]; target: string; today: string }) =>
  entries.filter((e) => e.settles === target).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).map((e) => (
    <a key={e.id} className="row tap" href={`#/entry/${encodeURIComponent(e.id)}`}>
      <small>{e.type === 'write-off' ? 'Written off' : 'Paid'} · {formatDay(e.date, today)}</small><small className="money">{formatMoney(e.amountCents!, currencyOf(e.account!))} ›</small>
    </a>
  ))

export function BillScreen({ id }: { id: string }) {
  const data = useData()
  const bill = data?.bills.find((b) => b.id === id)
  if (!data) return <Screen section="people" back="people" title="The bill">{null}</Screen>
  if (!bill) return <Screen section="people" back="people" title="The bill"><Card><p>This bill is no longer here.</p></Card></Screen>
  return <BillBody v={viewBill(bill, data.bills, data.entries)} data={data} />
}
function BillBody({ v, data }: { v: BillView; data: BackupData }) {
  const today = useToday()
  const { bill } = v
  const [kind, setKind] = useState<'image' | 'pdf' | 'text'>('image')
  const [files, setFiles] = useState<{ key: string; image: File; pdf: File } | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [from, setFrom] = useState(bill.from)
  const [thanks, setThanks] = useState(bill.thanks)
  const doc = billDoc(v)
  const key = JSON.stringify(doc)
  useEffect(() => {
    let live = true
    setFailed(false)
    const timer = setTimeout(() => {
      billFiles(JSON.parse(key), `bill-${bill.month}`).then((f) => { if (live) setFiles({ key, ...f }) }, () => { if (live) setFailed(true) })
    }, 150)
    return () => { live = false; clearTimeout(timer) }
  }, [key, bill.month])
  const ready = files?.key === key ? files : null
  const markSent = (text: string) => run(text, () => changeBill(db, bill.id, { sentOn: today }))
  const share = async () => {
    try {
      const result = kind === 'text' ? await shareText(billText(doc)) : await shareFile(ready![kind])
      if (result === 'cancelled') return
      if (result === 'shared') { if (!bill.sentOn) await markSent('Marked as sent.'); return }
      toast(result === 'copied' ? 'Copied. Paste it in a message.' : 'Saved as a file.')
    } catch { toast('Sharing didn’t work. Try another way to send it.') }
  }
  const putBack = async () => {
    if (await run('Everything is back on Mom’s list.', async () => (await removeBill(db, bill.id)) ?? undefined)) go('people', 'mom')
  }
  const later = data.bills.find((b) => b.id === bill.carriedTo)
  const touched = data.entries.some((e) => e.settles === bill.id)
  const over = both((c) => v.over[c])
  const sendFirst = v.status === 'Not sent'
  const sendCard = doc.groups.length > 0 && (
        <Card>
          <b>Send as</b>
          <Segments label="Send as" value={kind} onChange={setKind} options={[['image', 'Image'], ['pdf', 'PDF'], ['text', 'Text']]} />
          {failed && kind !== 'text' && <small role="alert">The {kind === 'pdf' ? 'PDF' : 'image'} could not be made. Text still works.</small>}
          <Button disabled={kind !== 'text' && !ready} onClick={() => void share()}>Share bill</Button>
          {!bill.sentOn && v.status === 'Not sent' && <Button quiet onClick={() => void markSent('Marked as sent.')}>I already sent it</Button>}
          {bill.sentOn && <small>Sent {dayInText(bill.sentOn, today)}</small>}
        </Card>
      )
  return (
    <Screen section="people" back="people" title="The bill">
      <Card>
        <div className="row"><b>{doc.title}</b><Tag tone={statusTone(v)}>{v.status}</Tag></div>
        <small>{doc.meta}</small>
        {doc.groups.map((g) => (
          <div key={g.currency} className="stack bill-part">
            {g.lines.map((l, i) => <Row key={i} label={l.label} value={formatMoney(l.cents, g.currency)} />)}
            <Row label={<b>Total</b>} value={<b className="t-figure">{formatMoney(g.total, g.currency)}</b>} />
            {g.received > 0 && <Row label="Already paid" value={formatMoney(g.received, g.currency)} />}
            {g.received > 0 && <Row label="Still open" value={formatMoney(g.open, g.currency)} />}
          </div>
        ))}
        {doc.groups.length === 0 && <p>There is nothing on this bill any more.</p>}
        {doc.thanks && <b>{doc.thanks}</b>}
        <button type="button" className="more" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Change name or thank-you'}</button>
        {editing && (
          <>
            <TextField label="Your name on the bill (optional)" value={from} onChange={(x) => { setFrom(x); void changeBill(db, bill.id, { from: x }) }} />
            <TextField label="Thank-you line" value={thanks} onChange={(x) => { setThanks(x); void changeBill(db, bill.id, { thanks: x }) }} />
          </>
        )}
      </Card>
      {later && <Card tone="soft"><p>What was left moved to the {billName(later)}.</p><Button quiet onClick={() => go('bill', later.id)}>Open that bill</Button></Card>}
      {over && <Card tone="soft"><p>Mom paid {over} more than this bill, because a purchase on it changed.</p></Card>}
      {sendFirst && sendCard}
      {CURRENCIES.filter((c) => v.open[c] > 0).map((c) => (
        <Card key={c} tone="soft">
          <b>Did Mom pay?</b>
          <small>It goes to {ACCOUNT_LABEL[accountId(c, 'saving')]} and never counts as income.</small>
          <SettleBox target={bill.id} currency={c} open={v.open[c]} person="Mom" label={billName(bill)} owes="they" />
        </Card>
      ))}
      {touched && <Card><b>Payments</b><Payments entries={data.entries} target={bill.id} today={today} /></Card>}
      {!sendFirst && sendCard}
      {!touched && !later && <Button quiet onClick={() => void putBack()}>Undo this bill</Button>}
    </Screen>
  )
}

function FriendsSide({ data }: { data: BackupData }) {
  const list = ious(data.entries)
  const all = people(list)
  return (
    <>
      {all.length === 0 && <Card tone="accent"><b>All square</b><p>Lent someone money, or did a friend pay for you? Keep track of it here.</p></Card>}
      {CURRENCIES.map((c) => {
        const they = owed(list, c, 'they'), me = owed(list, c, 'me')
        if (!they && !me) return null
        return (
          <Card key={c} tone="accent">
            <Row label="Owed to you" value={formatMoney(they, c)} />
            <Row label="You owe" value={formatMoney(me, c)} />
            <Row label={<b>Balance</b>} value={<b>{they > me ? '+' : ''}{formatMoney(they - me, c)}</b>} />
          </Card>
        )
      })}
      {all.map((p) => {
        const they = both((c) => owed(p.items, c, 'they')), me = both((c) => owed(p.items, c, 'me'))
        return <LinkRow key={p.key} to="friend" param={p.key} label={p.name} detail={[they && `Owes you ${they}`, me && `You owe ${me}`].filter(Boolean).join(' · ') || 'All settled'} />
      })}
      <Button onClick={() => go('iou', 'new')}>Add money lent or owed</Button>
      <p className="note">Bought something together? Add it as a purchase and tap “A friend owes”.</p>
    </>
  )
}

export function FriendScreen({ id }: { id: string }) {
  const data = useData()
  const person = data && people(ious(data.entries)).find((p) => p.key === id)
  if (!data) return <Screen section="people" back="people" title="">{null}</Screen>
  if (!person) return <Screen section="people" back="people" title="Friend"><Card><p>Nothing here any more.</p></Card></Screen>
  return <FriendBody person={person} data={data} />
}
const iouName = (i: Iou) => i.entry.note || (i.entry.type === 'loan' ? 'Money lent' : 'No name')
function FriendBody({ person, data }: { person: Person; data: BackupData }) {
  const today = useToday()
  const open = person.items.filter((i) => i.open > 0)
  const closed = person.items.filter((i) => i.open === 0).reverse()
  const theirs = open.filter((i) => i.owes === 'they')
  const remind = async () => {
    try { if ((await shareText(reminderText(person))) === 'copied') toast('Copied. Paste it in a message.') } catch { toast('Sharing didn’t work. Please try again.') }
  }
  const allPaid = async () => {
    let refused = false
    await run('Everything paid. Added to Saving.', async () => {
      const undo = await settle(db, theirs.map((i) => ({ type: 'payback', target: i.entry.id, currency: i.currency, cents: i.open, person: person.name, label: iouName(i), date: today })))
      refused = undo === null
      return undo ?? undefined
    })
    if (refused) toast('That was already saved.')
  }
  return (
    <Screen section="people" back="people" title={person.name}>
      {CURRENCIES.map((c) => {
        const net = owed(person.items, c, 'they') - owed(person.items, c, 'me')
        if (!open.some((i) => i.currency === c)) return null
        return <Card key={c} tone="accent"><small>{net > 0 ? `${person.name} owes you` : net < 0 ? 'You owe' : 'You’re even'}</small><b className="t-figure money">{formatMoney(Math.abs(net), c)}</b></Card>
      })}
      {theirs.length > 0 && <Button onClick={() => void remind()}>Remind {person.name}</Button>}
      {theirs.length > 1 && <Button quiet onClick={() => void allPaid()}>{person.name} paid everything</Button>}
      {open.length === 0 && <Card tone="success"><b>All settled</b></Card>}
      {open.map((i) => (
        <Card key={i.entry.id}>
          <a className="row tap" href={`#/entry/${encodeURIComponent(i.entry.id)}`}>
            <span><b>{iouName(i)}</b><small className="block">{i.owes === 'me' ? 'You owe' : 'Owes you'} · {formatDay(i.entry.date, today)}</small></span>
            <b className="money">{formatMoney(i.open, i.currency)} ›</b>
          </a>
          {i.open < i.cents && <small>{formatMoney(i.cents - i.open, i.currency)} of {formatMoney(i.cents, i.currency)} settled</small>}
          <SettleBox key={i.open} target={i.entry.id} currency={i.currency} open={i.open} person={person.name} label={iouName(i)} owes={i.owes} category={i.entry.category} />
          <Payments entries={data.entries} target={i.entry.id} today={today} />
        </Card>
      ))}
      <Button quiet onClick={() => go('iou', `new:${person.name}`)}>Add something with {person.name}</Button>
      {closed.length > 0 && (
        <Card>
          <b>Settled</b>
          {closed.map((i) => <a key={i.entry.id} className="row tap" href={`#/entry/${encodeURIComponent(i.entry.id)}`}><span>{iouName(i)}<small className="block">{formatDay(i.entry.date, today)}</small></span><span className="money">{formatMoney(i.cents, i.currency)} ›</span></a>)}
        </Card>
      )}
    </Screen>
  )
}

/** Names used before, so the same friend is not typed in two ways. */
export function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const data = useData()
  const names = data ? people(ious(data.entries)).map((p) => p.name).filter((x) => personKey(x) !== personKey(value)).slice(0, 5) : []
  return (
    <>
      <TextField label="Friend’s name" value={value} onChange={onChange} />
      {names.length > 0 && <div className="chips" role="group" aria-label="Names used before">{names.map((x) => <Chip key={x} onClick={() => onChange(x)}>{x}</Chip>)}</div>}
    </>
  )
}

export function NewIouScreen({ param }: { param: string }) {
  const data = useData()
  return (
    <Screen section="people" back="people" title={<>Lent or<br />owed</>}>
      {data && <IouForm data={data} person={param.startsWith('new:') ? param.slice(4) : ''} onSaved={(name) => go('friend', personKey(name))} />}
    </Screen>
  )
}
/** Money lent, or something a friend paid for me. Also used to change one. */
export function IouForm({ data, old, person = '', onSaved }: { data: BackupData; old?: Entry; person?: string; onSaved: (person: string) => void }) {
  const today = useToday()
  const [last, setLast] = useCurrency()
  const [type, setType] = useState<'loan' | 'debt'>(old?.type === 'debt' ? 'debt' : 'loan')
  const [name, setName] = useState(old?.person ?? person)
  const [amount, setAmount] = useState(old ? plainAmount(old.amountCents!) : '')
  const [note, setNote] = useState(old?.note ?? '')
  const [date, setDate] = useState(old?.date ?? today)
  const [account, setAccount] = useState<AccountId>(old?.account ?? accountId(last, 'spending'))
  const [category, setCategory] = useState<string | null>(old?.category ?? null)
  const [need, setNeed] = useState(old?.need ?? null)
  const [gone, setGone] = useState(old?.beforeStart ?? true)
  const [problem, setProblem] = useState<string | null>(null)
  const currency = currencyOf(account)
  const setupDate = data.settings[0]?.setupDate ?? today
  const early = type === 'loan' && isDay(date) && date < setupDate
  const paid = old ? settledCents(data.entries, old.id) : 0
  const save = async () => {
    const cents = parseMoney(amount)
    if (cents === null || cents <= 0) return setProblem('Type an amount above zero')
    if (!name.trim()) return setProblem('Type your friend’s name')
    if (!isDay(date) || date > today) return setProblem('Choose a date up to today')
    if (cents < paid) return setProblem(`${formatMoney(paid, currency)} is already settled, so it can’t be less`)
    const ok = await run(old ? 'Changes saved.' : type === 'loan' ? 'Loan saved. It isn’t spending.' : 'Saved. Your balance changes when you pay it.', () =>
      saveIou(db, { type, person: name, note, date, cents, account, category, need, beforeStart: early && gone }, old))
    if (ok) onSaved(name)
  }
  return (
    <>
      <Card>
        {!old && <Choice label="What happened?" value={type} onChange={(v) => { if (v) setType(v) }} options={[['loan', 'I lent money'], ['debt', 'A friend paid for me']]} />}
        <small>{type === 'loan' ? 'It leaves your account but isn’t spending.' : 'It counts as your spending that day. Your balance drops when you pay it back.'}</small>
        {paid === 0 && <CurrencyToggle value={currency} onChange={(c) => { setLast(c); setAccount(accountId(c, account.endsWith('saving') ? 'saving' : 'spending')) }} />}
        <NameField value={name} onChange={setName} />
        <MoneyField label="Amount" currency={currency} value={amount} onChange={setAmount} />
        <TextField label="What for?" value={note} onChange={setNote} placeholder={type === 'loan' ? 'Cash' : 'Taxi home'} />
        <TextField label="Date" type="date" value={date} max={today} onChange={setDate} />
        {type === 'loan' && <SelectField label="Paid from" value={account} onChange={(v) => setAccount(v as AccountId)} options={(['spending', 'saving'] as const).map((k) => [accountId(currency, k), ACCOUNT_LABEL[accountId(currency, k)]])} />}
        {early && <Choice label="This is from before you set up Pocket. Was it already gone from your starting balance?" value={gone ? 'yes' : 'no'} onChange={(v) => { if (v) setGone(v === 'yes') }} options={[['yes', 'Yes, already gone'], ['no', 'No, take it off now']]} />}
        {type === 'debt' && <Choice label="Category" options={categoryChoices(data.categories as Category[], category)} value={category} onChange={setCategory} />}
        {type === 'debt' && <Choice label="Need or want" options={NEED} value={need} onChange={setNeed} />}
      </Card>
      {problem && <p role="alert" className="note">{problem}.</p>}
      <Button onClick={() => void save()}>{old ? 'Save changes' : 'Save'}</Button>
    </>
  )
}

/** Change one payment or write-off. */
export function SettlementForm({ e, data }: { e: Entry; data: BackupData }) {
  const today = useToday()
  const [amount, setAmount] = useState(plainAmount(e.amountCents!))
  const [date, setDate] = useState(e.date)
  const c = currencyOf(e.account!)
  const most = openCents(e.settles!, c, data.entries, data.bills, true) + e.amountCents!
  const cents = parseMoney(amount)
  const problem = cents === null || cents <= 0 ? 'Type an amount above zero' : cents > most ? `The most it can be is ${formatMoney(most, c)}`
    : !isDay(date) || date > today ? 'Choose a date up to today' : null
  const save = async () => {
    const next = { ...e, amountCents: cents!, date, postings: e.postings.map((p) => ({ ...p, cents: p.cents < 0 ? -cents! : cents! })), updatedAt: Date.now() }
    if (await run('Changes saved.', async () => { await db.entries.put(next); return async () => { await db.entries.put(e) } })) goBack('entries')
  }
  return (
    <>
      <Card>
        <b>{e.note}</b>
        <small>{e.type === 'payback' ? `Went to ${ACCOUNT_LABEL[e.account!]}. It isn’t income.` : e.type === 'repayment' ? `Paid from ${ACCOUNT_LABEL[e.account!]}.` : 'Your own cost since this day. No balance moved.'}</small>
        <MoneyField label="Amount" currency={c} value={amount} onChange={setAmount} />
        <TextField label="Date" type="date" value={date} max={today} onChange={setDate} />
      </Card>
      {problem && <p role="alert" className="note">{problem}.</p>}
      <Button disabled={problem !== null} onClick={() => void save()}>Save changes</Button>
    </>
  )
}

export function OwedOnHome({ data, currency }: { data: BackupData; currency: Currency }) {
  const list = ious(data.entries)
  const mom = momOwes(data.entries, data.bills, currency), they = owed(list, currency, 'they'), me = owed(list, currency, 'me')
  if (!mom && !they && !me) return null
  return (
    <Card>
      {mom > 0 && <a className="row tap" href="#/people/mom"><span>Mom owes you</span><b className="money">{formatMoney(mom, currency)} ›</b></a>}
      {they > 0 && <a className="row tap" href="#/people/friends"><span>Friends owe you</span><b className="money">{formatMoney(they, currency)} ›</b></a>}
      {me > 0 && <a className="row tap" href="#/people/friends"><span>You owe friends</span><b className="money">{formatMoney(me, currency)} ›</b></a>}
    </Card>
  )
}
