export const PATH_TERM: Record<number, string> = {
  0: 'AF', 2: 'AF', 6: 'AF', 10: 'CA', 14: 'CA', 16: 'CD', 18: 'CD', 22: 'CD',
  24: 'CF', 26: 'CF', 30: 'CF', 32: 'CI', 34: 'CI', 38: 'CI', 40: 'CR',
  42: 'CR', 46: 'CR', 48: 'DF', 50: 'DF', 54: 'DF', 58: 'FA', 62: 'FA',
  64: 'FD', 66: 'FD', 70: 'FD', 72: 'FC', 74: 'FC', 78: 'FC', 80: 'FM',
  82: 'FM', 86: 'FM', 90: 'HA', 94: 'HA', 96: 'HF', 98: 'HF', 102: 'HF',
  104: 'HM', 106: 'HM', 110: 'HM', 112: 'IF', 114: 'IF', 118: 'IF',
  122: 'PI', 128: 'RF', 130: 'RF', 134: 'RF', 136: 'TF', 138: 'TF',
  139: 'TF', 142: 'TF', 146: 'VA', 150: 'VA', 152: 'VD', 154: 'VD',
  160: 'VI', 162: 'VI', 166: 'VI', 168: 'VM', 170: 'VM', 174: 'VM',
  176: 'VR', 178: 'VR',
}

export const FIX_TABLES: Record<number, [string, number, number, number]> = {
  0x20: ['WPT_ENRT.S01', 16, 8, 12],
  0x90: ['VOR_DMEC.S01', 32, 4, 8],
  0xb0: ['NDB_ENRT.S01', 28, 4, 8],
  0x80: ['VOR.S01', 28, 4, 8],
  0x70: ['DME.S01', 32, 4, 8],
  0xa0: ['VOR_DMEN.S01', 20, 4, 8],
}

export const KIND_OF: Record<number, string> = {
  0x20: 'WPT_ENRT', 0x90: 'VOR_DME', 0xb0: 'NDB',
  0x80: 'VOR', 0x70: 'DME', 0xa0: 'VOR_DME',
}

export const SECTION_TABLE: Record<number, [string, number]> = {
  0x0: ['AIRPORT.S01', 40],
  0x1: ['RUNWAY.S01', 20],
  0x2: ['WPT_ENRT.S01', 16],
  0x3: ['WPT_TERM.S01', 16],
  0x7: ['VOR.S01', 28],
  0x8: ['DME.S01', 32],
  0x9: ['VOR_DMEC.S01', 32],
  0xa: ['VOR_DMEN.S01', 20],
  0xb: ['NDB_ENRT.S01', 28],
  0xc: ['NDB_TERM.S01', 16],
}

export const SECTION_KIND: Record<number, string> = {
  0x0: 'AIRPORT', 0x1: 'RUNWAY', 0x2: 'WPT_ENRT', 0x3: 'WPT_TERM',
  0x7: 'VOR', 0x8: 'DME', 0x9: 'VOR_DME', 0xa: 'VOR_DME',
  0xb: 'NDB', 0xc: 'NDB',
}

export const NAVAID_NIBBLES = [0x7, 0x8, 0x9, 0xa, 0xb, 0xc]

export const ALT_DESC = ['+', '-', '', 'B']

export const REQUIRED_FILES = [
  'WPT_ENRT.S01', 'WPT_TERM.S01', 'AIRPORT.S01', 'RUNWAY.S01',
  'VOR.S01', 'VOR_DMEC.S01', 'VOR_DMEN.S01', 'NDB_ENRT.S01',
  'NDB_TERM.S01', 'DME.S01', 'ILS_DMEN.S01',
  'AWY_SEQ.S01',
  'SID.S01', 'STAR.S01', 'APPR.S01',
  'SID_SEQ.S01', 'STAR_SEQ.S01', 'APPR_SEQ.S01',
  'ARPT_SID.S01', 'ARPT_STA.S01', 'ARPT_APP.S01',
]
export const OPTIONAL_FILES = ['LK_FX_AW.S01', 'AIRWAY.S01', 'STANDARD.HD']

export const PROCEDURE_FILES: Record<string, [string, string, string]> = {
  SID: ['ARPT_SID.S01', 'SID.S01', 'SID_SEQ.S01'],
  STAR: ['ARPT_STA.S01', 'STAR.S01', 'STAR_SEQ.S01'],
  APPR: ['ARPT_APP.S01', 'APPR.S01', 'APPR_SEQ.S01'],
}
