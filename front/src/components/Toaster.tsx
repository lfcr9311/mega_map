import { X } from "lucide-react"
import type { Toast } from "../hooks/useToasts"

export function Toaster({ toasts, onClose }: { toasts: Toast[]; onClose: (id: number) => void }) {
  return (
    <div className="toaster" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.tipo === "erro" ? "toast-error" : ""}`} role="status">
          <span>{toast.texto}</span>
          <button type="button" className="icon-btn" aria-label="Fechar aviso" onClick={() => onClose(toast.id)}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}
