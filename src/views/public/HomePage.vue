<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { RouterLink } from 'vue-router'
import FaqItem from '@/components/FaqItem.vue'
import AnimatedCounter from '@/components/AnimatedCounter.vue'
import ControlHomeHero from './ControlHomeHero.vue'
import PublicServiceCatalog from './PublicServiceCatalog.vue'
import PublicCaseEvidence from './PublicCaseEvidence.vue'

const plagues = [
  {
    name: 'Rastreros',
    icon: 'fa-bug',
    description: 'Control de cucarachas, hormigas, arañas y más.',
    link: '/servicios/manejo-integral-de-plagas',
  },
  {
    name: 'Roedores',
    icon: 'fa-paw',
    description: 'Soluciones efectivas contra ratas y ratones.',
    link: '/servicios/desratizacion',
  },
  {
    name: 'Voladores',
    icon: 'fa-fly',
    description: 'Manejo de moscas, mosquitos y otros insectos aéreos.',
    link: '/servicios/manejo-integral-de-plagas',
  },
  {
    name: 'Termitas',
    icon: 'fa-house-damage',
    description: 'Protección estructural contra xilófagos.',
    link: '/servicios/manejo-integral-de-plagas',
  },
  {
    name: 'Aves',
    icon: 'fa-crow',
    description: 'Manejo y control de palomas y otras aves.',
    link: '/servicios',
  },
]

const faqs = [
  {
    question: '¿Los productos que utilizan son seguros para niños y mascotas?',
    answer:
      'Absolutamente. Priorizamos la seguridad de tu familia. Utilizamos productos de última generación, de baja toxicidad y amigables con el medio ambiente, aplicados de forma estratégica para minimizar cualquier riesgo para niños y mascotas.',
  },
  {
    question: '¿Cuánto tiempo debo esperar para reingresar al área tratada?',
    answer:
      'El tiempo de reingreso varía según el tratamiento, pero generalmente es de 2 a 4 horas después de la aplicación. Nuestro técnico te dará instrucciones precisas y claras el día del servicio para garantizar la máxima seguridad.',
  },
  {
    question: '¿Ofrecen garantía por sus servicios?',
    answer:
      'El manejo de plagas es un tema de continuidad y seguimiento. No garantizamos que las plagas evacuen al instante con una sola aplicación, sino que trabajamos mediante un proceso constante para lograr el control efectivo.',
  },
  {
    question: '¿Qué diferencia hay entre fumigación y manejo integral de plagas (MIP)?',
    answer:
      'La fumigación tradicional es una aplicación reactiva de químicos. El Manejo Integral de Plagas (MIP) es una filosofía proactiva que combina inspección, prevención, control físico y uso racional de productos para lograr una solución sostenible a largo plazo, no solo un remedio temporal.',
  },
]

const showBackToTop = ref(false)
const parallaxEl1 = ref<HTMLElement | null>(null)
const parallaxEl2 = ref<HTMLElement | null>(null)

const handleScroll = () => {
  const scrollY = window.scrollY
  // Lógica del Parallax
  if (parallaxEl1.value) {
    parallaxEl1.value.style.transform = `translateY(${scrollY * 0.1}px)`
  }
  if (parallaxEl2.value) {
    parallaxEl2.value.style.transform = `translateY(${scrollY * 0.05}px)`
  }

  // Lógica del botón "Volver Arriba"
  showBackToTop.value = scrollY > 400
}

