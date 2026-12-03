import { Injectable, Logger } from '@nestjs/common'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { createGunzip } from 'node:zlib'
import { AiswebItemModel } from '../models/notams/aisweb-response.model'

const REQUEST_TIMEOUT_MS = 120_000
const CACHE_VERSION = 3

type Classe = 'INTERNATIONAL' | 'FDC'

type Token = { valor: string; expiraEm: number }

type DiskCache = {
  version: number
  fetchedAt: string
  prefixos: string[]
  excluir: string[]
  items: AiswebItemModel[]
}

@Injectable()
export class FaaNotamService {
  private readonly logger = new Logger(FaaNotamService.name)

  private readonly cachePath = join(
    resolve(process.env.NAV_DATA_DIR ?? 'data'),
    'build',
    'faa',
    'notams-intl.json',
  )

  private token: Token | null = null
  private cache: DiskCache | null = null
  private carregando: Promise<AiswebItemModel[]> | null = null

  get configurado(): boolean {
    return Boolean(
      process.env.FAA_NMS_CLIENT_ID &&
      process.env.FAA_NMS_CLIENT_SECRET &&
      process.env.FAA_NMS_AUTH_URL &&
      process.env.FAA_NMS_API_URL,
    )
  }

  get prefixos(): string[] {
    return this.lista(process.env.FAA_NOTAM_FIR_PREFIXOS ?? 'S')
  }

  private get comFdc(): boolean {
    return this.prefixos.some((p) => p === '*' || p.startsWith('K'))
  }

  get excluir(): string[] {
    return this.lista(process.env.FAA_NOTAM_FIR_EXCLUIR ?? 'SB')
  }

  private get validadeMs(): number {
    const minutos = Number(process.env.FAA_NOTAM_CACHE_MINUTOS ?? 30)
    return (Number.isFinite(minutos) && minutos > 0 ? minutos : 30) * 60_000
  }

  async findAll(): Promise<AiswebItemModel[]> {
    if (process.env.FAA_ATIVO?.trim().toLowerCase() === 'false') return []
    if (!this.configurado || this.prefixos.length === 0) return []

    this.cache ??= await this.lerCache()
    if (this.cache && this.cacheServe(this.cache) && this.fresco(this.cache)) {
      return this.cache.items
    }

    this.carregando ??= this.atualizar().finally(() => {
      this.carregando = null
    })
    return this.carregando
  }

