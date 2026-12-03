<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { httpsCallable } from 'firebase/functions'
import { functions } from '@/firebase/config'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'
import { useSiigoStore } from '@/stores/siigo'
import { useRoute } from 'vue-router'
import { downloadReport, type ReportCell as Cell } from '@/utils/reportExports'

type ReportRow = { label: string; visits: number; completed: number }
type Report = {
  kpis: { totalInvoiced: number; totalPendingBilling: number; totalVisits: number; billedVisits: number }
  monthlyTrend: number[]
  topClients: { clientId: string; clientName: string; totalInvoiced: number }[]
  operational?: {
    months: { visits: number; completed: number; pendingBilling: number }[]
    statuses: { scheduled: number; completed: number; cancelled: number; other: number }
    clientsWithVisits: number
    techniciansWithVisits: number
    services: ReportRow[]
    clients: ReportRow[]
    technicians: ReportRow[]
    zones: ReportRow[]
  }
  siigoReconciliation?: {
    linkedClientsWithCompletedVisits: number
    completedVisits: number
    linkedVisits: number
    unlinkedVisits: number
    includedVisits: number
    invoiceCount: number
    linkedInvoiceValue: number
    issuedInYearCount: number
    issuedInYearValue: number
    monthly: { completed: number; linked: number; unlinked: number; included: number }[]
    invoices: { invoiceId: string; invoiceName: string; invoiceDate: string; clientName: string; invoiceTotal: number; linkedVisits: number; includedVisits: number; localBranches: string[] }[]
  }
}

const tabs = [
  { id: 'summary', label: 'Resumen', icon: 'fa-chart-column' },
  { id: 'services', label: 'Servicios', icon: 'fa-bug' },
  { id: 'clients', label: 'Clientes', icon: 'fa-users' },
  { id: 'technicians', label: 'Técnicos', icon: 'fa-hard-hat' },
  { id: 'billing', label: 'Resumen económico', icon: 'fa-file-invoice' },
  { id: 'siigo', label: 'Ejecución · Siigo', icon: 'fa-link' },
  { id: 'portfolio', label: 'Cartera Siigo', icon: 'fa-wallet' },
] as const
type Tab = (typeof tabs)[number]['id']
const settings = useSettingsStore()
const siigoStore = useSiigoStore()
const route = useRoute()
const auth = useAuthStore()
const year = ref(Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'America/Bogota' }).format(new Date())))
const zone = ref(auth.userZone && auth.userRole !== 'admin' && auth.userRole !== 'superadmin' ? auth.userZone : 'Todos')
const zoneOptions = computed(() => {
  const zones = settings.businessData.businessZones ?? []
  return auth.userZone ? zones.filter((item) => item.name === auth.userZone) : zones
})
const canSeeAllZones = computed(() => !auth.userZone || auth.userRole === 'admin' || auth.userRole === 'superadmin')
const years = Array.from({ length: 5 }, (_, index) => year.value - index)
const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const active = ref<Tab>('summary')
const report = ref<Report>()
const siigoInvoicePage = ref(1)
const siigoInvoicePageSize = 50
const generatedFor = ref<{ year: number; zone: string }>()
const loading = ref(false)
const exporting = ref(false)
const error = ref('')
const exportError = ref('')
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })
const number = new Intl.NumberFormat('es-CO')
const ops = computed(() => report.value?.operational)

