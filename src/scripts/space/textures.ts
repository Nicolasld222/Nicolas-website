import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  RedFormat,
  Texture,
  type IUniform,
  type WebGLRenderer,
} from 'three';
import lightsUrl from '../../assets/space/luces.avif?url';
import lightsMobileUrl from '../../assets/space/luces-movil.avif?url';
import earthUrl from '../../assets/space/tierra.avif?url';
import earthMobileUrl from '../../assets/space/tierra-movil.avif?url';
import moonUrl from '../../assets/space/luna.avif?url';
import moonMobileUrl from '../../assets/space/luna-movil.avif?url';
import type { Quality } from './quality';

/**
 * Las cuatro imágenes de la escena. Los sombreadores cuentan con que la fila 0 es la de arriba
 * y con que los valores llegan tal cual (son datos, no colores).
 */
export interface TextureSlots {
  /** Luces de ciudades: un canal */
  lights: IUniform<Texture>;
  /** Rojo y verde: nubes. Azul: tierra firme */
  earth: IUniform<Texture>;
  /** La Luna con la luz ya puesta: color final, sin canal alfa */
  moon: IUniform<Texture>;
}

type Source = ImageBitmap | HTMLImageElement;

/** Decodifica fuera del hilo principal y sin tocar los valores; si el navegador no puede, usa una imagen normal */
async function decode(url: string): Promise<Source | null> {
  try {
    const blob = await (await fetch(url)).blob();
    return await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  } catch {
    try {
      const image = new Image();
      image.decoding = 'async';
      image.src = url;
      await image.decode();
      return image;
    } catch {
      return null;
    }
  }
}

/** Un píxel negro: la escena sigue viva aunque falte una imagen */
function blackPixel() {
  const texture = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

function toTexture(source: Source | null, oneChannel: boolean, anisotropy: number) {
  if (!source) return blackPixel();
  const texture = new Texture(source);
  texture.format = oneChannel ? RedFormat : RGBAFormat;
  texture.colorSpace = NoColorSpace;
  texture.flipY = false;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** Las ranuras empiezan con un píxel negro y se rellenan al terminar de cargar cada imagen */
export function createTextureSlots(): TextureSlots {
  const empty = blackPixel();
  return { lights: { value: empty }, earth: { value: empty }, moon: { value: empty } };
}

type Job = [IUniform<Texture>, string, boolean];

/**
 * Carga las imágenes y las sube a la tarjeta gráfica nada más llegar. Cada grupo se pide por separado:
 * luces y Tierra al arrancar y la Luna cuando Contacto está cerca.
 * Una vez subidas no se sueltan, salvo que se pierda el contexto WebGL (entonces `lose` y `reload`).
 * Nunca falla: si una no llega, queda en negro. `onLoad` avisa para volver a dibujar.
 */
export function createTextureLoader(
  renderer: WebGLRenderer,
  slots: TextureSlots,
  quality: Quality,
  onLoad: () => void,
  isDisposed: () => boolean,
) {
  const anisotropy = Math.min(quality.anisotropy, renderer.capabilities.getMaxAnisotropy());
  const small = quality.tier !== 'high';
  const groups = {
    ground: [
      [slots.lights, small ? lightsMobileUrl : lightsUrl, true],
      [slots.earth, small ? earthMobileUrl : earthUrl, false],
    ] as Job[],
    moon: [[slots.moon, small ? moonMobileUrl : moonUrl, false]] as Job[],
  };
  type Group = keyof typeof groups;
  const requested = new Set<Group>();
  const slotList = Object.values(slots);

  const load = (jobs: Job[]) =>
    Promise.all(
      jobs.map(async ([slot, url, oneChannel]) => {
        const source = await decode(url);
        if (isDisposed()) {
          if (source instanceof ImageBitmap) source.close();
          return;
        }
        const placeholder = slot.value;
        const texture = toTexture(source, oneChannel, anisotropy);
        renderer.initTexture(texture);
        if (source instanceof ImageBitmap) source.close();
        slot.value = texture;
        // Las ranuras comparten el píxel negro inicial: se libera cuando ninguna lo usa
        if (!slotList.some((other) => other.value === placeholder)) placeholder.dispose();
        onLoad();
      }),
    );

  const request = (group: Group) => {
    if (requested.has(group)) return Promise.resolve([]);
    requested.add(group);
    return load(groups[group]);
  };

  return {
    ground: () => request('ground'),
    moon: () => request('moon'),
    /** Contexto perdido: las imágenes ya no están en la tarjeta ni en memoria, así que se vuelve al píxel negro */
    lose() {
      const empty = blackPixel();
      slotList.forEach((slot) => {
        if (slot.value !== empty) slot.value.dispose();
        slot.value = empty;
      });
    },
    /** Contexto recuperado: se descargan otra vez (desde la caché del navegador) las imágenes que ya se habían pedido */
    reload() {
      const again = [...requested];
      requested.clear();
      return Promise.all(again.map(request));
    },
  };
}

export function disposeTextures(slots: TextureSlots) {
  new Set(Object.values(slots).map((slot) => slot.value)).forEach((texture) => texture.dispose());
}
