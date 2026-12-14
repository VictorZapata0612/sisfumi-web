<script setup lang="ts">
import { RouterLink } from 'vue-router'

withDefaults(defineProps<{ onHome?: boolean }>(), { onHome: false })

const services = [
  {
    name: 'Manejo integral de plagas',
    category: 'Prevención y control',
    description: 'Identificamos la plaga, sus puntos de ingreso y las condiciones que la favorecen. Con eso definimos cómo prevenirla, controlarla y hacer seguimiento.',
    image: '/images/servicio-manejo-plagas.jpg',
    alt: 'Técnico con equipo de aplicación en una instalación industrial.',
    height: 444,
    route: '/servicios/manejo-integral-de-plagas',
  },
  {
    name: 'Desratización',
    category: 'Control de roedores',
    description: 'Inspeccionamos indicios de actividad y rutas de ingreso para combinar control, monitoreo y recomendaciones de exclusión.',
    image: '/images/servicio-desratizacion.jpg',
    alt: 'Técnico iluminando el suelo durante una revisión exterior.',
    height: 485,
    route: '/servicios/desratizacion',
  },
  {
    name: 'Desinfección de ambientes',
    category: 'Higiene de espacios',
    description: 'Definimos el alcance de la desinfección según el uso del espacio y las superficies a tratar.',
    image: '/images/servicio-desinfeccion.jpg',
    alt: 'Técnico aplicando un tratamiento con equipo de nebulización.',
    height: 444,
    route: '/servicios/desinfeccion',
  },
  {
    name: 'Lavado de tanques y control de larvas',
    category: 'Mantenimiento de tanques',
    description: 'Realizamos limpieza y desinfección de tanques de almacenamiento, con recomendaciones de mantenimiento y prevención.',
    image: '/images/servicio-lavado-tanques.jpg',
    alt: 'Técnico con protección personal en un área de mantenimiento.',
    height: 444,
    route: '/servicios/lavado-de-tanques',
  },
]
</script>

<template>
  <section class="service-catalog relative z-10" aria-labelledby="service-catalog-title">
    <div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <header v-if="onHome" class="service-catalog__intro">
        <p class="service-catalog__label">Servicios</p>
        <h2 id="service-catalog-title">Una solución según tu espacio</h2>
        <p>Explora qué incluye cada servicio y cuándo puede ayudarte.</p>
      </header>
      <h2 v-else id="service-catalog-title" class="sr-only">Catálogo de servicios</h2>
      <div class="service-catalog__grid">
        <article v-for="(service, index) in services" :key="service.route" class="service-catalog__card">
          <div class="service-catalog__media">
            <img :src="service.image" :alt="service.alt" :height="service.height" width="415"
              :loading="onHome || index > 1 ? 'lazy' : 'eager'" decoding="async" />
            <span class="service-catalog__number" aria-hidden="true">0{{ index + 1 }}</span>
          </div>
          <div class="service-catalog__body">
            <p class="service-catalog__label">{{ service.category }}</p>
            <h3>{{ service.name }}</h3>
            <p class="service-catalog__description">{{ service.description }}</p>
            <RouterLink :to="service.route" :aria-label="'Ver detalles: ' + service.name" class="service-catalog__link">
              Ver detalles <span aria-hidden="true">→</span>
            </RouterLink>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.service-catalog { background: #f3eee8; color: #231b1c; padding-block: clamp(2rem, 6vw, 5rem); }
.service-catalog__intro { margin-bottom: 1.7rem; }
.service-catalog__intro h2 { font-size: clamp(1.95rem, 4.5vw, 3.65rem); line-height: 1.06; letter-spacing: -.042em; font-weight: 800; margin: .35rem 0 .7rem; }
.service-catalog__intro > p:last-child { color: #514749; line-height: 1.5; }
.service-catalog__label { text-transform: uppercase; font-weight: 760; color: #a22537; font-size: .69rem; letter-spacing: .13em; }
.service-catalog__grid { display: grid; grid-template-columns: 1fr; gap: clamp(1rem, 2vw, 1.5rem); }
.service-catalog__card { min-width: 0; display: grid; grid-template-columns: 1fr; background: #fffcf8; border: 1px solid #ddd2c7; border-radius: .9rem; box-shadow: 0 9px 22px #351f1610; overflow: hidden; }
.service-catalog__media { position: relative; min-height: 0; aspect-ratio: 4/3; background: #332729; }
.service-catalog__media img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 55%; }
.service-catalog__number { position: absolute; top: .7rem; left: .7rem; font: 700 .72rem monospace; padding: .4rem .5rem; border-radius: .25rem; background: #211519; color: #fff; }
.service-catalog__body { padding: clamp(1rem, 2vw, 1.6rem); display: flex; flex-direction: column; align-items: flex-start; min-width: 0; }
.service-catalog__body h3 { font-size: clamp(1.3rem, 2.15vw, 1.85rem); line-height: 1.08; letter-spacing: -.025em; font-weight: 800; margin: .5rem 0 .65rem; }
.service-catalog__description { color: #514749; font-size: .92rem; line-height: 1.5; margin-bottom: .5rem; }
.service-catalog__link { display: inline-flex; align-items: center; gap: .45rem; min-height: 44px; color: #9b2033; font-size: .87rem; font-weight: 750; margin-top: auto; }
.service-catalog__link:hover { text-decoration: underline; }
.service-catalog__link:focus-visible { outline: 2px solid #9b2033; outline-offset: 3px; }
@media (min-width: 540px) {
  .service-catalog__card { grid-template-columns: 37% minmax(0, 1fr); }
  .service-catalog__media { aspect-ratio: auto; min-height: 220px; }
}
@media (min-width: 900px) {
  .service-catalog__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .service-catalog__media { min-height: 260px; }
}
</style>
