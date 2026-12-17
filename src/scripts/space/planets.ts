import {
  AdditiveBlending,
  BackSide,
  Color,
  DoubleSide,
  Group,
  Mesh,
  PlaneGeometry,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Texture,
} from 'three';
import { NOISE_GLSL } from './noise';
import type { Quality } from './quality';
import { presence, screenToWorld, type Frame, type Placement, type SpaceObject } from './types';

/* ───────────────────────── Superficie de los planetas ───────────────────────── */

const surfaceVertex = /* glsl */ `
varying vec3 vObject;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vObject = position;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const surfaceFragment = /* glsl */ `
uniform vec3 uLightDir;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform vec3 uRim;
uniform float uTime;
uniform float uSeed;
varying vec3 vObject;
varying vec3 vNormalW;
varying vec3 vWorld;

${NOISE_GLSL}

void main() {
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 s = normalize(vObject);
  vec3 p = s + uSeed;
  float ndl = dot(n, uLightDir);
  vec3 albedo;
  float cities = 0.0;

#ifdef EARTH
  float continents = fbm(p * 1.8);
  float land = smoothstep(0.03, 0.11, continents);
  vec3 ground = mix(uColorB, uColorC, smoothstep(0.12, 0.42, continents));
  albedo = mix(uColorA, ground, land);
  float clouds = smoothstep(0.02, 0.55, fbm(p * 2.7 + vec3(uTime * 0.004, 0.0, 0.0)));
  albedo = mix(albedo, vec3(0.86, 0.9, 0.96), clouds * 0.75);
  // Ciudades: puntos finos agrupados en regiones, solo sobre tierra firme
  float urban = smoothstep(0.05, 0.55, snoise(p * 6.0));
  cities = urban * smoothstep(0.6, 0.92, snoise(p * 95.0)) * land * (1.0 - clouds);
#elif defined(GAS)
  float turbulence = fbm(p * vec3(1.6, 5.0, 1.6) + vec3(uTime * 0.01, 0.0, 0.0));
  float bands = sin(s.y * 19.0 + turbulence * 3.0) * 0.5 + 0.5;
  float fine = sin(s.y * 63.0 + turbulence * 6.0) * 0.5 + 0.5;
  albedo = mix(uColorA, uColorB, bands);
  albedo = mix(albedo, uColorC, fine * 0.3);
  albedo *= 1.0 - 0.3 * smoothstep(0.7, 1.0, abs(s.y));
#else
  float maria = smoothstep(-0.06, 0.22, fbm(p * 1.4));
  float detail = fbm(p * 7.0);
  albedo = mix(uColorA, uColorB, maria) * (0.8 + detail * 0.35);
  float crater = snoise(p * 10.0);
  albedo *= 1.0 - smoothstep(0.45, 0.7, crater) * 0.22 + smoothstep(0.7, 0.78, crater) * 0.14;
#endif

  float diffuse = smoothstep(-0.08, 0.9, ndl);
  float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float dayside = smoothstep(-0.35, 0.4, ndl);
  vec3 color = albedo * diffuse + uRim * fresnel * dayside;
  // Luces de ciudades: solo en el lado de noche
  color += vec3(1.0, 0.74, 0.42) * cities * (1.0 - smoothstep(-0.3, 0.02, ndl)) * 0.75;
  gl_FragColor = vec4(color, 1.0);
}
`;

interface SurfaceOptions {
  kind: 'EARTH' | 'GAS' | 'ROCK';
  colors: [string, string, string];
  rim: string;
  lightDir: Vector3;
  octaves: number;
  seed: number;
}

function createSurface({ kind, colors, rim, lightDir, octaves, seed }: SurfaceOptions) {
  return new ShaderMaterial({
    defines: { [kind]: '', FBM_OCTAVES: octaves },
    uniforms: {
      uLightDir: { value: lightDir },
      uColorA: { value: new Color(colors[0]) },
      uColorB: { value: new Color(colors[1]) },
      uColorC: { value: new Color(colors[2]) },
      uRim: { value: new Color(rim) },
      uTime: { value: 0 },
      uSeed: { value: seed },
    },
    vertexShader: surfaceVertex,
    fragmentShader: surfaceFragment,
  });
}

/* ───────────────────────── Atmósfera (halo en el borde) ───────────────────────── */

const atmosphereVertex = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const atmosphereFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uScatterColor;
uniform vec3 uLightDir;
uniform float uIntensity;
uniform float uScatter;
uniform float uEdge;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(cameraPosition - vWorld);
  // Se dibuja la cara interior de una esfera algo mayor que el planeta:
  // vale 0 en el borde exterior del halo y crece hacia el planeta.
  float rim = clamp(-dot(n, v), 0.0, 1.0);
  float shell = smoothstep(0.0, uEdge, rim);
  shell *= shell;
  float lit = smoothstep(-0.5, 0.55, dot(n, uLightDir));
  // Dispersión hacia delante: el halo se enciende mirando hacia el Sol a través de él
  float forward = pow(max(dot(-v, uLightDir), 0.0), 9.0);
  vec3 color = uColor * shell * (0.14 + lit) + uScatterColor * forward * shell * uScatter;
  gl_FragColor = vec4(color * uIntensity, 1.0);
}
`;

