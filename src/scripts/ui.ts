/**
 * Interfaz: scroll suave, navegación, medidor de distancia, color de la capa,
 * menú móvil y botón de copiar correo. La escena 3D va aparte (space/).
 */
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { layers } from '../data/portfolio';
import { formatDistance } from '../lib/distance';
import { clamp, layerPosition, measurePage, type PageMetrics } from '../lib/sections';

const root = document.documentElement;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ── Scroll suave con rueda y trackpad (en pantallas táctiles se mantiene el nativo) ── */
const lenis = reducedMotion ? null : new Lenis({ autoRaf: true, lerp: 0.085, wheelMultiplier: 0.9 });

/* ── Enlaces internos: viaje animado hasta la sección ── */
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function travelTo(target: HTMLElement) {
  if (lenis) {
    const screens = Math.abs(target.getBoundingClientRect().top) / window.innerHeight;
    lenis.scrollTo(target, { duration: clamp(0.9 + screens * 0.28, 1, 2.8), easing: easeInOutCubic });
  } else {
    target.scrollIntoView({ block: 'start' });
  }
  target.focus({ preventScroll: true });
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]');
  if (!link) return;
  const id = decodeURIComponent(link.hash.slice(1));
  const target = id ? document.getElementById(id) : null;
  if (!target) return;
  event.preventDefault();
  closeMenu(false);
  try {
    history.pushState(null, '', `#${id}`);
  } catch {
    // Algunos entornos (iframes aislados) no permiten cambiar la URL; el viaje sigue igual
  }
  travelTo(target);
});

/* ── Medidor de distancia, luz de la capa y sección activa ── */
const readouts = Array.from(document.querySelectorAll<HTMLElement>('[data-depth-readout]'));
const ticks = Array.from(document.querySelectorAll<HTMLElement>('[data-gauge-tick]'));
const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-nav]'));
// Las variables CSS se escriben solo en los elementos que las usan: en <html> se heredarían y cada fotograma
// de scroll recalcularía el estilo de toda la página
const lightTargets = Array.from(document.querySelectorAll<HTMLElement>('.header, .gauge, .menu'));
const gauge = document.querySelector<HTMLElement>('.gauge');
const gaugeVisible = window.matchMedia('(min-width: 1240px)');
const layerById = new Map(layers.map((layer) => [layer.id, layer]));

let page: PageMetrics = measurePage();
let distances: number[] = [];
let lights: [number, number, number][] = [];
let lastReadout = '';
let lastLight = '';
let lastActive = -1;
let lastTick = -1;
let frameRequested = false;

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function measure() {
  page = measurePage();
  distances = page.sections.map((section) => layerById.get(section.id)?.km ?? 1);
  lights = page.sections.map((section) => hexToRgb(layerById.get(section.id)?.light ?? '#8ec5ff'));
  // Cada marca del medidor se coloca donde su sección queda centrada en pantalla
  for (const section of page.sections) {
    const tick = ticks.find((item) => item.dataset.gaugeTick === section.id);
    tick?.style.setProperty('--at', (section.center / page.maxScroll).toFixed(4));
  }
  lastActive = -1;
  lastTick = -1;
  update();
}

