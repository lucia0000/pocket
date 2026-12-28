import type { Currency } from './money'

export type AccountId = 'eur-spending' | 'eur-saving' | 'usd-spending' | 'usd-saving'
export interface Account {
  id: AccountId
  currency: Currency
  kind: 'spending' | 'saving'
  startCents: number
}
/** One movement on one account. Positive adds money, negative takes it away. */
export interface Posting {
  account: AccountId
  cents: number
}
export type EntryType = 'purchase' | 'money-in' | 'transfer' | 'adjustment' | 'payback' | 'loan' | 'debt'
export interface Entry {
  id: string
  type: EntryType
  /** Local calendar day, YYYY-MM-DD. */
  date: string
  note: string
  postings: Posting[]
  createdAt: number
  updatedAt: number
}

export const ACCOUNT_IDS: AccountId[] = ['eur-spending', 'eur-saving', 'usd-spending', 'usd-saving']

export const accountId = (currency: Currency, kind: Account['kind']): AccountId =>
  `${currency === 'EUR' ? 'eur' : 'usd'}-${kind}`

export const makeAccounts = (start: Record<AccountId, number>): Account[] =>
  ACCOUNT_IDS.map((id) => ({
    id,
    currency: id.startsWith('eur') ? 'EUR' : 'USD',
    kind: id.endsWith('saving') ? 'saving' : 'spending',
    startCents: start[id],
  }))

/**
 * A balance is never stored. It is always the starting balance plus every movement,
 * so editing or deleting an entry can not leave it wrong.
 */
export function balances(accounts: Account[], entries: Entry[]): Record<AccountId, number> {
  const out: Record<AccountId, number> = { 'eur-spending': 0, 'eur-saving': 0, 'usd-spending': 0, 'usd-saving': 0 }
  for (const a of accounts) out[a.id] = a.startCents
  for (const e of entries) for (const p of e.postings) out[p.account] += p.cents
  return out
}
