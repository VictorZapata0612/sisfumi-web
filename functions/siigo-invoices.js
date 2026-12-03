'use strict'

const POSITIVE_AMOUNT = /^(?:\d+)(?:\.\d+)?$/
function cents(value) {
  if (!['number', 'string'].includes(typeof value) || !POSITIVE_AMOUNT.test(String(value))) return null
  const amount = Math.round(Number(value) * 100)
  return Number.isSafeInteger(amount) ? amount : null
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(value + 'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function overdueBalance(invoice, today) {
  const balance = cents(invoice.balance)
  if (invoice.annulled === true || balance === 0) return 0
  if (balance === null || !Array.isArray(invoice.payments)) return null
  const payments = invoice.payments.map(payment => ({
    value: cents(payment?.value),
    date: validDate(payment?.due_date) ? payment.due_date : null,
  }))
  if (!payments.length || payments.some(p => p.value === null)) return null
  const positive = payments.filter(p => p.value > 0)
  if (!positive.length) return null
  const scheduled = positive.reduce((total, p) => total + p.value, 0)
  const past = positive.filter(p => p.date && p.date < today).reduce((total, p) => total + p.value, 0)
  const future = positive.filter(p => p.date && p.date >= today).reduce((total, p) => total + p.value, 0)
  if (!Number.isSafeInteger(scheduled) || balance > scheduled) return null
  // The total balance does not tell which installments a partial payment covered.
  // Only report an amount where every possible allocation yields the same answer.
  if (past === scheduled) return balance / 100
  if (future === scheduled) return 0
  if (past + future === scheduled && balance === scheduled) return past / 100
  return null
}

function branchNumber(value) {
  if (value == null || !['number', 'string'].includes(typeof value) || !/^\d+$/.test(String(value))) return null
  return Number.isSafeInteger(Number(value)) ? Number(value) : null
}

function matchesSiigoBranch(customer, link) {
  const id = String(customer?.identification ?? '').trim()
  const expectedId = String(link?.identification ?? '').trim()
  const actual = branchNumber(customer?.branch_office ?? 0)
  const expected = branchNumber(link?.branchOffice ?? 0)
  return /^\d+$/.test(id) && id === expectedId && actual !== null && expected !== null && actual === expected
}

async function listInvoicePages(requestPage, pageSize = 100, maxPages = 100) {
  const invoices = new Map()
  for (let page = 1; page <= maxPages; page++) {
    const data = await requestPage(page, pageSize)
    if (!Array.isArray(data?.results)) throw new Error('Respuesta de facturas inválida')
    let newInvoices = 0
    for (const invoice of data.results) {
      if (!invoice?.id) throw new Error('Factura sin identificador')
      if (!invoices.has(invoice.id)) newInvoices++
      invoices.set(invoice.id, invoice)
    }
    const effective = Number(data.pagination?.page_size) || pageSize
    const total = data.pagination?.total_results == null ? null : Number(data.pagination.total_results)
    const more = Number.isSafeInteger(total) && total >= 0 ? page * effective < total : data.results.length >= effective
    if (!more) return [...invoices.values()]
    if (!newInvoices) throw new Error('La paginación de Siigo no avanzó')
  }
  throw new Error('Hay demasiadas páginas de facturas')
}

module.exports = { overdueBalance, matchesSiigoBranch, listInvoicePages }
