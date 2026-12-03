import { describe, expect, it } from "vitest"
import { lineIntersectsCircle, lineIntersectsPolygon, pointInPolygon, segmentDistanceToPointMeters } from "./geometry"
import type { LatLon } from "../types"

const quadrado: LatLon[] = [
  [0, 0],
  [0, 1],
  [1, 1],
  [1, 0],
  [0, 0]
]

describe("geometria", () => {
  it("ponto dentro e fora do poligono", () => {
    expect(pointInPolygon([0.5, 0.5], quadrado)).toBe(true)
    expect(pointInPolygon([1.5, 0.5], quadrado)).toBe(false)
  })

  it("linha que atravessa o poligono sem ter ponto dentro", () => {
    expect(lineIntersectsPolygon([[0.5, -1], [0.5, 2]], quadrado)).toBe(true)
    expect(lineIntersectsPolygon([[2, -1], [2, 2]], quadrado)).toBe(false)
  })

  it("distancia de um ponto ao trecho pelo circulo maximo", () => {
    const d = segmentDistanceToPointMeters([0, 0], [0, 2], [1, 1])
    expect(d).toBeGreaterThan(110_000)
    expect(d).toBeLessThan(112_000)
  })

  it("linha que so tangencia o circulo nao conta", () => {
    expect(lineIntersectsCircle([[1, -1], [1, 1]], [0, 0], 111_200)).toBe(false)
    expect(lineIntersectsCircle([[1, -1], [1, 1]], [0, 0], 150_000)).toBe(true)
  })
})
