import { NavGraph } from '../graph/nav-graph'
import { shortestPath } from '../routing/astar'
import { sampleData } from '../testing/sample-graph'
import { airacDate, isOneWay, parseRoutePage, pickAmendment } from './eaip'
import { applyDirections } from './navgraph-builder'

const point = (ident: string) => `<tr id="${ident}" style="text-align: left" valign="middle"><td>${ident}</td></tr>`
const cell = (sym: string, colspan = 1) =>
  `<td${colspan === 2 ? ' colspan="2"' : ''} style="text-align: center"><span><span style="font-size:40px;">${sym}</span></span></td>`

describe('eAIP', () => {
  const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d)

  it('data do ciclo AIRAC', () => {
    expect(airacDate('2501')).toBe(day(2025, 1, 23))
    expect(airacDate('2607')).toBe(day(2026, 7, 9))
    expect(airacDate('2610')).toBe(day(2026, 10, 1))
    expect(airacDate('2613')).toBe(day(2026, 12, 24))
    expect(() => airacDate('2614')).toThrow()
  })

  it('emenda em vigor, a publicada por ultimo', () => {
    const a = (dir: string, eff: string, pub: string) => {
      const ymd = (s: string) => `{"year": "${s.slice(0, 4)}", "month": "${s.slice(5, 7)}", "day": "${s.slice(8)}"}`
      return `{"publication": ${ymd(pub)}, "effective": ${ymd(eff)}, "dir": "${dir}"}`
    }
    const html = `var amdts = [${[
      a('A 18', '2026-10-01', '2026-08-06'), a('20', '2026-10-01', '2026-09-10'),
      a('A 21', '2026-10-29', '2026-09-24'), a('A 16', '2026-09-03', '2026-07-09'),
    ].join(', ')}]\n const months = {}`
    expect(pickAmendment(html, day(2026, 10, 1))).toBe('20')
    expect(pickAmendment(html, day(2026, 10, 15))).toBe('20')
    expect(pickAmendment(html, day(2026, 10, 29))).toBe('A 21')
  })

  it('le o sentido da ENR 3.2', () => {
    const page = [
      point('AAA'), cell('↓'), cell('↑'),
      point('BBB'), cell('↓'), cell('x'),
      point('CCC'), cell('↑', 2),
      point('DDD'),
    ].join('')
    const { segments, problems } = parseRoutePage(page, 'UX1')
    expect(problems).toEqual([])
    expect(segments).toEqual([
      { route: 'UX1', start: 'AAA', end: 'BBB', forward: true, backward: true },
      { route: 'UX1', start: 'BBB', end: 'CCC', forward: true, backward: false },
      { route: 'UX1', start: 'CCC', end: 'DDD', forward: false, backward: true },
    ])
    expect(segments.map(isOneWay)).toEqual([false, true, true])
  })

  it('reporta linhas estranhas', () => {
    const { problems } = parseRoutePage(point('AAA') + cell('↓') + point('BBB') + cell('?') + cell('↓') + point('CCC'), 'UX1')
    expect(problems).toHaveLength(2)
  })

  it('sentido da AIP vale no roteamento', () => {
    const g = sampleData()
    const rep = applyDirections(g, [
      { route: 'UX1', start: 'W3', end: 'W2', forward: true, backward: false },
      { route: 'UX1', start: 'W2', end: 'W1', forward: true, backward: false },
      { route: 'UX1', start: 'W9', end: 'W1', forward: true, backward: true },
    ])
    expect([rep.one_way, rep.marked, rep.missing]).toEqual([2, 2, ['UX1 W9-W1']])
    expect(g.e.slice(0, 2).map((e) => e[4])).toEqual(['<', '<'])
    const ng = new NavGraph(g)
    const names = (a: number, b: number) => shortestPath(ng, a, b)!.path.map((i) => ng.idents[i])
    expect(names(0, 4)).toEqual(['AAAA', 'W1', 'W4', 'W5', 'W3', 'BBBB'])
    expect(names(4, 0)).toEqual(['BBBB', 'W3', 'W2', 'W1', 'AAAA'])
  })
})
