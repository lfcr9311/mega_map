import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { randomUUID } from 'crypto'
import * as xlsx from 'xlsx'
import { PrismaService } from '../prisma/prisma.service'

type RplLine = {
  flightNumber: string
  equipment: string
  startDate: string | null
  endDate: string | null
  days: boolean[]
  departure: string
  eobt: string
  speed: string
  flightLevel: string
  route: string
  arrival: string
  eet: string
  remarks: string
  originalLine: string
}

export type RplImportResult = {
  importId: string
  filename: string
  totalLines: number
  imported: number
  ignored: number
}

const MIN_FIELDS = 20

@Injectable()
export class RplImportService {
  private readonly logger = new Logger(RplImportService.name)

  constructor(private readonly prisma: PrismaService) {}

  async importXlsx(buffer: Buffer, filename: string): Promise<RplImportResult> {
    const lines = this.readLines(buffer)
    const flights: RplLine[] = []

    for (const line of lines) {
      const flight = this.parseLine(line)
      if (flight) flights.push(flight)
    }

    if (flights.length === 0) {
      throw new BadRequestException('Nenhum voo RPL válido encontrado na planilha')
    }

    const importId = randomUUID()

    await this.prisma.$transaction(
      [
        this.prisma.rplFlight.deleteMany(),
        this.prisma.rplFlight.createMany({
          data: flights.map((flight) => ({
            flightNumber: flight.flightNumber,
            equipment: flight.equipment,
            startDate: flight.startDate ? new Date(flight.startDate) : null,
            endDate: flight.endDate ? new Date(flight.endDate) : null,
            isMonday: flight.days[0],
            isTuesday: flight.days[1],
            isWednesday: flight.days[2],
            isThursday: flight.days[3],
            isFriday: flight.days[4],
            isSaturday: flight.days[5],
            isSunday: flight.days[6],
            departure: flight.departure,
            arrival: flight.arrival,
            eobt: flight.eobt,
            speed: flight.speed,
            flightLevel: flight.flightLevel,
            route: flight.route,
            eet: flight.eet,
            remarks: flight.remarks,
            originalLine: flight.originalLine,
          })),
        }),
        this.prisma.rplImportControl.create({
          data: { id: importId, filename, totalFlights: flights.length },
        }),
      ],
    )

    this.logger.log(`RPL ${filename}: ${flights.length} voos importados de ${lines.length} linhas`)

    return {
      importId,
      filename,
      totalLines: lines.length,
      imported: flights.length,
      ignored: lines.length - flights.length,
    }
  }

  private readLines(buffer: Buffer): string[] {
    let workbook: xlsx.WorkBook

    try {
      workbook = xlsx.read(buffer, { type: 'buffer' })
    } catch (error) {
      throw new BadRequestException('Não foi possível ler a planilha')
    }

    const lines: string[] = []

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName]
      if (!sheet) continue

      const rows = xlsx.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        raw: false,
      })

      for (const row of rows) {
        const cells = row.map((cell) => String(cell ?? '').trim())
        const line = cells.some((cell) => cell.includes(';'))
          ? cells.filter(Boolean).join(';')
          : cells.join(';')

        if (line.replace(/;/g, '').trim()) {
          lines.push(line)
        }
      }
    }

    return lines
  }

  private parseLine(line: string): RplLine | null {
    const fields = line.split(';').map((field) => field.trim())

    if (fields.length < MIN_FIELDS) return null
    if (fields[0] !== '+') return null

    const flightNumber = fields[10].toUpperCase()
    const departure = fields[13].toUpperCase()
    const arrival = fields[18].toUpperCase()

    if (!flightNumber) return null
    if (!/^[A-Z]{4}$/.test(departure) || !/^[A-Z]{4}$/.test(arrival)) return null

    return {
      flightNumber,
      equipment: fields[11].toUpperCase(),
      startDate: this.parseDate(fields[1]),
      endDate: this.parseDate(fields[2]),
      days: fields.slice(3, 10).map((day) => day !== '' && day !== '0'),
      departure,
      eobt: fields[14],
      speed: fields[15].toUpperCase(),
      flightLevel: fields[16].toUpperCase(),
      route: fields[17].toUpperCase(),
      arrival,
      eet: fields[19],
      remarks: fields[20] ?? '',
      originalLine: line,
    }
  }

  private parseDate(value: string): string | null {
    const match = String(value ?? '').match(/^(\d{2})(\d{2})(\d{2})$/)
    if (!match) return null

    const [, dd, mm, yy] = match
    const iso = `20${yy}-${mm}-${dd}`
    const parsed = new Date(iso)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso) ? iso : null
  }
}
