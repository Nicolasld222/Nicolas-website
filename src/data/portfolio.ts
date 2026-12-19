/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  TODO EL CONTENIDO DEL PORTAFOLIO VIVE AQUÍ
 *  Cambia textos, proyectos y enlaces en este archivo; los componentes se
 *  actualizan solos. No hace falta tocar nada más para personalizarlo.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Qué se ve detrás de cada sección: la Tierra, solo el cielo o la Luna */
export type SceneKind = 'planet' | 'sky' | 'moon';

export interface Layer {
  /** id de la sección; se usa en los enlaces (#proyectos) */
  id: string;
  /** Nombre de la sección en el menú */
  label: string;
  /** Lugar del viaje donde está la sección */
  place: string;
  /** Distancia a la Tierra en kilómetros (se muestra en km, UA o años luz) */
  km: number;
  /** Qué se ve detrás: la Tierra al principio, la Luna al final y cielo entre las dos */
  scene: SceneKind;
  /** Color de la luz de esa capa: tiñe enlaces, foco y detalles de la sección */
  light: string;
}

const AU = 149_597_870.7; // km en una unidad astronómica
const LY = 9_460_730_472_580.8; // km en un año luz

/**
 * El viaje, de arriba abajo. Las distancias son reales: de la órbita de la Estación Espacial
 * hasta el brazo de Sagitario, y de vuelta a casa: la Luna, el último destino, está a 384.400 km.
 * Si añades una sección nueva, agrégala aquí con scene: 'sky'.
 */
export const layers: Layer[] = [
  { id: 'inicio', label: 'Inicio', place: 'Informacion', km: 400, scene: 'planet', light: '#8ec5ff' },
  { id: 'sobre-mi', label: 'Sobre mí', place: 'Sobre Mi', km: 121 * AU, scene: 'sky', light: '#b9cdea' },
  { id: 'proyectos', label: 'Proyectos', place: 'Proyectos', km: 4.34 * LY, scene: 'sky', light: '#ffe0ab' },
  { id: 'stack', label: 'Stack', place: 'Tecnologias', km: 980 * LY, scene: 'sky', light: '#ffcd86' },
  { id: 'trayectoria', label: 'Trayectoria', place: 'Experiencia', km: 4_600 * LY, scene: 'sky', light: '#ffb56b' },
  { id: 'contacto', label: 'Contacto', place: 'Contacto', km: 384_400, scene: 'moon', light: '#e6e0d2' },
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
  name: 'Nicolas Londoño Diaz',
  role: 'Desarrollo web full stack',
  intro:
    'Desarrollo aplicaciones web con PHP, Laravel, Java y React, y automatizo lo que se pueda automatizar. Baja para recorrer mi trabajo. Cada sección te aleja más de la Tierra, hasta que el viaje da la vuelta y termina en la Luna.',
  /** Déjalo vacío ('') para ocultarlo */
  availability: 'Disponible para nuevas oportunidades',
  email: 'nicolaslondia@gmail.com',
  socials: [{ label: 'GitHub', href: 'https://github.com/Nicolasld222' }],
};

/** Línea de créditos del pie */
export const credits = 'Tierra y Luna: imágenes de NASA';

export const seo = {
  title: 'Nicolas Londoño Diaz | Desarrollador web',
  description:
    'Portafolio de Nicolas Londoño Diaz, desarrollador web full stack en Armenia, Colombia: PHP, Laravel, Java, React y Docker. Proyectos, stack, trayectoria y contacto.',
};

