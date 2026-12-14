<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { recordWhatsAppOrigin } from '@/data/publicFunnel'

const sectors = {
  restaurant: {
    name: 'Restaurantes',
    artwork: '/images/inspeccion-restaurante.svg',
    artworkAlt: 'Maqueta isométrica de un restaurante con una cocina, una bodega y una entrada.',
    points: [
      {
        id: 'cocina',
        name: 'Cocina',
        position: { left: '45.2%', top: '36.8%' },
        description: 'Revisamos detrás de los equipos, bajo los mesones y cerca de los desagües para detectar actividad de insectos y condiciones que favorecen su ingreso.',
        service: { name: 'Manejo integral de plagas', url: '/servicios/manejo-integral-de-plagas' },
      },
      {
        id: 'bodega',
        name: 'Almacenamiento',
        position: { left: '80.5%', top: '48.5%' },
        description: 'Inspeccionamos estantes, empaques y rincones poco visibles para detectar señales de plagas y orientar el monitoreo.',
        service: { name: 'Manejo integral de plagas', url: '/servicios/manejo-integral-de-plagas' },
      },
      {
        id: 'acceso',
        name: 'Accesos',
        position: { left: '63.8%', top: '75.2%' },
        description: 'Revisamos holguras en puertas, rejillas y puntos de ingreso. Si hay señales de roedores, la inspección ayuda a definir dónde intervenir.',
        service: { name: 'Desratización', url: '/servicios/desratizacion' },
      },
    ],
  },
} as const

const sector = sectors.restaurant
const selected = ref<(typeof sector.points)[number]['id']>('cocina')
const artworkAvailable = ref(true)
const point = computed(() => sector.points.find((item) => item.id === selected.value) ?? sector.points[0])
</script>

