import { haversineKm } from '../geo'
import { GraphData, GraphEdge, GraphNode, GraphProc, GraphRunway, NavGraph } from '../graph/nav-graph'

export const NODES: GraphNode[] = [
  ['AAAA', 0, 0, 'A', 'AAAA'],
  ['W1', 0, 1, 'W', ''],
  ['W2', 0, 2, 'W', ''],
  ['W3', 0, 3, 'W', ''],
  ['BBBB', 0, 4, 'A', 'BBBB'],
  ['W4', -1, 1.5, 'W', ''],
  ['W5', -1, 2.5, 'W', ''],
  ['R1', 0, 0.05, 'P', ''],
  ['S1', 0.1, 0.5, 'P', ''],
  ['T1', 0.1, 3.5, 'P', ''],
  ['R2', 0, 3.95, 'P', ''],
]

export const km = (a: number, b: number) => haversineKm(NODES[a][1], NODES[a][2], NODES[b][1], NODES[b][2])

export const EDGES: GraphEdge[] = [
  [1, 2, km(1, 2), 'UX1'], [2, 3, km(2, 3), 'UX1'],
  [1, 5, km(1, 5), 'W12'], [5, 6, km(5, 6), 'W12'], [6, 3, km(6, 3), 'W12'],
  [0, 1, km(0, 1), ''], [4, 3, km(4, 3), ''],
]

export const PROCS: Record<string, GraphProc[]> = {
  AAAA: [
    ['S', 'SID1A', 'RW09', [[7, 'IF', 0, ''], [8, 'TF', 3000, '+']]],
    ['S', 'SID1A', 'W1', [[8, 'TF', 0, ''], [1, 'TF', 9000, '-']]],
  ],
  BBBB: [
    ['T', 'STR1A', 'W3', [[3, 'IF', 0, ''], [9, 'TF', 5000, '']]],
    ['T', 'STR1A', 'RW27', [[9, 'TF', 0, ''], [10, 'TF', 1500, 'B']]],
  ],
}

export const RUNWAYS: Record<string, GraphRunway[]> = { AAAA: [[90, 9000, 100]], BBBB: [[270, 8000, 200]] }

export const sampleData = (): GraphData => ({
  n: NODES,
  e: EDGES.map((e) => [...e] as GraphEdge),
  p: PROCS,
  r: RUNWAYS,
})

export const sampleGraph = () => new NavGraph(sampleData(), { cycle: 'TEST' })
