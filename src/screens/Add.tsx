import { useMemo, useRef, useState } from 'react'
import { addEntries, buyWish } from '../actions'
import { db } from '../db'
import { accountId, ACCOUNT_LABEL, currencyOf, type Entry } from '../domain/accounts'
import type { Category } from '../domain/categories'
import { formatDay } from '../domain/dates'
import { buildMemory, readLines, type Line } from '../domain/lines'
import { formatMoney, parseMoney, type Currency } from '../domain/money'
import { plainAmount, draftFromShortcut, draftProblem, emptyDraft, entryFromDraft, type Draft } from '../domain/purchase'
import { useData, useToday } from '../hooks'
import { run } from '../toast'
import { Button, Card, Chip, CurrencyToggle, go, LinkRow, Screen, Segments, Tag, useCurrency, type Route } from '../ui'
import { costAside, costPaid, costRest } from '../domain/student'
import { tripOn } from '../domain/trips'
import type { BackupData } from '../backup'
import { PurchaseFields } from './PurchaseFields'

/** The chip shows the amount only when Mom owes part of the price. */
const momLabel = (d: Draft) => {
  const share = d.payback?.who === 'mom' ? parseMoney(d.payback.amount) : null
  return share !== null && share !== parseMoney(d.amount) ? `Mom owes ${formatMoney(share, currencyOf(d.account))}` : 'Mom owes'
}
const DRAFT_KEY = 'pocket-draft'

export function DraftTags({ d, categories, source, hideMom }: { d: Draft; categories: Category[]; source?: Line['source']; hideMom?: boolean }) {
  const currency = currencyOf(d.account)
  const share = d.payback ? parseMoney(d.payback.amount) : null
  return (
    <span className="chips tags">
      <Tag>{categories.find((c) => c.id === d.category)?.name ?? 'No category'}</Tag>
      {d.need && <Tag tone={d.need}>{d.need === 'need' ? 'Need' : 'Want'}</Tag>}
      {d.treat && <Tag tone="treat">Treat</Tag>}
      {d.payback && !(hideMom && d.payback.who === 'mom') && <Tag tone="mom">{d.payback.name || 'A friend'} owes{share !== null && share !== parseMoney(d.amount) ? ` ${formatMoney(share, currency)}` : ''}</Tag>}
      {d.account.endsWith('saving') && <Tag>From {ACCOUNT_LABEL[d.account]}</Tag>}
      {source === 'remembered' && <small>Remembered</small>}
      {source === 'guess' && <small>My guess</small>}
    </span>
  )
}

/** What a wish, a big cost or a gift fills in, and what happens once it is saved. */
interface Start { draft: Partial<Draft>; link?: Partial<Entry>; wish?: string; back: Route; open?: boolean; text?: string }
function startFrom(param: string, data: BackupData, c: Currency): Start | undefined {
  const wish = data.wishes.find((w) => param === `wish:${w.id}` && w.status === 'waiting' && w.currency === c)
  if (wish) return { draft: { amount: plainAmount(wish.cents), note: wish.name, category: wish.category, need: 'want', how: 'planned' }, wish: wish.id, back: 'wishes' }
  const cost = data.bigCosts.find((x) => param === `cost:${x.id}` && x.currency === c && !costPaid(x, data.entries))
  const aside = cost ? costAside(cost, data.entries) : 0
  if (cost)
    return {
      draft: { amount: plainAmount(cost.cents), note: cost.name, category: cost.category, how: 'planned', leaveOut: true, account: accountId(c, costRest(cost, data.entries) === 0 ? 'saving' : 'spending') },
      link: { bigCostId: cost.id }, back: 'costs', open: true, text: `Big costs stay out of your monthly budget. You can change that, and the account, below.${aside > 0 ? ` You set ${formatMoney(aside, c)} aside for this in Saving.${aside < cost.cents ? ' If you pay from Spending, you can move it back.' : ''}` : ''}`,
    }
  const gift = data.gifts.find((g) => param === `gift:${g.id}` && g.currency === c)
  return gift && { draft: { amount: plainAmount(gift.cents), note: gift.name, category: 'gifts', how: 'planned' }, link: { giftId: gift.id }, back: 'gifts' }
}

