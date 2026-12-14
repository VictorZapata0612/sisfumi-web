<script setup lang="ts">
import { ref, watch } from 'vue'
import { RouterView, RouterLink, useRoute } from 'vue-router'
import { recordWhatsAppOrigin } from '@/data/publicFunnel'

const route = useRoute()
const publicMain = ref<HTMLElement | null>(null)

function focusMain() {
  publicMain.value?.focus()
  publicMain.value?.scrollIntoView({ block: 'start' })
}
const isMobileMenuOpen = ref(false)
const menuButton = ref<HTMLButtonElement | null>(null)
const navigation = [
  { to: '/', label: 'Inicio' },
  { to: '/servicios', label: 'Servicios' },
  { to: '/sobre-nosotros', label: 'Sobre nosotros' },
  { to: '/contacto', label: 'Contacto' },
]
const quoteRoute = { name: 'public-contact', hash: '#cotizar' }

function isCurrent(path: string) {
  return path === route.path || (path === '/servicios' && route.path.startsWith('/servicios/'))
}

function dismissMenu() {
  if (!isMobileMenuOpen.value) return
  isMobileMenuOpen.value = false
  menuButton.value?.focus()
}

function closeMenu() {
  isMobileMenuOpen.value = false
}

watch(() => route.fullPath, closeMenu)
</script>

