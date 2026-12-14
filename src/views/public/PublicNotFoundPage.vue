<script setup lang="ts">
import { RouterLink } from 'vue-router'
</script>

<template>
  <section class="relative mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8" aria-labelledby="not-found-title">
    <p class="text-sm font-bold uppercase tracking-widest text-red-300">Error 404</p>
    <h1 id="not-found-title" class="mt-3 text-4xl font-extrabold sm:text-6xl">Página no encontrada</h1>
    <p class="mt-4 max-w-lg text-gray-300">La dirección no existe o cambió. Puedes volver al inicio o consultar nuestros servicios.</p>
    <div class="mt-6 flex flex-wrap gap-4">
      <RouterLink to="/" class="rounded-md bg-[#aa2436] px-5 py-3 font-bold text-white hover:bg-[#8e2030] focus-visible:outline focus-visible:outline-2">Volver al inicio</RouterLink>
      <RouterLink to="/servicios" class="rounded-md border border-gray-500 px-5 py-3 font-bold text-white focus-visible:outline focus-visible:outline-2">Ver servicios</RouterLink>
    </div>
  </section>
</template>
