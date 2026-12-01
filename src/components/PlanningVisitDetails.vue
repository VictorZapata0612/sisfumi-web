<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { httpsCallable } from 'firebase/functions'
import { functions } from '@/firebase/config'
import { usePlanningStore, type Visit, type VisitHistoryLog, type VisitNoteVersion } from '@/stores/planning'
import { useAuthStore } from '@/stores/auth'
import { useToast } from '@/composables/useToast'

const props = defineProps<{ visit: Visit; range: string; canEdit: boolean }>()
const emit = defineEmits<{ close: []; edit: []; saved: [] }>()
const planning = usePlanningStore()
const { showToast } = useToast()
const tabs = ['Detalle', 'Notas', 'Historial'] as const
const tab = ref<(typeof tabs)[number]>('Detalle')
const templateId = ref('')
const templateSearch = ref('')
const draft = ref(props.visit.notas_visita || '')
const savedNote = ref(draft.value)
const auth = useAuthStore()
const canCreateTemplate = computed(() => props.canEdit && ['Administrador', 'Jefe'].includes(auth.userRole ?? ''))
const templateEditor = ref<{ name: string; note: string } | null>(null)
const templateNameInput = ref<HTMLInputElement | null>(null)
const savingTemplate = ref(false)
const templateError = ref('')

async function openTemplateEditor(note = '') {
  if (!canCreateTemplate.value) return
  if (!templateEditor.value) {
    templateEditor.value = { name: '', note }
    templateError.value = ''
  }
  tab.value = 'Detalle'
  await nextTick()
  templateNameInput.value?.focus()
}

async function createTemplate() {
  const name = templateEditor.value?.name.trim()
  const note = templateEditor.value?.note.trim()
  if (!canCreateTemplate.value || !name || !note || savingTemplate.value) return

  savingTemplate.value = true
  templateError.value = ''
  try {
    const id = await planning.saveVisitTemplate({
      templateName: name, notas_visita: note, tipo_visita: '', notesOnly: true,
    })
    templateSearch.value = ''
    templateId.value = id || ''
    templateEditor.value = null
    tab.value = 'Detalle'
    showToast({ title: 'Plantilla guardada', message: name, type: 'success' })
  } catch (error) {
    templateError.value = error instanceof Error ? error.message : 'No se pudo guardar la plantilla.'
  } finally {
    savingTemplate.value = false
  }
}
const saving = ref(false)
const history = ref<VisitHistoryLog[]>([])
const noteVersions = ref<VisitNoteVersion[]>()
const historySection = ref<'changes' | 'notes'>('changes')
const calendarStatus = ref<Awaited<ReturnType<typeof planning.checkVisitCalendarSync>>>()
const calendarLoading = ref(false)
const calendarError = ref(false)
const historyLoading = ref(false)
const historyError = ref(false)
const templates = computed(() => planning.visitTemplates.filter(template =>
  template.notas_visita?.trim() &&
  template.templateName.toLocaleLowerCase('es-CO').includes(templateSearch.value.trim().toLocaleLowerCase('es-CO')),
))
const template = computed(() => planning.visitTemplates.find(item => item.id === templateId.value))
const canSave = computed(() => props.canEdit && !saving.value && draft.value !== savedNote.value)
const calendarLabels = {
  synced: 'Sincronizada',
  pending: 'Sincronización pendiente',
  retryable: 'Sin confirmación de Google Calendar',
  missing: 'Evento eliminado o no disponible',
  'not-required': 'Fuera de la sincronización automática',
  linked: 'Evento vinculado',
}
const calendarLabel = computed(() => {
  if (calendarLoading.value) return 'Consultando sincronización…'
  if (calendarError.value) return 'No se pudo consultar el estado'
  if (calendarStatus.value) return calendarLabels[calendarStatus.value]
  return 'Estado pendiente de consulta'
})
const client = computed(() => planning.clients.find(item => item.id === props.visit.id_cliente))
const service = computed(() => client.value?.serviceSheet?.services?.find(item => item.id === props.visit.serviceId))
const origin = computed(() => props.visit.createdBy === 'SYSTEM' ? 'Automática' : 'Manual')
const hasRecurrence = computed(() => props.visit.createdBy === 'SYSTEM' || Boolean(
  props.visit.recurrenceKey || props.visit.periodoServicio || props.visit.recurrenceBranchId,
))
const coverage = computed<string[]>(() => {
  const assigned: unknown = service.value?.sucursales_asignadas
  if (!Array.isArray(assigned)) return []
  if (!assigned.length) return ['Todas las sedes']
  return assigned.filter((id): id is string => typeof id === 'string').map(id => {
    if (id === 'Principal') return 'Sede Principal'
    return client.value?.sucursales?.find(branch => branch.id === id)?.nombre || 'Sede sin identificar'
  })
})

