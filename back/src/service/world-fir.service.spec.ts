import { ServiceUnavailableException } from '@nestjs/common'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WorldFirService } from './world-fir.service'

const DAT = [
  '[Countries]',
  'Argentina|SA|Center',
  'United States|K|Center',
  '[Airports]',
  'SBGR|Guarulhos|-23|-46||SBBS|0',
  '[FIRs]',
  'SAEF|Ezeiza||SAEF',
  'SAEF|Ezeiza|EZE|SAEF',
  'SAEF-N|Ezeiza Norte||SAEF-N',
  'KZNY|New York||KZNY',
  'BAIRES|Baires TMA - Ezeiza||BAIRES',
  'SBAZ|Amazonica||SBAZ',
  '[UIRs]',
  'XXXX|Nao e FIR|',
].join('\n')

const square = (lon: number, lat: number) => [
  [lon, lat],
  [lon + 1, lat],
  [lon + 1, lat + 1],
  [lon, lat],
]

const feature = (
  id: string,
  coordinates: unknown,
  type = 'MultiPolygon',
  label: Record<string, string> = {},
) => ({
  type: 'Feature',
  properties: { id, ...label },
  geometry: { type, coordinates },
})

const respond = (features: unknown[], dat = DAT) => {
  return (url: string) =>
    Promise.resolve(
      url.endsWith('Boundaries.geojson')
        ? new Response(JSON.stringify({ features }), { status: 200 })
        : new Response(dat, { status: 200 }),
    )
}

describe('WorldFirService', () => {
  const env = { ...process.env }
  const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>()
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'world-fir-'))
    process.env.NAV_DATA_DIR = dir
    delete process.env.WORLD_FIR_CACHE_HOURS
    fetchMock.mockReset()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(async () => {
    process.env = { ...env }
    await rm(dir, { recursive: true, force: true })
  })

  it('mantem FIRs e descarta setores, areas terminais e o Brasil', async () => {
    fetchMock.mockImplementation(
      respond([
        feature('SAEF', [[square(-60, -35)]]),
        feature('SAEF-N', [[square(-60, -34)]]),
        feature('BAIRES', [[square(-59, -35)]]),
        feature('SBAZ', [[square(-60, -5)]]),
      ]),
    )

    const firs = await new WorldFirService().findAll()

    expect(firs).toEqual([
      {
        id: 'SAEF',
        nome: 'Ezeiza',
        pais: 'Argentina',
        poligonos: [
          [
            [
              [-35, -60],
              [-35, -59],
              [-34, -59],
              [-35, -60],
            ],
          ],
        ],
        rotulo: null,
      },
    ])
  })

  it('guarda o ponto do rotulo informado pelo VATSpy', async () => {
    fetchMock.mockImplementation(
      respond([
        feature('SAEF', [[square(-60, -35)]], 'MultiPolygon', {
          label_lat: '-34.6',
          label_lon: '-59.5',
        }),
      ]),
    )

    const [fir] = await new WorldFirService().findAll()

    expect(fir.rotulo).toEqual([-34.6, -59.5])
  })

  it('guarda as FIRs do Brasil como reserva, fora da lista do mundo', async () => {
    fetchMock.mockImplementation(
      respond([feature('SAEF', [[square(-60, -35)]]), feature('SBAZ', [[square(-60, -5)]])]),
    )

    const service = new WorldFirService()

    expect((await service.findAll()).map((fir) => fir.id)).toEqual(['SAEF'])
    expect((await service.findBrazil()).map((fir) => fir.id)).toEqual(['SBAZ'])
  })

  it('baixa de novo quando o cache e de uma versao antiga', async () => {
    fetchMock.mockImplementation(respond([feature('KZNY', [[square(-74, 40)]])]))
    await new WorldFirService().findAll()

    const cachePath = join(dir, 'build', 'vatspy', 'firs.json')
    const cache = JSON.parse(await readFile(cachePath, 'utf8'))
    delete cache.version
    await writeFile(cachePath, JSON.stringify(cache))

    await new WorldFirService().findAll()

    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('junta as features de mesmo id e resolve pais de prefixo com uma letra', async () => {
    fetchMock.mockImplementation(
      respond([
        feature('KZNY', [[square(-74, 40)]]),
        feature('KZNY', [[square(-60, 35)]]),
      ]),
    )

    const [fir, ...rest] = await new WorldFirService().findAll()

    expect(rest).toHaveLength(0)
    expect(fir.pais).toBe('United States')
    expect(fir.poligonos).toHaveLength(2)
  })

  it('desenha dos dois lados a FIR que cruza o antimeridiano', async () => {
    const ring = [
      [179, 0],
      [-179, 0],
      [-179, 1],
      [179, 1],
      [179, 0],
    ]
    fetchMock.mockImplementation(respond([feature('KZNY', [[ring]])]))

    const [fir] = await new WorldFirService().findAll()

    expect(fir.poligonos).toHaveLength(2)
    expect(fir.poligonos[0][0].map(([, lon]) => lon)).toEqual([179, 181, 181, 179, 179])
    expect(fir.poligonos[1][0].map(([, lon]) => lon)).toEqual([-181, -179, -179, -181, -181])
  })

  it('baixa uma vez so, inclusive depois de reiniciar', async () => {
    fetchMock.mockImplementation(respond([feature('KZNY', [[square(-74, 40)]])]))

    const service = new WorldFirService()
    await Promise.all([service.findAll(), service.findAll()])
    await service.findAll()
    const restarted = await new WorldFirService().findAll()

    expect(restarted.map((fir) => fir.id)).toEqual(['KZNY'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('usa o cache vencido quando o download falha', async () => {
    fetchMock.mockImplementation(respond([feature('KZNY', [[square(-74, 40)]])]))
    await new WorldFirService().findAll()

    process.env.WORLD_FIR_CACHE_HOURS = '0'
    fetchMock.mockReset()
    fetchMock.mockImplementation(() => Promise.resolve(new Response('', { status: 502 })))

    const firs = await new WorldFirService().findAll()

    expect(firs.map((fir) => fir.id)).toEqual(['KZNY'])
    expect(fetchMock).toHaveBeenCalled()
  })

  it('sem cache responde indisponivel e nao grava nada quando o download falha', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response('', { status: 502 })))

    await expect(new WorldFirService().findAll()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    )
    await expect(
      readFile(join(dir, 'build', 'vatspy', 'firs.json'), 'utf8'),
    ).rejects.toThrow()
  })
})
