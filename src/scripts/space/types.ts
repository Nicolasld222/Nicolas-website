import type { Object3D, PerspectiveCamera } from 'three';

/** Lo que cada objeto necesita saber para colocarse detrás de su sección */
export interface Placement {
  /** Y del mundo en la que la sección queda centrada en pantalla */
  anchorY: number;
  /** Proporción ancho / alto de la pantalla */
  aspect: number;
  /** Tamaño del lienzo en píxeles CSS */
  width: number;
  height: number;
  /** tan(fov / 2) de la cámara en reposo */
  tanHalf: number;
  /** Pantalla estrecha (móvil en vertical): los objetos se reacomodan */
  compact: boolean;
  /** Unidades de mundo que recorre la cámara por cada pantalla de scroll */
  unitsPerScreen: number;
}

/**
 * Presencia de un objeto según lo lejos que esté la cámara de su sección:
 * 1 hasta `near` pantallas de distancia, 0 a partir de `far`.
 */
export function presence(cameraY: number, anchorY: number, unitsPerScreen: number, near: number, far: number) {
  const screens = Math.abs(cameraY - anchorY) / Math.max(unitsPerScreen, 1e-3);
  const t = Math.min(1, Math.max(0, (screens - near) / (far - near)));
  return 1 - t * t * (3 - 2 * t);
}

/** Borde derecho de la columna de texto, en píxeles CSS: el cielo y la Luna se apartan de él */
export function textEdge(width: number) {
  const gutter = Math.min(88, Math.max(20, width * 0.05));
  return Math.min(width - gutter, gutter + 704);
}

/** Datos de cada fotograma que se dibuja */
export interface Frame {
  camera: PerspectiveCamera;
  reducedMotion: boolean;
  /** 0 → 1, de forma lineal, durante el amanecer inicial */
  sunrise: number;
}

export interface SpaceObject {
  readonly object: Object3D;
  place(placement: Placement): void;
  update?(frame: Frame): void;
  dispose(): void;
}

/** Generador pseudoaleatorio con semilla: el cielo sale igual en cada visita */
export function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
