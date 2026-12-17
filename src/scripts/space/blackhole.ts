import { MathUtils, Quaternion, Vector3, Vector4, type Texture } from 'three';
import { B_CRIT, createGeodesics } from './geodesics';
import { COMMON_GLSL, VEIL_GLSL, createScreen, type SharedUniforms } from './screen';
import { presence, type Frame, type Placement, type SpaceObject } from './types';

/**
 * Sagitario A*, el final del descenso. Cada píxel sigue el rayo de luz hacia atrás hasta el disco
 * de gas (por delante y, curvado por la gravedad, por detrás), el anillo de fotones o la sombra.
 * El disco solo gira cuando haces scroll: el gas real tarda unos 33 minutos en dar una vuelta.
 */
const fragmentShader = /* glsl */ `
${COMMON_GLSL}
${VEIL_GLSL}
varying vec2 vScreen;
uniform vec4 uHole;            // centro respecto a la cámara y radio de Schwarzschild
uniform vec3 uAxis;            // eje de giro del disco
uniform vec3 uReference;       // dirección de ángulo cero dentro del disco
uniform sampler2D uGeodesics;  // trayectorias de la luz ya calculadas (geodesics.ts)
uniform sampler2D uNoise;
uniform float uTurn;           // cuánto ha girado el gas: solo avanza con el scroll
uniform float uOuter;          // borde exterior del disco, en radios de Schwarzschild
uniform float uBrightness;
uniform float uFade;
varying vec3 vRay;

const float TAU = 6.28318531;
const float DOPPLER = 1.5; // fuerza del efecto Doppler: derecha blanca, izquierda de un naranja oscuro
const float GRAIN = 5.0; // el gas es más fino en el radio que en el giro: finas líneas concéntricas
const float B_CRIT = 2.59807621; // por debajo, la luz cae: el borde de la sombra

float inverseRadius(float b, float phi) {
  float x = b < B_CRIT ? -sqrt(max(1.0 - b / B_CRIT, 0.0)) : sqrt((b - B_CRIT) / (B_MAX - B_CRIT));
  vec2 uv = vec2(x * 0.5 + 0.5, phi / PHI_MAX) * ((TABLE_SIZE - 1.0) / TABLE_SIZE) + 0.5 / TABLE_SIZE;
  return texture2D(uGeodesics, uv).r;
}

/** Calor que irradia el gas a cada distancia (disco de Page y Thorne; máximo 1). r en medios radios de Schwarzschild */
float heat(float r) {
  float s = sqrt(r);
  float l = log((s + 1.7320508) * 0.7174389 / ((s - 1.7320508) * 4.1815406));
  return max((s - 2.4494897 + 0.8660254 * l) / ((r - 3.0) * r * r * s) * HEAT_SCALE, 0.0);
}

/** Color de un cuerpo caliente. t en cientos de kelvin, hasta 66 */
vec3 blackbody(float t) {
  t = clamp(t, 10.5, 66.0);
  return pow(clamp(vec3(1.0, 0.39008 * log(t) - 0.63184, 0.54322 * log(t - 10.0) - 1.19624), 0.0, 1.0), vec3(2.2));
}

/**
 * Luz del disco en el punto p (en radios de Schwarzschild, ejes del disco).
 * dx y dy son cuánto cambia p entre píxeles: con ellas se elige el nivel de detalle del gas.
 */
vec4 disk(vec2 p, vec2 dx, vec2 dy, float b, float spin) {
  float radius = length(p);
  float r = radius * 2.0;
  vec2 dr = vec2(dot(p, dx), dot(p, dy)) / radius;
  float soft = min(length(dr) * 2.0, 1.5);
  float edge = smoothstep(6.0 - soft, 6.5 + soft, r) * (1.0 - smoothstep(uOuter, uOuter * 2.0, r));
  if (edge <= 0.0) return vec4(0.0);
  r = max(r, 6.05);

  // Gas: arcos finos estirados por el giro. Dos capas se relevan para que el dibujo no se enrolle sin fin
  float angle = atan(p.y, p.x) / TAU;
  vec2 da = vec2(p.x * dx.y - p.y * dx.x, p.x * dy.y - p.y * dy.x) / (radius * radius * TAU);
  float speed = pow(3.0 / radius, 1.5); // más rápido cuanto más cerca
  float gas = 0.0;
  for (int i = 0; i < 2; i++) {
    float phase = fract(uTurn + float(i) * 0.5);
    float turn = speed * (phase - 0.5);
    vec2 dTurn = -1.5 * turn / radius * dr;
    vec2 uv = vec2(angle + turn + float(i) * 0.37, r * 0.1083 * GRAIN + float(i) * 0.41) * 3.0;
    vec2 gx = vec2(da.x + dTurn.x, dr.x * 0.2166 * GRAIN) * 3.0;
    vec2 gy = vec2(da.y + dTurn.y, dr.y * 0.2166 * GRAIN) * 3.0;
    gas += (1.0 - abs(phase * 2.0 - 1.0)) * textureGrad(uNoise, uv, gx, gy).b;
  }
  float texture_ = 0.3 + 2.1 * gas * gas;

  // Corrimiento al rojo: gravedad y giro. El lado que se acerca brilla más y es más blanco
  float orbit = sqrt(0.5 / (radius * radius * radius));
  float shift = pow(sqrt(1.0 - 1.5 / radius) / (1.0 + orbit * b * spin), DOPPLER);
  float h = heat(r);
  vec3 color = blackbody(KELVIN * 0.01 * sqrt(sqrt(h)) * shift);
  float light = pow(h, 0.8) * shift * shift * texture_ * uBrightness;
  float opacity = clamp((0.35 + 0.75 * texture_) * smoothstep(0.0, 0.25, sqrt(h)), 0.0, 0.97);
  return vec4(color * light, opacity) * edge;
}

void main() {
  vec3 d = normalize(vRay);
  float dist = length(uHole.xyz);
  vec3 e1 = -uHole.xyz / dist;                     // del agujero a la cámara
  float r0 = dist / uHole.w;
  float c = -dot(d, e1);
  vec3 side = d + c * e1;
  float s = max(length(side), 1e-5);
  vec3 e2 = side / s;                              // hacia dónde se aparta el rayo
  float psi = atan(s, c);
  float b = r0 * s / sqrt(1.0 - 1.0 / r0);

  // El rayo cruza el plano del disco dos veces: por delante y, curvado, por detrás
  float phi = atan(-dot(e1, uAxis), dot(e2, uAxis));
  if (phi < 0.0) phi += 0.5 * TAU;
  vec3 hit = cos(phi) * e1 + sin(phi) * e2;
  vec3 across = cross(uAxis, uReference);
  vec2 flat_ = vec2(dot(hit, uReference), dot(hit, across));
  float bounded = min(b, B_MAX * 0.99);
  float u1 = inverseRadius(bounded, phi + psi);
  float u2 = inverseRadius(bounded, phi + psi + 0.5 * TAU);
  vec2 p1 = flat_ / clamp(u1, 0.04, 2.0);
  vec2 p2 = -flat_ / clamp(u2, 0.04, 2.0);
  vec2 p1x = dFdx(p1), p1y = dFdy(p1), p2x = dFdx(p2), p2y = dFdy(p2);
  float pixel = fwidth(b);
  float spin = dot(cross(e1, e2), uAxis) * SPIN;

  float shadow = 1.0 - smoothstep(-0.5, 0.5, (b - B_CRIT) / pixel);
  vec4 front = u1 < 1.0 ? disk(p1, p1x, p1y, b, spin) : vec4(0.0);
  vec4 back = u2 < 1.0 ? disk(p2, p2x, p2y, b, spin) : vec4(0.0);

  // Anillo de fotones: luz que dio una vuelta o más antes de escapar
  float width = max(0.008, pixel * mix(0.55, 0.9, clamp(0.5 - 0.5 * spin, 0.0, 1.0))); // más fino en el lado que se aleja
  float ringShift = 1.0 / (1.0 + 0.32 * spin);
  float ring = exp(-pow((b - B_CRIT - width) / width, 2.0)) * 0.012 / width;
  vec3 light = back.rgb + vec3(1.0, 0.72, 0.44) * ring * pow(ringShift, 3.5) * RING;
  float cover = 1.0 - (1.0 - shadow) * (1.0 - back.a);
  light = front.rgb + light * (1.0 - front.a);
  cover = 1.0 - (1.0 - cover) * (1.0 - front.a);

  // Resplandor de la óptica alrededor del gas, más fuerte en el lado brillante
  float glow = exp(-abs(b - 3.3) * 0.9) * (1.0 - 0.75 * spin) * smoothstep(1.6, 3.2, b);
  light += vec3(1.0, 0.62, 0.34) * glow * GLOW;

  float v = veil(vScreen);
  gl_FragColor = vec4(develop(light) * (1.0 - v) + VOID * v * cover + dither(), cover) * uFade;
}
`;

