import {
  AdditiveBlending,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Texture,
} from 'three';
import { screenToWorld, type Frame, type Placement, type SpaceObject } from './types';

/**
 * Sagitario A*, el final del descenso: sombra negra, anillo de fotones,
 * disco de acreción que gira (más rápido cuanto más cerca) y la imagen
 * del disco trasero curvada por la gravedad alrededor de la sombra.
 */
const localVertex = /* glsl */ `
varying vec2 vLocal;
void main() {
  vLocal = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const diskFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
uniform float uInner;
uniform float uOuter;
uniform float uIntensity;
varying vec2 vLocal;
void main() {
  float r = length(vLocal);
  float t = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);
  float angle = atan(vLocal.y, vLocal.x) / 6.28318530718 + 0.5;
  // Rotación kepleriana: el gas interior gira mucho más rápido
  float spin = uTime * 0.05 / pow(max(r / uInner, 1.0), 1.5);
  // Ruido estirado a lo largo del ángulo: arcos finos de gas
  float arcs = texture2D(uNoise, vec2(angle * 5.0 + spin, t * 5.5)).b;
  float clumps = texture2D(uNoise, vec2(angle * 2.0 + spin * 0.7, t * 1.6 + 0.3)).r;
  float profile = smoothstep(0.0, 0.03, t) * (1.0 - smoothstep(0.35, 1.0, t)) * (0.4 + 0.6 * exp(-t * 2.5));
  float density = profile * (0.3 + 0.95 * smoothstep(0.35, 0.85, arcs)) * (0.55 + 0.6 * clumps);
  float heat = 1.0 - t;
  vec3 color = mix(vec3(0.5, 0.1, 0.03), vec3(1.0, 0.52, 0.16), smoothstep(0.2, 0.7, heat));
  color = mix(color, vec3(1.0, 0.88, 0.7), smoothstep(0.86, 1.0, heat));
  // Efecto Doppler: el lado que se acerca brilla más
  float doppler = 1.0 + 0.6 * (-vLocal.x / max(r, 0.001));
  // El borde interior, el más caliente, brilla mucho más: es la banda que cruza por delante de la sombra
  gl_FragColor = vec4(color * density * doppler * uIntensity * (0.7 + 1.3 * heat), 1.0);
}
`;

const lensFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
uniform float uRadius;
uniform float uIntensity;
varying vec2 vLocal;
void main() {
  vec2 p = vLocal / uRadius;
  float r = length(p);
  float angle = atan(p.y, p.x) / 6.28318530718 + 0.5;
  // Anillo de fotones: fino y muy brillante, pegado a la sombra
  float photon = exp(-pow((r - 1.035) * 26.0, 2.0)) * 1.5;
  // Disco trasero curvado por la gravedad: un arco ancho por arriba y uno fino por abajo
  float dirY = p.y / max(r, 0.001);
  float upper = smoothstep(-0.15, 0.9, dirY);
  float lower = smoothstep(-0.15, 0.9, -dirY);
  float arcTop = smoothstep(1.03, 1.09, r) * (1.0 - smoothstep(1.14, 1.5, r)) * upper;
  float arcBottom = smoothstep(1.03, 1.06, r) * (1.0 - smoothstep(1.08, 1.2, r)) * lower * 0.45;
  float swirl = texture2D(uNoise, vec2(angle * 4.0 + uTime * 0.03, r * 0.8)).r;
  float lensed = (arcTop + arcBottom) * (0.5 + 0.7 * swirl);
  float doppler = 1.0 + 0.45 * (-p.x / max(r, 0.001));
  vec3 color = vec3(1.0, 0.86, 0.64) * photon + vec3(1.0, 0.6, 0.26) * lensed * doppler * 1.25;
  float fade = 1.0 - smoothstep(1.8, 2.4, r);
  gl_FragColor = vec4(color * fade * uIntensity, 1.0);
}
`;

const glowFragment = /* glsl */ `
uniform float uIntensity;
varying vec2 vLocal;
void main() {
  float r = length(vLocal) * 2.0;
  float glow = exp(-r * 3.2) * (1.0 - smoothstep(0.7, 1.0, r));
  gl_FragColor = vec4(vec3(1.0, 0.5, 0.18) * glow * uIntensity, 1.0);
}
`;

export function createBlackHole(noise: Texture): SpaceObject {
  const group = new Group();
  const inner = 1.6;
  const outer = 4.6;

  const glowMaterial = new ShaderMaterial({
    uniforms: { uIntensity: { value: 0.32 } },
    vertexShader: localVertex,
    fragmentShader: glowFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const glow = new Mesh(new PlaneGeometry(1, 1), glowMaterial);
  glow.scale.setScalar(15);
  glow.position.z = -2;
  glow.renderOrder = 2;

  const lensMaterial = new ShaderMaterial({
    uniforms: { uNoise: { value: noise }, uTime: { value: 0 }, uRadius: { value: 1 }, uIntensity: { value: 1 } },
    vertexShader: localVertex,
    fragmentShader: lensFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const lens = new Mesh(new PlaneGeometry(5.2, 5.2), lensMaterial);
  lens.renderOrder = 3;

  const horizon = new Mesh(new SphereGeometry(1, 48, 32), new MeshBasicMaterial({ color: 0x000000 }));

  const diskMaterial = new ShaderMaterial({
    uniforms: {
      uNoise: { value: noise },
      uTime: { value: 0 },
      uInner: { value: inner },
      uOuter: { value: outer },
      uIntensity: { value: 1.25 },
    },
    vertexShader: localVertex,
    fragmentShader: diskFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  const disk = new Mesh(new RingGeometry(inner, outer, 220, 1), diskMaterial);
  disk.renderOrder = 4;

  group.add(glow, lens, horizon, disk);
  const viewer = new Vector3();

  return {
    object: group,
    place(p: Placement) {
      const distance = 64;
      const radius = p.compact ? 3.1 : 4.4;
      const ndcY = p.compact ? -0.6 : -0.62;
      const pos = screenToWorld(p, 0, ndcY, distance);
      group.position.set(pos.x, pos.y, pos.z);
      group.scale.setScalar(radius);
      // La cámara lo ve desde arriba; se inclina el disco para verlo casi de canto (~14°)
      const viewDown = Math.atan(-ndcY * p.tanHalf);
      disk.rotation.set(-Math.PI / 2 - (viewDown - 0.24), 0, -0.08);
      // El anillo de luz y el resplandor miran a la cámara para abrazar bien la sombra
      group.updateMatrixWorld(true);
      viewer.set(0, p.anchorY, 0);
      lens.lookAt(viewer);
      glow.lookAt(viewer);
    },
    update(frame: Frame) {
      diskMaterial.uniforms.uTime.value = frame.time;
      lensMaterial.uniforms.uTime.value = frame.time;
    },
    dispose() {
      group.traverse((child) => {
        if (child instanceof Mesh) {
          child.geometry.dispose();
          child.material.dispose();
        }
      });
    },
  };
}
