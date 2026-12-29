import { ACCOUNT_IDS, MOODS, TIMES, type Account, type Entry } from './domain/accounts'
import { DEFAULT_CATEGORIES, type Category } from './domain/categories'
import { REPEAT_DEFAULTS, type Recurring, type Shortcut } from './domain/repeats'
import { SCHEMA_VERSION, SETTINGS_DEFAULTS, type Budget, type CheckIn, type Limit, type PocketDb, type QuietDay, type Settings } from './db'
import type { Bill } from './domain/people'
import type { ExamWeek } from './domain/patterns'
import type { Challenge, Goal, OwnIdea, Wish } from './domain/saving'
import type { BigCost, Discount, Gift, Lasting, Reminder, Sale, Useful } from './domain/student'
import type { Trip } from './domain/trips'
import { isDay, localDay } from './domain/dates'

export interface BackupData {
  accounts: Account[]
  entries: Entry[]
  budgets: Budget[]
  settings: Settings[]
  categories: Category[]
  shortcuts: Shortcut[]
  recurring: Recurring[]
  limits: Limit[]
  quietDays: QuietDay[]
  checkIns: CheckIn[]
  bills: Bill[]
  examWeeks: ExamWeek[]
  goals: Goal[]
  wishes: Wish[]
  challenges: Challenge[]
  ideas: OwnIdea[]
  trips: Trip[]
  bigCosts: BigCost[]
  lasting: Lasting[]
  gifts: Gift[]
  useful: Useful[]
  sales: Sale[]
  reminders: Reminder[]
  discounts: Discount[]
}
export interface Backup {
  app: 'pocket'
  schema: number
  exportedAt: string
  data: BackupData
}

const tables = (d: PocketDb) => [d.accounts, d.entries, d.budgets, d.settings, d.categories, d.shortcuts, d.recurring, d.limits, d.quietDays, d.checkIns, d.bills, d.examWeeks, d.goals, d.wishes, d.challenges, d.ideas, d.trips, d.bigCosts, d.lasting, d.gifts, d.useful, d.sales, d.reminders, d.discounts]

export async function readAll(d: PocketDb): Promise<BackupData> {
  return d.transaction('r', tables(d), async () => ({
    accounts: await d.accounts.toArray(),
    entries: await d.entries.toArray(),
    budgets: await d.budgets.toArray(),
    settings: await d.settings.toArray(),
    categories: await d.categories.toArray(),
    shortcuts: await d.shortcuts.toArray(),
    recurring: await d.recurring.toArray(),
    limits: await d.limits.toArray(),
    quietDays: await d.quietDays.toArray(),
    checkIns: await d.checkIns.toArray(),
    bills: await d.bills.toArray(),
    examWeeks: await d.examWeeks.toArray(),
    goals: await d.goals.toArray(),
    wishes: await d.wishes.toArray(),
    challenges: await d.challenges.toArray(),
    ideas: await d.ideas.toArray(),
    trips: await d.trips.toArray(),
    bigCosts: await d.bigCosts.toArray(),
    lasting: await d.lasting.toArray(),
    gifts: await d.gifts.toArray(),
    useful: await d.useful.toArray(),
    sales: await d.sales.toArray(),
    reminders: await d.reminders.toArray(),
    discounts: await d.discounts.toArray(),
  }))
}

export const makeBackup = (data: BackupData, now = new Date()): Backup => ({
  app: 'pocket',
  schema: SCHEMA_VERSION,
  exportedAt: now.toISOString(),
  data,
})

export const backupFileName = (now = new Date()) => `pocket-backup-${localDay(now)}.json`

