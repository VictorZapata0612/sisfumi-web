export interface SiigoInvoicePaymentState {
  balance: number | null
  annulled: boolean
  dueDates: string[]
}

export type SiigoPaymentStatus = 'Pendiente' | 'Vencida' | 'Pagada' | 'Anulada'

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
  if (invoice.dueDates.some((date) => date < colombiaToday())) return 'Vencida'
  return 'Pendiente'
}
