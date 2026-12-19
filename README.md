# Portafolio espacial

Un portafolio donde hacer scroll es bajar por el espacio: de la órbita baja de la Tierra
hasta el brazo de Sagitario de la Vía Láctea, y de vuelta a la Luna. Cada sección es una capa
del viaje, con su distancia real a la Tierra; la portada lleva la Tierra, Contacto la Luna y entre las
dos hay estrellas.

Hecho con **Astro** (el sitio), **Three.js** (la escena 3D) y **Lenis** (el scroll suave).

## Ponerlo en marcha

Necesitas [Node.js](https://nodejs.org) 22.23.4 o superior (la versión LTS de su web sirve).

```bash
npm install      # instala las dependencias (solo la primera vez)
npm run dev      # abre http://localhost:4321 y recarga al guardar
```

Otros comandos:

| Comando           | Qué hace                                            |
| ----------------- | --------------------------------------------------- |
| `npm run build`   | Genera el sitio listo para publicar en `dist/`      |
| `npm run preview` | Sirve la versión de `dist/` para revisarla          |
| `npm run check`   | Revisa errores de tipos en todo el proyecto         |

## Cambiar el contenido

**Todo el texto está en un solo archivo: `src/data/portfolio.ts`.**
Ahí cambias tu nombre, tu presentación, los proyectos, el stack, la trayectoria,
el correo y las redes. No hace falta tocar los componentes.

- Para quitar un enlace de un proyecto, borra su línea `demo` o `code`.
- El color de cada proyecto (su planetoide) sale de `tint`, un tono de 0 a 360.
- Si no quieres mostrar la disponibilidad, deja `availability: ''`.

## Cómo está organizado

```
src/
├── data/portfolio.ts        ← tu contenido
├── pages/index.astro        ← el orden de las secciones
├── layouts/BaseLayout.astro ← <head>, fuentes y piezas fijas
├── components/              ← una pieza por sección (Hero, About, Projects…)
├── styles/global.css        ← colores, tipografía y botones
├── lib/                     ← utilidades (distancias, medidas de las secciones)
└── scripts/
    ├── ui.ts                ← scroll suave, menú, medidor de distancia
    └── space/               ← la escena 3D
        ├── SpaceScene.ts    ← cámara, bucle y relación con el scroll
        ├── earth.ts         ← la Tierra de noche (portada)
        ├── stars.ts         ← estrellas infinitas con estelas
        ├── moon.ts          ← la Luna (Contacto)
        ├── screen.ts        ← rectángulos de pantalla y velo del texto
        ├── textures.ts      ← carga de las imágenes de src/assets/space/
        └── quality.ts       ← detalle según el dispositivo
```

## Cómo funciona el descenso

- La cámara baja **46 unidades por cada pantalla de scroll** (`UNITS_PER_SCREEN` en
  `SpaceScene.ts`). Súbelo para un viaje más rápido.
- Cada sección lleva `data-scene` (el objeto 3D que le toca). La escena mide dónde está
  cada sección y coloca su objeto justo detrás, así que todo sigue alineado aunque
  añadas texto o cambies el orden.
- Las estrellas se envuelven alrededor de la cámara: el cielo nunca se acaba.
- Si haces scroll rápido, las estrellas se estiran en estelas y la cámara abre el
  campo de visión.

### Añadir una sección nueva

1. Añade una capa en `layers` (en `src/data/portfolio.ts`) con su `id`, nombre, lugar,
   distancia, color y objeto 3D (`scene`).
2. Crea el componente copiando uno existente (por ejemplo `About.astro`) y usa
   `getLayer('tu-id')`.
3. Ponlo en `src/pages/index.astro` en el punto del viaje que quieras.

Para un objeto 3D nuevo, crea su archivo en `src/scripts/space/` siguiendo el patrón de
`moon.ts` (una función que devuelve `object`, `place`, `update` y `dispose`) y añádelo
en `createObject` de `SpaceScene.ts`.

### Imágenes de la Tierra y la Luna

Están en `src/assets/space/` y las genera `node scripts/texturas.mjs [tierra|luna]` a partir de
mapas públicos de la NASA. La Luna se hornea con la luz y la fase ya puestas (el Sol, los cráteres y la
luz de la Tierra): si cambias la fase, edita `SOL` en ese script y vuelve a ejecutarlo.

## Créditos

- Tierra: luces nocturnas Black Marble 2016 y Blue Marble Next Generation (NASA Earth Observatory);
  nubes de VIIRS/Suomi NPP (NASA Worldview).
- Luna: CGI Moon Kit de NASA/Goddard SVS, con color de LROC y relieve de LOLA, de la sonda Lunar
  Reconnaissance Orbiter.

## Rendimiento y accesibilidad

- El texto aparece primero; Three.js se descarga aparte, cuando el navegador queda libre.
- La escena ajusta el detalle al dispositivo y baja la resolución si un equipo no llega
  a unos 45 fotogramas por segundo. Si nada se mueve, dibuja a la mitad de frecuencia.
- Con «reducir movimiento» activado en el sistema, el scroll es nativo, no hay estelas
  ni animación de entrada, y el paralaje es más suave.
- Sin WebGL se muestra un cielo estrellado estático hecho con CSS.

## Publicarlo

Cualquier hosting de sitios estáticos sirve. Lo más sencillo:

1. Sube el proyecto a un repositorio de GitHub.
2. Impórtalo en [Vercel](https://vercel.com), [Netlify](https://www.netlify.com) o
   [Cloudflare Pages](https://pages.cloudflare.com). Detectan Astro solos:
   comando `npm run build`, carpeta `dist`.
3. Cuando tengas dominio, ponlo en `site` dentro de `astro.config.mjs`.

## Pruebas automáticas

Abrir la página con `?capture` en la URL detiene el bucle de animación y expone
`window.__space.renderNow()`, que dibuja un único fotograma. Sirve para sacar capturas
con herramientas como Playwright sin depender de la velocidad del equipo.
