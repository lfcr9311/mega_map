import { CHARS, decodeIdent, decodeLat, decodeLon, decodeName6 } from './primitives'

const CODE = new Map([...CHARS].filter(([, v]) => v).map(([k, v]) => [v, k]))

function encode(ident: string): number {
  let v = 0
  ;[26, 20, 14, 8, 2].forEach((shift, i) => {
    v = (v + (CODE.get(ident[i]) ?? 0) * 2 ** shift) >>> 0
  })
  return v
}

describe('primitivas FMS', () => {
  it('ident ida e volta', () => {
    for (const ident of ['SBGR', 'UZ2', 'A-1', 'ALON1']) expect(decodeIdent(encode(ident))).toBe(ident)
  })

  it('sexto caractere do nome', () => {
    const rec = Buffer.alloc(8)
    rec.writeUInt32BE(encode('ALON1'), 0)
    rec.writeUInt32BE(CODE.get('B')! * 2 ** 26, 4)
    expect(decodeName6(rec)).toBe('ALON1B')
  })

  it('sul e oeste por complemento', () => {
    const rec = Buffer.alloc(6)
    rec.writeUIntBE((Math.round(-23.4356 * 80000) + 2 ** 24) % 2 ** 24, 0, 3)
    rec.writeUIntBE((Math.round(-46.4731 * 40000) + 2 ** 24) % 2 ** 24, 3, 3)
    expect(decodeLat(rec, 0)).toBeCloseTo(-23.4356, 3)
    expect(decodeLon(rec, 3)).toBeCloseTo(-46.4731, 3)
  })
})
