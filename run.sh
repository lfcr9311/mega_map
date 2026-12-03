#!/usr/bin/env bash
# Sobe o mega_map: banco (Docker), API (porta 8000) e front (porta 5173).
# Ctrl+C para tudo que este script iniciou (o banco continua no ar).
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACK="$RAIZ/back"
FRONT="$RAIZ/front"

azul() { printf '\033[1;34m%s\033[0m\n' "$*"; }
erro() { printf '\033[1;31m%s\033[0m\n' "$*" >&2; }

porta_ocupada() { ss -ltn 2>/dev/null | grep -q ":$1 "; }

# 1. Docker
if ! docker info >/dev/null 2>&1; then
  azul "Iniciando o Docker Desktop..."
  systemctl --user start docker-desktop 2>/dev/null || true
  for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
  docker info >/dev/null 2>&1 || { erro "Docker não respondeu. Abra o Docker Desktop e rode de novo."; exit 1; }
fi

# 2. Banco
azul "Subindo o banco..."
(cd "$BACK" && docker compose up -d db >/dev/null)
for _ in $(seq 1 30); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' back-db-1 2>/dev/null)" = "healthy" ] && break
  sleep 2
done

# 3. Dependências na primeira vez
[ -d "$BACK/node_modules" ] || (azul "Instalando dependências do back..." && cd "$BACK" && npm install)
[ -d "$FRONT/node_modules" ] || (azul "Instalando dependências do front..." && cd "$FRONT" && npm install)

# 4. API e front, com a saída de cada um marcada
PIDS=()

# encerra o processo e todos os descendentes (npm -> nest/vite -> node)
matar_arvore() {
  local filho
  for filho in $(pgrep -P "$1" 2>/dev/null); do matar_arvore "$filho"; done
  kill "$1" 2>/dev/null || true
}

parar() {
  trap - INT TERM EXIT
  echo
  azul "Parando API e front..."
  for pid in "${PIDS[@]}"; do matar_arvore "$pid"; done
  wait 2>/dev/null || true
  exit 0
}
trap parar INT TERM EXIT

if porta_ocupada 8000; then
  azul "A porta 8000 já está em uso: a API já deve estar rodando."
else
  azul "Subindo a API (http://localhost:8000)..."
  (cd "$BACK" && npm run start:dev 2>&1 | sed -u 's/^/[api]   /') &
  PIDS+=($!)
fi

if porta_ocupada 5173; then
  azul "A porta 5173 já está em uso: o front já deve estar rodando."
else
  azul "Subindo o front (http://localhost:5173)..."
  (cd "$FRONT" && npm run dev 2>&1 | sed -u 's/^/[front] /') &
  PIDS+=($!)
fi

if [ ${#PIDS[@]} -eq 0 ]; then
  azul "Tudo já estava rodando. Abra http://localhost:5173"
  trap - EXIT
  exit 0
fi

azul "Pronto. Abra http://localhost:5173 (Ctrl+C para parar)"
wait
