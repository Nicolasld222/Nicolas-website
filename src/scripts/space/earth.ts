import { Matrix3, MathUtils, Quaternion, Vector3, Vector4 } from 'three';
import { home } from '../../data/portfolio';
import { EARTH_REGION } from '../../lib/regions';
import { COMMON_GLSL, VEIL_GLSL, createScreen, type SharedUniforms } from './screen';
import type { TextureSlots } from './textures';
import { presence, type Frame, type Placement, type SpaceObject } from './types';

/**
 * La Tierra vista de noche desde 900 km: el borde con sus capas de aire, las luces de las ciudades
 * y el Sol asomando por el horizonte. No hay malla: cada píxel lanza un rayo contra la esfera.
 */
const fragmentShader = /* glsl */ `
${COMMON_GLSL}
${VEIL_GLSL}
varying vec2 vScreen;
uniform sampler2D uLights; // luces de ciudades
uniform sampler2D uMap;    // verde: nubes, azul: tierra firme
uniform vec4 uRegion;      // oeste, norte y 1/ancho, 1/alto de los mapas, en radianes
uniform vec4 uEarth;     // centro de la Tierra respecto a la cámara y radio
uniform mat3 uToGlobe;   // del mundo a los ejes de la Tierra (z = norte)
uniform vec3 uSun;       // dirección del Sol
uniform float uGlare;    // cuánto asoma el Sol (0 a 1)
uniform float uDawn;     // luz del amanecer sobre el aire (0 a 1)
uniform float uFade;
varying vec3 vRay;

const float KM = 6371.0; // radio de la Tierra en kilómetros
// Cuánta luz roja, verde y azul desvía el aire en un rayo rasante a nivel del mar
const vec3 RAYLEIGH = vec3(3.3, 7.6, 18.7);

void main() {
  vec3 d = normalize(vRay);
  float along = dot(uEarth.xyz, d);
  vec3 nearest = d * along - uEarth.xyz;             // punto del rayo más cercano al centro
  float miss = length(nearest);
  float height = (miss / uEarth.w - 1.0) * KM;       // a cuántos km del suelo pasa el rayo
  float disc = 1.0 - smoothstep(-0.5, 0.5, height / fwidth(height));
  float angle = degrees(acos(clamp(dot(d, uSun), -1.0, 1.0)));
  float near = exp(-angle / 11.0) + 0.16 * exp(-angle / 34.0); // el amanecer se concentra junto al Sol

  /* Suelo: de noche, con nubes y ciudades */
  vec3 n = (d * (along - sqrt(max(uEarth.w * uEarth.w - miss * miss, 0.0))) - uEarth.xyz) / uEarth.w;
  vec3 globe = uToGlobe * n;
  vec2 uv = vec2((atan(globe.y, globe.x) - uRegion.x) * uRegion.z, (uRegion.y - asin(clamp(globe.z, -1.0, 1.0))) * uRegion.w);
  vec2 inside = smoothstep(0.0, 0.04, uv) * smoothstep(0.0, 0.04, 1.0 - uv); // fuera del mapa, mar abierto
  vec3 map = texture2D(uMap, uv).rgb * inside.x * inside.y;
  float city = texture2D(uLights, uv).r * inside.x * inside.y;
  float clouds = map.g * 0.5;
  vec3 ground = mix(mix(vec3(0.0003, 0.0009, 0.0030), vec3(0.0070, 0.0123, 0.0296), map.b), vec3(0.0242, 0.0382, 0.0723), clouds * 0.75);
  ground += mix(vec3(1.0, 0.58, 0.22), vec3(1.0, 0.86, 0.62), smoothstep(0.45, 1.0, city))
    * city * sqrt(city) * 2.6 * (1.0 - clouds * 0.75);
  float dawn = smoothstep(-0.34, 0.02, dot(n, uSun)) * uDawn;
  ground += dawn * dawn * (vec3(0.05, 0.05, 0.07) + clouds * 0.5) * vec3(0.85, 0.50, 0.42);
  // Aire entre la cámara y el suelo: cuanto más rasante la vista, más azul
  float haze = pow(1.0 - clamp(-dot(n, d), 0.0, 1.0), 5.0);
  ground = ground * (1.0 - 0.75 * haze) + vec3(0.0123, 0.0785, 0.342) * haze * (0.06 + 1.2 * near * uDawn);

  /* Borde: capas de aire vistas de canto. El rojo se queda abajo y el azul llega más alto */
  float h = max(height, 0.0);
  float s = dot(nearest / miss, uSun);
  float shadow = s > 0.0 ? 0.0 : KM * (1.0 / sqrt(max(1.0 - s * s, 1e-4)) - 1.0); // altura de la sombra de la Tierra
  float lit = smoothstep(shadow * 0.3 - 8.0, shadow * 1.15 + 16.0, h) * exp(-shadow * 0.02);
  vec3 depth = RAYLEIGH * exp(-h / SCALE_KM);
  vec3 air = depth * exp(-depth) * vec3(1.18, 0.98, 0.92) * (0.10 + 1.5 * near) * lit * AIR;
  air += vec3(0.020, 0.170, 0.790) * exp(-h / HIGH_KM) * (0.02 + near) * HIGH_AIR; // aire alto: azul profundo, también lejos del Sol
  air *= uDawn;
  float line = (h - 95.0) / 7.0;
  float wide = (h - 80.0) / 22.0;
  air += vec3(0.584, 0.672, 0.352) * (0.026 * exp(-line * line) + 0.005 * exp(-wide * wide)); // línea verdosa a 95 km

  /* Sol: disco, resplandor y velo de la óptica */
  float core = angle / 0.42;
  vec3 sun = vec3(1.0, 0.86, 0.66) * (exp(-core * core) * 14.0 * (1.0 - disc) + (1.5 * exp(-angle / 1.1) + 0.1 * exp(-angle / 3.2)) * (1.0 - 0.45 * disc)) * uGlare;

  vec3 light = mix(air, ground, disc) + sun;
  float cover = max(disc, clamp(1.0 - exp(-dot(depth, vec3(0.33)) * 0.5), 0.0, 1.0)); // el aire bajo también tapa las estrellas
  float v = veil(vScreen);
  gl_FragColor = vec4(develop(light) * (1.0 - v) + VOID * v * cover + dither(), cover) * uFade;
}
`;

