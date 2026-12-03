import 'dotenv/config'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { findNavSource, NAV_SOURCES } from '../sources/registry'
import { buildSource } from './pipeline'

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      cycle: { type: 'string' },
      zip: { type: 'string' },
      area: { type: 'string' },
      'no-aip': { type: 'boolean', default: false },
      'data-dir': { type: 'string', default: process.env.NAV_DATA_DIR ?? 'data' },
    },
  })
  const ids = NAV_SOURCES.map((s) => s.id)
  const source = findNavSource(positionals[0] ?? '')
  if (!source) throw new Error(`informe a fonte: ${ids.join(' | ')}`)

  await buildSource(source, {
    cycle: values.cycle,
    zip: values.zip,
    area: values.area?.split(','),
    dataDir: resolve(values['data-dir']!),
    useAip: !values['no-aip'],
    log: (message) => console.log(message),
  })
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