/** Centro de la sombra en pantalla (de -1 a 1) con la página abajo del todo; el cielo lo comparte */
export const HOLE_CENTER = {
  desktop: { x: 0.47, y: -0.17 },
  compact: { x: 0, y: -0.5 },
};

/** Tamaño de la tabla de trayectorias y alcance de los rayos que guarda */
const TABLE_SIZE = 256;
const B_MAX = 16;
const PHI_MAX = 2.25 * Math.PI;
/** Temperatura del borde interior del disco (K), inclinación del disco y giro sobre el eje de la vista */
const KELVIN = 3500;
const ELEVATION = 5 * (Math.PI / 180);
const ROLL = 12 * (Math.PI / 180);
/** Giro del gas en reposo y por cada pantalla de scroll (el borde interior da una vuelta cada tres) */
const REST_TURN = 0.2;
const TURN_PER_SCREEN = 1 / 3;
/** Hasta dónde llega luz visible, en radios de Schwarzschild, y margen para el rectángulo que se dibuja (el rayo se curva) */
const REACH = 7.2 * 1.3;

/** Inversa del máximo del flujo de calor del disco (Page y Thorne): lo normaliza a 1 */
function heatScale() {
  let max = 0;
  for (let r = 6; r < 30; r += 0.01) {
    const s = Math.sqrt(r);
    const l = Math.log(((s + 1.7320508) * 0.7174389) / ((s - 1.7320508) * 4.1815406));
    max = Math.max(max, (s - 2.4494897 + 0.8660254 * l) / ((r - 3) * r * r * s));
  }
  return 1 / max;
}

