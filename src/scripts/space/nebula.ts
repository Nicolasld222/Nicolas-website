import { AdditiveBlending, Color, Group, Mesh, PlaneGeometry, ShaderMaterial, Vector2, type Texture } from 'three';
import { presence, screenToWorld, type Frame, type Placement, type SpaceObject } from './types';

/**
 * Nebulosa de Orión: varias capas de gas a distintas profundidades.
 * Rosa del hidrógeno, verde azulado del oxígeno y violeta donde se mezclan.
 */
const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uColor;
uniform float uIntensity;
uniform vec2 uOffset;
uniform float uTime;
varying vec2 vUv;
void main() {
  vec2 c = vUv - 0.5;
  float falloff = smoothstep(0.5, 0.06, length(c * vec2(1.0, 1.2)));
  vec2 q = vUv * 1.25 + uOffset + vec2(uTime * 0.0035, 0.0);
  float warp = texture2D(uNoise, q * 0.8).a;
  float n1 = texture2D(uNoise, q + warp * 0.38).r;
  float n2 = texture2D(uNoise, q * 2.2 - warp * 0.26 + 0.17).g;
  float density = smoothstep(0.36, 0.96, n1 * 0.7 + n2 * 0.5) * falloff;
  density = pow(density, 1.3);
  float filaments = smoothstep(0.62, 0.95, texture2D(uNoise, q * 3.6 + warp).b) * density;
  vec3 color = uColor * (density + filaments * 0.9) * uIntensity;
  gl_FragColor = vec4(color, 1.0);
}
`;

const CLOUDS = [
  { color: '#ff4f9a', intensity: 0.55, ndc: [0.42, 0.12], distance: 210, size: 1.5 },
  { color: '#3fd8c8', intensity: 0.36, ndc: [0.72, -0.32], distance: 250, size: 1.25 },
  { color: '#7a5cff', intensity: 0.42, ndc: [0.05, 0.42], distance: 290, size: 1.7 },
  { color: '#ff8a5c', intensity: 0.26, ndc: [-0.35, -0.25], distance: 270, size: 1.3 },
] as const;

export function createNebula(noise: Texture, count: number): SpaceObject {
  const group = new Group();
  const geometry = new PlaneGeometry(1, 1);
  const clouds = CLOUDS.slice(0, count).map((cloud, i) => {
    const material = new ShaderMaterial({
      uniforms: {
        uNoise: { value: noise },
        uColor: { value: new Color(cloud.color) },
        uIntensity: { value: cloud.intensity },
        uOffset: { value: new Vector2(i * 0.37, i * 0.61) },
        uTime: { value: 0 },
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = 1;
    group.add(mesh);
    return { mesh, material, cloud };
  });

  let anchorY = 0;
  let unitsPerScreen = 46;

  return {
    object: group,
    place(p: Placement) {
      anchorY = p.anchorY;
      unitsPerScreen = p.unitsPerScreen;
      clouds.forEach(({ mesh, cloud }) => {
        const ndcX = p.compact ? cloud.ndc[0] * 0.6 : cloud.ndc[0];
        const pos = screenToWorld(p, ndcX, cloud.ndc[1], cloud.distance);
        mesh.position.set(pos.x, pos.y, pos.z);
        const height = 2 * p.tanHalf * cloud.distance * cloud.size;
        mesh.scale.set(height * Math.max(p.aspect, 0.8) * 0.9, height, 1);
      });
    },
    update(frame: Frame) {
      // El gas se enciende al entrar en la nebulosa y se apaga al salir
      const visible = presence(frame.camera.position.y, anchorY, unitsPerScreen);
      group.visible = visible > 0.001;
      clouds.forEach(({ material, cloud }) => {
        material.uniforms.uTime.value = frame.time;
        material.uniforms.uIntensity.value = cloud.intensity * visible;
      });
    },
    dispose() {
      geometry.dispose();
      clouds.forEach(({ material }) => material.dispose());
    },
  };
}
