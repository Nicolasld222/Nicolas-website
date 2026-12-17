import type { Object3D, PerspectiveCamera } from 'three';

/** Lo que cada objeto necesita saber para colocarse detrás de su sección */
export interface Placement {
  /** Y del mundo en la que la sección queda centrada en pantalla */
  anchorY: number;
  /** Altura, en unidades de mundo, que ocupa la sección */
  spanY: number;
  /** Proporción ancho / alto de la pantalla */
  aspect: number;
  /** tan(fov / 2) de la cámara en reposo */
  tanHalf: number;
  /** Pantalla estrecha (móvil en vertical): los objetos se reacomodan */
  compact: boolean;
  /** Unidades de mundo que recorre la cámara por cada pantalla de scroll */
  unitsPerScreen: number;
}

/**
 * Presencia de un objeto según lo lejos que esté la cámara de su sección:
 * 1 dentro de la sección, 0 a partir de ~1 pantalla de distancia.
 */
export function presence(cameraY: number, anchorY: number, unitsPerScreen: number, near = 0.55, far = 1.15) {
  const screens = Math.abs(cameraY - anchorY) / Math.max(unitsPerScreen, 1e-3);
  const t = Math.min(1, Math.max(0, (screens - near) / (far - near)));
  return 1 - t * t * (3 - 2 * t);
}

/** Datos de cada fotograma */
export interface Frame {
  time: number;
  delta: number;
  camera: PerspectiveCamera;
  /** Velocidad vertical de la cámara en unidades por segundo (negativa al bajar) */
  velocity: number;
  reducedMotion: boolean;
  /** 0 → 1 durante el amanecer inicial */
  sunrise: number;
}

export interface SpaceObject {
  readonly object: Object3D;
  place(placement: Placement): void;
  update?(frame: Frame): void;
  dispose(): void;
}

/** Convierte una posición de pantalla (-1…1) en coordenadas de mundo a cierta distancia de la cámara */
export function screenToWorld(p: Placement, ndcX: number, ndcY: number, distance: number) {
  return {
    x: ndcX * p.tanHalf * p.aspect * distance,
    y: p.anchorY + ndcY * p.tanHalf * distance,
    z: -distance,
  };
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
