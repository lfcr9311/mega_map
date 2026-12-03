import { DeceaNavSource } from './decea/decea.source'
import { FmsNavSource } from './fms/fms.source'
import type { NavSource } from './nav-source'

export const NAV_SOURCES: readonly NavSource[] = [new FmsNavSource(), new DeceaNavSource()]

export const findNavSource = (id: string) => NAV_SOURCES.find((s) => s.id === id)
