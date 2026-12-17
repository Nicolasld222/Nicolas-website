import { MathUtils, Vector3, Vector4 } from 'three';
import { SKY_REGION } from '../../lib/regions';
import { HOLE_CENTER } from './blackhole';
import { COMMON_GLSL, LENS_GLSL, VEIL_GLSL, createScreen, type SharedUniforms } from './screen';
import type { TextureSlots } from './textures';

/**
 * La Vía Láctea: una imagen de todo el cielo vista desde dentro. Cada sección muestra otro tramo,
 * del azul de Vela al ámbar del centro de la galaxia, que queda justo detrás del agujero negro.
 */
const fragmentShader = /* glsl */ `
${COMMON_GLSL}
${LENS_GLSL}
${VEIL_GLSL}
uniform sampler2D uMap;
uniform mat3 uSkyAxes;    // pasa la dirección de la vista a los ejes de la banda de la Vía Láctea
uniform float uLongitude; // longitud galáctica en el centro del encuadre
uniform vec4 uRegion;     // oeste, norte y 1/ancho, 1/alto de la imagen, en radianes
uniform vec3 uExposure;   // exposición por canal (luz × tinte de la capa)
varying vec3 vRay;
varying vec2 vScreen;
void main() {
  float thin;
  vec3 g = uSkyAxes * bend(normalize(vRay), thin);
  float longitude = uLongitude + atan(g.y, g.x);
  float latitude = asin(clamp(g.z, -1.0, 1.0));
  vec3 s = texture2D(uMap, vec2((longitude - uRegion.x) * uRegion.z, (uRegion.y - latitude) * uRegion.w)).rgb;
  vec3 base = s * s * s; // la imagen guarda la raíz cúbica de la luz
  // Menos saturación, más en las sombras: el polvo queda gris oscuro y no marrón; y un negro algo más alto
  float lum = dot(base, vec3(0.2126, 0.7152, 0.0722));
  base = lum + (base - lum) * mix(0.45, 0.84, smoothstep(0.004, 0.06, lum)) + 0.001;
  vec3 light = base * uExposure * mix(0.25, 1.0, thin);
  float v = veil(vScreen);
  gl_FragColor = vec4(develop(light / (1.0 + 1.1 * light)) * (1.0 - v) + VOID * v + dither(), 1.0);
}
`;

const RAD = Math.PI / 180;

/** Cómo se ve el cielo en una sección: dónde cae la banda, su brillo y el gusto de su luz */
interface Stop {
  /** Longitud galáctica del eje de la banda a media altura, en grados */
  longitude: number;
  /** Posición en pantalla (de -1 a 1) por donde pasa la banda */
  x: number;
  y: number;
  /** Inclinación de la banda respecto a la vertical, en grados */
  tilt: number;
  exposure: number;
  tint: readonly [number, number, number];
  /** Brillo de las estrellas */
  gain: number;
}

const COLD = [0.9, 0.97, 1.12] as const;
const NEUTRAL = [1, 1, 1] as const;
const WARM = [1.03, 1, 0.94] as const;
const WARMER = [1.07, 1, 0.88] as const;
const AMBER = [1.1, 0.98, 0.84] as const;

/** De la portada a contacto: escritorio y móvil. Las del medio se mezclan con `mobile` según el ancho */
const DESKTOP: Stop[] = [
  { longitude: 262, x: 0.5, y: 0, tilt: 14, exposure: 0.55, tint: COLD, gain: 0.27 },
  { longitude: 286, x: 0.42, y: 0, tilt: 14, exposure: 1.5, tint: COLD, gain: 0.48 },
  { longitude: 306, x: 0.42, y: 0, tilt: 14, exposure: 0.95, tint: NEUTRAL, gain: 0.48 },
  { longitude: 325, x: 0.42, y: 0, tilt: 14, exposure: 1.25, tint: WARM, gain: 0.48 },
  { longitude: 343, x: 0.42, y: 0, tilt: 14, exposure: 1.3, tint: WARMER, gain: 0.48 },
  { longitude: 360, ...HOLE_CENTER.desktop, tilt: 14, exposure: 0.13, tint: AMBER, gain: 0.42 },
];
const MOBILE: Stop[] = [
  { longitude: 262, x: 0.9, y: 0, tilt: 14, exposure: 0.35, tint: COLD, gain: 0.27 },
  { longitude: 286, x: 1, y: 0, tilt: 10, exposure: 0.55, tint: COLD, gain: 0.33 },
  { longitude: 306, x: 1, y: 0, tilt: 10, exposure: 0.29, tint: NEUTRAL, gain: 0.33 },
  { longitude: 325, x: 1, y: 0, tilt: 10, exposure: 0.37, tint: WARM, gain: 0.33 },
  { longitude: 343, x: 1, y: 0, tilt: 10, exposure: 0.34, tint: WARMER, gain: 0.33 },
  { longitude: 360, ...HOLE_CENTER.compact, tilt: 14, exposure: 0.13, tint: AMBER, gain: 0.42 },
];

