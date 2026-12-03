import { NotamsService } from './notam.service'
import { NotamClassifier } from './parsing/notam-classifier'
import { NotamGeometry } from './parsing/notam-geometry'
import { RplParser } from './parsing/rpl-parser'
import { WaypointRowParser } from './parsing/waypoint-row'
import type { AeroportoModel, AiswebItemModel, WaypointModel } from '../models/notams/aisweb-response.model'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

const service = new NotamsService({} as Any, {} as Any, {} as Any, {} as Any, {} as Any, {} as Any, {} as Any) as Any
const classifier = new NotamClassifier()
const geometry = new NotamGeometry(classifier) as Any
const rpl = new RplParser() as Any
const waypointParser = new WaypointRowParser()

const impl = {
  geometria: (item: Partial<AiswebItemModel>) => geometry.extractGeometryFromItem(item),
  deveDesenhar: (item: Partial<AiswebItemModel>) => classifier.shouldPlotNotamArea(item as AiswebItemModel),
  tipoDeArea: (item: Partial<AiswebItemModel>) => classifier.inferAreaType(item as AiswebItemModel),
  dataNotam: (raw: string) => service.parseNotamDate(raw),
  registrosRpl: (texto: string) => rpl.parseRplRecords(texto),
  registroRpl: (registro: string, a: Map<string, AeroportoModel>, w: Map<string, WaypointModel>) =>
    rpl.parseRplRecord(registro, a, w),
  linhaCsvRpl: (linha: string[], a: Map<string, AeroportoModel>, w: Map<string, WaypointModel>) =>
    rpl.parseRplCsvRow(linha, a, w),
  linhasCsvRpl: (csv: string) => rpl.parseRplCsvRows(csv),
  normalizarHora: (v: string) => rpl.normalizeTime(v),
  somarMinutos: (hhmm: string, min: number) => rpl.addMinutesToHhmm(hhmm, min),
  somarHoras: (a: string, b: string) => rpl.sumHhmm(a, b),
  velocidade: (v: string) => rpl.parseSpeedKt(v),
  nivel: (v: string) => rpl.extractFlightLevel(v),
  tempoDecorrido: (v: string) => rpl.parseElapsedTimeToMinutes(v),
  limparRota: (tokens: string[]) => rpl.cleanupRouteTokens(tokens),
  linhaWaypoint: (linha: unknown[]) => waypointParser.parseWaypointRow(linha),
}

const r = (valor: unknown): unknown =>
  JSON.parse(JSON.stringify(valor, (_k, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)))

const aeroportos = new Map<string, AeroportoModel>([
  ['SBGR', { icao: 'SBGR', latitude: -23.4356, longitude: -46.4731 }],
  ['SBRF', { icao: 'SBRF', latitude: -8.1265, longitude: -34.9236 }],
  ['SBKP', { icao: 'SBKP', latitude: -23.0069, longitude: -47.1344 }],
])
const waypoints = new Map<string, WaypointModel>([
  ['NIBRU', { ident: 'NIBRU', latitude: -21.5, longitude: -44.9 }],
  ['KEVUN', { ident: 'KEVUN', latitude: -12.1, longitude: -38.7 }],
])

describe('caracterizacao: geometria do NOTAM', () => {
  const casos: Record<string, Partial<AiswebItemModel>> = {
    'poligono no texto E': {
      cod: 'QRTCA',
      e: 'AREA RESTRITA DELIMITADA PELOS PONTOS 233000S/0463000W 233000S/0460000W 230000S/0460000W 230000S/0463000W',
    },
    'poligono sem barra e com decimais': {
      cod: 'QRDCA',
      e: 'PONTOS 101530.5S0451020.25W 101530S0441020W 091530S0441020W',
    },
    'arco no texto E': {
      cod: 'QRTCA',
      e:
        'AREA COMPREENDIDA ENTRE 233000S/0463000W 233000S/0460000W AO LONGO DE UM ARCO NO SENTIDO HORARIO ' +
        'DE 10NM DE RAIO COM CENTRO EM 232000S/0461500W 231000S/0460000W 230000S/0463000W',
    },
    'fronteira terrestre nao suportada': {
      cod: 'QRTCA',
      e: 'AREA 100000S/0600000W 100000S/0590000W SEGUINDO A FRONTEIRA TERRESTRE ATE 090000S/0600000W',
    },
    'circulo no campo geo': { cod: 'QRDCA', e: 'AREA CIRCULAR', geo: '2330S04630W010' },
    'geojson no campo geo': {
      cod: 'QRTCA',
      geo: JSON.stringify({ type: 'Polygon', coordinates: [[[-46, -23], [-45, -23], [-45, -22], [-46, -23]]] }),
    },
    'wkt no campo geo': { cod: 'QRTCA', geo: 'POLYGON((-46 -23, -45 -23, -45 -22, -46 -23))' },
    'q-code ignorado': { cod: 'QAFTT', e: 'PONTOS 233000S/0463000W 233000S/0460000W 230000S/0460000W' },
    'sem geometria': { cod: 'QMRLC', e: 'RWY 09/27 FECHADA' },
  }

  for (const [nome, item] of Object.entries(casos)) {
    it(nome, () => expect(r(impl.geometria(item))).toMatchSnapshot())
  }
})

