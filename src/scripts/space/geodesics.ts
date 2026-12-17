import { DataTexture, HalfFloatType, LinearFilter, RedFormat } from 'three';

/** Parámetro de impacto de la luz que apenas escapa: el borde de la sombra, en radios de Schwarzschild */
export const B_CRIT = 1.5 * Math.sqrt(3);

const float32 = new Float32Array(1);
const int32 = new Int32Array(float32.buffer);

/** Número a media precisión (16 bits). Solo vale para 0 ≤ v < 65504 */
function toHalf(value: number) {
  float32[0] = value;
  const bits = int32[0] ?? 0;
  const exponent = ((bits >> 23) & 255) - 112;
  if (exponent <= 0) return 0;
  return (exponent << 10) | ((bits >> 13) & 1023);
}

/**
 * Tabla de trayectorias de la luz alrededor de un agujero negro de Schwarzschild.
 * Cada columna es un parámetro de impacto `b` (hasta bMax) y cada fila un ángulo recorrido;
 * el valor es 1/r del punto al que llegó el rayo (2 si cayó al horizonte, 0 si escapó).
 * Se integra la ecuación de la órbita de la luz, u'' = 3/2·u² − u, con Runge-Kutta de cuarto orden.
 */
export function createGeodesics(size: number, bMax: number, phiMax: number): DataTexture {
  const data = new Uint16Array(size * size);
  const substeps = 2048 / size;
  const h = phiMax / (size - 1) / substeps;
  const acceleration = (u: number) => 1.5 * u * u - u;

  for (let i = 0; i < size; i++) {
    // Más columnas cerca del borde de la sombra, donde la luz cambia más deprisa
    const x = (i / (size - 1)) * 2 - 1;
    const w = Math.max(Math.abs(x), 1e-3);
    const b = x < 0 ? B_CRIT * (1 - w * w) : B_CRIT + (bMax - B_CRIT) * w * w;
    let u = 0;
    let p = 1 / Math.max(b, 1e-3);
    let end = -1;

    for (let j = 0; j < size; j++) {
      data[j * size + i] = toHalf(end >= 0 ? end : Math.max(u, 0));
      for (let k = 0; k < substeps && end < 0; k++) {
        const k1 = p;
        const l1 = acceleration(u);
        const k2 = p + (h / 2) * l1;
        const l2 = acceleration(u + (h / 2) * k1);
        const k3 = p + (h / 2) * l2;
        const l3 = acceleration(u + (h / 2) * k2);
        const k4 = p + h * l3;
        const l4 = acceleration(u + h * k3);
        u += (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
        p += (h / 6) * (l1 + 2 * l2 + 2 * l3 + l4);
        if (u > 1.2) end = 2;
        else if (u < 0) end = 0;
      }
    }
  }

  const texture = new DataTexture(data, size, size, RedFormat, HalfFloatType);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
