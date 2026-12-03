<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { httpsCallable } from 'firebase/functions'
import { functions } from '@/firebase/config'
import { usePlanningStore, type Client, type SiigoInvoiceItem, type SiigoLinkableVisit } from '@/stores/planning'
import { useToast } from '@/composables/useToast'
import { siigoPaymentStatus } from '@/utils/siigoInvoices'
import SiigoPaymentBadge from '@/components/SiigoPaymentBadge.vue'

interface SiigoInvoiceOption {
  id: string
  name: string
  date: string
  total: number
  balance: number | null
  annulled: boolean
  items: SiigoInvoiceItem[]
  dueDates: string[]
  overdueBalance?: number | null
  linkedBranches?: string[]
}

const props = defineProps<{ show: boolean; clients: Client[] }>()
const emit = defineEmits<{ close: []; linked: [] }>()
const planning = usePlanningStore()
const { showToast } = useToast()
const dialog = ref<HTMLDialogElement>()
const clientId = ref('')
const invoiceId = ref('')
const invoices = ref<SiigoInvoiceOption[]>([])
const visits = ref<SiigoLinkableVisit[]>([])
const selectedVisitIds = ref<string[]>([])
const includedVisitIds = ref<string[]>([])
const visitsHasMore = ref(false)
const visitCursor = ref<string | null>(null)
const loading = ref(false)
const loadingMoreVisits = ref(false)
const saving = ref(false)
const confirmMultipleBranches = ref(false)
const error = ref('')
const MAX_LINKED_VISITS = 100

const linkedClients = computed(() => props.clients.filter(client => client.siigo?.identification))
const selectedClient = computed(() => linkedClients.value.find(client => client.id === clientId.value))
const selectedInvoice = computed(() => invoices.value.find(invoice => invoice.id === invoiceId.value))
const selectedCount = computed(() => selectedVisitIds.value.length)
const selectedBranchKeys = computed(() => [...new Set(visits.value
  .filter(visit => selectedVisitIds.value.includes(visit.id))
  .map(visit => visit.branchKey || visit.branch)
  .filter(Boolean)
)].sort())
const selectedBranchKey = computed(() => selectedBranchKeys.value.join('|'))
const linkedBranchKeys = computed(() => selectedInvoice.value?.linkedBranches || [])
const combinedBranchKeys = computed(() => [...new Set([...linkedBranchKeys.value, ...selectedBranchKeys.value])].sort())
const needsMultiBranchConfirmation = computed(() => combinedBranchKeys.value.length > 1 && selectedBranchKeys.value.some(branch => !linkedBranchKeys.value.includes(branch)))

watch([selectedBranchKey, invoiceId], () => { confirmMultipleBranches.value = false })

function expectedProductCode(visit: SiigoLinkableVisit) {
  const services = selectedClient.value?.serviceSheet?.services || []
  const service = services.find(item => item.id === visit.serviceId)
    || services.find(item => item.tipo_servicio === visit.service)
  return service?.siigoProductCode || ''
}

watch(() => props.show, async (show) => {
  if (show) {
    clientId.value = ''
    invoiceId.value = ''
    visits.value = []
    visitsHasMore.value = false
    visitCursor.value = null
    invoices.value = []
    selectedVisitIds.value = []
    includedVisitIds.value = []
    confirmMultipleBranches.value = false
    error.value = ''
    await nextTick()
    dialog.value?.showModal()
  } else if (dialog.value?.open) {
    dialog.value.close()
  }
}, { flush: 'post' })

async function loadClientData() {
  invoiceId.value = ''
  visits.value = []
  visitsHasMore.value = false
  visitCursor.value = null
  invoices.value = []
  selectedVisitIds.value = []
  includedVisitIds.value = []
  confirmMultipleBranches.value = false
  error.value = ''
  if (!clientId.value) return
  loading.value = true
  try {
    const [visitPage, invoiceResult] = await Promise.all([
      planning.fetchSiigoLinkableVisits(clientId.value),
      httpsCallable<{ clientId: string; source: 'planeacion' }, { invoices: SiigoInvoiceOption[] }>(functions, 'getSiigoInvoices', { timeout: 180_000 })({ clientId: clientId.value, source: 'planeacion' }),
    ])
    visits.value = visitPage.visits
    visitsHasMore.value = visitPage.hasMore
    visitCursor.value = visitPage.nextCursor
    invoices.value = invoiceResult.data.invoices.filter(invoice => !invoice.annulled)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudieron cargar las facturas y visitas.'
  } finally {
    loading.value = false
  }
}

