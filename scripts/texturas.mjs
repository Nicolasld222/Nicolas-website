/**
 * Genera las imágenes del espacio (src/assets/space/) a partir de mapas públicos de NASA.
 * Solo hace falta ejecutarlo cuando cambias el lugar de la portada (home, en src/data/portfolio.ts):
 *
 *   node scripts/texturas.mjs tierra
 *   node scripts/texturas.mjs cielo
 *
 * Los originales se descargan una vez en la carpeta temporal del sistema (el del cielo pesa 120 MB).
 *
 * Fuentes, de dominio público y con crédito a sus autores:
 *  - Luces nocturnas: NASA Earth Observatory, Black Marble 2016.
 *  - Tierra firme:    NASA Earth Observatory, Blue Marble Next Generation.
 *  - Nubes:           NASA Worldview, VIIRS/Suomi NPP, 2 de octubre de 2022.
 *  - Vía Láctea:      NASA/Goddard Scientific Visualization Studio, Deep Star Maps 2020. Gaia DR2: ESA/Gaia/DPAC.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { EARTH_REGION, SKY_REGION } from '../src/lib/regions.ts';

const SALIDA = fileURLToPath(new URL('../src/assets/space/', import.meta.url));
const ORIGINALES = path.join(tmpdir(), 'portafolio-nasa');
const EO = 'https://assets.science.nasa.gov/content/dam/science/esd/eo/images';
const SVS = 'https://svs.gsfc.nasa.gov/vis/a000000/a004800/a004851';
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

/* ── El cielo: la Vía Láctea del hemisferio sur, de Vela (izquierda) al centro galáctico (derecha) ── */

const DETALLE_CIELO = 15; // píxeles por grado

/** Media en una ventana cuadrada de radio r, con sumas acumuladas */
function caja(origen, ancho, alto, r) {
  const filas = new Float32Array(origen.length);
  const salida = new Float32Array(origen.length);
  for (let y = 0; y < alto; y++) {
    let suma = 0;
    let n = 0;
    for (let x = -r; x < ancho; x++) {
      if (x + r < ancho) (suma += origen[y * ancho + x + r]), n++;
      if (x - r - 1 >= 0) (suma -= origen[y * ancho + x - r - 1]), n--;
      if (x >= 0) filas[y * ancho + x] = suma / n;
    }
  }
  for (let x = 0; x < ancho; x++) {
    let suma = 0;
    let n = 0;
    for (let y = -r; y < alto; y++) {
      if (y + r < alto) (suma += filas[(y + r) * ancho + x]), n++;
      if (y - r - 1 >= 0) (suma -= filas[(y - r - 1) * ancho + x]), n--;
      if (y >= 0) salida[y * ancho + x] = suma / n;
    }
  }
  return salida;
}

/**
 * Filtro guiado sobre el logaritmo de la luz: alisa el grano de las zonas con pocas estrellas
 * y respeta los bordes de las nubes de polvo. El grano relativo crece donde hay menos luz.
 */
function quitarGrano(luz, ancho, alto, r, fuerza) {
  const media = caja(luz, ancho, alto, r);
  const cuadrados = caja(
    luz.map((v) => v * v),
    ancho,
    alto,
    r,
  );
  const a = new Float32Array(luz.length);
  const b = new Float32Array(luz.length);
  for (let i = 0; i < luz.length; i++) {
    const varianza = Math.max(0, cuadrados[i] - media[i] * media[i]);
    const grano = fuerza * Math.min(0.5, 0.00035 / Math.max(Math.exp(media[i]) - 0.0015, 0.0004));
    a[i] = varianza / (varianza + grano);
    b[i] = media[i] * (1 - a[i]);
  }
  const mediaA = caja(a, ancho, alto, r);
  const mediaB = caja(b, ancho, alto, r);
  return luz.map((v, i) => mediaA[i] * v + mediaB[i]);
}