const scrollToTop = () => {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

onMounted(() => {
  window.addEventListener('scroll', handleScroll)

  // --- Schema Markup Injection ---
  const schemaMarkup = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'PestControl',
        '@id': 'https://controltotalyph.com/#organization',
        name: 'Control Total & P. H.',
        url: 'https://controltotalyph.com',
        logo: 'https://controltotalyph.com/logo.png',
        image: 'https://controltotalyph.com/images/hero-poster.webp',
        telephone: '+57-320-872-2195',
        email: 'gerencia@gerenciatotal.co',
        address: {
          '@type': 'PostalAddress',
          streetAddress: 'Cra. 80 #11 A-51, Local P-329',
          addressLocality: 'Cali',
          addressRegion: 'Valle del Cauca',
          postalCode: '760033',
          addressCountry: 'CO',
        },
        openingHoursSpecification: [
          {
            '@type': 'OpeningHoursSpecification',
            dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
            opens: '07:00',
            closes: '19:00',
          },
        ],
        areaServed: {
          '@type': 'AdministrativeArea',
          name: 'Valle del Cauca',
        },
        sameAs: [
          'https://www.facebook.com/controltotalph/',
          'https://www.instagram.com/controltotalph',
        ],
      },
    ],
  }

  const scriptTag = document.createElement('script')
  scriptTag.type = 'application/ld+json'
  scriptTag.id = 'schema-markup' // ID para fácil remoción
  scriptTag.textContent = JSON.stringify(schemaMarkup)
  document.head.appendChild(scriptTag)

})

onUnmounted(() => {
  window.removeEventListener('scroll', handleScroll)
  document.getElementById('schema-markup')?.remove()
})
</script>

