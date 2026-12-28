import { ACCOUNT_IDS, type Account, type Entry } from './domain/accounts'
import { SCHEMA_VERSION, type Budget, type PocketDb, type Settings } from './db'
import { localDay } from './domain/dates'

export interface BackupData {
  accounts: Account[]
  entries: Entry[]
  budgets: Budget[]
  settings: Settings[]
}
export interface Backup {
  app: 'pocket'
  schema: number
  exportedAt: string
  data: BackupData
}

export async function readAll(d: PocketDb): Promise<BackupData> {
  return d.transaction('r', [d.accounts, d.entries, d.budgets, d.settings], async () => ({
    accounts: await d.accounts.toArray(),
    entries: await d.entries.toArray(),
    budgets: await d.budgets.toArray(),
    settings: await d.settings.toArray(),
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
const DAY = /^\d{4}-\d{2}-\d{2}$/
const TYPES = ['purchase', 'money-in', 'transfer', 'adjustment', 'payback', 'loan', 'debt']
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

  const { accounts, entries, budgets, settings } = raw.data
  const ok =
    [accounts, entries, budgets, settings].every((t) => Array.isArray(t) && t.every(isRow) && uniqueIds(t)) &&
    (accounts as Row[]).length === 4 &&
    (accounts as Row[]).every(
      (a) =>
        known(a.id) && cents(a.startCents) &&
        a.currency === (String(a.id).startsWith('eur') ? 'EUR' : 'USD') && a.kind === String(a.id).slice(4),
    ) &&
    (entries as Row[]).every(
      (e) =>
        text(e.id) && TYPES.includes(e.type as string) && matches(e.date, DAY) && text(e.note) &&
        cents(e.createdAt) && cents(e.updatedAt) && Array.isArray(e.postings) &&
        e.postings.every((p) => isRow(p) && known(p.account) && cents(p.cents)),
    ) &&
    (budgets as Row[]).every(
      (b) => text(b.id) && currency(b.currency) && matches(b.month, /^\d{4}-\d{2}$/) && cents(b.cents),
    ) &&
    (settings as Row[]).length === 1 &&
    (settings as Row[]).every(
      (s) =>
        s.id === 'main' && matches(s.setupDate, DAY) && isRow(s.spentBeforeSetup) &&
        cents(s.spentBeforeSetup.EUR) && cents(s.spentBeforeSetup.USD) &&
        (s.usdRateMicros === null || cents(s.usdRateMicros)),
    )
  if (!ok) throw new Error('Part of this backup is missing or damaged. Nothing was changed.')
  return raw as unknown as Backup
}

/** Replaces everything in one step. If any part fails, the old data stays. The passcode is not touched. */
export async function restoreBackup(d: PocketDb, b: Backup) {
  await d.transaction('rw', [d.accounts, d.entries, d.budgets, d.settings], async () => {
    await Promise.all([d.accounts.clear(), d.entries.clear(), d.budgets.clear(), d.settings.clear()])
    await d.accounts.bulkAdd(b.data.accounts)
    await d.entries.bulkAdd(b.data.entries)
    await d.budgets.bulkAdd(b.data.budgets)
    await d.settings.bulkAdd(b.data.settings)
  })
}