  private async atualizar(): Promise<AiswebItemModel[]> {
    try {
      const inicio = Date.now()
      const items = await this.baixarCarga('INTERNATIONAL')
      if (this.comFdc) items.push(...(await this.baixarCarga('FDC')))
      this.cache = {
        version: CACHE_VERSION,
        fetchedAt: new Date().toISOString(),
        prefixos: this.prefixos,
        excluir: this.excluir,
        items,
      }
      await this.gravarCache(this.cache)
      this.logger.log(
        `FAA: ${items.length} NOTAMs das FIRs ${this.prefixos.join(',')}* em ${Date.now() - inicio} ms`,
      )
      return items
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)

      if (this.cache && this.cacheServe(this.cache)) {
        this.logger.warn(
          `FAA indisponível, usando NOTAMs de ${this.cache.fetchedAt}: ${message}`,
        )
        this.cache.fetchedAt = new Date(
          Date.now() - this.validadeMs + 300_000,
        ).toISOString()
        return this.cache.items
      }

      this.logger.error(`FAA indisponível e sem cache: ${message}`)
      return []
    }
  }

  private async baixarCarga(classe: Classe): Promise<AiswebItemModel[]> {
    const api = process.env.FAA_NMS_API_URL!.replace(/\/$/, '')
    const headers = { Authorization: `Bearer ${await this.obterToken()}` }

    const pedido = await fetch(
      `${api}/v1/notams/il/${classe}?allowRedirect=false`,
      { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
    )
    if (!pedido.ok)
      throw new Error(`carga ${classe} respondeu HTTP ${pedido.status}`)

    const caminho = ((await pedido.json()) as { data?: { url?: string } }).data
      ?.url
    if (!caminho) throw new Error('carga inicial sem URL do arquivo')

    const arquivo = await fetch(new URL(caminho, api).toString(), {
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!arquivo.ok || !arquivo.body) {
      throw new Error(
        `arquivo da carga inicial respondeu HTTP ${arquivo.status}`,
      )
    }

    return this.lerAixm(
      Readable.fromWeb(arquivo.body as never).pipe(createGunzip()),
      classe,
    )
  }

  private async lerAixm(
    fluxo: NodeJS.ReadableStream,
    classe: Classe,
  ): Promise<AiswebItemModel[]> {
    const items: AiswebItemModel[] = []
    const agora = Date.now()
    let resto = ''

    for await (const pedaco of fluxo) {
      resto += pedaco.toString()
      let fim = resto.indexOf('</wfs:member>')

      while (fim >= 0) {
        const mensagem = resto.slice(0, fim)
        resto = resto.slice(fim + 13)
        const item = this.converter(mensagem, agora, classe)
        if (item) items.push(item)
        fim = resto.indexOf('</wfs:member>')
      }
    }

    return items
  }

  private converter(
    mensagem: string,
    agora: number,
    classe: Classe,
  ): AiswebItemModel | null {
    const texto = this.tag(mensagem, 'text')
    const tfr = classe === 'FDC'
    if (tfr && !/TEMPORARY FLIGHT RESTRICTION/i.test(texto)) return null

    const fir = this.firIcao(this.tag(mensagem, 'affectedFIR'))
    if (!this.firPedida(fir)) return null

    const ano =
      this.tag(mensagem, 'year') ||
      (tfr ? this.tag(mensagem, 'issued').slice(0, 4) : '')
    if (!/^\d{4}$/.test(ano)) return null
    if (/\b(REGRESSION|CLONE TESTING|TEST NOTAM)\b/i.test(texto)) return null

    if (this.tag(mensagem, 'type').toUpperCase() === 'C') return null

    const fim = this.tag(mensagem, 'effectiveEnd').toUpperCase()
    const fimData = this.dataAixm(fim)
    if (fimData && fimData.getTime() < agora) return null

    const id = (mensagem.match(/gml:id="NMS_ID_(\d+)"/) ?? [])[1] ?? ''
    const serie = this.tag(mensagem, 'series')
    const numero = this.tag(mensagem, 'number')
    const coord = this.tag(mensagem, 'coordinates').toUpperCase()
    const raio = Number(this.tag(mensagem, 'radius'))
    const limitesTexto = tfr ? this.limitesNoTexto(texto) : null

    return {
      id: id ? `FAA-${id}` : `FAA-${fir}-${serie}${numero}-${ano}`,
      n: tfr
        ? `FDC ${ano.slice(-1)}/${numero}`
        : `${serie}${numero.padStart(4, '0')}/${ano.slice(-2)}`,
      cod:
        this.tag(mensagem, 'selectionCode')
          .toUpperCase()
          .replace(/^QXXXX$/, '') || (tfr ? 'QRTCA' : ''),
      tp: this.tag(mensagem, 'type'),
      dt: this.tag(mensagem, 'issued'),
      loc: this.tag(mensagem, 'location').toUpperCase(),
      fir,
      b: this.dataCurta(this.tag(mensagem, 'effectiveStart')),
      c: fim === 'PERM' ? 'PERM' : this.dataCurta(fim),
      d: this.tag(mensagem, 'schedule'),
      e: texto,
      f:
        this.tag(mensagem, 'lowerLimit') ||
        limitesTexto?.[0] ||
        this.nivel(this.tag(mensagem, 'minimumFL')),
      g:
        this.tag(mensagem, 'upperLimit') ||
        limitesTexto?.[1] ||
        this.nivel(this.tag(mensagem, 'maximumFL')),
      geo:
        /^\d{4}[NS]\d{5}[EW]$/.test(coord) && raio > 0 && raio < 999
          ? `${coord}${String(Math.round(raio)).padStart(3, '0')}`
          : '',
      traffic: this.tag(mensagem, 'traffic'),
      purpose: this.tag(mensagem, 'purpose'),
      scope: this.tag(mensagem, 'scope'),
      fonte: 'FAA',
    }
  }

  private firIcao(valor: string): string {
    const fir = valor.trim().toUpperCase()
    return /^Z[A-Z]{2}$/.test(fir) ? `K${fir}` : fir
  }

  private limitesNoTexto(texto: string): [string, string] | null {
    const limite =
      '(SFC|GND|UNL|FL\\s?\\d{3}|\\d{3,5}\\s?FT(?:\\s?(?:AGL|MSL|AMSL))?)'
    const m = texto
      .toUpperCase()
      .match(new RegExp(`\\b${limite}\\s*-\\s*${limite}(?![\\w])`))
    return m ? [m[1], m[2]] : null
  }

  private firPedida(fir: string): boolean {
    if (!fir) return false
    if (this.excluir.some((p) => fir.startsWith(p))) return false
    return this.prefixos.some((p) => p === '*' || fir.startsWith(p))
  }

  private tag(mensagem: string, nome: string): string {
    const m = mensagem.match(
      new RegExp(`<event:${nome}>([\\s\\S]*?)</event:${nome}>`),
    )
    return m ? this.decodificar(m[1]).trim() : ''
  }

  private decodificar(texto: string): string {
    return texto
      .replace(/&#(13|x[dD]);/g, '')
      .replace(/&#x([0-9a-fA-F]+);/g, (_, n: string) =>
        String.fromCharCode(parseInt(n, 16)),
      )
      .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
  }

  private dataCurta(valor: string): string {
    const m = valor.toUpperCase().match(/^(\d{12})(EST)?$/)
    return m ? `${m[1].slice(2)}${m[2] ?? ''}` : valor
  }

  private dataAixm(valor: string): Date | null {
    const m = valor.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/)
    if (!m) return null
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]))
  }

  private nivel(fl: string): string {
    if (!/^\d{3}$/.test(fl)) return ''
    if (fl === '000') return 'SFC'
    if (fl === '999') return 'UNL'
    return `FL${fl}`
  }

  private async obterToken(): Promise<string> {
    if (this.token && this.token.expiraEm > Date.now() + 60_000) {
      return this.token.valor
    }

    const credenciais = Buffer.from(
      `${process.env.FAA_NMS_CLIENT_ID}:${process.env.FAA_NMS_CLIENT_SECRET}`,
    ).toString('base64')

    const resposta = await fetch(process.env.FAA_NMS_AUTH_URL!, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credenciais}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(30_000),
    })
    if (!resposta.ok)
      throw new Error(`autenticação respondeu HTTP ${resposta.status}`)

    const corpo = (await resposta.json()) as {
      access_token?: string
      expires_in?: string
    }
    if (!corpo.access_token) throw new Error('autenticação sem access_token')

    this.token = {
      valor: corpo.access_token,
      expiraEm: Date.now() + Number(corpo.expires_in ?? 1799) * 1000,
    }
    return this.token.valor
  }

  private lista(valor: string): string[] {
    return valor
      .split(',')
      .map((v) => v.trim().toUpperCase())
      .filter(Boolean)
  }

  private cacheServe(cache: DiskCache): boolean {
    return (
      cache.version === CACHE_VERSION &&
      cache.prefixos.join(',') === this.prefixos.join(',') &&
      cache.excluir.join(',') === this.excluir.join(',')
    )
  }

  private fresco(cache: DiskCache): boolean {
    return Date.now() - new Date(cache.fetchedAt).getTime() < this.validadeMs
  }

  private async lerCache(): Promise<DiskCache | null> {
    try {
      return JSON.parse(await readFile(this.cachePath, 'utf8')) as DiskCache
    } catch {
      return null
    }
  }

  private async gravarCache(cache: DiskCache): Promise<void> {
    try {
      await mkdir(dirname(this.cachePath), { recursive: true })
      await writeFile(`${this.cachePath}.tmp`, JSON.stringify(cache))
      await rename(`${this.cachePath}.tmp`, this.cachePath)
    } catch (error) {
      this.logger.warn(
        `Não foi possível gravar o cache da FAA: ${String(error)}`,
      )
    }
  }
}
