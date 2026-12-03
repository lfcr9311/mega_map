import { Body, Controller, Get, Post, Query } from '@nestjs/common'
import { NotamReadStateService } from '../service/notam-read-state.service'
import { NotamsService } from '../service/notam.service'
import { NotamSyncService } from '../service/notam-sync.service'

type SetReadStateBody = {
  sourceId?: string | null
  numeroNotam: string
  fir?: string | null
  lido: boolean
}

@Controller('notams')
export class NotamsController {
  constructor(
    private readonly notamsService: NotamsService,
    private readonly notamReadStateService: NotamReadStateService,
    private readonly notamSync: NotamSyncService,
  ) {}

  @Get('sync')
  syncStatus() {
    return this.notamSync.status()
  }

  @Get()
  findRemote(
    @Query('icaocode') icaocode?: string,
    @Query('minutes') minutes?: string,
  ) {
    const parsedMinutes =
      minutes && !Number.isNaN(Number(minutes)) ? Number(minutes) : undefined

    return this.notamsService.getRemoteNotams({
      icaocode: icaocode?.trim().toUpperCase(),
      minutes: parsedMinutes,
    })
  }

  @Get('health')
  health() {
    return { ok: true }
  }

  @Post('refresh')
  async refresh(
    @Query('minutes') minutes?: string,
    @Query('includeRead') includeRead?: string,
    @Query('completa') completa?: string,
  ) {
    await this.notamSync.sincronizar(completa === 'true')
    const parsedMinutes =
      minutes && !Number.isNaN(Number(minutes)) ? Number(minutes) : undefined

    const incluirLidos =
      String(includeRead ?? '')
        .trim()
        .toLowerCase() === 'true'

    return this.notamsService.findAreasFromApiByTargetFirs(parsedMinutes, {
      incluirLidos,
    })
  }

  @Get('notams')
  findAll(
    @Query('icaocode') icaocode?: string,
    @Query('minutes') minutes?: string,
  ) {
    const parsedMinutes =
      minutes && !Number.isNaN(Number(minutes)) ? Number(minutes) : undefined

    return this.notamsService.getRemoteNotams({
      icaocode: icaocode?.trim().toUpperCase(),
      minutes: parsedMinutes,
    })
  }

  @Get('firs')
  findNotamsByFirs(
    @Query('minutes') minutes?: string,
    @Query('includeRead') includeRead?: string,
  ) {
    const parsedMinutes =
      minutes && !Number.isNaN(Number(minutes)) ? Number(minutes) : undefined

    const incluirLidos =
      String(includeRead ?? '')
        .trim()
        .toLowerCase() === 'true'

    return this.notamsService.findAreasFromApiByTargetFirs(parsedMinutes, {
      incluirLidos,
    })
  }

  @Get('areas')
  findAreas(
    @Query('minutes') minutes?: string,
    @Query('includeRead') includeRead?: string,
    @Query('fonte') fonte?: string,
    @Query('regioes') regioes?: string,
  ) {
    const parsedMinutes =
      minutes && !Number.isNaN(Number(minutes)) ? Number(minutes) : undefined

    const incluirLidos =
      String(includeRead ?? '')
        .trim()
        .toLowerCase() === 'true'

    const fonteNormalizada = String(fonte ?? '')
      .trim()
      .toUpperCase()

    return this.notamsService.findAreasFromApiByTargetFirs(parsedMinutes, {
      incluirLidos,
      fonte:
        fonteNormalizada === 'AISWEB' || fonteNormalizada === 'FAA'
          ? fonteNormalizada
          : undefined,
      regioes: regioes
        ?.split(',')
        .map((r) => r.trim().toUpperCase())
        .filter((r) => /^[A-Z]$/.test(r)),
    })
  }

  @Get('read-states')
  getReadStates() {
    return this.notamReadStateService.buildReadStateMap()
  }

  @Post('read-state')
  setReadState(@Body() body: SetReadStateBody) {
    return this.notamReadStateService.setReadState({
      sourceId: body.sourceId,
      numeroNotam: body.numeroNotam,
      fir: body.fir,
      lido: body.lido,
    })
  }

  @Get('aerovias/alta')
  importAeroviasAlta() {
    return this.notamsService.importAeroviasAlta()
  }

  @Get('aerovias/baixa')
  importAeroviasBaixa() {
    return this.notamsService.importAeroviasBaixa()
  }

  @Get('aerovias/todas')
  importAeroviasTodas() {
    return this.notamsService.importAeroviasTodas()
  }

  @Get('rpl')
  importRpl(@Query('source') source?: string) {
    return this.notamsService.importRpl(source)
  }

  @Get('aeroportos')
  importAeroportos() {
    return this.notamsService.importAeroportos()
  }

  @Get('waypoints')
  importWaypoints() {
    return this.notamsService.importWaypoints()
  }
}
