<!-- eslint-disable @typescript-eslint/no-unused-vars -->
<!-- eslint-disable @typescript-eslint/ban-ts-comment -->
<!-- eslint-disable @typescript-eslint/no-explicit-any -->
<script setup lang="ts">
import { ref, watch, computed, nextTick, onMounted } from 'vue'
import {
  usePlanningStore,
  type Visit,
  type Client,
  type Service,
  type VisitTemplate,
} from '@/stores/planning'
import { useSettingsStore } from '@/stores/settings'
import { httpsCallable } from 'firebase/functions'
import { functions } from '@/firebase/config'
import { useAuthStore } from '@/stores/auth'
import { useToast } from '@/composables/useToast'
import { useDialog } from '@/composables/useDialog'
import { onClickOutside } from '@vueuse/core'

const props = defineProps<{
  show: boolean
  visit: Visit | null
  selectedDate: Date | null
  originalVisit?: Visit | null
  initialSlot?: { date: string; time: string; technician: string | null } | null
  saving?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', visit: Omit<Visit, 'id'> & { id?: string } | Array<Omit<Visit, 'id'> & { id?: string }>): void
  (e: 'refresh'): void
}>()

const planningStore = usePlanningStore()
const settingsStore = useSettingsStore()
const authStore = useAuthStore()
const { showToast } = useToast()
const { showDialog } = useDialog()

const localVisit = ref<
  Omit<Visit, 'id'> & { id?: string; fecha_visita_date?: string; fecha_visita_time?: string; isUrgent?: boolean }
>({})

const activeTab = ref('details')
const organizerName = ref<string | null>(null)
const newChatNote = ref('')
const newClientEmailInput = ref('')
const clientSearchTerm = ref('')
const showClientResults = ref(false)
const clientSearchContainer = ref<HTMLElement | null>(null)
const isSubmitting = ref(false)
const selectedBranchAddresses = ref<string[]>([])

const visitEnd = ref('')
const lastStart = ref<number | null>(null)
const templateName = ref('')
const namingTemplate = ref(false)
const managedTemplateId = ref('')
const editingNoteTemplate = ref<VisitTemplate | null>(null)
const templateBody = ref('')
const savingTemplate = ref(false)
const canSaveNoteTemplate = computed(() => ['Administrador', 'Jefe'].includes(authStore.userRole ?? ''))
const availableTemplates = computed(() => planningStore.visitTemplates.filter((item) =>
  item.notas_visita?.trim() || (!isEditMode.value && !item.notesOnly),
))
const selectedTemplate = computed(() => availableTemplates.value.find((item) => item.id === managedTemplateId.value))
const templateNeedsNotes = computed(() => editingNoteTemplate.value?.notesOnly !== false &&
  !editingNoteTemplate.value?.tipo_visita)

function colombiaTimestamp(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return NaN
  return Date.parse(value + ':00-05:00')
}

const visitStart = computed(() => colombiaTimestamp(
  (localVisit.value.fecha_visita_date || '') + 'T' + (localVisit.value.fecha_visita_time || ''),
))
const durationMinutes = computed(() => (colombiaTimestamp(visitEnd.value) - visitStart.value) / 60000)
const scheduleChanged = computed(() => {
  const original = props.originalVisit
  if (!original || !Number.isFinite(visitStart.value) || !(durationMinutes.value > 0)) return false
  const names = (localVisit.value.fumigadores_asignados || []) as string[]
  return +new Date(original.fecha_visita) !== visitStart.value ||
    (original.duracion_minutos || 60) !== durationMinutes.value ||
    original.ubicacion !== localVisit.value.ubicacion ||
    JSON.stringify([...(original.fumigadores_asignados || [])].sort()) !== JSON.stringify([...names].sort())
})
const moveTime = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota',
})
const durationLabel = computed(() => {
  const minutes = durationMinutes.value
  if (!Number.isFinite(minutes) || minutes <= 0) return ''
  return [Math.floor(minutes / 60) ? Math.floor(minutes / 60) + ' h' : '', minutes % 60 ? minutes % 60 + ' min' : ''].filter(Boolean).join(' ')
})

function initializeTimeRange() {
  const start = visitStart.value
  lastStart.value = Number.isFinite(start) ? start : null
  if (lastStart.value === null) {
    visitEnd.value = ''
    return
  }
  const stored = Number(localVisit.value.duracion_minutos)
  const duration = Number.isFinite(stored) && stored > 0 ? stored : settingsStore.workspacePreferences.operations.durationMinutes
  const end = formatColombiaDateTime(new Date(start + duration * 60000))
  visitEnd.value = end.date + 'T' + end.time
}

function shiftVisitEnd() {
  const start = visitStart.value
  if (!Number.isFinite(start)) return
  const oldEnd = colombiaTimestamp(visitEnd.value)
  const duration = lastStart.value === null ? 0 : oldEnd - lastStart.value
  lastStart.value = start
  const end = formatColombiaDateTime(new Date(start + (duration > 0 ? duration : settingsStore.workspacePreferences.operations.durationMinutes * 60000)))
  visitEnd.value = end.date + 'T' + end.time
}

function insertNoteTemplate() {
  const note = selectedTemplate.value?.notas_visita?.trim()
  if (note) localVisit.value.notas_visita = [localVisit.value.notas_visita?.trim(), note].filter(Boolean).join('\n\n')
}

function openNoteTemplateEditor(template?: VisitTemplate) {
  editingNoteTemplate.value = template ?? null
  templateName.value = template?.templateName ?? ''
  templateBody.value = template?.notas_visita ?? localVisit.value.notas_visita ?? ''
  namingTemplate.value = true
}

function editSelectedNoteTemplate() {
  const template = selectedTemplate.value
  if (template) openNoteTemplateEditor(template)
}

function deleteSelectedNoteTemplate() {
  const template = selectedTemplate.value
  if (!template || !canSaveNoteTemplate.value || savingTemplate.value) return
  showDialog({
    appearance: 'planning',
    title: 'Archivar plantilla',
    message: 'La plantilla se conservará en el archivo. Las notas copiadas a las visitas seguirán disponibles.',
    isConfirmation: true,
    confirmationText: 'Archivar plantilla',
    async onConfirm() {
      savingTemplate.value = true
      try {
        await planningStore.deleteVisitTemplate(template.id)
        managedTemplateId.value = ''
        if (editingNoteTemplate.value?.id === template.id) namingTemplate.value = false
        showToast({ title: 'Plantilla archivada', message: template.templateName, type: 'success' })
      } catch (error) {
        showToast({ title: 'Error al archivar la plantilla', message: error instanceof Error ? error.message : 'Inténtalo de nuevo.', type: 'error' })
      } finally {
        savingTemplate.value = false
      }
    },
  })
}

