export interface PdfPage { jpeg: Uint8Array; width: number; height: number }

/** A small PDF writer: each A4 page is one full-page picture. Saves adding a whole PDF library to the app. */
export function makePdf(pages: PdfPage[]): Uint8Array<ArrayBuffer> {
  const [W, H] = [595, 842]
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let size = 0
  const put = (x: string | Uint8Array) => {
    const b = typeof x === 'string' ? Uint8Array.from(x, (c) => c.charCodeAt(0)) : x
    parts.push(b)
    size += b.length
  }
  const obj = (id: number, body: string, stream?: Uint8Array) => {
    offsets[id] = size
    put(`${id} 0 obj\n${body}\n`)
    if (stream) { put('stream\n'); put(stream); put('\nendstream\n') }
    put('endobj\n')
  }
  put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`)
  pages.forEach((p, i) => {
    const id = 3 + i * 3
    const draw = Uint8Array.from(`q ${W} 0 0 ${H} 0 0 cm /P Do Q`, (c) => c.charCodeAt(0))
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /P ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`)
    obj(id + 1, `<< /Length ${draw.length} >>`, draw)
    obj(id + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg)
  })
  const start = size
  put(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`)
  for (const o of offsets.slice(1)) put(`${String(o).padStart(10, '0')} 00000 n \n`)
  put(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`)
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