type Row = Record<string, unknown>
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v)
const cents = Number.isSafeInteger as (v: unknown) => boolean
const text = (v: unknown) => typeof v === 'string'
const matches = (v: unknown, re: RegExp) => typeof v === 'string' && re.test(v)
const currency = (v: unknown) => v === 'EUR' || v === 'USD'
const known = (v: unknown) => (ACCOUNT_IDS as unknown[]).includes(v)
const TYPES = ['purchase', 'money-in', 'transfer', 'adjustment', 'payback', 'repayment', 'write-off', 'loan', 'debt']
const day = (v: unknown) => typeof v === 'string' && isDay(v)
const month = (v: unknown) => matches(v, /^\d{4}-(0[1-9]|1[0-2])$/)
const flag = (v: unknown) => typeof v === 'boolean'
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || v === null || check(v)
const oneOf = (list: readonly string[]) => (v: unknown) => typeof v === 'string' && list.includes(v)
const need = oneOf(['need', 'want'])
const positive = (v: unknown) => cents(v) && (v as number) >= 0

const tagsOk = (e: Row) =>
  optional(e.amountCents, positive) && optional(e.account, known) && optional(e.category, text) && optional(e.need, need) &&
  optional(e.how, oneOf(['planned', 'impulse'])) && optional(e.worth, oneOf(['worth', 'meh', 'regret'])) &&
  optional(e.mood, oneOf(MOODS)) && optional(e.time, oneOf(TIMES)) &&
  ['treat', 'social', 'subscription', 'refundDue', 'leaveOut', 'beforeStart'].every((k) => optional(e[k], flag)) &&
  optional(e.refundCents, positive) && optional(e.setAsideCents, positive) &&
  optional(e.recurringId, text) && optional(e.confirmedOn, day) &&
  optional(e.billId, text) && optional(e.person, text) && optional(e.settles, text) && optional(e.challengeId, text) && ['tripId', 'bigCostId', 'giftId', 'saleId'].every((k) => optional(e[k], text)) &&
  optional(e.tripPart, oneOf(['stay', 'food', 'around', 'fun'])) &&
  optional(e.payback, (p) => isRow(p) && oneOf(['mom', 'friend'])(p.who) && text(p.name) && positive(p.cents)) &&
  // Only transfers and corrections do without an amount and an account.
  (['transfer', 'adjustment'].includes(e.type as string) || (positive(e.amountCents) && known(e.account))) &&
  (!['loan', 'debt'].includes(e.type as string) || text(e.person)) &&
  (!['payback', 'repayment', 'write-off'].includes(e.type as string) || (text(e.person) && text(e.settles)))

const shortcutOk = (r: Row) =>
  text(r.id) && text(r.note) && positive(r.amountCents) && known(r.account) && optional(r.category, text) && optional(r.need, need)

/** What trips, big costs, gifts and things all have. */
const named = (r: Row) => text(r.id) && text(r.name) && currency(r.currency) && positive(r.cents) && cents(r.createdAt)

/** Fills in what did not exist yet when an older backup was made. */
function upgrade(data: Row, schema: number): Row {
  let out = data
  if (schema < 2) out = { ...out, categories: DEFAULT_CATEGORIES, shortcuts: [], recurring: [] }
  if (schema < 3) {
    const fill = (rows: unknown, defaults: object) => (Array.isArray(rows) ? rows.map((r) => (isRow(r) ? { ...defaults, ...r } : r)) : rows)
    out = {
      ...out, limits: [], quietDays: [], checkIns: [],
      recurring: fill(out.recurring, REPEAT_DEFAULTS), settings: fill(out.settings, SETTINGS_DEFAULTS),
    }
  }
  if (schema < 4) out = { ...out, bills: [] }
  if (schema < 5) out = { ...out, examWeeks: [] }
  if (schema < 6) out = { ...out, goals: [], wishes: [], challenges: [], ideas: [] }
  if (schema < 7) out = { ...out, trips: [], bigCosts: [], lasting: [], gifts: [], useful: [], sales: [], reminders: [], discounts: [] }
  return out
}
const uniqueIds = (rows: Row[]) => new Set(rows.map((r) => r.id)).size === rows.length

