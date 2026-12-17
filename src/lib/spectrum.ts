/**
 * Espectro de cada proyecto, calculado al compilar (cero JavaScript en el navegador).
 * Cada proyecto mira una franja de 78 nm: el más reciente sale azul y el más antiguo, rojo.
 * Las líneas oscuras son las tecnologías: la misma tecnología deja siempre las mismas líneas.
 *
 * Con imagen se dibuja una tira de 1000 × 100; sin imagen, una banda de 1000 × 333
 * con el espectro plegado en 6 arcos. Las líneas que comparten opacidad van en un solo trazado.
 */

const SPAN = 78; // nm que abarca cada proyecto
const FIRST = 438; // inicio de la franja del primero
const RANGE = 168; // desplazamiento entre el primero y el último

/** Color por longitud de onda (nm) */
const COLORS: [number, string][] = [
  [430, '#2b44b8'],
  [460, '#2f6ade'],
  [485, '#37a3d8'],
  [505, '#43bd9c'],
  [530, '#79c65f'],
  [560, '#c6cf55'],
  [585, '#f0bf4e'],
  [610, '#ee9440'],
  [640, '#d95f35'],
  [670, '#a93a29'],
  [690, '#6e221b'],
];

export interface Stop {
  offset: number;
  color: string;
  opacity?: number;
}

export interface SpectrumGradient {
  id: string;
  stops: Stop[];
}

export interface SpectrumLabel {
  text: string;
  x: number;
  y: number;
  /** El texto va a la izquierda de la guía, para no salirse por el borde derecho */
  end: boolean;
  /** 0 es la más fuerte; en móvil solo se enseñan las tres primeras */
  rank: number;
}

export interface SpectrumDrawing {
  width: number;
  height: number;
  /** Color de fondo */
  base: string;
  gradients: SpectrumGradient[];
  /** Tira: gradiente que rellena todo el dibujo */
  fill?: string;
  /** Placa: arcos con su gradiente y grosor */
  arcs: { d: string; stroke: string }[];
  strokeWidth: number;
  /** Placa: transparencia a lo ancho de los arcos (se aplica con una máscara) */
  fade?: string;
  /** Placa: nombre de la tecnología bajo su línea más fuerte (x e y en %) */
  labels?: SpectrumLabel[];
  /** Líneas oscuras agrupadas por opacidad */
  lines: { d: string; opacity: number }[];
}

