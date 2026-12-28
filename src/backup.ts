import { ACCOUNT_IDS, MOODS, TIMES, type Account, type Entry } from './domain/accounts'
import { DEFAULT_CATEGORIES, type Category } from './domain/categories'
import type { Recurring, Shortcut } from './domain/repeats'
import { SCHEMA_VERSION, type Budget, type PocketDb, type Settings } from './db'
import { isDay, localDay } from './domain/dates'

export interface BackupData {
  accounts: Account[]
  entries: Entry[]
  budgets: Budget[]
  settings: Settings[]
  categories: Category[]
  shortcuts: Shortcut[]
  recurring: Recurring[]
}
export interface Backup {
  app: 'pocket'
  schema: number
  exportedAt: string
  data: BackupData
}

const tables = (d: PocketDb) => [d.accounts, d.entries, d.budgets, d.settings, d.categories, d.shortcuts, d.recurring]

export async function readAll(d: PocketDb): Promise<BackupData> {
  return d.transaction('r', tables(d), async () => ({
    accounts: await d.accounts.toArray(),
    entries: await d.entries.toArray(),
    budgets: await d.budgets.toArray(),
    settings: await d.settings.toArray(),
    categories: await d.categories.toArray(),
    shortcuts: await d.shortcuts.toArray(),
    recurring: await d.recurring.toArray(),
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
const TYPES = ['purchase', 'money-in', 'transfer', 'adjustment', 'payback', 'loan', 'debt']
const day = (v: unknown) => typeof v === 'string' && isDay(v)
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
  optional(e.payback, (p) => isRow(p) && oneOf(['mom', 'friend'])(p.who) && text(p.name) && positive(p.cents)) &&
  // Purchases and money in always carry their amount and account.
  (!['purchase', 'money-in'].includes(e.type as string) || (positive(e.amountCents) && known(e.account)))

const shortcutOk = (r: Row) =>
  text(r.id) && text(r.note) && positive(r.amountCents) && known(r.account) && optional(r.category, text) && optional(r.need, need)

/** Fills in what did not exist yet when an older backup was made. */
function upgrade(data: Row, schema: number): Row {
  return schema < 2 ? { ...data, categories: DEFAULT_CATEGORIES, shortcuts: [], recurring: [] } : data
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
  const { accounts, entries, budgets, settings, categories, shortcuts, recurring } = data
  const ok =
    [accounts, entries, budgets, settings, categories, shortcuts, recurring].every((t) => Array.isArray(t) && t.every(isRow) && uniqueIds(t)) &&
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
      (b) => text(b.id) && currency(b.currency) && matches(b.month, /^\d{4}-\d{2}$/) && cents(b.cents),
    ) &&
    (settings as Row[]).length === 1 &&
    (settings as Row[]).every(
      (s) =>
        s.id === 'main' && day(s.setupDate) && isRow(s.spentBeforeSetup) &&
        cents(s.spentBeforeSetup.EUR) && cents(s.spentBeforeSetup.USD) &&
        (s.usdRateMicros === null || cents(s.usdRateMicros)),
    ) &&
    (categories as Row[]).every((c) => text(c.id) && text(c.name) && cents(c.order) && flag(c.hidden)) &&
    (shortcuts as Row[]).every(shortcutOk) &&
    (recurring as Row[]).every(
      (r) =>
        shortcutOk(r) && oneOf(['purchase', 'money-in'])(r.kind) && day(r.nextDate) && flag(r.active) &&
        cents(r.day) && (r.day as number) >= 1 && (r.day as number) <= 31 && optional(r.snoozedOn, day),
    )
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
  })
}
