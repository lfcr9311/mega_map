export const CHARS = new Map<number, string>([[0, ''], [11, '-']])
for (let i = 0; i < 10; i++) CHARS.set(14 + i, String(i))
for (let i = 0; i < 26; i++) CHARS.set(30 + i, String.fromCharCode(65 + i))

const SHIFTS = [26, 20, 14, 8, 2]

export function decodeIdent(v: number): string {
  let out = ''
  for (const s of SHIFTS) out += CHARS.get((v >>> s) & 0x3f) ?? '?'
  return out.trim()
}

export function decodeName6(rec: Buffer): string {
  const head = decodeIdent(rec.readUInt32BE(0))
  const sixth = CHARS.get((rec.readUInt32BE(4) >>> 26) & 0x3f) ?? ''
  return (head + sixth).trim()
}

export function decodeLat(rec: Buffer, off: number): number {
  const v = rec.readUIntBE(off, 3) / 80000
  return v > 90 ? v - 2 ** 24 / 80000 : v
}

export function decodeLon(rec: Buffer, off: number): number {
  const v = rec.readUIntBE(off, 3) / 40000
  return v > 180 ? v - 2 ** 24 / 40000 : v
}
