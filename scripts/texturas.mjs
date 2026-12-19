/**
 * Genera las imágenes del espacio (src/assets/space/) a partir de mapas públicos de NASA.
 * Solo hace falta ejecutarlo cuando cambias el lugar de la portada (home, en src/data/portfolio.ts)
 * o la fase de la Luna:
 *
 *   node scripts/texturas.mjs tierra
 *   node scripts/texturas.mjs luna
 *
 * Los originales se descargan una vez en la carpeta temporal del sistema.
 *
 * Fuentes, de dominio público y con crédito a sus autores:
 *  - Luces nocturnas: NASA Earth Observatory, Black Marble 2016.
 *  - Tierra firme:    NASA Earth Observatory, Blue Marble Next Generation.
 *  - Nubes:           NASA Worldview, VIIRS/Suomi NPP, 2 de octubre de 2022.
 *  - Luna:            NASA/Goddard Scientific Visualization Studio, CGI Moon Kit (svs.gsfc.nasa.gov/4720):
 *                     color de LROC y relieve de LOLA, de la sonda Lunar Reconnaissance Orbiter.
 */
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { EARTH_REGION } from '../src/lib/regions.ts';

const SALIDA = fileURLToPath(new URL('../src/assets/space/', import.meta.url));
const ORIGINALES = path.join(tmpdir(), 'portafolio-nasa');
const EO = 'https://assets.science.nasa.gov/content/dam/science/esd/eo/images';
const KIT_LUNAR = 'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720';
const SIN_LIMITE = { limitInputPixels: false };

mkdirSync(SALIDA, { recursive: true });
mkdirSync(ORIGINALES, { recursive: true });

const suave = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

async function descargar(nombre, url) {
  const destino = path.join(ORIGINALES, nombre);
  if (existsSync(destino)) return destino;
  console.log(`Descargando ${nombre}…`);
  const respuesta = await fetch(url);
  if (!respuesta.ok) throw new Error(`${url} respondió ${respuesta.status}`);
  writeFileSync(`${destino}.parcial`, Buffer.from(await respuesta.arrayBuffer()));
  renameSync(`${destino}.parcial`, destino);
  return destino;
}

/** Guarda la imagen completa y otra a la mitad para pantallas pequeñas */
async function guardarPar(nombre, pixeles, { ancho, alto, canales }, opciones) {
  const depth = pixeles instanceof Uint16Array ? 'ushort' : 'uchar';
  for (const [sufijo, reduccion] of [['', 1], ['-movil', 2]]) {
    const archivo = `${nombre}${sufijo}.avif`;
    const { width, height, size } = await sharp(pixeles, { raw: { width: ancho, height: alto, channels: canales, depth } })
      .resize(Math.round(ancho / reduccion))
      .toColourspace(canales === 1 ? 'b-w' : 'srgb')
      .avif(opciones)
      .toFile(path.join(SALIDA, archivo));
    console.log(`${archivo}: ${width}×${height}, ${Math.round(size / 1024)} KB`);
  }
}

/* ── La Tierra: las luces van aparte porque son lo que más detalle necesita ── */

const DETALLE_LUCES = 32; // píxeles por grado (el original tiene 37)

