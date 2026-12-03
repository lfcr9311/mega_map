export function ErrorScreen({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="screen-center">
      <div className="error-box" role="alert">
        <strong>Não foi possível carregar os dados</strong>
        <p>{error || "A API não respondeu."}</p>
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Tentar novamente
        </button>
      </div>
    </div>
  )
}