async function saveNoteTemplate() {
  const name = templateName.value.trim()
  const note = templateBody.value.trim()
  if (!name || (templateNeedsNotes.value && !note) || !canSaveNoteTemplate.value || savingTemplate.value) return
  const template = editingNoteTemplate.value
  savingTemplate.value = true
  try {
    await planningStore.saveVisitTemplate(template
      ? { id: template.id, templateName: name, tipo_visita: template.tipo_visita, notesOnly: template.notesOnly ?? false, notas_visita: note }
      : { templateName: name, tipo_visita: '', notas_visita: note, notesOnly: true })
    namingTemplate.value = false
    showToast({ title: 'Plantilla guardada', message: name, type: 'success' })
  } catch (error) {
    showToast({ title: 'Error al guardar la plantilla', message: error instanceof Error ? error.message : 'Inténtalo de nuevo.', type: 'error' })
  } finally {
    savingTemplate.value = false
  }
}

// Nombre del cliente actual para mostrar en la etiqueta
const currentClientName = computed(() => {
  const client = planningStore.clients.find((c: Client) => c.id === localVisit.value.id_cliente)
  return client?.nombreComercial || 'Selecciona un cliente'
})

// Lista de correos guardados del cliente seleccionado (asumiendo que vienen en client.guest_emails)
// Lista de correos guardados del cliente seleccionado (buscando directamente en el store global)
const clientSavedEmails = computed(() => {
  if (!localVisit.value.id_cliente) return []

  // Buscamos el cliente actualizado en el store global de planificación
  const client = planningStore.clients.find((c: Client) => c.id === localVisit.value.id_cliente)

  // Devolvemos los correos guardados si existen, asegurando un array limpio
  return (client as any)?.guest_emails || []
})

// Marcar o desmarcar un correo existente para la visita actual
const toggleClientEmail = (email: string) => {
  if (!localVisit.value.client_emails) {
    localVisit.value.client_emails = []
  }
  const index = localVisit.value.client_emails.indexOf(email)
  if (index > -1) {
    localVisit.value.client_emails.splice(index, 1)
  } else {
    localVisit.value.client_emails.push(email)
  }
}

// Añadir un correo nuevo (se incluirá en la visita y se enviará a guardar en el perfil del cliente)
const addNewClientEmail = () => {
  const email = newClientEmailInput.value.trim()
  if (!email || !email.includes('@')) {
    showToast({ title: 'Aviso', message: 'Ingresa un correo electrónico válido.', type: 'error' })
    return
  }

  if (!localVisit.value.client_emails) {
    localVisit.value.client_emails = []
  }

  if (!localVisit.value.client_emails.includes(email)) {
    localVisit.value.client_emails.push(email)
  }

  newClientEmailInput.value = ''
}

const formatDateInput = (date: Date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const formatColombiaDateTime = (date: Date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  }
}

const normalizeSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')

const filteredClients = computed(() => {
  // 1. Filtrar primero los clientes que tengan al menos un servicio en estado 'Activo'
  const clientsWithActiveServices = planningStore.clients.filter(client => {
    return client.serviceSheet?.services?.some((s: Service) => s.estado_servicio === 'Activo')
  })

  const normalizedSearch = normalizeSearchText(clientSearchTerm.value)

  // Si no hay búsqueda, devolvemos los primeros 10 clientes con servicios pendientes
  if (!normalizedSearch) return clientsWithActiveServices.slice(0, 10)

  // Si hay búsqueda, cruzamos el término con los clientes filtrados
  return clientsWithActiveServices.filter((client) =>
    [client.nombreComercial, client.ciudad, client.zona]
      .filter(Boolean)
      .some((value) => normalizeSearchText(String(value)).includes(normalizedSearch)),
  )
})

onMounted(() => {
  planningStore.fetchVisitTemplates()
  void settingsStore.fetchWorkspacePreferences().catch(() => {})
})

onClickOutside(clientSearchContainer, () => {
  showClientResults.value = false
})

const selectClient = (client: Client) => {
  localVisit.value.id_cliente = client.id
  clientSearchTerm.value = client.nombreComercial
  showClientResults.value = false
}

const handleClientSearchInput = () => {
  const selectedClient = planningStore.clients.find((client) => client.id === localVisit.value.id_cliente)
  if (!selectedClient || normalizeSearchText(selectedClient.nombreComercial) !== normalizeSearchText(clientSearchTerm.value)) {
    localVisit.value.id_cliente = ''
  }
  showClientResults.value = true
}

const isEditMode = computed(() => !!localVisit.value.id)

const availableServices = computed(() => {
  const client = planningStore.clients.find((c: Client) => c.id === localVisit.value.id_cliente)
  if (client?.serviceSheet?.services?.length) {
    return client.serviceSheet.services.filter((s: Service) => s.estado_servicio === 'Activo')
  }
  return settingsStore.businessData.serviceTypes || []
})

const availableLocations = computed(() => {
  if (!localVisit.value.id_cliente) return []
  const client = planningStore.clients.find((c: Client) => c.id === localVisit.value.id_cliente)
  if (!client) return []

  const locations = [{ text: `Principal - ${client.direccion}`, value: client.direccion }]
  if (client.sucursales) {
    // @ts-ignore
    client.sucursales.forEach((s) =>
      locations.push({ text: `${s.nombre} - ${s.direccion}`, value: s.direccion }),
    )
  }
  return locations
})
const selectedServiceBranches = computed(() => {
  const client = planningStore.clients.find((c: Client) => c.id === localVisit.value.id_cliente)
  const service = availableServices.value.find((s: any) => (s.tipo_servicio || s.name) === localVisit.value.tipo_visita) as Service | undefined
  if (!client || !service?.sucursales_asignadas?.length) return []
  return availableLocations.value.filter((location) => service.sucursales_asignadas!.some((assigned) => {
    if (assigned === 'Principal') return location.value === client.direccion
    const branch = client.sucursales?.find((item: any) => item.id === assigned || item.nombre === assigned)
    return branch?.direccion === location.value
  }))
})

