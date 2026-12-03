export interface SiigoInvoicePaymentState {
  balance: number | null
  annulled: boolean
  dueDates: string[]
  overdueBalance?: number | null
}

export type SiigoPaymentStatus = 'Pendiente' | 'Vencida' | 'Pagada' | 'Anulada' | 'Por confirmar'

export function colombiaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year}-${values.month}-${values.day}`
}

export function siigoPaymentStatus(invoice: SiigoInvoicePaymentState): SiigoPaymentStatus {
  if (invoice.annulled) return 'Anulada'
  if (invoice.balance !== null && invoice.balance <= 0) return 'Pagada'
  if (invoice.overdueBalance == null) return 'Por confirmar'
  if (invoice.overdueBalance > 0) return 'Vencida'
  return 'Pendiente'
}
