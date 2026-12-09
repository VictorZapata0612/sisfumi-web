<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useStorage } from '@vueuse/core'
import { httpsCallable } from 'firebase/functions'
import { useAuthStore } from '@/stores/auth'
import { useDashboardStore } from '@/stores/dashboard'
import { usePlanningStore, type Visit } from '@/stores/planning'
import { useSettingsStore } from '@/stores/settings'
import VisitFormModal from '@/components/VisitFormModal.vue'
import { useServicesStore } from '@/stores/services'
import ServiceFormModal from '@/components/ServiceFormModal.vue'
import ClientFormModal from '@/components/ClientFormModal.vue'
import { getRecurrencePreviewDates } from '@/agent/recurrencePreview'
import { functions } from '@/firebase/config'
import {
  getAgentEntityContext,
  getAssignmentProposalContext,
  getPlanningDateRange,
  getPlanningConflictContext,
  getPlanningContext,
  getTechnicianWorkloadContext,
  getUnassignedVisitsContext,
  getVisitPeriodMetrics,
  isPlanningQuestion,
  isAssignmentProposalQuestion,
  isTechnicianWorkloadQuestion,
  isUnassignedVisitsQuestion,
  type AgentVisit,
} from '@/agent/agentTools'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore'
import { db } from '@/firebase/config'
import { onMounted } from 'vue'

type ChatMessage = {
  role: 'user' | 'assistant'
  content: string
  sourceLabel?: string
  queriedAt?: string
  resultNote?: string
  resultKind?: 'fact' | 'calculation' | 'recommendation' | 'mixed' | 'partial' | 'insufficient' | 'guidance'
  conversationMemory?: { decisions?: string[]; facts?: string[] }
  actions?: Array<{ label: string; href?: string; question?: string }>
  structured?: {
    type: 'visits' | 'services' | 'client' | 'dashboard' | 'comparison' | 'trend' | 'conflicts' | 'unassigned' | 'workload' | 'proposal' | 'availability'
    subject?: string
    entityId?: string
    sections?: Array<{ title: string; key?: string; items: Array<Record<string, unknown>> }>
    branches?: Record<string, Array<{
      id?: string
      tipo?: string
      frecuencia?: string
      estado?: string
      recurrence?: {
        unit?: string
        interval?: number
        startDate?: string
        visitsPerPeriod?: number
        preferredDays?: number[]
        allowWeekends?: boolean
      }
    }>>
    kpis?: Array<{ label: string; value: string | number }>
    conflicts?: Array<Record<string, unknown>>
    metrics?: Array<{ label: string; value: string | number }>
    slots?: Array<{ date: string; time: string; technician: string; rationale: string }>
    periodCurrent?: string
    periodPrevious?: string
    comparisonRows?: Array<{ label: string; current: string | number; previous: string | number; change: string }>
    chart?: { title: string; points: Array<{ label: string; value: number; ratio: number }> }
  }
}

type AssistantMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

type AssistantIntentName =
  | 'planning'
  | 'unassigned_visits'
  | 'technician_workload'
  | 'assignment_proposal'
  | 'planning_conflicts'
  | 'client_services'
  | 'client_visits'
  | 'client_profile'
  | 'client_summary'
  | 'technician_profile'
  | 'comparison'
  | 'trend'
  | 'dashboard'
  | 'general'

type AssistantFilters = {
  zone?: string
  technician?: string
  status?: string
  branch?: string
}

type AssistantIntentResult = {
  intent: AssistantIntentName
  normalizedQuestion: string
  entityType: 'client' | 'technician' | 'branch' | 'none'
  entityName: string
  dateStart: string | null
  dateEnd: string | null
  comparisonStartDate: string | null
  comparisonEndDate: string | null
  filters: AssistantFilters
  metric: 'visits' | 'completed' | 'pending' | 'canceled' | 'unassigned' | 'clients' | 'completion' | 'unsupported'
  periodLabel: string
  needsClarification: boolean
  clarifyingQuestion: string
  generalAnswer: string
}

type Conversation = {
  id: string
  title: string
  updatedAt: string
  messages: ChatMessage[]
  pinned?: boolean
  archived?: boolean
}

type AssistantRescheduleDraft = {
  visitId: string
  label: string
  currentDateTime: string
  technicians: string[]
}

type AssistantReschedulePreview = {
  visitId: string
  proposedDateTime: string
  conflictingTechnicians: string[]
}

const authStore = useAuthStore()
const dashboardStore = useDashboardStore()
const planningStore = usePlanningStore()
const settingsStore = useSettingsStore()
const servicesStore = useServicesStore()
const theme = useStorage('sisfumi-theme', 'light')
const input = ref('')
const isLoading = ref(false)
const loadingStatus = ref('Preparando la respuesta...')
const error = ref('')
const messagesContainer = ref<HTMLElement | null>(null)
const welcomeMessage: ChatMessage = {
  role: 'assistant',
  content:
    'Hola. Soy el asistente de SISFUMI. Puedo consultar visitas y clientes, sugerir horarios, crear visitas, distribuir asignaciones y preparar cierres, cancelaciones o reprogramaciones para que revises y confirmes cada cambio.',
}
const messages = ref<ChatMessage[]>([welcomeMessage])
const conversations = ref<Conversation[]>([])
const activeConversationId = ref('')
const conversationSearch = ref('')
const conversationFilter = ref<'active' | 'archived'>('active')
const isHistoryOpen = ref(false)
const selectedAssignments = ref<Record<string, string>>({})
const selectedAssignmentLabels = ref<Record<string, string>>({})
const reviewSelection = ref<Array<{ key: string; visit: string; technician: string }>>([])
const isConfirmingAssignments = ref(false)
const rescheduleDraft = ref<AssistantRescheduleDraft | null>(null)
const rescheduleDateTime = ref('')
const reschedulePreview = ref<AssistantReschedulePreview | null>(null)
const rescheduleError = ref('')
const isPreviewingReschedule = ref(false)
const isConfirmingReschedule = ref(false)
const rescheduleRequestId = ref(0)
const isApplyingVisitAction = ref(false)
const showAssistantCreateVisit = ref(false)
const assistantEditingVisit = ref<Visit | null>(null)
const isSavingAssistantVisit = ref(false)
const assistantCreateDate = ref<Date | null>(new Date())
const assistantCreateSlot = ref<{ date: string; time: string; technician: string | null } | null>(null)
const showAssistantRecurrenceEditor = ref(false)
const assistantRecurrenceService = ref<import('@/stores/services').Service | null>(null)
const assistantRecurrenceServiceIndex = ref(-1)
const showAssistantClientEditor = ref(false)
const assistantClientId = ref<string | null>(null)
const showAssistantTemplateManager = ref(false)
const templateSearch = ref('')
const templateDraft = ref<{ id?: string; name: string; body: string } | null>(null)
const templateSaving = ref(false)
const filteredAssistantTemplates = computed(() => planningStore.visitTemplates.filter((template) =>
  `${template.templateName} ${template.notas_visita || ''}`.toLocaleLowerCase('es-CO').includes(templateSearch.value.toLocaleLowerCase('es-CO')),
))
type BatchRescheduleItem = { visitId: string; client: string; expectedDateTime: string; expectedStatus: string; expectedTechnicians: string[]; newDateTime: string }
type BatchCompleteItem = { visitId: string; client: string; expectedDateTime: string; expectedTechnicians: string[]; note: string }
type BatchCancelItem = { visitId: string; client: string; expectedDateTime: string; expectedStatus: string; expectedTechnicians: string[] }
type AssistantBatchVisit = BatchCancelItem & { dateLabel: string; technicians: string[]; selected: boolean }
type AssistantBatchAction = { action: 'cancel' | 'complete'; periodLabel: string; items: AssistantBatchVisit[] }
type AssistantBatchPreviewItem = { visitId: string; client: string; date?: string; technicianAssigned?: boolean; note?: string }
const batchRescheduleItems = ref<Record<string, BatchRescheduleItem>>({})
const batchReschedulePreview = ref<Array<{ visitId: string; client: string; before: string; after: string }> | null>(null)
const batchCompleteItems = ref<Record<string, BatchCompleteItem>>({})
const batchCompletePreview = ref<Array<{ visitId: string; client: string; technicianAssigned: boolean; note: string }> | null>(null)
const batchCancelItems = ref<Record<string, BatchCancelItem>>({})
const batchCancelPreview = ref<Array<{ visitId: string; client: string; date: string; technicians: string[]; reason: string }> | null>(null)
const batchCancelReason = ref('')
const assistantBatchDraft = ref<AssistantBatchAction | null>(null)
const showAssistantBatchDialog = ref(false)
const assistantBatchReason = ref('')
const assistantBatchNote = ref('')
const assistantBatchPreview = ref<AssistantBatchPreviewItem[] | null>(null)
const assistantBatchError = ref('')
const isAssistantBatchPreparing = ref(false)
const isAssistantBatchConfirming = ref(false)
const batchActionError = ref('')
const isPreparingBatchAction = ref(false)
const isConfirmingBatchAction = ref(false)
const selectedBatchCount = computed(() => Object.keys(batchRescheduleItems.value).length + Object.keys(batchCompleteItems.value).length + Object.keys(batchCancelItems.value).length)
const projectedAssignmentLoads = computed(() => {
  const additions = new Map<string, number>()
  Object.values(selectedAssignments.value).forEach((technician) => additions.set(technician, (additions.get(technician) || 0) + 1))
  return [...additions.entries()].map(([technician, added]) => {
    const candidate = messages.value
      .filter((message) => message.structured?.type === 'proposal')
      .flatMap((message) => message.structured?.sections || [])
      .flatMap((section) => section.items)
      .find((item) => item.tecnico === technician)
    const current = Number(candidate?.visitasActivas) || 0
    return { technician, added, current, projected: current + added }
  })
})

const toAssistantISOString = (value: string) => {
  const date = new Date(`${value}:00-05:00`)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

const toggleBatchReschedule = (visit: Record<string, unknown>) => {
  const id = typeof visit.id === 'string' ? visit.id : ''
  const currentDate = getAssistantVisitDate(visit)
  if (!id || !currentDate) return
  if (batchRescheduleItems.value[id]) {
    const next = { ...batchRescheduleItems.value }
    delete next[id]
    batchRescheduleItems.value = next
  } else {
    const complete = { ...batchCompleteItems.value }; delete complete[id]; batchCompleteItems.value = complete
    const cancel = { ...batchCancelItems.value }; delete cancel[id]; batchCancelItems.value = cancel
    batchRescheduleItems.value = { ...batchRescheduleItems.value, [id]: {
      visitId: id,
      client: String(visit.cliente || visit.nombre_cliente || 'Cliente sin dato'),
      expectedDateTime: currentDate.toISOString(),
      expectedStatus: String(visit.estado || visit.estado_visita || ''),
      expectedTechnicians: getAssistantTechnicians(visit),
      newDateTime: '',
    } }
  }
  batchReschedulePreview.value = null
  batchCompletePreview.value = null
  batchCancelPreview.value = null
  batchActionError.value = ''
}

const toggleBatchComplete = (visit: Record<string, unknown>) => {
  const id = typeof visit.id === 'string' ? visit.id : ''
  const currentDate = getAssistantVisitDate(visit)
  if (!id || !currentDate) return
  if (batchCompleteItems.value[id]) {
    const next = { ...batchCompleteItems.value }
    delete next[id]
    batchCompleteItems.value = next
  } else {
    const reschedule = { ...batchRescheduleItems.value }; delete reschedule[id]; batchRescheduleItems.value = reschedule
    const cancel = { ...batchCancelItems.value }; delete cancel[id]; batchCancelItems.value = cancel
    batchCompleteItems.value = { ...batchCompleteItems.value, [id]: {
      visitId: id,
      client: String(visit.cliente || visit.nombre_cliente || 'Cliente sin dato'),
      expectedDateTime: currentDate.toISOString(),
      expectedTechnicians: getAssistantTechnicians(visit),
      note: '',
    } }
  }
  batchCompletePreview.value = null
  batchReschedulePreview.value = null
  batchCancelPreview.value = null
  batchActionError.value = ''
}

const toggleBatchCancel = (visit: Record<string, unknown>) => {
  const id = typeof visit.id === 'string' ? visit.id : ''
  const currentDate = getAssistantVisitDate(visit)
  if (!id || !currentDate) return
  if (batchCancelItems.value[id]) {
    const next = { ...batchCancelItems.value }
    delete next[id]
    batchCancelItems.value = next
  } else {
    const reschedule = { ...batchRescheduleItems.value }; delete reschedule[id]; batchRescheduleItems.value = reschedule
    const complete = { ...batchCompleteItems.value }; delete complete[id]; batchCompleteItems.value = complete
    batchCancelItems.value = { ...batchCancelItems.value, [id]: {
      visitId: id,
      client: String(visit.cliente || visit.nombre_cliente || 'Cliente sin dato'),
      expectedDateTime: currentDate.toISOString(),
      expectedStatus: String(visit.estado || visit.estado_visita || ''),
      expectedTechnicians: getAssistantTechnicians(visit),
    } }
  }
  batchCancelPreview.value = null
  batchReschedulePreview.value = null
  batchCompletePreview.value = null
  batchActionError.value = ''
}

const clearBatchSelection = () => {
  batchRescheduleItems.value = {}
  batchCompleteItems.value = {}
  batchCancelItems.value = {}
  batchReschedulePreview.value = null
  batchCompletePreview.value = null
  batchCancelPreview.value = null
  batchCancelReason.value = ''
  batchActionError.value = ''
}

const focusBatchCancelReason = async () => {
  batchCancelPreview.value = null
  batchActionError.value = ''
  await nextTick()
  document.getElementById('batch-cancel-reason')?.focus()
}

const prepareBatchCancel = async () => {
  const selected = Object.values(batchCancelItems.value)
  if (selected.length < 2 || !batchCancelReason.value.trim()) {
    batchActionError.value = 'Selecciona al menos dos visitas y escribe el motivo común de cancelación.'
    return
  }
  isPreparingBatchAction.value = true
  batchActionError.value = ''
  try {
    const call = httpsCallable(functions, 'confirmAssistantBatchCancel')
    const result = await call({
      preview: true,
      reason: batchCancelReason.value.trim(),
      items: selected.map(({ visitId, expectedDateTime, expectedStatus, expectedTechnicians }) => ({ visitId, expectedDateTime, expectedStatus, expectedTechnicians })),
    }) as { data?: { changes?: Array<{ visitId: string; client: string; date: string; technicians: string[]; reason: string }> } }
    batchCancelPreview.value = result.data?.changes || []
  } catch (requestError) {
    batchActionError.value = requestError instanceof Error ? requestError.message : 'No se pudo validar la cancelación en bloque.'
  } finally { isPreparingBatchAction.value = false }
}

const confirmBatchCancel = async () => {
  const preview = batchCancelPreview.value
  if (!preview?.length || isConfirmingBatchAction.value) return
  const lines = preview.map((item) => `${item.client} · ${formatAssistantDateTime(item.date)}`).join('\n')
  if (!window.confirm(`Se cancelarán estas ${preview.length} visitas.\n\n${lines}\n\nMotivo: ${batchCancelReason.value.trim()}\n\n¿Confirmas?`)) return
  isConfirmingBatchAction.value = true
  try {
    const call = httpsCallable(functions, 'confirmAssistantBatchCancel')
    const result = await call({
      reason: batchCancelReason.value.trim(),
      items: Object.values(batchCancelItems.value).map(({ visitId, expectedDateTime, expectedStatus, expectedTechnicians }) => ({ visitId, expectedDateTime, expectedStatus, expectedTechnicians })),
    }) as { data?: { message?: string } }
    await appendAssistantMessage({ role: 'assistant', content: result.data?.message || 'Cancelación en bloque confirmada.', sourceLabel: 'Planeación · cancelación en bloque', resultKind: 'fact' })
    batchCancelItems.value = {}
    clearBatchSelection()
  } catch (requestError) {
    batchActionError.value = requestError instanceof Error ? requestError.message : 'No se pudo confirmar la cancelación en bloque.'
  } finally { isConfirmingBatchAction.value = false }
}

const prepareBatchReschedule = async () => {
  const selected = Object.values(batchRescheduleItems.value)
  if (selected.length < 2 || selected.some((item) => !item.newDateTime)) {
    batchActionError.value = 'Selecciona al menos dos visitas e indica la nueva fecha y hora para cada una.'
    return
  }
  isPreparingBatchAction.value = true
  batchActionError.value = ''
  try {
    const items = selected.map((item) => ({ visitId: item.visitId, expectedDateTime: item.expectedDateTime, expectedStatus: item.expectedStatus, expectedTechnicians: item.expectedTechnicians, newDateTime: toAssistantISOString(item.newDateTime) }))
    if (items.some((item) => !item.newDateTime)) throw new Error('Revisa las fechas y horas ingresadas. Se interpretan en horario de Bogotá.')
    const call = httpsCallable(functions, 'confirmAssistantBatchReschedule')
    const result = await call({ preview: true, items }) as { data?: { changes?: Array<{ visitId: string; client: string; before: string; after: string }> } }
    batchReschedulePreview.value = result.data?.changes || []
  } catch (requestError) {
    batchActionError.value = requestError instanceof Error ? requestError.message : 'No se pudo validar la reprogramación en bloque.'
  } finally {
    isPreparingBatchAction.value = false
  }
}

const confirmBatchReschedule = async () => {
  const preview = batchReschedulePreview.value
  if (!preview?.length || isConfirmingBatchAction.value) return
  const lines = preview.map((item) => `${item.client}: ${formatAssistantDateTime(item.before)} → ${formatAssistantDateTime(item.after)}`).join('\n')
  if (!window.confirm(`Se reprogramarán estas visitas:\n${lines}\n\n¿Confirmas todos los cambios?`)) return
  isConfirmingBatchAction.value = true
  try {
    const items = Object.values(batchRescheduleItems.value).map((item) => ({ visitId: item.visitId, expectedDateTime: item.expectedDateTime, expectedStatus: item.expectedStatus, expectedTechnicians: item.expectedTechnicians, newDateTime: toAssistantISOString(item.newDateTime) }))
    const call = httpsCallable(functions, 'confirmAssistantBatchReschedule')
    const result = await call({ items }) as { data?: { message?: string } }
    await appendAssistantMessage({ role: 'assistant', content: result.data?.message || 'Reprogramación en bloque confirmada.', sourceLabel: 'Planeación · reprogramación en bloque', resultKind: 'fact' })
    batchRescheduleItems.value = {}
    batchReschedulePreview.value = null
  } catch (requestError) {
    batchActionError.value = requestError instanceof Error ? requestError.message : 'No se pudo confirmar la reprogramación.'
  } finally {
    isConfirmingBatchAction.value = false
  }
}

const prepareBatchComplete = async () => {
  const selected = Object.values(batchCompleteItems.value)
  if (selected.length < 2 || selected.some((item) => !item.note.trim())) {
    batchActionError.value = 'Selecciona al menos dos visitas y escribe el resultado de cada una.'
    return
  }
  isPreparingBatchAction.value = true
  batchActionError.value = ''
  try {
    const call = httpsCallable(functions, 'confirmAssistantBatchComplete')
    const result = await call({ preview: true, items: selected }) as { data?: { changes?: Array<{ visitId: string; client: string; technicianAssigned: boolean; note: string }> } }
    batchCompletePreview.value = result.data?.changes || []
  } catch (requestError) {
    batchActionError.value = requestError instanceof Error ? requestError.message : 'No se pudo validar el cierre en bloque.'
  } finally {
    isPreparingBatchAction.value = false
  }
}

const confirmBatchComplete = async () => {
  if (!batchCompletePreview.value?.length || isConfirmingBatchAction.value) return
  const preview = batchCompletePreview.value
  const unassigned = preview.filter((item) => !item.technicianAssigned).length
  if (!window.confirm(`Se cerrarán ${preview.length} visitas con sus resultados. ${unassigned ? `${unassigned} siguen sin técnico asignado. ` : ''}¿Confirmas?`)) return
  isConfirmingBatchAction.value = true
  try {
    const call = httpsCallable(functions, 'confirmAssistantBatchComplete')
    const result = await call({ items: Object.values(batchCompleteItems.value) }) as { data?: { message?: string } }
    await appendAssistantMessage({ role: 'assistant', content: result.data?.message || 'Cierre en bloque confirmado.', sourceLabel: 'Planeación · cierre en bloque', resultKind: 'fact' })
    batchCompleteItems.value = {}
    batchCompletePreview.value = null
  } catch (requestError) {
    batchActionError.value = requestError instanceof Error ? requestError.message : 'No se pudo confirmar el cierre en bloque.'
  } finally {
    isConfirmingBatchAction.value = false
  }
}

const getConversationsRef = () => authStore.user?.uid
  ? collection(db, 'users', authStore.user.uid, 'agent_conversations')
  : null

const getConversationRef = (conversationId: string) => {
  const conversationsRef = getConversationsRef()
  return conversationsRef ? doc(conversationsRef, conversationId) : null
}

const getLegacySessionRef = () => authStore.user?.uid
  ? doc(db, 'users', authStore.user.uid, 'agent_session', 'current')
  : null

const titleFromMessages = (savedMessages: ChatMessage[]) => {
  const firstQuestion = savedMessages.find((message) => message.role === 'user')?.content
  return firstQuestion
    ? firstQuestion.replace(/\s+/g, ' ').trim().slice(0, 48)
    : 'Nuevo chat'
}

const sortConversations = () => {
  conversations.value.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt.localeCompare(a.updatedAt))
}

const loadConversationHistory = async () => {
  const conversationsRef = getConversationsRef()
  if (!conversationsRef) return

  try {
    const conversationQuery = query(conversationsRef, orderBy('updatedAt', 'desc'), limit(100))
    const snapshot = await getDocs(conversationQuery)
    conversations.value = snapshot.docs.map((conversationDoc) => ({
      id: conversationDoc.id,
      ...conversationDoc.data(),
    } as Conversation))

    // Migrate the previous single-session chat once, retaining the source document as backup.
    if (conversations.value.length === 0) {
      const legacyRef = getLegacySessionRef()
      const legacySnapshot = legacyRef ? await getDoc(legacyRef) : null
      const legacyMessages = legacySnapshot?.exists()
        ? (legacySnapshot.data().messages as ChatMessage[] | undefined)
        : undefined
      if (legacyMessages?.length) {
        const migratedRef = doc(conversationsRef)
        const migrated: Conversation = {
          id: migratedRef.id,
          title: titleFromMessages(legacyMessages),
          updatedAt: new Date().toISOString(),
          messages: legacyMessages.slice(-20),
        }
        await setDoc(migratedRef, migrated)
        conversations.value = [migrated]
      }
    }

    sortConversations()
    if (conversations.value.length > 0) {
      await selectConversation(conversations.value[0]!.id)
    } else {
      await createConversation()
    }
  } catch (err) {
    console.error('Error cargando las conversaciones del asistente:', err)
    error.value = 'No se pudo cargar el historial. Puedes iniciar una conversación nueva.'
  }
}