watch(
  () => props.show,
  (newVal) => {
    if (newVal) {
      activeTab.value = 'details'
      namingTemplate.value = false
      managedTemplateId.value = ''
      editingNoteTemplate.value = null
    }
    if (!newVal) isSubmitting.value = false

    if (newVal) {
      if (props.visit) {
        // ✅ SOLUCIÓN: FullCalendar encapsula los datos en 'extendedProps'
        const actualVisitData = (props.visit as any).extendedProps || props.visit

        const client = planningStore.clients.find((c: Client) => c.id === actualVisitData.id_cliente)
        if (client) {
          localVisit.value.id_cliente = client.id
          clientSearchTerm.value = client.nombreComercial
        }

        const visitDate = props.visit.start || actualVisitData.fecha_visita
        const dateObj = new Date(visitDate)
        const colombiaDateTime = !isNaN(dateObj.getTime()) ? formatColombiaDateTime(dateObj) : null

        localVisit.value = {
          ...actualVisitData,
          internalNotes: [...(actualVisitData.internalNotes || [])],
          fecha_visita_date: colombiaDateTime?.date || '',
          fecha_visita_time: !isNaN(dateObj.getTime())
            ? colombiaDateTime?.time || '08:00'
            : '08:00',
        }
        nextTick(() => {
          localVisit.value.tipo_visita = actualVisitData.tipo_visita
          localVisit.value.ubicacion = actualVisitData.ubicacion
        })
      } else {
        clientSearchTerm.value = ''
        selectedBranchAddresses.value = []
        localVisit.value = {
          fecha_visita_date: props.initialSlot?.date || (props.selectedDate
            ? formatDateInput(props.selectedDate)
            : formatDateInput(new Date())),
          fecha_visita_time: props.initialSlot?.time || settingsStore.workspacePreferences.operations.opensAt,
          estado_visita: 'Programada',
          fumigadores_asignados: props.initialSlot?.technician ? [props.initialSlot.technician] : [],
          isUrgent: false
        }
      }
      initializeTimeRange()
    }
  },
)

async function updateOrganizerName(zone: string | undefined) {
  if (!zone) {
    organizerName.value = 'Desconocido'
    return
  }
  try {
    const getOrganizerFn = httpsCallable(functions, 'getCoordinatorForZone')
    const result = (await getOrganizerFn({ zone })) as { data: { name: string } }
    organizerName.value = result.data.name || 'No asignado'
  } catch (error) {
    organizerName.value = 'Error al buscar'
  }
}

watch(
  () => localVisit.value.id_cliente,
  (newClientId) => {
    const client = planningStore.clients.find((c: Client) => c.id === newClientId)
    updateOrganizerName(client?.zona)

    localVisit.value.zona = client?.zona || 'Sin Zona'

    if (!isEditMode.value) {
      localVisit.value.tipo_visita = ''
      localVisit.value.ubicacion = ''
      selectedBranchAddresses.value = []
    }
  },
)

watch(
  () => localVisit.value.ubicacion,
  (newLocation) => {
    const client = planningStore.clients.find((c: Client) => c.id === localVisit.value.id_cliente)
    const sucursal = client?.sucursales?.find((s: any) => s.direccion === newLocation)

    const targetZone = sucursal?.zona || client?.zona || 'Sin Zona'
    localVisit.value.zona = targetZone

    updateOrganizerName(sucursal?.zona || client?.zona)
  },
)

watch(
  () => localVisit.value.tipo_visita,
  (newTipo) => {
    // Si no hay tipo, o si estamos en modo edición y ya hay una ubicación guardada, no hacemos nada
    if (!newTipo || (isEditMode.value && localVisit.value.ubicacion)) return

    const client = planningStore.clients.find((c: Client) => c.id === localVisit.value.id_cliente)
    if (client?.serviceSheet?.services) {
      const service = client.serviceSheet.services.find((s: Service) => s.tipo_servicio === newTipo)

      selectedBranchAddresses.value = selectedServiceBranches.value.map((location) => location.value)
      if (selectedBranchAddresses.value.length === 1) localVisit.value.ubicacion = selectedBranchAddresses.value[0]
    }
  }
)

const applyTemplate = (templateId: string) => {
  if (!templateId) return
  const template = planningStore.visitTemplates.find((t: VisitTemplate) => t.id === templateId)
  if (template) {
    localVisit.value.tipo_visita = template.tipo_visita
    localVisit.value.notas_visita = template.notas_visita
    showToast({
      title: 'Plantilla Aplicada',
      message: `Cargada configuración de "${template.templateName}".`,
      type: 'info',
    })
  }
}

const handleSubmit = async () => {
  if (isSubmitting.value || props.saving) return
  if (!Number.isFinite(durationMinutes.value) || durationMinutes.value <= 0) {
    showToast({ title: 'Revisa el horario', message: 'El fin de la visita debe ser posterior al inicio.', type: 'warning' })
    return
  }
  isSubmitting.value = true

  const client = planningStore.clients.find((c: Client) => c.id === localVisit.value.id_cliente)
  const savedVisit = props.visit?.extendedProps || props.visit
  const sameLocation = savedVisit?.id &&
    savedVisit.id_cliente === localVisit.value.id_cliente &&
    savedVisit.ubicacion === localVisit.value.ubicacion
  const branch = sameLocation && savedVisit.sucursal ? undefined : client?.sucursales?.find(
    item => item.direccion === localVisit.value.ubicacion,
  )
  const visitZone = (sameLocation ? savedVisit.zona : undefined) || branch?.zona || client?.zona || 'Sin Zona'
  const branchName = sameLocation && typeof savedVisit.sucursal === 'string' && savedVisit.sucursal
    ? savedVisit.sucursal
    : (branch?.nombre || '')

  const visitToSave: typeof localVisit.value & { duracion_minutos?: number; sucursal: string; visitGroupId?: string } = {
    ...localVisit.value,
    zona: visitZone,
    sucursal: branchName,
  }
  if (savedVisit && (visitToSave.notas_visita ?? '') === (savedVisit.notas_visita ?? '')) {
    delete visitToSave.notas_visita
  }
  visitToSave.duracion_minutos = durationMinutes.value
  const locationsToSave = !visitToSave.id && selectedBranchAddresses.value.length > 1
    ? availableLocations.value.filter((location) => selectedBranchAddresses.value.includes(location.value))
    : []
  // La selección múltiple de sucursales solo aplica al crear visitas en bloque.
  // Al editar una visita existente, la sucursal ya está representada por su ubicación;
  // el selector múltiple no se muestra y no debe bloquear el cambio de fecha o técnico.
  if (!isEditMode.value && selectedServiceBranches.value.length > 1 && selectedBranchAddresses.value.length === 0) {
    isSubmitting.value = false
    showToast({ title: 'Selecciona sucursales', message: 'Elige al menos una sucursal para programar el servicio.', type: 'warning' })
    return
  }
  if (locationsToSave.length > 1) visitToSave.visitGroupId = crypto.randomUUID()
  const combinedDateTime = new Date(visitStart.value)
  visitToSave.fecha_visita = combinedDateTime.toISOString()
  delete visitToSave.fecha_visita_date
  delete visitToSave.fecha_visita_time

  if (!visitToSave.id) {
    visitToSave.calendarOwnerUid = planningStore.selectedCalendarUid !== 'internal'
      ? planningStore.selectedCalendarUid
      : authStore.user?.uid
  }

  const emitVisits = () => {
    if (locationsToSave.length <= 1) {
      emit('save', visitToSave)
      return
    }
    const clientBranches = client?.sucursales ?? []
    const visits = locationsToSave.map((location) => {
      const branch = clientBranches.find((item: any) => item.direccion === location.value)
      return {
        ...visitToSave,
        ubicacion: location.value,
        sucursal: location.value === client?.direccion ? '' : (branch?.nombre || ''),
        zona: branch?.zona || client?.zona || 'Sin Zona',
      }
    })
    emit('save', visits)
  }
  const technicians = visitToSave.fumigadores_asignados || []

  if (technicians.length === 0 || visitToSave.isUrgent) {
    isSubmitting.value = false
    emitVisits()
    return
  }

  try {
    const checkForConflictsFn = httpsCallable(functions, 'checkForConflicts')
    const result = (await checkForConflictsFn({
      technicians: technicians,
      startTimeISO: combinedDateTime.toISOString(),
      durationMinutes: visitToSave.duracion_minutos,
      visitIdToIgnore: visitToSave.id || null,
    })) as { data: { hasConflict: boolean; conflictingClient?: string; conflictingTechnician?: string } }

    if (result.data.hasConflict) {
      showDialog({
        appearance: 'planning',
        title: 'Conflicto de Horario',
        message: `El técnico <strong>${result.data.conflictingTechnician}</strong> ya tiene una visita con <strong>${result.data.conflictingClient}</strong>. <br><br>¿Desea ignorar el aviso y programar de todas formas?`,
        isConfirmation: true,
        confirmationText: 'Sí, programar',
        onConfirm: () => {
          isSubmitting.value = false
          emitVisits()
        }
      })
    } else {
      isSubmitting.value = false
      emitVisits()
    }
  } catch (error: any) {
    isSubmitting.value = false
    showToast({
      title: 'Error de Verificación',
      message: `No se pudo verificar disponibilidad: ${error.message}`,
      type: 'error',
    })
  }
}

