import { useState } from "react"
import { Trash2 } from "lucide-react"
import type { NotamComments } from "../hooks/useNotamComments"

function quando(iso: string) {
  const d = new Date(iso)
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}Z`
}

export function NotamCommentsBox({ numero, comentarios }: { numero: string; comentarios: NotamComments }) {
  const [texto, setTexto] = useState("")
  const lista = comentarios.porNumero.get(numero) ?? []
  const podeEnviar = texto.trim() && comentarios.autor.trim() && !comentarios.salvando

  return (
    <div className="comments">
      <h3 className="details-section">Comentários da equipe ({lista.length})</h3>

      {lista.length ? (
        <ul className="comments-list">
          {lista.map((c) => (
            <li key={c.id}>
              <div className="comments-meta">
                <strong>{c.autor}</strong> · {quando(c.criado_em)}
                <button
                  type="button"
                  className="icon-btn icon-btn-small"
                  aria-label="Apagar comentário"
                  title="Apagar comentário"
                  onClick={() => {
                    if (window.confirm("Apagar este comentário? Ele some para toda a equipe.")) void comentarios.remover(c.id)
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <div className="comments-text">{c.texto}</div>
            </li>
          ))}
        </ul>
      ) : null}

      <form
        className="comments-form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!podeEnviar) return
          if (await comentarios.adicionar(numero, texto.trim())) setTexto("")
        }}
      >
        <input
          className="input"
          value={comentarios.autor}
          onChange={(e) => comentarios.setAutor(e.target.value.slice(0, 80))}
          placeholder="Seu nome"
          aria-label="Seu nome"
        />
        <textarea
          className="textarea"
          value={texto}
          onChange={(e) => setTexto(e.target.value.slice(0, 2000))}
          placeholder="Ex.: confirmado com o ACC, área inativa à noite"
          aria-label="Comentário"
          rows={2}
        />
        <button type="submit" className="btn btn-secondary btn-small" disabled={!podeEnviar}>
          {comentarios.salvando ? "Salvando..." : "Comentar"}
        </button>
      </form>
    </div>
  )
}
