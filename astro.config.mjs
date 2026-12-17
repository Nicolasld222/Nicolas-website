// @ts-check
import { defineConfig } from 'astro/config';

// Configuración de Astro: https://docs.astro.build/es/reference/configuration-reference/
export default defineConfig({
  // Cuando tengas dominio, descomenta esta línea y pon el tuyo.
  // Mejora el SEO y las vistas previas cuando compartes el enlace.
  // site: 'https://tudominio.com',
  vite: {
    build: {
      // Three.js es la dependencia más grande (~150 KB comprimido). Se descarga aparte
      // y después del contenido, así que no retrasa que el texto aparezca.
      chunkSizeWarningLimit: 900,
    },
  },
});