<template>
  <div class="bg-brand-black text-white overflow-hidden font-sans relative selection:bg-brand-red selection:text-white">
    <!-- BOTÓN VOLVER ARRIBA -->
    <transition name="fade">
      <button v-if="showBackToTop" @click="scrollToTop"
        class="fixed bottom-24 right-6 z-50 w-12 h-12 rounded-full bg-brand-red/80 backdrop-blur-sm text-white flex items-center justify-center shadow-lg hover:bg-brand-red transition-all transform hover:-translate-y-1"
        aria-label="Volver arriba">
        <i class="fas fa-arrow-up"></i>
      </button>
    </transition>

    <!-- FONDO DECORATIVO GLOBAL (Sutil) -->
    <div class="absolute inset-0 pointer-events-none z-0 overflow-hidden">
      <div ref="parallaxEl1"
        class="absolute top-[-10%] left-[20%] w-[500px] h-[500px] bg-brand-red/5 rounded-full blur-[120px]"></div>
      <div ref="parallaxEl2"
        class="absolute bottom-[-10%] right-[10%] w-[400px] h-[400px] bg-blue-900/5 rounded-full blur-[100px]"></div>
    </div>

    <ControlHomeHero />
    <PublicServiceCatalog on-home />

    <!-- SECCIÓN DE SEGMENTOS -->
    <section class="py-24 relative z-10">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8" v-scroll-animation.up>
        <div class="text-center mb-20">
          <h2 class="text-3xl md:text-5xl font-bold mb-4">Soluciones Especializadas</h2>
          <div
            class="h-1 w-24 bg-gradient-to-r from-transparent via-brand-red to-transparent mx-auto rounded-full opacity-50">
          </div>
          <p class="text-lg text-gray-400 mt-6 max-w-2xl mx-auto">
            Protección a la medida diseñada específicamente para las exigencias de tu sector.
          </p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
          <div
            class="group relative bg-[#151515] border border-white/5 rounded-2xl p-8 transition-all duration-300 hover:-translate-y-2">
            <div
              class="absolute -inset-px bg-gradient-to-r from-[#d60000] to-blue-500 rounded-2xl blur-lg opacity-0 group-hover:opacity-50 transition-opacity duration-500 -z-10">
            </div>
            <div class="relative">
              <div
                class="w-14 h-14 mb-6 rounded-xl bg-white/5 flex items-center justify-center text-gray-400 group-hover:text-brand-red group-hover:scale-110 group-hover:rotate-12 transition-all duration-300">
                <svg class="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
                  stroke-linecap="round" stroke-linejoin="round">
                  <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  <polyline points="9 22 9 12 15 12 15 22" />
                </svg>
              </div>
              <h3 class="font-bold text-xl mb-3 text-white group-hover:text-brand-red transition-colors">Residencial
              </h3>
              <p class="text-gray-400 text-sm leading-relaxed border-t border-white/5 pt-4 group-hover:border-white/10">
                Protección segura para casas y apartamentos.</p>
            </div>
          </div>
          <div
            class="group relative bg-[#151515] border border-white/5 rounded-2xl p-8 transition-all duration-300 hover:-translate-y-2">
            <div
              class="absolute -inset-px bg-gradient-to-r from-[#d60000] to-purple-500 rounded-2xl blur-lg opacity-0 group-hover:opacity-50 transition-opacity duration-500 -z-10">
            </div>
            <div class="relative">
              <div
                class="w-14 h-14 mb-6 rounded-xl bg-white/5 flex items-center justify-center text-gray-400 group-hover:text-brand-red group-hover:scale-110 group-hover:rotate-12 transition-all duration-300">
                <svg class="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
                  stroke-linecap="round" stroke-linejoin="round">
                  <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                  <line x1="4" x2="4" y1="22" y2="15" />
                </svg>
              </div>
              <h3 class="font-bold text-xl mb-3 text-white group-hover:text-brand-red transition-colors">Industria de
                Alimentos</h3>
              <p class="text-gray-400 text-sm leading-relaxed border-t border-white/5 pt-4 group-hover:border-white/10">
                Cumplimiento de normativas y seguridad alimentaria.</p>
            </div>
          </div>
          <div
            class="group relative bg-[#151515] border border-white/5 rounded-2xl p-8 transition-all duration-300 hover:-translate-y-2">
            <div
              class="absolute -inset-px bg-gradient-to-r from-cyan-500 to-blue-500 rounded-2xl blur-lg opacity-0 group-hover:opacity-50 transition-opacity duration-500 -z-10">
            </div>
            <div class="relative">
              <div
                class="w-14 h-14 mb-6 rounded-xl bg-white/5 flex items-center justify-center text-gray-400 group-hover:text-brand-red group-hover:scale-110 group-hover:rotate-12 transition-all duration-300">
                <svg class="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
                  stroke-linecap="round" stroke-linejoin="round">
                  <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
                </svg>
              </div>
              <h3 class="font-bold text-xl mb-3 text-white group-hover:text-brand-red transition-colors">Sector Salud
              </h3>
              <p class="text-gray-400 text-sm leading-relaxed border-t border-white/5 pt-4 group-hover:border-white/10">
                Protocolos estériles para hospitales y clínicas.</p>
            </div>
          </div>
          <div
            class="group relative bg-[#151515] border border-white/5 rounded-2xl p-8 transition-all duration-300 hover:-translate-y-2">
            <div
              class="absolute -inset-px bg-gradient-to-r from-yellow-500 to-orange-500 rounded-2xl blur-lg opacity-0 group-hover:opacity-50 transition-opacity duration-500 -z-10">
            </div>
            <div class="relative">
              <div
                class="w-14 h-14 mb-6 rounded-xl bg-white/5 flex items-center justify-center text-gray-400 group-hover:text-brand-red group-hover:scale-110 group-hover:rotate-12 transition-all duration-300">
                <svg class="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
                  stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
                </svg>
              </div>
              <h3 class="font-bold text-xl mb-3 text-white group-hover:text-brand-red transition-colors">Hotelería y
                Turismo</h3>
              <p class="text-gray-400 text-sm leading-relaxed border-t border-white/5 pt-4 group-hover:border-white/10">
                Experiencias impecables para tus huéspedes.</p>
            </div>
          </div>
          <div
            class="group relative bg-[#151515] border border-white/5 rounded-2xl p-8 transition-all duration-300 hover:-translate-y-2">
            <div
              class="absolute -inset-px bg-gradient-to-r from-green-500 to-cyan-500 rounded-2xl blur-lg opacity-0 group-hover:opacity-50 transition-opacity duration-500 -z-10">
            </div>
            <div class="relative">
              <div
                class="w-14 h-14 mb-6 rounded-xl bg-white/5 flex items-center justify-center text-gray-400 group-hover:text-brand-red group-hover:scale-110 group-hover:rotate-12 transition-all duration-300">
                <svg class="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
                  stroke-linecap="round" stroke-linejoin="round">
                  <path d="M14 22v-4a2 2 0 1 0-4 0v4" />
                  <path d="m18 10 4 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8l4-2" />
                  <path d="M18 5v17" />
                  <path d="m6 5 8 8" />
                  <path d="m6 13 8-8" />
                </svg>
              </div>
              <h3 class="font-bold text-xl mb-3 text-white group-hover:text-brand-red transition-colors">Educación</h3>
              <p class="text-gray-400 text-sm leading-relaxed border-t border-white/5 pt-4 group-hover:border-white/10">
                Entornos de aprendizaje seguros y saludables.</p>
            </div>
          </div>
          <div
            class="group relative bg-[#151515] border border-white/5 rounded-2xl p-8 transition-all duration-300 hover:-translate-y-2">
            <div
              class="absolute -inset-px bg-gradient-to-r from-gray-500 to-gray-400 rounded-2xl blur-lg opacity-0 group-hover:opacity-50 transition-opacity duration-500 -z-10">
            </div>
            <div class="relative">
              <div
                class="w-14 h-14 mb-6 rounded-xl bg-white/5 flex items-center justify-center text-gray-400 group-hover:text-brand-red group-hover:scale-110 group-hover:rotate-12 transition-all duration-300">
                <svg class="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
                  stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 12h.01" />
                  <path d="M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
                  <path d="M16 6h-1" />
                  <path d="M8 6H7" />
                  <path d="M12 12h.01" />
                  <path d="M12 18h.01" />
                  <path d="M7 12h.01" />
                  <path d="M17 12h.01" />
                  <path d="M7 18h.01" />
                  <path d="M17 18h.01" />
                  <rect width="20" height="14" x="2" y="8" rx="2" />
                </svg>
              </div>
              <h3 class="font-bold text-xl mb-3 text-white group-hover:text-brand-red transition-colors">Comercio</h3>
              <p class="text-gray-400 text-sm leading-relaxed border-t border-white/5 pt-4 group-hover:border-white/10">
                Protección de activos y continuidad operativa.</p>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- SECCIÓN TIPOS DE PLAGAS -->
    <section class="py-20 bg-white/[0.02] relative z-10">
      <div class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8" v-scroll-animation.up>
        <div class="text-center mb-12">
          <h2 class="text-3xl font-bold text-white">Control Total</h2>
          <p class="text-gray-400 mt-2">Soluciones integrales para cada amenaza.</p>
        </div>
        <div class="grid grid-cols-2 md:grid-cols-5 gap-4">
          <RouterLink v-for="plaga in plagues" :key="plaga.name" :to="plaga.link"
            class="bg-brand-black border border-white/10 rounded-xl p-4 text-center hover:border-brand-red/50 hover:bg-white/5 transition-all duration-300 group block hover:-translate-y-1 flex flex-col">
            <div class="flex-grow flex flex-col items-center justify-center">
              <div
                class="mb-3 text-brand-red opacity-50 group-hover:opacity-100 transition-opacity transform group-hover:scale-110 duration-300">
                <i class="fas text-3xl" :class="plaga.icon" aria-hidden="true"></i>
              </div>
              <h3 class="font-semibold text-gray-200 group-hover:text-white transition-colors">
                {{ plaga.name }}
              </h3>
            </div>
            <p class="text-xs text-gray-500 mt-3 h-10">{{ plaga.description }}</p>
          </RouterLink>
        </div>
      </div>
    </section>

    <!-- SECCIÓN POR QUÉ ELEGIRNOS -->
    <section class="py-24 relative overflow-hidden z-10">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="grid md:grid-cols-2 gap-16 items-center">
          <div class="text-left" v-scroll-animation.left>
            <h2 class="text-4xl md:text-5xl font-bold mb-6">
              ¿Por Qué <br /><span class="text-brand-red">Elegirnos?</span>
            </h2>
            <p class="text-lg text-gray-400 mb-8 leading-relaxed">
              Controlamos plagas hasta umbrales mínimos y creamos entornos seguros. Nuestro compromiso con la
              excelencia y la seguridad es innegociable.
            </p>
            <div class="space-y-6">
              <div class="flex gap-4 p-4 rounded-xl hover:bg-white/5 transition-colors">
                <div
                  class="w-12 h-12 rounded-full bg-brand-red/10 flex items-center justify-center text-brand-red shrink-0 border border-brand-red/20">
                  <span class="font-bold text-lg">01</span>
                </div>
                <div>
                  <h3 class="font-bold text-xl text-white mb-1">Profesionales Certificados</h3>
                  <p class="text-gray-400 text-sm">
                    Equipo licenciado y en constante capacitación.
                  </p>
                </div>
              </div>
              <div class="flex gap-4 p-4 rounded-xl hover:bg-white/5 transition-colors">
                <div
                  class="w-12 h-12 rounded-full bg-brand-red/10 flex items-center justify-center text-brand-red shrink-0 border border-brand-red/20">
                  <span class="font-bold text-lg">02</span>
                </div>
                <div>
                  <h3 class="font-bold text-xl text-white mb-1">Tecnología Segura</h3>
                  <p class="text-gray-400 text-sm">
                    Productos eco-amigables y maquinaria de vanguardia.
                  </p>
                </div>
              </div>
              <div class="flex gap-4 p-4 rounded-xl hover:bg-white/5 transition-colors">
                <div
                  class="w-12 h-12 rounded-full bg-brand-red/10 flex items-center justify-center text-brand-red shrink-0 border border-brand-red/20">
                  <span class="font-bold text-lg">03</span>
                </div>
                <div>
                  <h3 class="font-bold text-xl text-white mb-1">Consulta disponibilidad</h3>
                  <p class="text-gray-400 text-sm">Contáctanos para conocer los horarios y opciones de atención.</p>
                </div>
              </div>
            </div>
          </div>
          <div v-scroll-animation.right
            class="relative bg-[#151515] border border-white/5 rounded-3xl p-8 md:p-12 aspect-square flex items-center justify-center shadow-2xl">
            <div class="absolute inset-0 bg-gradient-to-tr from-brand-red/10 to-transparent rounded-3xl opacity-30">
            </div>
            <div class="text-center space-y-2 relative z-10">
              <div class="text-6xl md:text-8xl font-black text-white">
                <AnimatedCounter :target="10" prefix="+" />
              </div>
              <div class="text-xl text-gray-400 uppercase tracking-widest font-light">
                Años de experiencia
              </div>
              <div class="w-20 h-1 bg-brand-red mx-auto my-6 rounded-full"></div>
              <div class="text-sm text-gray-300">Garantía de Satisfacción</div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- SECCIÓN NUESTRO PROCESO -->
    <section class="py-24 bg-brand-black relative z-10">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8" v-scroll-animation.up>
        <div class="text-center mb-20">
          <h2 class="text-3xl md:text-5xl font-bold mb-4">
            Un Proceso <span class="text-brand-red">Claro y Efectivo</span>
          </h2>
          <div
            class="h-1 w-24 bg-gradient-to-r from-transparent via-brand-red to-transparent mx-auto rounded-full opacity-50">
          </div>
          <p class="text-lg text-gray-400 mt-6 max-w-2xl mx-auto">
            Cuatro pasos para entender el problema, definir el tratamiento y hacer seguimiento.
          </p>
        </div>

        <div class="relative">
          <!-- Línea de conexión (solo en desktop) -->
          <div class="absolute top-8 left-0 w-full h-0.5 bg-gray-800 hidden md:block" aria-hidden="true"></div>

          <div class="grid md:grid-cols-4 gap-8 relative">
            <!-- Paso 1 -->
            <div class="text-center p-6">
              <div
                class="relative inline-block mb-6 w-16 h-16 rounded-full bg-gray-800 border-2 border-gray-700 flex items-center justify-center text-2xl font-bold text-brand-red shadow-lg">
                1
              </div>
              <h3 class="font-bold text-xl text-white mb-2">Inspección y Diagnóstico</h3>
              <p class="text-sm text-gray-400">
                Evaluamos a fondo la situación para identificar la plaga, su origen y la magnitud
                del problema.
              </p>
            </div>

            <!-- Paso 2 -->
            <div class="text-center p-6">
              <div
                class="relative inline-block mb-6 w-16 h-16 rounded-full bg-gray-800 border-2 border-gray-700 flex items-center justify-center text-2xl font-bold text-brand-red shadow-lg">
                2
              </div>
              <h3 class="font-bold text-xl text-white mb-2">Plan de Acción</h3>
              <p class="text-sm text-gray-400">
                Diseñamos una estrategia a medida, seleccionando los métodos más seguros y efectivos
                para tu caso específico.
              </p>
            </div>

            <!-- Paso 3 -->
            <div class="text-center p-6">
              <div
                class="relative inline-block mb-6 w-16 h-16 rounded-full bg-gray-800 border-2 border-gray-700 flex items-center justify-center text-2xl font-bold text-brand-red shadow-lg">
                3
              </div>
              <h3 class="font-bold text-xl text-white mb-2">Implementación Segura</h3>
              <p class="text-sm text-gray-400">
                Aplicamos los tratamientos con precisión, priorizando la seguridad de las personas,
                mascotas y el medio ambiente.
              </p>
            </div>

            <!-- Paso 4 -->
            <div class="text-center p-6">
              <div
                class="relative inline-block mb-6 w-16 h-16 rounded-full bg-gray-800 border-2 border-gray-700 flex items-center justify-center text-2xl font-bold text-brand-red shadow-lg">
                4
              </div>
              <h3 class="font-bold text-xl text-white mb-2">Seguimiento y Garantía</h3>
              <p class="text-sm text-gray-400">
                Monitoreamos los resultados y ofrecemos garantía sobre nuestro trabajo para tu total
                tranquilidad.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>

    <PublicCaseEvidence />

    <section class="relative z-10 bg-[#231416] py-12 md:py-16 text-center" aria-labelledby="public-help-title">
      <div class="mx-auto max-w-3xl px-4 sm:px-6">
        <h2 id="public-help-title" class="text-2xl font-extrabold sm:text-4xl">Cuéntanos qué está pasando</h2>
        <p class="mx-auto mt-3 max-w-xl text-[#ead8db]">Te orientamos sobre qué revisar y qué servicio tiene sentido para tu espacio.</p>
        <RouterLink to="/contacto#cotizar"
          class="mt-5 inline-flex min-h-[46px] items-center rounded-lg bg-[#ac2938] px-5 py-2.5 font-bold text-white hover:bg-[#912130] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
          Solicitar cotización
        </RouterLink>
      </div>
    </section>

    <!-- SECCIÓN PREGUNTAS FRECUENTES (FAQ) -->
    <section class="py-24 bg-white/[0.01] relative z-10">
      <div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8" v-scroll-animation.up>
        <div class="text-center mb-16">
          <h2 class="text-3xl md:text-5xl font-bold mb-4">
            Preguntas <span class="text-brand-red">Frecuentes</span>
          </h2>
          <p class="text-lg text-gray-400 mt-6 max-w-2xl mx-auto">
            Resolvemos tus dudas más comunes para que tomes la mejor decisión con total confianza.
          </p>
        </div>

        <div class="space-y-2">
          <FaqItem v-for="(faq, index) in faqs" :key="index" :question="faq.question">
            <p>{{ faq.answer }}</p>
          </FaqItem>
        </div>

        <div class="text-center mt-12">
          <p class="text-gray-400">¿Tienes otra pregunta?</p>
          <RouterLink to="/contacto"
            class="font-bold text-brand-red hover:text-brand-red-dark transition-colors text-lg">
            Contáctanos directamente
          </RouterLink>
        </div>
      </div>
    </section>

  </div>
</template>

<style scoped>
.bg-brand-black {
  background-color: #0a0a0a;
}

/* Transición para el botón de volver arriba */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease, transform 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
  transform: translateY(20px);
}
</style>
