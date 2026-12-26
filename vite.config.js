import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    license: { fileName: 'licenses.md' },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three'
        },
      },
    },
  },
})
