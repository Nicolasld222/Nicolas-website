import { MathUtils, Quaternion, Vector3 } from 'three';
import { COMMON_GLSL, createScreen } from './screen';
import type { TextureSlots } from './textures';
import { presence, textEdge, type Frame, type Placement, type SpaceObject } from './types';

/**
 * La Luna de Contacto, creciente gibosa al 71 %. No hay esfera ni luz: la imagen (scripts/texturas.mjs, «luna»)
 * ya lleva el Sol, los cráteres y la luz de la Tierra horneados, y el sombreador solo recorta el círculo.
 * Es opaca: tapa las estrellas. Un solo cuadrilátero y una sola llamada de dibujo.
 */
const fragmentShader = /* glsl */ `
${COMMON_GLSL}
varying vec2 vScreen;
uniform sampler2D uMap;
uniform vec3 uDisc;   // centro en pantalla (-1…1) y radio, con la mitad de la altura como unidad
uniform float uAspect;
uniform float uFade;
void main() {
  vec2 q = (vScreen - uDisc.xy) * vec2(uAspect, 1.0);
  float d = length(q);
  float cover = clamp((uDisc.z - d) / fwidth(d) + 0.5, 0.0, 1.0); // borde de un píxel, sin halo
  vec3 color = texture2D(uMap, 0.5 + q / uDisc.z * vec2(1.0, -1.0) * DISC).rgb;
  gl_FragColor = vec4(color + dither(), 1.0) * cover * uFade;
}
`;

/** Radio del disco dentro de la imagen, respecto al lado (490 de 1024 píxeles) */
const DISC = 490 / 1024;
/** Margen del rectángulo sobre el disco, para el borde suave */
const MARGIN = 1.04;
/** Hueco entre el texto y la Luna, y espacio libre mínimo a su alrededor, en píxeles */
const GAP = 32;
const SIDE_MARGIN = 56;
const MIN_RADIUS = 70;
const BREATH = 24;
/** Radio mínimo, en píxeles, para mostrar la Luna en móvil; por debajo no se dibuja */
const SMALL_RADIUS = 55;

interface Disc {
  /** Centro en pantalla (-1…1) y radio con la mitad de la altura como unidad */
  x: number;
  y: number;
  r: number;
}

/** Dónde queda la Luna con la sección centrada: a la derecha del texto en escritorio, debajo en móvil */
function compose(p: Placement): Disc {
  const half = p.height / 2;
  const edge = textEdge(p.width);
  const radius = Math.min(0.42 * half, (p.width - edge - SIDE_MARGIN) / 2);
  if (!p.compact && radius >= MIN_RADIUS) {
    const x = Math.max(0.47, (edge + GAP + radius) / (p.width / 2) - 1);
    return { x, y: -0.1, r: radius / half };
  }

  // Móvil: en el hueco real entre el final del texto de Contacto y el pie, con respiro a cada lado
  const section = document.querySelector('[data-scene="moon"]');
  const text = section?.querySelector('.contact');
  const foot = section?.querySelector('.footer > *');
  if (!section || !text || !foot) return { x: 0, y: -0.45, r: 0.22 };
  const middle = section.getBoundingClientRect();
  const toScreen = (y: number) => half + y - (middle.top + middle.height / 2); // con la sección centrada
  const from = toScreen(text.getBoundingClientRect().bottom) + BREATH;
  const to = toScreen(foot.getBoundingClientRect().top) - BREATH;
  const fit = Math.min(0.22 * half, (to - from) / 2, p.width * 0.3);
  if (fit >= SMALL_RADIUS) {
    // Lo más cerca posible de la posición habitual sin salirse del hueco
    const y = Math.min(Math.max(half * 1.45, from + fit), to - fit);
    return { x: 0, y: 1 - y / half, r: fit / half };
  }
  // Hueco demasiado bajo para verla entera: no se muestra, mejor un hueco negro con estrellas que un disco cortado
  return { x: 0, y: 0, r: 0 };
}

export function createMoon(textures: TextureSlots): SpaceObject {
  let rest: Disc = { x: 0, y: 0, r: 0.4 };
  const uniforms = {
    uMap: textures.moon,
    uDisc: { value: new Vector3() },
    uAspect: { value: 1 },
    uFade: { value: 1 },
  };
  const screen = createScreen({
    fragmentShader,
    uniforms,
    defines: { DISC: DISC.toFixed(8) },
    premultiplied: true,
    renderOrder: 2,
  });

  // Posición de la Luna en el mundo y datos de la sección
  const center = new Vector3();
  let distance = 1;
  let tanHalf = 0.52;
  let aspect = 1;
  let anchorY = 0;
  let unitsPerScreen = 1;

  const relative = new Vector3();
  const rotation = new Quaternion();

  return {
    object: screen.mesh,

    place(p: Placement) {
      const { x, y, r } = compose(p);
      // A esta distancia la Luna se mueve en pantalla igual que el texto: entra desde abajo con el scroll
      distance = p.unitsPerScreen / 2 / p.tanHalf;
      center.set(x * p.aspect * p.tanHalf * distance, p.anchorY + y * p.tanHalf * distance, -distance);
      rest = { x, y, r };
      tanHalf = p.tanHalf;
      aspect = p.aspect;
      anchorY = p.anchorY;
      unitsPerScreen = p.unitsPerScreen;
      uniforms.uAspect.value = p.aspect;
    },

    update({ camera, reducedMotion }: Frame) {
      relative.copy(center).sub(camera.position).applyQuaternion(rotation.copy(camera.quaternion).invert());
      const depth = -relative.z;
      const fade = reducedMotion
        ? presence(camera.position.y, anchorY, unitsPerScreen, 0.35, 0.9)
        : presence(camera.position.y, anchorY, unitsPerScreen, 1, 1.3);
      uniforms.uFade.value = fade;
      // Mientras la imagen no ha llegado (o ha fallado: queda el píxel negro, una DataTexture) no se dibuja nada
      const loaded = !(textures.moon.value as { isDataTexture?: boolean }).isDataTexture;
      if (depth < 0.01 || !loaded || rest.r <= 0) {
        screen.mesh.visible = false;
        return;
      }

      const x = relative.x / depth / (tanHalf * aspect);
      const y = relative.y / depth / tanHalf;
      const r = (rest.r * distance) / depth;
      uniforms.uDisc.value.set(x, y, r);

      // Solo se dibuja el cuadrado que ocupa el disco
      const w = (r * MARGIN) / aspect;
      const h = r * MARGIN;
      screen.rect.set(
        MathUtils.clamp(x - w, -1, 1),
        MathUtils.clamp(y - h, -1, 1),
        MathUtils.clamp(x + w, -1, 1),
        MathUtils.clamp(y + h, -1, 1),
      );
      screen.mesh.visible = fade > 0.002 && x + w > -1 && x - w < 1 && y + h > -1 && y - h < 1;
    },

    dispose: screen.dispose,
  };
}