function createAtmosphere(color: string, scatterColor: string, lightDir: Vector3, edge: number) {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(color) },
      uScatterColor: { value: new Color(scatterColor) },
      uLightDir: { value: lightDir },
      uIntensity: { value: 1 },
      uScatter: { value: 1 },
      uEdge: { value: edge },
    },
    vertexShader: atmosphereVertex,
    fragmentShader: atmosphereFragment,
    side: BackSide,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
}

/* ───────────────────────── Destello del Sol ───────────────────────── */

const sunFragment = /* glsl */ `
uniform float uIntensity;
uniform vec3 uColor;
uniform float uAspect;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  p.x *= uAspect;
  float r = length(p);
  float core = exp(-r * r * 90.0) * 3.0;
  float glow = exp(-r * 3.4) * 0.55;
  float streak = exp(-abs(p.y) * 55.0) * exp(-abs(p.x) * 0.95) * 0.75;
  vec2 edge = abs(vUv - 0.5) * 2.0;
  float fade = (1.0 - smoothstep(0.8, 1.0, edge.y)) * (1.0 - smoothstep(0.82, 1.0, edge.x));
  gl_FragColor = vec4(uColor * (core + glow + streak) * fade * uIntensity, 1.0);
}
`;

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/* ───────────────────────── La Tierra (sección de inicio) ───────────────────────── */

/**
 * Vemos el lado de noche de la Tierra desde abajo, con el Sol asomando por el borde:
 * el amanecer orbital. La atmósfera se enciende al cargar la página.
 */
