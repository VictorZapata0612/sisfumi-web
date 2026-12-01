export interface ParsedColombianNit {
  identification: string
  checkDigit: string
}

export function parseColombianNit(value: unknown, fallbackCheckDigit = ''): ParsedColombianNit {
  const compact = String(value ?? '').trim().replace(/[.\s]/g, '')
  const withDigit = compact.match(/^(\d+)-(\d)$/)
  if (withDigit) return { identification: withDigit[1] ?? '', checkDigit: withDigit[2] ?? '' }
  return {
    identification: compact.replace(/\D/g, ''),
    checkDigit: String(fallbackCheckDigit || '').replace(/\D/g, '').slice(-1),
  }
}

export function formatColombianNit(value: unknown, checkDigit = ''): string {
  const parsed = parseColombianNit(value, checkDigit)
  return parsed.checkDigit ? `${parsed.identification}-${parsed.checkDigit}` : parsed.identification
}
