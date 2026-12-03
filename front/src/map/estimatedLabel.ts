import L from "leaflet"

export function estimatedPointLabelIcon(ident: string, estimado: string) {
  const el = document.createElement("div")
  el.className = "estimated-label"

  const dot = document.createElement("span")
  dot.className = "estimated-label-dot"

  const text = document.createElement("span")
  text.className = "estimated-label-text"
  text.textContent = `${ident || "PONTO"} ${estimado || "-"}`

  el.append(dot, text)

  return L.divIcon({
    className: "estimated-point-label",
    html: el,
    iconSize: [1, 1],
    iconAnchor: [0, 0]
  })
}