describe('caracterizacao: classificacao do NOTAM', () => {
  const itens: Partial<AiswebItemModel>[] = [
    { cod: 'QRTCA', e: 'AREA RESTRITA TEMPORARIA' },
    { cod: 'QRDCA', e: 'AREA PERIGOSA ATIVA' },
    { cod: 'QRPCA', e: 'AREA PROIBIDA' },
    { cod: 'QRRCA', e: 'AREA RESTRITA ATIVA' },
    { cod: 'QWMLW', e: 'EXERCICIO MILITAR NA AREA DELIMITADA' },
    { cod: 'QMRLC', e: 'RWY FECHADA' },
    { cod: 'QAFTT', e: 'AREA DE TESTE' },
    { cod: 'QOBCE', e: 'OBSTACULO' },
    { cod: 'QRTCA', c: 'PERM', e: 'AREA RESTRITA' },
  ]

  it('deve desenhar e tipo de area', () => {
    expect(itens.map((item) => [item.cod, item.c ?? '', impl.deveDesenhar(item), impl.tipoDeArea(item)])).toMatchSnapshot()
  })

  it('datas do NOTAM', () => {
    expect(['2610241430', '2610241430EST', 'PERM', 'UFN', '', '2026-10-24T14:30:00Z', 'lixo'].map((v) => [v, impl.dataNotam(v)?.toISOString() ?? null])).toMatchSnapshot()
  })
})

describe('caracterizacao: RPL', () => {
  const linha =
    '+;221026;281026;1;2;3;4;5;6;0;AZU2000;A321;M;SBGR;2200;N0459;F350;NIBRU UZ171 KEVUN;SBRF;0257;EQPT/SDE3FGIRWY/LB1;;'

  it('linha CSV do RPL', () => {
    const [cols] = impl.linhasCsvRpl(linha)
    expect(cols).toMatchSnapshot('colunas')
    expect(r(impl.linhaCsvRpl(cols, aeroportos, waypoints))).toMatchSnapshot('rota')
  })

  it('registros do RPL em texto', () => {
    const texto = [
      'PLANOS DE VOO REPETITIVOS',
      '221026 281026 1234560 AZU2001 A321 M SBKP2200 N0459 F350 NIBRU UZ171 KEVUN SBRF0257 EQPT/SDE3FGIRWY',
      '221026 281026 0000067 AZU2002 E295 M SBRF1000 N0440 F330 KEVUN NIBRU SBGR0300',
      '  CONTINUACAO EET/SBRE0109',
    ].join('\n')

    const registros = impl.registrosRpl(texto)
    expect(registros).toMatchSnapshot('registros')
    expect(r(registros.map((reg: string) => impl.registroRpl(reg, aeroportos, waypoints)))).toMatchSnapshot('rotas')
  })

  it('horarios, velocidade, nivel e rota', () => {
    expect({
      hora: ['2200', '930', '0930Z', '22:00', '', 'abc'].map(impl.normalizarHora),
      somarMinutos: [['2200', 177], ['2350', 20], ['0000', 1440]].map(([h, m]) => impl.somarMinutos(h as string, m as number)),
      somarHoras: [['2200', '0257'], ['0930', '0130']].map(([a, b]) => impl.somarHoras(a, b)),
      velocidade: ['N0459', 'M078', 'K0850', '459', ''].map(impl.velocidade),
      nivel: ['F350', '350', 'N0459F350', 'A045', 'VFR', ''].map(impl.nivel),
      decorrido: ['0257', '257', '2H57', 'EET/0257', ''].map(impl.tempoDecorrido),
      rota: impl.limparRota(['DCT', 'NIBRU', 'UZ171', 'KEVUN/N0450F360', 'DCT', 'SBRF', 'IFR', 'KEVUN']),
    }).toMatchSnapshot()
  })

  it('linha da planilha de waypoints', () => {
    expect(
      r([
        ['NIBRU', '-21.5', '-44.9'],
        ['KEVUN', '120600S', '0384200W'],
        ['XXXXX', 'lixo'],
      ].map(impl.linhaWaypoint)),
    ).toMatchSnapshot()
  })
})
