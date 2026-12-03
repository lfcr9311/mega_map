export const EARTH_RADIUS_KM = 6371.0088

export type LatLon = [number, number]
export type Polygon = readonly LatLon[]

const radians = (d: number) => (d * Math.PI) / 180

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = radians(lat1)
  const p2 = radians(lat2)
  const dp = radians(lat2 - lat1)
  const dl = radians(lon2 - lon1)
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h))
}

export const planarDistance = (a: LatLon, b: LatLon) => Math.hypot(a[0] - b[0], a[1] - b[1])

export function pointInPolygon(p: LatLon, poly: Polygon): boolean {
  const [lat, lon] = p
  let inside = false
  let j = poly.length - 1
  for (let i = 0; i < poly.length; i++) {
    const [lat1, lon1] = poly[i]
    const [lat2, lon2] = poly[j]
    if (lon1 > lon !== lon2 > lon && lat < ((lat2 - lat1) * (lon - lon1)) / (lon2 - lon1) + lat1) {
      inside = !inside
    }
    j = i
  }
  return inside
}

export function segmentsCross(p1: LatLon, p2: LatLon, p3: LatLon, p4: LatLon): boolean {
  const d = (a: LatLon, b: LatLon, c: LatLon) =>
    (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1])
  const d1 = d(p3, p4, p1)
  const d2 = d(p3, p4, p2)
  const d3 = d(p1, p2, p3)
  const d4 = d(p1, p2, p4)
  return ((d1 > 0 && 0 > d2) || (d1 < 0 && 0 < d2)) && ((d3 > 0 && 0 > d4) || (d3 < 0 && 0 < d4))
}

export function segmentIntersectsPolygon(p1: LatLon, p2: LatLon, poly: Polygon): boolean {
  if (pointInPolygon(p1, poly) || pointInPolygon(p2, poly)) return true
  let j = poly.length - 1
  for (let i = 0; i < poly.length; i++) {
    if (segmentsCross(p1, p2, poly[i], poly[j])) return true
    j = i
  }
  return false
}

export function centroid(poly: Polygon): LatLon {
  let lat = 0
  let lon = 0
  for (const p of poly) {
    lat += p[0]
    lon += p[1]
  }
  return [lat / poly.length, lon / poly.length]
}

export function maxRadius(poly: Polygon, center: LatLon): number {
  return Math.max(...poly.map((p) => planarDistance(p, center)))
}

export function bounds(poly: Polygon): [number, number, number, number] {
  const lats = poly.map((p) => p[0])
  const lons = poly.map((p) => p[1])
  return [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)]
}

export function circleToPolygon(center: LatLon, radiusM: number, sides = 36): LatLon[] {
  const d = radiusM / 1000 / EARTH_RADIUS_KM
  const lat1 = radians(center[0])
  const lon1 = radians(center[1])
  const out: LatLon[] = []
  for (let k = 0; k < sides; k++) {
    const brg = (2 * Math.PI * k) / sides
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg))
    const lon2 =
      lon1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2))
    out.push([(lat2 * 180) / Math.PI, (lon2 * 180) / Math.PI])
  }
  return out
}

export function roundHalfEven(x: number, digits = 0): number {
  const abs = Math.abs(x)
  let text = abs.toFixed(digits)
  const tail = abs.toFixed(digits + 60).slice(-60)
  const isTie = tail[0] === '5' && /^0*$/.test(tail.slice(1))
  if (isTie && (text.charCodeAt(text.length - 1) - 48) % 2 === 1) {
    const scaled = (BigInt(text.replace('.', '')) - 1n).toString().padStart(digits + 1, '0')
    text = digits ? `${scaled.slice(0, -digits)}.${scaled.slice(-digits)}` : scaled
  }
  return x < 0 ? -Number(text) : Number(text)
}
