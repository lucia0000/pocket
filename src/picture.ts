import { formatMoney } from './domain/money'
import type { BillDoc } from './domain/people'
import { makePdf, type PdfPage } from './pdf'

const W = 1080
const EDGE = 84
const RIGHT = W - EDGE
/** Same shape as A4, so a PDF page is filled exactly. */
const PAGE = Math.round((W * 842) / 595)
const INK = '#161616'
const font = (size: number, weight = 400) => `${weight} ${size}px 'Figtree Variable', system-ui, sans-serif`

/** Something to draw: a bill or a monthly story. */
export interface Drawing { glows: [string, string, string]; blocks: (g: CanvasRenderingContext2D) => Block[]; /** Long documents: only the PDF is made. */ pagesOnly?: boolean }
/** `keep` stays on the same page as what follows, so a heading is never left alone at the bottom. */
interface Block { height: number; keep?: boolean; draw: (g: CanvasRenderingContext2D, y: number) => void }

function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  const push = (part: string) => {
    // A single very long word is cut rather than running off the page.
    let rest = part
    while (g.measureText(rest).width > width && rest.length > 1) {
      let n = rest.length - 1
      while (n > 1 && g.measureText(rest.slice(0, n)).width > width) n--
      lines.push(rest.slice(0, n))
      rest = rest.slice(n)
    }
    line = rest
  }
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (g.measureText(next).width <= width) line = next
    else { if (line) lines.push(line); push(word) }
  }
  return [...lines, line]
}

function text(g: CanvasRenderingContext2D, value: string, size: number, weight: number, width = RIGHT - EDGE): Block & { lines: string[] } {
  g.font = font(size, weight)
  const lines = wrap(g, value, width)
  const step = Math.round(size * 1.3)
  return {
    lines, height: lines.length * step,
    draw: (c, y) => { c.font = font(size, weight); c.fillStyle = INK; c.textAlign = 'left'; lines.forEach((l, i) => c.fillText(l, EDGE, y + size + i * step)) },
  }
}
const gap = (height: number): Block => ({ height, draw: () => {} })
const rule: Block = { height: 40, draw: (g, y) => { g.fillStyle = 'rgba(22,22,22,.18)'; g.fillRect(EDGE, y + 19, RIGHT - EDGE, 2) } }
const headRule: Block = { ...rule, keep: true }

function row(g: CanvasRenderingContext2D, label: string, value: string, size = 38, weight = 400): Block {
  g.font = font(size, weight)
  const t = text(g, label, size, weight, RIGHT - EDGE - g.measureText(value).width - 40)
  return {
    height: t.height + 22,
    draw: (c, y) => { t.draw(c, y); c.textAlign = 'right'; c.fillText(value, RIGHT, y + size) },
  }
}

const billBlocks = (d: BillDoc) => (g: CanvasRenderingContext2D): Block[] => {
  const out: Block[] = [text(g, d.title, 68, 600), gap(8), text(g, d.meta, 32, 400), gap(36)]
  for (const p of d.groups) {
    out.push(...p.lines.map((l) => row(g, l.label, formatMoney(l.cents, p.currency))), rule, row(g, 'Total', formatMoney(p.total, p.currency), 54, 600))
    if (p.received > 0)
      out.push(row(g, 'Already paid', formatMoney(p.received, p.currency)), row(g, 'Still open', formatMoney(p.open, p.currency), 44, 600))
    out.push(gap(44))
  }
  if (d.thanks) out.push(text(g, d.thanks, 42, 600))
  return out
}

export const billDrawing = (d: BillDoc): Drawing => ({ glows: ['#f7efe9', '#f4c7c3', '#e8a9b4'], blocks: billBlocks(d) })

export interface StoryDoc { title: string; meta: string; parts: { title: string; rows: [string, string?][]; small?: boolean }[] }
export const storyDrawing = (d: StoryDoc): Drawing => ({
  glows: ['#f0eff8', '#c9d6fb', '#cdb5f2'],
  blocks: (g) => [
    text(g, d.title, 68, 600), gap(8), text(g, d.meta, 32, 400), gap(30),
    ...d.parts.flatMap((p) => [headRule, { ...text(g, p.title, 42, 600), keep: true }, { ...gap(16), keep: true }, ...p.rows.map(([a, b]) => (b === undefined ? text(g, a, 36, 400) : row(g, a, b, p.small ? 28 : 36))), gap(14)]),
  ],
})

function paint(list: Block[], height: number, glows: Drawing['glows']): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  // Very long bills are drawn smaller: iPhones refuse pictures above about 16 million dots.
  const scale = Math.min(1, 14_000_000 / (W * height))
  canvas.width = Math.floor(W * scale)
  canvas.height = Math.floor(height * scale)
  const g = canvas.getContext('2d')!
  g.scale(scale, scale)
  g.fillStyle = glows[0]
  g.fillRect(0, 0, W, height)
  for (const [x, y, r, colour] of [[0, 0, 900, glows[1]], [W, 120, 760, glows[2]]] as const) {
    const glow = g.createRadialGradient(x, y, 0, x, y, r)
    glow.addColorStop(0, colour)
    glow.addColorStop(1, `${colour}00`)
    g.fillStyle = glow
    g.fillRect(0, 0, W, height)
  }
  g.fillStyle = 'rgba(255,255,255,.78)'
  g.beginPath()
  g.roundRect(36, 36, W - 72, height - 72, 56)
  g.fill()
  let y = EDGE + 12
  for (const b of list) { b.draw(g, y); y += b.height }
  return canvas
}
const toBlob = (c: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((yes, no) => c.toBlob((b) => (b ? yes(b) : no(new Error('No picture'))), type, 0.92))

/** Draws once for both files. Ready before the tap, because iPhones only open the share sheet straight after one. */
export async function makeFiles(d: Drawing, name: string): Promise<{ image: File; pdf: File }> {
  await Promise.all([document.fonts.load(font(38)), document.fonts.load(font(38, 600))])
  const g = document.createElement('canvas').getContext('2d')!
  const all = d.blocks(g)
  const sum = (l: Block[]) => l.reduce((s, b) => s + b.height, 0)
  const frame = 2 * (EDGE + 12)
  const png = d.pagesOnly ? null : await toBlob(paint(all, Math.max(W, sum(all) + frame), d.glows), 'image/png')
  const pages: Block[][] = [[]]
  for (const b of all) {
    const last = pages[pages.length - 1]!
    if (last.length && sum(last) + b.height > PAGE - frame) {
      const carry: Block[] = []
      while (last.length > 1 && last[last.length - 1]!.keep) carry.unshift(last.pop()!)
      pages.push([...carry.filter((x) => x !== headRule), b])
    }
    else last.push(b)
  }
  const drawn: PdfPage[] = []
  for (const p of pages) {
    const c = paint(p, PAGE, d.glows)
    drawn.push({ jpeg: new Uint8Array(await (await toBlob(c, 'image/jpeg')).arrayBuffer()), width: c.width, height: c.height })
  }
  const pdf = new File([makePdf(drawn)], `${name}.pdf`, { type: 'application/pdf' })
  return { image: png ? new File([png], `${name}.png`, { type: 'image/png' }) : pdf, pdf }
}
