import { circleToPolygon, haversineKm, pointInPolygon, roundHalfEven } from './geo'

describe('geo', () => {
  it('arredonda empate exato para o par', () => {
    expect(roundHalfEven(0.015625, 5)).toBe(0.01562)
    expect(roundHalfEven(-0.015625, 5)).toBe(-0.01562)
    expect(roundHalfEven(0.046875, 5)).toBe(0.04688)
    expect(roundHalfEven(2.5)).toBe(2)
    expect(roundHalfEven(3.5)).toBe(4)
    expect(roundHalfEven(1.234567, 3)).toBe(1.235)
  })

  it('circulo vira poligono com o raio certo', () => {
    const poly = circleToPolygon([-15, -47], 50_000)
    expect(poly).toHaveLength(36)
    for (const [lat, lon] of poly) expect(haversineKm(-15, -47, lat, lon)).toBeCloseTo(50, 1)
    expect(pointInPolygon([-15, -47], poly)).toBe(true)
    expect(pointInPolygon([-15, -45], poly)).toBe(false)
  })
})
