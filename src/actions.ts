import type { PocketDb } from './db'
import { accountId, ACCOUNT_LABEL, balances, currencyOf, type AccountId, type Entry } from './domain/accounts'
import { addMonths, monthName } from './domain/dates'
import type { Currency } from './domain/money'
import { iouEntry, openCents, settlementEntry, type Bill, type NewIou, type NewSettlement } from './domain/people'
import { asideTotal, costAside, costPaid, saleEntry, type BigCost, type Sale } from './domain/student'
import { onTrip } from './domain/trips'
import { challengeMove, freeSaving, type Challenge, type Goal, type Wish } from './domain/saving'
import { advance, entryFromRepeat, REPEAT_DEFAULTS, type Recurring } from './domain/repeats'

/** Every action returns a way to undo it. */
export type Undo = () => Promise<void>
const newId = () => crypto.randomUUID()

export async function addEntries(d: PocketDb, list: Entry[]): Promise<Undo> {
  await d.entries.bulkAdd(list)
  return () => d.entries.bulkDelete(list.map((e) => e.id))
}
export async function replaceEntry(d: PocketDb, next: Entry): Promise<Undo> {
  return d.transaction('rw', d.entries, async () => {
    const old = await d.entries.get(next.id)
    await d.entries.put(next)
    // What I gave up on follows the purchase on to, or off, a trip.
    const moved = old && (old.tripId !== next.tripId || old.tripPart !== next.tripPart)
      ? (await d.entries.toArray()).filter((e) => e.type === 'write-off' && e.settles === next.id) : []
    await d.entries.bulkPut(moved.map((e) => onTrip(e, next.tripId, next.tripPart)))
    return async () => { if (old) await d.entries.bulkPut([old, ...moved]) }
  })
}
export async function deleteEntry(d: PocketDb, id: string): Promise<Undo> {
  const old = await d.entries.get(id)
  await d.entries.delete(id)
  return async () => { if (old) await d.entries.put(old) }
}

export interface MoneyIn { cents: number; source: string; date: string; account: AccountId }
export const moneyInEntry = (m: MoneyIn, old?: Entry, now = Date.now()): Entry => ({
  ...old, id: old?.id ?? newId(), type: 'money-in', date: m.date, note: m.source.trim(), amountCents: m.cents, account: m.account,
  postings: [{ account: m.account, cents: m.cents }], createdAt: old?.createdAt ?? now, updatedAt: now,
})
export const monthlyMoneyIn = (m: MoneyIn): Recurring => {
  const day = Number(m.date.slice(8, 10))
  return {
    ...REPEAT_DEFAULTS, id: newId(), kind: 'money-in', note: m.source.trim(), amountCents: m.cents, account: m.account, category: null, need: null,
    nextDate: addMonths(m.date, 1, day), day, active: true, snoozedOn: null,
  }
}
export async function addMoneyIn(d: PocketDb, m: MoneyIn, monthly: boolean): Promise<{ id: string; undo: Undo }> {
  const e = moneyInEntry(m)
  const r = monthly ? monthlyMoneyIn(m) : null
  await d.transaction('rw', [d.entries, d.recurring], async () => {
    await d.entries.add(e)
    if (r) await d.recurring.add(r)
  })
  return {
    id: e.id,
    undo: () => d.transaction('rw', [d.entries, d.recurring], async () => {
      await d.entries.delete(e.id)
      if (r) await d.recurring.delete(r.id)
    }),
  }
}

export interface Transfer { from: AccountId; to: AccountId; outCents: number; inCents: number; date: string; note: string }
export const transferEntry = (t: Transfer, old?: Entry, now = Date.now()): Entry => ({
  id: old?.id ?? newId(), type: 'transfer', date: t.date, note: t.note.trim() || `${ACCOUNT_LABEL[t.from]} to ${ACCOUNT_LABEL[t.to]}`,
  postings: [{ account: t.from, cents: -t.outCents }, { account: t.to, cents: currencyOf(t.from) === currencyOf(t.to) ? t.outCents : t.inCents }],
  ...(old?.challengeId ? { challengeId: old.challengeId } : {}), ...(old?.bigCostId ? { bigCostId: old.bigCostId } : {}), createdAt: old?.createdAt ?? now, updatedAt: now,
})

/** Makes the balance match reality through a visible entry that is neither spending nor income. */
export async function correctBalance(d: PocketDb, account: AccountId, realCents: number, today: string): Promise<Undo | null> {
  return d.transaction('rw', [d.accounts, d.entries], async () => {
    const diff = realCents - balances(await d.accounts.toArray(), await d.entries.toArray())[account]
    if (diff === 0) return null
    const now = Date.now()
    const e: Entry = {
      id: newId(), type: 'adjustment', date: today, note: 'Balance correction', postings: [{ account, cents: diff }], createdAt: now, updatedAt: now,
    }
    await d.entries.add(e)
    return () => d.entries.delete(e.id)
  })
}

