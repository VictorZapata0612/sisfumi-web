<!-- eslint-disable @typescript-eslint/ban-ts-comment -->
<!-- eslint-disable @typescript-eslint/no-explicit-any -->
<script setup lang="ts">
import { ref, onMounted, computed, watch, onUnmounted } from 'vue'
import { usePlanningStore, type Visit, type Technician } from '@/stores/planning'
import { useAuthStore } from '@/stores/auth'
import { useSettingsStore } from '@/stores/settings'
import { storeToRefs } from 'pinia'
import VisitFormModal from '@/components/VisitFormModal.vue'
import PlanningDayAgenda from '@/components/PlanningDayAgenda.vue'
import PlanningVisitDetails from '@/components/PlanningVisitDetails.vue'
import SiigoVisitLinkModal from '@/components/SiigoVisitLinkModal.vue'
import { useToast } from '@/composables/useToast'
import { useDialog } from '@/composables/useDialog'
import { useRoute, useRouter } from 'vue-router'

defineOptions({ name: 'PlanningView' })

const planningStore = usePlanningStore()
const authStore = useAuthStore()
const settingsStore = useSettingsStore()
const { showToast } = useToast()
const { showDialog } = useDialog()
const route = useRoute()
const router = useRouter()
const openedVisitFromUrl = ref<string | null>(null)

// ✅ Mapeo de colores para los técnicos
const googleCalendarColors: Record<string, string> = {
  '1': '#7986cb', // Lavanda
  '2': '#33b679', // Salvia
  '3': '#8e24aa', // Uva
  '4': '#e67c73', // Flamenco
  '5': '#f6c026', // Plátano
  '6': '#f5511d', // Mandarina
  '7': '#039be5', // Pavo real
  '8': '#616161', // Grafito
  '9': '#3f51b5', // Arándano
  '10': '#0b8043', // Albahaca
  '11': '#d60000', // Tomate
}

const { allCalendarEvents, pendingVisits, technicians, needsAuthRefresh } =
  storeToRefs(planningStore)

const currentDate = ref(new Date())
const selectedDate = ref<Date | null>(new Date())
const selectedZone = ref('Todos')
const selectedTechnician = ref('todos')
const calendarStatus = ref('')
const locationFilter = ref('')
const visitSearch = ref('')
const dayEventsStatusFilter = ref<'Todos' | 'Programada' | 'Realizada' | 'Cancelada'>('Todos')
type CalendarView = 'month' | 'week' | 'day' | 'agenda'
const calendarView = ref<CalendarView>('month')
const viewPreferenceKey = () => 'sisfumi:planning:view:' + (authStore.user?.uid ?? 'default')
const defaultZone = () => authStore.userRole?.startsWith('Coordinador') ? authStore.userZone || 'Todos' : 'Todos'
const initialSlot = ref<{ date: string; time: string; technician: string | null } | null>(null)
const selectedCalendarUid = ref('internal')

const showCreateModal = ref(false)
const showEditModal = ref(false)
const showSiigoLinkModal = ref(false)
const editingVisit = ref<any>(null)
const externalEvent = ref<{ title: string; start: Date; end: Date; link?: string }>()
const externalDialog = ref<HTMLDialogElement>()

// --- Nuevos estados para las funcionalidades solicitadas ---
const selectedVisitIds = ref<string[]>([])
const isAssigning = ref(false)
const isSavingVisit = ref(false)
const lastMove = ref<{ id: string; destination: string } | null>(null)
const calendarSyncStatus = ref<'pending' | 'synced' | 'retryable' | 'missing' | 'not-required' | 'linked' | 'unknown'>('pending')
const checkingCalendarSync = ref(false)
const syncMessages = {
  linked: 'Evento vinculado a Google Calendar.',
  pending: 'Google Calendar está procesando el cambio.',
  synced: 'Cambio confirmado en Google Calendar.',
  retryable: 'Google Calendar aún no confirma el cambio. Puedes reintentar.',
  missing: 'El evento figura como eliminado en Google Calendar.',
  'not-required': 'La visita quedó fuera de la sincronización automática.',
  unknown: 'SisFumi guardó el cambio. No se pudo consultar Google Calendar.',
}

async function refreshMoveSync(retry = false) {
  const move = lastMove.value
  if (!move || checkingCalendarSync.value) return
  checkingCalendarSync.value = true
  try {
    const status = await planningStore.checkVisitCalendarSync(move.id, retry)
    if (lastMove.value === move) calendarSyncStatus.value = status || 'unknown'
  } catch {
    if (lastMove.value === move) calendarSyncStatus.value = 'unknown'
  } finally {
    checkingCalendarSync.value = false
  }
}
const isCompleting = ref<string | null>(null)
const canLinkSiigoInvoices = computed(() => ['Administrador', 'Jefe', 'Coordinador Nacional'].includes(authStore.userRole || ''))

// --- Estados UI ---
const showDayDetailsModal = ref(false) // Para móvil
const isMobile = ref(false)

// --- Estados para el tooltip de resumen de eventos ---
const hoveredDay = ref<{ date: Date; events: any[] } | null>(null)
const tooltipPosition = ref({ top: '0px', left: '0px' })
const tooltipTimeout = ref<number | null>(null)

// Detectar móvil
const checkMobile = () => {
  isMobile.value = window.innerWidth < 1024
}

const handleCalendarChange = () => {
  planningStore.selectedCalendarUid = selectedCalendarUid.value
  loadData()
}

onMounted(() => {
  try {
    const preferred = localStorage.getItem(viewPreferenceKey())
    if (preferred === 'month' || preferred === 'week' || preferred === 'day' || preferred === 'agenda') {
      calendarView.value = preferred
    }
  } catch { /* La agenda funciona sin almacenamiento local. */ }
  const requestedDate = route.query.date
  if (typeof requestedDate === 'string') {
    const parsedDate = new Date(requestedDate)
    if (!Number.isNaN(parsedDate.getTime())) {
      currentDate.value = parsedDate
      selectedDate.value = parsedDate
    }
  }
  if (authStore.userRole?.startsWith('Coordinador')) {
    selectedZone.value = authStore.userZone || 'Todos'
    selectedCalendarUid.value = authStore.user?.uid || 'internal'
  }
  // ✅ FIX: fetchIntegrations es admin-only en el backend (403 para el
  // resto de roles). Solo se usa para el selector de calendarios de
  // Administrador/Jefe (ver el v-if de abajo), así que solo se pide para
  // esos roles.
  if (authStore.userRole === 'Administrador' || authStore.userRole === 'Jefe') {
    void settingsStore.fetchIntegrations()
  }
  loadData()

  window.addEventListener('resize', checkMobile)
  checkMobile()
})

onUnmounted(() => {
  window.removeEventListener('resize', checkMobile)
})

const currentMonthDisplay = computed(() =>
  currentDate.value.toLocaleString('es-ES', { month: 'long', year: 'numeric' }),
)

const calendarGridDays = computed(() => {
  const year = currentDate.value.getFullYear()
  const month = currentDate.value.getMonth()
  const days = []

  const firstDay = new Date(year, month, 1)
  const lastDay = new Date(year, month + 1, 0)

  const startDayOfWeek = (firstDay.getDay() + 6) % 7
  const endDayOfWeek = (lastDay.getDay() + 6) % 7

  // Días del mes anterior
  for (let i = startDayOfWeek; i > 0; i--) {
    const date = new Date(year, month, 1 - i)
    days.push({ date, isCurrentMonth: false })
  }

  // Días del mes actual
  for (let i = 1; i <= lastDay.getDate(); i++) {
    const date = new Date(year, month, i)
    days.push({ date, isCurrentMonth: true })
  }

  // Días del mes siguiente
  for (let i = 1; i < 7 - endDayOfWeek; i++) {
    const date = new Date(year, month + 1, i)
    days.push({ date, isCurrentMonth: false })
  }

  return days
})

const daysInWeek = computed(() => {
  const start = selectedDate.value || new Date()
  const dayOfWeek = start.getDay()
  const weekStart = new Date(start)
  weekStart.setDate(start.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1)) // Lunes como inicio de semana

  const weekDays = []
  for (let i = 0; i < 7; i++) {
    const date = new Date(weekStart)
    date.setDate(weekStart.getDate() + i)
    weekDays.push({ date, isCurrentMonth: true })
  }
  return weekDays
})

const normalizeSearch = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const eventLocation = (visit?: Partial<Visit>) => visit?.sucursal || visit?.ubicacion || 'Sede Principal'
const locations = computed(() => [...new Set(allCalendarEvents.value
  .filter(event => event.source === 'internal').map(event => eventLocation(event.extendedProps as Visit)))]
  .sort((a, b) => a.localeCompare(b, 'es')))
const calendarFilters = computed(() => [
  { label: 'Zona', value: selectedZone.value === 'Todos' ? '' : selectedZone.value, clear: () => {
    if (selectedZone.value === defaultZone()) return
    selectedZone.value = defaultZone()
    loadData()
  }, removable: selectedZone.value !== defaultZone() },
  { label: 'Técnico', value: selectedTechnician.value === 'todos' ? '' : selectedTechnician.value, clear: () => { selectedTechnician.value = 'todos' }, removable: true },
  { label: 'Sede', value: locationFilter.value, clear: () => { locationFilter.value = '' }, removable: true },
  { label: 'Estado', value: calendarStatus.value, clear: () => { calendarStatus.value = '' }, removable: true },
].filter(filter => filter.value))

function clearCalendarFilters() {
  calendarFilters.value.forEach(filter => filter.clear())
  visitSearch.value = ''
  dayEventsStatusFilter.value = 'Todos'
}

