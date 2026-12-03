import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common'
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

const API_PADRAO = 'https://api.tomorrow.io/v4/map/tile'

export const TILE_VAZIO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)

export const CAMPOS_TEMPO = [
  'precipitationIntensity'
] as const

export type CampoTempo = (typeof CAMPOS_TEMPO)[number]

export type ResultadoTile = {
  png: Buffer
  origem: 'cache' | 'cache-antigo' | 'api' | 'vazio'
  imutavel: boolean
  motivo?: string
}

type Uso = {
  dias: Record<string, number>
  hora: number[]
  pausa?: { ate: number; motivo: string }
}

const HORA_MS = 3_600_000
const DIA_MS = 86_400_000
const PASSADO_MAX_MS = 7 * DIA_MS
const FUTURO_MAX_MS = 14 * DIA_MS

const numero = (valor: string | undefined, padrao: number, minimo = 0) => {
  const n = Number(valor)
  return Number.isFinite(n) && n >= minimo ? n : padrao
}

@Injectable()
export class WeatherTileService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WeatherTileService.name)
  private readonly raiz = join(
    resolve(process.env.NAV_DATA_DIR ?? 'data'),
    'build',
    'tomorrow',
  )
  private readonly caminhoUso = join(this.raiz, 'uso.json')

  private uso: Uso | null = null
  private ultimosSegundo: number[] = []
  private emAndamento = new Map<string, Promise<ResultadoTile>>()
  private pausadoAte = 0
  private motivoPausa = ''

  private limpeza: NodeJS.Timeout | null = null

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return
    const limpar = () =>
      void this.limparCache().then(
        (n) =>
          n &&
          this.logger.log(
            `Cache do Tomorrow.io: ${n} horários antigos apagados`,
          ),
      )
    limpar()
    this.limpeza = setInterval(limpar, DIA_MS)
  }

  onModuleDestroy() {
    if (this.limpeza) clearInterval(this.limpeza)
  }

  get configurado() {
    return !!process.env.TOMORROW_API_KEY
  }

  get limites() {
    return {
      segundo: numero(process.env.TOMORROW_LIMITE_SEGUNDO, 3, 1),
      hora: numero(process.env.TOMORROW_LIMITE_HORA, 25, 1),
      dia: numero(process.env.TOMORROW_LIMITE_DIA, 500, 1),
    }
  }

  get zoomMax() {
    return Math.min(12, numero(process.env.TOMORROW_ZOOM_MAX, 3, 1))
  }

  get atualizar() {
    return process.env.TOMORROW_ATUALIZAR?.trim().toLowerCase() !== 'false'
  }

  async horarioCongelado(campo: string): Promise<string | null> {
    const nomes = await readdir(join(this.raiz, 'tiles', campo)).catch(
      () => [] as string[],
    )
    const horarios = nomes
      .map((n) => n.replace(/T(\d\d)-(\d\d)-(\d\d)Z$/, 'T$1:$2:$3Z'))
      .filter((h) => Number.isFinite(Date.parse(h)))
      .sort()
    return horarios[horarios.length - 1] ?? null
  }

  private get validadePrevisaoMs() {
    return numero(process.env.TOMORROW_CACHE_PREVISAO_MIN, 180, 5) * 60_000
  }

  horario(valor: string): string | null {
    const ms = valor === 'now' ? Date.now() : Date.parse(valor)
    if (!Number.isFinite(ms)) return null
    const d = new Date(ms)
    d.setUTCMinutes(0, 0, 0)
    return d.toISOString().replace('.000Z', 'Z')
  }

  async tile(
    campo: string,
    horarioPedido: string,
    z: number,
    x: number,
    y: number,
  ): Promise<ResultadoTile> {
    let horario = this.horario(horarioPedido)
    if (!horario) return this.vazio('horário inválido')
    if (!(CAMPOS_TEMPO as readonly string[]).includes(campo))
      return this.vazio('campo não liberado')
    if (!Number.isInteger(z) || z < 1 || z > this.zoomMax)
      return this.vazio('zoom fora do limite')
    const lado = 2 ** z
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x >= lado ||
      y >= lado
    ) {
      return this.vazio('posição inválida')
    }

    if (!this.atualizar) {
      horario = (await this.horarioCongelado(campo)) ?? this.horario('now')!
    }

    const ms = Date.parse(horario)
    const agora = Date.now()
    const temCache =
      !this.atualizar &&
      (await this.lerTile(this.arquivoDe(`${campo}/${horario}/${z}/${x}/${y}`)))
    if (
      !temCache &&
      (ms < agora - PASSADO_MAX_MS || ms > agora + FUTURO_MAX_MS)
    ) {
      return this.vazio('fora do período da API (7 dias atrás a 14 à frente)')
    }

    const chave = `${campo}/${horario}/${z}/${x}/${y}`
    const andamento = this.emAndamento.get(chave)
    if (andamento) return andamento

    const promessa = this.resolver(chave, campo, horario, z, x, y).finally(() =>
      this.emAndamento.delete(chave),
    )
    this.emAndamento.set(chave, promessa)
    return promessa
  }

  private arquivoDe(chave: string) {
    return join(this.raiz, 'tiles', `${chave.replace(/:/g, '-')}.png`)
  }

  private async resolver(
    chave: string,
    campo: string,
    horario: string,
    z: number,
    x: number,
    y: number,
  ): Promise<ResultadoTile> {
    const arquivo = this.arquivoDe(chave)
    const imutavel =
      !this.atualizar || Date.parse(horario) + HORA_MS < Date.now()

    const cache = await this.lerTile(arquivo)
    if (
      cache &&
      (imutavel || Date.now() - cache.mtime < this.validadePrevisaoMs)
    ) {
      return { png: cache.png, origem: 'cache', imutavel }
    }

    const bloqueio = this.configurado
      ? await this.reservarChamada()
      : 'TOMORROW_API_KEY não configurada'
    if (bloqueio) {
      if (cache)
        return {
          png: cache.png,
          origem: 'cache-antigo',
          imutavel,
          motivo: bloqueio,
        }
      return this.vazio(bloqueio)
    }

    try {
      const api = process.env.TOMORROW_API_URL || API_PADRAO
      const tempo = horario === this.horario('now') ? 'now' : horario
      const url = `${api}/${z}/${x}/${y}/${campo}/${tempo}.png?apikey=${encodeURIComponent(process.env.TOMORROW_API_KEY!)}`
      const resposta = await fetch(url, {
        headers: { 'Accept-Encoding': 'deflate, gzip, br' },
        signal: AbortSignal.timeout(20_000),
      })

      if (resposta.status === 429) {
        const espera = numero(
          resposta.headers.get('retry-after') ?? undefined,
          60,
          1,
        )
        this.pausar(
          espera * 1000,
          `a API pediu para esperar (429), pausa de ${espera}s`,
        )
      } else if (resposta.status === 401 || resposta.status === 403) {
        this.pausar(
          30 * 60_000,
          `chave recusada pela API (HTTP ${resposta.status})`,
        )
      }

      if (!resposta.ok) {
        const detalhe = (await resposta.text().catch(() => ''))
          .replace(/\s+/g, ' ')
          .slice(0, 300)
        const motivo = `Tomorrow.io respondeu HTTP ${resposta.status}${detalhe ? `: ${detalhe}` : ''}`
        this.logger.warn(motivo)
        if (
          resposta.status !== 429 &&
          resposta.status !== 401 &&
          resposta.status !== 403
        ) {
          this.pausar(this.esperaErroMs, motivo)
        }
        if (cache)
          return { png: cache.png, origem: 'cache-antigo', imutavel, motivo }
        return this.vazio(motivo)
      }

      const png = Buffer.from(await resposta.arrayBuffer())
      await this.gravarTile(arquivo, png)
      return { png, origem: 'api', imutavel }
    } catch (error) {
      const motivo = `falha ao chamar o Tomorrow.io: ${String(error)}`
      this.logger.warn(motivo)
      this.pausar(5 * 60_000, motivo)
      if (cache)
        return { png: cache.png, origem: 'cache-antigo', imutavel, motivo }
      return this.vazio(motivo)
    }
  }

  private async reservarChamada(tentativas = 3): Promise<string | null> {
    const uso = await this.lerUso()
    const agora = Date.now()
    if (agora < this.pausadoAte) return this.motivoPausa

    const limites = this.limites
    this.ultimosSegundo = this.ultimosSegundo.filter((t) => agora - t < 1000)
    if (this.ultimosSegundo.length >= limites.segundo) {
      if (tentativas <= 0)
        return `limite de ${limites.segundo} chamadas por segundo`
      await new Promise((r) =>
        setTimeout(r, 1000 - (agora - this.ultimosSegundo[0]) + 20),
      )
      return this.reservarChamada(tentativas - 1)
    }

    uso.hora = uso.hora.filter((t) => agora - t < HORA_MS)
    const hoje = new Date(agora).toISOString().slice(0, 10)
    const noDia = uso.dias[hoje] ?? 0
    if (noDia >= limites.dia)
      return `cota do dia esgotada (${limites.dia} chamadas)`
    if (uso.hora.length >= limites.hora)
      return `cota da hora esgotada (${limites.hora} chamadas)`

    this.ultimosSegundo.push(agora)
    uso.hora.push(agora)
    const outrosDias = Object.entries(uso.dias)
      .filter(([d]) => d !== hoje)
      .sort()
      .slice(-6)
    uso.dias = { ...Object.fromEntries(outrosDias), [hoje]: noDia + 1 }
    await this.gravarUso(uso)
    return null
  }

  private pausar(ms: number, motivo: string) {
    this.pausadoAte = Date.now() + ms
    this.motivoPausa = motivo
    this.logger.warn(
      `Tomorrow.io em pausa até ${new Date(this.pausadoAte).toISOString()}: ${motivo}`,
    )
    if (this.uso) {
      this.uso.pausa = { ate: this.pausadoAte, motivo }
      void this.gravarUso(this.uso)
    }
  }

  private get esperaErroMs() {
    return numero(process.env.TOMORROW_ESPERA_ERRO_MIN, 30, 1) * 60_000
  }

  async retomar() {
    await this.lerUso()
    this.pausadoAte = 0
    this.motivoPausa = ''
    if (this.uso) {
      delete this.uso.pausa
      await this.gravarUso(this.uso)
    }
  }

  async status() {
    const uso = await this.lerUso()
    const agora = Date.now()
    const hoje = new Date(agora).toISOString().slice(0, 10)
    return {
      configurado: this.configurado,
      campos: CAMPOS_TEMPO,
      zoom_max: this.zoomMax,
      atualizar: this.atualizar,
      congelado: this.atualizar
        ? {}
        : Object.fromEntries(
            await Promise.all(
              CAMPOS_TEMPO.map(
                async (c) => [c, await this.horarioCongelado(c)] as const,
              ),
            ),
          ),
      limites: this.limites,
      uso: {
        hora: uso.hora.filter((t) => agora - t < HORA_MS).length,
        dia: uso.dias[hoje] ?? 0,
      },
      pausado_ate:
        agora < this.pausadoAte
          ? new Date(this.pausadoAte).toISOString()
          : null,
      motivo_pausa: agora < this.pausadoAte ? this.motivoPausa : null,
      cache: await this.tamanhoCache(),
    }
  }

  async limparCache(): Promise<number> {
    if (!this.atualizar) return 0
    const pasta = join(this.raiz, 'tiles')
    let removidas = 0
    for (const campo of await readdir(pasta).catch(() => [] as string[])) {
      for (const horario of await readdir(join(pasta, campo)).catch(
        () => [] as string[],
      )) {
        const ms = Date.parse(
          horario.replace(/T(\d\d)-(\d\d)-(\d\d)Z$/, 'T$1:$2:$3Z'),
        )
        if (Number.isFinite(ms) && ms < Date.now() - PASSADO_MAX_MS) {
          await rm(join(pasta, campo, horario), {
            recursive: true,
            force: true,
          })
          removidas++
        }
      }
    }
    return removidas
  }

  private vazio(motivo: string): ResultadoTile {
    return { png: TILE_VAZIO, origem: 'vazio', imutavel: false, motivo }
  }

  private async lerTile(
    arquivo: string,
  ): Promise<{ png: Buffer; mtime: number } | null> {
    try {
      const [png, info] = await Promise.all([readFile(arquivo), stat(arquivo)])
      return { png, mtime: info.mtimeMs }
    } catch {
      return null
    }
  }

  private async gravarTile(arquivo: string, png: Buffer) {
    try {
      await mkdir(dirname(arquivo), { recursive: true })
      await writeFile(`${arquivo}.tmp`, png)
      await rename(`${arquivo}.tmp`, arquivo)
    } catch (error) {
      this.logger.warn(
        `Não foi possível gravar a imagem do Tomorrow.io: ${String(error)}`,
      )
    }
  }

  private carregandoUso: Promise<Uso> | null = null

  private lerUso(): Promise<Uso> {
    if (this.uso) return Promise.resolve(this.uso)
    this.carregandoUso ??= readFile(this.caminhoUso, 'utf8')
      .then((texto) => JSON.parse(texto) as Uso)
      .catch(() => ({ dias: {}, hora: [] }) as Uso)
      .then((uso) => {
        this.uso ??= uso
        if (this.uso.pausa && this.uso.pausa.ate > this.pausadoAte) {
          this.pausadoAte = this.uso.pausa.ate
          this.motivoPausa = this.uso.pausa.motivo
        }
        return this.uso
      })
    return this.carregandoUso
  }

  private filaGravacao: Promise<void> = Promise.resolve()

  private gravarUso(uso: Uso): Promise<void> {
    this.uso = uso
    this.filaGravacao = this.filaGravacao.then(async () => {
      try {
        await mkdir(this.raiz, { recursive: true })
        await writeFile(`${this.caminhoUso}.tmp`, JSON.stringify(this.uso))
        await rename(`${this.caminhoUso}.tmp`, this.caminhoUso)
      } catch (error) {
        this.logger.warn(
          `Não foi possível gravar o uso do Tomorrow.io: ${String(error)}`,
        )
      }
    })
    return this.filaGravacao
  }

  private async tamanhoCache(): Promise<{ arquivos: number; mb: number }> {
    let arquivos = 0
    let bytes = 0
    const andar = async (pasta: string) => {
      for (const item of await readdir(pasta, { withFileTypes: true }).catch(
        () => [],
      )) {
        const caminho = join(pasta, item.name)
        if (item.isDirectory()) await andar(caminho)
        else if (item.name.endsWith('.png')) {
          arquivos++
          bytes += (await stat(caminho)).size
        }
      }
    }
    await andar(join(this.raiz, 'tiles'))
    return { arquivos, mb: Math.round((bytes / 1_048_576) * 10) / 10 }
  }
}
