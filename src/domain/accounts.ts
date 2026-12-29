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
export type EntryType = 'purchase' | 'money-in' | 'transfer' | 'adjustment' | 'payback' | 'repayment' | 'write-off' | 'loan' | 'debt'
export interface Entry {
  id: string
  type: EntryType
  /** Local calendar day, YYYY-MM-DD. */
  date: string
  note: string
  postings: Posting[]
  createdAt: number
  updatedAt: number
  /** Full amount of a purchase or of money coming in. Always positive. */
  amountCents?: number
  account?: AccountId
  category?: string | null
  need?: 'need' | 'want' | null
  treat?: boolean
  how?: 'planned' | 'impulse' | null
  social?: boolean
  worth?: 'worth' | 'meh' | 'regret' | null
  mood?: Mood | null
  time?: TimeOfDay | null
  /** Someone else pays all or part of this purchase. */
  payback?: { who: 'mom' | 'friend'; name: string; cents: number } | null
  subscription?: boolean
  refundDue?: boolean
  /** Money the shop gave back. It returns to the account that paid. */
  refundCents?: number
  /** Leave this purchase out of the monthly budget. */
  leaveOut?: boolean
  /** Happened before setup and already inside the starting balance, so it moves nothing. */
  beforeStart?: boolean
  /** Part of money in that is labelled for bills. It moves nothing. */
  setAsideCents?: number
  recurringId?: string
  /** Day a repeat was confirmed; its own date is the day it was due. */
  confirmedOn?: string
  /** Bill for Mom this purchase is on. */
  billId?: string | null
  /** Friend (or Mom) on a loan, a debt, or a payment. */
  person?: string
  /** Bill or entry that a payment or write-off belongs to. */
  settles?: string
  /** Saving challenge a transfer belongs to. */
  challengeId?: string
  /** Trip this belongs to. Trips have their own budget, so `leaveOut` is on as well. */
  tripId?: string
  tripPart?: 'stay' | 'food' | 'around' | 'fun' | null
  /** Big cost a purchase pays, or a transfer puts money aside for. */
  bigCostId?: string
  /** Gift or birthday this purchase was for. */
  giftId?: string
  /** Thing I sold, on the money it brought in. */
  saleId?: string
}
export const MOODS = ['stressed', 'bored', 'exams', 'with friends', 'tired', 'happy'] as const
export type Mood = (typeof MOODS)[number]
export const TIMES = ['morning', 'afternoon', 'evening', 'night'] as const
export type TimeOfDay = (typeof TIMES)[number]

export const ACCOUNT_IDS: AccountId[] = ['eur-spending', 'eur-saving', 'usd-spending', 'usd-saving']

export const ACCOUNT_LABEL: Record<AccountId, string> = {
  'eur-spending': '€ Spending', 'eur-saving': '€ Saving', 'usd-spending': '$ Spending', 'usd-saving': '$ Saving',
}
export const currencyOf = (id: AccountId): Currency => (id.startsWith('eur') ? 'EUR' : 'USD')

export const accountId = (currency: Currency, kind: Account['kind']): AccountId =>
  `${currency === 'EUR' ? 'eur' : 'usd'}-${kind}`

export const makeAccounts = (start: Record<AccountId, number>): Account[] =>
  ACCOUNT_IDS.map((id) => ({
    id,
    currency: currencyOf(id),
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
