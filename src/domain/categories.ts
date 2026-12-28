export interface Category {
  id: string
  name: string
  order: number
  hidden: boolean
}
export const DEFAULT_CATEGORIES: Category[] = [
  'Food', 'Coffee', 'Going out', 'Health', 'Study', 'Transport', 'Clothes', 'Beauty', 'Sport', 'Books', 'Gifts', 'Travel', 'Home',
].map((name, order) => ({ id: name.toLowerCase().replace(' ', '-'), name, order, hidden: false }))

/** First guesses for notes never used before. They are always shown for checking and never saved silently. */
const WORDS: Record<string, string> = {
  food: 'groceries grocery supermarket lunch breakfast snack bread fruit mercadona lidl',
  coffee: 'coffee matcha latte cappuccino espresso cafe tea',
  'going-out': 'dinner drinks drink bar beer wine cinema concert party club restaurant pizza burger sushi',
  health: 'pharmacy doctor dentist medicine vitamins physio',
  study: 'textbook notebook printing copies pens course stationery',
  transport: 'bus metro train taxi uber cab petrol tram',
  clothes: 'jeans shirt dress shoes trainers jacket socks top',
  beauty: 'haircut shampoo makeup nails skincare perfume',
  sport: 'gym yoga pilates padel swimming',
  books: 'book novel',
  gifts: 'gift present flowers',
  travel: 'flight hotel hostel airbnb',
  home: 'rent wifi electricity water cleaning laundry',
}
const LOOKUP = new Map(Object.entries(WORDS).flatMap(([id, words]) => words.split(' ').map((w) => [w, id] as const)))
const NEEDS = new Set(['food', 'health', 'study', 'transport', 'home'])

export const plainNote = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ')

export function guessCategory(note: string, available: Category[]): { category: string; need: 'need' | 'want' } | null {
  for (const word of plainNote(note).split(' ')) {
    const id = LOOKUP.get(word)
    if (id && available.some((c) => c.id === id && !c.hidden)) return { category: id, need: NEEDS.has(id) ? 'need' : 'want' }
  }
  return null
}
