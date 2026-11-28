<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Technician, Visit } from '@/stores/planning'

type Event = {
  id: string
  title: string
  start: Date
  end: Date
  source: 'internal' | 'google'
  extendedProps?: Partial<Visit>
}

const props = defineProps<{
  day: string
  events: Event[]
  loadedEvents: Event[]
  technicians: Technician[]
  technicianFilter: string
  opensAt: string
  closesAt: string
  canEdit: boolean
  canCreate: boolean
  loading: boolean
}>()

const selectedVisitIds = defineModel<string[]>('selectedVisitIds', { required: true })

const emit = defineEmits<{
  open: [event: Event]
  create: [start: Date, technician: string | null]
  move: [event: Event, start: Date, technicians: string[]]
}>()

const SLOT_MINUTES = 30
const slotHeight = 52
const minute = 60_000
const dayStart = computed(() => Date.parse(props.day + 'T00:00:00-05:00'))
const timeFormat = new Intl.DateTimeFormat('es-CO', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Bogota',
})
const namesOf = (event: Event) => event.extendedProps?.fumigadores_asignados || []
const canMove = (event: Event) => props.canEdit && !props.loading &&
  event.source === 'internal' && event.extendedProps?.estado_visita === 'Programada'
const isInDay = (event: Event) => +event.start < dayStart.value + 1440 * minute && +event.end > dayStart.value
const dayEvents = computed(() => props.events.filter(event => event.source === 'internal' && isInDay(event))
  .sort((a, b) => +a.start - +b.start || +a.end - +b.end))
const externalEvents = computed(() => props.events.filter(event => event.source === 'google' && isInDay(event)))
const minutesFromStart = (date: Date) => (+date - dayStart.value) / minute
const asMinutes = (text: string, fallback: number) => {
  const [hours, minutes] = text.split(':').map(Number)
  return hours !== undefined && minutes !== undefined && Number.isFinite(hours + minutes)
    ? Math.min(1440, Math.max(0, hours * 60 + minutes)) : fallback
}
const firstMinute = computed(() => Math.floor(Math.min(
  asMinutes(props.opensAt, 480),
  ...dayEvents.value.map(event => Math.max(0, minutesFromStart(event.start))),
) / SLOT_MINUTES) * SLOT_MINUTES)
const lastMinute = computed(() => Math.min(1440, Math.ceil(Math.max(
  firstMinute.value + SLOT_MINUTES, asMinutes(props.closesAt, 1080),
  ...dayEvents.value.map(event => Math.min(1440, minutesFromStart(event.end))),
) / SLOT_MINUTES) * SLOT_MINUTES))
const slots = computed(() => Array.from(
  { length: (lastMinute.value - firstMinute.value) / SLOT_MINUTES },
  (_, index) => firstMinute.value + index * SLOT_MINUTES,
))
const position = (minutes: number) => (minutes - firstMinute.value) / SLOT_MINUTES * slotHeight
const timeAt = (minutes: number) => timeFormat.format(dayStart.value + minutes * minute)
const range = (event: Event) => timeFormat.format(event.start) + '–' + timeFormat.format(event.end)

