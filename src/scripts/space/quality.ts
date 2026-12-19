/**
 * Ajusta el detalle de la escena al dispositivo para que vaya fluida
 * en un móvil modesto y luzca al máximo en un ordenador potente.
 */
export interface Quality {
  tier: 'high' | 'medium' | 'low';
  /** Resolución máxima (devicePixelRatio) con la que se dibuja el lienzo */
  maxPixelRatio: number;
  /** Estrellas del cielo */
  stars: number;
  /** Filtrado anisótropo de las imágenes (nitidez en ángulos rasantes) */
  anisotropy: number;
}

export function detectQuality(): Quality {
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const narrow = window.innerWidth < 760;
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const mobile = coarsePointer || narrow;

  if (cores <= 2 || memory <= 2 || (mobile && (cores <= 4 || memory <= 3))) {
    return { tier: 'low', maxPixelRatio: 1, stars: 700, anisotropy: 2 };
  }
  if (mobile) {
    return { tier: 'medium', maxPixelRatio: 1.25, stars: 700, anisotropy: 4 };
  }
  return { tier: 'high', maxPixelRatio: 2, stars: 1500, anisotropy: 8 };
}
