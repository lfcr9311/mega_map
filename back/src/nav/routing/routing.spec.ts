import { airwayLevel, isVirtual, NavGraph, PathPoint } from '../graph/nav-graph'
import { EDGES, km, NODES, PROCS, RUNWAYS, sampleGraph } from '../testing/sample-graph'
import { costsFrom, shortestPath } from './astar'
import { Avoidance, AvoidZone, ForbiddenAreas } from './avoidance'
import { AUTO, PlanningError, RoutePlanner } from './planner'
import { procedureOptions, SID, STAR } from './procedures'

const idents = (g: NavGraph, path: PathPoint[]) => path.map((p) => g.ident(p))

describe('routing', () => {
  const graph = sampleGraph()
  const planner = new RoutePlanner(graph)

  it('prefere a aerovia direta', () => {
    expect(idents(graph, shortestPath(graph, 0, 4)!.path)).toEqual(['AAAA', 'W1', 'W2', 'W3', 'BBBB'])
  })

  it('no bloqueado forca o desvio', () => {
    const { path } = shortestPath(graph, 0, 4, new Set([2]))!
    expect(path).not.toContain(2)
    expect(path).toContain(5)
  })

  it('Dijkstra multi-alvo bate com o A*', () => {
    expect(costsFrom(graph, 1, [3, 4]).get(4)).toBeCloseTo(shortestPath(graph, 1, 4)!.cost)
  })

  it('designador da perna', () => {
    expect(graph.airwayBetween(1, 2)).toBe('UX1')
    expect(graph.airwayBetween(2, 1)).toBe('UX1')
    expect(graph.airwayBetween(0, 1)).toBe('')
  })

  it('cadeia do procedimento junta o fixo comum', () => {
    const sid = procedureOptions(graph, 'AAAA', SID)[0]
    const star = procedureOptions(graph, 'BBBB', STAR)[0]
    expect(sid.key).toBe('SID1A.W1')
    expect(sid.servesRunway('09')).toBe(true)
    expect(sid.chain('09')).toEqual([7, 8, 1])
    expect(star.chain('27')).toEqual([3, 9, 10])
    expect([...sid.altitudeConstraints('09')]).toEqual([[1, [9000, '-']], [8, [3000, '+']]])
  })

  it('plano com procedimentos automaticos', () => {
    const res = planner.plan({ origin: 'AAAA', destination: 'BBBB', runwayDep: '09', runwayArr: '27', sid: AUTO, star: AUTO })
    expect(idents(graph, res.points)).toEqual(['AAAA', 'R1', 'S1', 'W1', 'W2', 'W3', 'T1', 'R2', 'BBBB'])
    expect(res.sid!.key).toBe('SID1A.W1')
    expect(res.star!.key).toBe('STR1A.W3')
    expect(res.sidChain).toEqual([0, 7, 8, 1])
    expect(res.starChain).toEqual([3, 9, 10, 4])
    expect(res.altitudes.get(10)).toEqual([1500, 'B'])
  })

  it('erros de planejamento', () => {
    expect(() => planner.plan({ origin: 'XXXX', destination: 'BBBB' })).toThrow(/não está no banco/)
    expect(() => planner.plan({ origin: 'AAAA', destination: 'AAAA' })).toThrow(/mesmo aeródromo/)
    expect(() => planner.plan({ origin: 'AAAA', destination: 'BBBB', sid: 'NOPE.X' })).toThrow(/não existe/)
  })

  it('auto sem pista compativel avisa', () => {
    const res = planner.plan({ origin: 'AAAA', destination: 'BBBB', runwayDep: '27', sid: AUTO })
    expect(res.sid).toBeNull()
    expect(res.warnings.some((w) => w.includes('RW27'))).toBe(true)
  })

  it('miolo editado e preservado', () => {
    const res = planner.plan({
      origin: 'AAAA',
      destination: 'BBBB',
      edited: { path: [0, 1, 5, 6, 3, 4], fallback: [1, 5] },
    })
    expect(idents(graph, res.points)).toEqual(['AAAA', 'W1', 'W4', 'W5', 'W3', 'BBBB'])
  })

  it('desvio tira a rota da area', () => {
    const zone = new AvoidZone('N1', [[0.3, 1.6], [0.3, 2.4], [-0.3, 2.4], [-0.3, 1.6]])
    const av = new Avoidance(graph, [zone])
    expect([...av.blocked]).toEqual([2])
    const res = planner.plan({ origin: 'AAAA', destination: 'BBBB' }, av)
    expect(av.pathCrosses(res.points)).toBe(false)
    expect(res.points).not.toContain(2)
  })

  it('sem desvio por aerovia, usa coordenada de escape', () => {
    const zone = new AvoidZone('N2', [[0.2, 1.4], [0.2, 1.6], [-1.2, 1.6], [-1.2, 1.4]])
    const av = new Avoidance(graph, [zone])
    const res = planner.plan({ origin: 'AAAA', destination: 'BBBB' }, av)
    expect(res.avoidanceApplied).toBe(true)
    expect(res.points.some((p) => isVirtual(p) && p.ident === 'WPTA1')).toBe(true)
    expect(av.pathCrosses(res.points)).toBe(false)
  })

  it('nivel pelo designador', () => {
    expect(airwayLevel('UM465')).toBe('H')
    expect(airwayLevel('UZ2')).toBe('H')
    expect(airwayLevel('W12')).toBe('L')
    expect(airwayLevel('')).toBe('')
  })

  it('nivel restringe as aerovias', () => {
    expect(idents(graph, shortestPath(graph, 0, 4, undefined, 'L')!.path)).toEqual(['AAAA', 'W1', 'W4', 'W5', 'W3', 'BBBB'])
    expect(idents(graph, shortestPath(graph, 0, 4, undefined, 'H')!.path)).toEqual(['AAAA', 'W1', 'W2', 'W3', 'BBBB'])
  })

  it('nivel sem rota recusa', () => {
    const onlyHigh = new NavGraph({ n: NODES, e: EDGES.filter((e) => e[3] !== 'W12'), p: PROCS, r: RUNWAYS })
    expect(() => new RoutePlanner(onlyHigh).plan({ origin: 'AAAA', destination: 'BBBB', level: 'L' })).toThrow(PlanningError)
    expect(() => new RoutePlanner(onlyHigh).plan({ origin: 'AAAA', destination: 'BBBB', level: 'L' })).toThrow(/aerovias de baixa/)
  })

  it('plano de baixa com procedimentos', () => {
    const res = planner.plan({ origin: 'AAAA', destination: 'BBBB', runwayDep: '09', runwayArr: '27', sid: AUTO, star: AUTO, level: 'L' })
    expect(idents(graph, res.points)).toEqual(['AAAA', 'R1', 'S1', 'W1', 'W4', 'W5', 'W3', 'T1', 'R2', 'BBBB'])
  })

  it('aeroporto nunca e ponto intermediario', () => {
    const nodes = [...NODES, ['CCCC', 0, 2, 'A', 'CCCC'] as (typeof NODES)[number]]
    const edges = [...EDGES.filter((e) => e[3] !== 'UX1'), [11, 1, km(1, 2), ''], [11, 3, km(2, 3), '']] as typeof EDGES
    const g = new NavGraph({ n: nodes, e: edges, p: PROCS, r: RUNWAYS })
    expect(idents(g, shortestPath(g, 0, 4)!.path)).toEqual(['AAAA', 'W1', 'W4', 'W5', 'W3', 'BBBB'])
    expect(costsFrom(g, 1, [3]).get(3)).toBeCloseTo(km(1, 5) + km(5, 6) + km(6, 3))
    expect(shortestPath(g, 0, 11)!.path.at(-1)).toBe(11)
  })

  describe('FIR a evitar', () => {
    const box = (id: string, south: number, north: number, west: number, east: number) =>
      new AvoidZone(id, [[south, west], [north, west], [north, east], [south, east]])
    const fir = (...zones: AvoidZone[]) => new ForbiddenAreas(graph, zones)

    it('tira do caminho os nos de dentro', () => {
      const res = planner.plan({ origin: 'AAAA', destination: 'BBBB' }, null, fir(box('F1', -0.3, 0.3, 1.6, 2.4)))
      expect(idents(graph, res.points)).toEqual(['AAAA', 'W1', 'W4', 'W5', 'W3', 'BBBB'])
    })

    it('recusa perna que atravessa a FIR com as duas pontas fora', () => {
      const res = planner.plan({ origin: 'AAAA', destination: 'BBBB' }, null, fir(box('F2', -0.1, 0.1, 1.45, 1.55)))
      expect(res.points).not.toContain(2)
      expect(res.points.some(isVirtual)).toBe(false)
    })

    it('sem caminho fora da FIR recusa em vez de atravessar', () => {
      const wall = fir(box('F3', -2, 2, 1.45, 1.55))
      expect(() => planner.plan({ origin: 'AAAA', destination: 'BBBB' }, null, wall)).toThrow(/evitando F3/)
    })

    it('recusa origem ou destino dentro da FIR', () => {
      const f = fir(box('F4', -0.5, 0.5, -0.5, 0.5))
      expect(() => planner.plan({ origin: 'AAAA', destination: 'BBBB' }, null, f)).toThrow(/AAAA fica dentro da FIR F4/)
      expect(() => planner.plan({ origin: 'BBBB', destination: 'AAAA' }, null, f)).toThrow(/AAAA fica dentro da FIR F4/)
    })

    it('procedimento que entra na FIR sai da rota', () => {
      const f = fir(box('F5', 0.05, 0.3, 3.4, 3.6))
      const res = planner.plan(
        { origin: 'AAAA', destination: 'BBBB', runwayDep: '09', runwayArr: '27', sid: AUTO, star: 'STR1A.W3' },
        null,
        f,
      )
      expect(res.star).toBeNull()
      expect(res.sid!.key).toBe('SID1A.W1')
      expect(res.warnings.some((w) => w.includes('STR1A.W3'))).toBe(true)
      expect(f.pathHit(res.points)).toBeNull()
    })

    it('rota editada que entra na FIR e refeita', () => {
      const f = fir(box('F6', -0.3, 0.3, 1.6, 2.4))
      const res = planner.plan(
        { origin: 'AAAA', destination: 'BBBB', edited: { path: [0, 1, 2, 3, 4], fallback: [1, 4] } },
        null,
        f,
      )
      expect(res.points).not.toContain(2)
      expect(res.warnings.some((w) => w.includes('edições descartadas'))).toBe(true)
    })

    it('desvio de NOTAM nao pode entrar na FIR', () => {
      const notam = new Avoidance(graph, [new AvoidZone('N1', [[0.3, 1.6], [0.3, 2.4], [-0.3, 2.4], [-0.3, 1.6]])])
      const f = fir(box('F7', -1.5, -0.5, 1, 3))
      const res = planner.plan({ origin: 'AAAA', destination: 'BBBB' }, notam, f)
      expect(f.pathHit(res.points)).toBeNull()
      expect(res.points).not.toContain(5)
    })

    it('perna no antimeridiano nao vira reta dando a volta no mundo', () => {
      const f = new ForbiddenAreas(graph, [box('F8', -1, 1, -10, 10), box('F9', -1, 1, -180, -179.5)])
      expect(f.segmentHit([0, 179], [0, 178])).toBeNull()
      expect(f.segmentHit([0, 179], [0, -179])!.id).toBe('F9')
      expect(new ForbiddenAreas(graph, [box('F8', -1, 1, -10, 10)]).segmentHit([0, 179], [0, -179])).toBeNull()
    })
  })
})
