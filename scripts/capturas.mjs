/**
 * Capturas y errores de la página en escritorio y móvil. Necesita la web servida.
 *
 *   node scripts/capturas.mjs                          todas las secciones, en .capturas/
 *   node scripts/capturas.mjs --solo inicio,contacto   solo esas secciones
 *   node scripts/capturas.mjs --tamano movil           solo 390×844 (o "escritorio")
 *   node scripts/capturas.mjs --recorrido 12           12 paradas repartidas por toda la página
 *   node scripts/capturas.mjs --escala 2               a doble resolución
 *   node scripts/capturas.mjs --url http://localhost:4330 --salida otra/carpeta
 *   node scripts/capturas.mjs --sin-webgl              comprueba el cielo de respaldo
 *   node scripts/capturas.mjs --movimiento-reducido    con «reducir movimiento» activado
 *
 * Termina con código 1 si hay errores de consola, recursos perdidos o desborde horizontal.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { abrirNavegador } from './navegador.mjs';

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:4321' },
    salida: { type: 'string', default: '.capturas' },
    solo: { type: 'string', default: '' },
    tamano: { type: 'string', default: '' },
    recorrido: { type: 'string', default: '' },
    escala: { type: 'string', default: '' },
    'sin-webgl': { type: 'boolean', default: false },
    'movimiento-reducido': { type: 'boolean', default: false },
  },
});

const TAMANOS = [
  { nombre: 'escritorio', ancho: 1440, alto: 900, movil: false },
  { nombre: 'movil', ancho: 390, alto: 844, movil: true },
].filter((tamano) => !args.tamano || tamano.nombre === args.tamano);

/** Posiciones de scroll que se capturan: por secciones o, con --recorrido, a pasos iguales */
function paradas(info, tamano) {
  const pasos = Number(args.recorrido);
  if (pasos > 1) {
    return Array.from({ length: pasos }, (_, i) => ({
      nombre: `recorrido-${String(i + 1).padStart(2, '0')}`,
      y: Math.round((info.maxScroll * i) / (pasos - 1)),
    }));
  }
  const solo = args.solo.split(',').filter(Boolean);
  return info.secciones
    .filter((seccion) => !solo.length || solo.includes(seccion.id))
    .flatMap((seccion) => {
      // Las secciones más altas que la pantalla salen en varias capturas, de arriba abajo
      const sobrante = Math.max(0, seccion.alto - tamano.alto);
      const total = Math.max(1, Math.ceil((seccion.alto - 1) / tamano.alto));
      return Array.from({ length: total }, (_, i) => ({
        nombre: `${seccion.id}${total > 1 ? `-${i + 1}` : ''}`,
        y: Math.round(seccion.arriba + (total > 1 ? (sobrante * i) / (total - 1) : sobrante / 2)),
      }));
    });
}

async function capturar(navegador, tamano) {
  const pagina = await navegador.abrirPagina({
    ...tamano,
    escala: args.escala ? Number(args.escala) : undefined,
    movimientoReducido: args['movimiento-reducido'],
  });
  const url = new URL(args.url);
  url.searchParams.set('capture', '');
  await pagina.ir(url.href);

  // Espera a que la escena esté lista (o a que se active el respaldo) y salta la animación de entrada
  await pagina.evaluar(`(async () => {
    const root = document.documentElement;
    const limite = performance.now() + 25000;
    while (!root.classList.contains('space-ready') && !root.classList.contains('no-webgl')) {
      if (performance.now() > limite) throw new Error('La escena 3D no arrancó en 25 s');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await document.fonts.ready;
    await window.__space?.ready;
    document.querySelector('astro-dev-toolbar')?.remove();
    document.querySelectorAll('canvas').forEach((canvas) => (canvas.style.transition = 'none'));
    document.getAnimations().forEach((animacion) => animacion.finish());
    await new Promise((resolve) => setTimeout(resolve, 200));
  })()`);

  const info = await pagina.evaluar(`(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const datos = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      gpu: gl ? gl.getParameter(datos ? datos.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'sin WebGL',
      desborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      maxScroll: document.documentElement.scrollHeight - innerHeight,
      secciones: [...document.querySelectorAll('main > section')].map((el) => {
        const caja = el.getBoundingClientRect();
        return { id: el.id, arriba: caja.top + scrollY, alto: Math.round(caja.height) };
      }),
    };
  })()`);

  console.log(`\n${tamano.nombre} ${tamano.ancho}×${tamano.alto} · ${info.gpu}`);
  if (info.desborde > 0) pagina.problemas.push(`la página se desborda ${info.desborde}px a lo ancho`);

  for (const { nombre, y } of paradas(info, tamano)) {
    await pagina.evaluar(`(async () => {
      window.scrollTo({ top: ${y}, behavior: 'instant' });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      window.__space?.renderNow({ time: 12 });
      await new Promise((resolve) => setTimeout(resolve, 350));
    })()`);
    const archivo = path.join(args.salida, `${tamano.nombre}-${nombre}.png`);
    await pagina.captura(archivo);
    console.log(`  ${archivo}`);
  }

  await pagina.cerrar();
  // Sin WebGL es normal que Three.js avise de que no puede arrancar: es justo lo que se prueba
  return [...new Set(pagina.problemas)].filter((problema) => !(args['sin-webgl'] && problema.includes('WebGL')));
}

mkdirSync(args.salida, { recursive: true });
const navegador = await abrirNavegador({ sinWebgl: args['sin-webgl'] });
let codigo = 0;
try {
  for (const tamano of TAMANOS) {
    const problemas = await capturar(navegador, tamano);
    if (!problemas.length) {
      console.log('  Sin errores de consola ni recursos perdidos');
      continue;
    }
    codigo = 1;
    console.log(`  Problemas en ${tamano.nombre}:`);
    problemas.forEach((problema) => console.log(`   - ${problema}`));
  }
} catch (error) {
  codigo = 1;
  console.error(error.message);
} finally {
  await navegador.cerrar();
}
process.exit(codigo);