async function refreshCalendar(retry = false) {
  if (calendarLoading.value || (retry && !props.canEdit)) return
  calendarLoading.value = true
  calendarError.value = false
  try {
    calendarStatus.value = await planning.checkVisitCalendarSync(props.visit.id, retry)
  } catch {
    calendarError.value = true
  } finally {
    calendarLoading.value = false
  }
}

watch(() => props.visit.id, () => {
  void planning.fetchVisitTemplates()
  void refreshCalendar()
}, { immediate: true })

async function loadHistory() {
  historyError.value = false
  historyLoading.value = true
  try {
    const result = await planning.fetchVisitAudit(props.visit.id)
    history.value = result.history
    noteVersions.value = result.noteVersions
  } catch {
    historyError.value = true
  } finally {
    historyLoading.value = false
  }
}

watch(tab, value => {
  if (value === 'Historial') void loadHistory()
})

function applyTemplate(replace: boolean) {
  const note = template.value?.notas_visita
  if (!props.canEdit || !note) return
  draft.value = replace ? note : [draft.value.trimEnd(), note].filter(Boolean).join('\n\n')
  tab.value = 'Notas'
}

async function saveNote() {
  if (!canSave.value) return
  saving.value = true
  const text = draft.value
  try {
    const updateVisit = httpsCallable(functions, 'updateVisit')
    await updateVisit({ visitId: props.visit.id, visitData: { notas_visita: text } })
    savedNote.value = text
    showToast({ title: 'Nota guardada', message: 'La nota de la visita se actualizó.', type: 'success' })
    emit('saved')
    void refreshCalendar()
  } catch (error) {
    showToast({ title: 'No se pudo guardar la nota', message: error instanceof Error ? error.message : String(error), type: 'error' })
  } finally {
    saving.value = false
  }
}

function formatHistoryDate(value: unknown) {
  const stamp = value as { toDate?: () => Date; _seconds?: number; seconds?: number }
  const seconds = stamp?._seconds ?? stamp?.seconds
  const date = stamp?.toDate?.() ?? (typeof seconds === 'number' ? new Date(seconds * 1000) : new Date(String(value)))
  return Number.isFinite(+date) ? date.toLocaleString('es-CO', { timeZone: 'America/Bogota' }) : ''
}
</script>

