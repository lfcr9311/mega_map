export function paraCsv(cabecalho: string[], linhas: (string | number | null | undefined)[][]): string {
  const celula = (valor: string | number | null | undefined) => {
    const texto = String(valor ?? "")
    return /[";\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto
  }

  return "﻿" + [cabecalho, ...linhas].map((linha) => linha.map(celula).join(";")).join("\n")
}

export function baixarArquivo(conteudo: string, nome: string, tipo = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }))
  const link = document.createElement("a")
  link.href = url
  link.download = nome
  link.click()
  URL.revokeObjectURL(url)
}

export function nomeDeArquivo(base: string) {
  const limpo = base.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "")
  return `${limpo.toLowerCase() || "export"}-${new Date().toISOString().slice(0, 10)}.csv`
}
