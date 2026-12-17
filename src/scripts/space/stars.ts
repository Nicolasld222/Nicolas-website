import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from 'three';
import { seededRandom } from './types';

/**
 * Campo de estrellas infinito.
 *
 * Cada estrella tiene una distancia a la cámara. Al bajar, las cercanas pasan
 * rápido y las lejanas despacio (paralaje), y cuando una sale por arriba vuelve
 * a entrar por abajo en otra posición: así bastan unos miles de puntos para
 * cualquier longitud de página. Si haces scroll rápido, se estiran en estelas.
 */
const vertexShader = /* glsl */ `
attribute vec4 aStar;  // x: posición lateral (-1…1), y: fase vertical (0…1), z: distancia, w: tipo (0 polvo, 1 estrella, 2 estrella brillante)
attribute vec4 aData;  // x: tamaño, y: temperatura de color, z: fase, w: velocidad de parpadeo

uniform float uCameraY;
uniform float uTanHalf;
uniform float uAspect;
uniform float uTime;
uniform float uStreak;      // longitud de la estela en unidades de mundo
uniform float uFocal;       // píxeles por unidad de mundo a distancia 1
uniform float uPixelRatio;
uniform float uTwinkle;

varying vec3 vColor;
varying float vAlpha;
varying float vCore;
varying float vLength;
varying float vSprite;
varying float vSpike;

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

  // Posición vertical relativa a la cámara, envuelta para que el cielo nunca se acabe
  float travel = aStar.y * range - uCameraY;
  float relative = mod(travel, range) - halfHeight;
  float cycle = floor(travel / range);
  float shift = hash(cycle * 17.13 + aData.z * 91.7);
  float x = (fract(aStar.x * 0.5 + 0.5 + shift) * 2.0 - 1.0) * halfWidth;

  vec4 viewPosition = modelViewMatrix * vec4(x, uCameraY + relative, -distanceToCamera, 1.0);
  gl_Position = projectionMatrix * viewPosition;

  float depth = max(-viewPosition.z, 0.5);
  float isDust = 1.0 - step(0.5, aStar.w);
  float isBright = step(1.5, aStar.w);

  float core = aData.x * uPixelRatio * mix(clamp(70.0 / depth, 0.8, 2.3), 1.0, isDust);
  float streak = min(uStreak * uFocal / depth, 150.0 * uPixelRatio);
  float sprite = core * (2.0 + isBright * 6.0) + streak;
  gl_PointSize = sprite;

  float twinkle = 1.0 - uTwinkle * 0.4 * (0.5 + 0.5 * sin(uTime * aData.w + aData.z * 6.2831));
  float far = clamp(1.2 - depth / 760.0, 0.32, 1.0);
  vAlpha = twinkle * far * mix(1.0, 0.4, isDust) / (1.0 + streak / (core * 5.0));
  vColor = starColor(aData.y);
  vCore = core;
  vLength = streak;
  vSprite = sprite;
  vSpike = isBright;
}
`;

const fragmentShader = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vCore;
varying float vLength;
varying float vSprite;
varying float vSpike;

void main() {
  vec2 p = (gl_PointCoord - 0.5) * vSprite;
  float radius = max(vCore * 0.5, 0.5);
  // Cápsula vertical: un punto redondo que se estira con la velocidad
  float dy = max(abs(p.y) - vLength * 0.5, 0.0);
  float d = length(vec2(p.x, dy)) / radius;
  float alpha = exp(-d * d * 1.7) + exp(-d * 1.5) * 0.12;

  // Picos de difracción en las estrellas más brillantes
  if (vSpike > 0.5) {
    vec2 q = p / radius;
    float spikes = exp(-abs(q.y) * 2.4) * exp(-abs(q.x) * 0.42) + exp(-abs(q.x) * 2.4) * exp(-abs(q.y) * 0.42);
    alpha += spikes * 0.4 * (1.0 - clamp(vLength / (vCore * 4.0), 0.0, 1.0));
  }

  // Desvanece los bordes del sprite para que nunca se vea cuadrado
  vec2 edge = abs(gl_PointCoord - 0.5) * 2.0;
  alpha *= 1.0 - smoothstep(0.78, 1.0, max(edge.x, edge.y));

  gl_FragColor = vec4(vColor, alpha * vAlpha);
}
`;

export function createStars(count: number) {
  const random = seededRandom(2026);
  const star = new Float32Array(count * 4);
  const data = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const r = random();
    let distance: number;
    let kind = 1;
    let size: number;
    if (r < 0.07) {
      // Polvo muy cercano: casi invisible quieto, delata la velocidad al moverse
      distance = 2.5 + random() * 10;
      kind = 0;
      size = 0.7 + random() * 0.7;
    } else if (r < 0.3) {
      distance = 12 + random() * 80;
      size = 0.7 + Math.pow(random(), 3) * 1.5;
    } else {
      distance = 92 + Math.pow(random(), 0.75) * 700;
      size = 0.6 + Math.pow(random(), 3.5) * 1.7;
    }
    if (kind === 1 && random() < 0.006) {
      kind = 2;
      size = 1.9 + random() * 1.1;
    }
    star.set([random() * 2 - 1, random(), distance, kind], i * 4);
    data.set([size, random(), random(), 0.5 + random() * 2.3], i * 4);
  }

  const geometry = new BufferGeometry();
  // three.js cuenta los vértices a partir de "position"; las posiciones reales se calculan en el shader
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aStar', new BufferAttribute(star, 4));
  geometry.setAttribute('aData', new BufferAttribute(data, 4));

  const material = new ShaderMaterial({
    uniforms: {
      uCameraY: { value: 0 },
      uTanHalf: { value: 0.52 },
      uAspect: { value: 1 },
      uTime: { value: 0 },
      uStreak: { value: 0 },
      uFocal: { value: 800 },
      uPixelRatio: { value: 1 },
      uTwinkle: { value: 1 },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });

  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 10;

  const uniforms = material.uniforms;
  return {
    object: points,
    /**
     * wrapTanHalf debe ser fijo (el del campo de visión más abierto): si cambiara
     * con el zoom del modo "warp", todas las estrellas saltarían de sitio.
     */
    setView(wrapTanHalf: number, aspect: number, focal: number, pixelRatio: number) {
      uniforms.uTanHalf.value = wrapTanHalf;
      uniforms.uAspect.value = aspect;
      uniforms.uFocal.value = focal;
      uniforms.uPixelRatio.value = pixelRatio;
    },
    update(cameraY: number, time: number, streak: number, twinkle: number) {
      uniforms.uCameraY.value = cameraY;
      uniforms.uTime.value = time;
      uniforms.uStreak.value = streak;
      uniforms.uTwinkle.value = twinkle;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
