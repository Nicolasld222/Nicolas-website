import { BufferAttribute, BufferGeometry, CustomBlending, OneFactor, Points, ShaderMaterial } from 'three';
import { COMMON_GLSL, VEIL_GLSL, type SharedUniforms } from './screen';
import { seededRandom } from './types';

/**
 * Las estrellas del cielo: giran con los mismos ejes que la Vía Láctea para no resbalar sobre ella
 * y abundan cerca del plano de la galaxia. La gravedad del agujero negro las aparta de su sombra.
 * Una sola llamada de dibujo. Las cercanas (el descenso) están más abajo, en createNearStars.
 */
const vertexShader = /* glsl */ `
${VEIL_GLSL}
attribute vec2 aSky;       // longitud y latitud galácticas, en radianes
attribute vec2 aLook;      // brillo y color (0 azul, 1 naranja)
uniform mat3 uSkyAxes;     // los mismos ejes que la Vía Láctea
uniform float uLongitude;
uniform vec4 uHole;        // centro del agujero negro respecto a la cámara y radio de Schwarzschild
uniform float uSize;       // tamaño de las estrellas respecto al de un píxel de pantalla normal
uniform float uGain;
varying vec3 vLight;
varying float vSigma;
varying float vSize;
varying float vVeil;

void main() {
  float l = aSky.x - uLongitude;
  vec3 d = vec3(cos(aSky.y) * cos(l), cos(aSky.y) * sin(l), sin(aSky.y)) * uSkyAxes;

  // La gravedad aparta las estrellas del agujero negro: ninguna se ve dentro de su anillo de Einstein
  float dist = length(uHole.xyz);
  vec3 axis = uHole.xyz / dist;
  float c = dot(d, axis);
  vec3 side = d - c * axis;
  float s = max(length(side), 1e-5);
  float t = atan(s, c);
  float bent = 0.5 * (t + sqrt(t * t + 8.0 * uHole.w / dist));
  d = axis * cos(bent) + side / s * sin(bent);

  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
  vVeil = gl_Position.w > 0.0 ? veil(gl_Position.xy / gl_Position.w) : 0.0;
  float bright = aLook.x;
  vSigma = (bright > 1.8 ? 1.05 : bright > 0.45 ? 0.8 : 0.58) * uSize;
  vSize = ceil(vSigma * 6.0) + 1.0;
  gl_PointSize = vSize;
  vec3 tint = aLook.y < 0.25 ? vec3(0.72, 0.83, 1.05) : aLook.y < 0.75 ? vec3(1.0, 0.98, 0.95) : vec3(1.05, 0.86, 0.66);
  vLight = tint * min(bright, 3.0) * uGain;
}
`;

const fragmentShader = /* glsl */ `
${COMMON_GLSL}
varying vec3 vLight;
varying float vSigma;
varying float vSize;
varying float vVeil;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * vSize;
  gl_FragColor = vec4(develop(vLight * exp(-dot(p, p) / (2.0 * vSigma * vSigma))) * (1.0 - vVeil), 1.0);
}
`;