/** Reads a backup file and refuses anything damaged, so a bad file can never replace good data. */
export function parseBackup(fileText: string): Backup {
  let raw: unknown
  try {
    raw = JSON.parse(fileText)
  } catch {
    throw new Error('This file is not a Pocket backup, or it is damaged.')
  }
  if (!isRow(raw) || raw.app !== 'pocket' || !isRow(raw.data)) throw new Error('This file is not a Pocket backup.')
  if (!Number.isInteger(raw.schema) || (raw.schema as number) < 1) throw new Error('This backup has no valid version.')
  if ((raw.schema as number) > SCHEMA_VERSION)
    throw new Error('This backup comes from a newer Pocket. Update the app first, then try again.')
  if (!text(raw.exportedAt) || Number.isNaN(Date.parse(raw.exportedAt as string)))
    throw new Error('This backup has no valid date.')

  const data = upgrade(raw.data, raw.schema as number)
  const { accounts, entries, budgets, settings, categories, shortcuts, recurring, limits, quietDays, checkIns, bills, examWeeks, goals, wishes, challenges, ideas, trips, bigCosts, lasting, gifts, useful, sales, reminders, discounts } = data
  const ok =
    [accounts, entries, budgets, settings, categories, shortcuts, recurring, limits, quietDays, checkIns, bills, examWeeks, goals, wishes, challenges, ideas, trips, bigCosts, lasting, gifts, useful, sales, reminders, discounts].every((t) => Array.isArray(t) && t.every(isRow) && uniqueIds(t)) &&
    (accounts as Row[]).length === 4 &&
    (accounts as Row[]).every(
      (a) =>
        known(a.id) && cents(a.startCents) &&
        a.currency === (String(a.id).startsWith('eur') ? 'EUR' : 'USD') && a.kind === String(a.id).slice(4),
    ) &&
    (entries as Row[]).every(
      (e) =>
        text(e.id) && TYPES.includes(e.type as string) && day(e.date) && text(e.note) &&
        cents(e.createdAt) && cents(e.updatedAt) && Array.isArray(e.postings) &&
        e.postings.every((p) => isRow(p) && known(p.account) && cents(p.cents)) && tagsOk(e),
    ) &&
    (budgets as Row[]).every(
      (b) => text(b.id) && currency(b.currency) && month(b.month) && cents(b.cents),
    ) &&
    (settings as Row[]).length === 1 &&
    (settings as Row[]).every(
      (s) =>
        s.id === 'main' && day(s.setupDate) && isRow(s.spentBeforeSetup) &&
        cents(s.spentBeforeSetup.EUR) && cents(s.spentBeforeSetup.USD) &&
        (s.usdRateMicros === null || cents(s.usdRateMicros)) &&
        isRow(s.closedMonth) && optional(s.closedMonth.EUR, month) && optional(s.closedMonth.USD, month),
    ) &&
    (categories as Row[]).every((c) => text(c.id) && text(c.name) && cents(c.order) && flag(c.hidden)) &&
    (shortcuts as Row[]).every(shortcutOk) &&
    (recurring as Row[]).every(
      (r) =>
        shortcutOk(r) && oneOf(['purchase', 'money-in'])(r.kind) && day(r.nextDate) && flag(r.active) &&
        cents(r.day) && (r.day as number) >= 1 && (r.day as number) <= 31 && optional(r.snoozedOn, day) &&
        flag(r.subscription) && flag(r.unused) && oneOf(['week', 'month'])(r.unit) && cents(r.every) &&
        (r.every as number) >= 1 && (r.every as number) <= 120 && optional(r.trialEnd, day) && optional(r.askedMonth, month) && optional(r.flat, flag),
    ) &&
    (limits as Row[]).every((l) => text(l.id) && currency(l.currency) && text(l.category) && positive(l.cents)) &&
    (quietDays as Row[]).every((q) => day(q.id)) &&
    (checkIns as Row[]).every((c) => day(c.id) && text(c.goal) && cents(c.doneAt)) &&
    (bills as Row[]).every(
      (b) => text(b.id) && month(b.month) && day(b.createdOn) && cents(b.createdAt) && optional(b.sentOn, day) &&
        text(b.from) && text(b.thanks) && optional(b.carriedTo, text),
    ) &&
    (examWeeks as Row[]).every((w) => text(w.id) && text(w.name) && day(w.from) && day(w.to) && (w.from as string) <= (w.to as string)) &&
    (goals as Row[]).every((g) => text(g.id) && text(g.name) && currency(g.currency) && positive(g.targetCents) && positive(g.savedCents) && optional(g.date, day) && cents(g.createdAt)) &&
    (wishes as Row[]).every(
      (w) => text(w.id) && text(w.name) && currency(w.currency) && positive(w.cents) && optional(w.category, text) && cents(w.createdAt) &&
        oneOf(['waiting', 'bought', 'skipped'])(w.status) && (w.status === 'waiting' || day(w.decidedOn)),
    ) &&
    (challenges as Row[]).every(
      (c) => text(c.id) && oneOf(['no-spend', 'coffee', 'weekend', 'jar', 'round-up'])(c.kind) && currency(c.currency) && day(c.from) && positive(c.cents) && positive(c.target) &&
        optional(c.weekday, (v) => cents(v) && (v as number) >= 0 && (v as number) <= 6) && Array.isArray(c.days) && c.days.every(day) && optional(c.endedOn, day),
    ) &&
    (ideas as Row[]).every((i) => text(i.id) && text(i.name) && currency(i.currency) && positive(i.cents) && positive(i.perWeek)) &&
    (trips as Row[]).every((t) => named(t) && day(t.from) && day(t.to) && (t.from as string) <= (t.to as string) && Array.isArray(t.friends) && t.friends.every(text)) &&
    (bigCosts as Row[]).every((b) => named(b) && day(b.date) && optional(b.category, text)) &&
    (lasting as Row[]).every((l) => currency(l.id) && day(l.until) && positive(l.extraCents)) &&
    (gifts as Row[]).every((g) => named(g) && day(g.date) && flag(g.yearly)) &&
    (useful as Row[]).every((u) => named(u) && positive(u.uses)) &&
    (sales as Row[]).every((s) => named(s) && day(s.listedOn)) &&
    (reminders as Row[]).every((r) => text(r.id) && text(r.name) && optional(r.returnBy, day) && optional(r.warrantyUntil, day) && cents(r.createdAt)) &&
    (discounts as Row[]).every((x) => text(x.id) && text(x.name) && text(x.detail) && cents(x.createdAt))
  if (!ok) throw new Error('Part of this backup is missing or damaged. Nothing was changed.')
  return { ...raw, data } as unknown as Backup
}

