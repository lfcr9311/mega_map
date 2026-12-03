# Deploy no EC2 (`/map`)

O mega_map responde inteiro sob `/map`: tela em `/map/` e API em `/map/api`. O Caddy do
`~/fortran` (porta 80/443) repassa `/map*` para `fmsnav:8001` pela rede `fortran_default`.
O container `web` deste compose atende por esse nome, então o repositório do fortran não
muda.

Containers (`docker-compose.yml` da raiz):

| serviço | o que é | porta no EC2 |
|---|---|---|
| `db` | Postgres 16 do mega_map | `127.0.0.1:5499` |
| `api` | back (NestJS); aplica as migrations ao subir | só na rede interna |
| `web` | front (nginx) em `/map/`, repassa `/map/api` para a `api` | `127.0.0.1:8001` |

A cada push na `master`, `.github/workflows/deploy.yml` compila back e front, entra no EC2
por SSH e roda `deploy/atualizar.sh` (git pull, `docker compose up -d --build`, conferência).

## O que não vai para o Git (copiar do seu computador)

- `back/.env`: chaves do AISWEB, FAA, Tomorrow.io, OpenAIP etc. O compose sobrescreve
  `DATABASE_URL`, `PORT`, `NAV_DATA_DIR`, `AIRPORTS_URL` e `WAYPOINTS_URL`.
- `back/data/build/`: grafos de navegação (`fms`, `decea`) e caches, inclusive as imagens
  do Tomorrow.io (com `TOMORROW_ATUALIZAR=false` o servidor não gasta cota buscando de
  novo). Sem grafo o deploy para com erro. A cada novo ciclo AIRAC, copie de novo.

```bash
K=~/Downloads/SSH.pem
H=ubuntu@ec2-3-137-219-87.us-east-2.compute.amazonaws.com
cd ~/Documents/Azul/mega_map
scp -i $K -o IdentitiesOnly=yes back/.env $H:mega_map/back/.env
rsync -av -e "ssh -i $K -o IdentitiesOnly=yes" back/data/build/ $H:mega_map/back/data/build/
```

`-o IdentitiesOnly=yes` garante que o ssh use só a chave indicada. Sem isso ele pode usar
uma chave de deploy (fortran, mega_map), e essas só disparam o deploy.

## Dia a dia, no EC2 (`~/mega_map`)

- `docker compose logs -f api`: log da API
- `docker compose ps`: estado dos containers
- `bash deploy/atualizar.sh`: o mesmo deploy, rodado à mão
- `psql -h 127.0.0.1 -p 5499 -U postgres mega_map`: banco (senha `postgres`, ou
  `DB_PASSWORD` de um `.env` na raiz)
