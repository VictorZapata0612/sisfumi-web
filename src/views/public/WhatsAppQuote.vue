<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { recordWhatsAppOrigin } from '@/data/publicFunnel'

const route = useRoute()
const heading = ref<HTMLHeadingElement | null>(null)
const preview = ref<HTMLHeadingElement | null>(null)
const city = ref('')
const property = ref('')
const problem = ref('')
const message = ref('')
const whatsappUrl = ref('')

const properties = ['Hogar o apartamento', 'Restaurante o negocio de alimentos', 'Bodega', 'Comercio u oficina', 'Otro']
const problems = ['Insectos o plagas', 'Roedores', 'Desinfección', 'Lavado de tanques', 'No estoy seguro']

watch(
  () => route.hash,
  async (hash) => {
    if (hash !== '#cotizar') return
    await nextTick()
    heading.value?.scrollIntoView({ block: 'start' })
    heading.value?.focus({ preventScroll: true })
  },
  { immediate: true, flush: 'post' },
)

watch([city, property, problem], () => {
  message.value = ''
  whatsappUrl.value = ''
}, { flush: 'sync' })

async function prepareQuote() {
  if (!city.value.trim() || !property.value || !problem.value) return
  message.value = [
    'Hola, quisiera solicitar una cotización a Control Total & P.H.',
    'Ciudad o municipio: ' + city.value.trim(),
    'Tipo de espacio: ' + property.value,
    'Problema o servicio: ' + problem.value,
  ].join('\n')
  whatsappUrl.value = 'https://wa.me/573208722195?text=' + encodeURIComponent(message.value)
  await nextTick()
  preview.value?.focus()
}
</script>

<template>
  <section aria-labelledby="cotizar" class="relative z-10 mx-auto max-w-5xl px-4 sm:px-6 pb-16">
    <div class="rounded-2xl border border-white/10 bg-[#151515] p-5 sm:p-10">
      <h2 id="cotizar" ref="heading" tabindex="-1" class="scroll-mt-28 text-2xl font-bold sm:text-3xl">Solicita una cotización</h2>
      <p class="mt-2 text-gray-300">Cuéntanos qué necesitas. Puedes revisar el mensaje antes de abrir WhatsApp y decidir si lo envías.</p>

      <form class="mt-6" @submit.prevent="prepareQuote">
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label for="quote-city" class="mb-2 block text-sm font-medium text-gray-200">Ciudad o municipio</label>
            <input id="quote-city" v-model.trim="city" required maxlength="80" autocomplete="address-level2" placeholder="Ej. Cali" class="input-public min-h-12 w-full" />
          </div>
          <div>
            <label for="quote-property" class="mb-2 block text-sm font-medium text-gray-200">Tipo de espacio</label>
            <select id="quote-property" v-model="property" required class="input-public min-h-12 w-full bg-[#151515] text-white">
              <option disabled value="">Selecciona una opción</option>
              <option v-for="item in properties" :key="item">{{ item }}</option>
            </select>
          </div>
          <div>
            <label for="quote-problem" class="mb-2 block text-sm font-medium text-gray-200">Problema o servicio</label>
            <select id="quote-problem" v-model="problem" required class="input-public min-h-12 w-full bg-[#151515] text-white">
              <option disabled value="">Selecciona una opción</option>
              <option v-for="item in problems" :key="item">{{ item }}</option>
            </select>
          </div>
        </div>
        <button type="submit" class="btn-public-primary mt-6 !min-h-12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
          Preparar mensaje
        </button>
      </form>

      <div v-if="whatsappUrl" class="mt-6 rounded-xl border border-white/10 bg-black/25 p-4 sm:p-6">
        <h3 ref="preview" tabindex="-1" class="scroll-mt-28 font-semibold">Vista previa del mensaje</h3>
        <p class="my-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-200">{{ message }}</p>
        <a :href="whatsappUrl" target="_blank" rel="noopener noreferrer" @click="recordWhatsAppOrigin('quote')"
          class="btn-public-primary !min-h-12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
          Abrir WhatsApp
        </a>
        <p class="mt-2 text-sm text-gray-300">Se abre en otra pestaña o en la app. Nada se envía automáticamente.</p>
      </div>
    </div>
  </section>
</template>