export function createEarth(quality: Quality): SpaceObject {
  const root = new Group();
  const planetGroup = new Group();
  const lightDir = new Vector3(0, -0.4, -1).normalize();
  const sphere = new SphereGeometry(1, quality.sphereDetail * 2, quality.sphereDetail);

  const surface = createSurface({
    kind: 'EARTH',
    colors: ['#0b2a4f', '#33502f', '#8c7b58'],
    rim: '#3d7fd6',
    lightDir,
    octaves: quality.octaves,
    seed: 3.7,
  });
  const planet = new Mesh(sphere, surface);
  planetGroup.add(planet);

  const atmosphereMaterial = createAtmosphere('#4d97ff', '#ffd6a0', lightDir, 0.3);
  const atmosphere = new Mesh(sphere, atmosphereMaterial);
  atmosphere.scale.setScalar(1.035);
  planetGroup.add(atmosphere);

  const sunMaterial = new ShaderMaterial({
    uniforms: {
      uIntensity: { value: 0 },
      uColor: { value: new Color('#fff0da') },
      uAspect: { value: 3 },
    },
    vertexShader: quadVertex,
    fragmentShader: sunFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const sun = new Mesh(new PlaneGeometry(1, 1), sunMaterial);
  sun.renderOrder = 4;

  root.add(planetGroup, sun);

  const center = new Vector3();
  const origin = new Vector3();
  const direction = new Vector3();
  const offset = new Vector3();
  let anchorY = 0;
  let unitsPerScreen = 46;

  return {
    object: root,
    place(p: Placement) {
      anchorY = p.anchorY;
      unitsPerScreen = p.unitsPerScreen;
      const radius = p.compact ? 125 : 150;
      const distance = p.compact ? 125 : 135;
      const limbNdc = p.compact ? 0.5 : 0.36;

      // 1. Altura del centro para que el borde inferior del planeta quede en limbNdc
      const target = Math.atan(limbNdc * p.tanHalf);
      let lo = 0;
      let hi = radius * 8;
      for (let i = 0; i < 48; i++) {
        const mid = (lo + hi) / 2;
        const edge = Math.atan2(mid, distance) - Math.asin(Math.min(1, radius / Math.hypot(mid, distance)));
        if (edge < target) lo = mid;
        else hi = mid;
      }
      const offsetX = (p.compact ? -0.04 : -0.1) * p.tanHalf * p.aspect * distance;
      center.set(offsetX, p.anchorY + (lo + hi) / 2, -distance);
      planetGroup.position.copy(center);
      planetGroup.scale.setScalar(radius);

      // 2. El Sol se coloca justo detrás del borde, a la derecha
      origin.set(0, p.anchorY, 0);
      const sunNdcX = p.compact ? 0.42 : 0.3;
      const hits = (ndcY: number) => {
        direction.set(sunNdcX * p.tanHalf * p.aspect, ndcY * p.tanHalf, -1).normalize();
        offset.copy(origin).sub(center);
        const b = direction.dot(offset);
        const c = offset.lengthSq() - radius * radius;
        return b * b - c >= 0 && -b > 0;
      };
      let miss = -1;
      let hit = 6;
      for (let i = 0; i < 40; i++) {
        const mid = (miss + hit) / 2;
        if (hits(mid)) hit = mid;
        else miss = mid;
      }
      direction.set(sunNdcX * p.tanHalf * p.aspect, (hit - 0.006) * p.tanHalf, -1).normalize();
      // La luz viene de muy lejos, por detrás del planeta: vemos su lado de noche
      const farSun = origin.clone().addScaledVector(direction, center.distanceTo(origin) + radius * 1.6);
      lightDir.copy(farSun).sub(center).normalize();
      // El destello se dibuja justo detrás del punto donde la vista roza el planeta:
      // así queda medio oculto tras el borde y sale pronto de cuadro al bajar
      const tangentDistance = Math.sqrt(Math.max(center.distanceToSquared(origin) - radius * radius, 1));
      const sunDistance = tangentDistance * 1.12;
      sun.position.copy(origin).addScaledVector(direction, sunDistance);
      const height = sunDistance * p.tanHalf * 0.5;
      sun.scale.set(height * 3, height, 1);
    },
    update(frame: Frame) {
      planet.rotation.y += frame.delta * 0.006;
      surface.uniforms.uTime.value = frame.time;
      // El destello se apaga en cuanto empiezas a bajar, para no competir con el texto
      const visible = presence(frame.camera.position.y, anchorY, unitsPerScreen, 0.2, 0.85);
      sunMaterial.uniforms.uIntensity.value = frame.sunrise * visible;
      atmosphereMaterial.uniforms.uScatter.value = 0.5 + frame.sunrise * 1.9;
      atmosphereMaterial.uniforms.uIntensity.value = 0.55 + frame.sunrise * 0.6;
    },
    dispose() {
      sphere.dispose();
      surface.dispose();
      atmosphereMaterial.dispose();
      sun.geometry.dispose();
      sunMaterial.dispose();
    },
  };
}

/* ───────────────────────── La Luna ───────────────────────── */

export function createMoon(quality: Quality): SpaceObject {
  const lightDir = new Vector3(-0.85, 0.32, 0.42).normalize();
  const sphere = new SphereGeometry(1, quality.sphereDetail, Math.round(quality.sphereDetail / 2));
  const material = createSurface({
    kind: 'ROCK',
    colors: ['#a19d94', '#5c5953', '#000000'],
    rim: '#262a33',
    lightDir,
    octaves: quality.octaves,
    seed: 11.3,
  });
  const moon = new Mesh(sphere, material);
  moon.rotation.set(0.2, 2.1, 0);

  return {
    object: moon,
    place(p: Placement) {
      const distance = p.compact ? 70 : 80;
      const radius = p.compact ? 5.5 : 8.5;
      // En móvil asoma por el borde derecho para no quedar detrás del texto
      const pos = screenToWorld(p, p.compact ? 0.9 : 0.5, p.compact ? 0.52 : 0.1, distance);
      moon.position.set(pos.x, pos.y, pos.z);
      moon.scale.setScalar(radius);
    },
    update(frame: Frame) {
      moon.rotation.y += frame.delta * 0.015;
    },
    dispose() {
      sphere.dispose();
      material.dispose();
    },
  };
}

/* ───────────────────────── Saturno ───────────────────────── */

const ringVertex = /* glsl */ `
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  vLocal = position.xy;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const ringFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform float uInner;
uniform float uOuter;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uLightDir;
uniform vec3 uCenter;
uniform float uRadius;
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  float r = length(vLocal);
  float t = (r - uInner) / (uOuter - uInner);
  float bands = texture2D(uNoise, vec2(t * 1.7, 0.31)).b;
  float grain = texture2D(uNoise, vec2(t * 4.3, 0.77)).r;
  float density = smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.9, 1.0, t));
  density *= 0.3 + 0.7 * smoothstep(0.25, 0.75, bands);
  density *= 1.0 - 0.88 * (smoothstep(0.57, 0.59, t) - smoothstep(0.63, 0.65, t)); // división de Cassini
  density *= 0.7 + 0.4 * grain;
  vec3 color = mix(uColorB, uColorA, grain);

  // Sombra del planeta sobre los anillos
  vec3 toPoint = vWorld - uCenter;
  float along = dot(toPoint, uLightDir);
  float across = length(toPoint - along * uLightDir);
  float shadow = along < 0.0 ? smoothstep(uRadius * 0.94, uRadius * 1.04, across) : 1.0;
  color *= 0.22 + 0.78 * shadow;

  gl_FragColor = vec4(color, density * 0.85);
}
`;

export function createRingedPlanet(quality: Quality, noise: Texture): SpaceObject {
  const lightDir = new Vector3(-0.78, 0.42, 0.46).normalize();
  const group = new Group();
  const sphere = new SphereGeometry(1, quality.sphereDetail, Math.round(quality.sphereDetail / 2));
  const surface = createSurface({
    kind: 'GAS',
    colors: ['#e9d6ae', '#b88d5c', '#f6eddb'],
    rim: '#ffdcaa',
    lightDir,
    octaves: quality.octaves,
    seed: 5.1,
  });
  const planet = new Mesh(sphere, surface);

  const inner = 1.38;
  const outer = 2.4;
  const ringGeometry = new RingGeometry(inner, outer, 180, 1);
  const ringMaterial = new ShaderMaterial({
    uniforms: {
      uNoise: { value: noise },
      uInner: { value: inner },
      uOuter: { value: outer },
      uColorA: { value: new Color('#e8d4ad') },
      uColorB: { value: new Color('#8c7656') },
      uLightDir: { value: lightDir },
      uCenter: { value: new Vector3() },
      uRadius: { value: 1 },
    },
    vertexShader: ringVertex,
    fragmentShader: ringFragment,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const ring = new Mesh(ringGeometry, ringMaterial);
  ring.rotation.x = -Math.PI / 2;

  group.add(planet, ring);
  group.rotation.set(0.4, 0, 0.34);

  return {
    object: group,
    place(p: Placement) {
      // Cerca de la cámara: pasa con más paralaje y no invade las secciones vecinas
      const distance = p.compact ? 95 : 100;
      const radius = p.compact ? 6.5 : 11.3;
      const pos = screenToWorld(p, p.compact ? -0.98 : 0.5, p.compact ? 0.55 : -0.04, distance);
      group.position.set(pos.x, pos.y, pos.z);
      group.scale.setScalar(radius);
      ringMaterial.uniforms.uCenter.value.copy(group.position);
      ringMaterial.uniforms.uRadius.value = radius;
    },
    update(frame: Frame) {
      planet.rotation.y += frame.delta * 0.03;
      surface.uniforms.uTime.value = frame.time;
    },
    dispose() {
      sphere.dispose();
      surface.dispose();
      ringGeometry.dispose();
      ringMaterial.dispose();
    },
  };
}
