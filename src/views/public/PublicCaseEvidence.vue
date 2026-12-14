<script setup lang="ts">
import { publishedEvidence } from './publicEvidence'

const cases = publishedEvidence()
</script>

<template>
  <section v-if="cases.length" class="relative z-10 bg-[#fffaf4] text-[#231b1c] py-14 md:py-20"
    aria-labelledby="public-evidence-title">
    <div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <p class="text-xs font-bold uppercase tracking-widest text-[#a22537]">Evidencia de servicio</p>
      <h2 id="public-evidence-title" class="mt-2 text-3xl font-extrabold md:text-5xl">Trabajos documentados</h2>
      <div class="mt-8 grid gap-6 lg:grid-cols-2">
        <article v-for="item in cases" :key="item.id"
          class="overflow-hidden rounded-xl border border-[#dfd4c8] bg-white">
          <img :src="item.photo.src" :alt="item.photo.alt" loading="lazy" decoding="async"
            :width="item.photo.width" :height="item.photo.height" class="aspect-video w-full object-cover" />
          <div class="p-5 md:p-7">
            <h3 class="text-xl font-bold">{{ item.title }}</h3>
            <dl class="mt-4 space-y-3 text-sm leading-relaxed text-[#514749]">
              <div><dt class="font-bold">Situación</dt><dd>{{ item.situation }}</dd></div>
              <div><dt class="font-bold">Intervención</dt><dd>{{ item.intervention }}</dd></div>
              <div><dt class="font-bold">Resultado documentado</dt><dd>{{ item.outcome }}</dd></div>
            </dl>
            <a v-if="item.reportUrl" :href="item.reportUrl" target="_blank" rel="noopener noreferrer"
              class="mt-3 inline-flex min-h-11 items-center font-bold text-[#9b2033] underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
              Ver informe anonimizado (PDF, abre en otra pestaña)
            </a>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>