function update() {
  frameRequested = false;
  const count = page.sections.length;
  if (!count) return;

  const scrollY = window.scrollY;
  const position = layerPosition(scrollY, page.sections);
  const from = Math.min(Math.floor(position), count - 1);
  const to = Math.min(from + 1, count - 1);
  const t = position - from;

  // La distancia cambia de forma exponencial entre capas (crece hasta el brazo de Sagitario y vuelve a la Luna): sin saltos
  // La lectura vale exactamente la distancia de la capa mientras su sección está en pantalla
  // (en las secciones altas, de que asoma su título a que se ve su final) y ±15 % alrededor
  const a = Math.log(distances[from] ?? 1);
  const b = Math.log(distances[to] ?? 1);
  const near = page.viewport * 0.15;
  const last = page.sections[from];
  const next = page.sections[to];
  const start = last ? Math.max(last.center, last.top + last.height - page.viewport) + near : 0;
  const end = next ? Math.min(next.center, next.top) - near : 0;
  const k = end > start ? clamp((scrollY - start) / (end - start), 0, 1) : t;
  const readout = formatDistance(Math.exp(a + (b - a) * k));
  if (readout !== lastReadout) {
    readouts.forEach((element) => (element.textContent = readout));
    lastReadout = readout;
  }

  // La luz de la interfaz se mezcla entre la capa de arriba y la de abajo
  const lightA = lights[from] ?? [142, 197, 255];
  const lightB = lights[to] ?? lightA;
  const light = `rgb(${lightA.map((value, i) => Math.round(value + ((lightB[i] ?? value) - value) * t)).join(' ')})`;
  if (light !== lastLight) {
    lightTargets.forEach((element) => element.style.setProperty('--light', light));
    lastLight = light;
  }

  if (gauge && gaugeVisible.matches) gauge.style.setProperty('--descent', clamp(scrollY / page.maxScroll, 0, 1).toFixed(4));
  root.classList.toggle('is-scrolled', scrollY > 24);

  const active = Math.round(position);
  if (active !== lastActive) {
    lastActive = active;
    const activeId = page.sections[active]?.id;
    navLinks.forEach((link) => {
      if (link.dataset.nav === activeId) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  }

  // El rótulo del medidor cambia a la vez que el valor: cuando la lectura ya está más cerca de la capa siguiente
  const marked = k >= 0.5 ? to : from;
  if (marked !== lastTick) {
    lastTick = marked;
    const markedId = page.sections[marked]?.id;
    ticks.forEach((tick) => tick.classList.toggle('is-active', tick.dataset.gaugeTick === markedId));
  }
}

function requestUpdate() {
  if (frameRequested) return;
  frameRequested = true;
  requestAnimationFrame(update);
}

let measureTimer = 0;
const requestMeasure = () => {
  window.clearTimeout(measureTimer);
  measureTimer = window.setTimeout(measure, 150);
};

window.addEventListener('scroll', requestUpdate, { passive: true });
window.addEventListener('resize', requestMeasure);
new ResizeObserver(requestMeasure).observe(document.body);
void document.fonts?.ready.then(measure);
measure();

/* ── Menú en móvil ── */
const menu = document.querySelector<HTMLElement>('[data-menu]');
const menuButton = document.querySelector<HTMLButtonElement>('[data-menu-button]');
let menuOpen = false;
let menuTimer = 0;

function openMenu() {
  if (!menu || !menuButton || menuOpen) return;
  menuOpen = true;
  window.clearTimeout(menuTimer);
  menu.hidden = false;
  requestAnimationFrame(() => root.classList.add('menu-open'));
  menuButton.setAttribute('aria-expanded', 'true');
  menuButton.textContent = 'Cerrar';
  lenis?.stop();
  menu.querySelector<HTMLAnchorElement>('a')?.focus();
}

function closeMenu(restoreFocus = true) {
  if (!menu || !menuButton || !menuOpen) return;
  menuOpen = false;
  root.classList.remove('menu-open');
  menuButton.setAttribute('aria-expanded', 'false');
  menuButton.textContent = 'Menú';
  lenis?.start();
  menuTimer = window.setTimeout(() => {
    if (!menuOpen) menu.hidden = true;
  }, 300);
  if (restoreFocus) menuButton.focus();
}

menuButton?.addEventListener('click', () => (menuOpen ? closeMenu() : openMenu()));

document.addEventListener('keydown', (event) => {
  if (!menuOpen || !menu || !menuButton) return;
  if (event.key === 'Escape') {
    closeMenu();
    return;
  }
  // Mantiene el foco dentro del menú abierto
  if (event.key === 'Tab') {
    const focusable = [menuButton, ...Array.from(menu.querySelectorAll<HTMLAnchorElement>('a'))];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
});

/* ── Copiar el correo ── */
document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((button) => {
  const label = button.querySelector<HTMLElement>('[data-copy-label]') ?? button;
  const original = label.textContent ?? '';
  let timer = 0;
  button.addEventListener('click', async () => {
    const value = button.dataset.copy ?? '';
    try {
      await navigator.clipboard.writeText(value);
      label.textContent = 'Copiado';
      button.dataset.copied = '';
    } catch {
      // Sin permiso para el portapapeles: se muestra el correo para copiarlo a mano
      label.textContent = value;
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      label.textContent = original;
      delete button.dataset.copied;
    }, 2600);
  });
});