const handleDelete = async () => {
  if (localVisit.value.id) {
    showDialog({
      appearance: 'planning',
      title: 'Eliminar Visita',
      message: '¿Estás seguro de que deseas eliminar esta visita programada? Esta acción no se puede deshacer.',
      isConfirmation: true,
      confirmationText: 'Sí, Eliminar',
      onConfirm: async () => {
        try {
          const deleteFn = httpsCallable(functions, 'deleteVisitAndCalendarEvent')
          await deleteFn({ visitId: localVisit.value.id })
          showToast({ title: 'Éxito', message: 'Visita eliminada correctamente.', type: 'success' })
          emit('refresh')
          emit('close')
        } catch (error: any) {
          showToast({
            title: 'Error',
            message: `No se pudo eliminar la visita: ${error.message}`,
            type: 'error',
          })
        }
      }
    })
  }
}

// Técnicos ordenados por zona (Asignación Inteligente)
const sortedTechnicians = computed(() => {
  const visitZone = localVisit.value.zona
  if (!visitZone) return planningStore.technicians

  return [...planningStore.technicians].sort((a: any, b: any) => {
    const aInZone = a.zona === visitZone ? 1 : 0
    const bInZone = b.zona === visitZone ? 1 : 0
    return bInZone - aInZone
  })
})

const addChatNote = () => {
  if (!newChatNote.value.trim()) return
  const note = {
    id: crypto.randomUUID(),
    text: newChatNote.value,
    author: authStore.user?.displayName || authStore.user?.email || 'Usuario',
    timestamp: new Date().toISOString()
  }
  if (!localVisit.value.internalNotes) localVisit.value.internalNotes = []
  localVisit.value.internalNotes.push(note)
  newChatNote.value = ''
}
const agendaHours = computed(() => {
  const settings = settingsStore.workspacePreferences.operations
  const opens = Number(settings.opensAt.slice(0, 2))
  const closes = Number(settings.closesAt.slice(0, 2)) + Number(settings.closesAt.slice(3)) / 60
  const selected = Number(localVisit.value.fecha_visita_time?.slice(0, 2) || opens)
  const first = Math.min(opens, selected)
  const last = Math.min(24, Math.max(Math.ceil(closes), selected + 1))
  return Array.from({ length: last - first }, (_, index) => String(first + index).padStart(2, '0') + ':00')
})

const agendaByTechnician = computed(() => {
  const dayStart = colombiaTimestamp((localVisit.value.fecha_visita_date || '') + 'T00:00')
  const dayEnd = dayStart + 86_400_000
  const byTechnician = new Map<string, { start: number; end: number }[]>()
  for (const visit of planningStore.monthlyVisits) {
    if (visit.id === localVisit.value.id || visit.estado_visita === 'Cancelada') continue
    const start = new Date(visit.fecha_visita).getTime()
    const end = start + (visit.duracion_minutos || 60) * 60_000
    if (!(start < dayEnd && end > dayStart)) continue
    for (const name of visit.fumigadores_asignados || []) {
      const slots = byTechnician.get(name) || []
      slots.push({ start, end })
      byTechnician.set(name, slots)
    }
  }
  return byTechnician
})

function slotStatus(hour: string, technician: string) {
  const start = colombiaTimestamp((localVisit.value.fecha_visita_date || '') + 'T' + hour)
  const end = start + 3_600_000
  const busy = agendaByTechnician.value.get(technician)?.some(slot => slot.start < end && slot.end > start)
  const selected = localVisit.value.fumigadores_asignados?.includes(technician) &&
    visitStart.value < end && colombiaTimestamp(visitEnd.value) > start
  if (selected) return busy ? 'Posible cruce' : 'Esta visita'
  return busy ? 'Ocupado' : '—'
}

function chooseSlot(hour: string, technician: string) {
  localVisit.value.fecha_visita_time = hour
  shiftVisitEnd()
  const assigned = localVisit.value.fumigadores_asignados || []
  if (!assigned.includes(technician)) localVisit.value.fumigadores_asignados = [...assigned, technician]
}

</script>

