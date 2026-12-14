import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { controlTotalPublicSeo } from './scripts/controlTotalPublicSeo'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue(), controlTotalPublicSeo()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      vue: 'vue/dist/vue.esm-bundler.js',
    },
  },
})
