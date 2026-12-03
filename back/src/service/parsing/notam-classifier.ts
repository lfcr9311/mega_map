import type { AiswebItemModel } from '../../models/notams/aisweb-response.model'

export type AreaKind =
  | 'AIRSPACE_RESERVATION'
  | 'DANGER'
  | 'MILITARY'
  | 'OVERFLYING'
  | 'OTHER'
  | 'PROHIBITED'
  | 'RESTRICTED'
  | 'TEMP_RESTRICTED'
  | 'WARNING_AREA'

export class NotamClassifier {
  private readonly ignoredQCodes = new Set(['QAFTT'])

  private readonly restrictedSubjects = new Set([
    'RA',
    'RD',
    'RM',
    'RO',
    'RP',
    'RR',
    'RT',
  ])

  private isPermanentNotam(item: AiswebItemModel): boolean {
    const validTo = String(item.c ?? '')
      .trim()
      .toUpperCase()
    return validTo === 'PERM'
  }

  normalizeQCode(qcode?: string | null): string {
    return String(qcode ?? '')
      .trim()
      .toUpperCase()
  }

  private getQCodeSubject(qcode?: string | null): string {
    const code = this.normalizeQCode(qcode)
    if (code.length < 3) return ''
    if (code.startsWith('Q')) return code.slice(1, 3)
    return code.slice(0, 2)
  }

  isIgnoredQCode(qcode?: string | null): boolean {
    return this.ignoredQCodes.has(this.normalizeQCode(qcode))
  }

  private textLooksLikeArea(text?: string | null): boolean {
    const value = String(text ?? '').toUpperCase()

    if (!value) return false

    return (
      value.includes('AREA RESTRITA') ||
      value.includes('AREA RESTRITA TEMPORARIAMENTE') ||
      value.includes('AREA PROIBIDA') ||
      value.includes('AREA PERIGOSA') ||
      value.includes('AREA DE PERIGO') ||
      value.includes('AREA DE OPERACAO MILITAR') ||
      value.includes('MILITARY OPERATING AREA') ||
      value.includes('AIRSPACE RESERVATION') ||
      value.includes('AREA DEFINED BY') ||
      value.includes('AREA DELIMITADA') ||
      value.includes('AREA COMPREENDIDA') ||
      value.includes('AREA CIRCULAR') ||
      value.includes('RAIO') ||
      value.includes('WI COORD') ||
      /\bSBR\s?\d{3}\b/.test(value) ||
      /\bSBP\s?\d{3}\b/.test(value) ||
      /\bSBD\s?\d{3}\b/.test(value)
    )
  }

  private isAreaQCode(qcode?: string | null, textE?: string | null): boolean {
    const subject = this.getQCodeSubject(qcode)

    if (this.restrictedSubjects.has(subject)) {
      return true
    }

    if (this.textLooksLikeArea(textE)) {
      return true
    }

    return false
  }

  shouldPlotNotamArea(item: AiswebItemModel): boolean {
    const qcode = this.normalizeQCode(item.cod)

    if (this.isPermanentNotam(item)) return false
    if (this.isIgnoredQCode(qcode)) return false
    if (this.getQCodeSubject(qcode).startsWith('OB')) return false
    if (!this.isAreaQCode(qcode, item.e)) return false

    return true
  }

  inferAreaKindFromQCode(
    qcode?: string | null,
    textE?: string | null,
  ): AreaKind {
    const subject = this.getQCodeSubject(qcode)

    switch (subject) {
      case 'RA':
        return 'AIRSPACE_RESERVATION'
      case 'RD':
        return 'DANGER'
      case 'RM':
        return 'MILITARY'
      case 'RO':
        return 'OVERFLYING'
      case 'RP':
        return 'PROHIBITED'
      case 'RR':
        return 'RESTRICTED'
      case 'RT':
        return 'TEMP_RESTRICTED'
      default:
        if (this.textLooksLikeArea(textE)) {
          return 'WARNING_AREA'
        }
        return 'OTHER'
    }
  }

  private mapAreaKindToAreaType(kind: AreaKind): string {
    switch (kind) {
      case 'PROHIBITED':
        return 'PROHIBITED'
      case 'RESTRICTED':
      case 'TEMP_RESTRICTED':
      case 'AIRSPACE_RESERVATION':
      case 'OVERFLYING':
        return 'RESTRICTED'
      case 'DANGER':
      case 'MILITARY':
      case 'WARNING_AREA':
        return 'DANGER'
      default:
        return 'OTHER'
    }
  }

  inferAreaType(item: AiswebItemModel): string {
    const kind = this.inferAreaKindFromQCode(item.cod, item.e)
    return this.mapAreaKindToAreaType(kind)
  }
}
