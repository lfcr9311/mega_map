import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FirService } from './fir.service'
import { WorldFirService } from './world-fir.service'

const XML = `
<wfs:FeatureCollection>
  <ICA:fir fid="fir.1">
    <ICA:ident>SBAZ</ICA:ident>
    <ICA:nam>AMAZONICA</ICA:nam>
    <ICA:icaocode>SBAZ</ICA:icaocode>
    <ICA:geom><gml:coordinates>-60,-5 -59,-5 -59,-4 -60,-5</gml:coordinates></ICA:geom>
  </ICA:fir>
</wfs:FeatureCollection>`

const vatspyBrazil = {
  findBrazil: jest.fn().mockResolvedValue([
    {
      id: 'SBRE',
      nome: 'Recife',
      pais: 'Brazil',
      rotulo: null,
      poligonos: [
        [[[-8, -35], [-8, -34], [-7, -34]]],
        [[[-1, -30], [-1, -29.9], [-0.9, -29.9]]],
      ],
    },
  ]),
} as unknown as WorldFirService

describe('FirService', () => {
  const env = { ...process.env }
  const fetchMock = jest.fn<Promise<Response>, [string, RequestInit?]>()
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'fir-'))
    process.env.NAV_DATA_DIR = dir
    fetchMock.mockReset()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  afterEach(async () => {
    process.env = { ...env }
    await rm(dir, { recursive: true, force: true })
  })

  it('usa o DECEA e grava a resposta em disco', async () => {
    fetchMock.mockResolvedValue(new Response(XML, { status: 200 }))

    const firs = await new FirService(vatspyBrazil).findAll()
    expect(firs).toHaveLength(1)
    expect(firs[0]).toMatchObject({ ident: 'SBAZ', fonte: 'DECEA' })

    fetchMock.mockResolvedValue(new Response('', { status: 403 }))
    const depois = await new FirService(vatspyBrazil).findAll()
    expect(depois[0]).toMatchObject({ ident: 'SBAZ', fonte: 'DECEA' })
  })

  it('sem DECEA e sem cache usa o maior poligono de cada FIR do VATSpy', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 403 }))

    const firs = await new FirService(vatspyBrazil).findAll()

    expect(firs).toHaveLength(1)
    expect(firs[0]).toMatchObject({ ident: 'SBRE', fonte: 'VATSpy' })
    expect(firs[0].coords_latlon[0]).toEqual([-8, -35])
    expect(firs[0].coords_latlon.at(-1)).toEqual([-8, -35])
  })

  it('prefere o cache em disco a reserva do VATSpy', async () => {
    await mkdir(join(dir, 'build', 'decea'), { recursive: true })
    await writeFile(
      join(dir, 'build', 'decea', 'firs.json'),
      JSON.stringify({
        fetchedAt: '2026-01-01T00:00:00Z',
        firs: [{ id: 'x', ident: 'SBCW', nome: 'Curitiba', icaocode: 'SBCW', relatedfir: '', tipo: '', coords_latlon: [], fonte: 'DECEA' }],
      }),
    )
    fetchMock.mockResolvedValue(new Response('', { status: 403 }))

    const firs = await new FirService(vatspyBrazil).findAll()

    expect(firs.map((fir) => fir.ident)).toEqual(['SBCW'])
  })
})