const saveConversationHistory = async () => {
  const conversationRef = getConversationRef(activeConversationId.value)
  if (!conversationRef) return

  try {
    // Firestore rechaza `undefined` incluso en propiedades opcionales anidadas.
    // Los resultados estructurados del asistente pueden incluirlas al armarse.
    const withoutUndefined = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(withoutUndefined).filter((item) => item !== undefined)
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        return Object.fromEntries(Object.entries(value as Record<string, unknown>)
          .filter(([, item]) => item !== undefined)
          .map(([key, item]) => [key, withoutUndefined(item)]))
      }
      return value
    }
    const messagesToSave = withoutUndefined(messages.value.slice(-20)) as ChatMessage[]
    const current = conversations.value.find((conversation) => conversation.id === activeConversationId.value)
    const conversationUpdate = {
      title: current?.title === 'Nuevo chat' ? titleFromMessages(messagesToSave) : current?.title || titleFromMessages(messagesToSave),
      messages: messagesToSave,
      updatedAt: new Date().toISOString(),
    }
    await updateDoc(conversationRef, conversationUpdate)
    const index = conversations.value.findIndex((conversation) => conversation.id === activeConversationId.value)
    if (index >= 0) conversations.value[index] = { ...conversations.value[index]!, ...conversationUpdate }
    sortConversations()
  } catch (err) {
    console.error('Error guardando la memoria del asistente:', err)
  }
}

onMounted(() => {
  loadConversationHistory()
})

const canSend = computed(() => input.value.trim().length > 0 && !isLoading.value)
const canEditPlanning = computed(() =>
  ['Administrador', 'Jefe', 'Coordinador Nacional', 'Coordinador Valle', 'Coordinador Norte de Santander']
    .includes(authStore.userRole || '') && authStore.canAccess('planeacion', 'edit'),
)

const openAssistantCreateVisit = async (slot?: { date: string; time: string; technician: string }) => {
  if (!authStore.canAccess('planeacion', 'create')) {
    await appendAssistantMessage({ role: 'assistant', content: 'Tu usuario no tiene permiso para crear visitas en Planeación.', sourceLabel: 'Planeación · permisos', resultKind: 'insufficient' })
    return
  }
  try {
    const now = new Date()
    assistantCreateSlot.value = slot ? { ...slot, technician: slot.technician || null } : null
    assistantCreateDate.value = slot ? new Date(`${slot.date}T12:00:00-05:00`) : now
    await settingsStore.fetchWorkspacePreferences().catch(() => {})
    await planningStore.fetchPlanningData(now.getFullYear(), now.getMonth(), authStore.userZone || 'Todos', 'internal')
    showAssistantCreateVisit.value = true
  } catch (requestError) {
    await appendAssistantMessage({ role: 'assistant', content: requestError instanceof Error ? requestError.message : 'No se pudo cargar el formulario de visitas.', sourceLabel: 'Planeación', resultKind: 'insufficient' })
  }
}

const saveAssistantVisit = async (visitData: Omit<Visit, 'id'> & { id?: string } | Array<Omit<Visit, 'id'> & { id?: string }>) => {
  if (Array.isArray(visitData)) {
    await appendAssistantMessage({ role: 'assistant', content: 'El formulario devolvió varias visitas. Crea una visita por vez desde el asistente.', sourceLabel: 'Planeación', resultKind: 'insufficient' })
    return
  }
  if (isSavingAssistantVisit.value) return
  isSavingAssistantVisit.value = true
  try {
    await planningStore.saveVisit(visitData)
    showAssistantCreateVisit.value = false
    assistantCreateSlot.value = null
    await appendAssistantMessage({ role: 'assistant', content: `${visitData.id ? 'Visita actualizada' : 'Visita creada'} para ${visitData.nombre_cliente} el ${formatAssistantDateTime(new Date(visitData.fecha_visita).toISOString())}. SisFumi guardó los cambios; Google Calendar se actualiza según la configuración de sincronización.`, sourceLabel: visitData.id ? 'Planeación · visita actualizada' : 'Planeación · visita creada', resultKind: 'fact' })
    assistantEditingVisit.value = null
  } catch (requestError) {
    await appendAssistantMessage({ role: 'assistant', content: requestError instanceof Error ? requestError.message : 'No se pudo crear la visita.', sourceLabel: 'Planeación · error', resultKind: 'insufficient' })
  } finally {
    isSavingAssistantVisit.value = false
  }
}

const openAssistantRecurrenceEditor = async (clientId: string, serviceId?: string) => {
  if (!authStore.canAccess('servicios', 'edit')) {
    await appendAssistantMessage({ role: 'assistant', content: 'Tu usuario no tiene permiso para modificar servicios o recurrencias.', sourceLabel: 'Servicios · permisos', resultKind: 'insufficient' })
    return
  }
  try {
    await Promise.all([servicesStore.fetchClients(), settingsStore.fetchBusinessData()])
    await servicesStore.fetchServiceSheet(clientId)
    const index = servicesStore.serviceSheet?.services.findIndex((service) => serviceId ? service.id === serviceId : false) ?? -1
    if (serviceId && (index < 0 || !servicesStore.serviceSheet?.services[index])) throw new Error('No encontré el servicio para editar. Abre la ficha en Servicios y selecciónalo nuevamente.')
    assistantRecurrenceServiceIndex.value = index
    assistantRecurrenceService.value = index >= 0 ? servicesStore.serviceSheet!.services[index]! : null
    showAssistantRecurrenceEditor.value = true
  } catch (requestError) {
    await appendAssistantMessage({ role: 'assistant', content: requestError instanceof Error ? requestError.message : 'No se pudo cargar la recurrencia del servicio.', sourceLabel: 'Servicios', resultKind: 'insufficient' })
  }
}

const openAssistantClientEditor = async (clientId: string | null = null) => {
  if (!authStore.canAccess('clientes', clientId ? 'edit' : 'create')) {
    await appendAssistantMessage({ role: 'assistant', content: 'Tu usuario no tiene permiso para crear o editar clientes.', sourceLabel: 'Clientes · permisos', resultKind: 'insufficient' })
    return
  }
  assistantClientId.value = clientId
  showAssistantClientEditor.value = true
}

const openAssistantTemplateManager = async () => {
  await planningStore.fetchVisitTemplates()
  showAssistantTemplateManager.value = true
}

const saveAssistantTemplate = async () => {
  if (!templateDraft.value || !['Administrador', 'Jefe'].includes(authStore.userRole || '') || templateSaving.value) return
  templateSaving.value = true
  try {
    await planningStore.saveVisitTemplate({ id: templateDraft.value.id, templateName: templateDraft.value.name.trim(), tipo_visita: '', notesOnly: true, notas_visita: templateDraft.value.body.trim() })
    templateDraft.value = null
  } catch (requestError) {
    await appendAssistantMessage({ role: 'assistant', content: requestError instanceof Error ? requestError.message : 'No se pudo guardar la plantilla.', sourceLabel: 'Notas · error', resultKind: 'insufficient' })
  } finally { templateSaving.value = false }
}

const archiveAssistantTemplate = async (id: string) => {
  if (!['Administrador', 'Jefe'].includes(authStore.userRole || '')) return
  await planningStore.deleteVisitTemplate(id)
}

const handleAssistantRecurrenceSaved = async () => {
  showAssistantRecurrenceEditor.value = false
  await appendAssistantMessage({ role: 'assistant', content: 'Configuración del servicio guardada. SisFumi usará su frecuencia, sedes y fecha inicial al conciliar las próximas visitas recurrentes. Revisa Planeación para confirmar las ocurrencias generadas.', sourceLabel: 'Servicios · recurrencia', resultKind: 'fact' })
}

const getRecentConversation = (): AssistantMessage[] =>
  messages.value
    .slice(-6)
    .map((message) => ({
      role: message.role,
      content: `${message.role === 'assistant' && message.sourceLabel ? `[${message.sourceLabel}] ` : ''}${message.content}`
        .slice(0, message.role === 'assistant' ? 1200 : 400),
    }))

const resultKindLabel = (kind: NonNullable<ChatMessage['resultKind']>) => ({
  fact: 'Dato de SISFUMI',
  calculation: 'Cálculo',
  recommendation: 'Recomendación',
  mixed: 'Datos y análisis de Gemini',
  partial: 'Respuesta parcial',
  insufficient: 'Información insuficiente',
  guidance: 'Orientación general',
}[kind])

const resultKindClass = (kind: NonNullable<ChatMessage['resultKind']>) => ({
  fact: 'assistant-result-fact',
  calculation: 'assistant-result-calculation',
  recommendation: 'assistant-result-recommendation',
  mixed: 'assistant-result-mixed',
  partial: 'assistant-result-partial',
  insufficient: 'assistant-result-insufficient',
  guidance: 'assistant-result-guidance',
}[kind])

const getConversationSummary = () => {
  const userIndexes = messages.value
    .map((message, index) => message.role === 'user' ? index : -1)
    .filter((index) => index >= 0)
  if (userIndexes.length <= 6) return ''

  const olderMessages = messages.value.slice(0, userIndexes[userIndexes.length - 6] || 0)
  const earlierQuestions = olderMessages
    .filter((message) => message.role === 'user')
    .slice(-4)
    .map((message) => message.content.replace(/\s+/g, ' ').trim().slice(0, 140))
  const earlierResults = olderMessages
    .filter((message) => message.role === 'assistant' && (
      message.structured || message.conversationMemory?.decisions?.length ||
      message.conversationMemory?.facts?.length || message.resultKind === 'fact' ||
      message.resultKind === 'partial' || message.resultKind === 'recommendation'
    ))
    .slice(-6)
    .map((message) => {
      const structured = message.structured
      const details = [
        message.resultKind ? resultKindLabel(message.resultKind) : '',
        message.sourceLabel || '',
        structured?.subject || '',
        structured?.periodCurrent && structured?.periodPrevious
          ? `${structured.periodCurrent} frente a ${structured.periodPrevious}`
          : '',
        ...(structured?.sections || []).slice(0, 2).map((section) => section.title),
        ...(message.conversationMemory?.decisions || []).slice(0, 2).map((decision) => `Decisión registrada: ${decision}`),
        ...(message.conversationMemory?.facts || []).slice(0, 2).map((fact) => `Resultado registrado: ${fact}`),
        `${message.sourceLabel ? `[${message.sourceLabel}] ` : ''}${message.content}`.replace(/\s+/g, ' ').trim(),
      ].filter(Boolean)
      return details.join(' · ').slice(0, 260)
    })

  return [
    earlierQuestions.length ? `Preguntas previas: ${earlierQuestions.join(' | ')}` : '',
    earlierResults.length ? `Resultados y referencias previas (no son datos operativos actuales): ${earlierResults.join(' | ')}` : '',
  ].filter(Boolean).join('\n').slice(0, 1200)
}

const getBogotaDateParts = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day) }
}

const getBogotaDateISO = () => {
  const { year, month, day } = getBogotaDateParts()
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const toBogotaISODate = (date: Date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date)

const getBogotaDateRange = (startDate: string | null, inclusiveEndDate: string | null) => {
  const isValidDate = (value: string | null): value is string => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const parsed = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }
  if (!isValidDate(startDate) || !isValidDate(inclusiveEndDate) || startDate > inclusiveEndDate) return null

  const start = new Date(`${startDate}T05:00:00.000Z`)
  const end = new Date(`${inclusiveEndDate}T05:00:00.000Z`)
  end.setUTCDate(end.getUTCDate() + 1)
  return { startDateISO: start.toISOString(), endDateISO: end.toISOString() }
}

const getRoutingQuestion = (currentQuestion: string) => {
  const previousUserMessage = [...messages.value]
    .reverse()
    .find((message) => message.role === 'user')?.content

  return previousUserMessage
    ? `Contexto de la pregunta anterior: ${previousUserMessage}\nPregunta actual: ${currentQuestion}`
    : currentQuestion
}

const scrollToBottom = async () => {
  await nextTick()
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
  }
}

const createConversation = async () => {
  const conversationsRef = getConversationsRef()
  if (!conversationsRef) return
  const conversationRef = doc(conversationsRef)
  const newConversation: Conversation = {
    id: conversationRef.id,
    title: 'Nuevo chat',
    updatedAt: new Date().toISOString(),
    messages: [{ ...welcomeMessage }],
  }
  await setDoc(conversationRef, newConversation)
  conversations.value.unshift(newConversation)
  activeConversationId.value = newConversation.id
  messages.value = [...newConversation.messages]
  input.value = ''
  error.value = ''
  cancelSelection()
  cancelRescheduleDraft()
  isHistoryOpen.value = false
  await scrollToBottom()
}

const selectConversation = async (conversationId: string) => {
  if (isLoading.value || conversationId === activeConversationId.value) return
  const conversation = conversations.value.find((item) => item.id === conversationId)
  if (!conversation) return
  activeConversationId.value = conversationId
  messages.value = conversation.messages?.length ? [...conversation.messages] : [{ ...welcomeMessage }]
  input.value = ''
  error.value = ''
  cancelSelection()
  cancelRescheduleDraft()
  isHistoryOpen.value = false
  await scrollToBottom()
}

const renameConversation = async (conversation: Conversation) => {
  const title = window.prompt('Nombre de la conversación', conversation.title)?.trim()
  if (!title || title === conversation.title) return
  const conversationRef = getConversationRef(conversation.id)
  if (!conversationRef) return
  await updateDoc(conversationRef, { title: title.slice(0, 64) })
  conversation.title = title.slice(0, 64)
}

const toggleConversationPinned = async (conversation: Conversation) => {
  const pinned = !conversation.pinned
  const conversationRef = getConversationRef(conversation.id)
  if (!conversationRef) return
  await updateDoc(conversationRef, { pinned })
  conversation.pinned = pinned
  sortConversations()
}

const toggleConversationArchived = async (conversation: Conversation) => {
  const archived = !conversation.archived
  const conversationRef = getConversationRef(conversation.id)
  if (!conversationRef) return
  await updateDoc(conversationRef, { archived })
  conversation.archived = archived
  if (archived && activeConversationId.value === conversation.id) {
    const nextConversation = visibleConversations.value.find((item) => item.id !== conversation.id)
    if (nextConversation) await selectConversation(nextConversation.id)
    else await createConversation()
  }
}

const deleteConversation = async (conversation: Conversation) => {
  if (!window.confirm(`¿Eliminar la conversación “${conversation.title}”? Esta acción no se puede deshacer.`)) return
  const conversationRef = getConversationRef(conversation.id)
  if (!conversationRef) return
  await deleteDoc(conversationRef)
  conversations.value = conversations.value.filter((item) => item.id !== conversation.id)
  if (activeConversationId.value === conversation.id) {
    if (visibleConversations.value.length) await selectConversation(visibleConversations.value[0]!.id)
    else await createConversation()
  }
}

const copyConversation = async () => {
  const transcript = messages.value.map((message) => `${message.role === 'user' ? 'Tú' : 'SISFUMI'}:\n${message.content}`).join('\n\n')
  await navigator.clipboard.writeText(transcript)
}

const exportConversation = () => {
  const transcript = messages.value.map((message) => `${message.role === 'user' ? 'Tú' : 'SISFUMI'}:\n${message.content}`).join('\n\n')
  const file = new Blob([transcript], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${(conversations.value.find((item) => item.id === activeConversationId.value)?.title || 'conversacion').replace(/[^\p{L}\p{N}-]+/gu, '-').toLowerCase()}.txt`
  anchor.click()
  URL.revokeObjectURL(url)
}

const visibleConversations = computed(() => {
  const searchTerm = conversationSearch.value.trim().toLocaleLowerCase('es-CO')
  return conversations.value.filter((conversation) => {
    if (Boolean(conversation.archived) !== (conversationFilter.value === 'archived')) return false
    if (!searchTerm) return true
    return conversation.title.toLocaleLowerCase('es-CO').includes(searchTerm) ||
      conversation.messages.some((message) => message.content.toLocaleLowerCase('es-CO').includes(searchTerm))
  })
})

const formatConversationDate = (value: string) => new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeZone: 'America/Bogota',
}).format(new Date(value))

const activeConversation = computed(() => conversations.value.find((item) => item.id === activeConversationId.value))
const latestVisitsMessageIndex = computed(() => messages.value.reduce((latest, message, index) => message.structured?.type === 'visits' ? index : latest, -1))

const askSuggestedQuestion = (question: string) => {
  input.value = question
  void sendMessage()
}

const startNewConversation = async () => {
  if (isLoading.value) return
  await createConversation()
}

const appendAssistantMessage = async (message: ChatMessage) => {
  const sourceByType: Record<string, string> = {
    visits: 'Planeación · agenda',
    services: 'Clientes y servicios',
    client: 'Clientes · ficha unificada',
    dashboard: 'Indicadores operativos',
    comparison: 'Planeación · comparación',
    trend: 'Planeación · tendencia',
    conflicts: 'Planeación · cruces horarios',
    unassigned: 'Planeación · visitas sin técnico',
    workload: 'Planeación · carga de técnicos',
    proposal: 'Planeación · propuesta de asignación',
  }
  const resultKindByType: Record<string, NonNullable<ChatMessage['resultKind']>> = {
    visits: 'fact',
    services: 'fact',
    client: 'fact',
    dashboard: 'fact',
    comparison: 'calculation',
    trend: 'calculation',
    conflicts: 'calculation',
    unassigned: 'fact',
    workload: 'calculation',
    proposal: 'recommendation',
  }
  message.sourceLabel ||= sourceByType[message.structured?.type || ''] || 'Gemini · orientación SISFUMI'
  message.resultKind ||= resultKindByType[message.structured?.type || ''] || 'guidance'
  message.queriedAt ||= new Date().toISOString()
  messages.value.push(message)
  await saveConversationHistory()
  await scrollToBottom()
}

const formatQueryTime = (value: string) => new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Bogota',
}).format(new Date(value))

const selectAssignmentCandidate = (
  proposalKey: string,
  proposalLabel: string,
  candidate: Record<string, unknown>,
) => {
  if (candidate.tieneConflicto || typeof candidate.tecnico !== 'string') return
  selectedAssignments.value = {
    ...selectedAssignments.value,
    [proposalKey]: candidate.tecnico,
  }
  selectedAssignmentLabels.value = {
    ...selectedAssignmentLabels.value,
    [proposalKey]: proposalLabel,
  }
}

const cancelSelection = () => {
  selectedAssignments.value = {}
  selectedAssignmentLabels.value = {}
  reviewSelection.value = []
  error.value = ''
}

const removeSelection = (proposalKey: string) => {
  const newAssignments = { ...selectedAssignments.value }
  delete newAssignments[proposalKey]
  selectedAssignments.value = newAssignments

  const newLabels = { ...selectedAssignmentLabels.value }
  delete newLabels[proposalKey]
  selectedAssignmentLabels.value = newLabels

  // Actualizar la lista de revisión activa
  reviewSelection.value = reviewSelection.value.filter(s => s.key !== proposalKey)

  // Si nos quedamos sin selecciones, limpiamos todo el estado de revisión
  if (reviewSelection.value.length === 0) {
    cancelSelection()
  }
}

const reviewAssignments = () => {
  reviewSelection.value = Object.entries(selectedAssignments.value).map(([visitKey, technician]) => ({
    key: visitKey, // Almacenamos la clave real para poder eliminarla individualmente
    visit: selectedAssignmentLabels.value[visitKey] || visitKey,
    technician,
  }))
}

const confirmAssignments = async () => {
  if (reviewSelection.value.length === 0 || isConfirmingAssignments.value) return
  if (!window.confirm('¿Confirmas las asignaciones seleccionadas? Esta acción modificará las visitas.')) {
    return
  }

  isConfirmingAssignments.value = true
  error.value = ''
  try {
    const confirmFn = httpsCallable(functions, 'confirmAssistantAssignments')
    const result = (await confirmFn({
      assignments: Object.entries(selectedAssignments.value).map(([visitId, technician]) => ({
        visitId,
        technician,
      })),
    })) as { data?: { message?: string } }
    const confirmation = result.data?.message || 'Asignaciones confirmadas correctamente.'
    await appendAssistantMessage({
      role: 'assistant',
      content: confirmation,
      sourceLabel: 'Planeación · asignación confirmada',
      resultKind: 'fact',
      conversationMemory: { decisions: [confirmation.slice(0, 220)] },
    })
    // Limpiamos la selección tras el éxito
    cancelSelection()
    await scrollToBottom()
  } catch (err) {
    console.error('Error confirmando asignaciones del asistente:', err)
    const errorMessage = err instanceof Error ? err.message : 'No fue posible confirmar las asignaciones.'
    error.value = errorMessage

    // Si el error parece de concurrencia o estado inválido, forzamos la limpieza para evitar bloqueos
    if (/ya tiene|no está activa|no existe|cruce horario/i.test(errorMessage)) {
      await appendAssistantMessage({
        role: 'assistant',
        content: `⚠️ La asignación falló porque los datos cambiaron en el servidor: ${errorMessage}. Por favor, vuelve a consultar las visitas sin asignar.`
      })
      cancelSelection()
      await scrollToBottom()
    }
  } finally {
    isConfirmingAssignments.value = false
  }
}

const dateFromAssistantValue = (value: unknown): Date | null => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (value && typeof value === 'object') {
    const timestamp = value as { toDate?: () => Date; seconds?: number; nanoseconds?: number }
    if (typeof timestamp.toDate === 'function') {
      const date = timestamp.toDate()
      return Number.isNaN(date.getTime()) ? null : date
    }
    if (typeof timestamp.seconds === 'number') {
      const date = new Date(timestamp.seconds * 1000 + (timestamp.nanoseconds || 0) / 1_000_000)
      return Number.isNaN(date.getTime()) ? null : date
    }
  }
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const getAssistantVisitDate = (visit: Record<string, unknown>) =>
  dateFromAssistantValue(visit.fecha_visita ?? visit.fecha)

const getAssistantTechnicians = (visit: Record<string, unknown>) => {
  const assigned = visit.fumigadores_asignados ?? visit.tecnicos
  return Array.isArray(assigned)
    ? assigned.filter((name): name is string => typeof name === 'string')
    : typeof assigned === 'string' && assigned.trim() ? [assigned.trim()] : []
}

const hasAssignedTechnicians = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : typeof value === 'string' && value.trim().length > 0

const formatBogotaDateTimeInput = (date: Date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`
}

const formatAssistantDateTime = (value: string) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota',
  }).format(date)
}

