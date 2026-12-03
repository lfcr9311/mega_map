import { FirService } from '../../service/fir.service'
import { WorldFirService } from '../../service/world-fir.service'
import { AvoidFirsService } from './avoid-firs.service'

const ring: [number, number][] = [[0, 0], [0, 1], [1, 1]]

describe('AvoidFirsService', () => {
  const world = { findAll: jest.fn() }
  const decea = { findAll: jest.fn() }
  const service = new AvoidFirsService(world as unknown as WorldFirService, decea as unknown as FirService)

  beforeEach(() => {
    world.findAll.mockReset().mockResolvedValue([{ id: 'SKED', nome: 'Bogota', pais: 'CO', poligonos: [[ring], [ring]] }])
    decea.findAll.mockReset().mockResolvedValue([{ id: 'fir.1', ident: 'SBAZ', coords_latlon: ring }])
  })

  it('sem FIR nao consulta nada', async () => {
    await expect(service.zones([' ', ''])).resolves.toEqual([])
    expect(world.findAll).not.toHaveBeenCalled()
  })

  it('junta DECEA e mundo, com um poligono por zona e sem diferenciar caixa', async () => {
    const zones = await service.zones(['sked', 'SBAZ', 'SKED'])
    expect(zones.map((z) => z.id)).toEqual(['SKED', 'SKED', 'SBAZ'])
  })

  it('so consulta o DECEA quando falta alguma FIR', async () => {
    await service.zones(['SKED'])
    expect(decea.findAll).not.toHaveBeenCalled()
  })

  it('codigo desconhecido e recusado', async () => {
    await expect(service.zones(['XXXX'])).rejects.toThrow('FIR não encontrada: XXXX')
  })

  it('fonte fora do ar recusa em vez de calcular sem a FIR', async () => {
    decea.findAll.mockRejectedValue(new Error('fetch failed'))
    await expect(service.zones(['SBAZ'])).rejects.toThrow(/FIRs do DECEA/)
  })
})