const statistics = computed(() => {
  if (!ops.value || !report.value) return []
  const { statuses, clientsWithVisits, techniciansWithVisits } = ops.value
  const eligible = statuses.scheduled + statuses.completed
  return [
    { label: 'Visitas registradas', value: number.format(report.value.kpis.totalVisits), icon: 'fa-calendar-alt' },
    { label: 'Visitas realizadas', value: number.format(statuses.completed), icon: 'fa-check-circle' },
    { label: 'Cumplimiento operativo', value: eligible ? Math.round(statuses.completed / eligible * 100) + '%' : '—', icon: 'fa-chart-line' },
    { label: 'Clientes con visitas', value: number.format(clientsWithVisits), icon: 'fa-users' },
    { label: 'Técnicos con asignaciones', value: number.format(techniciansWithVisits), icon: 'fa-hard-hat' },
  ]
})
const monthlyVisits = computed(() => ops.value?.months.map((item) => item.visits) ?? [])
const monthlyCompleted = computed(() => ops.value?.months.map((item) => item.completed) ?? [])
const financeTrend = computed(() => report.value?.monthlyTrend ?? [])
const siigoInvoiceRows = computed(() => report.value?.siigoReconciliation?.invoices ?? [])
const siigoInvoicePages = computed(() => Math.max(1, Math.ceil(siigoInvoiceRows.value.length / siigoInvoicePageSize)))
const visibleSiigoInvoiceRows = computed(() => siigoInvoiceRows.value.slice((siigoInvoicePage.value - 1) * siigoInvoicePageSize, siigoInvoicePage.value * siigoInvoicePageSize))
const seriesMax = computed(() => Math.max(1, ...monthlyVisits.value))
const breakdownTitle = computed(() => ({
  summary: 'Actividad por zona',
  services: 'Visitas por tipo de servicio',
  clients: 'Visitas por cliente',
  technicians: 'Visitas asignadas por técnico',
  billing: 'Clientes con mayor facturación',
  siigo: 'Conciliación de visitas con Siigo',
  portfolio: 'Cartera vigente de Siigo',
})[active.value])
const breakdown = computed(() => {
  if (active.value === 'siigo' || active.value === 'portfolio') return []
  if (!ops.value) return []
  return ({ summary: ops.value.zones, services: ops.value.services, clients: ops.value.clients, technicians: ops.value.technicians, billing: [], siigo: [], portfolio: [] })[active.value]
})
const statusRows = computed(() => ops.value ? [
  { label: 'Programadas', value: ops.value.statuses.scheduled },
  { label: 'Realizadas', value: ops.value.statuses.completed },
  { label: 'Canceladas', value: ops.value.statuses.cancelled },
  { label: 'Otros estados', value: ops.value.statuses.other },
] : [])
const zoneLabel = (value: string) => value === 'Todos' ? 'Todas las zonas' : value

async function generate() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  exportError.value = ''
  const filters = { year: year.value, zone: zone.value }
  try {
    if (active.value === 'portfolio') {
      await siigoStore.fetchPortfolio({ zone: zone.value === 'Todos' ? undefined : zone.value })
      generatedFor.value = filters
      return
    }
    const reportPromise = httpsCallable<typeof filters, Report>(functions, 'getAnnualBillingReport')(filters)
    const portfolioPromise = siigoStore.fetchPortfolio({ zone: zone.value === 'Todos' ? undefined : zone.value })
    const [result] = await Promise.all([reportPromise, portfolioPromise])
    report.value = result.data
    siigoInvoicePage.value = 1
    generatedFor.value = filters
  } catch (err) {
    if (active.value !== 'portfolio') {
      error.value = err instanceof Error ? err.message : 'No se pudo generar el reporte.'
    }
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void settings.fetchBusinessData()
  if (route.query.tab === 'siigo-portfolio') {
    active.value = 'portfolio'
    void generate()
  }
})