const visibleEvents = computed(() => {
  const location = locationFilter.value
  const terms = normalizeSearch(visitSearch.value).split(/\s+/).filter(Boolean)
  return allCalendarEvents.value.filter((event) => {
    if (event.source === 'google') return !calendarStatus.value && !location &&
      selectedTechnician.value === 'todos' && terms.every(term => normalizeSearch(event.title).includes(term))
    const visit = event.extendedProps as Visit
    const searchable = normalizeSearch([event.title, visit?.nombre_cliente, eventLocation(visit), visit?.ubicacion, visit?.tipo_visita].join(' '))
    return (selectedTechnician.value === 'todos' || visit?.fumigadores_asignados?.includes(selectedTechnician.value)) &&
      (!calendarStatus.value || visit?.estado_visita === calendarStatus.value) &&
      (!location || eventLocation(visit) === location) && terms.every(term => searchable.includes(term))
  }).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())
})

const agendaEvents = computed(() => visibleEvents.value.filter((event) => {
  const date = new Date(event.start)
  return date.getMonth() === currentDate.value.getMonth() && date.getFullYear() === currentDate.value.getFullYear()
}))

const eventsByDay = computed(() => {
  const days = new Map<string, (typeof visibleEvents.value)>()
  for (const event of visibleEvents.value) {
    const key = new Date(event.start).toDateString()
    const entries = days.get(key) ?? []
    entries.push(event)
    days.set(key, entries)
  }
  return days
})

const operationalDays = computed(() => {
  const result = new Map<string, { scheduled: number; completed: number; unassigned: number; minutes: number }>()
  for (const [key, events] of eventsByDay.value) {
    const totals = { scheduled: 0, completed: 0, unassigned: 0, minutes: 0 }
    for (const event of events) {
      if (event.source !== 'internal') continue
      const visit = event.extendedProps as Visit
      if (visit.estado_visita === 'Realizada') totals.completed++
      if (visit.estado_visita !== 'Programada') continue
      totals.scheduled++
      if (!visit.fumigadores_asignados?.length) totals.unassigned++
      totals.minutes += Math.max(0, (+new Date(event.end) - +new Date(event.start)) / 60000)
    }
    result.set(key, totals)
  }
  return result
})

function workloadLabel(minutes: number) {
  const whole = Math.round(minutes)
  return [Math.floor(whole / 60) ? Math.floor(whole / 60) + ' h' : '', whole % 60 ? whole % 60 + ' min' : ''].filter(Boolean).join(' ') || '0 h'
}

type ConflictVisit = { id: string; title: string; start: Date; end: Date; extendedProps: Visit }
const conflictDialog = ref<HTMLDialogElement>()
const conflictPairs = computed(() => {
  const activeByTechnician = new Map<string, ConflictVisit[]>()
  const pairs = new Map<string, { visits: [ConflictVisit, ConflictVisit]; technicians: string[] }>()
  const events = allCalendarEvents.value
    .filter(event => event.source === 'internal' && event.extendedProps?.estado_visita === 'Programada' && +event.end > +event.start)
    .sort((a, b) => +a.start - +b.start || a.id.localeCompare(b.id)) as ConflictVisit[]

  for (const visit of events) {
    for (const technician of new Set(visit.extendedProps.fumigadores_asignados || [])) {
      if (!technician?.trim()) continue
      const overlapping = (activeByTechnician.get(technician) || []).filter(other => +other.end > +visit.start)
      for (const other of overlapping) {
        const key = other.id + '/' + visit.id
        const pair = pairs.get(key) || { visits: [other, visit], technicians: [] }
        pair.technicians.push(technician)
        pairs.set(key, pair)
      }
      overlapping.push(visit)
      activeByTechnician.set(technician, overlapping)
    }
  }
  return [...pairs.values()]
})

const visibleConflictIds = computed(() => {
  const events = calendarView.value === 'day' ? filteredSelectedDateEvents.value
    : calendarView.value === 'week' ? daysInWeek.value.flatMap(({ date }) => eventsByDay.value.get(date.toDateString()) ?? [])
      : agendaEvents.value
  return new Set(events.map(event => event.id))
})

const visibleConflictPairs = computed(() => conflictPairs.value.filter(pair =>
  pair.visits.some(visit => visibleConflictIds.value.has(visit.id)),
))
const conflictingVisitCount = computed(() => new Set(visibleConflictPairs.value.flatMap(pair =>
  pair.visits.filter(visit => visibleConflictIds.value.has(visit.id)).map(visit => visit.id),
)).size)
const conflictDateFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short',
})

function openConflictVisit(visit: ConflictVisit) {
  conflictDialog.value?.close()
  showAgendaVisit(visit)
}


const isToday = (day: Date) => {
  const today = new Date()
  return (
    day.getDate() === today.getDate() &&
    day.getMonth() === today.getMonth() &&
    day.getFullYear() === today.getFullYear()
  )
}

const selectedDateEvents = computed(() =>
  selectedDate.value ? eventsByDay.value.get(selectedDate.value.toDateString()) ?? [] : [],
)

const filteredSelectedDateEvents = computed(() => {
  if (dayEventsStatusFilter.value === 'Todos') {
    return selectedDateEvents.value
  }
  return selectedDateEvents.value.filter((event) => {
    if (event.source === 'google') {
      return false
    }
    return event.extendedProps?.estado_visita === dayEventsStatusFilter.value
  })
})

const statusCounts = computed(() => {
  const counts = {
    Todos: selectedDateEvents.value.length,
    Programada: 0,
    Realizada: 0,
    Cancelada: 0,
  }
  selectedDateEvents.value.forEach((event) => {
    if (event.source === 'internal') {
      const status = event.extendedProps?.estado_visita
      if (status && counts.hasOwnProperty(status)) {
        ;(counts as any)[status]++
      }
    }
  })
  return counts
})

const getTechnicianColor = (techName: string | undefined): string => {
  if (!techName) return '#4a5568'
  const technician = (technicians.value as Technician[]).find(
    (t: any) => t.nombreCompleto === techName,
  )
  if (technician) {
    if (technician.color) return technician.color
    if (technician.googleColorId) return googleCalendarColors[technician.googleColorId] || '#4a5568'
  }
  return '#4a5568'
}

const visitTimeFormatter = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: false })
const visitDayFormatter = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' })
function formatVisitRange(event: { start: string | Date; end?: string | Date }) {
  const start = new Date(event.start)
  if (!Number.isFinite(start.getTime())) return '—'
  const startLabel = visitTimeFormatter.format(start)
  if (!event.end) return startLabel
  const end = new Date(event.end)
  if (!(end.getTime() > start.getTime())) return startLabel
  const endDay = visitDayFormatter.format(end)
  return startLabel + ' – ' + visitTimeFormatter.format(end) +
    (endDay === visitDayFormatter.format(start) ? '' : ' (' + endDay + ')')
}

const getEventStyle = (event: any) => {
  const backgroundColor =
    event.source === 'google'
      ? '#f59e0b'
      : getTechnicianColor(event.extendedProps?.fumigadores_asignados?.[0]) || '#4a5568'

  let height = 'auto'
  if (event.start && event.end) {
    const start = new Date(event.start)
    const end = new Date(event.end)
    const durationInMinutes = (end.getTime() - start.getTime()) / (1000 * 60)
    const calculatedHeight = Math.max(40, Math.min(durationInMinutes * 1.5, 400))
    height = `${calculatedHeight}px`
  }

  return { backgroundColor, height, minHeight: '40px' }
}

const loadData = () => {
  planningStore.selectedCalendarUid = selectedCalendarUid.value
  const dateRange =
    calendarView.value === 'week'
      ? (() => {
          const referenceDate = selectedDate.value || currentDate.value
          const weekStart = new Date(referenceDate)
          const dayOfWeek = weekStart.getDay()
          weekStart.setDate(weekStart.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1))
          weekStart.setHours(0, 0, 0, 0)
          const weekEnd = new Date(weekStart)
          weekEnd.setDate(weekEnd.getDate() + 7)

          return {
            startDateISO: weekStart.toISOString(),
            endDateISO: weekEnd.toISOString(),
          }
        })()
      : undefined

  planningStore.fetchPlanningData(
    currentDate.value.getFullYear(),
    currentDate.value.getMonth(),
    selectedZone.value,
    selectedCalendarUid.value,
    dateRange,
  )
}

watch(calendarView, () => {
  try {
    localStorage.setItem(viewPreferenceKey(), calendarView.value)
  } catch { /* La preferencia queda en esta sesión. */ }
  loadData()
})

watch(
  () => planningStore.lastSyncUpdate,
  (newVal, oldVal) => {
    if (newVal > oldVal) {
      loadData()
    }
  },
)

watch(needsAuthRefresh, (newVal) => {
  if (newVal) {
    showDialog({
      appearance: 'planning',
      title: 'Reconexión Necesaria',
      message:
        'Tu conexión con Google Calendar ha expirado. Por favor, vuelve a conectar tu cuenta.',
      isConfirmation: true,
      confirmationText: 'Reconectar',
      onConfirm: () => {
        if (authStore.user?.uid) {
          authStore.connectGoogleAccount(import.meta.env.VITE_GOOGLE_CLIENT_ID, authStore.user.uid)
        }
      },
    })
  }
})

function movePeriod(offset: number) {
  const reference = selectedDate.value || currentDate.value
  if (calendarView.value === 'week' || calendarView.value === 'day') {
    const next = new Date(reference)
    next.setDate(next.getDate() + offset * (calendarView.value === 'week' ? 7 : 1))
    selectedDate.value = next
    const sameMonth = next.getMonth() === currentDate.value.getMonth() &&
      next.getFullYear() === currentDate.value.getFullYear()
    currentDate.value = next
    if (calendarView.value === 'day' && sameMonth) return
  } else {
    const next = new Date(currentDate.value.getFullYear(), currentDate.value.getMonth() + offset, 1)
    selectedDate.value = next
    currentDate.value = next
  }
  planningStore.clearCalendarData()
  loadData()
}

