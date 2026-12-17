/**
 * Ajusta el detalle de la escena al dispositivo para que vaya fluida
 * en un móvil modesto y luzca al máximo en un ordenador potente.
 */
export interface Quality {
  tier: 'high' | 'medium' | 'low';
  /** Resolución máxima (devicePixelRatio) con la que se dibuja el lienzo */
  maxPixelRatio: number;
  stars: number;
  asteroids: number;
  nebulaClouds: number;
  /** Segmentos de las esferas */
  sphereDetail: number;
  /** Octavas de ruido en los planetas (más = más detalle y más coste) */
  octaves: number;
}

export function detectQuality(): Quality {
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const narrow = window.innerWidth < 760;
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const mobile = coarsePointer || narrow;

  if (cores <= 2 || memory <= 2 || (mobile && (cores <= 4 || memory <= 3))) {
    return { tier: 'low', maxPixelRatio: 1, stars: 1800, asteroids: 55, nebulaClouds: 2, sphereDetail: 48, octaves: 3 };
  }
  if (mobile) {
    return { tier: 'medium', maxPixelRatio: 1.5, stars: 3200, asteroids: 90, nebulaClouds: 3, sphereDetail: 64, octaves: 3 };
  }
  return { tier: 'high', maxPixelRatio: 2, stars: 6500, asteroids: 150, nebulaClouds: 4, sphereDetail: 96, octaves: 4 };
}
