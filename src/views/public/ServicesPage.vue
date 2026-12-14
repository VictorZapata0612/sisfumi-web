<script setup lang="ts">
import { RouterLink } from 'vue-router'
import PublicServiceCatalog from './PublicServiceCatalog.vue'
</script>

<template>
  <div class="public-services">
    <section class="public-services__hero" aria-labelledby="public-services-title">
      <div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <p class="public-services__label">Control Total &amp; P.H. · Catálogo</p>
        <h1 id="public-services-title">Servicios para proteger tu espacio</h1>
        <p>Control de plagas, desratización, desinfección y mantenimiento de tanques para hogares y empresas.</p>
      </div>
    </section>
    <PublicServiceCatalog />
    <section class="public-services__cta" aria-labelledby="public-services-quote">
      <div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 id="public-services-quote">¿No sabes por dónde empezar?</h2>
        <p>Cuéntanos qué está pasando y te orientamos sobre el servicio que corresponde.</p>
        <RouterLink to="/contacto#cotizar" class="public-services__button">Solicitar cotización</RouterLink>
      </div>
    </section>
  </div>
</template>

<style scoped>
.public-services { background: #f3eee8; }
.public-services__hero { padding-block: clamp(2.6rem, 6vw, 5.1rem); background: #fffaf4; color: #211719; border-bottom: 1px solid #e3d8cd; }
.public-services__hero h1 { font-size: clamp(2.35rem, 6.4vw, 5.4rem); line-height: .98; letter-spacing: -.055em; font-weight: 850; max-width: 14ch; margin: .65rem 0 1rem; }
.public-services__hero p:last-child { color: #514749; max-width: 45ch; line-height: 1.6; font-size: clamp(1rem, 1.5vw, 1.15rem); }
.public-services__label { color: #a22537; font-size: .7rem; font-weight: 750; text-transform: uppercase; letter-spacing: .14em; }
.public-services__cta { color: #fff; background: #231416; padding-block: clamp(2rem, 5vw, 4rem); }
.public-services__cta h2 { font-size: clamp(1.55rem, 3.7vw, 2.8rem); line-height: 1.08; font-weight: 800; }
.public-services__cta p { color: #ecdcde; margin: .7rem 0 1.3rem; }
.public-services__button { display: inline-flex; min-height: 46px; align-items: center; border-radius: .5rem; background: #ac2938; padding: .65rem 1.1rem; color: white; font-weight: 700; }
.public-services__button:hover { background: #912130; }
.public-services__button:focus-visible { outline: 2px solid white; outline-offset: 4px; }
</style>