/** Semilla estable a partir de un texto (FNV-1a) y generador con esa semilla (mulberry32) */
function seeded(text: string) {
  let state = 2166136261;
  for (const char of text) {
    state ^= char.codePointAt(0) ?? 0;
    state = Math.imul(state, 16777619) >>> 0;
  }
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/** Color del espectro a esa longitud de onda */
function colorAt(nm: number): string {
  let k = 0;
  while (k < COLORS.length - 2 && nm > COLORS[k + 1]![0]) k++;
  const [a, ca] = COLORS[k]!;
  const [b, cb] = COLORS[k + 1]!;
  const t = Math.min(1, Math.max(0, (nm - a) / (b - a)));
  const from = rgb(ca);
  const to = rgb(cb);
  return `rgb(${from.map((v, i) => Math.round(v + (to[i]! - v) * t)).join(' ')})`;
}

const round = (value: number, digits = 1) => Number(value.toFixed(digits));

/** Paradas de un gradiente entre dos longitudes de onda, con un punto en cada color de referencia */
function stopsBetween(from: number, to: number): Stop[] {
  const knots = COLORS.map(([nm]) => nm).filter((nm) => nm > from && nm < to);
  return [from, ...knots, to].map((nm) => ({ offset: round((nm - from) / (to - from), 3), color: colorAt(nm) }));
}

/** Primera longitud de onda de la franja de un proyecto */
function startOf(index: number, count: number): number {
  return FIRST + (count > 1 ? index / (count - 1) : 0.3) * RANGE;
}

/** Agrupa rectángulos en trazados según su opacidad */
function groupRects(rects: { x: number; y: number; w: number; h: number; opacity: number }[], levels: number[]) {
  const paths = levels.map(() => '');
  for (const { x, y, w, h, opacity } of rects) {
    // Cada línea va al nivel de opacidad más cercano
    let best = 0;
    levels.forEach((level, i) => {
      if (Math.abs(level - opacity) < Math.abs(levels[best]! - opacity)) best = i;
    });
    paths[best] += `M${round(x)} ${round(y)}h${round(w, 2)}v${h}h${-round(w, 2)}z`;
  }
  return levels.map((opacity, i) => ({ d: paths[i]!, opacity })).filter((group) => group.d);
}

interface ProjectLike {
  title: string;
  stack: string[];
}

/** Tira: 46 líneas tenues y 6 fuertes por tecnología */
function strip(project: ProjectLike, index: number, count: number, id: string): SpectrumDrawing {
  const W = 1000;
  const H = 100;
  const from = startOf(index, count);
  const rects: Parameters<typeof groupRects>[0] = [];
  const faint = seeded(project.title);
  for (let k = 0; k < 46; k++) {
    rects.push({ x: faint() * W, y: 0, w: (0.0002 + faint() * 0.0007) * W * 3.2, h: H, opacity: 0.1 + faint() * 0.34 });
  }
  for (const tech of project.stack) {
    const random = seeded(tech);
    for (let k = 0; k < 6; k++) {
      rects.push({ x: (0.02 + random() * 0.96) * W, y: 0, w: (0.0007 + random() * 0.0022) * W * 3.2, h: H, opacity: 0.72 + random() * 0.26 });
    }
  }
  return {
    width: W,
    height: H,
    base: '#02030a',
    gradients: [{ id, stops: stopsBetween(from, from + SPAN) }],
    fill: id,
    arcs: [],
    strokeWidth: 0,
    lines: groupRects(rects, [0.2, 0.36, 0.9]),
  };
}

/** Placa: banda de 3:1 con 6 arcos que se disuelven en los cuatro bordes, sin fondo */
function plate(project: ProjectLike, index: number, count: number, id: string): SpectrumDrawing {
  const W = 1000;
  const H = 333;
  const ARCS = 6;
  const STEP = 44;
  const TOP = 56;
  const HALF = 9; // medio alto de las líneas oscuras
  const from = startOf(index, count);
  const faint = seeded(project.title);
  const bend = 12 + faint() * 12; // curvatura de los arcos
  const centre = (x: number, arc: number) => TOP + arc * STEP - bend * 4 * (x / W) * (1 - x / W);

  const gradients: SpectrumGradient[] = [];
  const arcs: SpectrumDrawing['arcs'] = [];
  for (let arc = 0; arc < ARCS; arc++) {
    const a = from + (SPAN * arc) / ARCS;
    const b = from + (SPAN * (arc + 1)) / ARCS;
    const gid = `${id}-${arc}`;
    gradients.push({ id: gid, stops: stopsBetween(a, b) });
    const y = TOP + arc * STEP;
    arcs.push({ d: `M0 ${y}Q${W / 2} ${y - bend * 2} ${W} ${y}`, stroke: gid });
  }
  // Transparencia a lo ancho (máscara) y a lo alto (capa negra sobre la máscara)
  const fadeId = `${id}-fade`;
  const fade = [
    [0, 0],
    [0.1, 0.12],
    [0.26, 0.62],
    [0.44, 1],
    [0.58, 1],
    [0.76, 0.6],
    [0.9, 0.12],
    [1, 0],
  ] as const;
  gradients.push({ id: fadeId, stops: fade.map(([offset, opacity]) => ({ offset, color: '#fff', opacity })) });

  const rects: Parameters<typeof groupRects>[0] = [];
  const mark = (u: number, w: number, opacity: number) => {
    const t = u * ARCS;
    const arc = Math.min(ARCS - 1, Math.floor(t));
    const x = (t - arc) * W;
    rects.push({ x, y: centre(x, arc) - HALF, w, h: HALF * 2, opacity });
    return { x, arc };
  };
  for (let k = 0; k < 80; k++) mark(faint(), 0.8 + faint() * 1.8, 0.15 + faint() * 0.45);

  // Líneas fuertes: cada tecnología deja las suyas y una de ellas lleva su nombre
  const labels: SpectrumLabel[] = [];
  const strong: { tech: string; spots: { x: number; arc: number; w: number }[] }[] = [];
  for (const tech of project.stack) {
    const random = seeded(tech);
    const spots: { x: number; arc: number; w: number }[] = [];
    for (let k = 0; k < 8; k++) {
      const u = random();
      const w = 2.5 + random() * 5;
      const { x, arc } = mark(u, w, 0.85 + random() * 0.15);
      spots.push({ x, arc, w });
    }
    spots.sort((p, q) => q.w - p.w);
    strong.push({ tech, spots });
  }
  // Las más fuertes eligen primero; si el nombre pisa a otro, prueba con otra línea de la misma tecnología
  const order = [...strong].sort((p, q) => q.spots[0]!.w - p.spots[0]!.w);
  const placed: [number, number, number, number][] = [];
  for (const { tech, spots } of order) {
    for (const spot of spots) {
      const width = tech.length * 10.5 + 14; // ancho aproximado en unidades del dibujo
      const end = spot.x + width > W - 10;
      const x0 = end ? spot.x - width : spot.x;
      const y0 = centre(spot.x, spot.arc) + HALF;
      const box: [number, number, number, number] = [x0 - 6, y0, x0 + width + 6, y0 + 34];
      if (x0 < 4 || placed.some((p) => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1])) continue;
      placed.push(box);
      labels.push({ text: tech, x: round(spot.x / W * 100, 2), y: round(y0 / H * 100, 2), end, rank: labels.length });
      break;
    }
  }

  return {
    width: W,
    height: H,
    base: '#04060d',
    gradients,
    arcs,
    strokeWidth: 15,
    fade: fadeId,
    labels,
    lines: groupRects(rects, [0.24, 0.46, 0.92]),
  };
}

/** Dibujo del espectro de un proyecto; `index` cuenta desde el más reciente */
export function spectrum(
  kind: 'strip' | 'plate',
  project: ProjectLike,
  index: number,
  count: number,
  id: string,
): SpectrumDrawing {
  return kind === 'strip' ? strip(project, index, count, id) : plate(project, index, count, id);
}
