import { describe, expect, it } from 'vitest'
import { formatMoney, parseMoney, parseRate, usdToEurCents } from './money'
import { balances, makeAccounts, type Entry } from './accounts'
import { daysAgo, localDay } from './dates'

describe('typing money', () => {
  it.each([
    ['12.50', 1250], ['12,50', 1250], ['12', 1200], ['0,05', 5], ['.5', 50], ['12.5', 1250],
    ['€18.80', 1880], ['18,80 €', 1880], ['$4', 400], ['1.250,00', 125000], ['1,250.00', 125000],
    ['1.250', 125000], ['1,250', 125000], ['1.250.000', 125000000], ['12.505', 1250500], ['0.29', 29], ['-5', -500], ['0', 0],
  ])('%s', (t, c) => expect(parseMoney(t)).toBe(c))
  it.each(['', 'abc', '1.2.3', '12.5050', '0.125', '1,25,00', '5-', '1e5', '99999999999999'])('refuses "%s"', (t) =>
    expect(parseMoney(t)).toBeNull())
  it('formats', () => {
    expect(formatMoney(125005, 'EUR')).toBe('€1,250.05')
    expect(formatMoney(-499, 'USD')).toBe('−$4.99')
    expect(formatMoney(100000000, 'EUR')).toBe('€1,000,000.00')
  })
  it('converts with whole numbers only', () => {
    expect(parseRate('0,92')).toBe(920000)
    expect(parseRate('0')).toBeNull()
    expect(usdToEurCents(64000, 920000)).toBe(58880)
    expect(usdToEurCents(-1, 500000)).toBe(-1)
  })
})

describe('balances', () => {
  const accounts = makeAccounts({ 'eur-spending': 10000, 'eur-saving': 5000, 'usd-spending': 700, 'usd-saving': 0 })
  const entry = (id: string, postings: Entry['postings']): Entry => ({
    id, type: 'purchase', date: '2026-01-02', note: '', postings, createdAt: 0, updatedAt: 0,
  })
  const buy = entry('a', [{ account: 'eur-spending', cents: -1880 }])
  const back = entry('b', [{ account: 'eur-saving', cents: 1880 }])
  it('is the start plus its entries, per account', () =>
    expect(balances(accounts, [buy, back])).toEqual({
      'eur-spending': 8120, 'eur-saving': 6880, 'usd-spending': 700, 'usd-saving': 0,
    }))
  it('is right after an edit and a delete', () => {
    expect(balances(accounts, [{ ...buy, postings: [{ account: 'eur-saving', cents: -100 }] }])['eur-spending']).toBe(10000)
    expect(balances(accounts, [])['eur-spending']).toBe(10000)
  })
})

it('uses local days', () => {
  expect(localDay(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05')
  expect(daysAgo(new Date(2026, 0, 1, 23, 59).getTime(), new Date(2026, 0, 8, 0, 1).getTime())).toBe(7)
})
