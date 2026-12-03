import { zonesNearRoute } from './planner.controller'

describe('zonesNearRoute', () => {
  const rota = [
    { lat: -23, lon: -46 },
    { lat: -8, lon: -35 },
  ]

  it('mantem so as zonas no corredor da rota', () => {
    const perto = { id: 'A1', polygon: [[-15, -40], [-15, -39], [-14, -39]] as [number, number][] }
    const longe = { id: 'B2', polygon: [[-30, -60], [-30, -59], [-29, -59]] as [number, number][] }

    expect(zonesNearRoute(rota, [perto, longe]).map((z) => z.id)).toEqual(['A1'])
  })

  it('sem pontos nao devolve nada', () => {
    expect(zonesNearRoute([], [{ id: 'A1', polygon: [[0, 0], [0, 1], [1, 1]] }])).toEqual([])
  })
})