<template>
  <section class="control-hero relative z-10 text-white" aria-labelledby="control-hero-title">
    <div class="control-hero__inner mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <div class="control-hero__intro">
        <p class="control-hero__eyebrow"><span aria-hidden="true"></span> Protección profesional</p>
        <h1 id="control-hero-title" class="control-hero__title">
          Todo bajo <span>control.</span>
        </h1>
        <p class="control-hero__lead">
          Control de plagas para hogares y empresas. Identificamos el problema, planteamos un plan para tu espacio y hacemos seguimiento.
        </p>
        <div class="control-hero__actions">
          <a href="https://wa.me/573208722195?text=Hola,%20quisiera%20solicitar%20una%20inspecci%C3%B3n."
            target="_blank" rel="noopener noreferrer" class="control-hero__primary" @click="recordWhatsAppOrigin('inspection')">
            Solicitar inspección gratis
            <span aria-hidden="true">↗</span>
          </a>
          <RouterLink to="/servicios" class="control-hero__secondary">Ver servicios</RouterLink>
        </div>
      </div>

      <div class="control-hero__explorer" role="region" aria-labelledby="inspection-title">
        <header class="control-hero__panel-top">
          <div>
            <p class="control-hero__caption">Explora una inspección</p>
            <h2 id="inspection-title">{{ sector.name }}</h2>
          </div>
          <span aria-hidden="true" class="control-hero__index">01 / ESCENA</span>
        </header>
        <div class="control-hero__stage" :class="{ 'control-hero__stage--fallback': !artworkAvailable }">
          <img v-if="artworkAvailable" :src="sector.artwork" :alt="sector.artworkAlt"
            width="780" height="554" loading="eager" fetchpriority="high" @error="artworkAvailable = false" />
          <p v-else class="control-hero__fallback">La maqueta no está disponible. Puedes explorar las áreas con estos botones.</p>
          <div class="control-hero__markers" role="group" aria-label="Áreas de inspección">
            <button v-for="(item, index) in sector.points" :key="item.id" type="button"
              :style="item.position" :aria-label="item.name" :aria-pressed="selected === item.id"
              aria-controls="inspection-detail" class="control-hero__marker" @click="selected = item.id">
              <span aria-hidden="true">0{{ index + 1 }}</span>
              <span v-if="!artworkAvailable">{{ item.name }}</span>
            </button>
          </div>
        </div>
        <div id="inspection-detail" class="control-hero__detail" aria-live="polite" aria-atomic="true">
          <div class="control-hero__detail-text">
            <h3>{{ point.name }}</h3>
            <p>{{ point.description }}</p>
          </div>
          <RouterLink :to="point.service.url" class="control-hero__service">{{ point.service.name }} <span aria-hidden="true">→</span></RouterLink>
        </div>
        <p class="control-hero__scene-note">Escena ilustrativa · Selecciona un punto para ver qué revisamos.</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.control-hero {
  background: radial-gradient(ellipse at 77% 39%, #321217 0, #151012 35%, #0a0a0a 71%);
  border-bottom: 1px solid #302124;
}
.control-hero__inner {
  display: grid;
  gap: clamp(2rem, 4vw, 4.5rem);
  align-items: center;
  padding-block: clamp(2.5rem, 5vw, 5.5rem);
}
.control-hero__eyebrow, .control-hero__caption {
  margin: 0;
  color: #ff8792;
  text-transform: uppercase;
  letter-spacing: .17em;
  font-size: .72rem;
  font-weight: 750;
}
.control-hero__eyebrow span {
  background: #f44e5d;
  display: inline-block;
  width: 1.7rem;
  height: 2px;
  margin-inline-end: .5rem;
  vertical-align: middle;
}
.control-hero__title {
  font-size: clamp(3rem, 8vw, 7.2rem);
  line-height: .94;
  letter-spacing: -.075em;
  font-weight: 850;
  margin: .3em 0 .27em;
}
.control-hero__title span { display: block; color: #f34b5a; }
.control-hero__lead {
  color: #e1d8db;
  font-size: clamp(1rem, 1.3vw, 1.2rem);
  line-height: 1.62;
  max-width: 42ch;
}
.control-hero__actions { display: flex; gap: .65rem; flex-wrap: wrap; margin-top: 1.65rem; }
.control-hero__actions a {
  min-height: 46px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: .55rem;
  padding: .7rem .95rem;
  border-radius: .45rem;
  font-size: .91rem;
  font-weight: 700;
}
.control-hero__primary { background: #bc2938; color: #fff; }
.control-hero__primary:hover { background: #a82331; }
.control-hero__secondary { border: 1px solid #766166; color: #fff; }
.control-hero__secondary:hover { background: #302326; }
.control-hero :is(a, button):focus-visible { outline: 2px solid #fff; outline-offset: 4px; }
.control-hero__explorer {
  min-width: 0;
  border: 1px solid #573039;
  border-radius: .85rem;
  background: #140f12;
  box-shadow: 0 20px 70px #0007;
}
.control-hero__panel-top { display: flex; align-items: center; justify-content: space-between; gap: .65rem; padding: .9rem 1rem; }
.control-hero__panel-top h2 { font-size: clamp(1.15rem, 2.1vw, 1.65rem); font-weight: 750; }
.control-hero__index { color: #c4a7ae; font: .69rem monospace; white-space: nowrap; }
.control-hero__stage { position: relative; background: #1a1418; border-block: 1px solid #3b252a; }
.control-hero__stage img { width: 100%; height: auto; display: block; }
.control-hero__markers { position: absolute; inset: 0; pointer-events: none; }
.control-hero__marker {
  position: absolute; translate: -50% -50%; pointer-events: auto;
  display: grid; place-items: center; width: 44px; min-height: 44px;
  color: #fff; font: 750 .82rem/1 monospace; border: 1px solid #ffacb4;
  border-radius: 50%; background: #34151b; box-shadow: 0 0 0 4px #b3374670, 0 3px 12px #000;
}
.control-hero__marker:hover, .control-hero__marker[aria-pressed='true'] {
  background: #b82738; box-shadow: 0 0 0 4px #ff5d6d85, 0 4px 18px #000;
}
.control-hero__detail { padding: .85rem 1rem .4rem; }
.control-hero__detail h3 { font-size: 1.05rem; font-weight: 750; }
.control-hero__detail p { margin-top: .25rem; font-size: .87rem; line-height: 1.5; color: #e0d3d7; }
.control-hero__service { display: inline-flex; align-items: center; gap: .4rem; min-height: 44px; color: #ff9ca7; font-size: .84rem; font-weight: 700; }
.control-hero__service:hover { text-decoration: underline; }
.control-hero__scene-note { padding: 0 1rem .8rem; color: #c6adb4; font-size: .72rem; line-height: 1.4; }
.control-hero__stage--fallback { padding: .9rem; }
.control-hero__stage--fallback .control-hero__markers { position: static; display: flex; flex-wrap: wrap; gap: .6rem; margin-top: .65rem; }
.control-hero__stage--fallback .control-hero__marker { position: static; translate: none; display: flex; width: auto; gap: .4rem; padding-inline: .65rem; border-radius: .45rem; box-shadow: none; }
.control-hero__fallback { color: #e0d3d7; font-size: .85rem; }
@media (min-width: 960px) {
  .control-hero__inner { grid-template-columns: minmax(0, .85fr) minmax(0, 1.15fr); }
  .control-hero__detail { min-height: 7.5rem; }
}
@media (max-width: 350px) { .control-hero__index { display: none; } }
</style>