const periodLabel = computed(() => {
  const format = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })
  if (calendarView.value === 'day' && selectedDate.value) return format.format(selectedDate.value)
  if (calendarView.value === 'week') {
    const first = daysInWeek.value[0]?.date
    const last = daysInWeek.value[6]?.date
    if (first && last) return format.format(first) + ' – ' + format.format(last)
  }
  return currentMonthDisplay.value
})

const selectDay = (day: { date: Date; isCurrentMonth?: boolean }) => {
  if (!day.isCurrentMonth) {
    currentDate.value = new Date(day.date.getFullYear(), day.date.getMonth(), 1)
    selectedDate.value = day.date
    loadData()
  } else {
    selectedDate.value = day.date
  }

  // ✅ MOBILE: Abrir modal al seleccionar día
  if (isMobile.value) {
    showDayDetailsModal.value = true
  }
}

const goToToday = () => {
  const today = new Date()
  selectedDate.value = today
  currentDate.value = today
  loadData()
}

const openCreateModal = () => {
  if (!authStore.canAccess('planeacion', 'create')) return
  initialSlot.value = null
  editingVisit.value = null
  showCreateModal.value = true
}

function createFromSlot(start: Date, technician: string | null) {
  openCreateModal()
  if (!showCreateModal.value) return
  initialSlot.value = { date: colombiaDate.format(start), time: visitTimeFormatter.format(start), technician }
}

function showGoogleEventDetails(event: any) {
  let link: string | undefined
  try {
    const target = new URL(event.extendedProps?.htmlLink)
    if (target.protocol === 'https:' && ['calendar.google.com', 'www.google.com'].includes(target.hostname)) link = target.href
  } catch {
    // Los eventos sin vínculo siguen mostrando su horario.
  }
  externalEvent.value = { title: event.title, start: new Date(event.start), end: new Date(event.end), link }
  showDayDetailsModal.value = false
  externalDialog.value?.showModal()
}

const openEditModal = (event: any) => {
  if (event.source === 'google') {
    showGoogleEventDetails(event)
    return
  }
  const visitWithHistory = { ...event, history: [] }
  planningStore
    .fetchVisitHistory(event.id)
    .then((history) => {
      if (editingVisit.value?.id === event.id) editingVisit.value.history = history
    })
  editingVisit.value = visitWithHistory

  // Cerrar modal de detalles si está abierto (móvil)
  showDayDetailsModal.value = false

  showEditModal.value = true
}

const focusedVisitId = ref<string | null>(null)
const focusedVisit = computed(() =>
  planningStore.monthlyVisits.find(visit => visit.id === focusedVisitId.value) ??
  planningStore.pendingVisits.find(visit => visit.id === focusedVisitId.value),
)
const focusedEvent = computed(() =>
  allCalendarEvents.value.find(event => event.source === 'internal' && event.id === focusedVisitId.value),
)
const focusedRange = computed(() => {
  if (focusedEvent.value) return formatVisitRange(focusedEvent.value)
  const visit = focusedVisit.value
  if (!visit) return ''
  const start = new Date(visit.fecha_visita)
  return formatVisitRange({ start, end: new Date(+start + (visit.duracion_minutos || 60) * 60_000) })
})

function showAgendaVisit(event: { id: string; source?: 'internal' | 'google' }) {
  if (event.source === 'google') {
    openEditModal(event)
    return
  }
  showDayDetailsModal.value = false
  hoveredDay.value = null
  focusedVisitId.value = event.id
}

function editFocusedVisit() {
  const visit = focusedEvent.value ?? focusedVisit.value
  if (visit) openEditModal(visit)
}

function previewAgendaMove(event: { id: string; start: Date; end: Date; extendedProps?: Partial<Visit> }, start: Date, names: string[]) {
  if (!authStore.canAccess('planeacion', 'edit') || planningStore.loading || !event.extendedProps) return
  openEditModal({
    ...event,
    start,
    end: new Date(+start + (+event.end - +event.start)),
    extendedProps: {
      ...event.extendedProps,
      fecha_visita: start.toISOString(),
      fumigadores_asignados: names,
    },
  })
}

watch(
  () => [route.query.visitIdToOpen, planningStore.monthlyVisits, planningStore.pendingVisits],
  ([visitId]) => {
    if (typeof visitId !== 'string' || !visitId || openedVisitFromUrl.value === visitId) return
    const visit = [...planningStore.monthlyVisits, ...planningStore.pendingVisits].find(
      (item) => item.id === visitId,
    )
    if (!visit) return
    openedVisitFromUrl.value = visitId
    openEditModal(visit)
    void router.replace({
      query: { ...route.query, visitIdToOpen: undefined, date: undefined },
    })
  },
  { immediate: true },
)

const originalVisit = computed(() => {
  const id = editingVisit.value?.id
  return planningStore.monthlyVisits.find(visit => visit.id === id) ||
    planningStore.pendingVisits.find(visit => visit.id === id) || null
})

const handleSaveVisit = async (visitData: any) => {
  if (isSavingVisit.value) return
  isSavingVisit.value = true
  try {
    const original = originalVisit.value
    const start = new Date(visitData.fecha_visita)
    const duration = Number(visitData.duracion_minutos) || 60
    const names: string[] = visitData.fumigadores_asignados || []
    const moved = original && (
      +new Date(original.fecha_visita) !== +start ||
      (original.duracion_minutos || 60) !== duration ||
      JSON.stringify([...(original.fumigadores_asignados || [])].sort()) !== JSON.stringify([...names].sort()) ||
      original.ubicacion !== visitData.ubicacion
    )
    await planningStore.saveVisit(visitData)
    if (moved) {
      const end = new Date(+start + duration * 60000)
      lastMove.value = {
        id: visitData.id,
        destination: [visitDayFormatter.format(start), formatVisitRange({ start, end }), eventLocation(visitData), names.join(', ') || 'Sin técnico'].join(' · '),
      }
      calendarSyncStatus.value = 'pending'
      void refreshMoveSync()
    }
    showToast({ title: 'Éxito', message: 'Visita guardada correctamente.', type: 'success' })
    showCreateModal.value = false
    showEditModal.value = false
    loadData()
  } catch (error: any) {
    showToast({
      title: 'Error',
      message: `No se pudo guardar la visita: ${error.message}`,
      type: 'error',
    })
  } finally {
    isSavingVisit.value = false
  }
}

const handleDeleteVisit = async (visitId: string) => {
  showDialog({
    appearance: 'planning',
    title: 'Confirmar Eliminación',
    message: '¿Está seguro de que desea eliminar esta visita?',
    isConfirmation: true,
    confirmationText: 'Sí, Eliminar',
    async onConfirm() {
      try {
        await planningStore.deleteVisit(visitId)

        // CORRECCIÓN: Quitamos el .value y tipamos explícitamente 'v'
        planningStore.monthlyVisits = planningStore.monthlyVisits.filter(
          (v: Visit) => v.id !== visitId,
        )
        // Hacemos lo mismo con pendingVisits por si acaso
        planningStore.pendingVisits = planningStore.pendingVisits.filter(
          (v: Visit) => v.id !== visitId,
        )

        showToast({ title: 'Éxito', message: 'Visita eliminada.', type: 'success' })
        showEditModal.value = false

        loadData()
      } catch (error: any) {
        showToast({ title: 'Error', message: error.message, type: 'error' })
      }
    },
  })
}

const handleBatchAssign = () => {
  if (isAssigning.value || !selectedVisitIds.value.length || !authStore.canAccess('planeacion', 'edit')) return
  const selectedTechnicians: string[] = []
  const visitIds = [...selectedVisitIds.value]
  showDialog({
    appearance: 'planning',
    title: 'Reasignar visitas seleccionadas',
    message: `Los técnicos elegidos reemplazarán la asignación de las ${visitIds.length} visitas seleccionadas. Se conservarán sus horarios.`,
    isConfirmation: true,
    confirmationText: 'Guardar asignación',
    technicianSelection: {
      available: technicians.value,
      selected: selectedTechnicians,
    },
    async onConfirm() {
      if (selectedTechnicians.length === 0) return
      isAssigning.value = true
      try {
        await planningStore.batchAssignVisits(visitIds, selectedTechnicians)
        showToast({ title: 'Éxito', message: 'Asignación completada.', type: 'success' })
        selectedVisitIds.value = []
        loadData()
      } catch (error: any) {
        showToast({ title: 'Error', message: error.message, type: 'error' })
      } finally {
        isAssigning.value = false
      }
    },
  })
}

const showTooltip = (event: MouseEvent, day: { date: Date }) => {
  if (isMobile.value) return // No tooltip on mobile

  if (tooltipTimeout.value) clearTimeout(tooltipTimeout.value)
  const events = eventsByDay.value.get(day.date.toDateString()) ?? []
  if (events.length > 0) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    // Ajustar posición para que no se salga
    let left = rect.right + 10
    if (left + 220 > window.innerWidth) left = rect.left - 230

    tooltipPosition.value = {
      top: `${rect.top + window.scrollY}px`,
      left: `${left}px`,
    }
    hoveredDay.value = { date: day.date, events }
  }
}

const hideTooltip = () => {
  tooltipTimeout.value = window.setTimeout(() => {
    hoveredDay.value = null
  }, 200)
}

const isCompletingDay = ref(false)
const colombiaDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
})
const selectedDayKey = computed(() => {
  const date = selectedDate.value
  if (!date) return null
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
})
watch([selectedDayKey, selectedZone, selectedCalendarUid, selectedTechnician, locationFilter, calendarStatus, visitSearch, dayEventsStatusFilter, calendarView], () => {
  selectedVisitIds.value = []
  focusedVisitId.value = null
})