<template>
  <section class="overflow-hidden rounded-xl border border-[var(--shell-border)] bg-[var(--shell-surface)] shadow-sm" aria-label="Detalle de la visita">
    <div class="space-y-3 p-4">
      <header class="flex items-start justify-between gap-2">
        <h3 class="break-words text-lg font-extrabold leading-tight">{{ visit.nombre_cliente }}</h3>
        <button type="button" aria-label="Cerrar detalle" class="rounded px-2 py-1 hover:bg-[var(--shell-input)]" @click="emit('close')">
          <i class="fas fa-times" aria-hidden="true"></i>
        </button>
      </header>
      <ul class="space-y-2 text-xs">
        <li><i class="fas fa-building fa-fw mr-2" aria-hidden="true"></i>{{ visit.sucursal || visit.ubicacion || 'Sede Principal' }}</li>
        <li><i class="fas fa-bug fa-fw mr-2" aria-hidden="true"></i>{{ visit.tipo_visita }}</li>
        <li><i class="fas fa-clock fa-fw mr-2" aria-hidden="true"></i>{{ range }}</li>
        <li><i class="fas fa-user fa-fw mr-2" aria-hidden="true"></i>{{ visit.fumigadores_asignados?.join(', ') || 'Sin asignar' }}</li>
        <li><i class="fas fa-sync-alt fa-fw mr-2" aria-hidden="true"></i>{{ origin }}</li>
        <li v-if="hasRecurrence && service?.frecuencia"><i class="fas fa-redo fa-fw mr-2" aria-hidden="true"></i>{{ service.frecuencia }}</li>
      </ul>
      <section class="rounded-lg border border-[var(--shell-border)] p-2.5 text-xs" aria-label="Google Calendar">
        <p class="font-bold"><i class="fab fa-google fa-fw mr-1" aria-hidden="true"></i> Google Calendar</p>
        <p role="status" class="mt-1 text-[var(--shell-muted)]">{{ calendarLabel }}</p>
        <div class="mt-1 flex flex-wrap gap-2">
          <button type="button" class="font-semibold underline" :disabled="calendarLoading" @click="refreshCalendar()">Comprobar estado</button>
          <button v-if="canEdit && calendarStatus === 'retryable' && !calendarError" type="button"
            class="font-semibold underline" :disabled="calendarLoading" @click="refreshCalendar(true)">Reintentar sincronización</button>
        </div>
      </section>
      <button v-if="canEdit" type="button" class="detail-button w-full" @click="emit('edit')">
        <i class="fas fa-pen mr-1" aria-hidden="true"></i> Editar visita
      </button>
    </div>

    <div class="grid grid-cols-3 border-y border-[var(--shell-border)] px-3" aria-label="Secciones del detalle">
      <button v-for="name in tabs" :key="name" type="button" :aria-pressed="tab === name"
        class="border-b-2 px-1 py-2 text-xs font-bold" :class="tab === name ? 'border-[#E50914] text-[var(--shell-text)]' : 'border-transparent text-[var(--shell-muted)]'"
        @click="tab = name">{{ name }}</button>
    </div>

    <div class="space-y-3 p-4">
      <template v-if="tab === 'Detalle'">
        <section v-if="visit.siigoInvoice" class="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
          <p class="font-bold text-emerald-800 dark:text-emerald-200"><i class="fas fa-file-invoice-dollar mr-1" aria-hidden="true"></i>Vinculada a factura Siigo</p>
          <p class="mt-1 font-semibold">{{ visit.siigoInvoice.invoiceName }} · {{ visit.siigoInvoice.invoiceDate || 'Sin fecha' }}</p>
          <p class="mt-1 text-[var(--shell-muted)]">{{ visit.siigoInvoice.includedInInvoice ? 'Refuerzo / incluida, sin cobro aparte' : 'Visita asociada a la factura' }}</p>
        </section>
        <details v-if="hasRecurrence" class="rounded-lg border border-[var(--shell-border)] p-2.5 text-xs">
          <summary class="cursor-pointer font-bold">Recurrencia y cobertura</summary>
          <dl class="mt-2 space-y-1 break-words">
            <div><dt class="inline font-semibold">Frecuencia </dt><dd class="inline">{{ service?.frecuencia || 'Sin dato registrado' }}</dd></div>
            <div><dt class="inline font-semibold">Periodo </dt><dd class="inline">{{ visit.periodoServicio || 'Sin periodo registrado' }}</dd></div>
            <div v-if="visit.secuenciaPeriodo"><dt class="inline font-semibold">Visita dentro del periodo </dt><dd class="inline">{{ visit.secuenciaPeriodo }}</dd></div>
            <div><dt class="inline font-semibold">Cobertura configurada </dt><dd class="inline">{{ coverage.join(' · ') || 'Sin cobertura disponible' }}</dd></div>
          </dl>
        </details>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h4 class="text-sm font-bold">Plantillas de notas</h4>
          <button v-if="canCreateTemplate" type="button" class="detail-button" :aria-expanded="!!templateEditor"
            :disabled="!!templateEditor" @click="openTemplateEditor()">+ Nueva plantilla</button>
        </div>
        <form v-if="templateEditor" class="space-y-2 rounded-lg border border-[var(--shell-border)] p-3"
          aria-label="Nueva plantilla de nota" @submit.prevent="createTemplate">
          <label class="block text-xs font-bold">Nombre
            <input ref="templateNameInput" v-model="templateEditor.name" class="detail-field mt-1"
              maxlength="100" required :disabled="savingTemplate" />
          </label>
          <label class="block text-xs font-bold">Texto de la plantilla
            <textarea v-model="templateEditor.note" class="detail-field mt-1 resize-y" rows="4"
              required :disabled="savingTemplate" />
          </label>
          <p v-if="templateError" role="alert" class="break-words text-xs font-semibold">{{ templateError }}</p>
          <div class="flex flex-wrap justify-end gap-2">
            <button type="button" class="detail-button" :disabled="savingTemplate" @click="templateEditor = null">Cancelar</button>
            <button type="submit" class="detail-button template-save"
              :disabled="savingTemplate || !templateEditor.name.trim() || !templateEditor.note.trim()">
              {{ savingTemplate ? 'Guardando…' : 'Guardar plantilla' }}
            </button>
          </div>
        </form>
        <label class="block text-xs font-bold">Buscar plantilla
          <input v-model="templateSearch" type="search" placeholder="Buscar plantilla" class="detail-field mt-2" />
        </label>
        <select v-model="templateId" class="detail-field" aria-label="Seleccionar plantilla">
          <option value="">Seleccionar plantilla</option>
          <option v-for="item in templates" :key="item.id" :value="item.id">{{ item.templateName }}</option>
        </select>
        <p v-if="template" class="whitespace-pre-wrap break-words rounded border border-[var(--shell-border)] bg-[var(--shell-input)] p-2 text-xs">{{ template.notas_visita }}</p>
        <div v-if="template && canEdit" class="flex flex-wrap gap-2">
          <button type="button" class="detail-button" @click="applyTemplate(false)">+ Añadir a la nota</button>
          <button type="button" class="detail-button" @click="applyTemplate(true)">Reemplazar</button>
        </div>
        <button type="button" class="text-xs font-bold underline" @click="tab = 'Historial'">Ver historial</button>
      </template>

      <template v-else-if="tab === 'Notas'">
        <label class="block text-sm font-bold">Nota de la visita
          <textarea v-model="draft" class="detail-field mt-2 resize-y" rows="5" :readonly="!canEdit" :disabled="saving" />
        </label>
        <div class="flex flex-wrap gap-2">
          <button v-if="canEdit" type="button" class="detail-button" :disabled="!canSave" @click="saveNote">{{ saving ? 'Guardando…' : 'Guardar nota' }}</button>
          <button v-if="canCreateTemplate && draft.trim()" type="button" class="detail-button"
            @click="openTemplateEditor(draft)">Guardar nota como plantilla</button>
        </div>
        <template v-if="visit.internalNotes?.length">
          <h4 class="text-xs font-bold">Notas internas</h4>
          <p v-for="note in visit.internalNotes" :key="note.id" class="break-words border-t border-[var(--shell-border)] pt-2 text-xs">
            <strong>{{ note.author }}</strong> · {{ note.text }}
          </p>
        </template>
      </template>

      <template v-else>
        <div class="flex flex-wrap gap-2" aria-label="Tipo de historial">
          <button type="button" class="detail-button" :aria-pressed="historySection === 'changes'" @click="historySection = 'changes'">Cambios</button>
          <button type="button" class="detail-button" :aria-pressed="historySection === 'notes'" @click="historySection = 'notes'">Versiones de notas</button>
        </div>
        <p v-if="historyLoading" role="status" class="text-xs text-[var(--shell-muted)]">Cargando historial…</p>
        <p v-else-if="historyError" role="alert" class="text-xs">No se pudo cargar el historial. <button type="button" class="underline" @click="loadHistory">Reintentar</button></p>
        <div v-else-if="historySection === 'notes'" class="space-y-2 text-xs">
          <p v-if="!noteVersions" class="text-[var(--shell-muted)]">El archivo de notas no está disponible.</p>
          <p v-else-if="!noteVersions.length" class="text-[var(--shell-muted)]">Todavía no hay versiones archivadas.</p>
          <template v-else>
            <p class="text-[var(--shell-muted)]">Hasta 40 versiones recientes.</p>
            <ul class="max-h-56 space-y-2 overflow-y-auto">
              <li v-for="version in noteVersions" :key="version.id" class="rounded border border-[var(--shell-border)] p-2">
                <details>
                  <summary class="cursor-pointer font-semibold">{{ version.side === 'before' ? 'Versión anterior' : 'Versión guardada' }}</summary>
                  <p class="mt-1 text-[var(--shell-muted)]">{{ formatHistoryDate(version.timestamp) }} · {{ version.userName }}</p>
                  <p class="mt-1 whitespace-pre-wrap break-words">{{ version.note || 'Sin nota operativa' }}</p>
                  <p v-for="(note, index) in version.internalNotes" :key="index" class="mt-1 whitespace-pre-wrap break-words">
                    <strong>{{ note.author || 'Nota interna' }}</strong> · {{ note.text }}
                  </p>
                </details>
              </li>
            </ul>
          </template>
        </div>
        <p v-else-if="!history.length" class="text-xs text-[var(--shell-muted)]">No hay cambios registrados.</p>
        <ul v-else class="max-h-56 space-y-3 overflow-y-auto text-xs">
          <li v-for="item in history" :key="item.id" class="break-words border-b border-[var(--shell-border)] pb-2">
            <strong>{{ item.action === 'CREATE_VISIT' ? 'Creación' : item.action === 'UPDATE_VISIT' ? 'Visita actualizada' : item.action }}</strong>
            <p class="whitespace-pre-line">{{ item.details }}</p>
            <p class="text-[var(--shell-muted)]">{{ formatHistoryDate(item.timestamp) }} · {{ item.userName || item.userEmail }}</p>
          </li>
        </ul>
      </template>
    </div>
  </section>
</template>

<style scoped>
.detail-field { width: 100%; border: 1px solid var(--shell-border); border-radius: .45rem; padding: .45rem .55rem; background: var(--shell-input); color: var(--shell-text); font-size: .8rem; }
.detail-button { border: 1px solid var(--shell-border); border-radius: .4rem; padding: .45rem .55rem; font-size: .75rem; font-weight: 700; }
.detail-button:hover:enabled { border-color: #e50914; }
.detail-button[aria-pressed='true'] { border-color: #e50914; }
.template-save { background: #c7000c; border-color: #c7000c; color: white; }
.detail-button:disabled { opacity: .55; }
</style>
