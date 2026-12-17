import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, UnsignedByteType } from 'three';
import { seededRandom } from './types';

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Textura de ruido que se repite sin costuras (4 canales distintos), con mipmaps.
 * Se calcula una sola vez al iniciar. El gas del disco del agujero negro lee el canal azul:
 * leer una textura es mucho más barato que calcular ruido en cada píxel.
 */
export function createNoiseTexture(size = 256): DataTexture {
  const data = new Uint8Array(size * size * 4);
  const field = new Float32Array(size * size);
  const channels = [
    { seed: 11, periods: [4, 8, 16, 32, 64] },
    { seed: 23, periods: [3, 6, 12, 24, 48] },
    { seed: 37, periods: [8, 16, 32, 64, 128] },
    { seed: 53, periods: [2, 4, 8] },
  ];

  channels.forEach(({ seed, periods }, channel) => {
    field.fill(0);
    const random = seededRandom(seed);
    let amplitude = 1;
    for (const cells of periods) {
      const lattice = new Float32Array(cells * cells);
      for (let i = 0; i < lattice.length; i++) lattice[i] = random();
      for (let y = 0; y < size; y++) {
        const fy = (y / size) * cells;
        const y0 = Math.floor(fy);
        const ty = fade(fy - y0);
        const y1 = (y0 + 1) % cells;
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * cells;
          const x0 = Math.floor(fx);
          const tx = fade(fx - x0);
          const x1 = (x0 + 1) % cells;
          const top = lerp(lattice[y0 * cells + x0], lattice[y0 * cells + x1], tx);
          const bottom = lerp(lattice[y1 * cells + x0], lattice[y1 * cells + x1], tx);
          field[y * size + x] += amplitude * lerp(top, bottom, ty);
        }
      }
      amplitude *= 0.5;
    }
    let min = Infinity;
    let max = -Infinity;
    for (const value of field) {
      if (value < min) min = value;
      if (value > max) max = value;
    }
    const range = max - min || 1;
    for (let i = 0; i < field.length; i++) {
      data[i * 4 + channel] = Math.round(((field[i] - min) / range) * 255);
    }
  });

  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  // El sombreador pide el nivel de detalle con textureGrad: no hay costura donde el ángulo da la vuelta
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  // El disco se ve casi de canto: sin anisotropía el gas se emborrona en la dirección comprimida
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