const scheduledDayCount = computed(() => planningStore.monthlyVisits.filter(visit =>
  visit.estado_visita === 'Programada' && visit.zona &&
  (selectedZone.value === 'Todos' || visit.zona === selectedZone.value) &&
  colombiaDate.format(new Date(visit.fecha_visita)) === selectedDayKey.value,
).length)
const canCompleteDay = computed(() => authStore.canAccess('planeacion', 'edit') && scheduledDayCount.value > 0)

const isPreviewingDay = ref(false)

async function handleCompleteDay() {
  const date = selectedDayKey.value
  const selected = selectedDate.value
  if (!date || !selected || !canCompleteDay.value || isPreviewingDay.value || isCompletingDay.value || planningStore.loading) return
  const zone = selectedZone.value
  const dayLabel = selected.toLocaleDateString('es-CO', { dateStyle: 'long' })
  isPreviewingDay.value = true
  let review
  try {
    review = await planningStore.previewVisitsByDay(date, zone)
    if (!Array.isArray(review.visitIds) || !Number.isInteger(review.unassignedCount)) {
      throw new Error('La respuesta de Firebase no incluye la revisión previa.')
    }
  } catch (error: unknown) {
    showToast({
      title: 'No se pudo revisar el cierre del día',
      message: error instanceof Error ? error.message : 'Intenta nuevamente.',
      type: 'error',
    })
    return
  } finally {
    isPreviewingDay.value = false
  }
  if (date !== selectedDayKey.value || zone !== selectedZone.value) return
  const { visitIds, unassignedCount } = review
  if (!visitIds.length) {
    showToast({ title: 'Sin visitas programadas', message: 'La fecha y la zona elegidas ya están al día.', type: 'info' })
    loadData()
    return
  }
  showDialog({
    appearance: 'planning',
    title: 'Marcar visitas del día como realizadas',
    message: `Fecha: ${dayLabel}. Zona: ${zone === 'Todos' ? 'Todas las zonas disponibles' : zone}. Visitas por marcar como realizadas: ${visitIds.length}. Sin técnico: ${unassignedCount}. Las visitas sin técnico también se incluyen.`,
    isConfirmation: true,
    confirmationText: 'Marcar como realizadas',
    async onConfirm() {
      if (isCompletingDay.value) return
      isCompletingDay.value = true
      try {
        const count = await planningStore.completeVisitsByDay(date, zone, visitIds)
        showToast({
          title: count ? 'Visitas actualizadas' : 'Sin visitas pendientes',
          message: count === 1 ? 'Se marcó 1 visita como realizada.'
            : count ? `Se marcaron ${count} visitas como realizadas.` : 'Ya no hay visitas programadas para este día.',
          type: count ? 'success' : 'info',
        })
      } catch (error: unknown) {
        showToast({
          title: 'No se pudo completar la operación',
          message: error instanceof Error ? error.message : 'Revisa el estado de las visitas en Planeación.',
          type: 'error',
        })
      } finally {
        loadData()
        isCompletingDay.value = false
      }
    },
  })
}

const handleQuickComplete = (visit: Visit) => {
  showDialog({
    appearance: 'planning',
    title: 'Completar Visita',
    message: `¿Marcar visita a "${visit.nombre_cliente}" como "Realizada"?`,
    isConfirmation: true,
    confirmationText: 'Sí, Completar',
    async onConfirm() {
      isCompleting.value = visit.id // @ts-ignore
      try {
        await planningStore.quickCompleteVisit(visit.id) // @ts-ignore
        const eventToUpdate = allCalendarEvents.value.find((e) => e.id === visit.id)
        if (eventToUpdate && eventToUpdate.source === 'internal') {
          eventToUpdate.extendedProps.estado_visita = 'Realizada'
        }
        showToast({ title: 'Éxito', message: 'Visita completada.', type: 'success' })
      } catch (error: any) {
        showToast({ title: 'Error', message: error.message, type: 'error' })
      } finally {
        isCompleting.value = null
      }
    },
  })
}
</script>