async function tierra() {
  const { west: oeste, east: este, north: norte, south: sur } = EARTH_REGION;
  if (oeste < -180 || este > 180 || norte > 90 || sur < -90) {
    throw new Error('El lugar de la portada (home) queda demasiado cerca del meridiano 180 o de un polo');
  }

  const recortar = async (archivo, porGrado) => {
    const { width: W, height: H } = await sharp(archivo, SIN_LIMITE).metadata();
    return sharp(archivo, SIN_LIMITE)
      .extract({
        left: Math.round(((oeste + 180) / 360) * W),
        top: Math.round(((90 - norte) / 180) * H),
        width: Math.round(((este - oeste) / 360) * W),
        height: Math.round(((norte - sur) / 180) * H),
      })
      .resize(Math.round((este - oeste) * porGrado), Math.round((norte - sur) * porGrado), { fit: 'fill' });
  };

  // luces.avif: un solo canal, a toda resolución
  const luces = await recortar(
    await descargar('luces.jpg', `${EO}/imagerecords/144000/144897/BlackMarble_2016_3km_gray.jpg`),
    DETALLE_LUCES,
  );
  const { data, info } = await luces.toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
  await guardarPar('luces', data, { ancho: info.width, alto: info.height, canales: 1 }, { quality: 60, effort: 7 });

  // tierra.avif: nubes (rojo y verde) y tierra firme (azul), a la mitad porque son formas suaves
  const ancho = Math.round(((este - oeste) * DETALLE_LUCES) / 2);
  const alto = Math.round(((norte - sur) * DETALLE_LUCES) / 2);
  const dia = await (
    await recortar(
      await descargar('dia.jpg', `${EO}/bmng/bmng-topography-bathymetry/december/world.topo.bathy.200412.3x5400x2700.jpg`),
      DETALLE_LUCES / 2,
    )
  )
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  const consulta = new URLSearchParams({
    REQUEST: 'GetSnapshot',
    TIME: '2022-10-02',
    BBOX: [sur, oeste, norte, este].join(','),
    CRS: 'EPSG:4326',
    LAYERS: 'VIIRS_SNPP_CorrectedReflectance_TrueColor',
    FORMAT: 'image/jpeg',
    WIDTH: ancho * 2,
    HEIGHT: alto * 2,
  });
  const satelite = await sharp(
    await descargar(
      `nubes_${oeste}_${este}_${norte}_${sur}_${ancho}.jpg`,
      `https://wvs.earthdata.nasa.gov/api/v1/snapshot?${consulta}`,
    ),
  )
    .resize(ancho, alto, { fit: 'fill' })
    .blur(0.8)
    .raw()
    .toBuffer();

  const datos = Buffer.alloc(ancho * alto * 3);
  for (let i = 0; i < ancho * alto; i++) {
    const [r, g, b] = [dia[i * 3] / 255, dia[i * 3 + 1] / 255, dia[i * 3 + 2] / 255];
    // El mar es mucho más azul que cualquier terreno: así se separa la tierra firme
    const firme = suave(-0.22, -0.08, ((r + g) / 2 - b) / (r + g + b + 0.02));
    const relieve = firme * (0.18 + 0.95 * Math.pow(0.35 * r + 0.5 * g + 0.15 * b, 0.8));
    // Las nubes son lo único blanco: su canal más oscuro sigue siendo claro
    const blanco = Math.min(satelite[i * 3], satelite[i * 3 + 1], satelite[i * 3 + 2]) / 255;
    const nubes = Math.round(255 * Math.pow(suave(0.34, 0.98, blanco), 0.8));
    datos[i * 3] = nubes;
    datos[i * 3 + 1] = nubes;
    datos[i * 3 + 2] = Math.round(255 * Math.min(1, relieve));
  }
  // 4:4:4 conserva los canales por separado: aquí no son colores, son datos
  await guardarPar('tierra', datos, { ancho, alto, canales: 3 }, { quality: 42, effort: 7, chromaSubsampling: '4:4:4' });
}

/* ── La Luna: un disco ortográfico con la luz ya puesta ── */

// El Sol llega por la derecha y un poco por arriba (derecha, arriba, hacia nosotros): fase de 65°, 71 % iluminada.
// moon.ts no calcula luz: cambiar este vector exige volver a ejecutar «luna».
const SOL = [0.885, 0.2, 0.42];
const LADO_LUNA = 1024; // píxeles del cuadrado
const RADIO_LUNA = 490; // píxeles del disco; el resto es margen donde se prolonga el borde
const SUBMUESTRAS = 2; // 2×2 por píxel, contra el serrucho de las sombras
const RADIO_KM = 1737.4;
const ESCALA_RELIEVE = 1; // 1 = alturas reales de LOLA, sin exagerar
const GANANCIA_SOL = 4.2; // luz del Sol sobre el albedo
const APLANADO = 0.55; // el brillo de Lommel-Seeliger se eleva a este exponente: la Luna real llega más pareja al limbo
const HOMBRO = 0.85; // las luces más altas se comprimen para no llegar al blanco
const GANANCIA_TIERRA = 0.035; // luz de la Tierra sobre el lado oscuro
const CALIDAD_LUNA = { escritorio: 60, movil: 58 };

const codificar = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
const ruido = (i, j) => {
  const v = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** Lee un mapa equirrectangular (la fila 0 es el norte, el centro es la longitud 0) y lo muestrea con interpolación bilineal */
function muestreador(datos, ancho, alto, canales, escala) {
  return (lon, lat, canal = 0) => {
    const x = (((lon / (2 * Math.PI) + 0.5) * ancho - 0.5) % ancho + ancho) % ancho;
    const y = Math.min(alto - 1, Math.max(0, (0.5 - lat / Math.PI) * alto - 0.5));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = (x0 + 1) % ancho;
    const y1 = Math.min(y0 + 1, alto - 1);
    const fx = x - x0;
    const fy = y - y0;
    const a = datos[(y0 * ancho + x0) * canales + canal];
    const b = datos[(y0 * ancho + x1) * canales + canal];
    const c = datos[(y1 * ancho + x0) * canales + canal];
    const d = datos[(y1 * ancho + x1) * canales + canal];
    return ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy) * escala;
  };
}

