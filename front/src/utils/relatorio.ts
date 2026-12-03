import type { AreaNotamCsv, RotaAnalisada } from "../types"
import { baixarArquivo, nomeDeArquivo, paraCsv } from "./csv"

export type LinhaRelatorio = {
  rota: RotaAnalisada
  decolagem: number
  chaves: string[]
}

const dataHora = (ms: number) => {
  const d = new Date(ms)
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")} ${d.toISOString().slice(11, 16)}Z`
}

const limites = (n?: AreaNotamCsv) => (n ? `${n.f || "?"} a ${n.g || "?"}` : "")

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

export function exportarRelatorioCsv(linhas: LinhaRelatorio[], notams: Map<string, AreaNotamCsv>, periodo: string) {
  const csv = paraCsv(
    ["Decolagem (UTC)", "Voo", "Origem", "Destino", "Aeronave", "Nível", "NOTAM", "FIR", "Limites", "Validade", "Horário (D)", "Texto"],
    linhas.flatMap(({ rota, decolagem, chaves }) =>
      chaves.map((chave) => {
        const n = notams.get(chave)
        return [
          dataHora(decolagem),
          rota.ident,
          rota.origem,
          rota.destino,
          rota.tipo_anv,
          rota.nivel_voo,
          n?.numero_notam ?? chave,
          n?.fir_match ?? "",
          limites(n),
          n ? `${n.valid_from} a ${n.valid_to}` : "",
          n?.d ?? "",
          (n?.texto_notam ?? "").replace(/\s+/g, " ")
        ]
      })
    )
  )
  baixarArquivo(csv, nomeDeArquivo(`relatorio impactos ${periodo}`))
}

export function imprimirRelatorio(linhas: LinhaRelatorio[], notams: Map<string, AreaNotamCsv>, periodo: string) {
  const usados = new Map<string, AreaNotamCsv>()
  for (const l of linhas) for (const c of l.chaves) {
    const n = notams.get(c)
    if (n) usados.set(c, n)
  }

  const voos = linhas
    .map(
      ({ rota, decolagem, chaves }) => `<tr>
        <td>${dataHora(decolagem)}</td>
        <td><b>${escapar(rota.ident)}</b></td>
        <td>${escapar(rota.origem)} → ${escapar(rota.destino)}</td>
        <td>${escapar(rota.tipo_anv || "")}</td>
        <td>${escapar(String(rota.nivel_voo ?? ""))}</td>
        <td>${chaves.map((c) => escapar(notams.get(c)?.numero_notam ?? c)).join(", ")}</td>
      </tr>`
    )
    .join("")

  const detalhes = [...usados.values()]
    .map(
      (n) => `<div class="notam">
        <h3>${escapar(n.numero_notam)} <small>FIR ${escapar(n.fir_match || "-")} · ${escapar(limites(n))} · ${escapar(n.valid_from)} a ${escapar(n.valid_to)}${n.d ? ` · D) ${escapar(n.d)}` : ""}</small></h3>
        <p>${escapar(n.texto_notam || "")}</p>
      </div>`
    )
    .join("")

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
  <title>Relatório de impactos — ${escapar(periodo)}</title>
  <style>
    body { font: 12px/1.4 system-ui, sans-serif; color: #111; margin: 24px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    h2 { font-size: 14px; margin: 24px 0 8px; }
    .sub { color: #555; margin: 0 0 16px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 4px 6px; border-bottom: 1px solid #ddd; vertical-align: top; }
    th { background: #f2f2f2; }
    .notam { break-inside: avoid; border-left: 3px solid #e4572e; padding: 2px 10px; margin: 0 0 10px; }
    .notam h3 { font-size: 12px; margin: 0; }
    .notam small { font-weight: normal; color: #555; }
    .notam p { margin: 2px 0 0; white-space: pre-wrap; }
    @media print { body { margin: 10mm; } }
  </style></head><body>
  <h1>Voos impactados por NOTAM</h1>
  <p class="sub">${escapar(periodo)} · ${linhas.length} voo(s) · ${usados.size} NOTAM(s) · gerado em ${dataHora(Date.now())}</p>
  <table><thead><tr><th>Decolagem</th><th>Voo</th><th>Trecho</th><th>Aeronave</th><th>Nível</th><th>NOTAMs</th></tr></thead>
  <tbody>${voos}</tbody></table>
  <h2>NOTAMs</h2>${detalhes}
  <script>window.onload = () => window.print()</script>
  </body></html>`

  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }))
  window.open(url, "_blank")
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
