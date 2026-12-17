import { home } from '../data/portfolio.ts';

/**
 * Qué trozo de la Tierra y del cielo cubren las imágenes de src/assets/space/, en grados.
 * Lo comparten la escena 3D, que las dibuja, y scripts/texturas.mjs, que las genera.
 */

/** Longitud y latitud: los alrededores del lugar elegido en portfolio.ts */
export const EARTH_REGION = { west: home.lon - 39, east: home.lon + 39, north: home.lat + 16, south: home.lat - 31 };

/** Coordenadas galácticas: desde Vela (230°) hasta pasado el centro de la galaxia (360°) */
export const SKY_REGION = { west: 230, east: 410, north: 50, south: -30 };