async function luna() {
  const color = await sharp(await descargar('luna-color-4k.tif', `${KIT_LUNAR}/lroc_color_poles_4k.tif`), SIN_LIMITE)
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  // Alturas de LOLA en medios metros con +20.000 de desfase, sobre una esfera de 1737,4 km
  const relieve = await sharp(await descargar('luna-relieve-16.tif', `${KIT_LUNAR}/ldem_16_uint.tif`), SIN_LIMITE)
    .toColourspace('grey16')
    .extractChannel(0)
    .raw({ depth: 'ushort' })
    .toBuffer({ resolveWithObject: true });
  const alturas = new Uint16Array(relieve.data.buffer, relieve.data.byteOffset, relieve.data.length / 2);
  const albedo = muestreador(color.data, color.info.width, color.info.height, 3, 1 / 255);
  const altura = muestreador(alturas, relieve.info.width, relieve.info.height, 1, 1 / 2000); // km
  const paso = Math.PI / (relieve.info.height); // un píxel de LOLA, en radianes

  const [sx, sy, sz] = SOL.map((v) => v / Math.hypot(...SOL));
  const lado = LADO_LUNA;
  const lineal = new Float32Array(lado * lado * 3);
  const A = (v) => Math.pow(v, 2.2); // el mapa de color guarda valores de pantalla
  const tinteCalido = [1, 0.95, 0.85];
  const tinteTierra = [0.62, 0.8, 1];

  /** Cuánta luz directa llega al punto (px, py, pz) de la esfera, a altura h0, con las sombras de los relieves */
  const visible = (px, py, pz, h0) => {
    const base = RADIO_KM + h0;
    let v = 1;
    for (let k = 0, t = 1.9; k < 28; k++, t *= 1.2) {
      const X = px * base + t * sx;
      const Y = py * base + t * sy;
      const Z = pz * base + t * sz;
      const m = Math.hypot(X, Y, Z);
      const hr = m - RADIO_KM;
      if (hr > 12) break;
      const s = Math.min(1, Math.max(0, (hr - altura(Math.atan2(X, Z), Math.asin(Y / m))) / 0.3 + 0.5));
      if (s < v) v = s;
      if (v === 0) break;
    }
    return v;
  };

  let claro = 0;
  let total = 0;
  for (let j = 0; j < lado; j++) {
    for (let i = 0; i < lado; i++) {
      let R = 0;
      let G = 0;
      let B = 0;
      for (let b = 0; b < SUBMUESTRAS; b++) {
        for (let a = 0; a < SUBMUESTRAS; a++) {
          let x = (i + (a + 0.5) / SUBMUESTRAS - lado / 2) / RADIO_LUNA;
          let y = -(j + (b + 0.5) / SUBMUESTRAS - lado / 2) / RADIO_LUNA;
          let r2 = x * x + y * y;
          // Fuera del disco se prolonga el borde, para que el filtrado de la imagen no oscurezca el limbo
          if (r2 > 0.9996) {
            const k = Math.sqrt(0.9996 / r2);
            x *= k;
            y *= k;
            r2 = 0.9996;
          }
          const z = Math.sqrt(1 - r2);
          const lon = Math.atan2(x, z);
          const lat = Math.asin(y);
          const cl = Math.cos(lat);
          const sl = Math.sin(lat);
          const co = Math.cos(lon);
          const so = Math.sin(lon);

          // Normal del terreno: la de la esfera inclinada por la pendiente de LOLA
          const gE = ((altura(lon + paso, lat) - altura(lon - paso, lat)) * ESCALA_RELIEVE) / (2 * paso * RADIO_KM * Math.max(cl, 0.05));
          const gN = ((altura(lon, lat + paso) - altura(lon, lat - paso)) * ESCALA_RELIEVE) / (2 * paso * RADIO_KM);
          let nx = x - gE * co - gN * -sl * so;
          let ny = y - gN * cl;
          let nz = z - gE * -so - gN * -sl * co;
          const norma = Math.hypot(nx, ny, nz);
          nx /= norma;
          ny /= norma;
          nz /= norma;

          const mu0 = nx * sx + ny * sy + nz * sz;
          const mu = Math.max(nz, 0);
          let directa = 0;
          if (mu0 > 0) directa = Math.pow(mu0 / (mu0 + mu + 1e-4), APLANADO) * visible(x, y, z, altura(lon, lat));

          const r = A(albedo(lon, lat, 0));
          const g = A(albedo(lon, lat, 1));
          const bl = A(albedo(lon, lat, 2));
          const Y = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
          // Casi sin tinte: la ceniza cálida del conjunto y un poco del color real de cada mar
          const tinte = [r, g, bl].map((v, c) => tinteCalido[c] * (0.65 + 0.35 * (v / Math.max(Y, 1e-4))));
          const norm = tinte[0] * 0.2126 + tinte[1] * 0.7152 + tinte[2] * 0.0722;
          const tierra = GANANCIA_TIERRA * Y * mu;
          const sol = GANANCIA_SOL * Y * directa;
          R += (sol * tinte[0]) / norm + tierra * tinteTierra[0];
          G += (sol * tinte[1]) / norm + tierra * tinteTierra[1];
          B += (sol * tinte[2]) / norm + tierra * tinteTierra[2];
        }
      }
      const n = SUBMUESTRAS * SUBMUESTRAS;
      const o = (j * lado + i) * 3;
      lineal[o] = R / n;
      lineal[o + 1] = G / n;
      lineal[o + 2] = B / n;
    }
  }

  // Revelado: hombro suave en las luces y curva sRGB; el vacío de fondo (#02030a) se suma en el sombreador
  const datos = Buffer.alloc(lado * lado * 3);
  const vacio = [2, 3, 10];
  const estadisticas = { claro: [0, 0, 0, 0], oscuro: [0, 0, 0, 0], maximo: 0 };
  for (let j = 0; j < lado; j++) {
    for (let i = 0; i < lado; i++) {
      const o = (j * lado + i) * 3;
      const x = (i + 0.5 - lado / 2) / RADIO_LUNA;
      const y = -(j + 0.5 - lado / 2) / RADIO_LUNA;
      const r2 = x * x + y * y;
      for (let c = 0; c < 3; c++) {
        const v = lineal[o + c];
        const comprimido = v / (1 + v / HOMBRO);
        const nivel = 255 * codificar(comprimido) + (ruido(i, j) - 0.5);
        datos[o + c] = Math.max(Math.min(255, Math.round(nivel)), vacio[c]);
      }
      if (r2 < 0.98 * 0.98) {
        const z = Math.sqrt(1 - r2);
        const lado_ = x * SOL[0] + y * SOL[1] + z * SOL[2] > 0 ? estadisticas.claro : estadisticas.oscuro;
        for (let c = 0; c < 3; c++) lado_[c] += datos[o + c];
        lado_[3]++;
        if (lado_ === estadisticas.claro) estadisticas.maximo = Math.max(estadisticas.maximo, datos[o]);
        claro += lado_ === estadisticas.claro ? 1 : 0;
        total++;
      }
    }
  }
  const media = (cubo) => cubo.slice(0, 3).map((v) => Math.round(v / cubo[3]));
  console.log(`Iluminado: ${((100 * claro) / total).toFixed(1)} % del disco`);
  console.log(`Zona iluminada: media ${media(estadisticas.claro)}, máximo rojo ${estadisticas.maximo}`);
  console.log(`Lado oscuro: media ${media(estadisticas.oscuro)}`);

  for (const [sufijo, lado_final, calidad] of [['', 1024, CALIDAD_LUNA.escritorio], ['-movil', 640, CALIDAD_LUNA.movil]]) {
    const archivo = `luna${sufijo}.avif`;
    const { width, height, size } = await sharp(datos, { raw: { width: lado, height: lado, channels: 3 } })
      .resize(lado_final, lado_final, { kernel: 'lanczos3' })
      .avif({ quality: calidad, effort: 7, chromaSubsampling: '4:2:0' })
      .toFile(path.join(SALIDA, archivo));
    console.log(`${archivo}: ${width}×${height}, ${Math.round(size / 1024)} KB`);
  }
}

const pedido = process.argv[2];
if (pedido && !['tierra', 'luna'].includes(pedido)) throw new Error('Usa «tierra», «luna» o nada para ambas');
if (!pedido || pedido === 'tierra') await tierra();
if (!pedido || pedido === 'luna') await luna();