/** "Yes, it went through": the only thing that turns a repeat into an entry. */
export async function confirmRepeat(d: PocketDb, r: Recurring, cents: number, today: string): Promise<{ id: string; undo: Undo } | null> {
  const id = newId()
  return d.transaction('rw', [d.entries, d.recurring], async () => {
    const current = await d.recurring.get(r.id)
    // A second tap must not count the same payment twice.
    if (!current || current.nextDate !== r.nextDate) return null
    await d.entries.add(entryFromRepeat(current, cents, today, id, Date.now()))
    await d.recurring.put(advance(current))
    return {
      id,
      undo: () => d.transaction('rw', [d.entries, d.recurring], async () => {
        await d.entries.delete(id)
        await d.recurring.put(current)
      }),
    }
  })
}
export async function changeRepeat(d: PocketDb, r: Recurring, next: Recurring): Promise<Undo> {
  await d.recurring.put(next)
  return async () => { await d.recurring.put(r) }
}

/** Payday split: savings really move, the bills part is only a label on this entry. */
export async function applySplit(d: PocketDb, income: Entry, saveCents: number, asideCents: number, today: string): Promise<Undo> {
  const from = income.account!
  const to = from.replace('spending', 'saving') as AccountId
  const t = saveCents > 0 ? transferEntry({ from, to, outCents: saveCents, inCents: saveCents, date: today, note: 'Payday saving' }) : null
  await d.transaction('rw', d.entries, async () => {
    if (t) await d.entries.add(t)
    await d.entries.update(income.id, { setAsideCents: asideCents })
  })
  return () => d.transaction('rw', d.entries, async () => {
    if (t) await d.entries.delete(t.id)
    await d.entries.update(income.id, { setAsideCents: income.setAsideCents ?? 0 })
  })
}

/** Month end: moves the leftover to Saving, or only remembers that I skipped it when `cents` is 0. */
export async function closeMonth(d: PocketDb, c: Currency, month: string, cents: number, today: string): Promise<Undo> {
  const p = c === 'EUR' ? 'eur' : 'usd'
  const t = cents > 0
    ? transferEntry({ from: `${p}-spending`, to: `${p}-saving`, outCents: cents, inCents: cents, date: today, note: `Left over from ${monthName(month)}` })
    : null
  const mark = async (value: string | null) => {
    const s = await d.settings.get('main')
    if (s) await d.settings.put({ ...s, closedMonth: { ...s.closedMonth, [c]: value } })
    return s?.closedMonth[c] ?? null
  }
  return d.transaction('rw', [d.entries, d.settings], async () => {
    const before = await mark(month)
    if (before === month) return async () => {}
    if (t) await d.entries.add(t)
    return () => d.transaction('rw', [d.entries, d.settings], async () => {
      if (t) await d.entries.delete(t.id)
      await mark(before)
    })
  })
}

/** Puts purchases on a new bill, and moves what older bills still had open onto it. */
export async function makeBill(d: PocketDb, bill: Bill, entryIds: string[], carryIds: string[]): Promise<Undo> {
  await d.transaction('rw', [d.entries, d.bills], async () => {
    await d.bills.add(bill)
    for (const id of entryIds) await d.entries.update(id, { billId: bill.id })
    for (const id of carryIds) await d.bills.update(id, { carriedTo: bill.id })
  })
  return () => removeBill(d, bill.id).then(() => {})
}
/** Puts everything back on Mom's list. Refused (null) once there are payments or a later bill took over the rest. */
export async function removeBill(d: PocketDb, id: string): Promise<Undo | null> {
  return d.transaction('rw', [d.entries, d.bills], async () => {
    const bill = await d.bills.get(id)
    const entries = await d.entries.toArray()
    if (!bill || bill.carriedTo || entries.some((e) => e.settles === id)) return null
    const mine = entries.filter((e) => e.billId === id).map((e) => e.id)
    const older = (await d.bills.toArray()).filter((b) => b.carriedTo === id).map((b) => b.id)
    for (const e of mine) await d.entries.update(e, { billId: null })
    for (const b of older) await d.bills.update(b, { carriedTo: null })
    await d.bills.delete(id)
    return async () => { await makeBill(d, bill, mine, older) }
  })
}
export async function changeBill(d: PocketDb, id: string, change: Partial<Bill>): Promise<Undo> {
  const old = await d.bills.get(id)
  await d.bills.update(id, change)
  return async () => { if (old) await d.bills.put(old) }
}