export function Add({ param }: { param: string }) {
  const data = useData()
  const today = useToday()
  const [currency, setCurrency] = useCurrency()
  const [mode, setMode] = useState<'several' | 'one'>(/^(wish|cost|gift):/.test(param) ? 'one' : 'several')
  if (!data) return <Screen section="add" title={<>Add several<br />at once</>}>{null}</Screen>
  const setupDate = data.settings[0]?.setupDate ?? today
  const start = startFrom(param, data, currency)
  return (
    <Screen section="add" title={mode === 'several' ? <>Add several<br />at once</> : <>Add one<br />purchase</>}>
      <CurrencyToggle value={currency} onChange={setCurrency} />
      <Segments label="How many" value={mode} onChange={setMode} options={[['several', 'Several'], ['one', 'Just one']]} />
      {data.shortcuts.length > 0 && (
        <div role="group" aria-label="One tap repeats">
          <span className="note">Tap to add it for today</span>
          <div className="chips">
            {data.shortcuts.map((s) => (
              <Chip key={s.id} onClick={() => void run(`${s.note} added.`, () =>
                addEntries(db, [entryFromDraft(draftFromShortcut(s, today), crypto.randomUUID(), Date.now())]))}>
                {s.note} {formatMoney(s.amountCents, currencyOf(s.account))}
              </Chip>
            ))}
          </div>
        </div>
      )}
      {mode === 'several'
        ? <Several {...{ data, today, currency, setupDate }} />
        : <One key={currency} start={start} {...{ categories: data.categories, today, currency, setupDate }} />}
      <LinkRow to="money-in" label="Money coming in" />
      <LinkRow to="transfer" label="Move money" detail="Between your own accounts" />
      <LinkRow to="repeats" label="Repeats" detail="One-tap shortcuts, rent and other monthly things" />
    </Screen>
  )
}

function One(p: { start?: Start; categories: Category[]; today: string; currency: Currency; setupDate: string }) {
  const [draft, setDraft] = useState((): Draft => ({ ...emptyDraft(p.currency, p.today), ...p.start?.draft }))
  const [tried, setTried] = useState(false)
  const busy = useRef(false)
  const problem = draftProblem(draft, p.today)
  const save = async () => {
    if (problem) return setTried(true)
    if (busy.current) return
    busy.current = true
    const e: Entry = { ...entryFromDraft(draft, crypto.randomUUID(), Date.now()), ...p.start?.link }
    if (await run('Saved.', () => (p.start?.wish ? buyWish(db, p.start.wish, e, p.today) : addEntries(db, [e])))) {
      if (p.start) go(p.start.back)
      setDraft(emptyDraft(p.currency, p.today))
      setTried(false)
    }
    busy.current = false
  }
  return (
    <>
      {p.start?.text && <Card tone="soft"><p>{p.start.text}</p></Card>}
      <Card><PurchaseFields open={p.start?.open} draft={draft} onChange={setDraft} categories={p.categories} today={p.today} setupDate={p.setupDate} /></Card>
      {tried && problem && <p role="alert" className="note">{problem}.</p>}
      <Button onClick={() => void save()}>Save purchase</Button>
    </>
  )
}

