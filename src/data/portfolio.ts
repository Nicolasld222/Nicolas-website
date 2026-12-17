/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  TODO EL CONTENIDO DEL PORTAFOLIO VIVE AQUÍ
 *  Cambia textos, proyectos y enlaces en este archivo; los componentes se
 *  actualizan solos. No hace falta tocar nada más para personalizarlo.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Qué se ve detrás de cada sección: la Tierra, solo el cielo o el agujero negro */
export type SceneKind = 'planet' | 'sky' | 'blackhole';

export interface Layer {
  /** id de la sección; se usa en los enlaces (#proyectos) */
  id: string;
  /** Nombre de la sección en el menú */
  label: string;
  /** Lugar del viaje donde está la sección */
  place: string;
  /** Distancia a la Tierra en kilómetros (se muestra en km, UA o años luz) */
  km: number;
  /** Qué se ve detrás: la Tierra al principio, el agujero negro al final y cielo entre los dos */
  scene: SceneKind;
  /** Color de la luz de esa capa: tiñe enlaces, foco y detalles de la sección */
  light: string;
}

const AU = 149_597_870.7; // km en una unidad astronómica
const LY = 9_460_730_472_580.8; // km en un año luz

/**
 * El viaje, de arriba abajo. Las distancias son reales:
 * de la órbita de la Estación Espacial hasta el agujero negro del centro de la galaxia.
 * Si añades una sección nueva, agrégala aquí con scene: 'sky'.
 */
export const layers: Layer[] = [
  { id: 'inicio', label: 'Inicio', place: 'Órbita baja', km: 400, scene: 'planet', light: '#8ec5ff' },
  { id: 'sobre-mi', label: 'Sobre mí', place: 'Heliopausa', km: 121 * AU, scene: 'sky', light: '#b9cdea' },
  { id: 'proyectos', label: 'Proyectos', place: 'Alfa Centauri', km: 4.34 * LY, scene: 'sky', light: '#ffe0ab' },
  { id: 'stack', label: 'Stack', place: 'Cúmulo de Ptolomeo', km: 980 * LY, scene: 'sky', light: '#ffcd86' },
  { id: 'trayectoria', label: 'Trayectoria', place: 'Brazo de Sagitario', km: 4_600 * LY, scene: 'sky', light: '#ffb56b' },
  { id: 'contacto', label: 'Contacto', place: 'Sagitario A*', km: 26_000 * LY, scene: 'blackhole', light: '#ff9d57' },
];

/** Devuelve la capa con ese id (lo usan los componentes de cada sección) */
export function getLayer(id: string): Layer {
  const layer = layers.find((item) => item.id === id);
  if (!layer) throw new Error(`No existe la capa "${id}" en src/data/portfolio.ts`);
  return layer;
}

/**
 * Lugar de la Tierra que se ve en la portada, de noche y desde el espacio.
 * Pon aquí tu ciudad, en grados (el sur y el oeste van en negativo), y ejecuta
 * `node scripts/texturas.mjs tierra` para traer las imágenes de la NASA de esa zona.
 */
export const home = { lat: 11, lon: -73 };

export const profile = {
  name: 'Tu Nombre',
  role: 'Desarrollo web e interfaces interactivas',
  intro:
    'Diseño y programo sitios rápidos, accesibles y cuidados al detalle. Baja para recorrer mi trabajo: cada sección está más lejos de la Tierra que la anterior.',
  /** Déjalo vacío ('') para ocultarlo */
  availability: 'Disponible para proyectos nuevos',
  email: 'hola@tudominio.com',
  socials: [
    { label: 'GitHub', href: 'https://github.com/tu-usuario' },
    { label: 'LinkedIn', href: 'https://www.linkedin.com/in/tu-usuario/' },
    { label: 'Instagram', href: 'https://www.instagram.com/tu-usuario/' },
  ],
};

export const seo = {
  title: 'Tu Nombre | Portafolio',
  description:
    'Portafolio de Tu Nombre: desarrollo web, interfaces y experiencias interactivas. Proyectos, stack, trayectoria y contacto.',
};