<template>
  <div class="planning-page space-y-4">
    <!-- Header Responsive -->
    <header
      class="planning-header flex flex-wrap items-center justify-between gap-4 py-2"
    >
      <div>
        <h1 class="flex items-center gap-3 text-2xl font-extrabold sm:text-3xl">
          <span class="planning-icon grid size-11 place-items-center rounded-xl text-xl"><i class="fas fa-calendar-alt" aria-hidden="true"></i></span>
          Planeación
          <button
            @click="loadData"
            class="text-sm bg-[var(--shell-surface)] p-2 rounded-full hover:text-[#d60000] transition-colors"
            title="Recargar"
          >
            <i class="fas fa-sync-alt"></i>
          </button>
        </h1>
        <p class="text-sm text-[var(--shell-muted)] mt-1">Gestión de agenda y rutas</p>
      </div>

      <button v-if="canLinkSiigoInvoices" type="button" class="planning-secondary shrink-0" @click="showSiigoLinkModal = true">
        <i class="fas fa-link mr-2" aria-hidden="true"></i>Vincular factura Siigo
      </button>

        <button v-if="authStore.canAccess('planeacion', 'create')"
          @click="openCreateModal"
          class="planning-primary shrink-0"
        >
          <i class="fas fa-plus mr-2"></i>Nueva Visita
        </button>

      <!-- Botonera Acciones en Bloque -->
      <div
        v-if="selectedVisitIds.length > 0 && authStore.canAccess('planeacion', 'edit')"
        class="flex items-center gap-2 bg-blue-900/30 p-2 rounded-lg border border-blue-500/50 w-full md:w-auto justify-between"
      >
        <span class="text-sm font-bold text-blue-200 px-2"
          >{{ selectedVisitIds.length }} seleccionadas</span
        >
        <div class="flex gap-2">
          <button
            @click="handleBatchAssign"
            class="btn btn-primary bg-blue-600 hover:bg-blue-700 text-xs py-1.5"
            :disabled="isAssigning"
          >
            <i v-if="isAssigning" class="fas fa-spinner fa-spin mr-1"></i>
            <i v-else class="fas fa-users mr-1"></i> Reasignar seleccionadas
          </button>
          <button type="button" aria-label="Limpiar selección de visitas" @click="selectedVisitIds = []" class="btn btn-icon btn-danger text-xs py-1.5">
            <i class="fas fa-times"></i>
          </button>
        </div>
      </div>

      <!-- Filtros Responsivos -->
      <div class="planning-panel planning-filters w-full p-3">
        <input v-model="visitSearch" type="search" aria-label="Buscar visitas"
          class="input-field-dark  text-sm" placeholder="Buscar cliente, sede o servicio" />
        <select
          v-model="selectedZone" aria-label="Zona"
          @change="loadData"
          class="input-field-dark text-sm py-1.5 w-full sm:w-auto"
        >
          <option value="Todos">Todas las Zonas</option>
          <option v-for="zone in settingsStore.businessData.businessZones" :key="zone.name" :value="zone.name">{{ zone.name }}</option>
        </select>

        <select
          v-model="selectedTechnician" aria-label="Técnico"
          class="input-field-dark text-sm py-1.5 w-full sm:w-auto"
        >
          <option value="todos">Todos los Técnicos</option>
          <option v-for="tech in technicians" :key="tech.id" :value="tech.nombreCompleto">
            {{ tech.nombreCompleto }}
          </option>
        </select>

        <!-- ✅ NUEVO: Selector de Calendario para Admins/Jefes -->
        <div v-if="authStore.userRole === 'Administrador' || authStore.userRole === 'Jefe'">
          <select
            id="calendarAccountSelector" aria-label="Calendario"
            v-model="selectedCalendarUid"
            @change="handleCalendarChange"
            class="input-field-dark text-sm py-1.5 w-full sm:w-auto"
          >
            <option value="internal">Calendario de la Aplicación</option>
            <option
              v-for="coord in settingsStore.integrations"
              :key="coord.uid"
              :value="coord.uid"
              :data-zona="coord.zona"
            >
              {{ coord.googleUserName }}
            </option>
          </select>
        </div>


        <select v-model="locationFilter" aria-label="Sede" class="input-field-dark text-sm">
          <option value="">Todas las sedes</option>
          <option v-if="locationFilter && !locations.includes(locationFilter)" :value="locationFilter">{{ locationFilter }}</option>
          <option v-for="location in locations" :key="location" :value="location">{{ location }}</option>
        </select>
        <select v-model="calendarStatus" aria-label="Estado de la visita" class="input-field-dark text-sm">
          <option value="">Todos los estados</option>
          <option v-for="status in ['Programada', 'Realizada', 'Cancelada']" :key="status">{{ status }}</option>
        </select>

      </div>
      <div v-if="calendarFilters.length || visitSearch" class="flex w-full flex-wrap items-center gap-2">
        <template v-for="filter in calendarFilters" :key="filter.label">
          <button v-if="filter.removable" type="button" class="day-count rounded-full px-2 py-1 text-xs"
            :aria-label="'Quitar filtro de ' + filter.label" @click="filter.clear()">
            {{ filter.label }}: {{ filter.value }} <span aria-hidden="true">×</span>
          </button>
          <span v-else class="text-xs text-[var(--shell-muted)]">{{ filter.label }}: {{ filter.value }}</span>
        </template>
        <button v-if="visitSearch || calendarFilters.some(filter => filter.removable)" type="button"
          class="text-xs font-semibold text-[#b8000b] underline dark:text-red-400" @click="clearCalendarFilters">Limpiar filtros</button>
      </div>
    </header>

    <section v-if="lastMove" class="planning-panel flex flex-wrap items-center gap-3 p-3 text-sm" aria-label="Resultado de la reprogramación">
      <div class="min-w-0 flex-1 break-words" role="status">
        <p class="font-bold">Movimiento guardado · {{ lastMove.destination }}</p>
        <p class="text-xs text-[var(--shell-muted)]">{{ syncMessages[calendarSyncStatus] }}</p>
      </div>
      <button v-if="calendarSyncStatus === 'retryable'" type="button" class="planning-primary"
        :disabled="checkingCalendarSync" @click="refreshMoveSync(true)">Reintentar sincronización</button>
      <button v-else-if="calendarSyncStatus === 'pending' || calendarSyncStatus === 'unknown'" type="button"
        class="text-xs font-bold underline" :disabled="checkingCalendarSync" @click="refreshMoveSync()">
        {{ checkingCalendarSync ? 'Consultando…' : 'Comprobar sincronización' }}
      </button>
      <button type="button" aria-label="Cerrar resultado de la reprogramación" class="px-2 py-1" @click="lastMove = null">×</button>
    </section>
    <div v-if="planningStore.loading" role="status" class="text-sm text-[var(--shell-muted)]">
      Cargando visitas…
    </div>
    <p v-if="planningStore.calendarLoading" role="status" class="text-sm text-[var(--shell-muted)]">
      Sincronizando Google Calendar…
    </p>
    <div v-if="planningStore.error || planningStore.calendarError || planningStore.clientsError" role="alert" class="text-sm">
      <p v-if="planningStore.error">{{ planningStore.error }}</p>
      <p v-if="planningStore.calendarError">No se pudo cargar Google Calendar.</p>
      <p v-if="planningStore.clientsError">No se pudo cargar el catálogo para el formulario de visitas.</p>
      <button type="button" class="font-semibold underline" @click="loadData">Reintentar</button>
    </div>
    <p v-if="(showCreateModal || showEditModal) && !planningStore.clientsReady && planningStore.clientsLoading" role="status" class="text-sm">
      Cargando el formulario de visita…
    </p>

    <!-- Contenido Principal (Grid Adaptable) -->
    <main class="planning-layout">
      <!-- Columna Izquierda: Calendario -->
      <div
        class="planning-panel calendar-panel flex min-w-0 flex-col overflow-hidden"
        :class="{ 'self-start': calendarView === 'month' }"
      >
        <!-- Toolbar Calendario -->
        <div
          class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--shell-border)] p-3"
        >
          <div class="flex items-center gap-2 bg-[var(--shell-input)] p-1 rounded-lg shrink-0">
            <button type="button" @click="movePeriod(-1)" aria-label="Periodo anterior" class="p-2 hover:text-white text-[var(--shell-muted)]">
              <i class="fas fa-chevron-left"></i>
            </button>
            <span class="min-w-32 px-1 text-center font-bold capitalize select-none text-sm md:text-base">{{
              periodLabel
            }}</span>
            <button type="button" @click="movePeriod(1)" aria-label="Periodo siguiente" class="p-2 hover:text-white text-[var(--shell-muted)]">
              <i class="fas fa-chevron-right"></i>
            </button>
          </div>

          <div class="flex gap-2 bg-[var(--shell-input)] p-1 rounded-lg text-xs font-medium shrink-0">
            <button
              type="button" :aria-pressed="calendarView === 'month'" @click="calendarView = 'month'"
              class="px-3 py-1.5 rounded transition-colors"
              :class="
                calendarView === 'month'
                  ? 'bg-[#d60000] text-white shadow'
                  : 'text-[var(--shell-muted)] hover:text-white'
              "
            >
              Mes
            </button>
            <button
              type="button" :aria-pressed="calendarView === 'week'" @click="calendarView = 'week'"
              class="px-3 py-1.5 rounded transition-colors"
              :class="
                calendarView === 'week'
                  ? 'bg-[#d60000] text-white shadow'
                  : 'text-[var(--shell-muted)] hover:text-white'
              "
            >
              Semana
            </button>
            <button
              type="button" :aria-pressed="calendarView === 'day'" @click="calendarView = 'day'"
              class="px-3 py-1.5 rounded transition-colors"
              :class="calendarView === 'day' ? 'bg-[#d60000] text-white shadow' : 'text-[var(--shell-muted)] hover:text-white'"
            >
              Día
            </button>
            <button
              type="button" :aria-pressed="calendarView === 'agenda'" @click="calendarView = 'agenda'"
              class="px-3 py-1.5 rounded transition-colors"
              :class="
                calendarView === 'agenda'
                  ? 'bg-[#d60000] text-white shadow'
                  : 'text-[var(--shell-muted)] hover:text-white'
              "
            >
              Agenda
            </button>
          </div>

          <button
            @click="goToToday"
            class="text-xs text-[#d60000] hover:text-red-400 font-bold underline shrink-0"
          >
            Ir a Hoy
          </button>
        </div>

        <div v-if="conflictingVisitCount" class="conflict-bar flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
          <span class="font-semibold">
            <i class="fas fa-exclamation-triangle mr-1" aria-hidden="true"></i>
            {{ conflictingVisitCount }} {{ conflictingVisitCount === 1 ? 'visita con solapamiento' : 'visitas con solapamientos' }}
          </span>
          <button type="button" class="rounded-md border border-current px-2.5 py-1 text-xs font-bold hover:underline"
            aria-haspopup="dialog" @click="conflictDialog?.showModal()">Revisar solapamientos</button>
        </div>

        <!-- Vista MES -->
        <div v-if="calendarView === 'month'" class="flex flex-col">
          <!-- Días Semana -->
          <div
            class="grid grid-cols-7 border-b border-[var(--shell-border)] bg-[var(--shell-surface)] text-center py-2 shrink-0"
          >
            <span
              v-for="day in ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']"
              :key="day"
              class="text-xs font-bold text-[var(--shell-muted)] uppercase"
              >{{ day }}</span
            >
          </div>

          <!-- Grid Días -->
          <div class="month-grid grid grid-cols-7">
            <div
              v-for="(day, index) in calendarGridDays"
              :key="index"
              @click="selectDay(day)"
              @mouseenter="showTooltip($event, day)"
              @mouseleave="hideTooltip"
              class="month-cell min-w-0 cursor-pointer"
              :class="{
                'bg-[var(--shell-input)]': !day.isCurrentMonth,
                'ring-1 ring-inset ring-[#d60000]/50 bg-red-900/10':
                  selectedDate?.toDateString() === day.date.toDateString(),
              }"
            >
              <button type="button" @click.stop="selectDay(day)"
              :aria-label="day.date.toLocaleDateString('es-CO', { dateStyle: 'full' }) + ' · ' + (eventsByDay.get(day.date.toDateString())?.length ?? 0) + ' eventos'"
                class="text-sm font-bold size-7 grid place-items-center rounded-full mb-1"
                :class="isToday(day.date) ? 'bg-[#d60000] text-white shadow-lg' : 'text-[var(--shell-muted)]'"
              >
                {{ day.date.getDate() }}
              </button>

              <span v-if="eventsByDay.get(day.date.toDateString())?.length" class="day-count absolute right-1 top-1.5 rounded-full px-1.5 text-[10px] font-bold sm:right-2">
                {{ eventsByDay.get(day.date.toDateString())?.length }}
              </span>

              <div v-if="day.isCurrentMonth" class="mb-1 flex flex-wrap gap-x-1.5 gap-y-0.5 text-[10px] tabular-nums">
                <span v-if="operationalDays.get(day.date.toDateString())?.scheduled" class="planning-status-blue" title="Visitas programadas">
                  <i class="fas fa-calendar" aria-hidden="true"></i> <span class="sr-only">Programadas</span> {{ operationalDays.get(day.date.toDateString())?.scheduled }}
                </span>
                <span v-if="operationalDays.get(day.date.toDateString())?.completed" class="planning-status-green" title="Visitas realizadas">
                  <i class="fas fa-check" aria-hidden="true"></i> <span class="sr-only">Realizadas</span> {{ operationalDays.get(day.date.toDateString())?.completed }}
                </span>
                <span v-if="operationalDays.get(day.date.toDateString())?.unassigned" class="text-[var(--shell-text)]" title="Visitas sin técnico">
                  <i class="fas fa-user-slash" aria-hidden="true"></i> <span class="sr-only">Sin técnico</span> {{ operationalDays.get(day.date.toDateString())?.unassigned }}
                </span>
              </div>
              <div class="month-visits">
                <button v-for="event in eventsByDay.get(day.date.toDateString())?.slice(0, 2)"
                  :key="event.id" type="button" class="calendar-visit"
                  :style="{ '--visit-color': event.source === 'google' ? '#d99a31' : getEventStyle(event).backgroundColor }"
                  @click.stop="showAgendaVisit(event)" :title="event.title + ' · ' + formatVisitRange(event)">
                  <span class="calendar-visit-time">{{ visitTimeFormatter.format(new Date(event.start)) }}</span>
                  <span class="calendar-visit-title">{{ event.title }}</span>
                </button>
                <button v-if="(eventsByDay.get(day.date.toDateString())?.length || 0) > 2" type="button"
                  class="month-more" @click.stop="selectDay(day)">
                  +{{ (eventsByDay.get(day.date.toDateString())?.length || 0) - 2 }} más
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Vista SEMANA (Con scroll horizontal para móviles) -->
        <div v-else-if="calendarView === 'week'" class="flex-grow overflow-auto">
          <div class="grid min-w-[720px] grid-cols-7 gap-px bg-[var(--shell-border)]">
            <div
              v-for="day in daysInWeek"
              :key="day.date.toISOString()"
              class="bg-[var(--shell-surface)] flex flex-col h-full"
              :class="isToday(day.date) ? 'bg-[var(--shell-surface)]' : 'bg-[var(--shell-input)]'"
            >
              <div class="p-2 text-center border-b border-[var(--shell-border)] sticky top-0 bg-[var(--shell-surface)] z-10">
                <p class="text-xs uppercase text-[var(--shell-muted)] font-bold">
                  {{
                    day.date.toLocaleString('es-ES', {
                      weekday: 'short',
                    })
                  }}
                </p>
                <p
                  class="text-lg font-bold"
                  :class="isToday(day.date) ? 'text-[#d60000]' : 'text-[var(--shell-text)]'"
                >
                  {{ day.date.getDate() }}
                </p>
              </div>
              <div v-if="!planningStore.loading" class="space-y-0.5 border-b border-[var(--shell-border)] px-2 py-1.5 text-xs">
                <p class="font-semibold">{{ operationalDays.get(day.date.toDateString())?.scheduled ?? 0 }} programadas</p>
                <p class="text-[var(--shell-muted)]">{{ workloadLabel(operationalDays.get(day.date.toDateString())?.minutes ?? 0) }} de visitas</p>
                <p v-if="operationalDays.get(day.date.toDateString())?.unassigned" class="text-[var(--shell-muted)]">{{ operationalDays.get(day.date.toDateString())?.unassigned }} sin técnico</p>
              </div>
              <div class="p-2 space-y-2 overflow-y-auto flex-grow custom-scrollbar">
                <button type="button"
                  v-for="event in eventsByDay.get(day.date.toDateString())"
                  :key="event.id"
                  @click="showAgendaVisit(event)"
                  class="calendar-visit w-full"
                  :style="{ '--visit-color': getEventStyle(event).backgroundColor }"
                >
                  <p class="calendar-visit-title">{{ event.title }}</p>
                  <p class="calendar-visit-time">
                    {{ formatVisitRange(event) }}
                  </p>
                </button>
              </div>
            </div>
          </div>
        </div>

        <PlanningDayAgenda v-else-if="calendarView === 'day' && selectedDayKey"
          v-model:selected-visit-ids="selectedVisitIds"
          :day="selectedDayKey" :events="visibleEvents" :loaded-events="allCalendarEvents"
          :technicians="technicians" :technician-filter="selectedTechnician"
          :opens-at="settingsStore.workspacePreferences.operations.opensAt"
          :closes-at="settingsStore.workspacePreferences.operations.closesAt"
          :can-edit="authStore.canAccess('planeacion', 'edit')" :loading="planningStore.loading"
          :can-create="authStore.canAccess('planeacion', 'create')"
          @open="showAgendaVisit" @move="previewAgendaMove" @create="createFromSlot">
          <button v-if="canCompleteDay || isCompletingDay" type="button"
            class="w-full rounded-lg bg-[#b8000b] px-3 py-2 text-sm font-bold text-white disabled:opacity-60"
            :disabled="isPreviewingDay || isCompletingDay || planningStore.loading" @click="handleCompleteDay">
            {{ isPreviewingDay ? 'Revisando visitas…' : isCompletingDay ? 'Actualizando visitas…' : 'Revisar cierre del día' }}
          </button>
        </PlanningDayAgenda>

        <!-- Vista AGENDA -->
        <div
          v-else-if="calendarView === 'agenda'"
          class="flex-grow overflow-y-auto custom-scrollbar p-4"
        >
          <div v-if="!agendaEvents.length" class="text-center text-[var(--shell-muted)] py-10">
            <i class="far fa-calendar-times text-4xl mb-3 opacity-50"></i>
            <p>No hay eventos para este mes.</p>
          </div>
          <div v-else class="space-y-6">
            <div
              v-for="(group, dateStr) in (agendaEvents as any[]).reduce((acc, e) => {
                const d = new Date(e.start).toDateString()
                if (!acc[d]) acc[d] = []
                acc[d].push(e)
                return acc
              }, {})"
              :key="dateStr"
              class="bg-[var(--shell-input)] rounded-lg overflow-hidden border border-[var(--shell-border)]"
            >
              <div
                class="bg-[var(--shell-surface)] px-4 py-2 font-bold text-[#d60000] text-sm flex items-center gap-2"
              >
                <i class="far fa-calendar-alt"></i>
                {{
                  new Date(dateStr).toLocaleDateString('es-ES', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  })
                }}
              </div>
              <div class="divide-y divide-[var(--shell-border)]">
                <button type="button"
                  v-for="event in group"
                  :key="event.id"
                  @click="showAgendaVisit(event)"
                  class="flex w-full items-center gap-3 bg-[var(--shell-surface)] p-3 text-left transition-colors hover:bg-[var(--shell-input)]"
                >
                  <div class="text-xs text-[var(--shell-muted)] w-16 text-right shrink-0">
                    <p>
                      {{
                        visitTimeFormatter.format(new Date(event.start))
                      }}
                    </p>
                  </div>
                  <div
                    class="w-1 h-8 rounded-full shrink-0"
                    :style="{ backgroundColor: getEventStyle(event).backgroundColor }"
                  ></div>
                  <div class="min-w-0">
                    <p class="font-bold text-sm text-[var(--shell-text)] break-words">{{ event.title }}</p>
                    <p class="text-xs text-[var(--shell-muted)] break-words">
                      {{ event.extendedProps?.tipo_visita || 'Evento Externo' }}
                    </p>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Columna Derecha: Panel de Detalles (Oculto en móvil, se muestra en Modal) -->
      <aside class="hidden min-w-0 flex-col gap-3 lg:sticky lg:top-3 lg:flex" aria-label="Paneles de Planeación">
        <PlanningVisitDetails v-if="focusedVisit && !isMobile"
          :key="focusedVisit.id" :visit="focusedVisit" :range="focusedRange"
          :can-edit="authStore.canAccess('planeacion', 'edit')"
          @close="focusedVisitId = null" @edit="editFocusedVisit" @saved="loadData" />
        <!-- Panel Detalles Día -->
        <div v-else
          class="bg-[var(--shell-surface)] rounded-xl border border-[var(--shell-border)] flex flex-col min-h-0 overflow-hidden"
          style="max-height: min(62dvh, 36rem)"
        >
          <div class="p-4 border-b border-[var(--shell-border)] bg-[var(--shell-input)]">
            <h3 class="font-bold text-lg text-[var(--shell-text)]">
              {{
                selectedDate?.toLocaleDateString('es-ES', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })
              }}
            </h3>
            <button v-if="canCompleteDay || isCompletingDay" type="button"
              class="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#b8000b] px-3 py-2 text-xs font-bold text-white hover:bg-[#9d0009] disabled:opacity-60"
              :disabled="isPreviewingDay || isCompletingDay || planningStore.loading" @click="handleCompleteDay">
              <i class="fas fa-check-double" aria-hidden="true"></i>
              {{ isCompletingDay ? 'Actualizando visitas…' : 'Marcar visitas del día como realizadas' }}
            </button>
            <!-- Filtros Estado -->
            <div class="flex flex-wrap gap-1 mt-3">
              <button
                v-for="status in ['Todos', 'Programada', 'Realizada', 'Cancelada']"
                :key="status"
                @click="dayEventsStatusFilter = status as any"
                class="text-[10px] px-2 py-1 rounded-full border transition-colors"
                :class="
                  dayEventsStatusFilter === status
                    ? 'bg-[#d60000] border-[#d60000] text-white'
                    : 'border-gray-600 text-[var(--shell-muted)] hover:border-gray-400'
                "
              >
                {{ status }}
                <span class="ml-1 opacity-70"
                  >({{ statusCounts[status as keyof typeof statusCounts] }})</span
                >
              </button>
            </div>
          </div>

          <div class="flex-grow overflow-y-auto custom-scrollbar p-3 space-y-2">
            <div
              v-if="!filteredSelectedDateEvents.length"
              class="text-center py-10 text-[var(--shell-muted)] text-sm"
            >
              No hay visitas para mostrar.
            </div>
            <div
              v-for="event in filteredSelectedDateEvents"
              :key="event.id"
              @click="showAgendaVisit(event)"
              class="bg-[var(--shell-input)] p-3 rounded-lg border border-[var(--shell-border)] hover:border-[var(--shell-border)] transition-all cursor-pointer flex gap-3 group"
            >
              <div class="pt-1">
                <input
                  v-if="event.source === 'internal' && event.extendedProps?.estado_visita === 'Programada' && authStore.canAccess('planeacion', 'edit')"
                  type="checkbox"
                  :aria-label="'Seleccionar visita: ' + event.title"
                  :value="event.id"
                  v-model="selectedVisitIds"
                  @click.stop
                  class="rounded border-[var(--shell-border)] bg-[var(--shell-input)] text-[#d60000] focus:ring-[#d60000] cursor-pointer"
                />
              </div>
              <div class="flex-grow min-w-0">
                <p
                  class="font-bold text-sm text-[var(--shell-text)] group-hover:text-[#d60000] transition-colors truncate"
                >
                  {{ event.title }}
                </p>
                <p class="text-xs text-[var(--shell-muted)]">
                  {{ event.extendedProps?.tipo_visita }} - {{ event.extendedProps?.ubicacion }}
                </p>

                <p v-if="calendarView === 'day'" class="mt-1 text-xs font-semibold">{{ formatVisitRange(event) }}</p>
                <button v-if="calendarView === 'day' && event.source === 'internal' &&
                  event.extendedProps?.estado_visita === 'Programada' && authStore.canAccess('planeacion', 'edit')"
                  type="button" class="mt-2 text-xs font-semibold underline decoration-[var(--shell-border)] underline-offset-2 hover:decoration-current"
                  @click.stop="openEditModal(event)">
                  Reasignar o mover<span class="sr-only"> {{ event.title }}</span>
                </button>
                <span v-if="event.source === 'internal' && event.extendedProps?.createdBy === 'SYSTEM' && event.extendedProps?.estado_visita === 'Programada' && !event.extendedProps?.fumigadores_asignados?.length" class="mt-1 inline-block rounded bg-[var(--planning-tint)] px-2 py-0.5 text-xs text-[var(--planning-accent)]">Automática · Sin técnico</span>
                <div
                  v-if="event.source === 'internal'"
                  class="mt-2 flex items-center justify-between"
                >
                  <div class="flex -space-x-1">
                    <div
                      v-for="tech in event.extendedProps?.fumigadores_asignados"
                      :key="tech"
                      class="w-4 h-4 rounded-full border border-[#151515]"
                      :style="{ backgroundColor: getTechnicianColor(tech) }"
                      :title="tech"
                    ></div>
                  </div>
                  <span
                    class="text-[10px] px-2 py-0.5 rounded-full font-bold"
                    :class="{
                      'bg-blue-500/20 planning-status-blue':
                        event.extendedProps.estado_visita === 'Programada',
                      'bg-green-500/20 planning-status-green':
                        event.extendedProps.estado_visita === 'Realizada',
                      'bg-red-500/20 planning-status-red':
                        event.extendedProps.estado_visita === 'Cancelada',
                    }"
                  >
                    {{ event.extendedProps.estado_visita }}
                  </span>
                </div>
              </div>
              <button
                v-if="
                  event.source === 'internal' && event.extendedProps?.estado_visita === 'Programada'
                "
                @click.stop="handleQuickComplete(event.extendedProps)"
                class="text-[var(--shell-muted)] hover:text-green-400 self-center p-2"
                title="Completar"
              >
                <i v-if="isCompleting === event.id" class="fas fa-spinner fa-spin"></i>
                <i v-else class="fas fa-check-circle text-lg"></i>
              </button>
            </div>
          </div>
        </div>

        <!-- Panel Urgentes -->
        <div
          class="bg-[var(--shell-surface)] rounded-xl shadow-lg border border-[var(--shell-border)] p-4 max-h-60 flex flex-col"
        >
          <h3
            class="font-bold text-sm conflict-label mb-3 flex items-center gap-2"
          >
            <i class="fas fa-exclamation-triangle"></i> Pendientes Urgentes
          </h3>
          <div class="flex-grow overflow-y-auto custom-scrollbar space-y-2">
            <div v-if="!pendingVisits.length" class="text-center text-xs text-[var(--shell-muted)] italic py-4">
              ¡Todo al día!
            </div>
            <div
              v-for="visit in pendingVisits"
              :key="visit.id"
              @click="showAgendaVisit(visit)"
              class="bg-[var(--shell-input)] p-2 rounded border-l-2 border-yellow-500 cursor-pointer hover:bg-white/10 transition-colors"
            >
              <p class="font-bold text-xs text-[var(--shell-text)]">{{ visit.nombre_cliente }}</p>
              <p class="text-xs text-[var(--shell-muted)]">{{ visit.tipo_visita }}</p>
            </div>
          </div>
        </div>
      </aside>

      <!-- VISITAS URGENTES (Versión Móvil - Debajo del calendario) -->
      <div class="lg:hidden bg-[var(--shell-surface)] rounded-xl p-4 border border-[var(--shell-border)]">
        <h3 class="font-bold text-sm text-yellow-400 mb-3 flex items-center gap-2">
          <i class="fas fa-exclamation-triangle"></i> Pendientes Urgentes
        </h3>
        <div class="flex gap-2 overflow-x-auto pb-2">
          <div v-if="!pendingVisits.length" class="text-xs text-[var(--shell-muted)]">No hay pendientes.</div>
          <div
            v-for="visit in pendingVisits"
            :key="visit.id"
            @click="showAgendaVisit(visit)"
            class="bg-[var(--shell-input)] p-2 rounded min-w-[140px] border-l-2 border-yellow-500 shrink-0"
          >
            <p class="font-bold text-xs text-[var(--shell-text)] truncate">{{ visit.nombre_cliente }}</p>
            <p class="text-[10px] text-[var(--shell-muted)]">{{ visit.tipo_visita }}</p>
          </div>
        </div>
      </div>
    </main>

    <!-- MODAL DETALLES DÍA (Solo Móvil) -->
    <div v-if="showDayDetailsModal" class="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Visitas del día" @keydown.esc.stop="showDayDetailsModal = false">
      <!-- Backdrop -->
      <div
        class="absolute inset-0 bg-black/80 backdrop-blur-sm"
        @click="showDayDetailsModal = false"
      ></div>

      <!-- Sheet -->
      <div
        class="absolute bottom-0 left-0 right-0 bg-[var(--shell-surface)] rounded-t-2xl shadow-2xl max-h-[80vh] flex flex-col border-t border-[var(--shell-border)] animate-slide-up"
      >
        <div
          class="p-4 border-b border-[var(--shell-border)] flex justify-between items-center sticky top-0 bg-[var(--shell-surface)] z-10 rounded-t-2xl"
        >
          <div>
            <h3 class="font-bold text-lg text-[var(--shell-text)]">
              {{
                selectedDate?.toLocaleDateString('es-ES', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'long',
                })
              }}
            </h3>
            <p class="text-xs text-[var(--shell-muted)]">{{ filteredSelectedDateEvents.length }} eventos</p>
          </div>
          <button
            @click="showDayDetailsModal = false"
            class="bg-[var(--shell-input)] p-2 rounded-full text-[var(--shell-text)]"
          >
            <i class="fas fa-times"></i>
          </button>
        </div>

        <div v-if="canCompleteDay || isCompletingDay" class="border-b border-[var(--shell-border)] px-4 pb-3">
            <button v-if="canCompleteDay || isCompletingDay" type="button"
              class="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#b8000b] px-3 py-2 text-xs font-bold text-white hover:bg-[#9d0009] disabled:opacity-60"
              :disabled="isPreviewingDay || isCompletingDay || planningStore.loading" @click="handleCompleteDay">
              <i class="fas fa-check-double" aria-hidden="true"></i>
              {{ isCompletingDay ? 'Actualizando visitas…' : 'Marcar visitas del día como realizadas' }}
            </button>
        </div>
        <div class="flex-grow overflow-y-auto p-4 space-y-3 pb-8">
          <div v-if="!filteredSelectedDateEvents.length" class="text-center py-8 text-[var(--shell-muted)]">
            No hay visitas programadas.

            <button
              @click="
                openCreateModal(),
                showDayDetailsModal = false
              "
              class="block mx-auto mt-2 text-[#d60000] underline"
            >
              Crear una
            </button>
          </div>

          <div
            v-for="event in filteredSelectedDateEvents"
            :key="event.id"
            @click="showAgendaVisit(event)"
            class="bg-[var(--shell-input)] p-3 rounded-lg border-l-4 shadow-sm active:scale-95 transition-transform"
            :style="{
              borderColor:
                event.source === 'google' ? '#f59e0b' : getEventStyle(event).backgroundColor,
            }"
          >
            <div class="flex justify-between items-start">
              <div>
                <h4 class="font-bold text-[var(--shell-text)] text-sm">{{ event.title }}</h4>
                <p class="text-xs text-[var(--shell-muted)] mt-1">{{ event.extendedProps?.tipo_visita }}</p>
                <span v-if="event.source === 'internal' && event.extendedProps?.createdBy === 'SYSTEM' && event.extendedProps?.estado_visita === 'Programada' && !event.extendedProps?.fumigadores_asignados?.length" class="mt-1 inline-block rounded bg-[var(--planning-tint)] px-2 py-0.5 text-xs text-[var(--planning-accent)]">Automática · Sin técnico</span>
              </div>
              <span
                v-if="event.source === 'internal'"
                class="text-[10px] px-2 py-0.5 rounded font-bold"
                :class="
                  event.extendedProps.estado_visita === 'Realizada'
                    ? 'bg-green-900 text-green-400'
                    : 'bg-gray-900 text-[var(--shell-muted)]'
                "
              >
                {{ event.extendedProps.estado_visita }}
              </span>
            </div>

            <div class="mt-3 flex items-center justify-between">
              <div class="text-xs text-[var(--shell-muted)]">
                <i class="far fa-clock mr-1"></i>
                {{
                  new Date(event.start).toLocaleTimeString('es-CO', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                }}
              </div>

              <button
                v-if="
                  event.source === 'internal' && event.extendedProps?.estado_visita === 'Programada'
                "
                @click.stop="handleQuickComplete(event.extendedProps)"
                class="btn btn-sm btn-success py-1 px-3 text-xs"
              >
                Completar
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="focusedVisit && isMobile" v-show="!showEditModal" class="fixed inset-0 z-[45] flex items-end justify-center bg-black/40 p-2 lg:hidden"
      role="dialog" aria-modal="true" aria-label="Detalle de la visita"
      @click.self="focusedVisitId = null" @keydown.esc.stop="focusedVisitId = null">
      <div class="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-xl">
        <PlanningVisitDetails :key="focusedVisit.id" :visit="focusedVisit" :range="focusedRange"
          :can-edit="authStore.canAccess('planeacion', 'edit')"
          @close="focusedVisitId = null" @edit="editFocusedVisit" @saved="loadData" />
      </div>
    </div>

    <dialog ref="conflictDialog" class="planning-panel conflict-dialog" aria-labelledby="conflict-title">
      <div class="flex max-h-[85dvh] flex-col">
        <header class="flex items-start justify-between gap-3 border-b border-[var(--shell-border)] p-4 sm:p-5">
          <div>
            <h2 id="conflict-title" class="text-lg font-extrabold">Visitas con solapamientos</h2>
            <p class="mt-1 text-sm text-[var(--shell-muted)]">
              {{ visibleConflictPairs.length }} {{ visibleConflictPairs.length === 1 ? 'cruce detectado' : 'cruces detectados' }} para las visitas de la vista actual.
            </p>
          </div>
          <button type="button" aria-label="Cerrar solapamientos" class="rounded-md border border-[var(--shell-border)] px-3 py-1.5"
            @click="conflictDialog?.close()">×</button>
        </header>
        <div class="min-h-0 space-y-3 overflow-y-auto p-4 sm:p-5">
          <p v-if="!visibleConflictPairs.length" class="text-sm text-[var(--shell-muted)]">No hay cruces en esta vista.</p>
          <article v-for="pair in visibleConflictPairs" :key="pair.visits[0].id + '/' + pair.visits[1].id"
            class="rounded-xl border border-[var(--shell-border)] p-3">
            <p class="conflict-label mb-2 break-words text-sm font-bold">
              <i class="fas fa-user-clock mr-1" aria-hidden="true"></i>{{ pair.technicians.join(', ') }}
            </p>
            <div class="grid gap-2 sm:grid-cols-2">
              <button v-for="visit in pair.visits" :key="visit.id" type="button"
                class="min-w-0 rounded-lg border border-[var(--shell-border)] bg-[var(--shell-input)] p-3 text-left hover:border-[var(--planning-accent)]"
                @click="openConflictVisit(visit)">
                <span class="block break-words text-sm font-bold">{{ visit.title }}</span>
                <span class="mt-1 block text-xs text-[var(--shell-muted)]">{{ conflictDateFormatter.format(visit.start) + ' – ' + conflictDateFormatter.format(visit.end) }}</span>
                <span class="mt-1 block break-words text-xs text-[var(--shell-muted)]">{{ eventLocation(visit.extendedProps) }} · {{ visit.extendedProps.tipo_visita }}</span>
                <span class="mt-2 block text-xs font-bold underline">Ver detalle</span>
              </button>
            </div>
          </article>
        </div>
      </div>
    </dialog>

    <dialog ref="externalDialog" class="planning-panel external-dialog" aria-labelledby="external-title">
      <header class="external-heading flex items-start justify-between gap-3 p-4">
        <div><p class="text-xs text-[var(--shell-muted)]">Google Calendar</p><h2 id="external-title" class="text-lg font-bold">{{ externalEvent?.title }}</h2></div>
        <button type="button" autofocus aria-label="Cerrar evento" class="rounded-lg border border-[var(--shell-border)] px-3 py-1" @click="externalDialog?.close()">✕</button>
      </header>
      <dl v-if="externalEvent" class="grid gap-3 p-4 text-sm sm:grid-cols-2">
        <div><dt class="text-[var(--shell-muted)]">Inicio</dt><dd class="font-semibold">{{ externalEvent.start.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) }}</dd></div>
        <div><dt class="text-[var(--shell-muted)]">Fin</dt><dd class="font-semibold">{{ externalEvent.end.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) }}</dd></div>
      </dl>
      <footer v-if="externalEvent?.link" class="flex justify-end px-4 pb-4">
        <a :href="externalEvent.link" target="_blank" rel="noopener noreferrer" class="planning-primary">Abrir en Google Calendar</a>
      </footer>
    </dialog>

    <!-- Modales Globales -->
    <VisitFormModal
      :show="(showCreateModal || showEditModal) && planningStore.clientsReady"
      :visit="editingVisit"
      :selected-date="selectedDate"
      :initial-slot="initialSlot"
      :original-visit="originalVisit"
      :saving="isSavingVisit"
      @close="((showCreateModal = false), (showEditModal = false))"
      @save="handleSaveVisit"
      @delete="handleDeleteVisit"
    />

    <SiigoVisitLinkModal :show="showSiigoLinkModal" :clients="planningStore.clients"
      @close="showSiigoLinkModal = false" @linked="loadData" />

    <!-- Tooltip (Solo Desktop) -->
    <div
      v-if="hoveredDay"
      class="fixed z-[70] bg-[var(--shell-surface)] border border-[var(--shell-border)] rounded-lg shadow-2xl p-3 w-56 pointer-events-none text-left hidden lg:block"
      :style="tooltipPosition"
    >
      <h4 class="font-bold text-xs border-b border-[var(--shell-border)] pb-1 mb-2 text-[#d60000]">
        {{ hoveredDay.date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' }) }}
      </h4>
      <ul class="space-y-1">
        <li
          v-for="event in hoveredDay.events.slice(0, 5)"
          :key="event.id"
          class="text-xs truncate flex items-center gap-2"
        >
          <div
            class="w-1.5 h-1.5 rounded-full shrink-0"
            :style="{
              backgroundColor:
                event.source === 'google' ? '#f59e0b' : getEventStyle(event).backgroundColor,
            }"
          ></div>
          <span class="text-[var(--shell-muted)]">{{ event.title }}</span>
        </li>
        <li v-if="hoveredDay.events.length > 5" class="text-[10px] text-[var(--shell-muted)] italic pl-3">
          y {{ hoveredDay.events.length - 5 }} más...
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.external-dialog { width: min(32rem, calc(100vw - 2rem)); margin: auto; padding: 0; color: var(--shell-text); overflow: hidden; }
.conflict-dialog { width: min(48rem, calc(100vw - 2rem)); margin: auto; padding: 0; color: var(--shell-text); overflow: hidden; }
.external-dialog::backdrop, .conflict-dialog::backdrop { background: #0009; }
.external-heading { border-bottom: 1px solid var(--shell-border); background: linear-gradient(115deg, var(--planning-tint), var(--shell-surface) 72%); }

.planning-page { color: var(--shell-text); --planning-accent: #b8000b; --planning-tint: #fff0f1; --planning-warning: #794300; }
[data-theme='dark'] .planning-page { color-scheme: dark; --planning-accent: #ff858b; --planning-tint: #412328; --planning-warning: #ffcc7a; }
.planning-panel { border: 1px solid var(--shell-border); border-radius: 0.9rem; background: var(--shell-surface); }
.planning-icon, .day-count { color: var(--planning-accent); background: var(--planning-tint); }
.planning-primary { display: inline-flex; min-height: 2.5rem; align-items: center; justify-content: center; padding: 0.45rem 0.8rem; border-radius: 0.55rem; background: #c7000c; color: #fff; font-size: 0.85rem; font-weight: 700; }
.planning-primary:hover { background: #a9000a; }
.planning-secondary { display: inline-flex; min-height: 2.5rem; align-items: center; justify-content: center; padding: 0.45rem 0.8rem; border: 1px solid var(--shell-border); border-radius: 0.55rem; background: var(--shell-surface); color: var(--shell-text); font-size: 0.85rem; font-weight: 700; }
.planning-secondary:hover { background: var(--shell-input); }
.calendar-panel { min-height: 32rem; }
.planning-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; align-items: start; }
@media (min-width: 1024px) {
  .planning-layout { grid-template-columns: minmax(0, 1fr) clamp(16rem, 22%, 21rem); }
}
.planning-filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr)); align-items: center; gap: .5rem; }
.planning-filters > *, .planning-filters select { width: 100%; min-width: 0; }
.planning-filters input { grid-column: 1 / -1; }
@media (min-width: 768px) { .planning-filters input { grid-column: span 2; } }
.month-grid { --month-rule: var(--shell-border); }
.month-cell { position: relative; min-height: 4.25rem; padding: .35rem; border-inline-end: 1px solid var(--month-rule); border-block-end: 1px solid var(--month-rule); }
.month-cell:nth-child(7n) { border-inline-end: 0; }
.month-cell:nth-last-child(-n + 7) { border-block-end: 0; }
.month-cell:hover { background: var(--shell-input); }
.month-visits { display: none; }
@media (min-width: 768px) {
  .month-cell { min-height: 8rem; padding: .45rem; }
  .month-visits { display: grid; gap: .3rem; }
}
.calendar-visit { display: block; min-width: 0; text-align: left; padding: .3rem .42rem; border-radius: .35rem; border-inline-start: 3px solid var(--visit-color); color: var(--shell-text); background: color-mix(in srgb, var(--visit-color) 14%, var(--shell-surface)); }
.calendar-visit:hover { background: color-mix(in srgb, var(--visit-color) 24%, var(--shell-surface)); }
.calendar-visit-title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; font-weight: 650; font-size: .8125rem; line-height: 1.22; }
.calendar-visit-time { display: block; font-size: .6875rem; line-height: 1.25; color: var(--shell-muted); font-variant-numeric: tabular-nums; }
.month-more { justify-self: start; padding: .12rem .3rem; text-align: left; color: var(--planning-accent); font-size: .75rem; font-weight: 700; }
.month-more:hover { text-decoration: underline; }
.conflict-bar { color: var(--planning-warning); border-bottom: 1px solid var(--shell-border); background: var(--shell-input); }
.conflict-label { color: var(--planning-warning); }
.day-event:hover { background: var(--shell-input); }
.planning-status-blue { color: #205084; }
.planning-status-green { color: #086534; }
.planning-status-red { color: #ac1221; }
[data-theme='dark'] .planning-status-blue { color: #b0d0ff; }
[data-theme='dark'] .planning-status-green { color: #a4e9b9; }
[data-theme='dark'] .planning-status-red { color: #ffb0b4; }
@media (prefers-reduced-motion: reduce) { .animate-slide-up { animation: none; } }

@keyframes slide-up {
  from {
    transform: translateY(100%);
  }

  to {
    transform: translateY(0);
  }
}

.animate-slide-up {
  animation: slide-up 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.input-field-dark {
  background-color: var(--shell-input);
  /* gray-800 -> #202020 */
  border: 1px solid var(--shell-border);
  /* gray-700 -> border-[var(--shell-border)] */
  border-radius: 0.75rem;
  color: var(--shell-text);
  padding: 0.625rem 0.875rem;
  transition: all 0.2s ease-in-out;
  font-size: 0.875rem;
}

.input-field-dark:focus {
  outline: none;
  border-color: #d60000;
  /* indigo-500 -> brand-red */
  box-shadow: 0 0 0 4px rgba(214, 0, 0, 0.1);
  background-color: var(--shell-input);
  /* gray-900 */
}

.custom-scrollbar::-webkit-scrollbar {
  width: 5px;
}

.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}

.custom-scrollbar::-webkit-scrollbar-thumb {
  background-color: var(--shell-scroll-thumb);
  border-radius: 10px;
}

/* Toggle Switch Styling */
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border-width: 0;
}
</style>