async function loadMoreVisits() {
  if (!clientId.value || !visitsHasMore.value || loadingMoreVisits.value || !visitCursor.value) return
  loadingMoreVisits.value = true
  error.value = ''
  try {
    const page = await planning.fetchSiigoLinkableVisits(clientId.value, visitCursor.value)
    const knownIds = new Set(visits.value.map(visit => visit.id))
    visits.value = [...visits.value, ...page.visits.filter(visit => !knownIds.has(visit.id))]
    visitsHasMore.value = page.hasMore
    visitCursor.value = page.nextCursor
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudieron cargar más visitas.'
  } finally {
    loadingMoreVisits.value = false
  }
}

function selectUpToLimit() {
  if (selectedCount.value) {
    selectedVisitIds.value = []
    includedVisitIds.value = []
    return
  }
  selectedVisitIds.value = visits.value.slice(0, MAX_LINKED_VISITS).map(visit => visit.id)
}

function close() {
  emit('close')
}

async function saveLink() {
  if (!clientId.value || !invoiceId.value || !selectedVisitIds.value.length || selectedCount.value > MAX_LINKED_VISITS || (needsMultiBranchConfirmation.value && !confirmMultipleBranches.value) || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const result = await planning.linkSiigoInvoiceToVisits(clientId.value, invoiceId.value, selectedVisitIds.value.map(visitId => ({
      visitId,
      includedInInvoice: includedVisitIds.value.includes(visitId),
    })), confirmMultipleBranches.value)
    showToast({
      title: 'Factura vinculada',
      message: `${result.invoiceName} · ${result.linkedVisits} visitas asociadas en SisFumi.`,
      type: 'success',
    })
    emit('linked')
    emit('close')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'No se pudo vincular la factura con las visitas.'
  } finally {
    saving.value = false
  }
}

function formatDate(value: string) {
  if (!value) return 'Sin fecha'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Sin fecha' : new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeZone: 'America/Bogota' }).format(date)
}

const currency = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })
</script>

