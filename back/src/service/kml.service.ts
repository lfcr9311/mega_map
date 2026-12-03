import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { XMLParser } from 'fast-xml-parser'
import { KmlAreaModel, LatLon } from '../models/notams/kml-area.model'

type XmlNode = Record<string, unknown>

@Injectable()
export class KmlService {
  private readonly logger = new Logger(KmlService.name)

  private readonly parser = new XMLParser({
    ignoreAttributes: true,
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: true,
    isArray: (name) =>
      ['Placemark', 'Polygon', 'LineString', 'MultiGeometry', 'innerBoundaryIs'].includes(name),
  })

  parseAreas(content: string): KmlAreaModel[] {
    const text = String(content ?? '').trim()

    if (!text.startsWith('<')) {
      throw new BadRequestException('Arquivo inválido. Envie um .kml (KMZ não é suportado)')
    }

    let tree: XmlNode

    try {
      tree = this.parser.parse(text) as XmlNode
    } catch (error) {
      this.logger.error('Erro ao ler KML', error as Error)
      throw new BadRequestException('Não foi possível ler o KML')
    }

    const placemarks: XmlNode[] = []
    this.collectPlacemarks(tree, placemarks)

    const areas: KmlAreaModel[] = []

    placemarks.forEach((placemark, index) => {
      const baseName = this.readText(placemark.name) || `KML ${index + 1}`
      const description = this.readText(placemark.description)
      const rings = this.extractRings(placemark)

      rings.forEach((ring, ringIndex) => {
        areas.push({
          nome: rings.length > 1 ? `${baseName} (${ringIndex + 1})` : baseName,
          descricao: description || undefined,
          coords_latlon: ring,
        })
      })
    })

    this.logger.log(`KML: ${placemarks.length} placemarks, ${areas.length} áreas`)

    return areas
  }

  private collectPlacemarks(node: unknown, out: XmlNode[]) {
    if (Array.isArray(node)) {
      node.forEach((item) => this.collectPlacemarks(item, out))
      return
    }

    if (!node || typeof node !== 'object') {
      return
    }

    for (const [key, value] of Object.entries(node as XmlNode)) {
      if (key === 'Placemark') {
        out.push(...(value as XmlNode[]))
      } else {
        this.collectPlacemarks(value, out)
      }
    }
  }

  private extractRings(node: XmlNode): LatLon[][] {
    const rings: LatLon[][] = []

    for (const polygon of (node.Polygon as XmlNode[] | undefined) ?? []) {
      const outer = polygon.outerBoundaryIs as XmlNode | undefined
      const ring = this.parseCoordinates((outer?.LinearRing as XmlNode | undefined)?.coordinates)

      if (ring.length >= 3) {
        rings.push(this.closeRing(ring))
      }
    }

    for (const line of (node.LineString as XmlNode[] | undefined) ?? []) {
      const coords = this.parseCoordinates(line.coordinates)

      if (coords.length >= 4 && this.samePoint(coords[0], coords[coords.length - 1])) {
        rings.push(coords)
      }
    }

    for (const multi of (node.MultiGeometry as XmlNode[] | undefined) ?? []) {
      rings.push(...this.extractRings(multi))
    }

    return rings
  }

  private parseCoordinates(value: unknown): LatLon[] {
    const text = this.readText(value)

    if (!text) {
      return []
    }

    const result: LatLon[] = []

    for (const tuple of text.split(/\s+/)) {
      const [lon, lat] = tuple.split(',').map(Number)

      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        result.push([lat, lon])
      }
    }

    return result
  }

  private closeRing(ring: LatLon[]): LatLon[] {
    const first = ring[0]
    const last = ring[ring.length - 1]

    return this.samePoint(first, last) ? ring : [...ring, first]
  }

  private samePoint(a: LatLon, b: LatLon): boolean {
    return a[0] === b[0] && a[1] === b[1]
  }

  private readText(value: unknown): string {
    if (value === undefined || value === null) {
      return ''
    }

    if (typeof value === 'object') {
      const inner = (value as XmlNode)['#text']
      return inner === undefined ? '' : String(inner).trim()
    }

    return String(value).trim()
  }
}