<template>
  <div class="min-h-screen flex flex-col bg-[#0a0a0a] text-white font-sans selection:bg-brand-red selection:text-white">
    <a href="#contenido" @click.prevent="focusMain"
      class="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded focus:bg-white focus:p-3 focus:text-black">
      Saltar al contenido
    </a>
    <header class="sticky top-0 z-50 border-b border-white/10 bg-[#0a0a0a]/95 backdrop-blur-xl"
      @keydown.esc="dismissMenu">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="flex justify-between items-center gap-3 h-20">
          <RouterLink to="/" @click="closeMenu" class="flex shrink-0 items-center gap-2 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
            <img class="h-12 w-auto sm:h-14" src="/logo.png" alt="" />
            <span class="font-bold text-sm sm:text-lg leading-tight">
              Control Total <span class="block text-xs text-gray-300">&amp; P.H.</span>
            </span>
          </RouterLink>

          <nav aria-label="Navegación principal" class="hidden lg:flex items-center gap-6 text-sm font-semibold">
            <RouterLink v-for="item in navigation" :key="item.to" :to="item.to"
              class="border-b-2 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
              :class="isCurrent(item.to) ? 'border-brand-red text-white' : 'border-transparent text-gray-300 hover:text-white'">
              {{ item.label }}
            </RouterLink>
          </nav>

          <div class="flex items-center gap-2 sm:gap-4">
            <RouterLink :to="quoteRoute" @click="closeMenu"
              class="inline-flex shrink-0 min-h-11 items-center rounded-md bg-[#a92839] px-3 py-2 text-sm font-semibold text-white hover:bg-[#8f2031] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
              <span class="sm:hidden">Cotizar</span><span class="hidden sm:inline">Solicitar cotización</span>
            </RouterLink>
            <button ref="menuButton" type="button" class="lg:hidden w-11 h-11 grid place-items-center rounded text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2"
              :aria-expanded="isMobileMenuOpen" aria-controls="public-mobile-nav"
              :aria-label="isMobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'"
              @click="isMobileMenuOpen = !isMobileMenuOpen">
              <svg aria-hidden="true" class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path v-if="isMobileMenuOpen" stroke-linecap="round" stroke-width="2" d="M6 6l12 12M6 18L18 6" />
                <path v-else stroke-linecap="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
          </div>
        </div>
        <nav v-show="isMobileMenuOpen" id="public-mobile-nav" aria-label="Navegación principal"
          class="lg:hidden grid gap-1 border-t border-white/10 py-3">
          <RouterLink v-for="item in navigation" :key="item.to" :to="item.to" @click="closeMenu"
            class="rounded px-3 py-3 font-medium hover:bg-white/10 focus-visible:outline focus-visible:outline-2"
            :class="isCurrent(item.to) ? 'bg-white/10 text-white' : 'text-gray-300'">
            {{ item.label }}
          </RouterLink>
        </nav>
      </div>
    </header>

    <main id="contenido" ref="publicMain" tabindex="-1" class="flex-grow scroll-mt-24">
      <RouterView />
    </main>

    <!-- FOOTER -->
    <footer class="border-t border-white/10 bg-[#0a0a0a] pt-16 pb-8 mt-auto">
      <div class="max-w-7xl mx-auto px-4 text-center">
        <div class="flex flex-col items-center justify-center mb-10 group">
          <div class="p-4 rounded-full bg-white/5 mb-4 group-hover:bg-brand-red/10 transition-colors duration-500">
            <img src="/logo.png" alt="Control Total & P.H."
              class="h-12 opacity-70 grayscale group-hover:grayscale-0 transition-all duration-500" />
          </div>
          <p class="text-white font-bold text-xl tracking-widest">
            CONTROL TOTAL <span class="text-brand-red">&</span> P.H.
          </p>
        </div>

        <div class="space-y-4 mb-12 text-gray-400 font-light text-sm md:text-base">
          <p class="hover:text-white transition-colors cursor-default">
            Cra. 80 #11 A-51, Cali, Valle del Cauca - Local P-329
          </p>
          <div class="flex items-center justify-center gap-4 flex-wrap">
            <span class="text-brand-red font-medium">Llámanos:</span>
            <a href="tel:+573208722195"
              class="hover:text-white transition-colors border-b border-transparent hover:border-white">320 872 2195</a>
            <span class="text-gray-700">|</span>
            <a href="tel:+573205624177"
              class="hover:text-white transition-colors border-b border-transparent hover:border-white">320 562 4177</a>
          </div>
          <p class="text-gray-500">Horario: Lunes a Sábados de 7:00am a 7:00pm</p>
        </div>

        <div class="flex justify-center gap-8 mb-12">
          <a href="https://wa.me/573208722195" target="_blank" rel="noopener noreferrer" @click="recordWhatsAppOrigin('footer')"
            class="text-gray-500 hover:text-[#25D366] transition-all transform hover:scale-110 hover:-translate-y-1"
            aria-label="WhatsApp">
            <i class="fab fa-whatsapp text-2xl"></i>
          </a>
          <a href="https://www.instagram.com/controltotalph" target="_blank"
            class="text-gray-500 hover:text-[#E1306C] transition-all transform hover:scale-110 hover:-translate-y-1"
            aria-label="Instagram">
            <i class="fab fa-instagram text-2xl"></i>
          </a>
          <a href="https://www.facebook.com/controltotalph/" target="_blank"
            class="text-gray-500 hover:text-[#1877F2] transition-all transform hover:scale-110 hover:-translate-y-1"
            aria-label="Facebook">
            <i class="fab fa-facebook text-2xl"></i>
          </a>
        </div>

        <div class="pt-8 border-t border-white/5 flex flex-col md:flex-row justify-between items-center gap-4">
          <p class="text-gray-600 text-xs tracking-wider">
            © {{ new Date().getFullYear() }} CONTROL TOTAL & P.H. - TODOS LOS DERECHOS RESERVADOS.
          </p>
          <nav aria-label="Información legal y acceso de equipo" class="flex flex-wrap justify-center gap-x-5 gap-y-3 text-sm text-gray-300">
            <RouterLink to="/politicas-de-privacidad" class="hover:text-white hover:underline">Política de privacidad</RouterLink>
            <RouterLink to="/terminos-y-condiciones" class="hover:text-white hover:underline">Términos y condiciones</RouterLink>
            <RouterLink to="/login" class="hover:text-white hover:underline">Zona Admin</RouterLink>
          </nav>
        </div>
      </div>
    </footer>

    <!-- Botón flotante de WhatsApp -->
    <div class="fixed bottom-6 right-6 z-40">
      <a href="https://wa.me/573208722195?text=Hola,%20quisiera%20informaci%C3%B3n%20sobre%20sus%20servicios."
        target="_blank" rel="noopener noreferrer" aria-label="Chatear por WhatsApp" @click="recordWhatsAppOrigin('floating')"
        class="btn btn-whatsapp !py-3 !px-5 !text-base !shadow-[0_0_20px_rgba(37,211,102,0.3)] hover:!shadow-[0_0_30px_rgba(37,211,102,0.5)] transition-shadow duration-300">
        <i class="fab fa-whatsapp text-2xl mr-2"></i>
        <span class="hidden sm:inline">WhatsApp</span>
      </a>
    </div>
  </div>
</template>