<template>
  <div v-if="show" class="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6" role="dialog"
    aria-modal="true" aria-labelledby="visit-form-title" @keydown.esc.stop="!saving && !isSubmitting && $emit('close')">
    <!-- Backdrop -->
    <div class="fixed inset-0 bg-[#0a0a0a]/80 backdrop-blur-sm transition-opacity" @click="!saving && !isSubmitting && $emit('close')"></div>

    <!-- Modal Panel -->
    <div
      class="relative bg-[var(--shell-surface)] rounded-2xl border border-[var(--shell-border)] shadow-2xl w-full max-w-7xl flex flex-col max-h-[calc(100dvh-2rem)] overflow-hidden transform transition-all animate-fade-in">

      <!-- Header -->
      <div class="visit-form-header flex shrink-0 items-start justify-between gap-3 p-4 sm:p-5">
        <div class="flex items-center gap-4">
          <div class="visit-form-icon grid size-11 shrink-0 place-items-center rounded-xl">
            <i class="fas fa-calendar-check text-2xl"></i>
          </div>
          <div>
            <h2 id="visit-form-title" class="text-xl font-extrabold">
              {{ isEditMode ? 'Gestionar Visita' : 'Programar Visita' }}
            </h2>
            <p class="mt-1 text-sm text-[var(--shell-muted)]">{{ localVisit.nombre_cliente || 'Planeación de servicios' }}</p>
          </div>
        </div>
        <button @click="!saving && !isSubmitting && $emit('close')" class="visit-form-button" type="button" aria-label="Cerrar formulario de visita" :disabled="saving || isSubmitting">
          <i class="fas fa-times text-xl"></i>
        </button>
      </div>

      <!-- Tab Navigation -->
      <div class="visit-tabs flex shrink-0 overflow-x-auto px-3" role="group" aria-label="Secciones de la visita">
        <button type="button" :aria-pressed="activeTab === 'details'" @click="activeTab = 'details'"
          class="visit-tab shrink-0 border-b-2 px-3 py-3 text-sm font-semibold"
          :class="activeTab === 'details' ? 'border-[#d60000] visit-active' : 'border-transparent text-[var(--shell-muted)]'">
          Información General
        </button>
        <button v-if="isEditMode" type="button" :aria-pressed="activeTab === 'history'" @click="activeTab = 'history'"
          class="visit-tab shrink-0 border-b-2 px-3 py-3 text-sm font-semibold"
          :class="activeTab === 'history' ? 'border-[#d60000] visit-active' : 'border-transparent text-[var(--shell-muted)]'">
          Historial de Cambios
        </button>
        <button v-if="isEditMode" type="button" :aria-pressed="activeTab === 'chat'" @click="activeTab = 'chat'"
          class="visit-tab shrink-0 border-b-2 px-3 py-3 text-sm font-semibold"
          :class="activeTab === 'chat' ? 'border-[#d60000] visit-active' : 'border-transparent text-[var(--shell-muted)]'">
          Notas Internas
        </button>
      </div>

      <!-- Main Form -->
      <form @submit.prevent="handleSubmit" class="visit-form-body min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">

        <!-- Pestaña: DETALLES -->
        <div v-show="activeTab === 'details'" class="space-y-6 animate-fade-in">

          <!-- Sección: Plantilla y Cliente -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div class="md:col-span-2">
              <label class="text-xs font-bold text-[var(--shell-muted)] uppercase tracking-wider mb-2 block">Cliente <span
                  class="text-[#d60000]">*</span></label>
              <div ref="clientSearchContainer" class="relative">
                <input v-model="clientSearchTerm" type="search" class="input-field-dark w-full"
                  placeholder="Buscar cliente..." autocomplete="off" @focus="showClientResults = true"
                  @input="handleClientSearchInput" />
                <i
                  class="fas fa-search absolute right-3 top-1/2 -translate-y-1/2 text-[var(--shell-muted)] pointer-events-none"></i>

                <div v-if="showClientResults"
                  class="absolute left-0 right-0 top-full mt-2 z-30 max-h-56 overflow-y-auto custom-scrollbar bg-[var(--shell-surface)] border border-[var(--shell-border)] rounded-lg shadow-2xl">
                  <button v-for="client in filteredClients" :key="client.id" type="button"
                    class="block w-full px-4 py-3 text-left hover:bg-[var(--shell-input)] border-b border-white/5 last:border-0"
                    @click="selectClient(client)">
                    <span class="block text-sm font-semibold text-[var(--shell-text)]">{{ client.nombreComercial }}</span>
                    <span class="block text-xs text-[var(--shell-muted)]">{{ client.ciudad || client.zona || 'Sin ubicación'
                      }}</span>
                  </button>
                  <div v-if="filteredClients.length === 0" class="px-4 py-5 text-center text-sm text-[var(--shell-muted)]">
                    No se encontraron clientes.
                  </div>
                </div>
              </div>
              <input v-model="localVisit.id_cliente" type="text" required tabindex="-1" aria-hidden="true"
                class="sr-only" />
            </div>
          </div>

          <!-- Sección: Servicio y Ubicación -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6 p-4 bg-[var(--shell-input)] rounded-xl border border-[var(--shell-border)]">
            <div>
              <label class="text-xs font-bold text-[var(--shell-muted)] uppercase tracking-wider mb-2 block">Servicio a
                Realizar</label>
              <select v-model="localVisit.tipo_visita" class="input-field-dark w-full" required
                :disabled="!localVisit.id_cliente">
                <option disabled value="">Seleccione tipo...</option>
                <option v-for="s in availableServices" :key="(s as any).name || (s as any).tipo_servicio"
                  :value="(s as any).tipo_servicio || (s as any).name">
                  {{ (s as any).tipo_servicio || (s as any).name }}
                </option>
              </select>
            </div>
            <div v-if="selectedServiceBranches.length > 1 && !isEditMode" class="md:col-span-2">
              <label class="text-xs font-bold text-[var(--shell-muted)] uppercase tracking-wider mb-2 block">Sucursales asignadas al servicio</label>
              <div class="grid gap-2 sm:grid-cols-2">
                <label v-for="loc in selectedServiceBranches" :key="loc.value" class="flex items-start gap-2 rounded-lg border border-[var(--shell-border)] p-3 text-sm">
                  <input v-model="selectedBranchAddresses" type="checkbox" :value="loc.value" class="mt-0.5 accent-red-600" />
                  <span>{{ loc.text }}</span>
                </label>
              </div>
              <p class="mt-1 text-xs text-[var(--shell-muted)]">Se creará una visita por sucursal, con la misma fecha, horario y técnicos.</p>
            </div>
            <div v-else>
              <label class="text-xs font-bold text-[var(--shell-muted)] uppercase tracking-wider mb-2 block">Punto de Servicio /
                Ubicación</label>
              <select v-model="localVisit.ubicacion" class="input-field-dark w-full" required
                :disabled="!localVisit.id_cliente">
                <option disabled value="">Seleccione dirección...</option>
                <option v-for="loc in availableLocations" :key="loc.value" :value="loc.value">{{ loc.text }}</option>
              </select>
            </div>
          </div>

          <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section class="min-w-0 rounded-xl border border-[var(--shell-border)] bg-[var(--shell-input)] p-4">
              <h3 class="text-lg font-bold">Agenda del equipo</h3>
              <label class="mt-3 block text-sm font-semibold">Fecha de inicio
                <input type="date" aria-label="Fecha de inicio" v-model="localVisit.fecha_visita_date" @change="shiftVisitEnd" class="input-field-dark w-full" required />
              </label>
              <p class="my-3 text-xs text-[var(--shell-muted)]">Consulta las visitas cargadas. Los cruces se verifican al guardar.</p>
              <div v-if="sortedTechnicians.length" class="max-h-96 overflow-auto rounded-lg border border-[var(--shell-border)]">
                <table class="w-full border-collapse text-center text-xs">
                  <thead class="sticky top-0 bg-[var(--shell-surface)]">
                    <tr>
                      <th scope="col" class="p-2">Hora</th>
                      <th v-for="tech in sortedTechnicians" :key="tech.id" scope="col" class="min-w-28 border-l border-[var(--shell-border)] p-2">{{ tech.nombreCompleto }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="hour in agendaHours" :key="hour" class="border-t border-[var(--shell-border)]">
                      <th scope="row" class="p-2 tabular-nums">{{ hour }}</th>
                      <td v-for="tech in sortedTechnicians" :key="tech.id" class="border-l border-[var(--shell-border)] p-1">
                        <button type="button" class="w-full rounded p-2 hover:ring-1 hover:ring-red-500"
                          :class="{ 'bg-red-500/15 font-bold': ['Esta visita', 'Posible cruce'].includes(slotStatus(hour, tech.nombreCompleto)) }"
                          :aria-label="tech.nombreCompleto + ', ' + hour + ', ' + slotStatus(hour, tech.nombreCompleto)"
                          :disabled="!localVisit.fecha_visita_date" @click="chooseSlot(hour, tech.nombreCompleto)">
                          {{ slotStatus(hour, tech.nombreCompleto) }}
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p v-else class="text-sm text-[var(--shell-muted)]">No hay técnicos disponibles en la selección actual.</p>
            </section>
            <section class="min-w-0 space-y-4 rounded-xl border border-[var(--shell-border)] p-4">
              <h3 class="text-lg font-bold">Detalles de la visita</h3>
          <!-- Sección: Fecha, Hora y Estado -->
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">

            <div>
              <label class="text-xs font-bold text-[var(--shell-muted)] uppercase tracking-wider mb-2 block">Hora de inicio</label>
              <input type="time" aria-label="Hora de inicio" v-model="localVisit.fecha_visita_time" class="input-field-dark w-full" required @change="shiftVisitEnd" />
            </div>
            <div>
              <label for="visitEnd" class="form-label block text-xs font-bold">Fecha y hora de fin</label>
              <input id="visitEnd" v-model="visitEnd" type="datetime-local" class="input-field-dark mt-2 w-full" required />
              <p v-if="durationLabel" class="mt-1 text-xs text-[var(--shell-muted)]">Duración: {{ durationLabel }} · Hora de Colombia</p>
              <p v-else-if="visitEnd" class="mt-1 text-xs visit-active">El fin debe ser posterior al inicio.</p>
              <p v-if="durationLabel && ((localVisit.fecha_visita_time || '') < settingsStore.workspacePreferences.operations.opensAt ||
                visitEnd.slice(11) > settingsStore.workspacePreferences.operations.closesAt || visitEnd.slice(0, 10) !== localVisit.fecha_visita_date)"
                class="mt-1 text-xs visit-active">El rango queda fuera del horario de atención configurado.</p>
            </div>
            <div>
              <label class="text-xs font-bold text-[var(--shell-muted)] uppercase tracking-wider mb-2 block">Estado de
                Gestión</label>
              <select v-model="localVisit.estado_visita" class="input-field-dark w-full" required>
                <option>Programada</option>
                <option>Realizada</option>
                <option>Cancelada</option>
              </select>
            </div>
          </div>

          <!-- Sección: Técnicos -->
          <div>
            <label class="text-xs font-bold text-[var(--shell-muted)] uppercase tracking-wider mb-2 block">Asignación de
              Técnicos</label>
            <div
              class="bg-[var(--shell-input)] p-2 rounded-xl border border-[var(--shell-border)] min-h-[100px] max-h-40 overflow-y-auto custom-scrollbar">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label v-for="tech in sortedTechnicians" :key="tech.id"
                  class="flex items-center p-2 rounded-lg hover:bg-[var(--shell-input)] cursor-pointer transition-colors border border-transparent"
                  :class="localVisit.fumigadores_asignados?.includes(tech.nombreCompleto) ? 'bg-red-900/20 border-red-500/30' : ''">
                  <input type="checkbox" :value="tech.nombreCompleto" v-model="localVisit.fumigadores_asignados"
                    class="rounded border-[var(--shell-border)] text-[#d60000] focus:ring-[#d60000] bg-[var(--shell-input)] mr-3">
                  <div class="flex flex-col">
                    <span class="text-sm text-[var(--shell-muted)]">{{ tech.nombreCompleto }}</span>
                    <span v-if="(tech as any).zona === localVisit.zona"
                      class="text-[9px] text-green-400 font-bold uppercase tracking-wider">Recomendado</span>
                  </div>
                </label>
              </div>
            </div>
          </div>

          <details class="rounded-lg border border-[var(--shell-border)] p-3">
            <summary class="cursor-pointer font-semibold">Notas y plantillas</summary>
            <div class="mt-3">
            <section v-if="availableTemplates.length || canSaveNoteTemplate"
              class="mb-3 rounded-xl border border-[var(--shell-border)] bg-[var(--shell-input)] p-3" aria-label="Plantillas">
              <h3 class="mb-2 text-sm font-bold"><i class="fas fa-file-alt visit-active mr-1" aria-hidden="true"></i> Plantillas</h3>
              <label v-if="availableTemplates.length" class="grid gap-1 text-xs font-semibold">
                Selecciona una plantilla
                <select v-model="managedTemplateId" class="input-field-dark" :disabled="savingTemplate">
                  <option value="">Sin seleccionar</option>
                  <option v-for="item in availableTemplates" :key="item.id" :value="item.id">{{ item.templateName }}</option>
                </select>
              </label>
              <div v-if="selectedTemplate?.notas_visita?.trim()" class="mt-2 rounded-lg border border-[var(--shell-border)] p-3">
                <p class="text-xs font-bold">Vista previa de la nota</p>
                <p class="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words text-sm">{{ selectedTemplate.notas_visita }}</p>
              </div>
              <div class="mt-2 flex flex-wrap gap-2">
                <button v-if="selectedTemplate?.notas_visita?.trim()" type="button" class="visit-form-button"
                  :disabled="savingTemplate" @click="insertNoteTemplate">Insertar nota</button>
                <button v-if="!isEditMode && selectedTemplate && !selectedTemplate.notesOnly && selectedTemplate.tipo_visita"
                  type="button" class="visit-form-button" :disabled="savingTemplate"
                  @click="applyTemplate(selectedTemplate.id)">Aplicar tipo y notas</button>
                <template v-if="canSaveNoteTemplate">
                  <button type="button" class="visit-form-button" :disabled="savingTemplate"
                    @click="openNoteTemplateEditor()">Nueva plantilla</button>
                  <button v-if="selectedTemplate" type="button" class="visit-form-button" :disabled="savingTemplate"
                    @click="editSelectedNoteTemplate">Editar</button>
                  <button v-if="selectedTemplate" type="button" class="visit-form-button visit-active" :disabled="savingTemplate"
                    @click="deleteSelectedNoteTemplate">Archivar</button>
                </template>
              </div>
            <div v-if="namingTemplate" class="mt-3 grid gap-2 rounded-lg border border-[var(--shell-border)] bg-[var(--shell-surface)] p-3">
              <p class="text-sm font-bold">{{ editingNoteTemplate ? 'Editar plantilla' : 'Nueva plantilla de notas' }}</p>
              <label class="grid gap-1 text-xs font-semibold">
                Nombre de la plantilla
                <input v-model="templateName" type="text" maxlength="100" class="input-field-dark" @keydown.enter.prevent="saveNoteTemplate" />
              </label>
              <label class="grid gap-1 text-xs font-semibold">
                Texto de la plantilla
                <textarea v-model="templateBody" rows="3" class="input-field-dark"></textarea>
              </label>
              <div class="flex flex-wrap justify-end gap-2">
                <button type="button" class="visit-form-button" :disabled="savingTemplate" @click="namingTemplate = false">Cancelar</button>
                <button type="button" class="visit-form-button visit-primary" :disabled="!templateName.trim() || (templateNeedsNotes && !templateBody.trim()) || savingTemplate" @click="saveNoteTemplate">
                  {{ savingTemplate ? 'Guardando…' : 'Guardar plantilla' }}
                </button>
              </div>
            </div>
            </section>
            <textarea v-model="localVisit.notas_visita" rows="3" class="input-field-dark w-full resize-none"
              placeholder="Escribe instrucciones especiales para los técnicos..."></textarea>
            </div>
          </details>

          <!-- Sección: Urgencia y Organizador -->
          <div class="flex flex-col justify-between gap-3 border-t border-[var(--shell-border)] pt-4 xl:flex-row xl:items-center">
            <div class="flex items-center gap-4 px-4 py-3 rounded-2xl transition-all w-full sm:w-auto"
              :class="localVisit.isUrgent ? 'bg-red-500/10 border border-red-500/30' : 'bg-[var(--shell-input)] border border-transparent'">
              <div class="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" v-model="localVisit.isUrgent" class="sr-only peer" />
                <div
                  class="w-11 h-6 bg-gray-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-600">
                </div>
              </div>
              <div class="flex flex-col">
                <span class="text-sm font-bold uppercase tracking-wide"
                  :class="localVisit.isUrgent ? 'text-red-400' : 'text-[var(--shell-muted)]'">Marcar como Urgente</span>
                <span class="text-[10px] text-[var(--shell-muted)]">Ignora advertencias de agenda</span>
              </div>
            </div>

            <div class="text-right flex flex-col items-end">
              <span class="text-[10px] text-[var(--shell-muted)] font-bold uppercase tracking-widest">Sincronización de
                Calendario</span>
              <p class="text-sm text-[var(--shell-muted)] flex items-center gap-2">
                <i class="fas fa-user-circle text-[#d60000]"></i>
                {{ organizerName || 'Cargando...' }}
              </p>
            </div>
          </div>
          <details class="rounded-lg border border-[var(--shell-border)] p-3">
            <summary class="cursor-pointer font-semibold">Invitados y Google Calendar</summary>
            <div class="mt-3 space-y-3">
            <label class="text-xs font-bold text-[var(--shell-muted)] uppercase tracking-wider flex items-center gap-2">
              <i class="fas fa-envelope text-[#d60000]"></i> Correos del Cliente a Invitar ({{ currentClientName }})
            </label>
            <p class="text-[11px] text-[var(--shell-muted)]">
              Añade un nuevo correo o selecciona de la lista de contactos frecuentes de este cliente.
            </p>

            <!-- 1. Correos ACTIVOS para esta visita -->
            <div v-if="localVisit.client_emails && localVisit.client_emails.length > 0" class="space-y-1">
              <span class="text-[10px] text-red-400 font-bold uppercase">Incluidos en esta invitación:</span>
              <div class="flex flex-wrap gap-2">
                <span
                  v-for="email in localVisit.client_emails"
                  :key="email"
                  class="text-xs px-3 py-1.5 rounded-lg border bg-red-900/40 border-red-500 text-white flex items-center gap-2"
                >
                  <i class="fas fa-check text-red-300"></i>
                  {{ email }}
                  <button type="button" @click="toggleClientEmail(email)" class="text-red-300 hover:text-white ml-1">
                    <i class="fas fa-times"></i>
                  </button>
                </span>
              </div>
            </div>

            <!-- 2. Correos frecuentes guardados del cliente (Historial) -->
            <div v-if="clientSavedEmails.length > 0" class="space-y-1 pt-2 border-t border-white/5">
              <span class="text-[10px] text-[var(--shell-muted)] font-bold uppercase">Contactos guardados del cliente:</span>
              <div class="flex flex-wrap gap-2">
                <button
                  v-for="email in clientSavedEmails"
                  :key="email"
                  type="button"
                  @click="toggleClientEmail(email)"
                  class="text-xs px-3 py-1.5 rounded-lg border transition-all flex items-center gap-2"
                  :class="localVisit.client_emails?.includes(email) ? 'bg-red-900/40 border-red-500 text-white' : 'bg-[var(--shell-input)] border-[var(--shell-border)] text-[var(--shell-muted)] hover:text-white'"
                >
                  <i class="fas" :class="localVisit.client_emails?.includes(email) ? 'fa-check-square text-red-400' : 'fa-square'"></i>
                  {{ email }}
                </button>
              </div>
            </div>

            <!-- Input para añadir un nuevo correo al vuelo -->
            <div class="flex gap-2 pt-2">
              <input
                type="email"
                v-model="newClientEmailInput"
                class="input-field-dark w-full text-xs"
                placeholder="Escribe un correo nuevo y presiona añadir..."
                @keyup.enter="addNewClientEmail"
              />
              <button
                type="button"
                @click="addNewClientEmail"
                class="btn btn-secondary bg-white/10 text-xs px-4"
              >
                <i class="fas fa-plus"></i> Añadir
              </button>
            </div>
          </div>

          </details>
            </section>
          </div>
        </div>

        <!-- Pestaña: HISTORIAL -->
        <div v-show="activeTab === 'history'" class="space-y-4 animate-fade-in">
          <div v-if="!visit?.history?.length" class="flex flex-col items-center justify-center py-20 text-gray-600">
            <i class="fas fa-history text-4xl mb-3 opacity-20"></i>
            <p>No se registran cambios previos para esta visita.</p>
          </div>
          <div v-else
            class="space-y-4 relative before:absolute before:inset-y-0 before:left-4 before:w-0.5 before:bg-white/10">
            <div v-for="log in visit.history" :key="log.id" class="relative pl-10">
              <div
                class="absolute left-2.5 top-1.5 w-3 h-3 bg-[#d60000] rounded-full border-2 border-[var(--shell-surface)] shadow-sm shadow-red-500/50">
              </div>
              <div class="bg-[var(--shell-input)] border border-[var(--shell-border)] p-4 rounded-xl">
                <div class="flex justify-between items-start mb-2">
                  <span class="text-xs font-bold text-[#d60000] uppercase tracking-wider">{{ log.action }}</span>
                  <span class="text-[10px] text-[var(--shell-muted)] font-mono">{{ new Date(log.timestamp).toLocaleString('es-CO', { timeZone: 'America/Bogota' })
                    }}</span>
                </div>
                <p class="text-sm text-[var(--shell-muted)] leading-relaxed">{{ log.details }}</p>
                <div class="mt-2 flex items-center gap-2 text-xs text-[var(--shell-muted)]">
                  <i class="fas fa-user-circle"></i>
                  <span>{{ log.userName || log.userEmail }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Pestaña: CHAT INTERNO -->
        <div v-show="activeTab === 'chat'" class="space-y-4 animate-fade-in h-full flex flex-col">
          <div
            class="flex-grow bg-[var(--shell-input)] rounded-lg p-4 border border-[var(--shell-border)] overflow-y-auto custom-scrollbar min-h-[200px]">
            <div v-if="!localVisit.internalNotes?.length" class="text-center text-[var(--shell-muted)] py-8">
              No hay notas internas registradas.
            </div>
            <div v-else class="space-y-3">
              <div v-for="note in localVisit.internalNotes" :key="note.id"
                class="bg-[var(--shell-input)] p-3 rounded-lg border border-white/5">
                <div class="flex justify-between text-xs text-[var(--shell-muted)] mb-1">
                  <span class="font-bold visit-active">{{ note.author }}</span>
                  <span>{{ new Date(note.timestamp).toLocaleString() }}</span>
                </div>
                <p class="text-sm text-[var(--shell-muted)]">{{ note.text }}</p>
              </div>
            </div>
          </div>
          <div class="flex gap-2">
            <input v-model="newChatNote" @keydown.enter.prevent="addChatNote" type="text" class="input-field-dark w-full"
              placeholder="Escribe una nota rápida..." />
            <button @click="addChatNote" type="button" class="btn btn-primary bg-[#d60000]"><i
                class="fas fa-paper-plane"></i></button>
          </div>
        </div>

      </form>

      <section v-if="scheduleChanged" class="shrink-0 border-t border-[var(--shell-border)] px-4 py-2 text-xs sm:px-5"
        aria-label="Vista previa del movimiento">
        <p class="font-bold">Destino del movimiento</p>
        <p>{{ moveTime.format(visitStart) }} – {{ moveTime.format(colombiaTimestamp(visitEnd)) }}</p>
        <p>{{ localVisit.ubicacion || 'Sede Principal' }} · {{ localVisit.fumigadores_asignados?.join(', ') || 'Sin técnico' }}</p>
      </section>

      <!-- Footer Actions -->
      <div class="visit-footer flex shrink-0 flex-wrap justify-between gap-3 p-4 sm:px-5">
        <button v-if="isEditMode" @click.prevent="handleDelete" type="button"
          class="text-red-400 hover:text-white hover:bg-red-600 transition-all px-4 py-2 rounded-lg font-bold text-sm flex items-center justify-center gap-2">
          <i class="fas fa-trash-alt"></i>
          Eliminar Visita
        </button>
        <div v-else class="hidden sm:block"></div>

        <div class="ml-auto flex flex-wrap justify-end gap-2">
          <button @click="!saving && !isSubmitting && $emit('close')" type="button" :disabled="isSubmitting || saving"
            class="visit-form-button">Cancelar</button>
          <button @click="handleSubmit" type="button" :disabled="isSubmitting || saving"
            class="visit-form-button visit-primary">
            <i v-if="isSubmitting || saving" class="fas fa-spinner fa-spin mr-2"></i>
            <i v-else class="fas fa-save mr-2"></i>
            {{ isSubmitting || saving ? (isEditMode ? 'Guardando...' : 'Creando visita...') : (isEditMode ? (scheduleChanged ? 'Confirmar movimiento' : 'Guardar Cambios') : 'Confirmar Programación') }}
          </button>
        </div>
      </div>

    </div>
  </div>
</template>

<style scoped>
.visit-form-header { border-bottom: 1px solid var(--shell-border); background: linear-gradient(115deg, var(--planning-tint), var(--shell-surface) 72%); }
.visit-form-icon { background: var(--planning-tint); color: var(--planning-accent); }
.visit-tabs, .visit-footer { border-color: var(--shell-border); }
.visit-tabs { border-bottom-width: 1px; }
.visit-active { color: var(--planning-accent); }
.visit-tab:hover { background: var(--shell-input); }
.visit-form-body { scrollbar-color: var(--shell-scroll-thumb) var(--shell-scroll-track); }
.visit-footer { border-top-width: 1px; background: var(--shell-input); }
.visit-form-button { display: inline-flex; min-height: 2.5rem; align-items: center; justify-content: center; padding: 0.45rem 0.75rem; border: 1px solid var(--shell-border); border-radius: 0.55rem; background: var(--shell-surface); color: var(--shell-text); font-size: 0.8rem; font-weight: 650; }
.visit-form-button:hover { background: var(--shell-input); }
.visit-form-button:disabled { opacity: 0.55; }
.visit-primary { background: #c7000c; color: #fff; border-color: #bc000b; }
.visit-primary:hover { background: #a9000a; }
@media (prefers-reduced-motion: reduce) { .animate-fade-in { animation: none !important; } }

.animate-fade-in {
  animation: fadeIn 0.3s ease-out;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(10px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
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