/** Los números de los #define deben llevar punto decimal para que GLSL los tome como float */
const glslFloat = (value: number) => value.toFixed(8);

export function createBlackHole(noise: Texture, shared: SharedUniforms): SpaceObject {
  const geodesics = createGeodesics(TABLE_SIZE, B_MAX, PHI_MAX);
  // El agujero usa su propio centro y radio; el cielo recibe el radio atenuado con la presencia (uHole compartido)
  const hole = new Vector4(0, -4000, -100, 1);
  const axis = new Vector3(0, 1, 0);
  const reference = new Vector3(1, 0, 0);
  const uniforms = {
    uWeights: shared.uWeights,
    uColumn: shared.uColumn,
    uCompact: shared.uCompact,
    uFoot: shared.uFoot,
    uShift: shared.uShift,
    uHole: { value: hole },
    uAxis: { value: axis },
    uReference: { value: reference },
    uGeodesics: { value: geodesics },
    uNoise: { value: noise },
    uTurn: { value: REST_TURN },
    uOuter: { value: 6.5 },
    uBrightness: { value: 1.5 },
    uFade: { value: 1 },
  };
  const screen = createScreen({
    fragmentShader,
    uniforms,
    defines: {
      B_MAX: glslFloat(B_MAX),
      PHI_MAX: glslFloat(PHI_MAX),
      TABLE_SIZE: glslFloat(TABLE_SIZE),
      HEAT_SCALE: glslFloat(heatScale()),
      KELVIN: glslFloat(KELVIN),
      SPIN: glslFloat(-1),
      RING: glslFloat(0.45),
      GLOW: glslFloat(0.012),
    },
    premultiplied: true,
    renderOrder: 3,
  });

  // Datos de la sección y posición del agujero en el mundo
  const center = new Vector3();
  let schwarzschild = 1;
  let tanHalf = 0.52;
  let aspect = 1;
  let anchorY = 0;
  let restY = 0;
  let unitsPerScreen = 1;

  const relative = new Vector3();
  const view = new Vector3();
  const rotation = new Quaternion();

  return {
    object: screen.mesh,

    place(p: Placement) {
      const centre = p.compact ? HOLE_CENTER.compact : HOLE_CENTER.desktop;
      // Radio de la sombra en pantalla: la mitad de la altura como unidad
      const shadow = p.compact ? 0.195 : Math.min(0.4, 0.25 * p.aspect);
      // A esta distancia el agujero se mueve en pantalla igual que el texto
      const distance = p.unitsPerScreen / 2 / p.tanHalf;
      const direction = new Vector3(centre.x * p.aspect * p.tanHalf, centre.y * p.tanHalf, -1).normalize();
      const position = direction.clone().multiplyScalar(distance);
      center.set(position.x, p.anchorY + position.y, position.z);
      schwarzschild = (shadow * p.tanHalf * distance) / B_CRIT;
      tanHalf = p.tanHalf;
      aspect = p.aspect;
      anchorY = p.anchorY;
      restY = centre.y;
      unitsPerScreen = p.unitsPerScreen;

      // El eje del disco se calcula con la cámara en reposo y ya no cambia: así el disco se va
      // cerrando de verdad mientras bajas hasta él. Casi de canto, con el ala izquierda más baja.
      const toCamera = direction.clone().multiplyScalar(-1);
      const up = new Vector3(0, 1, 0).addScaledVector(toCamera, -toCamera.y).normalize();
      const right = new Vector3().crossVectors(up, toCamera);
      const tilted = up.multiplyScalar(Math.cos(ROLL)).addScaledVector(right, -Math.sin(ROLL));
      axis.copy(tilted.multiplyScalar(Math.cos(ELEVATION)).addScaledVector(toCamera, Math.sin(ELEVATION))).normalize();
      reference.crossVectors(axis, new Vector3(0.3, 0.1, 1)).normalize();
    },

    update({ camera, reducedMotion }: Frame) {
      relative.copy(center).sub(camera.position);
      const distance = relative.length();
      hole.set(relative.x, relative.y, relative.z, schwarzschild);

      // En movimiento normal se funde ya fuera de pantalla; con menos recorrido, antes
      const fade = reducedMotion
        ? presence(camera.position.y, anchorY, unitsPerScreen, 0.35, 0.9)
        : presence(camera.position.y, anchorY, unitsPerScreen, 1, 1.3);
      uniforms.uFade.value = fade;
      // La lente del cielo se apaga con el agujero para no deformarlo cuando no se ve
      shared.uHole.value.set(relative.x, relative.y, relative.z, schwarzschild * fade);

      // El gas solo gira con el scroll (fijo con movimiento reducido)
      const screensLeft = (camera.position.y - anchorY) / Math.max(unitsPerScreen, 1e-3);
      uniforms.uTurn.value = reducedMotion ? REST_TURN : REST_TURN - screensLeft * TURN_PER_SCREEN;

      // Rectángulo de pantalla que ocupa: la luz visible llega a REACH radios de Schwarzschild.
      // Se mide en ángulos y se proyecta, porque en pantallas muy anchas la tangente estira el halo
      view.copy(relative).applyQuaternion(rotation.copy(camera.quaternion).invert());
      const onScreen = view.z < -0.01;
      shared.uShift.value = onScreen ? view.y / -view.z / tanHalf - restY : 0;
      const alpha = Math.min(REACH * schwarzschild / distance, 0.6);
      const edge = (angle: number, half: number) =>
        angle >= 1.5 ? 2 : angle <= -1.5 ? -2 : Math.tan(angle) / half;
      const azimuth = Math.atan2(view.x, -view.z);
      const elevation = Math.atan2(view.y, -view.z);
      const left = edge(azimuth - alpha, tanHalf * aspect);
      const right = edge(azimuth + alpha, tanHalf * aspect);
      const bottom = edge(elevation - alpha, tanHalf);
      const top = edge(elevation + alpha, tanHalf);
      screen.rect.set(MathUtils.clamp(left, -1, 1), MathUtils.clamp(bottom, -1, 1), MathUtils.clamp(right, -1, 1), MathUtils.clamp(top, -1, 1));
      screen.mesh.visible = fade > 0.002 && onScreen && right > -1 && left < 1 && top > -1 && bottom < 1;
    },

    dispose() {
      geodesics.dispose();
      screen.dispose();
    },
  };
}