const cancelRescheduleDraft = () => {
  rescheduleRequestId.value += 1
  rescheduleDraft.value = null
  rescheduleDateTime.value = ''
  reschedulePreview.value = null
  rescheduleError.value = ''
  isPreviewingReschedule.value = false
}

const beginReschedule = (visit: Record<string, unknown>) => {
  if (!canEditPlanning.value) return
  rescheduleRequestId.value += 1
  isPreviewingReschedule.value = false
  const visitId = typeof visit.id === 'string' ? visit.id : ''
  const status = String(visit.estado || visit.estado_visita || '')
  const currentDate = getAssistantVisitDate(visit)
  if (!visitId || status !== 'Programada' || !currentDate) {
    rescheduleError.value = 'Solo se pueden preparar cambios para visitas programadas con fecha válida.'
    return
  }
  const assigned = getAssistantTechnicians(visit)
  rescheduleDraft.value = {
    visitId,
    label: `${String(visit.cliente || visit.nombre_cliente || 'Visita')} · ${String(visit.sucursal || 'Sucursal sin dato')}`,
    currentDateTime: currentDate.toISOString(),
    technicians: assigned,
  }
  rescheduleDateTime.value = formatBogotaDateTimeInput(currentDate)
  reschedulePreview.value = null
  rescheduleError.value = ''
}

const clearReschedulePreview = () => {
  reschedulePreview.value = null
  rescheduleError.value = ''
}

const previewReschedule = async () => {
  const draft = rescheduleDraft.value
  if (!draft || isPreviewingReschedule.value) return
  if (!rescheduleDateTime.value) {
    rescheduleError.value = 'Selecciona una nueva fecha y hora en horario de Bogotá.'
    return
  }

  // datetime-local no incluye zona horaria; esta entrada se interpreta explícitamente como America/Bogota (UTC-5).
  const proposedDate = new Date(`${rescheduleDateTime.value}:00-05:00`)
  if (Number.isNaN(proposedDate.getTime()) || proposedDate <= new Date()) {
    rescheduleError.value = 'La nueva fecha y hora debe ser válida y futura.'
    return
  }
  if (proposedDate.toISOString() === draft.currentDateTime) {
    rescheduleError.value = 'La nueva fecha y hora debe ser distinta a la actual.'
    return
  }

  const requestId = ++rescheduleRequestId.value
  isPreviewingReschedule.value = true
  rescheduleError.value = ''
  reschedulePreview.value = null
  try {
    const previewFn = httpsCallable(functions, 'previewAssistantReschedule')
    const result = await previewFn({
      visitId: draft.visitId,
      newDateTime: proposedDate.toISOString(),
      expectedDateTime: draft.currentDateTime,
    }) as { data?: { proposedDateTime?: string; conflictingTechnicians?: string[] } }
    if (requestId !== rescheduleRequestId.value || !rescheduleDraft.value) return
    const confirmedDate = result.data?.proposedDateTime
    if (!confirmedDate) throw new Error('No se recibió una vista previa válida del servidor.')
    reschedulePreview.value = {
      visitId: draft.visitId,
      proposedDateTime: confirmedDate,
      conflictingTechnicians: Array.isArray(result.data?.conflictingTechnicians)
        ? result.data.conflictingTechnicians
        : [],
    }
  } catch (requestError) {
    if (requestId !== rescheduleRequestId.value) return
    rescheduleError.value = requestError instanceof Error
      ? requestError.message
      : 'No se pudo revisar el impacto en la agenda.'
  } finally {
    if (requestId === rescheduleRequestId.value) isPreviewingReschedule.value = false
  }
}

const confirmReschedule = async () => {
  const draft = rescheduleDraft.value
  const preview = reschedulePreview.value
  if (!draft || !preview || preview.visitId !== draft.visitId || preview.conflictingTechnicians.length || isConfirmingReschedule.value) return
  if (!canEditPlanning.value) {
    rescheduleError.value = 'Tu usuario no tiene permiso para editar la Planeación.'
    return
  }
  if (!window.confirm(`¿Confirmas reprogramar ${draft.label} al ${formatAssistantDateTime(preview.proposedDateTime)}?`)) return

  isConfirmingReschedule.value = true
  rescheduleError.value = ''
  try {
    const confirmFn = httpsCallable(functions, 'confirmAssistantReschedule')
    const result = await confirmFn({
      visitId: draft.visitId,
      newDateTime: preview.proposedDateTime,
      expectedDateTime: draft.currentDateTime,
    }) as { data?: { message?: string } }
    await appendAssistantMessage({
      role: 'assistant',
      content: `${draft.label}: ${formatAssistantDateTime(draft.currentDateTime)} → ${formatAssistantDateTime(preview.proposedDateTime)}. ${result.data?.message || 'Reprogramación confirmada.'} La confirmación quedó registrada en auditoría.`,
      sourceLabel: 'Planeación · reprogramación confirmada',
      resultKind: 'fact',
      conversationMemory: { decisions: [`Reprogramación confirmada para ${draft.label}: ${formatAssistantDateTime(preview.proposedDateTime)}.`] },
    })
    cancelRescheduleDraft()
  } catch (requestError) {
    rescheduleError.value = requestError instanceof Error
      ? requestError.message
      : 'No se pudo confirmar la reprogramación.'
  } finally {
    isConfirmingReschedule.value = false
  }
}

const confirmAssistantVisitAction = async (visit: Record<string, unknown>, action: 'complete' | 'cancel' | 'unassign' | 'reassign') => {
  if (!canEditPlanning.value || isApplyingVisitAction.value) return
  const visitId = typeof visit.id === 'string' ? visit.id : ''
  const expectedStatus = String(visit.estado || visit.estado_visita || '')
  const expectedDate = getAssistantVisitDate(visit)
  const expectedTechnicians = getAssistantTechnicians(visit)
  if (!visitId || !expectedDate || expectedStatus !== 'Programada') return

  const technician = action === 'reassign' ? window.prompt('Nombre exacto del técnico de reemplazo:')?.trim() : ''
  if (action === 'reassign' && !technician) return
  const reason = action === 'cancel' ? window.prompt('Motivo de cancelación (obligatorio):')?.trim() : ''
  if (action === 'cancel' && !reason) return
  const note = action === 'complete' ? window.prompt('Resultado u observaciones para cerrar la visita:')?.trim() : ''
  if (action === 'complete' && !note) return
  const summary = action === 'cancel' ? `Cancelar visita de ${String(visit.cliente || visit.nombre_cliente || 'cliente')} · Motivo: ${reason}`
    : action === 'complete' ? `Cerrar visita de ${String(visit.cliente || visit.nombre_cliente || 'cliente')} como realizada · Nota: ${note}`
      : action === 'unassign' ? `Retirar ${expectedTechnicians.join(', ') || 'el técnico actual'} de la visita`
        : `Reemplazar ${expectedTechnicians.join(', ') || 'el técnico actual'} por ${technician}`
  if (!window.confirm(`${summary}\n\nSe volverá a validar el estado y los permisos antes de guardar. ¿Confirmas?`)) return

  isApplyingVisitAction.value = true
  try {
    const apply = httpsCallable(functions, 'confirmAssistantVisitAction')
    const result = await apply({ visitId, action, expectedStatus, expectedDateTime: expectedDate.toISOString(), expectedTechnicians, ...(technician ? { technician } : {}), ...(reason ? { reason } : {}), ...(note ? { note } : {}) }) as { data?: { message?: string } }
    await appendAssistantMessage({ role: 'assistant', content: result.data?.message || 'Cambio confirmado y registrado en auditoría.', sourceLabel: 'Planeación · cambio confirmado', resultKind: 'fact' })
  } catch (requestError) {
    await appendAssistantMessage({ role: 'assistant', content: requestError instanceof Error ? requestError.message : 'No se pudo confirmar el cambio. Actualiza la agenda y vuelve a intentarlo.', sourceLabel: 'Planeación · cambio no aplicado', resultKind: 'insufficient' })
  } finally {
    isApplyingVisitAction.value = false
  }
}

const getOperationalContext = async (question: string, intent: AssistantIntentResult) => {
  const asksUnassigned = intent.intent === 'unassigned_visits' || isUnassignedVisitsQuestion(question)
  const asksWorkload = intent.intent === 'technician_workload' || isTechnicianWorkloadQuestion(question)
  const asksAssignmentProposal = intent.intent === 'assignment_proposal' || isAssignmentProposalQuestion(question)
  const asksConflict = intent.intent === 'planning_conflicts' || /conflict|cruce|solapamiento|choque/i.test(question)
  const asksEntityByIntent = ['client_services', 'client_visits', 'client_profile', 'client_summary', 'technician_profile'].includes(intent.intent)
  const asksPlanning =
    asksUnassigned ||
    asksWorkload ||
    asksAssignmentProposal ||
    asksConflict ||
    ['planning', 'comparison', 'trend'].includes(intent.intent) ||
    Boolean(intent.dateStart && intent.dateEnd) ||
    /agenda|hoy|mañana|manana|esta semana|próxima semana|proxima semana|este mes|\d{1,2}\s+de\s+/i.test(
      question,
    )
  const asksEntity = asksEntityByIntent || /cliente|técnic|tecnico|servicio|sucursal|rendimiento|desempeño/i.test(question)

  loadingStatus.value = asksPlanning
    ? 'Consultando agenda autorizada...'
    : asksEntity
      ? 'Consultando entidad autorizada...'
      : 'Consultando indicadores autorizados...'

  const entityContext = asksEntity
    ? await getAgentEntityContext(
      question,
      intent.entityName && (intent.entityType === 'client' || intent.entityType === 'technician')
        ? {
          type: intent.entityType,
          name: intent.entityName,
          summary: intent.intent === 'client_summary' || intent.intent === 'client_profile',
        }
        : undefined,
    )
    : null
  const hasExplicitDateRange =
    Boolean(intent.dateStart && intent.dateEnd) ||
    /hoy|mañana|manana|pasado mañana|pasado manana|esta semana|próxima semana|proxima semana|este mes|\d{1,2}\s+de\s+/i.test(
      question,
    )
  const resolvedRange = getBogotaDateRange(intent.dateStart, intent.dateEnd)
  const planningQuestion = asksAssignmentProposal && !hasExplicitDateRange
    ? `${question} este mes`
    : (intent.intent === 'planning' || asksConflict) && !hasExplicitDateRange
      ? `${question} esta semana`
      : question
  const planningContext = asksPlanning
    ? await getPlanningContext(planningQuestion, resolvedRange, intent.filters)
    : null
  const conflictContext = asksConflict
    ? await getPlanningConflictContext(`conflicto de agenda ${question}`, planningContext)
    : null
  const planningVisits = (planningContext?.visitas || []) as AgentVisit[]

  if (asksUnassigned || asksWorkload) {
    let visits = planningVisits
    if (visits.length === 0 && !planningContext) {
      await dashboardStore.fetchDashboardData()
      visits = [...dashboardStore.todaysAgenda, ...dashboardStore.pendingVisits] as AgentVisit[]
    }
    return {
      entidadConsultada: null,
      agendaConsultada: planningContext,
      conflictosAgenda: conflictContext,
      visitasSinTecnico: asksUnassigned ? getUnassignedVisitsContext(visits) : null,
      cargaTecnicos: asksWorkload ? getTechnicianWorkloadContext(visits) : null,
      propuestaAsignacion: asksAssignmentProposal
        ? getAssignmentProposalContext(visits, planningContext?.técnicos || [])
        : null,
    }
  }

  if (entityContext || planningContext || conflictContext) {
    return {
      entidadConsultada: entityContext,
      agendaConsultada: planningContext,
      conflictosAgenda: conflictContext,
      visitasSinTecnico: null,
      cargaTecnicos: null,
      propuestaAsignacion: null,
    }
  }

  loadingStatus.value = 'Consultando indicadores autorizados...'
  await dashboardStore.fetchDashboardData()
  if (!dashboardStore.kpis) {
    throw new Error(dashboardStore.error || 'No se pudieron cargar los indicadores operativos.')
  }

  const summarizeVisit = (visit: (typeof dashboardStore.todaysAgenda)[number]) => ({
    id: visit.id,
    cliente: visit.nombre_cliente,
    tipo: visit.tipo_visita,
    fecha: visit.fecha_visita,
    estado: visit.estado_visita || 'Programada',
    tecnicos: visit.fumigadores_asignados || [],
    zona: visit.zona,
  })
  const bogotaToday = getBogotaDateParts()
  const today = new Date(Date.UTC(bogotaToday.year, bogotaToday.month - 1, bogotaToday.day, 5))
  const isFutureVisit = (visit: (typeof dashboardStore.pendingVisits)[number]) => {
    const date = new Date(visit.fecha_visita)
    return !Number.isNaN(date.getTime()) && date >= today
  }
  const futurePendingVisits = dashboardStore.pendingVisits.filter(isFutureVisit)
  const overduePendingVisits = dashboardStore.pendingVisits.filter((visit) => !isFutureVisit(visit))

  return {
    fechaConsulta: getBogotaDateISO(),
    alcance: {
      rol: authStore.userRole || 'Sin rol',
      zona: authStore.userZone || 'Sin zona',
    },
    indicadores: {
      sucursales: dashboardStore.kpis.totalBranches,
      serviciosActivos: dashboardStore.kpis.activeServices,
      visitasDelMes: dashboardStore.kpis.visitsThisMonth,
      porcentajeCumplimientoDelMes: dashboardStore.kpis.completionRateThisMonth,
      ingresosDelMes: dashboardStore.kpis.revenueThisMonth,
    },
    agendaDeHoy: {
      total: dashboardStore.todaysAgenda.length,
      registros: dashboardStore.todaysAgenda.slice(0, 30).map(summarizeVisit),
    },
    visitasPendientes: {
      total: dashboardStore.pendingVisits.length,
      registros: dashboardStore.pendingVisits.slice(0, 30).map(summarizeVisit),
    },
    visitasPendientesFuturas: {
      total: futurePendingVisits.length,
      registros: futurePendingVisits.slice(0, 30).map(summarizeVisit),
    },
    visitasVencidas: {
      total: overduePendingVisits.length,
      registros: overduePendingVisits.slice(0, 30).map(summarizeVisit),
    },
    entidadConsultada: entityContext,
    agendaConsultada: planningContext,
    conflictosAgenda: conflictContext,
    visitasSinTecnico: null,
    cargaTecnicos: null,
    propuestaAsignacion: null,
    nota: 'Estos datos fueron obtenidos por la aplicación usando los permisos del usuario actual. El total de visitas pendientes pertenece al conjunto devuelto por el dashboard y no debe interpretarse automáticamente como un total mensual.',
  }

}

const formatUnassignedVisits = (operationalContext: unknown): ChatMessage => {
  const context = operationalContext as {
    total?: number
    limitado?: boolean
    visitas?: Array<Record<string, string | undefined>>
  }
  return {
    role: 'assistant',
    content: context.total
      ? `Encontré ${context.total} visita${context.total === 1 ? '' : 's'} activa${context.total === 1 ? '' : 's'} sin técnico asignado.`
      : 'No encontré visitas activas sin técnico asignado en el conjunto consultado.',
    resultNote: context.limitado ? 'Mostrando los primeros 30 registros disponibles.' : undefined,
    actions: [
      { label: 'Buscar técnicos disponibles', question: 'Busca técnicos disponibles para las visitas sin asignar esta semana.' },
      { label: 'Abrir en Planeación', href: '/dashboard/planeacion' },
    ],
    structured: {
      type: 'unassigned',
      sections: [
        {
          title: context.limitado ? 'Primeras 30 visitas' : 'Visitas',
          items: context.visitas || [],
        },
      ],
    },
  }
}

const formatWorkload = (operationalContext: unknown): ChatMessage => {
  const context = operationalContext as {
    promedio?: number
    sobrecargados?: Array<Record<string, unknown>>
    técnicos?: Array<Record<string, unknown>>
  }
  return {
    role: 'assistant',
    content: context.sobrecargados?.length
      ? `Detecté ${context.sobrecargados.length} técnico${context.sobrecargados.length === 1 ? '' : 's'} con carga alta.`
      : 'No detecté técnicos con carga alta en el conjunto consultado.',
    structured: {
      type: 'workload',
      kpis: [{ label: 'Promedio de visitas activas', value: context.promedio ?? 0 }],
      sections: [
        {
          title: 'Técnicos con carga alta',
          items: context.sobrecargados || [],
        },
        {
          title: 'Carga por técnico',
          items: context.técnicos || [],
        },
      ],
    },
  }
}

const formatAssignmentProposal = (operationalContext: unknown): ChatMessage => {
  const context = operationalContext as {
    totalVisitas?: number
    limitado?: boolean
    propuestas?: Array<{
      visita?: Record<string, unknown>
      candidatos?: Array<Record<string, unknown>>
      advertencia?: string
    }>
  }

  return {
    role: 'assistant',
    content: context.totalVisitas
      ? `Preparé propuestas para ${context.totalVisitas} visita${context.totalVisitas === 1 ? '' : 's'} sin técnico. No se ha ejecutado ninguna asignación.`
      : 'No encontré visitas sin técnico para proponer asignaciones.',
    resultKind: context.totalVisitas ? 'recommendation' : 'insufficient',
    resultNote: [
      context.limitado ? 'Se muestran propuestas para las primeras 20 visitas.' : '',
      'La prioridad considera zona, cruces de horario, visitas y minutos ya agendados ese día, y carga activa total. Si falta duración se estiman 60 minutos; no se calculan tiempos de traslado.',
    ].filter(Boolean).join(' '),
    structured: {
      type: 'proposal',
      sections: (context.propuestas || []).map((proposal, index) => ({
        title: `${proposal.visita?.cliente || 'Cliente sin dato'} · ${proposal.visita?.fecha || 'Fecha sin dato'}`,
        key: String(proposal.visita?.id || `proposal-${index}`),
        items: proposal.candidatos?.length
          ? proposal.candidatos
          : [{ advertencia: proposal.advertencia || 'Sin candidatos disponibles.' }],
      })),
    },
  }
}

const formatCandidateConflicts = (value: unknown) => {
  if (!Array.isArray(value)) return ''
  return value
    .map((conflict) => {
      if (!conflict || typeof conflict !== 'object') return ''
      const item = conflict as { cliente?: string; fecha?: string }
      return `${item.cliente || 'Cliente sin dato'} · ${item.fecha || 'Fecha sin dato'}`
    })
    .filter(Boolean)
    .join('; ')
}

const formatServicesByBranch = (entityContext: unknown) => {
  const context = entityContext as {
    cliente?: { id?: string; nombre?: string }
    serviciosPorSucursal?: Record<string, Array<{ id?: string; tipo?: string; frecuencia?: string; estado?: string; recurrence?: { unit?: string; interval?: number; startDate?: string; visitsPerPeriod?: number; preferredDays?: number[]; allowWeekends?: boolean } }>>
  }
  const groups = context.serviciosPorSucursal || {}
  const branches = Object.entries(groups)

  if (branches.length === 0) {
    return {
      role: 'assistant' as const,
      content: `No encontré servicios contratados con una sucursal asociada para ${context.cliente?.nombre || 'este cliente'}.`,
      sourceLabel: 'Clientes y servicios',
      resultKind: 'insufficient' as const,
      resultNote: 'La ficha consultada no devolvió servicios asociados a una sucursal.',
    }
  }

  return {
    role: 'assistant' as const,
    content: `Servicios contratados de ${context.cliente?.nombre || 'este cliente'} por sucursal:`,
    sourceLabel: 'Clientes y servicios',
    structured: {
      type: 'services' as const,
      entityId: context.cliente?.id,
      subject: context.cliente?.nombre || 'este cliente',
      branches: Object.fromEntries(branches),
    },
  }
}

const formatDashboard = (operationalContext: unknown, question: string): ChatMessage => {
  const context = operationalContext as {
    indicadores?: Record<string, string | number>
    visitasPendientes?: { total?: number }
  }
  const indicators = context.indicadores || {}
  const availableKpis = [
    { key: 'clientes', label: 'Clientes', value: indicators.clientes ?? 'Sin dato', match: /clientes?/i },
    { key: 'sucursales', label: 'Sucursales', value: indicators.sucursales ?? 'Sin dato', match: /sucursales?/i },
    { key: 'serviciosActivos', label: 'Servicios activos', value: indicators.serviciosActivos ?? 'Sin dato', match: /servicios? activos?/i },
    { key: 'visitasDelMes', label: 'Visitas del mes', value: indicators.visitasDelMes ?? 'Sin dato', match: /visitas? del mes/i },
    { key: 'visitasPendientes', label: 'Visitas pendientes', value: context.visitasPendientes?.total ?? 'Sin dato', match: /visitas? pendientes?/i },
    { key: 'cumplimiento', label: 'Cumplimiento del mes', value: `${indicators.porcentajeCumplimientoDelMes ?? 'Sin dato'}%`, match: /cumplimiento/i },
    { key: 'ingresos', label: 'Ingresos del mes', value: indicators.ingresosDelMes ?? 'Sin dato', match: /ingresos?|facturación|facturacion/i },
  ]
  const requested = availableKpis.filter((kpi) => kpi.match.test(question))
  const kpis = (requested.length > 0 ? requested : availableKpis).map((kpi) => ({
    label: kpi.label,
    value: kpi.value,
  }))

  return {
    role: 'assistant',
    content: requested.length === 1 ? requested[0]!.label : 'Indicadores operativos actualizados',
    sourceLabel: 'Indicadores operativos',
    resultKind: kpis.some((kpi) => String(kpi.value).includes('Sin dato')) ? 'insufficient' : 'fact',
    structured: { type: 'dashboard', kpis },
  }
}

