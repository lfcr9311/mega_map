import { Module } from '@nestjs/common'
import { NotamsService } from '../service/notam.service'
import { EnvService } from '../config/env.service'
import { NotamsController } from '../controller/notam.controller'
import { NotamHttpService } from '../service/notam-http.service'
import { ConfigModule } from '@nestjs/config'
import { NotamReadStateService } from '../service/notam-read-state.service'
import { NotamReadStateController } from '../controller/notam-read-state.controller'
import { NavDataModule } from '../nav/data/nav-data.module'
import { ManualRouteService } from '../service/manual-route.service'
import { ManualRouteController } from '../controller/manual-route.controller'
import { FirController } from '../controller/fir.controller'
import { FirService } from '../service/fir.service'
import { WorldFirService } from '../service/world-fir.service'
import { NavaidsService } from '../service/navaids.service'
import { NavaidsController } from '../controller/navaids.controller'
import { SpecialAreasController } from '../controller/special-areas.controller'
import { SpecialAreasService } from '../service/special-areas.service'
import { KmlController } from '../controller/kml.controller'
import { KmlService } from '../service/kml.service'
import { RplImportController } from '../controller/rpl-import.controller'
import { RplImportService } from '../service/rpl-import.service'
import { ManualAreaController } from '../controller/manual-area.controller'
import { ManualAreaService } from '../service/manual-area.service'
import { FirInfoService } from '../service/fir-info.service'
import { FirRouteService } from '../service/fir-route.service'
import { FaaNotamService } from '../service/faa-notam.service'
import { NotamCommentController } from '../controller/notam-comment.controller'
import { NotamCommentService } from '../service/notam-comment.service'
import { NotamHistoryController } from '../controller/notam-history.controller'
import { NotamHistoryService } from '../service/notam-history.service'
import { AlertaController } from '../controller/alerta.controller'
import { AlertaService } from '../service/alerta.service'
import { RplAutoImportController } from '../controller/rpl-auto-import.controller'
import { RplAutoImportService } from '../service/rpl-auto-import.service'
import { OpenAipService } from '../service/openaip.service'
import { WeatherController } from '../controller/weather.controller'
import { WeatherTileService } from '../service/weather-tile.service'
import { NotamSyncService } from '../service/notam-sync.service'
import { AreaOperacionalController } from '../controller/area-operacional.controller'
import { AreaOperacionalService } from '../service/area-operacional.service'
import { NotamZonesService } from '../nav/planner/notam-zones.service'

@Module({
  imports: [ConfigModule, NavDataModule],
  controllers: [
    NotamsController,
    NotamReadStateController,
    ManualRouteController,
    FirController,
    NavaidsController,
    SpecialAreasController,
    KmlController,
    RplImportController,
    ManualAreaController,
    NotamCommentController,
    NotamHistoryController,
    AlertaController,
    RplAutoImportController,
    WeatherController,
    AreaOperacionalController,
  ],
  providers: [
    NotamsService,
    EnvService,
    NotamHttpService,
    NotamReadStateService,
    ManualRouteService,
    FirService,
    WorldFirService,
    NavaidsService,
    SpecialAreasService,
    KmlService,
    RplImportService,
    ManualAreaService,
    FirInfoService,
    FirRouteService,
    FaaNotamService,
    NotamCommentService,
    NotamHistoryService,
    AlertaService,
    RplAutoImportService,
    OpenAipService,
    WeatherTileService,
    NotamSyncService,
    AreaOperacionalService,
    NotamZonesService,
  ],
  exports: [
    NotamsService,
    FirService,
    WorldFirService,
    AreaOperacionalService,
    NotamZonesService,
    ManualAreaService,
  ],
})
export class NotamsModule {}
