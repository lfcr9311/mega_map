# Mega Map: back

API em NestJS, Prisma e Postgres. Junta o que antes eram `rpl_back` (NOTAMs, voos RPL, rota manual, áreas) e o backend do `conras` (decodificador FMS e planejador de rotas).

## Rodando

```bash
cp .env.example .env            # preencha AISWEB_API_URL, AISWEB_API_KEY e AISWEB_API_PASS
docker compose up -d db
npm install
npx prisma migrate deploy
npm run nav:build -- fms --cycle 2610   # precisa de data/cycles/2610/FMS_ciclo.zip
npm run nav:build -- decea              # baixa do geoserver do DECEA
npm run start:dev                       # http://localhost:8000/api/docs
```

Tudo em containers, depois de compilar as fontes (os grafos ficam em `data/build`):

```bash
docker compose up -d --build
docker compose run --rm api npm run nav:build:prod -- decea
docker compose restart api
```

Testes: `npm test`.

## Fontes de dados de navegação

Cada fonte compila o próprio grafo em `data/build/<fonte>/navgraph.json.gz`. A API carrega os que existem; fonte sem grafo aparece como indisponível, sem derrubar nada.

| fonte | cobertura | SID/STAR e pistas | sentido das aerovias | atualização |
|---|---|---|---|---|
| `fms` | mundial | sim | eAIP do DECEA (só Brasil) | zip do ciclo AIRAC |
| `decea` | Brasil | não | publicado pela própria fonte | geoserver do DECEA |

- `GET /api/nav/sources` lista as fontes, o ciclo e as contagens.
- Planejador: `source` no corpo ou `?source=`. Sem ele, vale `NAV_DEFAULT_SOURCE`.
- `POST /api/notams/manual-route` e `GET /api/notams/rpl`: `source` escolhe o grafo. Sem `source`, ou com `decea`, usam os arquivos e o WFS do DECEA, como no `rpl_back`.
- Os ids de nó valem só para o grafo de uma fonte e de uma compilação.

Para adicionar uma fonte, implemente `NavSource` (`src/nav/sources/nav-source.ts`) e registre em `src/nav/sources/registry.ts`. Grafo, roteamento e API não mudam.

Depois de recompilar uma fonte, reinicie a API para carregar o grafo novo.

## Estrutura

```
prisma/                schema e migrations
src/nav/sources/       fontes: fms/ (decodificador .S01) e decea/
src/nav/build/         pipeline, eAIP, compilador do grafo, CLI (nav:build)
src/nav/graph/         NavGraph, grafo em memória
src/nav/routing/       A*, SID/STAR, desvio de áreas, planejador
src/nav/planner/       controller /api/nav, worker do A*, áreas de NOTAM
src/controller, service, models, ...   código vindo do rpl_back
```

O A* roda em `worker_threads`, um worker por fonte. O desvio usa as mesmas áreas de NOTAM do mapa, incluindo arcos e círculos. Se o AISWEB falhar ou demorar mais que `NAV_NOTAM_WAIT_MS`, a rota sai com um aviso em `warnings`.

## Dados

`data/cycles/` e `data/build/` ficam fora do Git, porque o banco FMS é proprietário. `data/airports.csv` e `data/waypoint_aisweb.xlsx` são versionados.

## FIRs do mundo

`GET /api/firs/world` usa os arquivos do [VATSpy Data Project](https://github.com/vatsimnetwork/vatspy-data-project) (CC BY-SA 4.0), mantido pela comunidade de simulação VATSIM: não é fonte aeronáutica oficial. O Brasil fica de fora porque vem do DECEA, em `GET /api/firs`.

## Evitar FIRs

`avoid_firs` em `POST /api/nav/route` e `/route/annotate` recebe códigos como `SBAZ` e `SKED` (DECEA para o Brasil, VATSpy para o resto). É restrição dura: a rota nunca entra na FIR. Sem caminho possível, ou com origem ou destino dentro dela, a API responde 422.

## Variáveis

Veja `.env.example`. Específicas do planejador:

| variável | padrão | |
|---|---|---|
| `NAV_DATA_DIR` | `data` | pasta dos ciclos e grafos |
| `NAV_DEFAULT_SOURCE` | primeira disponível | fonte quando o pedido não informa |
| `NAV_NOTAM_TTL_S` | `300` | cache das áreas de NOTAM |
| `NAV_NOTAM_WAIT_MS` | `5000` | espera máxima pelo AISWEB ao calcular rota |
| `WORLD_FIR_CACHE_HOURS` | `168` | validade do cache de FIRs do mundo em `data/build/vatspy/firs.json` |

## Pendências conhecidas

A API não tem autenticação. Quem alcançar `POST /api/notams/rpl/import` substitui todos os voos. Resolva isso antes de expor em rede pública.
