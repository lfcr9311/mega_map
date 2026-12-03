# Mega Map: front

Interface em React, Vite e Leaflet. Junta o `rpl_front` (NOTAMs, voos RPL, áreas, rota manual) com o planejador de rotas do `conras`.

## Rodando

```bash
npm install
npm run dev     # http://localhost:5173, API em http://localhost:8000
```

Com container, depois de subir a API do repositório `back`:

```bash
docker compose up -d --build    # http://localhost:8080
```

`VITE_API_URL` define a URL da API (padrão `http://localhost:8000`). Vazia, usa a mesma origem.

## O que mudou em relação aos projetos antigos

- **Fonte de navegação:** o seletor na barra lateral vale para o planejador, a rota manual e as rotas RPL. Trocar a fonte descarta a rota do planejador, porque os ids de nó são de cada grafo.
- **Planejador de rota:** SID/STAR por pista, nível de aerovia, tabela editável, DCT por perna e desvio de NOTAM. Código em `hooks/usePlanner.ts`, `components/PlannerSection.tsx` e `components/PlannerLayer.tsx`.
