import { home } from '../data/portfolio.ts';

/**
 * Qué trozo de la Tierra cubren las imágenes de src/assets/space/, en grados.
 * Lo comparten la escena 3D, que las dibuja, y scripts/texturas.mjs, que las genera.
 */

/** Longitud y latitud: los alrededores del lugar elegido en portfolio.ts */
export const EARTH_REGION = { west: home.lon - 39, east: home.lon + 39, north: home.lat + 16, south: home.lat - 31 };