const lanes = computed(() => {
  const names = new Set([
    ...props.technicians.map(tech => tech.nombreCompleto),
    ...dayEvents.value.flatMap(namesOf),
  ].filter(name => name && (props.technicianFilter === 'todos' || props.technicianFilter === name)))
  return [null, ...names].map(technician => {
    const events = dayEvents.value.filter(event => technician ? namesOf(event).includes(technician) : !namesOf(event).length)
      .sort((a, b) => +a.start - +b.start || +a.end - +b.end)
    const occupiedSlots = new Set<number>()
    for (const event of props.loadedEvents) {
      if (event.source !== 'internal' || !isInDay(event) || event.extendedProps?.estado_visita === 'Cancelada') continue
      if (technician ? !namesOf(event).includes(technician) : namesOf(event).length) continue
      const first = Math.floor(minutesFromStart(event.start) / SLOT_MINUTES) * SLOT_MINUTES
      const end = Math.min(1440, minutesFromStart(event.end))
      for (let slot = Math.max(first, firstMinute.value); slot < end; slot += SLOT_MINUTES) occupiedSlots.add(slot)
    }
    const cards: { event: Event; lane: number; width: number; top: number; height: number }[] = []
    let group: typeof cards = []
    let ends: number[] = []
    const finishGroup = () => {
      for (const card of group) card.width = ends.length
      cards.push(...group)
      group = []
      ends = []
    }
    for (const event of events) {
      const start = Math.max(firstMinute.value, minutesFromStart(event.start))
      const end = Math.min(lastMinute.value, minutesFromStart(event.end))
      const top = position(start)
      const height = Math.max(24, position(end) - top)
      if (ends.every(value => value <= top)) finishGroup()
      let lane = ends.findIndex(value => value <= top)
      if (lane < 0) lane = ends.length
      ends[lane] = top + height
      group.push({ event, lane, width: 1, top, height })
    }
    finishGroup()
    return { technician, cards, occupiedSlots }
  })
})

const conflicts = computed(() => {
  const byTechnician = new Map<string, Event[]>()
  for (const event of props.loadedEvents) {
    if (event.source !== 'internal' || event.extendedProps?.estado_visita !== 'Programada' || !isInDay(event)) continue
    for (const technician of new Set(namesOf(event))) {
      const events = byTechnician.get(technician) || []
      events.push(event)
      byTechnician.set(technician, events)
    }
  }
  const result = new Map<string, string[]>()
  for (const [technician, events] of byTechnician) {
    events.sort((a, b) => +a.start - +b.start)
    for (const [index, event] of events.entries()) {
      for (let i = index + 1; i < events.length; i++) {
        const other = events[i]
        if (!other || +other.start >= +event.end) break
        for (const [first, second] of [[event, other], [other, event]] as const) {
          const details = result.get(first.id) || []
          details.push(technician + ' · ' + second.title + ' (' + range(second) + ')')
          result.set(first.id, details)
        }
      }
    }
  }
  return result
})

const drag = ref<{ event: Event; technician: string | null } | null>(null)
const target = ref<{ technician: string | null; slot: number } | null>(null)

function startDrag(input: DragEvent, event: Event, technician: string | null) {
  if (!canMove(event) || !input.dataTransfer) {
    input.preventDefault()
    return
  }
  drag.value = { event, technician }
  input.dataTransfer.effectAllowed = 'move'
  input.dataTransfer.setData('text/plain', event.id)
}

function trackDrag(input: DragEvent, technician: string | null) {
  if (!drag.value || props.loading) return
  input.preventDefault()
  const column = input.currentTarget as HTMLElement
  const y = input.clientY - column.getBoundingClientRect().top
  const slot = Math.max(0, Math.min(slots.value.length - 1, Math.floor(y / slotHeight)))
  target.value = { technician, slot }
}

function endDrag() {
  drag.value = null
  target.value = null
}

function drop(input: DragEvent, technician: string | null) {
  trackDrag(input, technician)
  const from = drag.value
  const to = target.value
  endDrag()
  if (!from || !to || !canMove(from.event)) return
  const names = namesOf(from.event)
  const start = new Date(dayStart.value + (firstMinute.value + to.slot * SLOT_MINUTES) * minute)
  if (from.technician === technician && +start === +from.event.start) return
  const next = technician === null ? [] : [...new Set([
    ...names.filter(name => name !== from.technician),
    technician,
  ])]
  emit('move', from.event, start, next)
}
</script>

