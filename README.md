# mega_map

Cruza NOTAMs e áreas restritas com os voos do RPL e planeja rotas (SID, aerovias, DCT,
STAR) desviando de NOTAMs e de áreas manuais e operacionais.

```
back/    NestJS + Prisma (Postgres): NOTAMs (AISWEB, FAA), áreas, RPL, planejador
front/   React + Vite + Leaflet
deploy/  atualização do EC2 (ver deploy/README.md)
```

## Rodar no computador

```bash
./run.sh
```

Sobe o banco (Docker, porta 5436), a API (8000) e o front (5173). Precisa de `back/.env`
(modelo em `back/.env.example`) e dos grafos em `back/data/build/`.

## Produção

`docker-compose.yml` da raiz: Postgres, API e front servido em `/map`, atrás do Caddy do
`~/fortran` no EC2. Passo a passo em [deploy/README.md](deploy/README.md).
