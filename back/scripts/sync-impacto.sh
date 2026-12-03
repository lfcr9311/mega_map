#!/usr/bin/env bash
# Copia o motor de impacto do front para o back (alertas rodam no servidor com a
# mesma conta que a tela faz). Rode depois de mudar estes arquivos no front.
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ORIGEM="$RAIZ/front/src"
DESTINO="$RAIZ/back/src/impacto"
CABECALHO="// GERADO por back/scripts/sync-impacto.sh a partir de front/src: nao edite aqui."

mkdir -p "$DESTINO/utils"
for arquivo in types.ts utils/impactEngine.ts utils/notamSchedule.ts utils/notam.ts utils/time.ts utils/geometry.ts; do
  { echo "$CABECALHO"; echo "/* eslint-disable */"; cat "$ORIGEM/$arquivo"; } > "$DESTINO/$arquivo"
done
echo "Motor de impacto copiado para $DESTINO"