<template>
  <section class="space-y-3 p-3 sm:p-4" aria-label="Agenda diaria por técnico">
    <p class="text-xs text-[var(--shell-muted)]">
      Hora de Colombia. <span class="hidden lg:inline">Arrastra una visita o usa </span><span class="lg:hidden">Usa </span>«Reasignar o mover» para revisar el cambio antes de guardar.
    </p>
    <div class="lg:hidden"><slot /></div>
    <div class="hidden overflow-auto rounded-xl border lg:block border-[var(--shell-border)]" style="max-height: 62vh">
      <div class="day-grid" :style="{ gridTemplateColumns: '4rem repeat(' + lanes.length + ', minmax(13rem, 1fr))' }">
        <div class="day-heading">Hora</div>
        <div v-for="lane in lanes" :key="lane.technician ?? ''" class="day-heading" :class="{ 'unassigned-heading': lane.technician === null }">
          {{ lane.technician ?? 'Sin asignar' }}
          <span class="ml-1 text-xs font-normal text-[var(--shell-muted)]">({{ lane.cards.length }})</span>
        </div>
        <div aria-hidden="true">
          <div v-for="slot in slots" :key="slot" class="hour-cell" :style="{ height: slotHeight + 'px' }">{{ timeAt(slot) }}</div>
        </div>
        <div v-for="lane in lanes" :key="lane.technician ?? ''" class="day-column"
          :class="{ 'unassigned-column': lane.technician === null }"
          @dragover="trackDrag($event, lane.technician)" @drop="drop($event, lane.technician)">
          <button v-for="slot in slots" v-show="canCreate && !loading" :key="'create-' + slot" type="button"
            class="create-slot" :style="{ top: position(slot) + 'px', height: slotHeight + 'px' }"
            :disabled="lane.occupiedSlots.has(slot)"
            :aria-label="'Nueva visita a las ' + timeAt(slot) + ' · ' + (lane.technician || 'Sin asignar')"
            @click="emit('create', new Date(dayStart + slot * minute), lane.technician)">+</button>
          <div v-for="(slot, index) in slots" :key="slot" class="time-cell" aria-hidden="true"
            :class="{ 'drop-target': target?.technician === lane.technician && target.slot === index }"
            :style="{ height: slotHeight + 'px' }">
            <span v-if="target?.technician === lane.technician && target.slot === index">{{ timeAt(slot) }}</span>
          </div>
          <article v-for="{ event, lane: offset, width, top, height } in lane.cards" :key="event.id" class="visit-card"
            :class="{ 'has-conflict': conflicts.has(event.id), 'is-dragging': drag?.event.id === event.id, 'is-selected': selectedVisitIds.includes(event.id) }"
            :style="{ top: top + 'px', height: height + 'px', left: (offset / width * 100) + '%', width: (100 / width) + '%' }"
            :data-state="event.extendedProps?.estado_visita" :draggable="canMove(event)" @dragstart="startDrag($event, event, lane.technician)" @dragend="endDrag">
            <div class="flex items-center gap-1">
              <input v-if="canMove(event)" v-model="selectedVisitIds" :value="event.id" type="checkbox"
                class="size-3.5 shrink-0 accent-[#E50914]" draggable="false"
                :aria-label="'Seleccionar visita: ' + event.title + ' · ' + range(event)"
                @click.stop @dragstart.stop.prevent />
            <button type="button" class="visit-card-title min-w-0" :title="event.title + ' · ' + range(event)" @click="emit('open', event)">
              <strong>{{ event.title }}</strong><time>{{ range(event) }}</time>
            </button>
            </div>
            <p v-if="height >= 44" class="truncate text-[11px]" :title="event.extendedProps?.ubicacion">
              {{ event.extendedProps?.tipo_visita }} · {{ event.extendedProps?.ubicacion }}
            </p>
            <span v-if="conflicts.has(event.id)" class="conflict-marker" :title="conflicts.get(event.id)?.join('\n')">
              <i class="fas fa-exclamation-triangle" aria-hidden="true"></i>
              <span class="sr-only">{{ conflicts.get(event.id)?.join('; ') }}</span>
            </span>
          </article>
        </div>
      </div>
    </div>
    <ul v-if="dayEvents.length" class="divide-y divide-[var(--shell-border)] rounded-lg border border-[var(--shell-border)] lg:hidden">
      <li v-for="event in dayEvents" :key="event.id" class="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
        <input v-if="canMove(event)" v-model="selectedVisitIds" :value="event.id" type="checkbox"
          class="size-4 shrink-0 accent-[#E50914]" :aria-label="'Seleccionar visita: ' + event.title + ' · ' + range(event)" />
        <button type="button" class="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-1 text-left" @click="emit('open', event)">
          <span class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-bold tabular-nums">{{ range(event) }}</span>
            <span class="rounded-full bg-[var(--shell-input)] px-2 py-1 font-semibold">{{ event.extendedProps?.estado_visita }}</span>
          </span>
          <span class="break-words text-sm font-bold">{{ event.title }}</span>
          <span class="break-words text-[var(--shell-muted)]">{{ event.extendedProps?.sucursal || event.extendedProps?.ubicacion || 'Sede Principal' }}</span>
          <span class="break-words text-[var(--shell-muted)]">{{ namesOf(event).join(', ') || 'Sin asignar' }}</span>
        </button>
        <span v-if="conflicts.has(event.id)" class="conflict-detail"><strong>Cruce:</strong> {{ conflicts.get(event.id)?.join('; ') }}</span>
        <button v-if="canMove(event)" type="button" class="ml-auto rounded border border-[var(--shell-border)] px-2 py-1 font-semibold hover:underline"
          @click="emit('open', event)">Reasignar o mover<span class="sr-only"> {{ event.title }}</span></button>
      </li>
    </ul>
    <p v-else-if="!loading" class="text-sm text-[var(--shell-muted)]">No hay visitas internas para este día.</p>
    <div v-if="externalEvents.length" class="space-y-1 lg:hidden">
      <h3 class="text-sm font-bold">Google Calendar</h3>
      <button v-for="event in externalEvents" :key="event.id" type="button" class="block text-left text-xs hover:underline" @click="emit('open', event)">
        {{ range(event) }} · {{ event.title }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.day-grid { display: grid; min-width: max-content; }
.day-heading { position: sticky; top: 0; z-index: 3; padding: .65rem; background: var(--shell-surface); border-bottom: 1px solid var(--shell-border); font-size: .85rem; font-weight: 750; }
.unassigned-heading, .unassigned-column { background: color-mix(in srgb, #e6ab39 12%, var(--shell-surface)); }
.create-slot { position: absolute; inset-inline: 0; z-index: 1; width: 100%; color: transparent; }
.day-column:has(.drop-target) .create-slot { pointer-events: none; }
.create-slot:not(:disabled):is(:hover, :focus-visible) { color: var(--shell-text); background: var(--shell-input); }
.day-column { position: relative; border-left: 1px solid var(--shell-border); }
.hour-cell, .time-cell { border-bottom: 1px solid var(--shell-border); font-size: .7rem; color: var(--shell-muted); padding: .35rem; }
.drop-target { outline: 2px dashed #d60000; outline-offset: -2px; background: color-mix(in srgb, #e50914 14%, var(--shell-surface)); }
.visit-card { position: absolute; z-index: 2; border: 2px solid var(--shell-surface); padding: .18rem .35rem; border-radius: .55rem; overflow: hidden; background: color-mix(in srgb, #3586d0 18%, var(--shell-surface)); color: var(--shell-text); }
.unassigned-column .visit-card { background: color-mix(in srgb, #e6ab39 15%, var(--shell-surface)); }
.visit-card[data-state='Realizada'] { background: color-mix(in srgb, #31a364 22%, var(--shell-surface)); }
.visit-card[data-state='Cancelada'] { background: var(--shell-input); }
.visit-card[draggable='true'] { cursor: grab; }
.visit-card.is-selected { border-color: #E50914; }
.visit-card.is-dragging { opacity: .55; }
.visit-card.has-conflict { background: color-mix(in srgb, #e6ab39 26%, var(--shell-surface)); padding-right: 1.4rem; }
.visit-card-title { display: flex; gap: .25rem; width: 100%; align-items: baseline; justify-content: space-between; font-size: .7rem; text-align: left; white-space: nowrap; }
.visit-card-title strong { overflow: hidden; text-overflow: ellipsis; }
.conflict-marker { position: absolute; right: .3rem; top: .2rem; font-size: .7rem; }
.conflict-detail { font-size: .7rem; }
</style>