const formatVisits = (entityContext: unknown): ChatMessage => {
  const context = entityContext as {
    tipo?: string
    cliente?: { nombre?: string }
    técnico?: { nombre?: string }
    indicadores?: { assigned?: number; completed?: number; rate?: number }
    visitasFuturas?: Array<Record<string, unknown>>
    visitasVencidas?: Array<Record<string, unknown>>
    historialPasado?: Array<Record<string, unknown>>
  }
  const subject = context.cliente?.nombre || context.técnico?.nombre || 'la entidad consultada'
  const future = context.visitasFuturas || []
  const overdue = context.visitasVencidas || []
  const history = context.historialPasado || []
  const formatDate = (value: unknown) => {
    const date = new Date(String(value || ''))
    if (Number.isNaN(date.getTime())) return 'Fecha sin dato'
    return new Intl.DateTimeFormat('es-CO', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  }

  return {
    role: 'assistant',
    content: `Visitas de ${subject}`,
    sourceLabel: context.tipo === 'visitas de técnico' ? 'Técnicos · historial de visitas' : 'Clientes · visitas',
    resultKind: 'fact',
    structured: {
      type: 'visits',
      subject,
      metrics: context.indicadores
        ? [
          { label: 'Asignadas', value: context.indicadores.assigned ?? 'Sin dato' },
          { label: 'Realizadas', value: context.indicadores.completed ?? 'Sin dato' },
          { label: 'Cumplimiento', value: `${context.indicadores.rate ?? 'Sin dato'}%` },
        ]
        : undefined,
      sections: [
        { title: 'Próximas visitas', items: future },
        { title: 'Pendientes vencidas', items: overdue },
        { title: 'Historial realizado', items: history },
      ].map((section) => ({
        ...section,
        items: section.items.map((visit) => ({
          ...visit,
          fechaLegible: formatDate(visit.fecha),
        })),
      })),
    },
  }
}

const formatPlanning = (
  planningContext: unknown,
  question = '',
  entityName = '',
  entityType: AssistantIntentResult['entityType'] = 'none',
): ChatMessage => {
  const context = planningContext as {
    visitas?: Array<Record<string, unknown>>
    rango?: { startDateISO?: string; endDateISO?: string }
    totalAntesDeFiltros?: number
    filtrosAplicados?: AssistantFilters
  }
  let allVisits = context.visitas || []
  if (entityName) {
    const normalize = (value: unknown) => String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('es-CO')
    const term = normalize(entityName)
    allVisits = allVisits.filter((visit) => {
      const candidates = entityType === 'technician'
        ? (Array.isArray(visit.fumigadores_asignados) ? visit.fumigadores_asignados : [])
        : entityType === 'branch'
          ? [visit.sucursal, visit.nombre_sucursal]
          : [visit.nombre_cliente, visit.clientName]
      return candidates.some((candidate) => {
        const candidateName = normalize(candidate)
        return Boolean(candidateName && (candidateName.includes(term) || term.includes(candidateName)))
      })
    })
  }
  const visits = /\brealizadas?\b|\bcumplidas?\b/i.test(question)
    ? allVisits.filter((visit) => /realizad[oa]|cumplid[oa]/i.test(String(visit.estado_visita || '')))
    : /\bcanceladas?\b/i.test(question)
      ? allVisits.filter((visit) => /cancelad[oa]/i.test(String(visit.estado_visita || '')))
      : /\bpendientes?\b|\bpor hacer\b/i.test(question)
        ? allVisits.filter((visit) => !/realizad[oa]|cumplid[oa]|cancelad[oa]/i.test(String(visit.estado_visita || '')))
        : allVisits
  const formatDate = (value: unknown) => {
    const date = new Date(String(value || ''))
    if (Number.isNaN(date.getTime())) return 'Fecha sin dato'
    return new Intl.DateTimeFormat('es-CO', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'America/Bogota',
    }).format(date)
  }

  const start = context.rango?.startDateISO ? new Date(context.rango.startDateISO) : null
  const end = context.rango?.endDateISO ? new Date(context.rango.endDateISO) : null
  if (end && !Number.isNaN(end.getTime())) end.setUTCDate(end.getUTCDate() - 1)
  const formatRangeDate = (date: Date | null) => date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeZone: 'America/Bogota' }).format(date)
    : null
  const rangeLabel = start && end && formatRangeDate(start) && formatRangeDate(end)
    ? ` entre ${formatRangeDate(start)} y ${formatRangeDate(end)}`
    : ''
  const filterLabels: Record<string, string> = {
    zone: 'zona',
    technician: 'técnico',
    status: 'estado',
    branch: 'sucursal',
  }
  const activeFilters = Object.entries(context.filtrosAplicados || {})
    .filter(([, value]) => Boolean(value))
    .map(([key, value]) => `${filterLabels[key] || key}: ${value}`)
  const filterLabel = activeFilters.length ? ` Filtros aplicados: ${activeFilters.join(' · ')}.` : ''
  const filteredCount = activeFilters.length && typeof context.totalAntesDeFiltros === 'number' && !context.filtrosAplicados?.zone
    ? `Mostrando ${visits.length} de ${context.totalAntesDeFiltros} visitas del periodo${rangeLabel}.`
    : activeFilters.length
      ? `${visits.length ? `Encontré ${visits.length}` : 'No encontré'} visita${visits.length === 1 ? '' : 's'} que coincida con los filtros${rangeLabel}.`
      : `${visits.length ? `Encontré ${visits.length}` : 'No encontré'} visita${visits.length === 1 ? '' : 's'} en la agenda${rangeLabel}.`

  return {
    role: 'assistant',
    content: `${filteredCount}${filterLabel}`,
    sourceLabel: 'Planeación · agenda',
    resultKind: 'fact',
    structured: {
      type: 'visits',
      subject: entityName || 'la agenda solicitada',
      sections: [{
        title: 'Visitas encontradas',
        items: visits.map((visit) => ({
          ...visit,
          fechaLegible: formatDate(visit.fecha_visita),
          tipo: visit.tipo_visita,
          cliente: visit.nombre_cliente,
          sucursal: visit.sucursal || visit.nombre_sucursal || 'Sucursal sin dato',
          estado: visit.estado_visita || 'Sin estado',
        })),
      }],
    },
  }
}

const formatClientSummary = (entityContext: unknown): ChatMessage => {
  const context = entityContext as {
    cliente?: {
      id?: string
      nombre?: string
      ciudad?: string
      zona?: string
      estado?: string
      sucursales?: Array<{ nombre?: string }>
    }
    serviciosContratados?: Array<{ tipo?: string; frecuencia?: string; estado?: string; sucursales?: string[] }>
    visitasFuturas?: Array<Record<string, unknown>>
    visitasVencidas?: Array<Record<string, unknown>>
    historialPasado?: Array<Record<string, unknown>>
  }
  const client = context.cliente || {}
  const branches = client.sucursales || []
  const services = context.serviciosContratados || []
  const activeServices = services.filter((service) => /activo/i.test(String(service.estado || ''))).length
  const upcoming = context.visitasFuturas || []
  const overdue = context.visitasVencidas || []
  const history = context.historialPasado || []
  const present = (value: unknown) => String(value || 'Sin dato')
  const serviceItems = services.map((service) => ({
    primary: present(service.tipo),
    secondary: `${present(service.frecuencia)} · ${present(service.estado)}`,
    tertiary: (service.sucursales || []).join(', ') || 'Sin sucursal asociada',
  }))
  const visitItems = (items: Array<Record<string, unknown>>) => items.map((visit) => {
    const date = new Date(String(visit.fecha || ''))
    const visitDate = Number.isNaN(date.getTime())
      ? present(visit.fecha)
      : new Intl.DateTimeFormat('es-CO', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
        timeZone: 'America/Bogota',
      }).format(date)
    return {
      id: typeof visit.id === 'string' ? visit.id : undefined,
      primary: present(visit.tipo),
      secondary: `${visitDate} · ${present(visit.estado)}`,
      tertiary: `${present(visit.sucursal)}${visit.zona ? ` · ${String(visit.zona)}` : ''}`,
    }
  })

  return {
    role: 'assistant',
    content: `Ficha unificada del cliente ${client.nombre || 'consultado'}: ${branches.length} sucursal(es), ${services.length} servicio(s) (${activeServices} activo(s)) y ${upcoming.length} visita(s) próxima(s).`,
    structured: {
      type: 'client',
      entityId: client.id,
      subject: client.nombre || 'Cliente consultado',
      metrics: [
        { label: 'Estado', value: present(client.estado) },
        { label: 'Zona', value: present(client.zona) },
        { label: 'Servicios activos', value: activeServices },
        { label: 'Sucursales', value: branches.length },
        { label: 'Próximas visitas', value: upcoming.length },
        { label: 'Pendientes vencidas', value: overdue.length },
      ],
      sections: [
        { title: `Sucursales · ${client.ciudad || 'ciudad sin dato'}`, items: branches.map((branch) => ({ primary: branch.nombre || 'Sucursal sin nombre', secondary: client.ciudad || '', tertiary: client.zona || '' })) },
        { title: 'Servicios contratados', items: serviceItems },
        { title: 'Próximas visitas', items: visitItems(upcoming) },
        { title: 'Visitas pendientes vencidas', items: visitItems(overdue) },
        { title: 'Historial realizado reciente', items: visitItems(history) },
      ],
    },
  }
}

const periodLabel = (range: { startDateISO?: string; endDateISO?: string } | null | undefined, fallback: string) => {
  if (!range?.startDateISO || !range.endDateISO) return fallback
  const start = new Date(range.startDateISO)
  const end = new Date(range.endDateISO)
  end.setUTCDate(end.getUTCDate() - 1)
  const formatter = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Bogota' })
  return `${formatter.format(start)}–${formatter.format(end)}`
}

const periodMetricValue = (
  metrics: ReturnType<typeof getVisitPeriodMetrics>,
  metric: AssistantIntentResult['metric'],
) => {
  const values = {
    visits: metrics.visits,
    completed: metrics.completed,
    pending: metrics.pending,
    canceled: metrics.canceled,
    unassigned: metrics.unassigned,
    clients: metrics.clients,
    completion: metrics.completionRate,
    unsupported: 0,
  }
  return values[metric]
}

const metricName = (metric: AssistantIntentResult['metric']) => ({
  visits: 'Visitas',
  completed: 'Realizadas',
  pending: 'Pendientes activas',
  canceled: 'Canceladas',
  unassigned: 'Sin técnico',
  clients: 'Clientes con visitas',
  completion: 'Cumplimiento',
  unsupported: 'Métrica',
}[metric])

const formatPeriodComparison = (
  currentContext: unknown,
  previousContext: unknown,
  currentLabel: string,
  previousLabel: string,
  metric: AssistantIntentResult['metric'],
): ChatMessage => {
  const currentVisits = ((currentContext as { visitas?: AgentVisit[] })?.visitas || [])
  const previousVisits = ((previousContext as { visitas?: AgentVisit[] })?.visitas || [])
  const current = getVisitPeriodMetrics(currentVisits)
  const previous = getVisitPeriodMetrics(previousVisits)
  const labels: Array<[string, keyof typeof current]> = [
    ['Visitas', 'visits'],
    ['Realizadas', 'completed'],
    ['Pendientes activas', 'pending'],
    ['Canceladas', 'canceled'],
    ['Sin técnico', 'unassigned'],
    ['Clientes atendidos', 'clients'],
  ]
  const rows = labels.map(([label, key]) => {
    const difference = current[key] - previous[key]
    return {
      label,
      current: current[key],
      previous: previous[key],
      change: difference === 0 ? 'Sin cambio' : `${difference > 0 ? '+' : ''}${difference}`,
    }
  })
  const selectedCurrent = periodMetricValue(current, metric)
  const selectedPrevious = periodMetricValue(previous, metric)
  const change = selectedCurrent - selectedPrevious
  const changeLabel = metric === 'completion'
    ? `${change > 0 ? '+' : ''}${change} puntos porcentuales`
    : `${change > 0 ? '+' : ''}${change}`

  return {
    role: 'assistant',
    content: `${metricName(metric)}: ${metric === 'completion' ? `${selectedCurrent}%` : selectedCurrent} en ${currentLabel} frente a ${metric === 'completion' ? `${selectedPrevious}%` : selectedPrevious} en ${previousLabel} (${changeLabel}).`,
    structured: {
      type: 'comparison',
      periodCurrent: currentLabel,
      periodPrevious: previousLabel,
      comparisonRows: rows,
      metrics: [
        { label: `${metricName(metric)} · ${currentLabel}`, value: metric === 'completion' ? `${selectedCurrent}%` : selectedCurrent },
        { label: `${metricName(metric)} · ${previousLabel}`, value: metric === 'completion' ? `${selectedPrevious}%` : selectedPrevious },
        { label: 'Cambio', value: changeLabel },
        { label: 'Cumplimiento · periodo actual', value: `${current.completionRate}%` },
        { label: 'Cumplimiento · referencia', value: `${previous.completionRate}%` },
      ],
    },
  }
}

const formatTrend = (planningContext: unknown, intent: AssistantIntentResult): ChatMessage => {
  const context = planningContext as { visitas?: AgentVisit[]; rango?: { startDateISO?: string; endDateISO?: string } }
  const visits = context.visitas || []
  const start = context.rango?.startDateISO ? new Date(context.rango.startDateISO) : new Date()
  const end = context.rango?.endDateISO ? new Date(context.rango.endDateISO) : new Date(start.getTime() + 86400000)
  const duration = Math.max(86400000, end.getTime() - start.getTime())
  const totalDays = Math.max(1, Math.ceil(duration / 86400000))
  const bucketCount = Math.min(8, Math.max(2, totalDays > 21 ? 8 : totalDays))
  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    const bucketStart = new Date(start.getTime() + duration * index / bucketCount)
    const bucketEnd = new Date(start.getTime() + duration * (index + 1) / bucketCount)
    const bucketVisits = visits.filter((visit) => {
      const date = new Date(String(visit.fecha_visita || ''))
      return !Number.isNaN(date.getTime()) && date >= bucketStart && date < bucketEnd
    })
    return { start: bucketStart, visits: bucketVisits, metrics: getVisitPeriodMetrics(bucketVisits) }
  })
  const values = buckets.map((bucket) => periodMetricValue(bucket.metrics, intent.metric))
  const peakValue = Math.max(0, ...values)
  const maxValue = Math.max(1, peakValue)
  const formatter = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Bogota' })
  const points = buckets.map((bucket, index) => ({
    label: formatter.format(bucket.start),
    value: values[index] || 0,
    ratio: values[index] ? Math.max(8, Math.round((values[index]! / maxValue) * 100)) : 0,
  }))
  const peakIndex = values.indexOf(peakValue)
  const label = metricName(intent.metric)
  const totalValue = intent.metric === 'completion'
    ? getVisitPeriodMetrics(visits).completionRate
    : values.reduce((sum, value) => sum + value, 0)

  return {
    role: 'assistant',
    content: visits.length === 0
      ? `No hubo registros de ${label.toLocaleLowerCase('es-CO')} para ${intent.periodLabel || periodLabel(context.rango, 'el periodo consultado')}.`
      : `Tendencia de ${label.toLocaleLowerCase('es-CO')} para ${intent.periodLabel || periodLabel(context.rango, 'el periodo consultado')}: ${intent.metric === 'completion' ? `${totalValue}% de cumplimiento global` : `${totalValue} en total`}. El tramo con mayor valor fue ${points[peakIndex]?.label || 'el periodo'} con ${intent.metric === 'completion' ? `${peakValue}%` : peakValue}.`,
    structured: {
      type: 'trend',
      subject: label,
      chart: { title: `${label} por tramo`, points },
      metrics: [
        { label: intent.metric === 'completion' ? 'Cumplimiento global' : 'Total del periodo', value: intent.metric === 'completion' ? `${totalValue}%` : totalValue },
        { label: 'Tramos comparados', value: points.length },
      ],
    },
  }
}

const formatConflicts = (conflictContext: unknown): ChatMessage => {
  const context = conflictContext as { conflictos?: Array<Record<string, unknown>> }
  const conflicts = context.conflictos || []
  const cards = conflicts.map((conflict) => {
    const first = (conflict.primera || {}) as Record<string, unknown>
    const second = (conflict.segunda || {}) as Record<string, unknown>
    const labelVisit = (visit: Record<string, unknown>) => {
      const date = dateFromAssistantValue(visit.fecha_visita)
      return `${visit.nombre_cliente || 'Cliente sin dato'} · ${date ? formatAssistantDateTime(date.toISOString()) : 'Fecha sin dato'}`
    }
    return {
      técnicos: Array.isArray(conflict.técnicos) ? conflict.técnicos.join(', ') : 'Sin técnico',
      primera: labelVisit(first),
      segunda: labelVisit(second),
      first,
      second,
    }
  })
  return {
    role: 'assistant',
    content: cards.length ? 'Conflictos de agenda detectados' : 'No se detectaron conflictos de agenda',
    sourceLabel: 'Planeación · cruces horarios',
    resultKind: 'calculation',
    structured: { type: 'conflicts', conflicts: cards },
  }
}

const formatAvailableSlots = (planningContext: unknown, date: string): ChatMessage => {
  const context = planningContext as { visitas?: AgentVisit[]; técnicos?: Array<{ nombreCompleto?: string; zona?: string }> }
  const visits = context.visitas || []
  const technicians = context.técnicos || []
  const operations = settingsStore.workspacePreferences.operations
  const parseMinutes = (value: string, fallback: number) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value || '')
    return match ? Number(match[1]) * 60 + Number(match[2]) : fallback
  }
  const opening = parseMinutes(operations.opensAt, 8 * 60)
  const closing = parseMinutes(operations.closesAt, 17 * 60)
  const duration = Number(operations.durationMinutes) > 0 ? Number(operations.durationMinutes) : 60
  const dayVisits = visits.filter((visit) => {
    const start = dateFromAssistantValue(visit.fecha_visita)
    return start && new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(start) === date && !['Realizada', 'Cancelada'].includes(String(visit.estado_visita))
  })
  const slots: Array<{ date: string; time: string; technician: string; rationale: string }> = []
  for (const technician of technicians) {
    const name = technician.nombreCompleto
    if (!name || (authStore.userZone && technician.zona && authStore.userRole?.startsWith('Coordinador') && technician.zona !== authStore.userZone)) continue
    for (let minute = opening; minute + duration <= closing; minute += 30) {
      const hour = String(Math.floor(minute / 60)).padStart(2, '0')
      const mins = String(minute % 60).padStart(2, '0')
      const start = new Date(`${date}T${hour}:${mins}:00-05:00`)
      const end = new Date(start.getTime() + duration * 60000)
      const free = dayVisits.every((visit) => {
        if (!(visit.fumigadores_asignados || []).includes(name)) return true
        const otherStart = dateFromAssistantValue(visit.fecha_visita)
        if (!otherStart) return true
        const otherEnd = new Date(otherStart.getTime() + (Number(visit.duracion_minutos) || 60) * 60000)
        return start >= otherEnd || otherStart >= end
      })
      if (free) slots.push({ date, time: `${hour}:${mins}`, technician: name, rationale: `Dentro del horario ${operations.opensAt}–${operations.closesAt}; ${duration} min disponibles, sin cruce de agenda y en zona ${technician.zona || 'del técnico'}.` })
      if (slots.length >= 12) break
    }
    if (slots.length >= 12) break
  }
  return {
    role: 'assistant',
    content: slots.length ? `Encontré ${slots.length} franjas posibles para el ${date}. La revisión considera duración configurada, horario de atención, zona del técnico y cruces registrados; no estima traslados.` : `No encontré franjas libres para el ${date} con los técnicos y el horario consultados.`,
    resultKind: slots.length ? 'recommendation' : 'insufficient',
    resultNote: 'La disponibilidad se calcula sobre la agenda consultada. El servidor vuelve a validar los cruces al guardar.',
    structured: { type: 'availability', subject: date, slots },
  }
}

const beginConflictReschedule = (conflict: Record<string, unknown>, side: 'first' | 'second') => {
  const visit = conflict[side]
  if (!visit || typeof visit !== 'object') return
  const data = visit as Record<string, unknown>
  beginReschedule({ ...data, cliente: data.nombre_cliente, estado: data.estado_visita })
}

const reassignConflictTechnician = async (conflict: Record<string, unknown>, side: 'first' | 'second') => {
  const visit = conflict[side]
  if (!visit || typeof visit !== 'object') return
  const data = visit as Record<string, unknown>
  await confirmAssistantVisitAction({ ...data, cliente: data.nombre_cliente, estado: data.estado_visita }, 'reassign')
}

const askForConflictSlots = (conflict: Record<string, unknown>) => {
  const first = conflict.first as Record<string, unknown> | undefined
  const date = dateFromAssistantValue(first?.fecha_visita)
  if (!date) return
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(date)
  askSuggestedQuestion(`Busca horarios disponibles para el ${day} sin cruces de agenda.`)
}

const inferFallbackIntent = (question: string): AssistantIntentResult => {
  const routingQuestion = getRoutingQuestion(question)
  let intent: AssistantIntentName = 'general'
  if (isAssignmentProposalQuestion(routingQuestion)) intent = 'assignment_proposal'
  else if (isUnassignedVisitsQuestion(routingQuestion)) intent = 'unassigned_visits'
  else if (isTechnicianWorkloadQuestion(routingQuestion)) intent = 'technician_workload'
  else if (/conflict|cruce|solapamiento|choque/i.test(routingQuestion)) intent = 'planning_conflicts'
  else if (/servicio|sucursal/i.test(routingQuestion) && /cliente/i.test(routingQuestion)) intent = 'client_services'
  else if (/resumen|ficha unificada/i.test(routingQuestion) && /cliente/i.test(routingQuestion)) intent = 'client_summary'
  else if (/compar| frente a |\bvs\.?\b/i.test(routingQuestion)) intent = 'comparison'
  else if (/tendencia|evoluci[oó]n/i.test(routingQuestion)) intent = 'trend'
  else if (/visitas?/i.test(routingQuestion) && /cliente/i.test(routingQuestion)) intent = 'client_visits'
  else if (/cliente/i.test(routingQuestion)) intent = 'client_profile'
  else if (/técnic|tecnico/i.test(routingQuestion)) intent = 'technician_profile'
  else if (isPlanningQuestion(routingQuestion)) intent = 'planning'
  else if (/cuántos|cuántas|cumplimiento|ingresos|indicadores|dashboard|servicios activos|visitas pendientes/i.test(routingQuestion)) intent = 'dashboard'

  return {
    intent,
    normalizedQuestion: intent === 'trend' && !/hoy|mañana|manana|esta semana|próxima semana|proxima semana|este mes|\d{1,2}\s+de\s+/i.test(routingQuestion)
      ? `${routingQuestion} este mes`
      : routingQuestion,
    entityType: intent === 'technician_profile' || intent === 'technician_workload' ? 'technician' : 'none',
    entityName: '',
    dateStart: null,
    dateEnd: null,
    comparisonStartDate: null,
    comparisonEndDate: null,
    filters: {},
    metric: 'visits',
    periodLabel: intent === 'trend' && !/hoy|mañana|manana|esta semana|próxima semana|proxima semana|este mes|\d{1,2}\s+de\s+/i.test(routingQuestion)
      ? 'Este mes'
      : '',
    needsClarification: intent === 'comparison',
    clarifyingQuestion: intent === 'comparison'
      ? '¿Qué dos periodos quieres comparar? Indica las fechas de inicio y fin de cada uno.'
      : '',
    generalAnswer: '',
  }
}

