# Portafolio espacial: contexto para Claude

## Qué es
Portafolio personal donde hacer scroll es descender por el espacio: de la órbita baja de la Tierra
(400 km) al brazo de Sagitario (4.600 años luz) y de vuelta: el viaje termina en la Luna (384.400 km). Cada sección es una capa
del viaje con su distancia real; la portada lleva la Tierra, Contacto la Luna y entre las dos solo hay estrellas. Stack: Astro 7 + TypeScript estricto + Three.js (WebGL) + Lenis. Sin frameworks de UI.

## Mapa
- `src/data/portfolio.ts`: TODO el contenido y la lista de capas (`layers`). El texto se cambia solo aquí.
- `src/components/`: una pieza por sección; `LayerSection.astro` envuelve cada una (id, `data-scene`, color de luz).
- `src/scripts/ui.ts`: scroll suave, navegación, medidor de distancia, menú móvil.
- `src/scripts/space/`: escena 3D. `SpaceScene.ts` (cámara, bucle, scroll), un archivo por objeto
  (`earth.ts`, `moon.ts`, `stars.ts`); `screen.ts` (rectángulos de pantalla y velo del texto),
  `textures.ts` (carga de imágenes) y `quality.ts`. Las imágenes están en `src/assets/space/` y se generan con `scripts/texturas.mjs`.
- `src/styles/global.css`: tokens de color, tipografía (Jost) y botones.

## Reglas que no se rompen
1. La cámara baja `UNITS_PER_SCREEN` por pantalla; cada objeto se coloca con `place(placement)` según la
   posición real de su sección. Nunca posiciones fijas en píxeles o en Y absoluta.
2. Todo objeto 3D implementa `SpaceObject` (`object`, `place`, `update?`, `dispose`) y libera geometrías y materiales.
3. Rendimiento: 60 fps en un móvil de gama media. Nada de post-procesado pesado; respeta `quality.ts`.
   Una sola llamada de dibujo por tipo de objeto cuando sea posible (instancias).
4. Accesibilidad: HTML semántico, foco visible, `prefers-reduced-motion` respetado, contraste AA,
   el lienzo es decorativo (`aria-hidden`). Todo debe funcionar sin WebGL.
5. Diseño: una sola familia (Jost), colores de `global.css`, la luz de cada capa en `--layer-light`.
   Evitar: etiquetas en mayúsculas, numeraciones 01/02/03, flechas → en botones, tarjetas con sombra,
   gradientes morados genéricos. El movimiento lo provoca el usuario; solo hay una animación de entrada.
6. Textos en español, voz activa, frases cortas. Comentarios del código en español.

## Comandos
- `npm run dev`: desarrollo en http://localhost:4321
- `npm run check`: tipos (debe dar 0 errores)
- `npm run build`: compilación (debe terminar sin errores)
- `?capture` en la URL: detiene la animación y expone `window.__space.renderNow()` para capturas.

## Cómo trabajamos (la sesión principal hace de orquestador)
Para cada tarea:
1. **Plan**: divide la petición en pasos pequeños y verificables. Si es ambigua, pregunta antes de tocar código.
2. **Diseño** (si cambia algo visible): pide propuesta al agente `disenador` antes de programar.
3. **Código**: delega la implementación al agente `desarrollador`, con el plan y la propuesta de diseño.
4. **Pruebas**: pasa el resultado al agente `tester`. Si encuentra fallos, vuelve al paso 3 (máximo 3 vueltas).
5. **Revisión**: para cambios grandes o en la escena 3D, pide una revisión al agente `auditor`.
6. **Cierre**: resume qué cambió, qué se probó y qué queda pendiente. No hagas commit sin que te lo pidan.

Nunca des una tarea por terminada si `npm run check` o `npm run build` fallan.