export function createStars(shared: SharedUniforms, count: number) {
  const random = seededRandom(5);
  const sky = new Float32Array(count * 2);
  const look = new Float32Array(count * 2);
  const rad = Math.PI / 180;

  for (let i = 0; i < count; i++) {
    // Longitud y latitud: más cerca del plano de la galaxia hay más estrellas
    const longitude = 225 + random() * 190;
    let latitude: number;
    do {
      latitude = -35 + random() * 95;
    } while (random() > 0.35 + 0.65 * Math.exp(-((latitude / 14) ** 2)));
    sky[i * 2] = longitude * rad;
    sky[i * 2 + 1] = latitude * rad;
    // Muchísimas débiles y muy pocas brillantes: magnitud aparente y brillo lineal
    const magnitude = 7.2 + Math.log10(Math.max(random(), 1e-4)) / 0.47;
    look[i * 2] = Math.pow(10, -0.4 * (magnitude - 3.2)) * 0.6;
    look[i * 2 + 1] = random();
  }

  const geometry = new BufferGeometry();
  // Sin atributo "position": los vértices se cuentan con el rango de dibujo
  geometry.setAttribute('aSky', new BufferAttribute(sky, 2));
  geometry.setAttribute('aLook', new BufferAttribute(look, 2));
  geometry.setDrawRange(0, count);

  const uniforms = {
    ...shared,
    uSize: { value: 1 },
    uGain: { value: 0.48 },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  });

  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 1;

  return {
    object: points,
    /** `size` mezcla la densidad de píxeles de la pantalla y el factor de móvil */
    setSize(size: number) {
      uniforms.uSize.value = size;
    },
    setGain(gain: number) {
      uniforms.uGain.value = gain;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * La capa cercana: cada estrella tiene su distancia, así que al bajar las próximas pasan rápido y las
 * lejanas despacio (paralaje). Al salir por arriba reaparecen por abajo, y con scroll rápido se
 * estiran en estelas. Se dibujan antes que la Tierra y el agujero negro: nunca quedan delante.
 */
const nearVertex = /* glsl */ `
${VEIL_GLSL}
attribute vec4 aStar;  // posición lateral (-1…1), fase vertical (0…1), distancia y tipo (0 polvo, 1 estrella)
attribute vec4 aData;  // tamaño, temperatura de color y fase
uniform float uCameraY;
uniform float uTanHalf;     // el del campo de visión fijo: fija dónde se reciclan
uniform float uAspect;
uniform float uStreak;      // longitud de la estela en unidades de mundo
uniform float uFocal;       // píxeles por unidad de mundo a distancia 1
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
varying float vCore;
varying float vLength;
varying float vSprite;
varying float vVeil;

float hash(float n) { return fract(sin(n) * 43758.5453123); }

vec3 starColor(float t) {
  vec3 blue = vec3(0.68, 0.79, 1.0);
  vec3 white = vec3(1.0, 0.98, 0.95);
  vec3 yellow = vec3(1.0, 0.87, 0.68);
  vec3 orange = vec3(1.0, 0.69, 0.47);
  if (t < 0.35) return mix(blue, white, t / 0.35);
  if (t < 0.8) return mix(white, yellow, (t - 0.35) / 0.45);
  return mix(yellow, orange, (t - 0.8) / 0.2);
}

void main() {
  float distanceToCamera = aStar.z;
  float halfHeight = distanceToCamera * uTanHalf * 1.25 + 1.5;
  float halfWidth = halfHeight * max(uAspect, 0.5) * 1.05;
  float range = 2.0 * halfHeight;

  // Altura respecto a la cámara, envuelta para que el cielo nunca se acabe
  float travel = aStar.y * range - uCameraY;
  float relative = mod(travel, range) - halfHeight;
  float shift = hash(floor(travel / range) * 17.13 + aData.z * 91.7);
  float x = (fract(aStar.x * 0.5 + 0.5 + shift) * 2.0 - 1.0) * halfWidth;

  vec4 viewPosition = modelViewMatrix * vec4(x, uCameraY + relative, -distanceToCamera, 1.0);
  gl_Position = projectionMatrix * viewPosition;
  vVeil = gl_Position.w > 0.0 ? veil(gl_Position.xy / gl_Position.w) : 0.0;

  float depth = max(-viewPosition.z, 0.5);
  float isDust = 1.0 - step(0.5, aStar.w);
  float core = aData.x * uPixelRatio * mix(clamp(70.0 / depth, 0.8, 2.3), 1.0, isDust);
  float streak = min(uStreak * uFocal / depth, 150.0 * uPixelRatio);
  float sprite = core * 2.0 + streak;
  gl_PointSize = sprite;

  float far = clamp(1.2 - depth / 760.0, 0.32, 1.0);
  vAlpha = far * mix(1.0, 0.4, isDust) / (1.0 + streak / (core * 5.0));
  vColor = starColor(aData.y);
  vCore = core;
  vLength = streak;
  vSprite = sprite;
}
`;

const nearFragment = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vCore;
varying float vLength;
varying float vSprite;
varying float vVeil;

void main() {
  vec2 p = (gl_PointCoord - 0.5) * vSprite;
  float radius = max(vCore * 0.5, 0.5);
  // Cápsula vertical: un punto redondo que se estira con la velocidad
  float dy = max(abs(p.y) - vLength * 0.5, 0.0);
  float d = length(vec2(p.x, dy)) / radius;
  float alpha = exp(-d * d * 1.7) + exp(-d * 1.5) * 0.12;
  // Desvanece los bordes del sprite para que nunca se vea cuadrado
  vec2 edge = abs(gl_PointCoord - 0.5) * 2.0;
  alpha *= 1.0 - smoothstep(0.78, 1.0, max(edge.x, edge.y));
  gl_FragColor = vec4(vColor * alpha * vAlpha * (1.0 - vVeil), 1.0);
}
`;

export function createNearStars(shared: SharedUniforms, count: number) {
  const random = seededRandom(2026);
  const star = new Float32Array(count * 4);
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const r = random();
    let distance: number;
    let kind = 1;
    let size: number;
    if (r < 0.1) {
      // Polvo muy cercano: casi invisible quieto, delata la velocidad al moverse
      distance = 2.5 + random() * 10;
      kind = 0;
      size = 0.7 + random() * 0.7;
    } else if (r < 0.4) {
      distance = 12 + random() * 80;
      size = 0.7 + Math.pow(random(), 3) * 1.5;
    } else {
      distance = 92 + Math.pow(random(), 0.75) * 700;
      size = 0.6 + Math.pow(random(), 3.5) * 1.7;
    }
    star.set([random() * 2 - 1, random(), distance, kind], i * 4);
    data.set([size, random(), random(), 0], i * 4);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('aStar', new BufferAttribute(star, 4));
  geometry.setAttribute('aData', new BufferAttribute(data, 4));
  geometry.setDrawRange(0, count);

  const uniforms = {
    uWeights: shared.uWeights,
    uColumn: shared.uColumn,
    uCompact: shared.uCompact,
    uFoot: shared.uFoot,
    uCameraY: { value: 0 },
    uTanHalf: { value: 0.52 },
    uAspect: { value: 1 },
    uStreak: { value: 0 },
    uFocal: { value: 800 },
    uPixelRatio: { value: 1 },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: nearVertex,
    fragmentShader: nearFragment,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 1;

  return {
    object: points,
    setView(tanHalf: number, aspect: number, focal: number, pixelRatio: number) {
      uniforms.uTanHalf.value = tanHalf;
      uniforms.uAspect.value = aspect;
      uniforms.uFocal.value = focal;
      uniforms.uPixelRatio.value = pixelRatio;
    },
    update(cameraY: number, streak: number) {
      uniforms.uCameraY.value = cameraY;
      uniforms.uStreak.value = streak;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
