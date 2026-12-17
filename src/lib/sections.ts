/**
 * Mide dónde está cada sección de la página. Lo usan la escena 3D (para colocar
 * cada objeto justo detrás de su sección) y el medidor de distancia.
 */

export interface SectionMetrics {
  el: HTMLElement;
  id: string;
  scene: string;
  /** Borde superior de la sección dentro del documento, en píxeles */
  top: number;
  height: number;
  /** Valor de scrollY en el que la sección queda centrada en la pantalla */
  center: number;
}

export interface PageMetrics {
  sections: SectionMetrics[];
  /** Alto de la ventana en píxeles */
  viewport: number;
  maxScroll: number;
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function measurePage(): PageMetrics {
  const viewport = window.innerHeight;
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - viewport);
  const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-scene]')).map((el) => {
    const rect = el.getBoundingClientRect();
    const top = rect.top + window.scrollY;
    const height = rect.height;
    const center = clamp(top + height / 2 - viewport / 2, 0, maxScroll);
    return { el, id: el.id, scene: el.dataset.scene ?? '', top, height, center };
  });
  return { sections, viewport, maxScroll };
}

/**
 * Posición continua dentro del viaje para un scrollY dado:
 * 0 = primera sección centrada, 1 = segunda, 2.5 = a medio camino entre la tercera y la cuarta…
 */
export function layerPosition(scrollY: number, sections: SectionMetrics[]): number {
  const first = sections[0];
  if (!first || scrollY <= first.center) return 0;
  for (let i = 0; i < sections.length - 1; i++) {
    const a = sections[i]!.center;
    const b = sections[i + 1]!.center;
    if (scrollY <= b) return i + (b > a ? (scrollY - a) / (b - a) : 1);
  }
  return sections.length - 1;
}