function Several(p: { data: NonNullable<ReturnType<typeof useData>>; today: string; currency: Currency; setupDate: string }) {
  const { data, today } = p
  const [text, setText] = useState(() => localStorage.getItem(DRAFT_KEY) ?? '')
  const [fixed, setFixed] = useState<Record<string, Draft>>({})
  const [openKey, setOpenKey] = useState<string | null>(null)
  const busy = useRef(false)
  const memory = useMemo(() => buildMemory(data.entries), [data.entries])
  const lines = useMemo(() => readLines(text, today, p.currency, data.categories, memory), [text, today, p.currency, data.categories, memory])
  const items = lines.map((l) => {
    const draft = fixed[l.key] ?? { ...l.draft, beforeStart: l.draft.date < p.setupDate }
    const corrected = l.key in fixed
    return { ...l, draft, corrected, problem: !l.readable && !corrected ? 'I can’t find an amount here' : draftProblem(draft, today) }
  })
  const problems = items.filter((i) => i.problem).length
  const change = (t: string) => { setText(t); localStorage.setItem(DRAFT_KEY, t) }

  const save = async () => {
    if (busy.current || problems || !items.length) return
    busy.current = true
    const now = Date.now()
    const list = items.map((i, n) => entryFromDraft(i.draft, crypto.randomUUID(), now + n))
    const saved = await run(list.length === 1 ? 'Saved 1 purchase.' : `Saved ${list.length} purchases.`, async () => {
      const undo = await addEntries(db, list)
      return async () => { await undo(); if (!localStorage.getItem(DRAFT_KEY)) change(text) }
    })
    if (saved) { change(''); setFixed({}); setOpenKey(null) }
    busy.current = false
  }
  return (
    <>
      <Card>
        <label htmlFor="lines"><small>Type or paste, one per line</small></label>
        <textarea id="lines" rows={Math.max(4, text.split('\n').length)} value={text} autoCapitalize="none" autoCorrect="off" spellCheck={false}
          placeholder={'4.50 matcha\n18.80 pharmacy mom\n12 dinner yesterday'} onChange={(e) => change(e.target.value)} />
      </Card>
      {items.length > 0 && <p className="note" role="status">{items.length} found{problems ? `, ${problems} to fix` : ''} · check and save</p>}
      {items.map((i) => {
        const open = openKey === i.key
        return (
          <Card key={i.key} tone={i.problem ? 'danger' : 'card'}>
            <button type="button" className="review" aria-expanded={open} onClick={() => setOpenKey(open ? null : i.key)}>
              <span className="row">
                <b>{i.draft.note || (i.readable ? 'No name' : i.text)}</b>
                <b className="money">{parseMoney(i.draft.amount) === null ? '' : formatMoney(parseMoney(i.draft.amount)!, currencyOf(i.draft.account))}</b>
              </span>
              <span className="row"><small>{i.draft.date ? formatDay(i.draft.date, today) : 'No date'}{i.draft.beforeStart ? ' · already in your starting balance' : ''}</small><small>{open ? 'Close' : 'Change'}</small></span>
              {i.problem ? <small>{i.problem}</small> : <DraftTags hideMom={!open} d={i.draft} categories={data.categories} source={i.corrected ? 'none' : i.source} />}
            </button>
            {!open && !i.problem && i.draft.payback?.who !== 'friend' && (
              <div className="chips">
                <Chip on={i.draft.payback?.who === 'mom'} tone="mom" onClick={() => setFixed({
                  ...fixed, [i.key]: { ...i.draft, payback: i.draft.payback ? null : { who: 'mom', name: 'Mom', amount: i.draft.amount } },
                })}>{momLabel(i.draft)}</Chip>
                <TripChip d={i.draft} data={data} onChange={(d) => setFixed({ ...fixed, [i.key]: d })} />
              </div>
            )}
            {open && <PurchaseFields draft={i.draft} categories={data.categories} today={today} setupDate={p.setupDate}
              onChange={(d) => setFixed({ ...fixed, [i.key]: d })} />}
          </Card>
        )
      })}
      <Button disabled={!items.length || problems > 0} onClick={() => void save()}>
        {items.length === 0 ? 'Save' : problems ? `Fix ${problems} first` : items.length === 1 ? 'Save it' : `Save all ${items.length}`}
      </Button>
    </>
  )
}

function TripChip({ d, data, onChange }: { d: Draft; data: BackupData; onChange: (d: Draft) => void }) {
  const t = data.trips.find((x) => x.id === d.tripId) ?? tripOn(data.trips, currencyOf(d.account), d.date)
  return t ? <Chip on={d.tripId === t.id} onClick={() => onChange({ ...d, tripId: d.tripId ? null : t.id, tripPart: null })}>{t.name} trip</Chip> : null
}
