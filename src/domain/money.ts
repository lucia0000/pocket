/** All money is an integer number of cents. No floating point is ever used for amounts. */
export type Currency = 'EUR' | 'USD'
export const CURRENCIES: Currency[] = ['EUR', 'USD']
export const SYMBOL: Record<Currency, string> = { EUR: '€', USD: '$' }

const MAX_CENTS = 100_000_000_000 // one thousand million, a typing-mistake guard

export function formatMoney(cents: number, currency: Currency): string {
  const abs = Math.abs(cents)
  const whole = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+$)/g, ',')
  return `${cents < 0 ? '−' : ''}${SYMBOL[currency]}${whole}.${String(abs % 100).padStart(2, '0')}`
}

/** Splits typed text into digits before and after the decimal mark; understands 12.50, 12,50, 1.250,00 and 1,250.00. */
function splitNumber(text: string): [string, string] | null {
  const s = text.replace(/[\s€$']/g, '')
  if (!/^\d[\d.,]*$|^[.,]\d+$/.test(s)) return null
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  if (last < 0) return [s, '']
  const mark = s[last]!
  const whole = s.slice(0, last)
  const rest = s.slice(last + 1)
  const grouped = (part: string, sep: string) =>
    part.split(sep).every((g, i) => (i === 0 ? /^[1-9]\d{0,2}$/ : /^\d{3}$/).test(g))
  // "1.250" or "1,250" or "1.250.000": three digits after the mark means thousands.
  if (rest.length === 3 && !whole.includes(mark === '.' ? ',' : '.') && grouped(s, mark))
    return [s.split(mark).join(''), '']
  if (whole.includes(mark)) return null
  const other = mark === '.' ? ',' : '.'
  if (whole.includes(other) && !grouped(whole, other)) return null
  return [whole.split(other).join('') || '0', rest]
}

/** Returns cents, or null when the text is not a clear amount. */
export function parseMoney(text: string): number | null {
  const trimmed = text.trim()
  const negative = /^[-−]/.test(trimmed)
  const parts = splitNumber(trimmed.replace(/^[-−]/, ''))
  if (!parts || parts[1].length > 2) return null
  const cents = Number(parts[0]) * 100 + Number(parts[1].padEnd(2, '0'))
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return null
  return negative && cents !== 0 ? -cents : cents
}

/** Exchange rates are integers too: millionths of a euro for one dollar. */
export function parseRate(text: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,6}))?$/.exec(text.trim())
  if (!m) return null
  const micros = Number(m[1]) * 1_000_000 + Number((m[2] ?? '').padEnd(6, '0'))
  return micros > 0 ? micros : null
}

export function usdToEurCents(usdCents: number, rateMicros: number): number {
  const n = BigInt(usdCents) * BigInt(rateMicros)
  const half = n < 0n ? -500_000n : 500_000n
  return Number((n + half) / 1_000_000n)
}
