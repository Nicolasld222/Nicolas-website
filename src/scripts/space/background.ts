import { Mesh, PlaneGeometry, ShaderMaterial, Vector2, type Texture } from 'three';

/**
 * El cielo lejano: un degradado que cambia de color según la profundidad
 * (azul junto a la Tierra, violeta en la nebulosa, casi negro al final),
 * con una Vía Láctea tenue que se desplaza muy despacio.
 */
const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform sampler2D uNoise;
uniform vec2 uResolution;
uniform float uProgress;
uniform float uDrift;
varying vec2 vUv;

vec3 skyColor(float p) {
  vec3 orbit  = vec3(0.030, 0.058, 0.130);
  vec3 night  = vec3(0.010, 0.015, 0.042);
  vec3 nebula = vec3(0.040, 0.014, 0.060);
  vec3 abyss  = vec3(0.012, 0.006, 0.010);
  vec3 color = mix(orbit, night, smoothstep(0.0, 0.2, p));
  color = mix(color, nebula, smoothstep(0.55, 0.75, p) * (1.0 - smoothstep(0.86, 0.95, p)));
  color = mix(color, abyss, smoothstep(0.86, 0.98, p));
  return color;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  vec3 color = skyColor(uProgress);

  // Resplandor de la atmósfera en la parte de arriba, solo al principio del viaje
  float atmosphere = smoothstep(-0.2, 0.55, p.y) * (1.0 - smoothstep(0.0, 0.12, uProgress));
  color += vec3(0.030, 0.070, 0.160) * atmosphere;

  // Vía Láctea: una banda diagonal de nubes tenues
  vec2 q = p - vec2(0.0, uDrift);
  float band = exp(-pow((q.y * 0.9 + q.x * 0.42 + 0.15) * 2.3, 2.0));
  float n1 = texture2D(uNoise, q * 0.5 + vec2(0.13, 0.71)).r;
  float n2 = texture2D(uNoise, q * 1.7 + vec2(0.37, 0.19)).g;
  float clouds = smoothstep(0.3, 0.95, n1 * 0.62 + n2 * 0.48);
  vec3 bandColor = mix(vec3(0.17, 0.19, 0.30), vec3(0.32, 0.22, 0.34), n2);
  color += bandColor * band * clouds * 0.2 * (1.0 - 0.6 * smoothstep(0.86, 1.0, uProgress));

  // Brillo cálido del agujero negro al llegar al final
  float ember = smoothstep(0.86, 1.0, uProgress);
  color += vec3(0.16, 0.06, 0.015) * ember * exp(-dot(p + vec2(0.0, 0.2), p + vec2(0.0, 0.2)) * 2.2);

  // Viñeta suave
  color *= 1.0 - 0.55 * smoothstep(0.45, 1.25, length(p * vec2(0.8, 1.0)));

  // Tramado para que los degradados oscuros no formen bandas
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  color += (dither - 0.5) / 255.0;

  gl_FragColor = vec4(color, 1.0);
}
`;

export function createBackground(noise: Texture) {
  const material = new ShaderMaterial({
    uniforms: {
      uNoise: { value: noise },
      uResolution: { value: new Vector2(1, 1) },
      uProgress: { value: 0 },
      uDrift: { value: 0 },
    },
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;

  return {
    mesh,
    resize(width: number, height: number) {
      material.uniforms.uResolution.value.set(width, height);
    },
    /** progress: 0 → 1 a lo largo de la página; screens: pantallas recorridas */
    update(progress: number, screens: number) {
      material.uniforms.uProgress.value = progress;
      material.uniforms.uDrift.value = screens * 0.035;
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