const RAD = Math.PI / 180;
/** Radio de la Tierra en unidades de mundo y en kilómetros */
const RADIUS = 150;
const EARTH_KM = 6371;
/** Altitud de la cámara sobre la Tierra, en kilómetros */
const ALTITUDE_KM = 900;
/** La cámara queda estos grados al norte del lugar de la portada, mirando al sur */
const NORTH_OFFSET = 13;
/** Segundos que dura el amanecer de entrada */
export const SUNRISE_SECONDS = 2.4;

/** Dónde queda el borde de la Tierra en el centro de la pantalla (y) y el Sol sobre él (x), en reposo */
function layout(aspect: number) {
  if (aspect < 0.85) return { limb: 0.42, sunX: 0.46 };
  if (aspect > 2.1) return { limb: 0.28, sunX: 0.34 };
  return { limb: 0.36, sunX: 0.34 };
}

const smoothstep = (a: number, b: number, v: number) => {
  const t = MathUtils.clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

export function createEarth(textures: TextureSlots, shared: SharedUniforms): SpaceObject {
  const earth = new Vector4(0, 0, 0, RADIUS);
  const toGlobe = new Matrix3();
  const sun = new Vector3();
  const region = new Vector4(
    EARTH_REGION.west * RAD,
    EARTH_REGION.north * RAD,
    1 / ((EARTH_REGION.east - EARTH_REGION.west) * RAD),
    1 / ((EARTH_REGION.north - EARTH_REGION.south) * RAD),
  );
  const uniforms = {
    ...shared,
    uLights: textures.lights,
    uMap: textures.earth,
    uRegion: { value: region },
    uEarth: { value: earth },
    uToGlobe: { value: toGlobe },
    uSun: { value: sun },
    uGlare: { value: 0 },
    uDawn: { value: 0 },
    uFade: { value: 1 },
  };
  const screen = createScreen({
    fragmentShader,
    uniforms,
    defines: { SCALE_KM: '9.0', AIR: '2.2', HIGH_AIR: '2.4', HIGH_KM: '20.0' },
    premultiplied: true,
    renderOrder: 2,
  });

  // Centro de la Tierra en el mundo, datos de la sección y giro del Sol sobre el borde (cámara en reposo)
  const center = new Vector3();
  let tanHalf = 0.52;
  let anchorY = 0;
  let unitsPerScreen = 1;
  let turn = 0;

  // Vectores de trabajo para no crear objetos en cada fotograma
  const relative = new Vector3();
  const view = new Vector3();
  const down = new Vector3();
  const side = new Vector3();
  const axis = new Vector3();
  const inverse = new Vector3();
  const rotation = new Quaternion();

  /** Dirección que se aparta `angle` del centro de la Tierra, sobre el borde, `around` radianes desde «abajo» en pantalla */
  const onLimb = (from: Vector3, angle: number, around: number, out: Vector3) => {
    axis.copy(from).normalize();
    down.set(0, -1, 0).addScaledVector(axis, axis.y);
    down.normalize();
    side.crossVectors(axis, down);
    return out
      .copy(axis)
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(down, Math.cos(around) * Math.sin(angle))
      .addScaledVector(side, Math.sin(around) * Math.sin(angle));
  };

  return {
    object: screen.mesh,

    place(p: Placement) {
      const { limb, sunX } = layout(p.aspect);
      const distance = RADIUS * (1 + ALTITUDE_KM / EARTH_KM);
      const angular = Math.asin(RADIUS / distance);
      const tilt = Math.atan(limb * p.tanHalf) + angular;
      const rest = new Vector3(0, distance * Math.sin(tilt), -distance * Math.cos(tilt));
      center.set(0, p.anchorY + rest.y, rest.z);
      tanHalf = p.tanHalf;
      anchorY = p.anchorY;
      unitsPerScreen = p.unitsPerScreen;

      // Ejes de la Tierra: vertical del lugar, rumbo sur y este, en coordenadas del mundo
      const up = rest.clone().multiplyScalar(-1).normalize();
      const forward = new Vector3(0, -Math.cos(tilt), -Math.sin(tilt));
      const right = new Vector3(1, 0, 0);
      const lat = (home.lat + NORTH_OFFSET) * RAD;
      const lon = home.lon * RAD;
      const upE = new Vector3(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat));
      const eastE = new Vector3(-Math.sin(lon), Math.cos(lon), 0);
      const northE = new Vector3().crossVectors(upE, eastE);
      const forwardE = northE.multiplyScalar(Math.cos(Math.PI)).addScaledVector(eastE, Math.sin(Math.PI));
      const rightE = new Vector3().crossVectors(upE, forwardE);
      // Matriz del mundo a la Tierra (por columnas): cada eje del mundo va a su eje de la Tierra
      const m = toGlobe.elements;
      for (let c = 0; c < 3; c++) {
        for (let r = 0; r < 3; r++) {
          m[c * 3 + r] =
            rightE.getComponent(r) * right.getComponent(c) +
            forwardE.getComponent(r) * forward.getComponent(c) +
            upE.getComponent(r) * up.getComponent(c);
        }
      }

      // El Sol sale por el borde, a sunX de pantalla: se busca el giro que lo deja ahí
      const sign = Math.sign(onLimb(rest, angular, 0.1, inverse).x) || 1;
      let low = 0;
      let high = 1.2;
      for (let i = 0; i < 40; i++) {
        const mid = (low + high) / 2;
        onLimb(rest, angular, mid * sign, inverse);
        if (inverse.x / -inverse.z / (p.aspect * p.tanHalf) < sunX) low = mid;
        else high = mid;
      }
      turn = low * sign;
    },

    update({ camera, reducedMotion, sunrise }: Frame) {
      relative.copy(center).sub(camera.position);
      earth.set(relative.x, relative.y, relative.z, RADIUS);
      const distance = relative.length();

      // Presencia: en movimiento normal se funde ya fuera de pantalla; con menos recorrido, antes
      const fade = reducedMotion
        ? presence(camera.position.y, anchorY, unitsPerScreen, 0.35, 0.9)
        : presence(camera.position.y, anchorY, unitsPerScreen, 1, 1.3);
      uniforms.uFade.value = fade;

      // Altura del borde en pantalla (-1…1), para dibujar solo el trozo que ocupa
      view.copy(relative).applyQuaternion(rotation.copy(camera.quaternion).invert());
      const angular = Math.asin(Math.min(1, RADIUS / distance));
      const limbY = Math.tan(Math.atan2(view.y, -view.z) - angular) / tanHalf;
      screen.rect.set(-1, Math.max(-1, limbY - 0.55), 1, 1);
      screen.mesh.visible = fade > 0.002 && limbY - 0.55 < 1;

      // Amanecer: el aire se enciende primero y el Sol sube desde detrás del borde entre 0,6 s y el final
      const p = sunrise;
      uniforms.uDawn.value = MathUtils.lerp(0.3, 1, easeOut(p));
      const rise = easeOut(MathUtils.clamp((p - 0.6 / SUNRISE_SECONDS) / (1 - 0.6 / SUNRISE_SECONDS), 0, 1));
      // Al bajar por la página el Sol se esconde de nuevo detrás de la Tierra
      const away = Math.abs(camera.position.y - anchorY) / Math.max(unitsPerScreen, 1e-3);
      const elevation = MathUtils.lerp(-0.45, 0.3, rise) - 0.75 * smoothstep(0, 0.6, away);
      uniforms.uGlare.value = smoothstep(-0.45, 0.25, elevation);
      onLimb(relative, angular + elevation * RAD, turn, sun);
    },

    dispose: screen.dispose,
  };
}