function reportTables() {
  const data = report.value
  if (!data) return []
  const operational = data.operational
  const group = (title: string, rows: ReportRow[]) => ({
    title, columns: ['Nombre', 'Visitas', 'Realizadas'],
    rows: rows.map((row): Cell[] => [row.label, row.visits, row.completed]),
  })
  const tables: { title: string; columns: string[]; rows: Cell[][] }[] = []
  if (operational) {
    tables.push(
      { title: 'Indicadores', columns: ['Indicador', 'Valor'], rows: statistics.value.map((item) => [item.label, item.value]) },
      { title: 'Estados de visita', columns: ['Estado', 'Visitas'], rows: statusRows.value.map((item) => [item.label, item.value]) },
      group('Actividad por zona', operational.zones),
      group('Visitas por servicio', operational.services),
      group('Visitas por cliente', operational.clients),
      group('Asignaciones por técnico', operational.technicians),
    )
  }
  if (data.siigoReconciliation) {
    const siigo = data.siigoReconciliation
    tables.push({
      title: 'Ejecución frente a Siigo', columns: ['Indicador', 'Visitas / valor'], rows: [
        ['Clientes Siigo con visitas realizadas', siigo.linkedClientsWithCompletedVisits],
        ['Visitas realizadas de clientes Siigo', siigo.completedVisits],
        ['Visitas vinculadas a factura Siigo', siigo.linkedVisits],
        ['Visitas realizadas sin vínculo Siigo', siigo.unlinkedVisits],
        ['Refuerzos incluidos sin cobro aparte', siigo.includedVisits],
        ['Facturas Siigo asociadas', siigo.invoiceCount],
        ['Facturas vinculadas emitidas en el año seleccionado', siigo.issuedInYearCount],
        ['Valor completo de esas facturas (no prorrateado)', siigo.issuedInYearValue],
        ['Valor completo de todas las facturas vinculadas a visitas del periodo', siigo.linkedInvoiceValue],
      ],
    }, {
      title: 'Ejecución mensual frente a Siigo', columns: ['Mes', 'Realizadas', 'Con factura Siigo', 'Sin vínculo Siigo', 'Incluidas'],
      rows: months.map((month, index) => {
        const item = siigo.monthly[index]
        return [month, item?.completed ?? 0, item?.linked ?? 0, item?.unlinked ?? 0, item?.included ?? 0]
      }),
    }, {
      title: 'Facturas Siigo vinculadas a visitas del periodo',
      columns: ['Factura', 'Cliente', 'Fecha de emisión', 'Sedes SisFumi', 'Visitas vinculadas', 'Incluidas', 'Valor total factura'],
      rows: siigo.invoices.map((invoice) => [invoice.invoiceName, invoice.clientName, invoice.invoiceDate, invoice.localBranches.join(', '), invoice.linkedVisits, invoice.includedVisits, invoice.invoiceTotal]),
    })
  }
  if (siigoStore.portfolio) {
    const portfolio = siigoStore.portfolio
    tables.push({
      title: 'Cartera Siigo', columns: ['Indicador', 'Valor'], rows: [
        ['Clientes vinculados consultados', portfolio.processedCustomers],
        ['Facturas abiertas', portfolio.openInvoiceCount],
        ['Saldo pendiente conocido', portfolio.totalOpenBalance],
        ['Facturas vencidas', portfolio.overdueInvoiceCount],
        ['Saldo vencido confirmado', portfolio.totalOverdueBalance],
        ['Facturas con vencido por confirmar', portfolio.unknownOverdueInvoiceCount ?? 'No informado'],
        ['Facturas pagadas', portfolio.paidInvoiceCount],
        ['Facturas sin saldo informado', portfolio.unknownBalanceInvoiceCount],
      ],
    }, {
      title: 'Mayores saldos vencidos en Siigo', columns: ['Cliente', 'NIT', 'Sucursal', 'Saldo pendiente', 'Saldo vencido'],
      rows: portfolio.topOverdueClients.map((client) => [client.clientName, client.identification, client.branchOffice, client.openBalance, client.overdueBalance]),
    })
  }
  tables.push({
    title: 'Resumen económico',
    columns: ['Indicador', 'Total COP'],
    rows: [['Facturación emitida', data.kpis.totalInvoiced], [operational ? 'Por facturar en el periodo' : 'Por facturar · saldo general', data.kpis.totalPendingBilling]],
  }, {
    title: 'Evolución mensual',
    columns: operational ? ['Mes', 'Visitas', 'Realizadas', 'Facturación COP', 'Por facturar COP'] : ['Mes', 'Facturación COP'],
    rows: months.map((month, index) => {
      const activity = operational?.months[index]
      const billed = data.monthlyTrend[index] ?? 0
      return activity ? [month, activity.visits, activity.completed, billed, activity.pendingBilling] : [month, billed]
    }),
  }, {
    title: 'Facturación por cliente',
    columns: ['Cliente', 'Facturación COP'],
    rows: data.topClients.map((client) => [client.clientName || 'Sin nombre', client.totalInvoiced]),
  })
  return tables
}

