import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  plugins: [svelte({ configFile: false })],
  build: {
    target: 'es2022',
    outDir: 'media/build',
    emptyOutDir: true,
    license: { fileName: 'THIRD_PARTY_LICENSES.md' },
    lib: {
      entry: 'webview/main.ts',
      formats: ['iife'],
      name: 'Agents',
      fileName: () => 'app.js',
      cssFileName: 'app',
    },
  },
})