<template>
  <dialog ref="dialog" class="siigo-link-dialog" aria-labelledby="siigo-link-title" @cancel.prevent="close">
    <form class="siigo-link-shell" @submit.prevent="saveLink">
      <header class="flex items-start justify-between gap-4 border-b border-[var(--shell-border)] p-5">
        <div>
          <p class="text-xs font-bold uppercase tracking-wide text-[var(--shell-muted)]">Planeación · Siigo</p>
          <h2 id="siigo-link-title" class="mt-1 text-xl font-extrabold">Vincular factura existente</h2>
          <p class="mt-1 text-sm text-[var(--shell-muted)]">Asocia una factura ya emitida en Siigo con visitas realizadas. SisFumi no crea ni modifica la factura.</p>
        </div>
        <button type="button" class="siigo-link-button" aria-label="Cerrar" @click="close">×</button>
      </header>

      <div class="min-h-0 space-y-4 overflow-y-auto p-5">
        <label class="grid gap-1 text-sm font-semibold">Cliente vinculado con Siigo
          <select v-model="clientId" class="siigo-link-field" :disabled="loading || saving" required @change="loadClientData">
            <option value="">Selecciona un cliente</option>
            <option v-for="client in linkedClients" :key="client.id" :value="client.id">{{ client.nombreComercial }} · NIT {{ client.siigo?.identification }} · Sucursal Siigo {{ client.siigo?.branchOffice ?? 0 }}</option>
          </select>
        </label>

        <div v-if="loading" class="rounded-lg border border-[var(--shell-border)] p-6 text-center text-sm text-[var(--shell-muted)]" role="status">
          <i class="fas fa-spinner fa-spin mr-2" aria-hidden="true"></i>Consultando Siigo y las visitas realizadas…
        </div>

        <template v-else-if="clientId">
          <label class="grid gap-1 text-sm font-semibold">Factura de Siigo
            <select v-model="invoiceId" class="siigo-link-field" :disabled="saving || !invoices.length" required>
              <option value="">Selecciona una factura</option>
              <option v-for="invoice in invoices" :key="invoice.id" :value="invoice.id">{{ invoice.name }} · {{ formatDate(invoice.date) }} · {{ currency.format(invoice.total || 0) }} · {{ siigoPaymentStatus(invoice) }}</option>
            </select>
          </label>

          <section class="overflow-hidden rounded-xl border border-[var(--shell-border)]" aria-label="Visitas realizadas disponibles">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--shell-border)] bg-[var(--shell-input)] px-4 py-3">
              <div><h3 class="font-bold">Visitas para asociar</h3><p class="text-xs text-[var(--shell-muted)]">{{ selectedCount }} seleccionadas · máximo {{ MAX_LINKED_VISITS }} por vínculo</p></div>
              <button type="button" class="siigo-link-button text-xs" :disabled="!visits.length" @click="selectUpToLimit">{{ selectedCount ? 'Quitar selección' : `Seleccionar hasta ${MAX_LINKED_VISITS}` }}</button>
            </div>
            <p v-if="!visits.length" class="p-5 text-sm text-[var(--shell-muted)]">
              {{ visitsHasMore ? 'Esta página no contiene visitas elegibles. Carga la siguiente página para seguir buscando.' : 'No hay visitas realizadas y disponibles para este cliente.' }}
            </p>
            <ul v-else class="divide-y divide-[var(--shell-border)]">
              <li v-for="visit in visits" :key="visit.id" class="grid gap-2 p-3 sm:grid-cols-[1fr_auto] sm:items-center">
                <label class="flex min-w-0 items-start gap-3 text-sm">
                  <input v-model="selectedVisitIds" :value="visit.id" type="checkbox" class="mt-1 accent-red-700" :disabled="saving || (!selectedVisitIds.includes(visit.id) && selectedCount >= MAX_LINKED_VISITS)" />
                  <span class="min-w-0"><strong class="block">{{ visit.service }}</strong><span class="block text-xs text-[var(--shell-muted)]">{{ formatDate(visit.date) }} · {{ visit.branch }}<template v-if="visit.value"> · {{ currency.format(visit.value) }}</template></span>
                    <span v-if="expectedProductCode(visit)" class="mt-1 block text-xs" :class="selectedInvoice?.items?.some(item => item.code === expectedProductCode(visit)) ? 'text-emerald-400' : 'text-amber-400'">
                      Código {{ expectedProductCode(visit) }} · {{ selectedInvoice ? (selectedInvoice.items?.some(item => item.code === expectedProductCode(visit)) ? 'aparece en esta factura' : 'no aparece en esta factura') : 'pendiente de comparar' }}
                    </span>
                    <span v-if="selectedInvoice && expectedProductCode(visit) && !selectedInvoice.items?.some(item => item.code === expectedProductCode(visit)) && !includedVisitIds.includes(visit.id)" class="mt-1 block text-xs text-amber-400">No se vinculará como facturable. Márcala como refuerzo incluido si no tuvo cobro aparte.</span>
                  </span>
                </label>
                <label class="flex items-center gap-2 pl-7 text-xs text-[var(--shell-muted)] sm:pl-0">
                  <input v-model="includedVisitIds" :value="visit.id" type="checkbox" class="accent-amber-600" :disabled="saving || !selectedVisitIds.includes(visit.id)" />
                  Refuerzo / incluido, sin cobro aparte
                </label>
              </li>
            </ul>
            <div v-if="visitsHasMore" class="border-t border-[var(--shell-border)] p-3 text-center">
              <button type="button" class="siigo-link-button text-xs" :disabled="loadingMoreVisits || saving" @click="loadMoreVisits">
                <i v-if="loadingMoreVisits" class="fas fa-spinner fa-spin mr-1" aria-hidden="true"></i>
                {{ loadingMoreVisits ? 'Cargando visitas…' : 'Cargar más visitas' }}
              </button>
            </div>
          </section>

          <label v-if="needsMultiBranchConfirmation" class="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm" :class="saving ? 'opacity-60' : ''">
            <input v-model="confirmMultipleBranches" type="checkbox" class="mt-1 accent-amber-600" :disabled="saving" />
            <span>Confirmo que esta factura agrupa visitas de {{ combinedBranchKeys.length }} sedes de SisFumi ({{ combinedBranchKeys.join(', ') }}), incluidas las que ya estaban vinculadas. El servidor verificará el NIT, la sucursal Siigo y los códigos de producto facturables.</span>
          </label>

          <section v-if="selectedInvoice" class="grid gap-3 rounded-xl border border-[var(--shell-border)] bg-[var(--shell-input)] p-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div><div class="flex flex-wrap items-center gap-2"><h3 class="font-bold">{{ selectedInvoice.name }}</h3><SiigoPaymentBadge :status="siigoPaymentStatus(selectedInvoice)" /></div><p class="mt-1 text-xs text-[var(--shell-muted)]">{{ formatDate(selectedInvoice.date) }} · Se comprobarán el NIT y la sucursal antes de guardar la relación.</p></div>
            <dl class="grid grid-cols-2 gap-4 text-right text-xs"><div><dt class="text-[var(--shell-muted)]">Total factura</dt><dd class="mt-1 font-bold">{{ currency.format(selectedInvoice.total || 0) }}</dd></div><div><dt class="text-[var(--shell-muted)]">Saldo Siigo</dt><dd class="mt-1 font-bold">{{ selectedInvoice.balance == null ? 'Sin dato' : currency.format(selectedInvoice.balance) }}</dd></div></dl>
          </section>
          <section v-if="selectedInvoice?.items?.length" class="rounded-xl border border-[var(--shell-border)] p-3">
            <h3 class="text-sm font-bold">Líneas de la factura seleccionada</h3>
            <ul class="mt-2 max-h-36 space-y-1 overflow-y-auto text-xs text-[var(--shell-muted)]">
              <li v-for="(item, index) in selectedInvoice.items" :key="`${item.code}:${index}`" class="flex justify-between gap-3">
                <span><strong>{{ item.code || 'Sin código' }}</strong> · {{ item.description }} × {{ item.quantity }}</span>
                <span class="shrink-0">{{ currency.format(item.total || 0) }}</span>
              </li>
            </ul>
          </section>
        </template>

        <p v-if="!linkedClients.length" class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm">Primero vincula un cliente y su sucursal con Siigo desde Clientes → ficha del cliente → Siigo.</p>
        <p v-if="error" class="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300" role="alert">{{ error }}</p>
      </div>

      <footer class="flex flex-wrap justify-end gap-2 border-t border-[var(--shell-border)] p-4">
        <button type="button" class="siigo-link-button" :disabled="saving" @click="close">Cancelar</button>
        <button type="submit" class="siigo-link-button primary" :disabled="saving || loading || !clientId || !invoiceId || !selectedCount || selectedCount > MAX_LINKED_VISITS || (needsMultiBranchConfirmation && !confirmMultipleBranches)">
          <i v-if="saving" class="fas fa-spinner fa-spin mr-1" aria-hidden="true"></i>
          {{ saving ? 'Validando y vinculando…' : selectedCount ? `Vincular ${selectedCount} visitas` : 'Vincular visitas' }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.siigo-link-dialog { width: min(54rem, calc(100vw - 2rem)); max-width: none; max-height: calc(100dvh - 2rem); margin: auto; padding: 0; color: var(--shell-text); background: var(--shell-surface); border: 1px solid var(--shell-border); border-radius: 1rem; box-shadow: 0 24px 64px #0007; }
.siigo-link-dialog::backdrop { background: #0009; backdrop-filter: blur(3px); }
.siigo-link-shell { display: flex; max-height: min(52rem, calc(100dvh - 2rem)); flex-direction: column; }
.siigo-link-field, .siigo-link-button { min-height: 2.5rem; border: 1px solid var(--shell-border); border-radius: 0.55rem; background: var(--shell-surface); color: var(--shell-text); padding: 0.45rem 0.7rem; }
.siigo-link-field { width: 100%; }
.siigo-link-button { font-size: 0.8rem; font-weight: 700; }
.siigo-link-button:hover { background: var(--shell-input); }
.siigo-link-button:disabled { opacity: 0.5; cursor: default; }
.siigo-link-button.primary { border-color: #b8000b; background: #c7000c; color: #fff; }
</style>
