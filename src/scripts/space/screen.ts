import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  Mesh,
  NoBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector3,
  Vector4,
  type IUniform,
} from 'three';
import { textEdge } from './types';

/**
 * Cada cuerpo del cielo (la Tierra, la Luna) es un rectángulo en
 * coordenadas de pantalla: el sombreador calcula el color por píxel y no hay mallas ni profundidad.
 */

/** Revelado común a toda la escena: comprime las altas luces como una película, y tramado */
export const COMMON_GLSL = /* glsl */ `
vec3 develop(vec3 light) {
  vec3 c = 1.0 - exp(-light * 1.15);
  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); // curva sRGB
}
/** Tramado: ruido de menos de un nivel para que los degradados oscuros no formen bandas */
float dither() {
  return (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}
`;

/**
 * Velo oscuro que protege la lectura del texto, distinto en cada tramo del viaje.
 * Se aplica dentro de cada sombreador (no hay una pasada aparte) con el mismo resultado que
 * dibujar encima un rectángulo #02030a translúcido.
 */
export const VEIL_GLSL = /* glsl */ `
uniform vec3 uWeights;  // cuánto pesa cada tramo: inicio, secciones centrales y contacto (suman 1)
uniform vec3 uColumn;   // tramo central: dónde acaba el velo del texto, mezcla con el de móvil y velo del medidor
uniform float uCompact; // 1 en móvil vertical: en contacto el texto va arriba y no a la izquierda
uniform float uFoot;    // alto del pie de página en móvil, de 0 a 2 (alto de pantalla)
const vec3 VOID = vec3(0.0078, 0.0118, 0.0392); // #02030a

float veil(vec2 s) {
  float top = 0.6 * smoothstep(0.78, 1.0, s.y);
  // Portada en móvil: el título cae sobre el borde de la Tierra y su resplandor, y se oscurece esa franja
  top = max(top, uCompact * 0.55 * smoothstep(-0.2, 0.1, s.y) * (1.0 - smoothstep(0.7, 0.9, s.y)));
  float left = 0.5 * (1.0 - smoothstep(-0.9, uColumn.x, s.x));
  float middle = max(mix(left, 0.3, uColumn.y), uColumn.z * smoothstep(0.66, 0.96, s.x));
  // Contacto: la Luna queda sin velo, a la derecha en escritorio y abajo en móvil
  float last = mix(0.45 * (1.0 - smoothstep(-0.9, 0.12, s.x)), 0.3 * smoothstep(-0.2, 0.05, s.y), uCompact);
  last = max(last, uCompact * 0.72 * (1.0 - smoothstep(-1.0, -1.0 + uFoot, s.y)));
  // Móvil, al empezar a bajar de la portada: el texto cruza el borde de la Tierra y se oscurece todo lo que pueda quedar detrás
  float crossing = uCompact * 0.8 * min(1.0, uWeights.y * 8.0) * (1.0 - smoothstep(0.6, 0.95, uWeights.y)) * (1.0 - step(0.001, uWeights.z)) * (1.0 - smoothstep(0.75, 0.95, s.y));
  return max(dot(uWeights, vec3(top, middle, last)), crossing);
}
`;

/** El rectángulo que ocupa el cuerpo y, por cada vértice, el rayo que sale de la cámara */
const SCREEN_VERTEX = /* glsl */ `
// Rectángulo en coordenadas de pantalla: la escena se calcula rayo a rayo, sin mallas
uniform vec4 uRect; // izquierda, abajo, derecha, arriba (de -1 a 1)
varying vec3 vRay;    // dirección del rayo en el mundo
varying vec2 vScreen; // posición en pantalla, de -1 a 1
void main() {
  vScreen = mix(uRect.xy, uRect.zw, uv);
  gl_Position = vec4(vScreen, 0.0, 1.0);
  vec3 view = vec3(vScreen.x / projectionMatrix[0][0], vScreen.y / projectionMatrix[1][1], -1.0);
  vRay = view * mat3(viewMatrix); // de la cámara al mundo: la matriz de una rotación, traspuesta
}
`;

/** Valores que comparten las estrellas y la Tierra; se actualizan una vez por fotograma */
export interface SharedUniforms {
  uWeights: IUniform<Vector3>;
  uColumn: IUniform<Vector3>;
  uCompact: IUniform<number>;
  uFoot: IUniform<number>;
}

export function createSharedUniforms(): SharedUniforms {
  return {
    uWeights: { value: new Vector3(1, 0, 0) },
    uColumn: { value: new Vector3(0.24, 0, 0.55) },
    uCompact: { value: 0 },
    uFoot: { value: 0.2 },
  };
}

/** Lo que el velo y el brillo de las estrellas necesitan saber de la pantalla */
export interface ViewState {
  /** Ancho de la ventana en píxeles CSS */
  width: number;
  /** Alto de 7,5 rem (el pie de página en móvil) en la escala de pantalla de 0 a 2 */
  foot: number;
  /** Móvil en vertical (aspecto menor que 0,85) */
  compact: boolean;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Pone el velo en una posición continua del viaje (0 = portada, count − 1 = contacto): inicio arriba,
 * texto a la izquierda en las secciones centrales y contacto al final. Devuelve el brillo de las estrellas.
 */
export function updateView(shared: SharedUniforms, position: number, count: number, view: ViewState) {
  // Ancho de la columna de texto: manda cuánto pesa el velo en pantallas estrechas
  const edge = textEdge(view.width) / (view.width / 2) - 1;
  const narrow = clamp01((edge - 0.2) / 0.46);

  const top = clamp01(1 - position);
  const end = clamp01(position - (count - 2));
  shared.uWeights.value.set(top, 1 - top - end, end);
  shared.uColumn.value.set(edge + 0.16, narrow, view.width >= 1240 ? 0.55 : 0);
  shared.uCompact.value = view.compact ? 1 : 0;
  shared.uFoot.value = view.foot;

  // Más brillo en las secciones centrales que en la portada y en contacto
  const p = count > 1 ? (position / (count - 1)) * 5 : 0;
  const middle = mix(0.48, 0.33, narrow);
  if (p < 1) return mix(0.27, middle, p);
  if (p > 4) return mix(middle, 0.42, p - 4);
  return middle;
}

export interface ScreenOptions {
  fragmentShader: string;
  uniforms: Record<string, IUniform>;
  defines?: Record<string, string>;
  /** Opaco o con alfa premultiplicado (la Tierra y la Luna, que tapan las estrellas) */
  premultiplied: boolean;
  renderOrder: number;
}

/** Un rectángulo de pantalla con su sombreador. `rect` es izquierda, abajo, derecha y arriba (de -1 a 1) */
export function createScreen({ fragmentShader, uniforms, defines, premultiplied, renderOrder }: ScreenOptions) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(12), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);

  const rect = { value: new Vector4(-1, -1, 1, 1) };
  const material = new ShaderMaterial({
    uniforms: { uRect: rect, ...uniforms },
    ...(defines && { defines }),
    vertexShader: SCREEN_VERTEX,
    fragmentShader,
    side: DoubleSide,
    depthTest: false,
    depthWrite: false,
    transparent: premultiplied,
    blending: premultiplied ? CustomBlending : NoBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  });

  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder;
  return {
    mesh,
    rect: rect.value,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