/** Replaces everything in one step. If any part fails, the old data stays. The passcode is not touched. */
export async function restoreBackup(d: PocketDb, b: Backup) {
  await d.transaction('rw', tables(d), async () => {
    await Promise.all(tables(d).map((t) => t.clear()))
    await d.accounts.bulkAdd(b.data.accounts)
    await d.entries.bulkAdd(b.data.entries)
    await d.budgets.bulkAdd(b.data.budgets)
    await d.settings.bulkAdd(b.data.settings)
    await d.categories.bulkAdd(b.data.categories)
    await d.shortcuts.bulkAdd(b.data.shortcuts)
    await d.recurring.bulkAdd(b.data.recurring)
    await d.limits.bulkAdd(b.data.limits)
    await d.quietDays.bulkAdd(b.data.quietDays)
    await d.checkIns.bulkAdd(b.data.checkIns)
    await d.bills.bulkAdd(b.data.bills)
    await d.examWeeks.bulkAdd(b.data.examWeeks)
    await d.goals.bulkAdd(b.data.goals)
    await d.wishes.bulkAdd(b.data.wishes)
    await d.challenges.bulkAdd(b.data.challenges)
    await d.ideas.bulkAdd(b.data.ideas)
    await d.trips.bulkAdd(b.data.trips)
    await d.bigCosts.bulkAdd(b.data.bigCosts)
    await d.lasting.bulkAdd(b.data.lasting)
    await d.gifts.bulkAdd(b.data.gifts)
    await d.useful.bulkAdd(b.data.useful)
    await d.sales.bulkAdd(b.data.sales)
    await d.reminders.bulkAdd(b.data.reminders)
    await d.discounts.bulkAdd(b.data.discounts)
  })
}