/** Saves payments or write-offs together. Refused (null) if one is more than what is open, for example after a double tap. */
export async function settle(d: PocketDb, list: NewSettlement[]): Promise<Undo | null> {
  return d.transaction('rw', [d.entries, d.bills], async () => {
    const bills = await d.bills.toArray()
    const added: Entry[] = []
    for (const s of list) {
      if (s.cents <= 0 || s.cents > openCents(s.target, s.currency, await d.entries.toArray(), bills)) {
        await d.entries.bulkDelete(added.map((e) => e.id))
        return null
      }
      const target = await d.entries.get(s.target), made = settlementEntry(s, newId(), Date.now())
      const e = s.type === 'write-off' && target?.tripId ? onTrip(made, target.tripId, target.tripPart) : made
      await d.entries.add(e)
      added.push(e)
    }
    return () => d.entries.bulkDelete(added.map((e) => e.id))
  })
}
export async function saveIou(d: PocketDb, n: NewIou, old?: Entry): Promise<Undo> {
  const e = iouEntry(n, old?.id ?? newId(), Date.now(), old)
  return old ? replaceEntry(d, e) : addEntries(d, [e])
}

/** Labels part of Saving for a goal, or takes the label off with a negative amount. Refused (null) when Saving has no such free money. */
export async function labelGoal(d: PocketDb, id: string, cents: number): Promise<Undo | null> {
  return d.transaction('rw', [d.goals, d.accounts, d.entries, d.bigCosts], async () => {
    const goals = await d.goals.toArray()
    const g = goals.find((x) => x.id === id)
    if (!g) return null
    const entries = await d.entries.toArray()
    const saving = balances(await d.accounts.toArray(), entries)[accountId(g.currency, 'saving')] - asideTotal(await d.bigCosts.toArray(), entries, g.currency)
    if (cents > freeSaving(goals, g.currency, saving) || g.savedCents + cents < 0) return null
    await d.goals.update(id, { savedCents: g.savedCents + cents })
    return async () => { await d.goals.update(id, { savedCents: g.savedCents }) }
  })
}
export async function saveGoal(d: PocketDb, g: Goal): Promise<Undo> {
  const old = await d.goals.get(g.id)
  await d.goals.put(g)
  return async () => { await (old ? d.goals.put(old) : d.goals.delete(g.id)) }
}
export async function decideWish(d: PocketDb, w: Wish, status: Wish['status'], today: string): Promise<Undo> {
  await d.wishes.update(w.id, { status, decidedOn: status === 'waiting' ? null : today })
  return async () => { await d.wishes.put(w) }
}
/** Saves the purchase and closes the wish together. */
export async function buyWish(d: PocketDb, wishId: string, e: Entry, today: string): Promise<Undo> {
  return d.transaction('rw', [d.entries, d.wishes], async () => {
    const w = await d.wishes.get(wishId)
    const undoEntry = await addEntries(d, [e])
    const undoWish = w ? await decideWish(d, w, 'bought', today) : null
    return async () => { await undoEntry(); await undoWish?.() }
  })
}
/** One tap from Spending to Saving. Refused (null) when the amount is no longer right, for example after a double tap. */
export async function moveForChallenge(d: PocketDb, c: Challenge, cents: number, note: string, today: string): Promise<Undo | null> {
  return d.transaction('rw', d.entries, async () => {
    if (cents <= 0 || challengeMove(c, await d.entries.toArray(), today) !== cents) return null
    const e = { ...transferEntry({ from: accountId(c.currency, 'spending'), to: accountId(c.currency, 'saving'), outCents: cents, inCents: cents, date: today, note }), challengeId: c.id }
    return addEntries(d, [e])
  })
}

/** Its purchases stay, still outside the monthly budget, but no longer belong to a trip. */
export async function deleteTrip(d: PocketDb, id: string): Promise<Undo> {
  return d.transaction('rw', [d.trips, d.entries], async () => {
    const trip = await d.trips.get(id)
    const mine = (await d.entries.toArray()).filter((e) => e.tripId === id)
    await d.entries.bulkPut(mine.map((e) => ({ ...onTrip(e, undefined, null), leaveOut: true })))
    await d.trips.delete(id)
    return () => d.transaction('rw', [d.trips, d.entries], async () => { if (trip) await d.trips.put(trip); await d.entries.bulkPut(mine) })
  })
}
/** Moves money to Saving for a big cost. Refused (null) when `before` is no longer what is set aside, for example after a double tap. */
export async function setAsideFor(d: PocketDb, x: BigCost, cents: number, before: number, today: string): Promise<Undo | null> {
  return d.transaction('rw', d.entries, async () => {
    const entries = await d.entries.toArray()
    if (cents <= 0 || costPaid(x, entries) || costAside(x, entries) !== before) return null
    const e = transferEntry({ from: accountId(x.currency, 'spending'), to: accountId(x.currency, 'saving'), outCents: cents, inCents: cents, date: today, note: `For ${x.name}` })
    return addEntries(d, [{ ...e, bigCostId: x.id }])
  })
}
/** Adds the money in. Refused (null) when it was already sold. */
export async function sellThing(d: PocketDb, x: Sale, cents: number, account: AccountId, today: string): Promise<Undo | null> {
  return d.transaction('rw', d.entries, async () => {
    if (cents <= 0 || saleEntry(x, await d.entries.toArray())) return null
    return addEntries(d, [{ ...moneyInEntry({ cents, source: `Sold: ${x.name}`, date: today, account }), saleId: x.id }])
  })
}