export interface SkyView {
  /** Ancho de la ventana en píxeles CSS */
  width: number;
  /** Alto de 7,5 rem (el pie de página en móvil) en la escala de pantalla de 0 a 2 */
  foot: number;
  aspect: number;
  tanHalf: number;
  /** Móvil en vertical (aspecto menor que 0,85) */
  compact: boolean;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Los ejes de la banda: x e y son por dónde pasa en pantalla (-1…1) y `tilt` su inclinación en grados */
function bandAxes(out: SharedUniforms['uSkyAxes']['value'], x: number, y: number, tilt: number, view: SkyView) {
  const centre = new Vector3(x * view.aspect * view.tanHalf, y * view.tanHalf, -1).normalize();
  const t = tilt * RAD;
  const along = new Vector3(-Math.sin(t), -Math.cos(t), 0);
  along.sub(centre.clone().multiplyScalar(along.dot(centre))).normalize();
  const across = new Vector3().crossVectors(centre, along);
  out.set(centre.x, centre.y, centre.z, along.x, along.y, along.z, across.x, across.y, across.z);
}

/** La Vía Láctea, ya revelada y con el velo del texto */
export function createSky(shared: SharedUniforms, textures: TextureSlots) {
  const exposure = new Vector3();
  const region = new Vector4(
    SKY_REGION.west * RAD,
    SKY_REGION.north * RAD,
    1 / ((SKY_REGION.east - SKY_REGION.west) * RAD),
    1 / ((SKY_REGION.north - SKY_REGION.south) * RAD),
  );
  const screen = createScreen({
    fragmentShader,
    uniforms: {
      ...shared,
      uMap: textures.sky,
      uRegion: { value: region },
      uExposure: { value: exposure },
    },
    premultiplied: false,
    renderOrder: 0,
  });

  return {
    mesh: screen.mesh,
    /**
     * Coloca el cielo y el velo en una posición continua del viaje (0 = portada, count − 1 = contacto).
     * Devuelve el brillo de las estrellas en ese punto.
     */
    update(position: number, count: number, view: SkyView) {
      // Ancho de la columna de texto: manda cuánto se aparta la banda y cuánto pesa el velo en pantallas estrechas
      const gutter = Math.min(88, Math.max(20, view.width * 0.05));
      const edge = Math.min(view.width - gutter, gutter + 704) / (view.width / 2) - 1;
      const narrow = clamp01((edge - 0.2) / 0.46);

      const stopAt = (index: number): Stop => {
        const desktop = DESKTOP[index]!;
        const mobile = MOBILE[index]!;
        if (index === 0 || index === DESKTOP.length - 1) return view.compact ? mobile : desktop;
        return {
          ...desktop,
          x: MathUtils.clamp(edge + 0.34, 0.42, 1),
          tilt: mix(desktop.tilt, mobile.tilt, narrow),
          exposure: mix(desktop.exposure, mobile.exposure, narrow),
          gain: mix(desktop.gain, mobile.gain, narrow),
        };
      };

      // Si la página tiene más o menos secciones que la tabla, se reparte el mismo recorrido
      const last = DESKTOP.length - 1;
      const scaled = count > 1 ? (position / (count - 1)) * last : 0;
      const index = Math.min(Math.floor(scaled), last - 1);
      const f = scaled - index;
      const a = stopAt(index);
      const b = stopAt(index + 1);

      bandAxes(shared.uSkyAxes.value, mix(a.x, b.x, f), mix(a.y, b.y, f), mix(a.tilt, b.tilt, f), view);
      shared.uLongitude.value = mix(a.longitude, b.longitude, f) * RAD;
      const e = mix(a.exposure, b.exposure, f);
      exposure.set(
        e * mix(a.tint[0], b.tint[0], f),
        e * mix(a.tint[1], b.tint[1], f),
        e * mix(a.tint[2], b.tint[2], f),
      );

      // Velo: inicio arriba, texto a la izquierda en las secciones centrales, contacto al final
      const top = clamp01(1 - position);
      const end = clamp01(position - (count - 2));
      shared.uWeights.value.set(top, 1 - top - end, end);
      shared.uColumn.value.set(edge + 0.16, narrow, view.width >= 1240 ? 0.55 : 0);
      shared.uCompact.value = view.compact ? 1 : 0;
      shared.uFoot.value = view.foot;

      return mix(a.gain, b.gain, f);
    },
    dispose: screen.dispose,
  };
}