const sourceLabelForOperationalContext = (context: Record<string, unknown>) => {
  const sources = new Set<string>()
  const entityType = String((context.entidadConsultada as { tipo?: string } | null)?.tipo || '').toLocaleLowerCase('es-CO')
  if (/cliente|servicio|sucursal/.test(entityType)) sources.add('Clientes y servicios')
  if (/técnico|tecnico/.test(entityType)) sources.add('Técnicos')
  if (/visitas|agenda/.test(entityType) || context.agendaConsultada || context.conflictosAgenda) sources.add('Planeación')
  if (context.visitasSinTecnico || context.cargaTecnicos || context.propuestaAsignacion) sources.add('Planeación')
  if (context.indicadores || context.visitasPendientes || context.agendaDeHoy) sources.add('Indicadores')
  return `Gemini · ${sources.size ? [...sources].join(' + ') : 'orientación general SISFUMI'}`
}

const getQuotedRequestValue = (content: string, field: 'motivo' | 'resultado|nota') => {
  const expression = field === 'motivo'
    ? /\bmotivo(?:\s+de(?:\s+cancelaci[oó]n)?)?\s*(?:es|:)?\s*["“']([^"”']+)["”']/i
    : /\b(?:resultado|nota)\s*(?:com[uú]n)?\s*(?:es|:)?\s*["“']([^"”']+)["”']/i
  return content.match(expression)?.[1]?.trim() || ''
}

const toggleAssistantBatchVisit = (visitId: string) => {
  if (!assistantBatchDraft.value) return
  assistantBatchDraft.value.items = assistantBatchDraft.value.items.map((item) =>
    item.visitId === visitId ? { ...item, selected: !item.selected } : item,
  )
  assistantBatchPreview.value = null
  assistantBatchError.value = ''
}

const closeAssistantBatchDialog = () => {
  if (isAssistantBatchPreparing.value || isAssistantBatchConfirming.value) return
  showAssistantBatchDialog.value = false
  assistantBatchDraft.value = null
  assistantBatchPreview.value = null
  assistantBatchError.value = ''
}

const handleConversationalBatchCommand = async (content: string) => {
  const capabilityQuestion = /\b(necesito que pueda|quiero que pueda|en otras ocasiones|el chat puede|el asistente puede|se puede)\b/i.test(content)
  if (capabilityQuestion) return false
  const cancelRequested = /\b(cancel(?:a|ar|en|enme)|anul(?:a|ar|en))\b.{0,100}\bvisitas?\b/i.test(content) ||
    /\bvisitas?\b.{0,100}\b(cancelar|cancelalas|anular)\b/i.test(content)
  const completeRequested = /\b(marc(?:a|ar|ada)|cerr(?:a|ar)|complet(?:a|ar))\b.{0,120}\b(realizad[ao]s?|completad[ao]s?|cerrad[ao]s?|visitas?)\b/i.test(content) ||
    /\bvisitas?\b.{0,100}\b(realizadas?|completadas?|cerradas?)\b/i.test(content)
  if (!cancelRequested && !completeRequested) return false

  const action: AssistantBatchAction['action'] = cancelRequested ? 'cancel' : 'complete'
  if (!canEditPlanning.value) {
    await appendAssistantMessage({ role: 'assistant', content: 'Tu perfil no tiene permiso para aplicar cambios en Planeación. Puedo consultar las visitas, pero no cancelarlas ni cerrarlas.', sourceLabel: 'Planeación · permisos', resultKind: 'insufficient' })
    return true
  }

  const range = getPlanningDateRange(content)
  if (!range) {
    await appendAssistantMessage({ role: 'assistant', content: '¿De qué periodo quieres procesar las visitas? Indica un mes y año, una fecha o un periodo como “esta semana”.', sourceLabel: 'Planeación · falta periodo', resultKind: 'insufficient' })
    return true
  }

  isLoading.value = true
  loadingStatus.value = 'Buscando las visitas del periodo solicitado…'
  try {
    const planning = await getPlanningContext(content, range)
    const allVisits = (planning?.visitas || []) as AgentVisit[]
    const isAssigned = (visit: AgentVisit) => Array.isArray(visit.fumigadores_asignados) && visit.fumigadores_asignados.some((name) => typeof name === 'string' && name.trim())
    const onlyUnassigned = action === 'cancel' && /sin asignar|sin t[eé]cnico/i.test(content)
    const onlyAssigned = action === 'complete' && /asignad[oa]s?|con t[eé]cnico/i.test(content)
    const selectedVisits = allVisits.filter((visit) =>
      visit.id && visit.estado_visita === 'Programada' &&
      (!onlyUnassigned || !isAssigned(visit)) &&
      (!onlyAssigned || isAssigned(visit)),
    )

    if (!selectedVisits.length) {
      await appendAssistantMessage({ role: 'assistant', content: `No encontré visitas programadas${onlyUnassigned ? ' sin técnico asignado' : onlyAssigned ? ' con técnico asignado' : ''} en el periodo solicitado. No se modificó ningún registro.`, sourceLabel: 'Planeación · sin coincidencias', resultKind: 'insufficient' })
      return true
    }
    if (selectedVisits.length > 50) {
      await appendAssistantMessage({ role: 'assistant', content: `Encontré ${selectedVisits.length} visitas, más del máximo de 50 que puedo revisar en una sola operación. Acota el periodo o elige un subconjunto. No se modificó ningún registro.`, sourceLabel: 'Planeación · límite de operación', resultKind: 'insufficient' })
      return true
    }

    const start = new Date(range.startDateISO)
    const lastDay = new Date(range.endDateISO)
    lastDay.setUTCDate(lastDay.getUTCDate() - 1)
    const dateLabel = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeZone: 'America/Bogota' })
    const periodLabel = `${dateLabel.format(start)} – ${dateLabel.format(lastDay)}`
    assistantBatchDraft.value = {
      action,
      periodLabel,
      items: selectedVisits.map((visit) => {
        const visitDate = dateFromAssistantValue(visit.fecha_visita)
        const technicians = Array.isArray(visit.fumigadores_asignados) ? visit.fumigadores_asignados.filter((name): name is string => typeof name === 'string') : []
        return {
          visitId: visit.id!,
          client: visit.nombre_cliente || visit.clientName || 'Cliente sin dato',
          expectedDateTime: visitDate?.toISOString() || '',
          expectedStatus: visit.estado_visita || 'Programada',
          expectedTechnicians: technicians,
          dateLabel: visitDate ? formatAssistantDateTime(visitDate.toISOString()) : 'Fecha sin dato',
          technicians,
          selected: true,
        }
      }),
    }
    assistantBatchReason.value = action === 'cancel' ? getQuotedRequestValue(content, 'motivo') : ''
    assistantBatchNote.value = action === 'complete' ? getQuotedRequestValue(content, 'resultado|nota') : ''
    assistantBatchPreview.value = null
    assistantBatchError.value = ''
    showAssistantBatchDialog.value = true
    await appendAssistantMessage({
      role: 'assistant',
      content: `Encontré ${selectedVisits.length} visita(s) programada(s) entre ${periodLabel}. Revisa la selección${action === 'cancel' ? ' y el motivo de cancelación' : ' y el resultado del cierre'}; nada se guardará hasta que confirmes.`,
      sourceLabel: action === 'cancel' ? 'Planeación · borrador de cancelación' : 'Planeación · borrador de cierre',
      resultKind: 'recommendation',
    })
  } catch (requestError) {
    await appendAssistantMessage({ role: 'assistant', content: requestError instanceof Error ? requestError.message : 'No se pudieron consultar las visitas del periodo.', sourceLabel: 'Planeación · consulta fallida', resultKind: 'insufficient' })
  } finally {
    isLoading.value = false
    await scrollToBottom()
  }
  return true
}

const prepareAssistantBatchPreview = async () => {
  const draft = assistantBatchDraft.value
  if (!draft || isAssistantBatchPreparing.value) return
  const selected = draft.items.filter((item) => item.selected)
  if (!selected.length) {
    assistantBatchError.value = 'Selecciona al menos una visita.'
    return
  }
  if (draft.action === 'cancel' && !assistantBatchReason.value.trim()) {
    assistantBatchError.value = 'Escribe el motivo que se guardará con cada cancelación.'
    return
  }
  if (draft.action === 'complete' && !assistantBatchNote.value.trim()) {
    assistantBatchError.value = 'Escribe el resultado que se registrará en cada cierre.'
    return
  }
  isAssistantBatchPreparing.value = true
  assistantBatchError.value = ''
  try {
    const items = selected.map((item) => ({
      visitId: item.visitId,
      expectedDateTime: item.expectedDateTime,
      expectedStatus: item.expectedStatus,
      expectedTechnicians: item.expectedTechnicians,
      ...(draft.action === 'complete' ? { note: assistantBatchNote.value.trim() } : {}),
    }))
    const callable = httpsCallable(functions, draft.action === 'cancel' ? 'confirmAssistantBatchCancel' : 'confirmAssistantBatchComplete')
    const payload = draft.action === 'cancel'
      ? { preview: true, reason: assistantBatchReason.value.trim(), items }
      : { preview: true, items }
    const result = await callable(payload) as { data?: { changes?: AssistantBatchPreviewItem[] } }
    assistantBatchPreview.value = (result.data?.changes || []).map((change) => ({
      ...change,
      date: change.date || selected.find((item) => item.visitId === change.visitId)?.expectedDateTime,
    }))
    if (!assistantBatchPreview.value.length) throw new Error('El servidor no devolvió una vista previa; no se realizó ningún cambio.')
  } catch (requestError) {
    assistantBatchPreview.value = null
    assistantBatchError.value = requestError instanceof Error ? requestError.message : 'No se pudo validar la operación.'
  } finally { isAssistantBatchPreparing.value = false }
}

const confirmAssistantBatchOperation = async () => {
  const draft = assistantBatchDraft.value
  const preview = assistantBatchPreview.value
  if (!draft || !preview?.length || isAssistantBatchConfirming.value) return
  isAssistantBatchConfirming.value = true
  assistantBatchError.value = ''
  try {
    const selected = draft.items.filter((item) => item.selected)
    const items = selected.map((item) => ({
      visitId: item.visitId,
      expectedDateTime: item.expectedDateTime,
      expectedStatus: item.expectedStatus,
      expectedTechnicians: item.expectedTechnicians,
      ...(draft.action === 'complete' ? { note: assistantBatchNote.value.trim() } : {}),
    }))
    const callable = httpsCallable(functions, draft.action === 'cancel' ? 'confirmAssistantBatchCancel' : 'confirmAssistantBatchComplete')
    const payload = draft.action === 'cancel'
      ? { reason: assistantBatchReason.value.trim(), items }
      : { items }
    const result = await callable(payload) as { data?: {
      message?: string
      changes?: Array<{
        calendarSync?: string
        calendarEventTitle?: string
        calendarEventId?: string | null
        date?: string
      }>
    } }
    showAssistantBatchDialog.value = false
    assistantBatchDraft.value = null
    assistantBatchPreview.value = null
    const calendarReviewFacts = draft.action === 'cancel'
      ? (result.data?.changes || []).filter((change) => change.calendarSync === 'requiere revisión').map((change) => {
        const date = change.date ? formatAssistantDateTime(change.date) : 'fecha sin dato'
        const title = change.calendarEventTitle || 'Evento SISFUMI sin título'
        return `${title} · ${date}${change.calendarEventId ? ` · ID ${change.calendarEventId}` : ''}`
      })
      : []
    const confirmation = result.data?.message || (draft.action === 'cancel' ? 'Cancelación confirmada.' : 'Cierre confirmado.')
    const confirmationWithCalendarDetails = calendarReviewFacts.length &&
      !calendarReviewFacts.every((fact) => confirmation.includes(fact.split(' · ID ')[0] || fact))
      ? `${confirmation}\nEventos de Google Calendar que requieren revisión: ${calendarReviewFacts.join('; ')}`
      : confirmation
    await appendAssistantMessage({
      role: 'assistant',
      content: confirmationWithCalendarDetails,
      sourceLabel: draft.action === 'cancel' ? 'Planeación · cancelación confirmada' : 'Planeación · cierre confirmado',
      resultKind: 'fact',
      ...(calendarReviewFacts.length ? { conversationMemory: { facts: calendarReviewFacts } } : {}),
    })
  } catch (requestError) {
    assistantBatchPreview.value = null
    assistantBatchError.value = requestError instanceof Error ? requestError.message : 'No se pudo confirmar el cambio. Actualiza las visitas y prepara una nueva vista previa.'
  } finally { isAssistantBatchConfirming.value = false }
}

const answerCalendarEventFollowUp = async (question: string) => {
  const asksForCalendarEvent = /\b(google\s+calendar|calendar|evento)\b/i.test(question) &&
    /\b(cu[aá]l|qu[eé]|a\s+qu[eé]|cu[aá]les|identific|refer|t[ií]tulo|fecha|id)\b/i.test(question)
  if (!asksForCalendarEvent) return false

  const previousCancellation = [...messages.value.slice(0, -1)].reverse().find((message) =>
    message.role === 'assistant' && message.sourceLabel?.includes('cancelación confirmada'),
  )
  if (!previousCancellation) return false

  const details = previousCancellation.conversationMemory?.facts?.filter(Boolean) || []
  const serverDetails = previousCancellation.content.match(/requieren revisión:\s*([\s\S]*?)(?:\nVisitas canceladas:|$)/i)?.[1]?.trim()
  const answer = details.length
    ? `En la cancelación anterior, el evento que quedó pendiente de revisión es: ${details.join('; ')}. La visita sí quedó cancelada en SISFUMI; lo pendiente es revisar la sincronización de ese evento en Google Calendar.`
    : serverDetails
      ? `La confirmación anterior identificó este evento pendiente de revisión: ${serverDetails}. La visita sí quedó cancelada en SISFUMI; lo pendiente es revisar su sincronización en Google Calendar.`
      : `La confirmación anterior informó que ${previousCancellation.content.match(/\d+ evento\(s\) de Google Calendar requieren revisión/i)?.[0] || 'un evento de Google Calendar requiere revisión'}, pero no guardó su título ni su ID. La visita sí quedó cancelada en SISFUMI; no puedo identificar ese evento con la información que quedó en esta conversación.`

  await appendAssistantMessage({
    role: 'assistant',
    content: answer,
    sourceLabel: 'Planeación · detalle de cancelación anterior',
    resultKind: details.length || serverDetails ? 'fact' : 'partial',
  })
  return true
}

const sendMessage = async () => {
  const content = input.value.trim()
  if (!content || isLoading.value) return

  error.value = ''
  input.value = ''
  const conversationHistory = getRecentConversation()
  const conversationSummary = getConversationSummary()
  const routingQuestion = getRoutingQuestion(content)
  messages.value.push({ role: 'user', content })
  await saveConversationHistory()
  await scrollToBottom()
  if (await answerCalendarEventFollowUp(content)) return
  if (await handleConversationalBatchCommand(content)) return
  if (/\b(crear|registrar|agregar)\b.{0,35}\b(cliente|sede|sucursal)\b/i.test(content) && authStore.canAccess('clientes', 'create')) {
    await appendAssistantMessage({ role: 'assistant', content: 'Completa los datos del cliente y sus sedes. El formulario valida campos obligatorios y el NIT duplicado antes de guardar.', sourceLabel: 'Clientes · nuevo registro', resultKind: 'guidance' })
    await openAssistantClientEditor()
    return
  }
  if (/\b(plantillas? de notas|plantillas? de visita|administrar plantillas)\b/i.test(content)) {
    await openAssistantTemplateManager()
    return
  }
  if (/\b(crear|programar|agendar|reservar)\b.{0,50}\b(visita|servicio)\b/i.test(content)) {
    await appendAssistantMessage({ role: 'assistant', content: 'Abro el formulario de Planeación para completar cliente, sede, servicio, horario, técnico y nota. El formulario revisará los datos antes de guardar.', sourceLabel: 'Planeación · nueva visita', resultKind: 'guidance' })
    await openAssistantCreateVisit()
    return
  }
  isLoading.value = true
  loadingStatus.value = 'Preparando la respuesta...'
  try {
    loadingStatus.value = 'Entendiendo tu pregunta...'
    let intent: AssistantIntentResult
    try {
      const classifyIntent = httpsCallable(functions, 'classifyAssistantIntent')
      const classified = await classifyIntent({ message: content, history: conversationHistory, conversationSummary }) as { data?: AssistantIntentResult }
      if (!classified.data || !classified.data.intent) throw new Error('Clasificación incompleta')
      intent = classified.data
    } catch (classificationError) {
      console.warn('No se pudo clasificar semánticamente la consulta; se usará la detección local.', classificationError)
      intent = inferFallbackIntent(content)
    }

    // En un seguimiento sobre el mismo conjunto de visitas, conserva el mes
    // explícito consultado antes. La frase “esta semana” no debe cambiar octubre
    // por la semana actual si el usuario pregunta por técnicos para esas visitas.
    const asksTechniciansForUnassigned = /\b(disponible|disponibilidad|técnic[oa]s?|tecnic[oa]s?)\b/i.test(content) && /\bsin asignar\b/i.test(content)
    const previousUnassignedMonthQuery = asksTechniciansForUnassigned
      ? [...messages.value.slice(0, -1)].reverse().find((message) =>
        message.role === 'user' && isUnassignedVisitsQuestion(message.content) &&
        /\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i.test(message.content),
      )
      : undefined
    if (previousUnassignedMonthQuery) {
      const inheritedRange = getPlanningDateRange(previousUnassignedMonthQuery.content)
      if (inheritedRange) {
        const rangeEnd = new Date(inheritedRange.endDateISO)
        rangeEnd.setUTCDate(rangeEnd.getUTCDate() - 1)
        intent.intent = 'assignment_proposal'
        intent.dateStart = toBogotaISODate(new Date(inheritedRange.startDateISO))
        intent.dateEnd = toBogotaISODate(rangeEnd)
        intent.normalizedQuestion = `${content} (mantén el periodo de ${intent.dateStart} a ${intent.dateEnd} de la consulta anterior)`
      }
    }

    let normalizedQuestion = intent.normalizedQuestion?.trim() || routingQuestion
    const refersToPriorEntity = /\b(esa sede|ese cliente|ese servicio|esa visita|su visita|sus visitas|all[ií]|lo mismo|la misma)\b/i.test(content)
    const priorClientMessage = [...messages.value.slice(0, -1)].reverse().find((message) =>
      message.role === 'assistant' && message.structured?.type === 'client' && message.structured.subject,
    )
    if (refersToPriorEntity && !intent.entityName && priorClientMessage?.structured?.subject) {
      intent.entityType = 'client'
      intent.entityName = priorClientMessage.structured.subject
      if (!/cliente/i.test(normalizedQuestion)) normalizedQuestion = `${normalizedQuestion} del cliente ${intent.entityName}`
    }
    const entityLabel = intent.entityType === 'client'
      ? 'cliente'
      : intent.entityType === 'technician'
        ? 'técnico'
        : intent.entityType === 'branch'
          ? 'sucursal'
          : ''
    const effectiveQuestion = intent.entityName && entityLabel &&
      !normalizedQuestion.toLocaleLowerCase('es-CO').includes(intent.entityName.toLocaleLowerCase('es-CO'))
      ? `${normalizedQuestion} ${entityLabel} ${intent.entityName}`
      : normalizedQuestion
    if (intent.needsClarification) {
      await appendAssistantMessage({
        role: 'assistant',
        content: intent.clarifyingQuestion || '¿Me das un poco más de detalle para consultar la información correcta?',
        sourceLabel: 'SISFUMI · aclaración',
        resultKind: 'insufficient',
      })
      return
    }

    if (['client_services', 'client_visits', 'client_profile', 'client_summary'].includes(intent.intent) && !intent.entityName) {
      await appendAssistantMessage({
        role: 'assistant',
        content: '¿De qué cliente quieres consultar la información? Puedes escribir su nombre completo o una parte distintiva del nombre.',
        sourceLabel: 'SISFUMI · aclaración',
        resultKind: 'insufficient',
      })
      return
    }

    if (intent.intent === 'general' && intent.generalAnswer?.trim()) {
      await appendAssistantMessage({
        role: 'assistant',
        content: intent.generalAnswer.trim(),
        sourceLabel: 'Orientación general · Gemini',
        resultKind: 'guidance',
      })
      return
    }

    const operationalContext: Record<string, unknown> = intent.intent === 'general'
      ? {
        alcance: { rol: authStore.userRole || 'Sin rol', zona: authStore.userZone || 'Sin zona' },
        nota: 'No se consultaron datos operativos para esta conversación.',
      }
      : await getOperationalContext(effectiveQuestion, intent)
    const entityContext = operationalContext.entidadConsultada as
      | {
        tipo?: string
        encontrado?: boolean
        termino?: string
        cliente?: { nombre?: string }
        serviciosPorSucursal?: Record<string, Array<{ tipo?: string; frecuencia?: string; estado?: string }>>
      }
      | null

    if (/\b(disponible|disponibilidad|huecos?|franjas?|horarios?|reservar)\b/i.test(effectiveQuestion) && operationalContext.agendaConsultada && !operationalContext.propuestaAsignacion) {
      await appendAssistantMessage(formatAvailableSlots(operationalContext.agendaConsultada, intent.dateStart || getBogotaDateISO()))
      return
    }

    if (operationalContext.propuestaAsignacion) {
      await appendAssistantMessage(formatAssignmentProposal(operationalContext.propuestaAsignacion))
      return
    }

    if (operationalContext.visitasSinTecnico) {
      await appendAssistantMessage(formatUnassignedVisits(operationalContext.visitasSinTecnico))
      return
    }

    if (operationalContext.cargaTecnicos) {
      await appendAssistantMessage(formatWorkload(operationalContext.cargaTecnicos))
      return
    }

    if (intent.intent === 'client_summary' || (intent.intent === 'client_profile' && intent.entityName)) {
      if (entityContext?.tipo !== 'cliente' || entityContext.encontrado === false) {
        await appendAssistantMessage({
          role: 'assistant',
          content: `No encontré un cliente que coincida con ${entityContext?.termino || intent.entityName || 'la búsqueda'}. Revisa el nombre e inténtalo de nuevo.`,
          sourceLabel: 'Clientes · búsqueda autorizada',
          resultKind: 'insufficient',
          resultNote: 'No hay una ficha de cliente coincidente en los datos autorizados para tu perfil.',
        })
      } else {
        await appendAssistantMessage(formatClientSummary(entityContext))
      }
      return
    }

    if (intent.intent === 'comparison') {
      const currentRange = getBogotaDateRange(intent.dateStart, intent.dateEnd)
      const comparisonRange = getBogotaDateRange(intent.comparisonStartDate, intent.comparisonEndDate)
      if (!currentRange || !comparisonRange || !operationalContext.agendaConsultada) {
        throw new Error('No pude resolver los dos periodos para comparar. Indica fechas de inicio y fin para cada periodo.')
      }
      loadingStatus.value = 'Consultando el periodo de referencia...'
      const previousContext = await getPlanningContext(
        effectiveQuestion,
        comparisonRange,
        intent.filters,
      )
      const currentLabel = intent.periodLabel || periodLabel(currentRange, 'periodo actual')
      const previousLabel = periodLabel(comparisonRange, 'periodo de referencia')
      await appendAssistantMessage(formatPeriodComparison(
        operationalContext.agendaConsultada,
        previousContext,
        currentLabel,
        previousLabel,
        intent.metric,
      ))
      return
    }

    if (intent.intent === 'trend') {
      if (!operationalContext.agendaConsultada) {
        throw new Error('No pude resolver el periodo para la tendencia. Indica las fechas que quieres consultar.')
      }
      await appendAssistantMessage(formatTrend(operationalContext.agendaConsultada, intent))
      return
    }

    if (intent.dateStart && operationalContext.agendaConsultada &&
      ['planning', 'dashboard', 'client_visits'].includes(intent.intent)) {
      await appendAssistantMessage(formatPlanning(
        operationalContext.agendaConsultada,
        effectiveQuestion,
        intent.entityName,
        intent.entityType,
      ))
      return
    }

    if (entityContext?.tipo === 'servicios por sucursal') {
      const serviceAnswer = formatServicesByBranch(entityContext)
      await appendAssistantMessage(serviceAnswer)
      return
    }

    if (entityContext?.tipo === 'visitas de cliente' || entityContext?.tipo === 'visitas de técnico') {
      await appendAssistantMessage(formatVisits(entityContext))
      return
    }

    if (operationalContext.conflictosAgenda) {
      await appendAssistantMessage(formatConflicts(operationalContext.conflictosAgenda))
      return
    }

    if (operationalContext.agendaConsultada) {
      await appendAssistantMessage(formatPlanning(
        operationalContext.agendaConsultada,
        effectiveQuestion,
        intent.entityName,
        intent.entityType,
      ))
      return
    }

    if (intent.intent === 'dashboard' || /cuántos clientes|cuántas visitas|cumplimiento|ingresos|indicadores|dashboard|servicios activos|visitas pendientes/i.test(effectiveQuestion)) {
      await appendAssistantMessage(formatDashboard(operationalContext, effectiveQuestion))
      return
    }

    loadingStatus.value = 'Gemini está generando la respuesta...'
    const assistantChat = httpsCallable(functions, 'assistantChat')
    const response = await assistantChat({
      message: effectiveQuestion,
      context: operationalContext,
      history: conversationHistory.filter((message) => message.role !== 'system'),
      conversationSummary,
    }) as { data?: { answer?: string; evidenceStatus?: 'supported' | 'partial' | 'insufficient' } }
    const answer = response.data?.answer?.trim()
    if (!answer) throw new Error('Gemini no devolvió una respuesta.')

    const evidenceStatus = response.data?.evidenceStatus
    await appendAssistantMessage({
      role: 'assistant',
      content: answer,
      sourceLabel: sourceLabelForOperationalContext(operationalContext),
      resultKind: evidenceStatus === 'insufficient'
        ? 'insufficient'
        : evidenceStatus === 'partial'
          ? 'partial'
          : 'mixed',
      resultNote: evidenceStatus === 'insufficient'
        ? 'La respuesta no encontró datos autorizados suficientes para resolver la consulta.'
        : evidenceStatus === 'partial'
          ? 'La respuesta cubre únicamente la parte sustentada por el contexto consultado.'
          : undefined,
    })

  } catch (requestError) {
    console.error('Error conectando con Gemini:', requestError)
    error.value = requestError instanceof Error
      ? requestError.message
      : 'No se pudo conectar con el asistente en la nube. Inténtalo de nuevo más tarde.'
  } finally {
    isLoading.value = false
    await scrollToBottom()
  }
}
</script>