async function cielo() {
  const { FloatType } = await import('three');
  const { EXRLoader } = await import('three/examples/jsm/loaders/EXRLoader.js');
  const exr = readFileSync(await descargar('via-lactea.exr', `${SVS}/milkyway_2020_8k_gal.exr`));
  const lector = new EXRLoader();
  lector.setDataType(FloatType);
  const mapa = lector.parse(exr.buffer.slice(exr.byteOffset, exr.byteOffset + exr.byteLength));
  const { width: W, height: H, data } = mapa;
  const canales = data.length / (W * H);

  const { west: oeste, east: este, north: norte, south: sur } = SKY_REGION;
  const ancho = (este - oeste) * DETALLE_CIELO;
  const alto = (norte - sur) * DETALLE_CIELO;
  const color = new Float32Array(ancho * alto * 3);
  const escala = W / 360;

  // 1. Cada píxel de salida es la media de los píxeles del mapa que cubre.
  //    En el mapa la longitud crece hacia la izquierda y las filas llegan de abajo arriba.
  for (let y = 0; y < alto; y++) {
    const y0 = (90 - norte + y / DETALLE_CIELO) * escala;
    const y1 = y0 + escala / DETALLE_CIELO;
    for (let x = 0; x < ancho; x++) {
      const x1 = (180 - oeste - x / DETALLE_CIELO) * escala;
      const x0 = x1 - escala / DETALLE_CIELO;
      const destino = (y * ancho + x) * 3;
      let total = 0;
      for (let sy = Math.floor(y0); sy < y1; sy++) {
        const pesoY = Math.min(sy + 1, y1) - Math.max(sy, y0);
        for (let sx = Math.floor(x0); sx < x1; sx++) {
          const peso = pesoY * (Math.min(sx + 1, x1) - Math.max(sx, x0));
          const origen = ((H - 1 - sy) * W + (((sx % W) + W) % W)) * canales;
          for (let c = 0; c < 3; c++) color[destino + c] += data[origen + c] * peso;
          total += peso;
        }
      }
      for (let c = 0; c < 3; c++) color[destino + c] /= total;
    }
  }

  // 2. Se separan luz y color, y se quita el grano de la luz en tres pasadas
  const luz = new Float32Array(ancho * alto);
  for (let i = 0; i < luz.length; i++) {
    luz[i] = 0.2126 * color[i * 3] + 0.7152 * color[i * 3 + 1] + 0.0722 * color[i * 3 + 2];
  }
  const tintes = [0, 1, 2].map((c) => {
    const tinte = luz.map((v, i) => color[i * 3 + c] / Math.max(v, 1e-5));
    return caja(caja(tinte, ancho, alto, 3), ancho, alto, 3);
  });
  let limpia = luz.map((v) => Math.log(v + 0.002));
  for (const [radio, fuerza] of [[9, 1], [5, 0.5], [2, 0.25]]) limpia = quitarGrano(limpia, ancho, alto, radio, fuerza);

  // 3. Revelado: más contraste y negros profundos, con un pie suave en lugar de un corte
  const datos = new Uint16Array(ancho * alto * 3);
  for (let i = 0; i < luz.length; i++) {
    const brillo = Math.max(0, Math.exp(limpia[i]) - 0.002) * 4;
    for (let c = 0; c < 3; c++) {
      const valor = brillo * (1 + (tintes[c][i] - 1) * 0.95) - 0.032;
      const negro = (valor + Math.hypot(valor, 0.012)) / 2;
      const revelado = Math.pow(negro * 4, 1.4) / 4;
      // Raíz cúbica: reserva más niveles para las sombras (sky.ts lo deshace elevando al cubo)
      datos[i * 3 + c] = Math.round(65535 * Math.cbrt(Math.min(1, revelado)));
    }
  }
  await guardarPar('cielo', datos, { ancho, alto, canales: 3 }, { quality: 62, effort: 7 });
}

const pedido = process.argv[2];
if (pedido && !['tierra', 'cielo'].includes(pedido)) throw new Error('Usa «tierra», «cielo» o nada para ambos');
if (pedido !== 'cielo') await tierra();
if (pedido !== 'tierra') await cielo();
