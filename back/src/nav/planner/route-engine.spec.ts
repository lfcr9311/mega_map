import { sampleGraph } from '../testing/sample-graph'
import { NavRequestError, RouteEngine } from './route-engine'

describe('RouteEngine', () => {
  const graph = sampleGraph()
  const engine = new RouteEngine(graph)

  it('rota com procedimentos e altitudes', () => {
    const out = engine.route({ origin: 'AAAA', destination: 'BBBB', runway_dep: '09', runway_arr: '27', sid: 'auto', star: 'auto' })
    expect(out.points.map((p) => p.ident)).toEqual(['AAAA', 'R1', 'S1', 'W1', 'W2', 'W3', 'T1', 'R2', 'BBBB'])
    expect(out.sid!.chain.map((p) => p.ident)).toEqual(['AAAA', 'R1', 'S1', 'W1'])
    expect(out.points.find((p) => p.ident === 'R2')!.altitude).toEqual({ ft: 1500, desc: 'B' })
    expect(out.legs[3].airway).toBe('UX1')
  })

  it('pedido invalido vira 422', () => {
    expect(() => engine.route({ origin: 'XXXX', destination: 'BBBB' })).toThrow(NavRequestError)
  })

  it('zonas entram no desvio, salvo com avoid_notams=false', () => {
    const zones = [{ id: 'N1', polygon: [[0.3, 1.6], [0.3, 2.4], [-0.3, 2.4], [-0.3, 1.6]] as [number, number][] }]
    expect(engine.route({ origin: 'AAAA', destination: 'BBBB' }, zones).points.map((p) => p.ident)).not.toContain('W2')
    expect(
      engine.route({ origin: 'AAAA', destination: 'BBBB', avoid_notams: false }, zones).points.map((p) => p.ident),
    ).toContain('W2')
  })

  it('annotate resolve ident, id e coordenada', () => {
    const out = engine.annotate([{ id: 0 }, { ident: 'w2' }, { ident: 'DEV', lat: 0.5, lon: 2.5 }, { id: 4 }])
    expect(out.points.map((p) => p.kind)).toEqual(['A', 'W', 'V', 'A'])
    expect(out.points[2].id).toBeNull()
    expect(out.km).toBeGreaterThan(0)
  })

  it('annotate recusa aerodromo no meio e informa o indice', () => {
    let error: NavRequestError | null = null
    try {
      engine.annotate([{ id: 0 }, { ident: 'BBBB' }, { id: 4 }])
    } catch (e) {
      error = e as NavRequestError
    }
    expect(error?.status).toBe(422)
    expect(error?.index).toBe(1)
    expect(error?.message).toMatch(/aeródromo/)
  })

  it('trecho de aerovia por designador', () => {
    expect(graph.airwaySegment('UX1', 'W1', 'W3')).toEqual([1, 2, 3])
    expect(graph.airwaySegment('UX1', 'W3', 'W1')).toEqual([3, 2, 1])
    expect(graph.airwaySegment('UX1', 'W1', 'W5')).toBeNull()
    expect(graph.hasAirway('NOPE')).toBe(false)
  })

  it('annotate recusa a perna que entra na FIR e informa o indice', () => {
    const firs = [{ id: 'F1', polygon: [[0.3, 1.6], [0.3, 2.4], [-0.3, 2.4], [-0.3, 1.6]] as [number, number][] }]
    let error: NavRequestError | null = null
    try {
      engine.annotate([{ id: 0 }, { ident: 'W1' }, { ident: 'W2' }, { id: 4 }], null, firs)
    } catch (e) {
      error = e as NavRequestError
    }
    expect(error?.status).toBe(422)
    expect(error?.index).toBe(2)
    expect(error?.message).toMatch(/W1 → W2 entra na FIR F1/)
    expect(engine.annotate([{ id: 0 }, { ident: 'W2' }, { id: 4 }]).points).toHaveLength(3)
  })

  it('rota evita a FIR mesmo com avoid_notams=false', () => {
    const firs = [{ id: 'F1', polygon: [[0.3, 1.6], [0.3, 2.4], [-0.3, 2.4], [-0.3, 1.6]] as [number, number][] }]
    const out = engine.route({ origin: 'AAAA', destination: 'BBBB', avoid_notams: false }, [], firs)
    expect(out.points.map((p) => p.ident)).not.toContain('W2')
  })
})
