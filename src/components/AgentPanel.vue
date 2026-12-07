<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useStorage } from '@vueuse/core'
import { httpsCallable } from 'firebase/functions'
import { useAuthStore } from '@/stores/auth'
import { useDashboardStore } from '@/stores/dashboard'
import { functions } from '@/firebase/config'
import {
  getAgentEntityContext,
  getAssignmentProposalContext,
  getPlanningConflictContext,
  getPlanningContext,
  getTechnicianWorkloadContext,
  getUnassignedVisitsContext,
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
  structured?: {
    type: 'visits' | 'services' | 'dashboard' | 'conflicts' | 'unassigned' | 'workload' | 'proposal'
    subject?: string
    sections?: Array<{ title: string; key?: string; items: Array<Record<string, unknown>> }>
    branches?: Record<string, Array<Record<string, unknown>>>
    kpis?: Array<{ label: string; value: string | number }>
    conflicts?: Array<Record<string, unknown>>
    metrics?: Array<{ label: string; value: string | number }>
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
  | 'technician_profile'
  | 'dashboard'
  | 'general'

type AssistantIntentResult = {
  intent: AssistantIntentName
  normalizedQuestion: string
  entityType: 'client' | 'technician' | 'branch' | 'none'
  entityName: string
  dateStart: string | null
  dateEnd: string | null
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

const authStore = useAuthStore()
const dashboardStore = useDashboardStore()
const theme = useStorage('sisfumi-theme', 'light')
const input = ref('')
const isLoading = ref(false)
const loadingStatus = ref('Preparando la respuesta...')
const error = ref('')
const messagesContainer = ref<HTMLElement | null>(null)
const welcomeMessage: ChatMessage = {
  role: 'assistant',
  content:
    'Hola. Soy el asistente de SISFUMI. Puedo ayudarte a entender la aplicación y analizar los indicadores autorizados de tu operación.',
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
    const messagesToSave = messages.value.slice(-20)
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

const getRecentConversation = (): AssistantMessage[] =>
  messages.value
    .filter((message) => message.role === 'user')
    .slice(-6)
    .map((message) => ({
      role: message.role,
      content: message.content.slice(0, 400),
    }))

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
    dashboard: 'Indicadores operativos',
    conflicts: 'Planeación · cruces horarios',
    unassigned: 'Planeación · visitas sin técnico',
    workload: 'Planeación · carga de técnicos',
    proposal: 'Planeación · propuesta de asignación',
  }
  message.sourceLabel ||= sourceByType[message.structured?.type || ''] || 'Gemini · contexto operativo'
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
    await appendAssistantMessage({
      role: 'assistant',
      content: result.data?.message || 'Asignaciones confirmadas correctamente. Te recomiendo recargar la agenda para ver los cambios.',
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

const getOperationalContext = async (question: string, intent: AssistantIntentResult) => {
  const asksUnassigned = intent.intent === 'unassigned_visits' || isUnassignedVisitsQuestion(question)
  const asksWorkload = intent.intent === 'technician_workload' || isTechnicianWorkloadQuestion(question)
  const asksAssignmentProposal = intent.intent === 'assignment_proposal' || isAssignmentProposalQuestion(question)
  const asksConflict = intent.intent === 'planning_conflicts' || /conflict|cruce|solapamiento|choque/i.test(question)
  const asksEntityByIntent = ['client_services', 'client_visits', 'client_profile', 'technician_profile'].includes(intent.intent)
  const asksPlanning =
    asksUnassigned ||
    asksWorkload ||
    asksAssignmentProposal ||
    asksConflict ||
    intent.intent === 'planning' ||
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

  const entityContext = asksEntity ? await getAgentEntityContext(question) : null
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
    ? await getPlanningContext(planningQuestion, resolvedRange)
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
    resultNote: context.limitado ? 'Se muestran propuestas para las primeras 20 visitas.' : undefined,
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
    cliente?: { nombre?: string }
    serviciosPorSucursal?: Record<string, Array<{ tipo?: string; frecuencia?: string; estado?: string }>>
  }
  const groups = context.serviciosPorSucursal || {}
  const branches = Object.entries(groups)

  if (branches.length === 0) {
    return {
      role: 'assistant' as const,
      content: `No encontré servicios contratados con una sucursal asociada para ${context.cliente?.nombre || 'este cliente'}.`,
      sourceLabel: 'Clientes y servicios',
    }
  }

  return {
    role: 'assistant' as const,
    content: `Servicios contratados de ${context.cliente?.nombre || 'este cliente'} por sucursal:`,
    sourceLabel: 'Clientes y servicios',
    structured: {
      type: 'services' as const,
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

  return {
    role: 'assistant',
    content: visits.length
      ? `Encontré ${visits.length} visita${visits.length === 1 ? '' : 's'} en la agenda${rangeLabel}.`
      : `No encontré visitas en la agenda${rangeLabel}.`,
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

const formatConflicts = (conflictContext: unknown): ChatMessage => {
  const context = conflictContext as { conflictos?: Array<Record<string, unknown>> }
  const conflicts = context.conflictos || []
  const cards = conflicts.map((conflict) => {
    const first = (conflict.primera || {}) as Record<string, unknown>
    const second = (conflict.segunda || {}) as Record<string, unknown>
    return {
      técnicos: Array.isArray(conflict.técnicos) ? conflict.técnicos.join(', ') : 'Sin técnico',
      primera: `${first.nombre_cliente || 'Cliente sin dato'} · ${first.fecha_visita || 'Fecha sin dato'}`,
      segunda: `${second.nombre_cliente || 'Cliente sin dato'} · ${second.fecha_visita || 'Fecha sin dato'}`,
    }
  })
  return {
    role: 'assistant',
    content: cards.length ? 'Conflictos de agenda detectados' : 'No se detectaron conflictos de agenda',
    structured: { type: 'conflicts', conflicts: cards },
  }
}

const inferFallbackIntent = (question: string): AssistantIntentResult => {
  const routingQuestion = getRoutingQuestion(question)
  let intent: AssistantIntentName = 'general'
  if (isAssignmentProposalQuestion(routingQuestion)) intent = 'assignment_proposal'
  else if (isUnassignedVisitsQuestion(routingQuestion)) intent = 'unassigned_visits'
  else if (isTechnicianWorkloadQuestion(routingQuestion)) intent = 'technician_workload'
  else if (/conflict|cruce|solapamiento|choque/i.test(routingQuestion)) intent = 'planning_conflicts'
  else if (/servicio|sucursal/i.test(routingQuestion) && /cliente/i.test(routingQuestion)) intent = 'client_services'
  else if (/visitas?/i.test(routingQuestion) && /cliente/i.test(routingQuestion)) intent = 'client_visits'
  else if (/cliente/i.test(routingQuestion)) intent = 'client_profile'
  else if (/técnic|tecnico/i.test(routingQuestion)) intent = 'technician_profile'
  else if (isPlanningQuestion(routingQuestion)) intent = 'planning'
  else if (/cuántos|cuántas|cumplimiento|ingresos|indicadores|dashboard|servicios activos|visitas pendientes/i.test(routingQuestion)) intent = 'dashboard'

  return {
    intent,
    normalizedQuestion: routingQuestion,
    entityType: intent === 'technician_profile' || intent === 'technician_workload' ? 'technician' : 'none',
    entityName: '',
    dateStart: null,
    dateEnd: null,
    needsClarification: false,
    clarifyingQuestion: '',
    generalAnswer: '',
  }
}

const sendMessage = async () => {
  const content = input.value.trim()
  if (!content || isLoading.value) return

  error.value = ''
  input.value = ''
  const conversationHistory = getRecentConversation()
  const routingQuestion = getRoutingQuestion(content)
  messages.value.push({ role: 'user', content })
  await saveConversationHistory()
  await scrollToBottom()
  isLoading.value = true
  loadingStatus.value = 'Preparando la respuesta...'
  try {
    loadingStatus.value = 'Entendiendo tu pregunta...'
    let intent: AssistantIntentResult
    try {
      const classifyIntent = httpsCallable(functions, 'classifyAssistantIntent')
      const classified = await classifyIntent({ message: content, history: conversationHistory }) as { data?: AssistantIntentResult }
      if (!classified.data || !classified.data.intent) throw new Error('Clasificación incompleta')
      intent = classified.data
    } catch (classificationError) {
      console.warn('No se pudo clasificar semánticamente la consulta; se usará la detección local.', classificationError)
      intent = inferFallbackIntent(content)
    }

    const normalizedQuestion = intent.normalizedQuestion?.trim() || routingQuestion
    const entityLabel = intent.entityType === 'client'
      ? 'cliente'
      : intent.entityType === 'technician'
        ? 'técnico'
        : intent.entityType === 'branch'
          ? 'sucursal'
          : ''
    const effectiveQuestion = intent.entityName && entityLabel &&
      !normalizedQuestion.toLocaleLowerCase('es-CO').includes(intent.entityName.toLocaleLowerCase('es-CO'))
      ? `${normalizedQuestion}\n${entityLabel}: ${intent.entityName}`
      : normalizedQuestion
    if (intent.needsClarification) {
      await appendAssistantMessage({
        role: 'assistant',
        content: intent.clarifyingQuestion || '¿Me das un poco más de detalle para consultar la información correcta?',
      })
      return
    }

    if (intent.intent === 'general' && intent.generalAnswer?.trim()) {
      await appendAssistantMessage({ role: 'assistant', content: intent.generalAnswer.trim() })
      return
    }

    const operationalContext: Record<string, unknown> = intent.intent === 'general'
      ? {
        alcance: { rol: authStore.userRole || 'Sin rol', zona: authStore.userZone || 'Sin zona' },
        nota: 'No se consultaron datos operativos para esta conversación.',
      }
      : await getOperationalContext(effectiveQuestion, intent)
    const entityContext = operationalContext.entidadConsultada as
      | { tipo?: string; cliente?: { nombre?: string }; serviciosPorSucursal?: Record<string, Array<{ tipo?: string; frecuencia?: string; estado?: string }>> }
      | null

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
    }) as { data?: { answer?: string } }
    const answer = response.data?.answer?.trim()
    if (!answer) throw new Error('Gemini no devolvió una respuesta.')

    await appendAssistantMessage({ role: 'assistant', content: answer })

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
          <p class="mt-2 max-w-lg text-sm leading-6 text-[var(--shell-muted)]">Consulta visitas, clientes y técnicos de tu zona. Las respuestas muestran los datos disponibles para tu perfil.</p>
          <div class="mt-6 grid w-full gap-2 sm:grid-cols-2">
            <button type="button" class="assistant-suggestion" @click="askSuggestedQuestion('¿Qué visitas tengo hoy?')"><i class="fas fa-calendar-day text-[#b8000b]"></i><span>¿Qué visitas hay hoy?</span></button>
            <button type="button" class="assistant-suggestion" @click="askSuggestedQuestion('¿Qué visitas siguen sin técnico esta semana?')"><i class="fas fa-user-clock text-[#b8000b]"></i><span>Visitas sin técnico esta semana</span></button>
            <button type="button" class="assistant-suggestion" @click="askSuggestedQuestion('¿Cómo está la carga de los técnicos esta semana?')"><i class="fas fa-people-group text-[#b8000b]"></i><span>Carga de los técnicos</span></button>
            <button type="button" class="assistant-suggestion" @click="askSuggestedQuestion('¿Qué servicios tiene un cliente?')"><i class="fas fa-bug text-[#b8000b]"></i><span>Servicios de un cliente</span></button>
          </div>
        </div>
      <div v-for="(message, index) in messages" :key="`${message.role}-${index}`"
        class="assistant-message max-w-[min(94%,58rem)] rounded-xl border px-4 py-3 text-sm whitespace-pre-wrap shadow-sm sm:px-5 sm:py-4"
        :class="message.role === 'user' ? 'assistant-user ml-auto border-red-700 bg-red-700 text-white' : 'mr-auto bg-[var(--shell-surface)] text-[var(--shell-text)]'">
        <template v-if="message.structured?.type === 'visits'">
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
            <p v-if="section.items.length === 0" class="text-xs text-gray-500">
              No hay registros.
            </p>
            <article v-for="(visit, visitIndex) in section.items" :key="`${section.title}-${visitIndex}`"
              class="mb-2 rounded-md border border-white/10 bg-black/20 p-2 last:mb-0">
              <div class="flex items-start justify-between gap-2">
                <p class="font-medium text-gray-100">{{ visit.tipo || 'Tipo sin dato' }}</p>
                <span class="shrink-0 rounded-full bg-yellow-500/15 px-2 py-0.5 text-[10px] text-yellow-300">
                  {{ visit.estado || 'Sin estado' }}
                </span>
              </div>
              <p class="mt-1 text-xs text-gray-300">{{ visit.fechaLegible }}</p>
              <p class="mt-1 text-xs text-gray-400">
                Cliente: {{ visit.cliente || 'Cliente sin dato' }}
              </p>
              <p class="text-xs text-gray-400">
                Sucursal: {{ visit.sucursal || 'Sucursal sin dato' }}
              </p>
              <p v-if="visit.zona" class="text-xs text-gray-500">{{ visit.zona }}</p>
            </article>
          </section>
        </template>
        <template v-else-if="message.structured?.type === 'services'">
          <p class="mb-3 font-semibold text-white">
            Servicios de {{ message.structured.subject }}
          </p>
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

          <div v-if="Object.keys(selectedAssignments).length"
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

          <div v-if="reviewSelection.length" class="mb-3 rounded-md border border-yellow-400/30 bg-yellow-400/10 p-3">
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
                <p class="mt-1 text-xs" :class="candidate.tieneConflicto ? 'text-red-300' : 'text-emerald-300'">
                  {{ candidate.tieneConflicto ? 'Tiene cruce horario' : 'Sin cruce horario detectado' }}
                </p>
                <p v-if="candidate.tieneConflicto && formatCandidateConflicts(candidate.conflictos)"
                  class="mt-1 text-xs text-red-200">
                  {{ formatCandidateConflicts(candidate.conflictos) }}
                </p>
                <button type="button" class="mt-2 rounded px-2 py-1 text-xs font-semibold transition" :class="selectedAssignments[section.key || section.title] === candidate.tecnico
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
        <footer v-if="message.role === 'assistant' && message.queriedAt" class="assistant-message-meta mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--shell-border)] pt-2 text-[10px] text-[var(--shell-muted)]">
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
      <p class="mx-auto mt-2 max-w-4xl text-center text-[10px] leading-4 text-[var(--shell-muted)]">Gemini de Google procesa tu pregunta y el contexto operativo mínimo. SISFUMI filtra del contexto correos, teléfonos, direcciones e identificaciones, y redacta algunos patrones de correo, celular e identificación escritos en la pregunta. En el nivel gratuito, Google puede usar solicitudes y respuestas para mejorar sus productos; evita escribir datos personales sensibles. Tus conversaciones se guardan hasta que las elimines desde el historial. Verifica la información antes de confirmar cambios. <a class="underline" href="https://ai.google.dev/gemini-api/docs/pricing" target="_blank" rel="noopener noreferrer">Ver condiciones de Gemini</a></p>
    </form>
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