export const about = {
  heading: 'Sobre mí',
  lead: 'Soy desarrollador web en Armenia, Quindío. Construyo aplicaciones completas, de la base de datos a la interfaz.',
  // Dos o tres párrafos cortos: cómo empezaste, qué te mueve y qué te diferencia.
  body: [
    'Estudié Análisis y Desarrollo de Software en el SENA y trabajé durante un año y medio en equipo en Ubik, una plataforma de reservas. Después trabajé como desarrollador en Colchones Happy Sleep, con PHP y Laravel.',
    'Mi herramienta principal es Laravel, y me muevo con comodidad en Java, Spring Boot, React y Go. Aprendo ciberseguridad por mi cuenta y construyo herramientas personales de automatización.',
  ],
  now: [
    { label: 'Aprendiendo', value: 'Ciberseguridad y buenas prácticas en aplicaciones web' },
    { label: 'Construyendo', value: 'ClipFactory, mi herramienta de automatización de video' },
    { label: 'Buscando', value: 'Un equipo donde seguir creciendo como desarrollador' },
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
  /**
   * Captura del proyecto. Guarda el archivo en src/assets/proyectos/ y escribe aquí su nombre.
   * De escritorio, 1600 × 1000 o más, sin el marco del navegador; si es vertical, se enseña como app.
   * Sin imagen se dibuja el espectro del proyecto.
   */
  image?: { file: string; alt: string };
}

export const projectsIntro =
  'Mirar más lejos es mirar más atrás: primero, lo más reciente. Cada proyecto deja su espectro; las líneas oscuras son las tecnologías que usa.';

export const projects: Project[] = [
  {
    title: 'ClipFactory',
    year: 2026,
    summary:
      'Proyecto personal que recorta clips de Twitch y Kick a formato vertical 1080x1920 y los publica solo en YouTube y Meta. Corre en Docker, en Windows y en un servidor propio.',
    stack: ['Go', 'ffmpeg', 'SQLite', 'Docker'],
  },
  {
    title: 'Ubik',
    year: 2025,
    summary:
      'Plataforma web para descubrir moteles, gestionar habitaciones y reservar. Proyecto de formación del SENA, hecho en equipo durante año y medio. Me encargué de servicios REST, autenticación con JWT y parte de la interfaz.',
    stack: ['Java', 'Spring Boot', 'PostgreSQL', 'React', 'Tailwind CSS', 'Docker'],
  },
];

export interface SkillGroup {
  name: string;
  note: string;
  items: string[];
}

export const skillsIntro = 'Las herramientas con las que trabajo, agrupadas como constelaciones.';

export const skills: SkillGroup[] = [
  { name: 'Servidor', note: 'Donde vive la lógica.', items: ['PHP', 'Laravel', 'Java', 'Spring Boot', 'Go'] },
  { name: 'Interfaces', note: 'Lo que ve y toca la gente.', items: ['JavaScript', 'TypeScript', 'React', 'Angular', 'Tailwind CSS'] },
  { name: 'Datos y flujo', note: 'Lo que sostiene todo lo demás.', items: ['MySQL', 'PostgreSQL', 'APIs REST', 'Git', 'Docker'] },
];

export interface ExperienceItem {
  period: string;
  role: string;
  org: string;
  summary: string;
}

export const experience: ExperienceItem[] = [
  {
    period: 'Abril 2026 – Octubre 2026',
    role: 'Desarrollador web',
    org: 'Colchones Happy Sleep, Armenia',
    summary:
      'Contrato de aprendizaje. Desarrollé y mantuve funciones web con PHP y Laravel, diseñé bases de datos en MySQL y PostgreSQL, y conecté sistemas internos con APIs REST.',
  },
  {
    period: '2025 – 2026',
    role: 'Tecnólogo en Análisis y Desarrollo de Software',
    org: 'SENA, Armenia',
    summary: 'Formación con Ubik como proyecto final, trabajando en equipo con Git. Cursos de OpenCode y Claude Code.',
  },
  {
    period: '2022',
    role: 'Bachiller',
    org: 'Institución Educativa CASD, Armenia',
    summary: 'Terminé el bachillerato y empecé a programar.',
  },
];

export const contact = {
  heading: '¿Hablamos?',
  text: 'Escríbeme si tienes un proyecto, una idea a medio formar o una oferta de trabajo. Estoy en Armenia, Quindío, y trabajo en remoto.',
};
