import { NotamsService } from '../../service/notam.service'
import { NotamZonesService } from './notam-zones.service'

const polygon = {
  numero_notam: 'A1/26', texto_notam: 'P', geometry_type: 'POLYGON', center: null, radius_m: null,
  coords_latlon: [[0, 0], [0, 1], [1, 1], [0, 0]],
}
const circle = {
  numero_notam: 'A2/26', texto_notam: 'C', geometry_type: 'CIRCLE', center: [-15, -47], radius_m: 10_000, coords_latlon: [],
}

function fakeNotams(fetch: () => Promise<any>, fail = 0) {
  const svc = {
    aiswebFailures: 0,
    getAreasNotamAgrupadas: jest.fn(async () => {
      svc.aiswebFailures += fail
      return fetch()
    }),
  }
  return svc
}

describe('NotamZonesService', () => {
  it('converte poligonos e circulos em zonas', async () => {
    const notams = fakeNotams(async () => ({ SBBS: [polygon], SBCW: [circle] }))
    const { zones, warning } = await new NotamZonesService(notams as unknown as NotamsService).current()
    expect(warning).toBeNull()
    expect(zones.map((z) => [z.number, z.fir])).toEqual([['A1/26', 'SBBS'], ['A2/26', 'SBCW']])
    expect(zones[1].polygon).toHaveLength(36)
  })

  it('NOTAM lido continua no desvio', async () => {
    const notams = fakeNotams(async () => ({ SBBS: [] }))
    await new NotamZonesService(notams as unknown as NotamsService).current()
    expect(notams.getAreasNotamAgrupadas).toHaveBeenCalledWith(true)
  })

  it('avisa quando o AISWEB falha', async () => {
    const notams = fakeNotams(async () => ({ SBBS: [] }), 2)
    const { warning } = await new NotamZonesService(notams as unknown as NotamsService).current()
    expect(warning).toMatch(/2 consulta/)
  })

  it('erro inesperado vira aviso, sem derrubar a rota', async () => {
    const notams = fakeNotams(async () => {
      throw new Error('banco fora')
    })
    const { zones, warning } = await new NotamZonesService(notams as unknown as NotamsService).current()
    expect(zones).toEqual([])
    expect(warning).toMatch(/indisponíveis/)
  })

  it('nao espera o AISWEB alem do limite e usa o resultado depois', async () => {
    jest.useFakeTimers()
    let finish: (value: unknown) => void = () => {}
    const notams = fakeNotams(() => new Promise((resolve) => (finish = resolve)))
    const svc = new NotamZonesService(notams as unknown as NotamsService)
    const pending = svc.current()
    await jest.advanceTimersByTimeAsync(6000)
    expect((await pending).warning).toMatch(/carregando/)
    jest.useRealTimers()
    finish({ SBBS: [polygon] })
    await new Promise((resolve) => setImmediate(resolve))
    expect((await svc.current()).zones).toHaveLength(1)
    expect(notams.getAreasNotamAgrupadas).toHaveBeenCalledTimes(1)
  })
})
