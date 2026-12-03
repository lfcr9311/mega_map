export function formatHhmm(value?: string | number | null): string {
  const text = String(value ?? "").trim()

  if (!text) return "-"

  if (/^\d{3,4}$/.test(text)) {
    const padded = text.padStart(4, "0")
    return `${padded.slice(0, 2)}:${padded.slice(2, 4)}`
  }

  return text
}

export const KM_POR_NM = 1.852

export const kmParaNm = (km: number) => km / KM_POR_NM