async function exportReport(format: 'pdf' | 'xlsx') {
  if (!generatedFor.value || exporting.value || !auth.canAccess('reportes', 'export')) return
  const { year, zone } = generatedFor.value
  const tables = reportTables()
  const fileName = 'SisFumi-Reportes-' + year
  exporting.value = true
  exportError.value = ''
  try {
    await downloadReport({ year, zone: zoneLabel(zone), filename: fileName, tables, generatedAt: new Date(), company: settings.workspacePreferences.company }, format)
  } catch (err) {
    exportError.value = err instanceof Error ? err.message : 'No se pudo exportar el reporte.'
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <section class="reports-page space-y-4">
    <header class="flex flex-wrap items-center justify-between gap-4 py-2">
      <div class="flex items-center gap-3">
        <span class="report-icon grid size-12 place-items-center rounded-xl text-xl"><i class="fas fa-chart-column" aria-hidden="true"></i></span>
        <div><h1 class="text-2xl font-extrabold tracking-tight sm:text-3xl">Reportes</h1><p class="muted mt-1 text-sm">Consulta la operación y su vínculo con facturas de Siigo por año y zona.</p></div>
      </div>
      <div v-if="report && auth.canAccess('reportes', 'export')" class="flex flex-wrap gap-2">
        <button type="button" class="report-button" :disabled="loading || exporting" @click="exportReport('pdf')"><i class="fas fa-file-pdf" aria-hidden="true"></i> Descargar PDF</button>
        <button type="button" class="report-button" :disabled="loading || exporting" @click="exportReport('xlsx')"><i class="fas fa-file-excel" aria-hidden="true"></i> Descargar Excel</button>
      </div>
    </header>

    <form class="panel flex flex-wrap items-end gap-3 p-4" @submit.prevent="generate">
      <label class="grid gap-1 text-xs font-semibold">Año
        <select v-model.number="year" class="report-field min-w-28" :disabled="loading"><option v-for="item in years" :key="item" :value="item">{{ item }}</option></select>
      </label>
      <label class="grid min-w-48 flex-1 gap-1 text-xs font-semibold sm:flex-none">Zona
        <select v-model="zone" class="report-field" :disabled="loading">
          <option v-if="canSeeAllZones" value="Todos">Todas las zonas</option>
          <option v-for="item in zoneOptions" :key="item.name" :value="item.name">{{ item.name }}</option>
        </select>
      </label>
      <button type="submit" class="report-button primary" :disabled="loading"><i class="fas fa-sync-alt" :class="{ 'fa-spin': loading }" aria-hidden="true"></i>{{ loading ? 'Generando…' : 'Generar reporte' }}</button>
    </form>

    <p v-if="error || exportError" class="panel p-4 text-sm" role="alert">{{ error || exportError }}</p>
    <p v-if="!report && !error" class="panel muted px-4 py-10 text-center text-sm" role="status">{{ loading ? 'Consultando datos del periodo…' : 'Selecciona el año y la zona para generar el reporte.' }}</p>

    <template v-if="report && generatedFor">
      <nav class="report-tabs flex flex-wrap gap-1" aria-label="Secciones del reporte">
        <button v-for="tab in tabs" :key="tab.id" type="button" class="report-button"
          :aria-pressed="active === tab.id" @click="active = tab.id"><i class="fas" :class="tab.icon" aria-hidden="true"></i>{{ tab.label }}</button>
      </nav>
      <p class="muted text-xs" aria-live="polite">Reporte generado · {{ generatedFor.year }} · {{ zoneLabel(generatedFor.zone) }}</p>
      <p v-if="active !== 'billing' && active !== 'portfolio' && !ops" class="panel muted p-4 text-sm">Los datos operativos estarán disponibles cuando se actualice la función de reportes.</p>

      <template v-if="active === 'summary' && ops">
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <article v-for="item in statistics" :key="item.label" class="panel flex items-center gap-3 p-3">
            <span class="report-icon grid size-9 shrink-0 place-items-center rounded-lg"><i class="fas" :class="item.icon" aria-hidden="true"></i></span>
            <div><p class="muted text-xs">{{ item.label }}</p><p class="text-xl font-extrabold tabular-nums">{{ item.value }}</p></div>
          </article>
        </div>
        <div class="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <section class="panel p-4">
            <h2 class="font-bold">Tendencia mensual de visitas</h2>
            <p class="muted mt-1 text-xs">Barras grises: registradas · Barras rojas: realizadas</p>
            <div class="chart mt-3" aria-label="Visitas mensuales">
              <div v-for="(month, index) in months" :key="month" class="chart-item">
                <div class="chart-bars" role="img" :aria-label="month + ': ' + (monthlyVisits[index] ?? 0) + ' registradas, ' + (monthlyCompleted[index] ?? 0) + ' realizadas'"
                  :title="month + ': ' + (monthlyVisits[index] ?? 0) + ' registradas, ' + (monthlyCompleted[index] ?? 0) + ' realizadas'">
                  <span class="bar total" :style="{ height: ((monthlyVisits[index] ?? 0) / seriesMax * 100) + '%' }"></span>
                  <span class="bar completed" :style="{ height: ((monthlyCompleted[index] ?? 0) / seriesMax * 100) + '%' }"></span>
                </div>
                <span class="muted text-xs">{{ month }}</span>
              </div>
            </div>
            <details class="mt-3 text-sm">
              <summary class="cursor-pointer font-semibold">Ver valores por mes</summary>
              <table class="report-table mt-2 w-full text-left text-xs">
                <thead><tr><th scope="col">Mes</th><th scope="col">Registradas</th><th scope="col">Realizadas</th></tr></thead>
                <tbody><tr v-for="(month, index) in months" :key="month"><td>{{ month }}</td><td>{{ monthlyVisits[index] ?? 0 }}</td><td>{{ monthlyCompleted[index] ?? 0 }}</td></tr></tbody>
              </table>
            </details>
          </section>
          <section class="panel p-4">
            <h2 class="font-bold">Estados de visita</h2>
            <dl class="mt-3 divide-y divide-[var(--shell-border)]">
              <div v-for="item in statusRows" :key="item.label" class="flex items-center justify-between gap-2 py-2 text-sm"><dt class="muted">{{ item.label }}</dt><dd class="font-bold">{{ number.format(item.value) }}</dd></div>
            </dl>
          </section>
        </div>
      </template>

      <template v-if="active === 'billing'">
        <div class="grid gap-3 sm:grid-cols-2">
          <article class="panel p-4"><p class="muted text-sm">Facturación emitida</p><p class="mt-1 text-2xl font-extrabold">{{ money.format(report.kpis.totalInvoiced) }}</p></article>
          <article class="panel p-4"><p class="muted text-sm">Visitas realizadas por facturar{{ ops ? '' : ' · saldo general' }}</p><p class="mt-1 text-2xl font-extrabold">{{ money.format(report.kpis.totalPendingBilling) }}</p></article>
        </div>
        <section class="panel overflow-hidden">
          <h2 class="p-4 font-bold">Facturación por mes</h2>
          <div class="overflow-x-auto">
            <table class="report-table w-full text-left text-sm">
              <thead><tr><th scope="col">Mes</th><th scope="col">Facturación emitida</th><th v-if="ops" scope="col">Por facturar</th></tr></thead>
              <tbody><tr v-for="(month, index) in months" :key="month"><td>{{ month }}</td><td>{{ money.format(financeTrend[index] ?? 0) }}</td><td v-if="ops">{{ money.format(ops.months[index]?.pendingBilling ?? 0) }}</td></tr></tbody>
            </table>
          </div>
        </section>
      </template>

      <template v-if="active === 'siigo' && report.siigoReconciliation">
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <article class="panel p-4"><p class="muted text-sm">Realizadas · clientes Siigo</p><p class="mt-1 text-2xl font-extrabold">{{ number.format(report.siigoReconciliation.completedVisits) }}</p></article>
          <article class="panel p-4"><p class="muted text-sm">Vinculadas a factura</p><p class="mt-1 text-2xl font-extrabold">{{ number.format(report.siigoReconciliation.linkedVisits) }}</p></article>
          <article class="panel p-4"><p class="muted text-sm">Sin vínculo Siigo</p><p class="mt-1 text-2xl font-extrabold">{{ number.format(report.siigoReconciliation.unlinkedVisits) }}</p></article>
          <article class="panel p-4"><p class="muted text-sm">Refuerzos incluidos</p><p class="mt-1 text-2xl font-extrabold">{{ number.format(report.siigoReconciliation.includedVisits) }}</p></article>
        </div>
        <section class="panel overflow-hidden">
          <div class="p-4"><h2 class="font-bold">Ejecución mensual frente a Siigo</h2><p class="muted mt-1 text-xs">Solo visitas realizadas de clientes actualmente vinculados con Siigo.</p></div>
          <div class="overflow-x-auto"><table class="report-table w-full text-left text-sm">
            <thead><tr><th scope="col">Mes</th><th scope="col">Realizadas</th><th scope="col">Con factura Siigo</th><th scope="col">Sin vínculo</th><th scope="col">Incluidas</th></tr></thead>
            <tbody><tr v-for="(month, index) in months" :key="month"><td>{{ month }}</td><td>{{ number.format(report.siigoReconciliation.monthly[index]?.completed ?? 0) }}</td><td>{{ number.format(report.siigoReconciliation.monthly[index]?.linked ?? 0) }}</td><td>{{ number.format(report.siigoReconciliation.monthly[index]?.unlinked ?? 0) }}</td><td>{{ number.format(report.siigoReconciliation.monthly[index]?.included ?? 0) }}</td></tr></tbody>
          </table></div>
        </section>
        <section class="panel overflow-hidden">
          <div class="p-4"><h2 class="font-bold">Facturas vinculadas a visitas del periodo</h2><p class="muted mt-1 text-xs">Cada total completo se muestra una sola vez en esta lista. Puede incluir facturas emitidas fuera del periodo operativo; entre las vinculadas, {{ number.format(report.siigoReconciliation.issuedInYearCount) }} se emitieron en {{ generatedFor?.year }} por {{ money.format(report.siigoReconciliation.issuedInYearValue) }}.</p></div>
          <div class="overflow-x-auto"><table class="report-table w-full text-left text-sm">
            <thead><tr><th scope="col">Factura</th><th scope="col">Cliente</th><th scope="col">Fecha emisión</th><th scope="col">Sedes SisFumi</th><th scope="col">Visitas</th><th scope="col">Incluidas</th><th scope="col">Valor total</th></tr></thead>
            <tbody><tr v-for="invoice in visibleSiigoInvoiceRows" :key="invoice.invoiceId"><td class="font-semibold">{{ invoice.invoiceName }}</td><td>{{ invoice.clientName }}</td><td>{{ invoice.invoiceDate || '—' }}</td><td>{{ invoice.localBranches.join(', ') }}</td><td>{{ number.format(invoice.linkedVisits) }}</td><td>{{ number.format(invoice.includedVisits) }}</td><td>{{ money.format(invoice.invoiceTotal) }}</td></tr>
              <tr v-if="!report.siigoReconciliation.invoices.length"><td colspan="7" class="muted text-center">No hay facturas Siigo vinculadas a visitas realizadas en este periodo.</td></tr></tbody>
          </table></div>
          <footer v-if="siigoInvoicePages > 1" class="flex items-center justify-between border-t border-[var(--shell-border)] p-3 text-xs">
            <span class="muted">{{ siigoInvoiceRows.length }} facturas</span>
            <div class="flex items-center gap-2"><button type="button" class="report-button" :disabled="siigoInvoicePage <= 1" @click="siigoInvoicePage--">Anterior</button><span>Página {{ siigoInvoicePage }} de {{ siigoInvoicePages }}</span><button type="button" class="report-button" :disabled="siigoInvoicePage >= siigoInvoicePages" @click="siigoInvoicePage++">Siguiente</button></div>
          </footer>
        </section>
        <p class="muted text-xs">La sección refleja las asociaciones guardadas en SisFumi; no sustituye el estado de pago que Siigo reporta en la ficha del cliente.</p>
      </template>
      <p v-if="active === 'siigo' && !report.siigoReconciliation" class="panel muted p-4 text-sm">Actualiza las Cloud Functions para consultar esta sección.</p>

      <template v-if="active === 'portfolio'">
        <section class="panel overflow-hidden">
          <header class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--shell-border)] p-4 sm:px-5">
            <div class="flex items-center gap-3"><span class="report-icon grid size-10 place-items-center rounded-xl"><i class="fas fa-wallet" aria-hidden="true"></i></span><div><h2 class="font-bold">Cartera vigente de Siigo</h2><p class="muted mt-1 text-xs">Saldo abierto y vencimientos según las facturas consultadas en Siigo · {{ zoneLabel(generatedFor.zone) }}</p></div></div>
            <div class="flex items-center gap-3"><span v-if="siigoStore.portfolio?.updatedAt" class="muted text-xs">{{ new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' }).format(new Date(siigoStore.portfolio.updatedAt)) }}</span><button type="button" class="report-button" :disabled="siigoStore.portfolioLoading" @click="siigoStore.fetchPortfolio({ zone: generatedFor.zone === 'Todos' ? undefined : generatedFor.zone, forceRefresh: true })"><i class="fas" :class="siigoStore.portfolioLoading ? 'fa-spinner fa-spin' : 'fa-rotate'" aria-hidden="true"></i>{{ siigoStore.portfolioLoading ? 'Actualizando…' : 'Actualizar cartera' }}</button></div>
          </header>
          <p v-if="siigoStore.portfolioError" class="m-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm" role="alert">{{ siigoStore.portfolioError }}</p>
          <div v-else-if="siigoStore.portfolioLoading && !siigoStore.portfolio" class="muted p-8 text-center text-sm" role="status"><i class="fas fa-spinner fa-spin mr-2" aria-hidden="true"></i>Consultando cartera en Siigo…</div>
          <template v-else-if="siigoStore.portfolio">
            <p v-if="siigoStore.portfolioLoading" class="muted border-b border-[var(--shell-border)] px-4 py-2 text-xs" role="status"><i class="fas fa-spinner fa-spin mr-1" aria-hidden="true"></i>Actualizando cartera: {{ siigoStore.portfolio.processedCustomers }} de {{ siigoStore.portfolio.linkedCustomers }} vinculaciones…</p>
            <div class="grid gap-px bg-[var(--shell-border)] sm:grid-cols-2 xl:grid-cols-4">
              <article class="portfolio-stat"><p class="muted text-xs">Saldo pendiente conocido</p><p class="mt-1 text-2xl font-extrabold tabular-nums">{{ money.format(siigoStore.portfolio.totalOpenBalance) }}</p><p class="muted text-xs">{{ number.format(siigoStore.portfolio.openInvoiceCount) }} facturas abiertas</p></article>
              <article class="portfolio-stat"><p class="muted text-xs">Saldo vencido confirmado</p><p class="mt-1 text-2xl font-extrabold tabular-nums text-red-700 dark:text-red-300">{{ money.format(siigoStore.portfolio.totalOverdueBalance) }}</p><p class="muted text-xs">{{ number.format(siigoStore.portfolio.overdueInvoiceCount) }} facturas vencidas</p><p v-if="siigoStore.portfolio.unknownOverdueInvoiceCount" class="muted text-xs">{{ siigoStore.portfolio.unknownOverdueInvoiceCount }} con vencido por confirmar</p></article>
              <article class="portfolio-stat"><p class="muted text-xs">Clientes con saldo vencido</p><p class="mt-1 text-2xl font-extrabold tabular-nums">{{ number.format(siigoStore.portfolio.clientsWithOverdueBalance) }}</p><p class="muted text-xs">{{ siigoStore.portfolio.processedCustomers }} de {{ siigoStore.portfolio.linkedCustomers }} vinculaciones consultadas</p></article>
              <article class="portfolio-stat"><p class="muted text-xs">Facturas pagadas</p><p class="mt-1 text-2xl font-extrabold tabular-nums">{{ number.format(siigoStore.portfolio.paidInvoiceCount) }}</p><p class="muted text-xs">{{ number.format(siigoStore.portfolio.unknownBalanceInvoiceCount) }} sin saldo informado</p></article>
            </div>
            <section class="p-4 sm:p-5">
              <div class="mb-3"><h3 class="font-bold">Clientes con mayor saldo vencido</h3><p class="muted mt-1 text-xs">Los datos de cartera son actuales; el filtro anual afecta solo la sección operativa.</p></div>
              <div class="overflow-x-auto"><table class="report-table w-full text-left text-sm"><thead><tr><th scope="col">Cliente</th><th scope="col">NIT</th><th scope="col">Sucursal Siigo</th><th scope="col">Saldo pendiente</th><th scope="col">Saldo vencido</th></tr></thead>
                <tbody><tr v-for="client in siigoStore.portfolio.topOverdueClients" :key="client.identification + ':' + client.branchOffice"><td class="font-semibold">{{ client.clientName }}<span v-if="(client.clientNames?.length ?? 0) > 1" class="muted block text-xs">{{ client.clientNames?.join(' · ') }}</span></td><td>{{ client.identification }}</td><td>{{ client.branchOffice }}</td><td>{{ money.format(client.openBalance) }}</td><td class="font-bold text-red-700 dark:text-red-300">{{ money.format(client.overdueBalance) }}</td></tr>
                  <tr v-if="!siigoStore.portfolio.topOverdueClients.length"><td colspan="5" class="muted text-center">No se encontraron facturas vencidas en los clientes consultados.</td></tr></tbody>
              </table></div>
            </section>
            <p v-if="siigoStore.portfolio.multiPageCustomers" class="border-t border-[var(--shell-border)] px-4 py-2 text-xs muted" role="status">Se incluyeron todas las facturas; {{ siigoStore.portfolio.multiPageCustomers }} vinculaciones requirieron varias páginas de Siigo.</p>
            <p v-if="siigoStore.portfolio.partial && siigoStore.portfolio.finished" class="border-t border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-100" role="status">Consulta incompleta: {{ siigoStore.portfolio.failedCustomers }} vinculaciones no respondieron. Pulsa Actualizar para reintentar.</p>
            <p class="muted border-t border-[var(--shell-border)] px-4 py-3 text-xs">Siigo es la fuente del saldo y del estado de pago. La consulta no emite ni modifica facturas.</p>
          </template>
          <p v-else class="muted p-6 text-sm">Genera o actualiza el reporte para consultar la cartera.</p>
        </section>
      </template>

      <section v-if="active === 'billing' || ops" class="panel overflow-hidden">
        <div class="flex flex-wrap items-center justify-between gap-2 p-4">
          <h2 class="font-bold">{{ breakdownTitle }}</h2>
          <p v-if="active === 'technicians'" class="muted text-xs">Una visita puede contar para varios técnicos.</p>
        </div>
        <div class="overflow-x-auto">
          <table v-if="active === 'billing' && report.topClients.length" class="report-table w-full text-left text-sm">
            <thead><tr><th scope="col">Cliente</th><th scope="col">Facturación emitida</th></tr></thead>
            <tbody><tr v-for="item in report.topClients" :key="item.clientId"><td>{{ item.clientName || 'Sin nombre' }}</td><td>{{ money.format(item.totalInvoiced) }}</td></tr></tbody>
          </table>
          <table v-else-if="active !== 'billing' && breakdown.length" class="report-table w-full text-left text-sm">
            <thead><tr><th scope="col">Nombre</th><th scope="col">Visitas</th><th scope="col">Realizadas</th><th v-if="active === 'services'" scope="col">Distribución</th></tr></thead>
            <tbody><tr v-for="(item, index) in breakdown" :key="index"><td class="font-semibold">{{ item.label }}</td><td>{{ number.format(item.visits) }}</td><td>{{ number.format(item.completed) }}</td><td v-if="active === 'services'">{{ report.kpis.totalVisits ? number.format(Math.round(item.visits / report.kpis.totalVisits * 1000) / 10) + '%' : '—' }}</td></tr></tbody>
          </table>
          <p v-else class="muted px-4 pb-4 text-sm">Sin registros para el periodo seleccionado.</p>
        </div>
      </section>
    </template>
  </section>
</template>

<style scoped>
.reports-page { --report-accent: #b8000b; --report-tint: #fff0f1; color: var(--shell-text); }
[data-theme='dark'] .reports-page { --report-accent: #ff858b; --report-tint: #412328; color-scheme: dark; }
.panel { border: 1px solid var(--shell-border); border-radius: 0.9rem; background: var(--shell-surface); }
.muted { color: var(--shell-muted); }
.report-icon { color: var(--report-accent); background: var(--report-tint); }
.report-field, .report-button {
  min-height: 2.5rem; border: 1px solid var(--shell-border); border-radius: 0.55rem; padding: 0.45rem 0.75rem;
  background: var(--shell-surface); color: var(--shell-text); font-size: 0.85rem;
}
.report-button { display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; font-weight: 650; }
.report-button:hover { background: var(--shell-input); }
.report-button:disabled { opacity: 0.5; }
.primary { border-color: #bc000b; background: #c7000c; color: #fff; }
.primary:hover { background: #a9000a; }
.report-tabs button[aria-pressed='true'] { color: var(--report-accent); background: var(--report-tint); border-color: var(--report-accent); }
.report-table th, .report-table td { padding: 0.7rem 1rem; border-bottom: 1px solid var(--shell-border); }
.report-table th { background: var(--shell-input); font-size: 0.75rem; }
.report-table tbody tr:hover { background: var(--shell-input); }
.portfolio-stat { min-width: 0; background: var(--shell-surface); padding: 1rem; }
.chart { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 0.25rem; }
.chart-item { display: grid; text-align: center; gap: 0.25rem; }
.chart-bars { position: relative; display: flex; align-items: end; justify-content: center; gap: 2px; height: 9rem; border-bottom: 1px solid var(--shell-border); }
.bar { width: min(35%, 1.25rem); border-radius: 3px 3px 0 0; }
.bar.total { background: #85858e; }
.bar.completed { background: #e50914; }
</style>
