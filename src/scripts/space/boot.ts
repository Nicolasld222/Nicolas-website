import type { SpaceScene } from './SpaceScene';

declare global {
  interface Window {
    /** Solo existe con ?capture en la URL, para pruebas automáticas */
    __space?: SpaceScene;
  }
}

/**
 * Arranca la escena 3D sin bloquear la página: el texto aparece primero y
 * Three.js se descarga y se inicia cuando el navegador queda libre, y la clase
 * space-ready aparece con el primer fotograma ya con imágenes.
 * Si el dispositivo no tiene WebGL, se muestra un cielo estático en CSS.
 */
export function bootSpace() {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-space-canvas]');
  const root = document.documentElement;
  if (!canvas) return;
  if (!('WebGL2RenderingContext' in window)) {
    root.classList.add('no-webgl');
    return;
  }

  const capture = new URLSearchParams(window.location.search).has('capture');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const start = async () => {
    try {
      const { SpaceScene } = await import('./SpaceScene');
      const scene = new SpaceScene(canvas, { reducedMotion, capture });
      if (capture) window.__space = scene;
      // El amanecer empieza cuando las imágenes ya están en la tarjeta gráfica
      await scene.ready;
      if (capture) scene.renderNow();
      else scene.start();
      requestAnimationFrame(() => root.classList.add('space-ready'));
    } catch (error) {
      console.warn('No se pudo iniciar la escena 3D; se muestra el cielo estático.', error);
      root.classList.add('no-webgl');
    }
  };

  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => void start(), { timeout: 400 });
  else setTimeout(() => void start(), 60);
}
