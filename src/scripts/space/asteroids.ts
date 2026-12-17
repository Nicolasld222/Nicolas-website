import {
  Color,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three';
import { seededRandom, type Frame, type Placement, type SpaceObject } from './types';

/**
 * Campo de asteroides que atraviesas durante la sección de proyectos.
 * Una sola malla instanciada: cientos de rocas en una única llamada de dibujo.
 */
const vertexShader = /* glsl */ `
varying vec3 vWorld;
varying vec3 vTint;
void main() {
  mat4 model = modelMatrix;
#ifdef USE_INSTANCING
  model = modelMatrix * instanceMatrix;
#endif
  vec4 world = model * vec4(position, 1.0);
  vWorld = world.xyz;
  vTint = vec3(1.0);
#ifdef USE_INSTANCING_COLOR
  vTint = instanceColor;
#endif
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uLightDir;
uniform vec3 uFillDir;
uniform vec3 uFillColor;
varying vec3 vWorld;
varying vec3 vTint;
void main() {
  // Normal de cada cara a partir de las derivadas: aspecto facetado de roca
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 v = normalize(cameraPosition - vWorld);
  if (dot(n, v) < 0.0) n = -n;
  float key = max(dot(n, uLightDir), 0.0);
  float fill = max(dot(n, uFillDir), 0.0);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 2.0);
  vec3 color = vTint * (0.045 + key * 0.95) + uFillColor * fill * 0.16 + vTint * rim * 0.06;
  float dist = length(cameraPosition - vWorld);
  color *= mix(1.0, 0.28, smoothstep(45.0, 175.0, dist));
  gl_FragColor = vec4(color, 1.0);
}
`;

function createRockGeometry() {
  const geometry = new IcosahedronGeometry(1, 1);
  const position = geometry.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).normalize();
    // La deformación depende solo de la dirección: los vértices compartidos se mueven igual y no hay grietas
    const bump =
      1 +
      0.3 * Math.sin(v.x * 3.1 + 1.7) * Math.sin(v.y * 2.3 + 0.4) * Math.sin(v.z * 3.7 + 2.2) +
      0.13 * Math.sin(v.x * 7.3 + v.y * 5.1 + 0.3) +
      0.07 * Math.sin(v.z * 11.0 - v.x * 6.0);
    v.multiplyScalar(bump);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function createAsteroids(count: number): SpaceObject {
  const geometry = createRockGeometry();
  const material = new ShaderMaterial({
    uniforms: {
      uLightDir: { value: new Vector3(-0.7, 0.5, 0.5).normalize() },
      uFillDir: { value: new Vector3(0.8, -0.3, 0.2).normalize() },
      uFillColor: { value: new Color('#6f8fd0') },
    },
    vertexShader,
    fragmentShader,
  });
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;

  const random = seededRandom(404);
  const seeds = Array.from({ length: count }, () => ({
    depth: Math.pow(random(), 0.65),
    side: random(),
    x: random(),
    y: random(),
    size: random(),
    stretch: new Vector3(0.7 + random() * 0.6, 0.6 + random() * 0.5, 0.7 + random() * 0.6),
    axis: new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(),
    angle: random() * Math.PI * 2,
    spin: (random() - 0.5) * 0.9,
    drift: (random() - 0.5) * 0.6,
  }));

  const color = new Color();
  seeds.forEach((_, i) => {
    const warm = random();
    color.setRGB(0.42 + warm * 0.16, 0.39 + warm * 0.1, 0.36 + warm * 0.05);
    color.multiplyScalar(0.75 + random() * 0.4);
    mesh.setColorAt(i, color);
  });

  const positions = seeds.map(() => new Vector3());
  const scales = seeds.map(() => new Vector3());
  const quaternion = new Quaternion();
  const matrix = new Matrix4();

  const writeMatrices = () => {
    seeds.forEach((seed, i) => {
      quaternion.setFromAxisAngle(seed.axis, seed.angle);
      matrix.compose(positions[i]!, quaternion, scales[i]!);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };

  return {
    object: mesh,
    place(p: Placement) {
      seeds.forEach((seed, i) => {
        let distance = 18 + seed.depth * 120;
        let ndcX: number;
        if (p.compact) {
          ndcX = seed.x * 2.3 - 1.15;
        } else if (seed.side < 0.72) {
          // En escritorio, la mayoría pasa por la derecha, donde no hay texto…
          ndcX = 0.1 + seed.x * 1.1;
        } else {
          // …y las del lado del texto van lejos: pequeñas y tenues
          ndcX = -1.15 + seed.x * 1.25;
          distance = Math.max(distance, 85 + seed.depth * 50);
        }
        const halfHeight = p.tanHalf * distance;
        positions[i]!.set(
          ndcX * halfHeight * p.aspect,
          // Repartidas a lo largo de la sección
          p.anchorY + (seed.y - 0.5) * p.spanY * 0.95,
          -distance,
        );
        const base = (0.35 + Math.pow(seed.size, 3) * 2.4) * (p.compact ? 0.75 : 1);
        scales[i]!.copy(seed.stretch).multiplyScalar(base);
      });
      writeMatrices();
    },
    update(frame: Frame) {
      const speed = frame.reducedMotion ? 0.25 : 1;
      seeds.forEach((seed, i) => {
        seed.angle += seed.spin * frame.delta * speed;
        positions[i]!.x += seed.drift * frame.delta * speed;
      });
      writeMatrices();
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