<template>
  <section class="assistant-workspace relative flex h-[min(760px,calc(100dvh-7rem))] min-h-[560px] flex-1 overflow-hidden rounded-xl border border-[var(--shell-border)] bg-[var(--shell-surface)] shadow-sm" :data-theme="theme">
    <div v-if="isHistoryOpen" class="assistant-mobile-scrim lg:hidden" @click="isHistoryOpen = false"></div>
    <aside class="assistant-history flex w-[17rem] shrink-0 flex-col border-r border-[var(--shell-border)] bg-[var(--shell-input)]"
      :class="{ 'assistant-history-open': isHistoryOpen }" aria-label="Historial de conversaciones">
      <div class="border-b border-[var(--shell-border)] p-4">
        <div class="flex items-center justify-between gap-2">
          <div>
            <p class="text-sm font-bold text-[var(--shell-text)]">Tus conversaciones</p>
            <p class="mt-1 text-xs text-[var(--shell-muted)]">Asistente SISFUMI</p>
          </div>
          <button type="button" class="assistant-icon-button lg:hidden" aria-label="Cerrar historial" @click="isHistoryOpen = false">
            <i class="fas fa-times"></i>
          </button>
        </div>
        <button type="button" class="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#b8000b] px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-[#d60000] disabled:opacity-50"
          :disabled="isLoading" @click="startNewConversation">
          <i class="fas fa-plus"></i> Nueva conversación
        </button>
        <label class="assistant-search mt-3 flex items-center gap-2 rounded-lg border border-[var(--shell-border)] bg-[var(--shell-surface)] px-3 py-2">
          <i class="fas fa-search text-xs text-[var(--shell-muted)]"></i>
          <input v-model="conversationSearch" class="min-w-0 flex-1 bg-transparent text-sm text-[var(--shell-text)] outline-none placeholder:text-[var(--shell-muted)]" placeholder="Buscar conversaciones" aria-label="Buscar conversaciones" />
        </label>
        <div class="mt-3 flex rounded-lg bg-[var(--shell-surface)] p-1 text-xs">
          <button type="button" class="flex-1 rounded-md px-2 py-1.5 font-medium transition" :class="conversationFilter === 'active' ? 'bg-[var(--shell-input)] text-[var(--shell-text)] shadow-sm' : 'text-[var(--shell-muted)]'" @click="conversationFilter = 'active'">Recientes</button>
          <button type="button" class="flex-1 rounded-md px-2 py-1.5 font-medium transition" :class="conversationFilter === 'archived' ? 'bg-[var(--shell-input)] text-[var(--shell-text)] shadow-sm' : 'text-[var(--shell-muted)]'" @click="conversationFilter = 'archived'">Archivados</button>
        </div>
      </div>

      <div class="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        <p v-if="visibleConversations.length === 0" class="px-3 py-8 text-center text-xs text-[var(--shell-muted)]">{{ conversationSearch ? 'No hay coincidencias.' : 'Aún no hay conversaciones aquí.' }}</p>
        <article v-for="conversation in visibleConversations" :key="conversation.id" class="assistant-conversation-item group rounded-lg border border-transparent transition"
          :class="conversation.id === activeConversationId ? 'assistant-conversation-active' : 'hover:bg-[var(--shell-surface)]'">
          <button type="button" class="block w-full min-w-0 px-3 pb-1 pt-2.5 text-left" :aria-current="conversation.id === activeConversationId ? 'page' : undefined" @click="selectConversation(conversation.id)">
            <span class="flex items-center gap-1.5 truncate text-sm font-semibold text-[var(--shell-text)]">
              <i v-if="conversation.pinned" class="fas fa-thumbtack rotate-45 text-[10px] text-[#b8000b]"></i>
              {{ conversation.title }}
            </span>
            <span class="mt-1 block truncate text-xs text-[var(--shell-muted)]">{{ conversation.messages.find((message) => message.role === 'user')?.content || 'Nueva conversación' }}</span>
            <span class="mt-1.5 block text-[10px] text-[var(--shell-muted)]">{{ formatConversationDate(conversation.updatedAt) }}</span>
          </button>
          <div class="flex justify-end gap-1 px-2 pb-1.5 opacity-70 transition group-hover:opacity-100">
            <button type="button" class="assistant-item-action" :title="conversation.pinned ? 'Quitar de fijados' : 'Fijar conversación'" :aria-label="conversation.pinned ? 'Quitar de fijados' : 'Fijar conversación'" @click="toggleConversationPinned(conversation)"><i class="fas fa-thumbtack"></i></button>
            <button type="button" class="assistant-item-action" :title="conversationFilter === 'archived' ? 'Desarchivar' : 'Archivar'" :aria-label="conversationFilter === 'archived' ? 'Desarchivar conversación' : 'Archivar conversación'" @click="toggleConversationArchived(conversation)"><i class="fas" :class="conversationFilter === 'archived' ? 'fa-box-open' : 'fa-box-archive'"></i></button>
            <button type="button" class="assistant-item-action" title="Renombrar" aria-label="Renombrar conversación" @click="renameConversation(conversation)"><i class="fas fa-pen"></i></button>
            <button type="button" class="assistant-item-action assistant-delete-action" title="Eliminar" aria-label="Eliminar conversación" @click="deleteConversation(conversation)"><i class="fas fa-trash"></i></button>
          </div>
        </article>
      </div>
      <div class="border-t border-[var(--shell-border)] px-4 py-3 text-[11px] text-[var(--shell-muted)]">Gemini · respuestas basadas en datos autorizados</div>
    </aside>

    <main class="assistant-chat flex min-w-0 flex-1 flex-col bg-[var(--shell-canvas)]">
      <header class="flex min-h-[4.25rem] items-center justify-between gap-3 border-b border-[var(--shell-border)] bg-[var(--shell-surface)] px-4 py-3 sm:px-6">
        <div class="flex min-w-0 items-center gap-3">
          <button type="button" class="assistant-icon-button" aria-label="Abrir historial" @click="isHistoryOpen = true"><i class="fas fa-bars"></i></button>
          <div class="min-w-0">
            <p class="truncate text-base font-bold text-[var(--shell-text)]">{{ activeConversation?.title || 'Asistente SISFUMI' }}</p>
            <p class="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--shell-muted)]"><span class="assistant-status-dot"></span> Gemini en la nube · {{ authStore.userZone || 'Zona autorizada' }}</p>
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <button type="button" class="assistant-toolbar-button hidden sm:inline-flex" title="Copiar conversación" aria-label="Copiar conversación" @click="copyConversation"><i class="far fa-copy"></i><span class="hidden md:inline">Copiar</span></button>
          <button type="button" class="assistant-toolbar-button hidden sm:inline-flex" title="Exportar conversación" aria-label="Exportar conversación" @click="exportConversation"><i class="fas fa-download"></i></button>
          <button type="button" class="assistant-toolbar-button" title="Nueva conversación" aria-label="Nueva conversación" :disabled="isLoading" @click="startNewConversation"><i class="fas fa-plus"></i><span class="hidden md:inline">Nueva</span></button>
        </div>
      </header>

      <div ref="messagesContainer" class="assistant-messages flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-8 sm:py-7">
        <div v-if="messages.length === 1 && messages[0]?.role === 'assistant'" class="assistant-welcome mx-auto flex max-w-2xl flex-col items-center px-3 py-8 text-center sm:py-14">
          <div class="grid size-12 place-items-center rounded-2xl bg-red-700 text-lg text-white shadow-sm"><i class="fas fa-sparkles"></i></div>
          <h1 class="mt-5 text-2xl font-bold tracking-tight text-[var(--shell-text)] sm:text-3xl">¿Qué necesitas resolver?</h1>
          <p class="mt-2 max-w-lg text-sm leading-6 text-[var(--shell-muted)]">Consulta la operación, encuentra horarios y prepara cambios en Planeación. El asistente muestra cada propuesta y pide confirmación antes de guardar.</p>
          <div class="mt-6 grid w-full gap-2 sm:grid-cols-2">
            <button type="button" class="assistant-suggestion" @click="askSuggestedQuestion('¿Qué visitas tengo hoy?')"><i class="fas fa-calendar-day text-[#b8000b]"></i><span>¿Qué visitas hay hoy?</span></button>
            <button type="button" class="assistant-suggestion" @click="askSuggestedQuestion('¿Qué visitas siguen sin técnico esta semana?')"><i class="fas fa-user-clock text-[#b8000b]"></i><span>Visitas sin técnico esta semana</span></button>
            <button type="button" class="assistant-suggestion" @click="askSuggestedQuestion('¿Cómo está la carga de los técnicos esta semana?')"><i class="fas fa-people-group text-[#b8000b]"></i><span>Carga de los técnicos</span></button>
            <button type="button" class="assistant-suggestion" @click="askSuggestedQuestion('¿Qué servicios tiene un cliente?')"><i class="fas fa-bug text-[#b8000b]"></i><span>Servicios de un cliente</span></button>
            <button type="button" class="assistant-suggestion" @click="openAssistantCreateVisit()"><i class="fas fa-calendar-plus text-[#b8000b]"></i><span>Crear una visita</span></button>
          </div>
        </div>
      <div v-for="(message, index) in messages" :key="`${message.role}-${index}`"
        class="assistant-message max-w-[min(94%,58rem)] rounded-xl border px-4 py-3 text-sm whitespace-pre-wrap shadow-sm sm:px-5 sm:py-4"
        :class="message.role === 'user' ? 'assistant-user ml-auto border-red-700 bg-red-700 text-white' : 'mr-auto bg-[var(--shell-surface)] text-[var(--shell-text)]'">
        <template v-if="message.structured?.type === 'client'">
          <p class="mb-3 font-semibold text-white">Ficha del cliente · {{ message.structured.subject }}</p>
          <a v-if="message.structured.entityId" :href="`/dashboard/clientes?clientIdToOpen=${encodeURIComponent(message.structured.entityId)}`"
            class="mb-3 inline-flex rounded border border-white/15 px-3 py-1.5 text-xs text-gray-200 hover:bg-white/10">Abrir ficha en Clientes</a>
          <button v-if="message.structured.entityId && authStore.canAccess('clientes', 'edit')" type="button" class="mb-3 ml-2 inline-flex rounded border border-red-500/40 px-3 py-1.5 text-xs text-red-200 hover:bg-red-500/10" @click="openAssistantClientEditor(message.structured.entityId)">Actualizar cliente o sedes</button>
          <div class="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <article v-for="metric in message.structured.metrics" :key="metric.label"
              class="rounded-md border border-white/10 bg-black/20 p-2">
              <p class="text-[10px] uppercase tracking-wide text-gray-500">{{ metric.label }}</p>
              <p class="mt-1 text-sm font-semibold text-white">{{ metric.value }}</p>
            </article>
          </div>
          <section v-for="section in message.structured.sections" :key="section.title" class="mb-3 last:mb-0">
            <h4 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">{{ section.title }}</h4>
            <p v-if="section.items.length === 0" class="text-xs text-gray-500">No hay registros.</p>
            <article v-for="(item, itemIndex) in section.items" :key="`${section.title}-${itemIndex}`"
              class="mb-2 rounded-md border border-white/10 bg-black/20 p-2 last:mb-0">
              <p class="font-medium text-gray-100">{{ item.primary || 'Registro sin dato' }}</p>
              <p v-if="item.secondary" class="mt-1 text-xs text-gray-400">{{ item.secondary }}</p>
              <p v-if="item.tertiary" class="mt-1 text-xs text-gray-500">{{ item.tertiary }}</p>
              <a v-if="item.id" :href="`/dashboard/planeacion?visitIdToOpen=${encodeURIComponent(String(item.id))}`"
                class="mt-2 inline-flex text-xs text-red-300 underline">Abrir visita en Planeación</a>
            </article>
          </section>
        </template>
        <template v-else-if="message.structured?.type === 'comparison'">
          <p class="mb-3 font-semibold text-white">Comparación de periodos</p>
          <p class="mb-3 text-xs text-gray-400">{{ message.structured.periodCurrent }} frente a {{ message.structured.periodPrevious }}</p>
          <div v-if="message.structured.metrics" class="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <article v-for="metric in message.structured.metrics" :key="metric.label"
              class="rounded-md border border-white/10 bg-black/20 p-2">
              <p class="text-[10px] uppercase tracking-wide text-gray-500">{{ metric.label }}</p>
              <p class="mt-1 text-sm font-semibold text-white">{{ metric.value }}</p>
            </article>
          </div>
          <div class="overflow-x-auto rounded-md border border-white/10">
            <table class="w-full min-w-[26rem] text-left text-xs">
              <thead class="bg-black/20 text-gray-400">
                <tr>
                  <th class="p-2">Indicador</th><th class="p-2">{{ message.structured.periodCurrent }}</th>
                  <th class="p-2">{{ message.structured.periodPrevious }}</th><th class="p-2">Cambio</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in message.structured.comparisonRows" :key="row.label" class="border-t border-white/10 text-gray-200">
                  <td class="p-2">{{ row.label }}</td><td class="p-2">{{ row.current }}</td>
                  <td class="p-2">{{ row.previous }}</td><td class="p-2">{{ row.change }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
        <template v-else-if="message.structured?.type === 'trend'">
          <p class="mb-1 font-semibold text-white">Tendencia · {{ message.structured.subject }}</p>
          <p class="mb-4 text-xs text-gray-400">{{ message.structured.chart?.title }}</p>
          <div class="flex h-36 items-end gap-1 border-b border-white/10 px-1">
            <div v-for="point in message.structured.chart?.points" :key="point.label"
              class="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" :title="`${point.label}: ${point.value}`">
              <span class="text-[10px] text-gray-300">{{ point.value }}</span>
              <div class="w-full max-w-8 rounded-t bg-red-600/80" :style="{ height: `${point.ratio}%`, minHeight: point.value ? '4px' : '0' }"></div>
              <span class="w-full truncate text-center text-[9px] text-gray-500">{{ point.label }}</span>
            </div>
          </div>
          <div v-if="message.structured.metrics" class="mt-3 grid grid-cols-2 gap-2">
            <article v-for="metric in message.structured.metrics" :key="metric.label"
              class="rounded-md border border-white/10 bg-black/20 p-2">
              <p class="text-[10px] uppercase tracking-wide text-gray-500">{{ metric.label }}</p>
              <p class="mt-1 text-sm font-semibold text-white">{{ metric.value }}</p>
            </article>
          </div>
        </template>
        <template v-else-if="message.structured?.type === 'visits'">
          <p class="mb-3 font-semibold text-white">Visitas de {{ message.structured.subject }}</p>
          <div v-if="message.structured.metrics" class="mb-3 grid grid-cols-3 gap-2">
            <article v-for="metric in message.structured.metrics" :key="metric.label"
              class="rounded-md border border-white/10 bg-black/20 p-2">
              <p class="text-[10px] uppercase tracking-wide text-gray-500">{{ metric.label }}</p>
              <p class="mt-1 text-sm font-semibold text-white">{{ metric.value }}</p>
            </article>
          </div>
          <section v-for="section in message.structured.sections" :key="section.title" class="mb-3 last:mb-0">
            <h4 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">
              {{ section.title }}
            </h4>
            <p v-if="canEditPlanning" class="mb-2 rounded-md border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-gray-300">Marca una acción por visita. La tarjeta resaltada muestra lo que llevas seleccionado; puedes cambiar la acción o limpiar toda la selección abajo.</p>
            <p v-if="section.items.length === 0" class="text-xs text-gray-500">
              No hay registros.
            </p>
            <article v-for="(visit, visitIndex) in section.items" :key="`${section.title}-${visitIndex}`"
              class="mb-2 rounded-lg border p-3 transition-colors last:mb-0"
              :class="batchCancelItems[String(visit.id)] ? 'border-red-400/70 bg-red-500/10 ring-1 ring-red-400/30' : batchCompleteItems[String(visit.id)] ? 'border-emerald-400/70 bg-emerald-500/10 ring-1 ring-emerald-400/30' : batchRescheduleItems[String(visit.id)] ? 'border-blue-400/70 bg-blue-500/10 ring-1 ring-blue-400/30' : 'border-white/10 bg-black/20'">
              <div class="flex items-start justify-between gap-2">
                <div><p class="font-medium text-gray-100">{{ visit.tipo || 'Tipo sin dato' }}</p><span v-if="batchCancelItems[String(visit.id)]" class="mt-1 inline-flex rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-semibold text-red-200">Seleccionada para cancelar</span><span v-else-if="batchCompleteItems[String(visit.id)]" class="mt-1 inline-flex rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">Seleccionada para cierre</span><span v-else-if="batchRescheduleItems[String(visit.id)]" class="mt-1 inline-flex rounded-full bg-blue-500/20 px-2 py-0.5 text-[10px] font-semibold text-blue-200">Seleccionada para reprogramar</span></div>
                <span class="shrink-0 rounded-full bg-yellow-500/15 px-2 py-0.5 text-[10px] text-yellow-300">{{ visit.estado || 'Sin estado' }}</span>
              </div>
              <p class="mt-1 text-xs text-gray-300">{{ visit.fechaLegible }}</p>
              <p class="mt-1 text-xs text-gray-400">
                Cliente: {{ visit.cliente || 'Cliente sin dato' }}
              </p>
              <p class="text-xs text-gray-400">
                Sucursal: {{ visit.sucursal || 'Sucursal sin dato' }}
              </p>
              <p v-if="visit.zona" class="text-xs text-gray-500">{{ visit.zona }}</p>
              <div v-if="canEditPlanning && visit.id && visit.estado === 'Programada'" class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label class="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition" :class="batchRescheduleItems[String(visit.id)] ? 'border-blue-400 bg-blue-500/15 text-blue-100' : 'border-white/10 bg-white/[0.03] text-gray-300 hover:bg-white/[0.07]'">
                  <input type="checkbox" class="size-4 accent-blue-400" :checked="Boolean(batchRescheduleItems[String(visit.id)])" @change="toggleBatchReschedule(visit)"><span><strong class="block">Reprogramar</strong><span class="text-[10px] opacity-75">En bloque</span></span>
                </label>
                <label class="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition" :class="batchCompleteItems[String(visit.id)] ? 'border-emerald-400 bg-emerald-500/15 text-emerald-100' : 'border-white/10 bg-white/[0.03] text-gray-300 hover:bg-white/[0.07]'">
                  <input type="checkbox" class="size-4 accent-emerald-400" :checked="Boolean(batchCompleteItems[String(visit.id)])" @change="toggleBatchComplete(visit)"><span><strong class="block">Cerrar</strong><span class="text-[10px] opacity-75">En bloque</span></span>
                </label>
                <label class="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition" :class="batchCancelItems[String(visit.id)] ? 'border-red-400 bg-red-500/15 text-red-100' : 'border-white/10 bg-white/[0.03] text-gray-300 hover:bg-white/[0.07]'">
                  <input type="checkbox" class="size-4 accent-red-400" :checked="Boolean(batchCancelItems[String(visit.id)])" @change="toggleBatchCancel(visit)"><span><strong class="block">Cancelar</strong><span class="text-[10px] opacity-75">En bloque</span></span>
                </label>
              </div>
              <div v-if="batchRescheduleItems[String(visit.id)]" class="mt-2 rounded border border-blue-400/20 bg-blue-400/5 p-2">
                <label class="block text-[11px] text-blue-100">Nuevo horario · Bogotá</label>
                <input v-model="batchRescheduleItems[String(visit.id)]!.newDateTime" type="datetime-local" class="mt-1 rounded border border-white/15 bg-black/30 px-2 py-1.5 text-xs text-white" @input="batchReschedulePreview = null">
              </div>
              <div v-if="batchCompleteItems[String(visit.id)]" class="mt-2 rounded border border-emerald-400/20 bg-emerald-400/5 p-2">
                <label class="block text-[11px] text-emerald-100">Resultado u observación de cierre</label>
                <textarea v-model="batchCompleteItems[String(visit.id)]!.note" rows="2" class="mt-1 w-full rounded border border-white/15 bg-black/30 px-2 py-1.5 text-xs text-white" @input="batchCompletePreview = null"></textarea>
              </div>
              <div v-if="canEditPlanning && visit.id && visit.estado === 'Programada'" class="mt-3 flex flex-wrap gap-2">
                <button type="button" class="rounded border border-blue-500/40 px-2.5 py-1.5 text-xs text-blue-200 hover:bg-blue-500/10" @click="assistantEditingVisit = visit as unknown as Visit; showAssistantCreateVisit = true">Editar nota de visita</button>
                <button type="button" class="rounded border border-emerald-500/40 px-2.5 py-1.5 text-xs text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-50"
                  :disabled="isApplyingVisitAction" @click="confirmAssistantVisitAction(visit, 'complete')">Cerrar con resultado</button>
                <button v-if="getAssistantTechnicians(visit).length" type="button" class="rounded border border-amber-500/40 px-2.5 py-1.5 text-xs text-amber-200 hover:bg-amber-500/10 disabled:opacity-50"
                  :disabled="isApplyingVisitAction" @click="confirmAssistantVisitAction(visit, 'unassign')">Retirar técnico</button>
                <button type="button" class="rounded border border-amber-500/40 px-2.5 py-1.5 text-xs text-amber-200 hover:bg-amber-500/10 disabled:opacity-50"
                  :disabled="isApplyingVisitAction" @click="confirmAssistantVisitAction(visit, 'reassign')">{{ getAssistantTechnicians(visit).length ? 'Reemplazar técnico' : 'Asignar técnico' }}</button>
                <button type="button" class="rounded border border-red-500/40 px-2.5 py-1.5 text-xs text-red-200 hover:bg-red-500/10 disabled:opacity-50"
                  :disabled="isApplyingVisitAction" @click="confirmAssistantVisitAction(visit, 'cancel')">Cancelar con motivo</button>
              </div>
              <button v-if="canEditPlanning && visit.id && visit.estado === 'Programada' && rescheduleDraft?.visitId !== visit.id"
                type="button" class="mt-3 rounded border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-red-200 transition hover:bg-red-500/10"
                @click="beginReschedule(visit)">
                Preparar reprogramación
              </button>
              <div v-if="rescheduleDraft?.visitId === visit.id" class="mt-3 rounded-md border border-blue-400/30 bg-blue-400/10 p-3">
                <p class="text-xs font-semibold text-blue-100">Borrador · {{ rescheduleDraft?.label }}</p>
                <p class="mt-1 text-[11px] text-gray-300">Actual: {{ formatAssistantDateTime(rescheduleDraft?.currentDateTime || '') }}</p>
                <label class="mt-3 block text-xs font-medium text-gray-200" :for="`reschedule-${rescheduleDraft?.visitId}`">
                  Nueva fecha y hora · Bogotá
                </label>
                <input :id="`reschedule-${rescheduleDraft?.visitId}`" v-model="rescheduleDateTime" type="datetime-local"
                  class="mt-1 w-full rounded border border-white/15 bg-black/30 px-2 py-2 text-xs text-white"
                  :disabled="isPreviewingReschedule || isConfirmingReschedule" @input="clearReschedulePreview">
                <div class="mt-2 flex flex-wrap gap-2">
                  <button type="button" class="rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                    :disabled="isPreviewingReschedule || isConfirmingReschedule" @click="previewReschedule">
                    {{ isPreviewingReschedule ? 'Revisando agenda…' : 'Ver vista previa' }}
                  </button>
                  <button type="button" class="rounded border border-white/20 px-3 py-1.5 text-xs text-gray-200 disabled:opacity-50"
                    :disabled="isPreviewingReschedule || isConfirmingReschedule" @click="cancelRescheduleDraft">
                    Descartar borrador
                  </button>
                </div>
                <div v-if="reschedulePreview?.visitId === visit.id" class="mt-3 rounded border border-white/10 bg-black/20 p-2 text-xs text-gray-200">
                  <p><strong>Vista previa:</strong> {{ formatAssistantDateTime(rescheduleDraft?.currentDateTime || '') }} → {{ formatAssistantDateTime(reschedulePreview?.proposedDateTime || '') }}</p>
                  <p v-if="reschedulePreview?.conflictingTechnicians.length" class="mt-2 text-red-300">
                    Cruces detectados para: {{ reschedulePreview?.conflictingTechnicians.join(', ') }}. Ajusta el horario antes de confirmar.
                  </p>
                  <p v-else-if="rescheduleDraft?.technicians.length" class="mt-2 text-emerald-300">
                    No se detectaron cruces para {{ rescheduleDraft?.technicians.join(', ') }}. El servidor volverá a validar al confirmar.
                  </p>
                  <p v-else class="mt-2 text-amber-200">La visita no tiene técnico asignado; no se evaluaron cruces de personal.</p>
                  <button type="button" class="mt-3 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                    :disabled="isConfirmingReschedule || Boolean(reschedulePreview?.conflictingTechnicians.length) || !canEditPlanning"
                    @click="confirmReschedule">
                    {{ isConfirmingReschedule ? 'Confirmando…' : 'Confirmar reprogramación' }}
                  </button>
                </div>
                <p v-if="rescheduleError" class="mt-2 text-xs text-red-300" role="alert">{{ rescheduleError }}</p>
              </div>
            </article>
          </section>
          <div v-if="canEditPlanning && index === latestVisitsMessageIndex && selectedBatchCount" class="mt-3 rounded-lg border border-white/15 bg-slate-900/70 p-3">
            <div class="flex flex-wrap items-center justify-between gap-2"><div><p class="text-sm font-semibold text-white">Selección de visitas</p><p class="mt-0.5 text-xs text-gray-300">{{ selectedBatchCount }} seleccionada(s) · Revisa el color de cada tarjeta antes de continuar.</p></div><button type="button" class="rounded border border-white/20 px-2.5 py-1.5 text-xs text-gray-200 hover:bg-white/10" :disabled="isPreparingBatchAction || isConfirmingBatchAction" @click="clearBatchSelection">Limpiar selección</button></div>
            <div class="mt-2 flex flex-wrap gap-2">
              <button v-if="Object.keys(batchRescheduleItems).length" type="button" class="rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" :disabled="isPreparingBatchAction || isConfirmingBatchAction" @click="prepareBatchReschedule">{{ isPreparingBatchAction ? 'Validando horarios…' : `Revisar reprogramación (${Object.keys(batchRescheduleItems).length})` }}</button>
              <button v-if="Object.keys(batchCompleteItems).length" type="button" class="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" :disabled="isPreparingBatchAction || isConfirmingBatchAction" @click="prepareBatchComplete">{{ isPreparingBatchAction ? 'Revisando visitas…' : `Revisar cierre (${Object.keys(batchCompleteItems).length})` }}</button>
              <button v-if="Object.keys(batchCancelItems).length" type="button" class="rounded bg-red-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" :disabled="isPreparingBatchAction || isConfirmingBatchAction" @click="focusBatchCancelReason">Indicar motivo ({{ Object.keys(batchCancelItems).length }})</button>
            </div>
            <div v-if="batchReschedulePreview" class="mt-3 rounded border border-blue-400/20 p-2 text-xs text-blue-100">
              <p v-for="item in batchReschedulePreview" :key="item.visitId">{{ item.client }} · {{ formatAssistantDateTime(item.before) }} → {{ formatAssistantDateTime(item.after) }}</p>
              <button type="button" class="mt-2 rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50" :disabled="isConfirmingBatchAction" @click="confirmBatchReschedule">Confirmar todas las reprogramaciones</button>
            </div>
            <div v-if="batchCompletePreview" class="mt-3 rounded border border-emerald-400/20 p-2 text-xs text-emerald-100">
              <p v-for="item in batchCompletePreview" :key="item.visitId">{{ item.client }} · {{ item.technicianAssigned ? 'Con técnico' : 'Sin técnico; requiere revisión' }} · {{ item.note }}</p>
              <button type="button" class="mt-2 rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50" :disabled="isConfirmingBatchAction" @click="confirmBatchComplete">Confirmar todos los cierres</button>
            </div>
            <div v-if="Object.keys(batchCancelItems).length" class="mt-3 rounded-md border border-red-400/25 bg-red-500/5 p-3">
              <label for="batch-cancel-reason" class="block text-xs font-semibold text-red-100">Motivo común de cancelación</label>
              <textarea id="batch-cancel-reason" v-model="batchCancelReason" rows="2" maxlength="500" class="mt-1 w-full rounded border border-red-300/20 bg-black/25 px-3 py-2 text-xs text-white placeholder:text-gray-500" placeholder="Escribe el motivo que se registrará en cada visita…" @input="batchCancelPreview = null"></textarea>
              <p class="mt-1 text-[10px] text-gray-400">El motivo quedará asociado a cada visita y registrado en auditoría.</p>
              <button type="button" class="mt-2 rounded bg-red-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" :disabled="isPreparingBatchAction || isConfirmingBatchAction || !batchCancelReason.trim() || Object.keys(batchCancelItems).length < 2" @click="prepareBatchCancel">{{ isPreparingBatchAction ? 'Validando cancelación…' : 'Ver vista previa de cancelación' }}</button>
              <div v-if="batchCancelPreview" class="mt-3 rounded border border-red-300/20 bg-black/20 p-2 text-xs text-red-100">
                <p class="font-semibold">Se cancelarán {{ batchCancelPreview.length }} visitas</p>
                <ul class="mt-2 max-h-40 space-y-1 overflow-y-auto"><li v-for="item in batchCancelPreview" :key="item.visitId">{{ item.client }} · {{ formatAssistantDateTime(item.date) }}</li></ul>
                <p class="mt-2">Motivo: {{ batchCancelReason }}</p>
                <button type="button" class="mt-2 rounded bg-red-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50" :disabled="isConfirmingBatchAction" @click="confirmBatchCancel">{{ isConfirmingBatchAction ? 'Cancelando…' : 'Confirmar cancelación en bloque' }}</button>
              </div>
            </div>
            <p v-if="batchActionError" class="mt-2 text-xs text-red-300" role="alert">{{ batchActionError }}</p>
          </div>
        </template>
        <template v-else-if="message.structured?.type === 'services'">
          <p class="mb-3 font-semibold text-white">
            Servicios de {{ message.structured.subject }}
          </p>
          <a v-if="message.structured.entityId" :href="`/dashboard/servicios?clientIdToOpen=${encodeURIComponent(message.structured.entityId)}`" class="mb-3 inline-flex rounded border border-white/15 px-3 py-1.5 text-xs text-gray-200 hover:bg-white/10">Configurar frecuencia y sedes en Servicios</a>
          <button v-if="message.structured.entityId && authStore.canAccess('servicios', 'edit')" type="button" class="mb-3 ml-2 inline-flex rounded border border-red-500/40 px-3 py-1.5 text-xs text-red-200 hover:bg-red-500/10" @click="openAssistantRecurrenceEditor(message.structured.entityId)">Crear servicio contratado</button>
          <section v-for="(services, branch) in message.structured.branches" :key="branch" class="mb-3 last:mb-0">
            <h4 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">
              {{ branch }}
            </h4>
            <article v-for="(service, serviceIndex) in services" :key="`${branch}-${serviceIndex}`"
              class="mb-2 rounded-md border border-white/10 bg-black/20 p-2 last:mb-0">
              <p class="font-medium text-gray-100">{{ service.tipo || 'Servicio sin dato' }}</p>
              <p class="mt-1 text-xs text-gray-400">
                {{ service.frecuencia || 'Frecuencia sin dato' }} ·
                {{ service.estado || 'Estado sin dato' }}
              </p>
              <p v-if="service.recurrence?.startDate" class="mt-1 text-xs text-gray-500">Inicio de recurrencia: {{ service.recurrence.startDate }} · {{ service.recurrence.visitsPerPeriod || 1 }} visita(s) por periodo</p>
              <p v-if="service.recurrence?.startDate && getRecurrencePreviewDates(service.recurrence).length" class="mt-1 text-xs text-gray-400">Próximas fechas estimadas: {{ getRecurrencePreviewDates(service.recurrence).join(' · ') }}</p>
              <p v-if="service.recurrence?.startDate" class="mt-1 text-[10px] text-gray-500">Cambiar esta configuración afecta la serie futura del servicio. Para mover una sola ocurrencia, edita esa visita desde Planeación.</p>
              <button v-if="message.structured.entityId && service.id && authStore.canAccess('servicios', 'edit')" type="button" class="mt-2 rounded border border-red-500/40 px-2.5 py-1.5 text-xs text-red-200 hover:bg-red-500/10" @click="openAssistantRecurrenceEditor(message.structured.entityId, String(service.id))">Configurar frecuencia y sedes</button>
            </article>
          </section>
        </template>
        <template v-else-if="message.structured?.type === 'dashboard'">
          <p class="mb-3 font-semibold text-white">Indicadores operativos</p>
          <div class="grid grid-cols-2 gap-2">
            <article v-for="kpi in message.structured.kpis" :key="kpi.label"
              class="rounded-md border border-white/10 bg-black/20 p-2">
              <p class="text-[10px] uppercase tracking-wide text-gray-500">{{ kpi.label }}</p>
              <p class="mt-1 text-base font-semibold text-white">{{ kpi.value }}</p>
            </article>
          </div>
        </template>
        <template v-else-if="message.structured?.type === 'conflicts'">
          <p class="mb-3 font-semibold text-white">Conflictos de agenda</p>
          <p v-if="message.structured.conflicts?.length === 0" class="text-sm text-gray-400">
            No se detectaron conflictos en el rango consultado.
          </p>
          <article v-for="(conflict, conflictIndex) in message.structured.conflicts" :key="`conflict-${conflictIndex}`"
            class="mb-2 rounded-md border border-red-500/30 bg-red-950/20 p-3 last:mb-0">
            <p class="font-medium text-red-200">
              Técnico: {{ conflict.técnicos }}
            </p>
            <p class="mt-2 text-xs text-gray-300">{{ conflict.primera }}</p>
            <p class="text-xs text-gray-400">{{ conflict.segunda }}</p>
            <div v-if="canEditPlanning" class="mt-3 flex flex-wrap gap-2">
              <button type="button" class="rounded border border-emerald-400/40 px-2.5 py-1.5 text-xs text-emerald-100 hover:bg-emerald-500/10" @click="askForConflictSlots(conflict)">Buscar franja alternativa</button>
              <button type="button" class="rounded border border-blue-400/40 px-2.5 py-1.5 text-xs text-blue-100 hover:bg-blue-500/10" @click="beginConflictReschedule(conflict, 'first')">Cambiar horario de primera</button>
              <button type="button" class="rounded border border-blue-400/40 px-2.5 py-1.5 text-xs text-blue-100 hover:bg-blue-500/10" @click="beginConflictReschedule(conflict, 'second')">Cambiar horario de segunda</button>
              <button type="button" class="rounded border border-amber-400/40 px-2.5 py-1.5 text-xs text-amber-100 hover:bg-amber-500/10" @click="reassignConflictTechnician(conflict, 'first')">Reemplazar técnico en primera</button>
              <button type="button" class="rounded border border-amber-400/40 px-2.5 py-1.5 text-xs text-amber-100 hover:bg-amber-500/10" @click="reassignConflictTechnician(conflict, 'second')">Reemplazar técnico en segunda</button>
            </div>
          </article>
        </template>
        <template v-else-if="message.structured?.type === 'availability'">
          <p class="mb-1 font-semibold text-white">Franjas sugeridas · {{ message.structured.subject }}</p>
          <p class="mb-3 text-xs text-gray-400">Confirma cliente, sede y servicio al crear la visita. La disponibilidad se comprobará de nuevo al guardar.</p>
          <article v-for="slot in message.structured.slots" :key="`${slot.date}-${slot.time}-${slot.technician}`" class="mb-2 rounded-md border border-white/10 bg-black/20 p-3">
            <p class="font-medium text-gray-100">{{ formatAssistantDateTime(`${slot.date}T${slot.time}:00-05:00`) }} · {{ slot.technician }}</p>
            <p class="mt-1 text-xs text-gray-400">{{ slot.rationale }}</p>
            <button v-if="canEditPlanning" type="button" class="mt-2 rounded bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-600" @click="openAssistantCreateVisit(slot)">Preparar visita para esta franja</button>
          </article>
        </template>
        <template v-else-if="message.structured?.type === 'unassigned'">
          <p class="mb-3 font-semibold text-white">Visitas sin técnico asignado</p>
          <section v-for="section in message.structured.sections" :key="section.title" class="mb-3 last:mb-0">
            <h4 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">
              {{ section.title }}
            </h4>
            <p v-if="section.items.length === 0" class="text-xs text-gray-500">
              No hay registros.
            </p>
            <article v-for="(visit, visitIndex) in section.items" :key="`unassigned-${visitIndex}`"
              class="mb-2 rounded-md border border-yellow-500/20 bg-black/20 p-2 last:mb-0">
              <p class="font-medium text-gray-100">{{ visit.cliente || 'Cliente sin dato' }}</p>
              <p class="mt-1 text-xs text-gray-300">{{ visit.fecha || 'Fecha sin dato' }}</p>
              <p class="text-xs text-gray-400">
                {{ visit.tipo || 'Tipo sin dato' }} · {{ visit.sucursal || 'Sucursal sin dato' }}
              </p>
              <p class="text-xs text-gray-500">
                {{ visit.zona || 'Zona sin dato' }} · {{ visit.estado || 'Sin estado' }}
              </p>
            </article>
          </section>
        </template>
        <template v-else-if="message.structured?.type === 'workload'">
          <p class="mb-3 font-semibold text-white">Carga operativa de técnicos</p>
          <div class="mb-3 grid grid-cols-2 gap-2">
            <article v-for="kpi in message.structured.kpis" :key="kpi.label"
              class="rounded-md border border-white/10 bg-black/20 p-2">
              <p class="text-[10px] uppercase tracking-wide text-gray-500">{{ kpi.label }}</p>
              <p class="mt-1 text-base font-semibold text-white">{{ kpi.value }}</p>
            </article>
          </div>
          <section v-for="section in message.structured.sections" :key="section.title" class="mb-3 last:mb-0">
            <h4 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">
              {{ section.title }}
            </h4>
            <p v-if="section.items.length === 0" class="text-xs text-gray-500">
              No hay registros.
            </p>
            <article v-for="(technician, technicianIndex) in section.items"
              :key="`workload-${section.title}-${technicianIndex}`"
              class="mb-2 rounded-md border border-white/10 bg-black/20 p-2 last:mb-0">
              <p class="font-medium text-gray-100">
                {{ technician.tecnico || 'Técnico sin dato' }}
              </p>
              <p class="mt-1 text-xs text-gray-400">
                {{ technician.total || 0 }} visita(s) activa(s)
              </p>
            </article>
          </section>
        </template>
        <template v-else-if="message.structured?.type === 'proposal'">
          <p class="mb-3 font-semibold text-white">Propuestas de asignación</p>
          <p class="mb-3 text-xs text-yellow-200">
            Selecciona un técnico disponible por visita. La selección todavía no modifica ninguna visita.
          </p>
          <p v-if="!canEditPlanning" class="mb-3 text-xs text-gray-400">
            Tu perfil puede revisar esta propuesta, pero no tiene permiso para confirmar cambios en Planeación.
          </p>

          <div v-if="canEditPlanning && Object.keys(selectedAssignments).length"
            class="mb-3 rounded-md border border-blue-400/30 bg-blue-400/10 p-3">
            <p class="text-xs font-semibold text-blue-200">
              {{ Object.keys(selectedAssignments).length }} selección(es) preparada(s)
            </p>
            <div class="mt-2 flex gap-2">
              <button type="button"
                class="rounded bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-400"
                @click="reviewAssignments">
                Revisar selección
              </button>
              <button type="button"
                class="rounded border border-blue-500/50 bg-transparent px-3 py-1.5 text-xs font-semibold text-blue-300 transition hover:bg-blue-500/20"
                @click="cancelSelection">
                Cancelar
              </button>
            </div>
          </div>

          <div v-if="canEditPlanning && reviewSelection.length" class="mb-3 rounded-md border border-yellow-400/30 bg-yellow-400/10 p-3">
            <p class="text-xs font-semibold text-yellow-100">Revisión antes de confirmar</p>
            <ul class="mt-2 space-y-1 text-xs text-yellow-100">
              <li v-for="selection in reviewSelection" :key="selection.key"
                class="flex justify-between items-center group rounded px-1 hover:bg-yellow-400/10 transition-colors">
                <span>
                  <i class="fas fa-arrow-right text-[10px] mr-1 opacity-70"></i>
                  {{ selection.visit }} → <span class="font-bold">{{ selection.technician }}</span>
                </span>
                <button type="button" @click="removeSelection(selection.key)"
                  class="text-red-400 opacity-50 hover:opacity-100 hover:text-red-300 transition-opacity p-1"
                  title="Quitar esta asignación">
                  <i class="fas fa-times"></i>
                </button>
              </li>
            </ul>
            <p class="mt-2 text-xs text-yellow-200">
              Revisa cuidadosamente la selección. La confirmación validará nuevamente permisos, estado y cruces horarios
              en el backend.
            </p>
            <p v-if="projectedAssignmentLoads.length" class="mt-2 text-xs text-blue-100">
              Carga estimada después de asignar: {{ projectedAssignmentLoads.map((item) => `${item.technician}: ${item.current} → ${item.projected} visitas activas`).join(' · ') }}.
            </p>
            <div class="mt-3 flex gap-2">
              <button type="button"
                class="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="isConfirmingAssignments" @click="confirmAssignments">
                {{ isConfirmingAssignments ? 'Confirmando...' : 'Confirmar asignaciones' }}
              </button>
              <button type="button"
                class="rounded border border-yellow-500/50 bg-transparent px-3 py-1.5 text-xs font-semibold text-yellow-300 transition hover:bg-yellow-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="isConfirmingAssignments" @click="cancelSelection">
                Descartar
              </button>
            </div>
          </div>

          <section v-for="section in message.structured.sections" :key="section.title" class="mb-3 last:mb-0">
            <h4 class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">
              {{ section.title }}
            </h4>
            <article v-for="(candidate, candidateIndex) in section.items"
              :key="`proposal-${section.title}-${candidateIndex}`"
              class="mb-2 rounded-md border border-white/10 bg-black/20 p-2 last:mb-0">
              <template v-if="candidate.tecnico">
                <p class="font-medium text-gray-100">{{ candidate.tecnico }}</p>
                <p class="mt-1 text-xs text-gray-400">
                  Zona: {{ candidate.zona || 'Sin zona' }} ·
                  {{ candidate.visitasActivas || 0 }} visita(s) activa(s)
                </p>
                <p class="mt-1 text-xs text-gray-400">
                  Ese día: {{ candidate.visitasEseDia || 0 }} visita(s) ·
                  {{ candidate.minutosAgendadosEseDia || 0 }} min ya agendados ·
                  {{ candidate.duracionVisitaMinutos || 60 }} min para esta visita
                </p>
                <p class="mt-1 text-[10px] text-gray-500">{{ candidate.duracionEstimada || 'Duración sin dato' }}</p>
                <p class="mt-1 text-xs" :class="candidate.tieneConflicto ? 'text-red-300' : 'text-emerald-300'">
                  {{ candidate.tieneConflicto ? 'Tiene cruce horario' : 'Sin cruce horario detectado' }}
                </p>
                <p v-if="candidate.tieneConflicto && formatCandidateConflicts(candidate.conflictos)"
                  class="mt-1 text-xs text-red-200">
                  {{ formatCandidateConflicts(candidate.conflictos) }}
                </p>
                <button v-if="canEditPlanning" type="button" class="mt-2 rounded px-2 py-1 text-xs font-semibold transition" :class="selectedAssignments[section.key || section.title] === candidate.tecnico
                  ? 'bg-emerald-500 text-white'
                  : candidate.tieneConflicto
                    ? 'cursor-not-allowed bg-gray-700 text-gray-400'
                    : 'bg-white/10 text-gray-200 hover:bg-white/20'
                  " :disabled="Boolean(candidate.tieneConflicto)"
                  @click="selectAssignmentCandidate(section.key || section.title, section.title, candidate)">
                  {{
                    selectedAssignments[section.key || section.title] === candidate.tecnico
                      ? 'Técnico seleccionado'
                      : candidate.tieneConflicto
                        ? 'No disponible por cruce'
                        : 'Elegir este técnico'
                  }}
                </button>
              </template>
              <p v-else class="text-xs text-yellow-200">
                {{ candidate.advertencia || 'Sin candidatos disponibles.' }}
              </p>
            </article>
          </section>
        </template>
        <template v-else>{{ message.content }}</template>
        <div v-if="message.actions?.length" class="mt-3 flex flex-wrap gap-2">
          <a v-for="action in message.actions.filter((item) => item.href)" :key="action.label" :href="action.href"
            class="rounded border border-[var(--shell-border)] px-3 py-1.5 text-xs font-semibold text-[var(--shell-text)] hover:bg-[var(--shell-input)]">{{ action.label }}</a>
          <button v-for="action in message.actions.filter((item) => item.question)" :key="action.label" type="button"
            class="rounded bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-600" @click="askSuggestedQuestion(action.question || '')">{{ action.label }}</button>
        </div>
        <footer v-if="message.role === 'assistant' && message.queriedAt" class="assistant-message-meta mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--shell-border)] pt-2 text-[10px] text-[var(--shell-muted)]">
          <span v-if="message.resultKind" class="assistant-result-badge rounded-full border px-2 py-0.5 font-semibold" :class="resultKindClass(message.resultKind)">{{ resultKindLabel(message.resultKind) }}</span>
          <span><i class="fas fa-database mr-1.5"></i>{{ message.sourceLabel }}</span>
          <time :datetime="message.queriedAt">Consultado {{ formatQueryTime(message.queriedAt) }}</time>
          <span v-if="message.resultNote" class="w-full text-amber-700">{{ message.resultNote }}</span>
        </footer>
      </div>
      <div v-if="isLoading"
        class="assistant-loading mr-auto flex max-w-[min(94%,58rem)] items-center gap-2 rounded-xl border border-[var(--shell-border)] bg-[var(--shell-surface)] px-4 py-3 text-sm text-[var(--shell-muted)]"
        aria-live="polite">
        <span class="typing-dots" aria-hidden="true">
          <span class="typing-dot"></span>
          <span class="typing-dot"></span>
          <span class="typing-dot"></span>
        </span>
        <span>{{ loadingStatus }}</span>
      </div>
    </div>

    <p v-if="error" class="assistant-error border-t border-red-500/30 bg-red-50 px-4 py-2 text-xs text-red-800">
      {{ error }}
    </p>

    <form class="assistant-composer shrink-0 border-t border-[var(--shell-border)] bg-[var(--shell-surface)] px-4 py-3 sm:px-8 sm:py-4" @submit.prevent="sendMessage">
      <div class="mx-auto flex max-w-4xl items-end gap-2 rounded-xl border border-[var(--shell-border)] bg-[var(--shell-input)] p-2 transition focus-within:border-red-700 focus-within:ring-2 focus-within:ring-red-700/10">
        <textarea v-model="input" rows="1"
          class="max-h-36 min-w-0 flex-1 resize-y bg-transparent px-2 py-2 text-sm text-[var(--shell-text)] outline-none placeholder:text-[var(--shell-muted)]"
          placeholder="Pregunta sobre visitas, clientes o técnicos…" :disabled="isLoading"
          aria-label="Escribe tu pregunta para el asistente"
          @keydown.enter.exact.prevent="sendMessage"></textarea>
        <button type="submit"
          class="grid size-10 shrink-0 place-items-center rounded-lg bg-[#b8000b] text-white transition hover:bg-[#d60000] disabled:cursor-not-allowed disabled:opacity-50"
          title="Enviar pregunta" aria-label="Enviar pregunta" :disabled="!canSend">
          <i class="fas fa-paper-plane"></i>
        </button>
      </div>
      <p class="mx-auto mt-2 max-w-4xl text-center text-[10px] leading-4 text-[var(--shell-muted)]">Gemini de Google procesa tu pregunta, las preguntas recientes y, en conversaciones largas, un resumen breve de preguntas, resultados y decisiones previas, además del contexto operativo mínimo. SISFUMI filtra del contexto correos, teléfonos, direcciones e identificaciones, y redacta algunos patrones de correo, celular e identificación escritos en la pregunta. En el nivel gratuito, Google puede usar solicitudes y respuestas para mejorar sus productos; evita escribir datos personales sensibles. Tus conversaciones se guardan hasta que las elimines desde el historial. Verifica la información antes de confirmar cambios. <a class="underline" href="https://ai.google.dev/gemini-api/docs/pricing" target="_blank" rel="noopener noreferrer">Ver condiciones de Gemini</a></p>
    </form>
    <VisitFormModal
      :show="showAssistantCreateVisit && planningStore.clientsReady"
      :visit="assistantEditingVisit"
      :selected-date="assistantCreateDate"
      :initial-slot="assistantCreateSlot"
      :original-visit="assistantEditingVisit"
      :saving="isSavingAssistantVisit"
      @close="showAssistantCreateVisit = false; assistantEditingVisit = null"
      @save="saveAssistantVisit"
    />
    <ServiceFormModal
      :show="showAssistantRecurrenceEditor"
      :service="assistantRecurrenceService"
      :service-index="assistantRecurrenceServiceIndex"
      @close="showAssistantRecurrenceEditor = false"
      @save="handleAssistantRecurrenceSaved"
    />
    <ClientFormModal
      :show="showAssistantClientEditor"
      :client-id="assistantClientId"
      @close="showAssistantClientEditor = false"
      @save="async () => { showAssistantClientEditor = false; await appendAssistantMessage({ role: 'assistant', content: assistantClientId ? 'Cliente actualizado. Verifica en su ficha las sedes y datos de contacto guardados.' : 'Cliente creado. El formulario validó los campos requeridos y el NIT antes del registro.', sourceLabel: 'Clientes · guardado', resultKind: 'fact' }) }"
    />
    <div v-if="showAssistantBatchDialog && assistantBatchDraft" class="fixed inset-0 z-[110] grid place-items-center bg-black/75 p-4" role="dialog" aria-modal="true" :aria-label="assistantBatchDraft.action === 'cancel' ? 'Cancelar visitas' : 'Cerrar visitas'">
      <section class="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-white/15 bg-slate-900 p-4 text-white shadow-2xl sm:p-5">
        <header class="flex items-start justify-between gap-3">
          <div><p class="text-xs uppercase tracking-wide text-gray-400">Acción solicitada en el chat</p><h2 class="mt-1 text-lg font-semibold">{{ assistantBatchDraft.action === 'cancel' ? 'Cancelar visitas' : 'Marcar visitas como realizadas' }}</h2><p class="mt-1 text-xs text-gray-300">Periodo consultado: {{ assistantBatchDraft.periodLabel }} · {{ assistantBatchDraft.items.filter((item) => item.selected).length }} seleccionada(s)</p></div>
          <button type="button" class="rounded px-2 py-1 text-gray-300 hover:bg-white/10" :disabled="isAssistantBatchPreparing || isAssistantBatchConfirming" @click="closeAssistantBatchDialog">Cerrar</button>
        </header>
        <div class="mt-4 max-h-52 space-y-2 overflow-y-auto rounded-lg border border-white/10 bg-black/20 p-2">
          <label v-for="item in assistantBatchDraft.items" :key="item.visitId" class="flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 transition" :class="item.selected ? assistantBatchDraft.action === 'cancel' ? 'border-red-400/50 bg-red-500/10' : 'border-emerald-400/50 bg-emerald-500/10' : 'border-white/10 opacity-60'">
            <input v-model="item.selected" type="checkbox" class="mt-0.5 size-4 accent-red-500" @change="assistantBatchPreview = null">
            <span class="min-w-0 flex-1"><strong class="block text-xs">{{ item.client }}</strong><span class="mt-0.5 block text-[11px] text-gray-300">{{ item.dateLabel }} · {{ item.technicians.length ? item.technicians.join(', ') : 'Sin técnico asignado' }}</span></span>
          </label>
        </div>
        <div class="mt-3">
          <template v-if="assistantBatchDraft.action === 'cancel'">
            <label for="assistant-batch-reason" class="text-xs font-semibold text-red-100">Motivo de cancelación</label>
            <textarea id="assistant-batch-reason" v-model="assistantBatchReason" rows="2" maxlength="500" class="mt-1 w-full rounded border border-red-300/20 bg-black/25 px-3 py-2 text-sm text-white placeholder:text-gray-500" placeholder="Escribe el motivo que quedará guardado en cada visita…" @input="assistantBatchPreview = null"></textarea>
          </template>
          <template v-else>
            <label for="assistant-batch-note" class="text-xs font-semibold text-emerald-100">Resultado u observación de cierre</label>
            <textarea id="assistant-batch-note" v-model="assistantBatchNote" rows="2" maxlength="2000" class="mt-1 w-full rounded border border-emerald-300/20 bg-black/25 px-3 py-2 text-sm text-white placeholder:text-gray-500" placeholder="Escribe el resultado que se registrará en cada visita…" @input="assistantBatchPreview = null"></textarea>
          </template>
          <p class="mt-1 text-[10px] text-gray-400">Todavía no se ha guardado ningún cambio. El servidor volverá a comprobar permisos y estado al confirmar.</p>
        </div>
        <button type="button" class="mt-3 rounded bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" :disabled="isAssistantBatchPreparing || isAssistantBatchConfirming || !assistantBatchDraft.items.some((item) => item.selected) || (assistantBatchDraft.action === 'cancel' ? !assistantBatchReason.trim() : !assistantBatchNote.trim())" @click="prepareAssistantBatchPreview">{{ isAssistantBatchPreparing ? 'Validando visitas…' : 'Revisar antes de guardar' }}</button>
        <div v-if="assistantBatchPreview" class="mt-3 rounded-lg border px-3 py-3 text-xs" :class="assistantBatchDraft.action === 'cancel' ? 'border-red-400/30 bg-red-500/5 text-red-100' : 'border-emerald-400/30 bg-emerald-500/5 text-emerald-100'">
          <p class="font-semibold">Vista previa · {{ assistantBatchPreview.length }} visita(s)</p>
          <ul class="mt-2 max-h-32 space-y-1 overflow-y-auto"><li v-for="item in assistantBatchPreview" :key="item.visitId">{{ item.client }}<template v-if="item.date"> · {{ formatAssistantDateTime(item.date) }}</template><template v-if="item.technicianAssigned === false"> · Sin técnico asignado</template></li></ul>
          <button type="button" class="mt-3 rounded px-3 py-2 font-semibold text-white disabled:opacity-50" :class="assistantBatchDraft.action === 'cancel' ? 'bg-red-700 hover:bg-red-600' : 'bg-emerald-700 hover:bg-emerald-600'" :disabled="isAssistantBatchConfirming" @click="confirmAssistantBatchOperation">{{ isAssistantBatchConfirming ? 'Guardando…' : assistantBatchDraft.action === 'cancel' ? `Confirmar cancelación de ${assistantBatchPreview.length} visita(s)` : `Confirmar cierre de ${assistantBatchPreview.length} visita(s)` }}</button>
        </div>
        <p v-if="assistantBatchError" class="mt-3 text-xs text-red-300" role="alert">{{ assistantBatchError }}</p>
      </section>
    </div>
    <div v-if="showAssistantTemplateManager" class="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Plantillas de notas">
      <section class="w-full max-w-xl rounded-xl border border-white/15 bg-slate-900 p-4 text-white shadow-2xl">
        <header class="flex items-center justify-between"><h2 class="text-lg font-semibold">Plantillas de notas</h2><button type="button" class="rounded px-2 py-1 text-gray-300 hover:bg-white/10" @click="showAssistantTemplateManager = false">Cerrar</button></header>
        <input v-model="templateSearch" class="mt-3 w-full rounded border border-white/15 bg-black/20 px-3 py-2 text-sm" placeholder="Buscar por nombre o contenido…" aria-label="Buscar plantillas">
        <div class="mt-3 max-h-60 space-y-2 overflow-y-auto">
          <article v-for="template in filteredAssistantTemplates" :key="template.id" class="rounded border border-white/10 p-3">
            <div class="flex items-center justify-between gap-2"><strong class="text-sm">{{ template.templateName }}</strong><div v-if="['Administrador','Jefe'].includes(authStore.userRole || '')" class="flex gap-2"><button type="button" class="text-xs text-blue-200 underline" @click="templateDraft = { id: template.id, name: template.templateName, body: template.notas_visita || '' }">Editar</button><button type="button" class="text-xs text-red-200 underline" @click="archiveAssistantTemplate(template.id)">Archivar</button></div></div>
            <p class="mt-1 whitespace-pre-wrap text-xs text-gray-300">{{ template.notas_visita }}</p>
          </article>
          <p v-if="!filteredAssistantTemplates.length" class="py-4 text-center text-sm text-gray-400">No hay plantillas que coincidan.</p>
        </div>
        <button v-if="['Administrador','Jefe'].includes(authStore.userRole || '')" type="button" class="mt-3 rounded border border-red-500/40 px-3 py-2 text-xs text-red-100" @click="templateDraft = { name: '', body: '' }">Nueva plantilla</button>
        <div v-if="templateDraft" class="mt-3 space-y-2 rounded border border-white/10 p-3"><input v-model="templateDraft.name" class="w-full rounded border border-white/15 bg-black/20 px-3 py-2 text-sm" placeholder="Nombre"><textarea v-model="templateDraft.body" rows="4" class="w-full rounded border border-white/15 bg-black/20 px-3 py-2 text-sm" placeholder="Texto de la nota"></textarea><div class="flex justify-end gap-2"><button type="button" class="rounded border border-white/15 px-3 py-1.5 text-xs" @click="templateDraft = null">Cancelar</button><button type="button" class="rounded bg-red-700 px-3 py-1.5 text-xs disabled:opacity-50" :disabled="templateSaving || !templateDraft.name.trim() || !templateDraft.body.trim()" @click="saveAssistantTemplate">{{ templateSaving ? 'Guardando…' : 'Guardar plantilla' }}</button></div></div>
        <p v-else-if="!['Administrador','Jefe'].includes(authStore.userRole || '')" class="mt-3 text-xs text-gray-400">Tu perfil puede consultar plantillas. Solo Administrador o Jefe puede crearlas, editarlas o archivarlas.</p>
      </section>
    </div>
    </main>
  </section>
</template>

<style scoped>
.assistant-workspace {
  --assistant-accent: #b8000b;
  height: min(760px, calc(100dvh - 7rem));
  min-height: 35rem;
}

.assistant-chat {
  min-height: 0;
}

.assistant-history {
  z-index: 4;
}

.assistant-mobile-scrim {
  position: absolute;
  z-index: 3;
  inset: 0;
  background: rgb(0 0 0 / 35%);
}

.assistant-conversation-active {
  border-color: rgb(184 0 11 / 16%);
  background: rgb(184 0 11 / 7%);
}

.assistant-result-badge {
  font-size: 0.625rem;
}

.assistant-result-fact { color: #166534; border-color: rgb(22 101 52 / 24%); background: rgb(34 197 94 / 8%); }
.assistant-result-calculation { color: #1d4ed8; border-color: rgb(29 78 216 / 24%); background: rgb(59 130 246 / 8%); }
.assistant-result-recommendation { color: #6b21a8; border-color: rgb(107 33 168 / 24%); background: rgb(168 85 247 / 8%); }
.assistant-result-mixed { color: #3730a3; border-color: rgb(55 48 163 / 24%); background: rgb(99 102 241 / 8%); }
.assistant-result-partial { color: #92400e; border-color: rgb(146 64 14 / 24%); background: rgb(245 158 11 / 8%); }
.assistant-result-insufficient { color: #9f1239; border-color: rgb(159 18 57 / 24%); background: rgb(244 63 94 / 8%); }
.assistant-result-guidance { color: #4b5563; border-color: rgb(75 85 99 / 24%); background: rgb(107 114 128 / 8%); }

[data-theme='dark'] .assistant-result-fact { color: #86efac; }
[data-theme='dark'] .assistant-result-calculation { color: #93c5fd; }
[data-theme='dark'] .assistant-result-recommendation { color: #d8b4fe; }
[data-theme='dark'] .assistant-result-mixed { color: #c7d2fe; }
[data-theme='dark'] .assistant-result-partial { color: #fcd34d; }
[data-theme='dark'] .assistant-result-insufficient { color: #fda4af; }
[data-theme='dark'] .assistant-result-guidance { color: #d1d5db; }

.assistant-icon-button,
.assistant-toolbar-button,
.assistant-item-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  border-radius: 0.5rem;
  color: var(--shell-muted);
  transition: background-color 120ms ease, color 120ms ease;
}

.assistant-icon-button {
  width: 2.25rem;
  height: 2.25rem;
}

.assistant-toolbar-button {
  min-height: 2.25rem;
  padding: 0 0.65rem;
  font-size: 0.75rem;
  font-weight: 600;
}

.assistant-item-action {
  width: 1.75rem;
  height: 1.75rem;
  font-size: 0.65rem;
}

.assistant-icon-button:hover,
.assistant-toolbar-button:hover,
.assistant-item-action:hover {
  background: var(--shell-input);
  color: var(--shell-text);
}

.assistant-delete-action:hover {
  color: #b91c1c;
}

.assistant-status-dot {
  width: 0.45rem;
  height: 0.45rem;
  border-radius: 50%;
  background: #15803d;
  box-shadow: 0 0 0 2px rgb(21 128 61 / 12%);
}

.assistant-suggestion {
  display: flex;
  min-height: 3rem;
  align-items: center;
  gap: 0.65rem;
  border: 1px solid var(--shell-border);
  border-radius: 0.75rem;
  background: var(--shell-surface);
  padding: 0.65rem 0.8rem;
  text-align: left;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--shell-text);
  transition: border-color 120ms ease, background-color 120ms ease;
}

.assistant-suggestion:hover {
  border-color: rgb(184 0 11 / 45%);
  background: var(--shell-input);
}

.assistant-message:not(.assistant-user) [class~="text-white"],
.assistant-message:not(.assistant-user) [class~="text-gray-100"],
.assistant-message:not(.assistant-user) [class~="text-gray-200"],
.assistant-message:not(.assistant-user) [class~="text-gray-300"],
.assistant-message:not(.assistant-user) [class~="text-gray-400"],
.assistant-message:not(.assistant-user) [class~="text-gray-500"] {
  color: var(--shell-text);
}

.assistant-message:not(.assistant-user) article {
  border-color: var(--shell-border);
  background-color: var(--shell-input);
}

.assistant-message:not(.assistant-user) article p + p {
  color: var(--shell-muted);
}

.assistant-message:not(.assistant-user) section h4 {
  color: var(--shell-muted);
}

.assistant-message:not(.assistant-user) button:not(.bg-red-700):not(.bg-emerald-600):not(.bg-blue-500) {
  color: var(--shell-text);
}

[data-theme="dark"] .assistant-error {
  background: #450a0a;
  color: #fecaca;
}

@media (max-width: 1023px) {
  .assistant-history {
    position: absolute;
    inset: 0 auto 0 0;
    width: min(19rem, 86vw);
    transform: translateX(-102%);
    transition: transform 180ms ease;
  }

  .assistant-history-open {
    transform: translateX(0);
  }
}

@media (max-width: 640px) {
  .assistant-workspace {
    height: calc(100dvh - 8rem);
    min-height: 30rem;
    margin: -0.25rem;
    border-radius: 0.75rem;
  }

  .assistant-messages {
    padding-top: 1rem;
    padding-bottom: 1rem;
  }

  .assistant-message {
    max-width: 100%;
  }
}

.typing-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 22px;
}

.typing-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: currentColor;
  animation: typing-bounce 1.2s infinite ease-in-out;
}

.typing-dot:nth-child(2) {
  animation-delay: 0.15s;
}

.typing-dot:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes typing-bounce {

  0%,
  60%,
  100% {
    transform: translateY(0);
    opacity: 0.45;
  }

  30% {
    transform: translateY(-3px);
    opacity: 1;
  }
}
</style>
