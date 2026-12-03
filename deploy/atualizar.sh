#!/usr/bin/env bash
{
set -euo pipefail

passo() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
falha() { printf '\n\033[1;31mERRO:\033[0m %s\n' "$*" >&2; exit 1; }

DIR="$(cd "$(dirname "$0")/.." && pwd)"
BRANCH="${DEPLOY_BRANCH:-master}"
cd "$DIR"

docker network inspect fortran_default >/dev/null 2>&1 \
    || falha "A rede fortran_default nao existe: o ~/fortran (Caddy da porta 80) precisa estar no ar"
[ -f back/.env ] || falha "Falta o $DIR/back/.env (chaves das APIs). Ver deploy/README.md"

passo "Baixando a $BRANCH do GitHub"
git fetch --quiet origin "$BRANCH"
git reset --quiet --hard "origin/$BRANCH"
git log -1 --format='    commit %h: %s (%an, %ar)'

ls back/data/build/*/navgraph.json.gz >/dev/null 2>&1 \
    || falha "Falta o grafo em $DIR/back/data/build/<fonte>/navgraph.json.gz. Ver deploy/README.md"

passo "Reconstruindo e reiniciando os containers"
docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null

passo "Conferindo se o mapa responde em /map"
ok=0
for _ in $(seq 1 90); do
    if docker compose exec -T web wget -q -O /dev/null http://127.0.0.1:8001/map/api/notams/health 2>/dev/null; then
        ok=1
        break
    fi
    sleep 2
done
if [ "$ok" = 1 ]; then
    printf '    \033[32mOK\033[0m API e tela respondem em /map\n'
else
    docker compose logs --tail 60 api web
    falha "O mapa nao respondeu depois do deploy"
fi
exit 0
}
