'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { overdueBalance, matchesSiigoBranch, listInvoicePages } = require('../siigo-invoices')
const today = '2026-12-03'
const payments = [{ value: 100_000, due_date: '2026-11-30' }, { value: 100_000, due_date: '2026-12-15' }]

test('cuotas mixtas sin abono: suma solo la cuota vencida', () => {
  assert.equal(overdueBalance({ balance: 200_000, payments }, today), 100_000)
})
test('cuotas mixtas con abono: no inventa ni carga todo el saldo al vencido', () => {
  assert.equal(overdueBalance({ balance: 150_000, payments }, today), null)
})
test('abono con todas las cuotas vencidas: usa el saldo real', () => {
  assert.equal(overdueBalance({ balance: 75_000, payments: [payments[0]] }, today), 75_000)
})
test('fecha de hoy y cuotas futuras: no vencidas', () => {
  assert.equal(overdueBalance({ balance: 80, payments: [{ value: 100, due_date: today }] }, today), 0)
})
test('sin vencimiento verificable, pagada y anulada', () => {
  assert.equal(overdueBalance({ balance: 10, payments: [{ value: 10, due_date: '2026-02-30' }] }, today), null)
  assert.equal(overdueBalance({ balance: 0, payments }, today), 0)
  assert.equal(overdueBalance({ balance: 10, annulled: true }, today), 0)
})
test('factura 101: conserva las dos páginas', async () => {
  const pages = []
  const invoices = await listInvoicePages(async (page, size) => {
    pages.push(page)
    return { results: Array.from({ length: page === 1 ? size : 1 }, (_, i) => ({ id: String((page - 1) * size + i + 1) })), pagination: { page_size: size, total_results: 101 } }
  })
  assert.deepEqual(pages, [1, 2])
  assert.equal(invoices.length, 101)
  assert.equal(invoices.at(-1).id, '101')
})
test('no presenta un listado parcial como completo si Siigo repite páginas', async () => {
  await assert.rejects(listInvoicePages(async () => ({ results: [{ id: '1' }], pagination: { page_size: 1, total_results: 3 } }), 1), /no avanzó/)
})
test('mismo NIT con dos sucursales: solo corresponde la sucursal elegida', () => {
  const link = { identification: '901234567', branchOffice: 2 }
  assert.equal(matchesSiigoBranch({ identification: '901234567', branch_office: '02' }, link), true)
  assert.equal(matchesSiigoBranch({ identification: '901234567', branch_office: 1 }, link), false)
  assert.equal(matchesSiigoBranch({ identification: '101234567', branch_office: 2 }, link), false)
  assert.equal(matchesSiigoBranch(null, link), false)
})