export const about = {
  heading: 'Sobre mí',
  lead: 'Me dedico al desarrollo web con foco en interfaces: convierto ideas complejas en experiencias claras, rápidas y memorables.',
  // Dos o tres párrafos cortos: cómo empezaste, qué te mueve y qué te diferencia.
  body: [
    'Empecé haciendo páginas para amigos y terminé enamorado de los detalles: una animación que explica algo, un formulario que no frustra, una página que carga antes de que parpadees.',
    'Hoy trabajo entre el diseño y el código. Me gusta entrar pronto en los proyectos, entender el problema y construir la solución completa, de la maqueta a producción.',
  ],
  now: [
    { label: 'Aprendiendo', value: 'Shaders y gráficos 3D para la web' },
    { label: 'Construyendo', value: 'Este portafolio, capa por capa' },
    { label: 'Buscando', value: 'Equipos donde el detalle importe' },
  ],
};

export interface Project {
  title: string;
  year: number;
  /** Una o dos frases: qué es, para quién y qué resultado tuvo */
  summary: string;
  stack: string[];
  /** Enlaces opcionales: bórralos si no aplican */
  demo?: string;
  code?: string;
  /** Tono (0–360) del planetoide que representa al proyecto */
  tint: number;
}

export const projectsIntro =
  'Una selección de trabajos recientes. Cada uno resolvió un problema concreto para alguien concreto.';

export const projects: Project[] = [
  {
    title: 'Orión',
    year: 2026,
    summary: 'Plataforma de reservas para estudios creativos: agenda, pagos y recordatorios en un solo lugar. Redujo a la mitad las citas perdidas.',
    stack: ['Astro', 'TypeScript', 'Supabase'],
    demo: 'https://example.com',
    code: 'https://github.com/tu-usuario/orion',
    tint: 28,
  },
  {
    title: 'Vega',
    year: 2025,
    summary: 'Panel de analítica en tiempo real para una tienda en línea, con alertas cuando cae la conversión.',
    stack: ['React', 'D3', 'Node.js'],
    demo: 'https://example.com',
    tint: 205,
  },
  {
    title: 'Lyra',
    year: 2025,
    summary: 'Sitio de lanzamiento con un producto en 3D que se puede girar y personalizar desde el navegador.',
    stack: ['Three.js', 'WebGL', 'Blender'],
    demo: 'https://example.com',
    code: 'https://github.com/tu-usuario/lyra',
    tint: 285,
  },
  {
    title: 'Atlas',
    year: 2024,
    summary: 'App de rutas de senderismo que funciona sin conexión y comparte el recorrido en vivo con tus contactos.',
    stack: ['React Native', 'Expo', 'Mapbox'],
    code: 'https://github.com/tu-usuario/atlas',
    tint: 150,
  },
];

export interface SkillGroup {
  name: string;
  note: string;
  items: string[];
}

export const skillsIntro = 'Las herramientas con las que trabajo a diario, agrupadas como constelaciones.';

export const skills: SkillGroup[] = [
  { name: 'Interfaces', note: 'Lo que ve y toca la gente.', items: ['HTML', 'CSS', 'JavaScript', 'TypeScript', 'React', 'Astro'] },
  { name: 'Movimiento y 3D', note: 'Para que las ideas se entiendan al verlas.', items: ['Three.js', 'WebGL', 'GLSL', 'Blender', 'Figma'] },
  { name: 'Servidor y flujo', note: 'Lo que sostiene todo lo demás.', items: ['Node.js', 'SQL', 'Git', 'Testing', 'Vercel'] },
];

export interface ExperienceItem {
  period: string;
  role: string;
  org: string;
  summary: string;
}

export const experience: ExperienceItem[] = [
  {
    period: '2024 – hoy',
    role: 'Desarrollo frontend',
    org: 'Estudio Nébula',
    summary: 'Construyo interfaces para clientes de comercio y cultura. Lideré la migración a Astro, que redujo el tiempo de carga a la mitad.',
  },
  {
    period: '2022 – 2024',
    role: 'Desarrollo web independiente',
    org: 'Clientes propios',
    summary: 'Sitios y tiendas para pequeños negocios: diseño, desarrollo y mantenimiento, de principio a fin.',
  },
  {
    period: '2021',
    role: 'Formación en desarrollo web',
    org: 'Tu universidad o bootcamp',
    summary: 'Fundamentos de programación, bases de datos y diseño de interfaces. Aquí empezó el viaje.',
  },
];

export const contact = {
  heading: '¿Hablamos?',
  text: 'Escríbeme si tienes un proyecto, una idea a medio formar o una oferta de trabajo. Respondo en menos de dos días.',
};
