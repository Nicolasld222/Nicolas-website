// Inclinación mínima de las ventanas de proyecto con el ratón.
// Solo con puntero fino y sin «reducir movimiento»; el resto ve el cristal estático.
const query = (q: string) => window.matchMedia(q);
const fine = query('(hover: hover) and (pointer: fine)');
const calm = query('(prefers-reduced-motion: reduce)');

let target = { x: 0, y: 0 };
let current = { x: 0, y: 0 };
let stage: HTMLElement | null = null; // pantalla bajo el cursor
let windowEl: HTMLElement | null = null; // ventana que se inclina
let box: DOMRect | null = null; // medidas de la pantalla activa, en caché
let frame = 0;

const enabled = () => fine.matches && !calm.matches;

function tick() {
  frame = 0;
  if (!windowEl || document.hidden) return;
  current.x += (target.x - current.x) * 0.12;
  current.y += (target.y - current.y) * 0.12;
  const done = Math.abs(target.x - current.x) < 0.001 && Math.abs(target.y - current.y) < 0.001;
  if (done) current = { ...target };
  windowEl.style.setProperty('--rx', current.x.toFixed(4));
  windowEl.style.setProperty('--ry', current.y.toFixed(4));
  if (!done) {
    frame = requestAnimationFrame(tick);
  } else if (target.x === 0 && target.y === 0) {
    windowEl.classList.remove('is-tilting');
    windowEl = null;
  }
}

function request() {
  if (!frame) frame = requestAnimationFrame(tick);
}

function onMove(event: PointerEvent) {
  if (!enabled() || !(event.target instanceof Element)) return;
  const over = event.target.closest<HTMLElement>('.project__stage:not(.project__stage--plate)');
  if (!over) return;
  const next = over.querySelector<HTMLElement>('.project__window');
  if (!next) return;
  if (windowEl && windowEl !== next) reset(windowEl);
  if (over !== stage || !box) box = over.getBoundingClientRect();
  stage = over;
  windowEl = next;
  windowEl.classList.add('is-tilting');
  target = {
    x: Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width) * 2 - 1)),
    y: Math.max(-1, Math.min(1, ((event.clientY - box.top) / box.height) * 2 - 1)),
  };
  request();
}

// Al cambiar de ventana, la anterior se queda quieta de golpe
function reset(el: HTMLElement) {
  el.classList.remove('is-tilting');
  el.style.removeProperty('--rx');
  el.style.removeProperty('--ry');
  current = { x: 0, y: 0 };
}

function onLeave(event: PointerEvent) {
  if (!stage || !(event.target instanceof Element)) return;
  const left = event.target.closest('.project__stage');
  if (left !== stage || (event.relatedTarget instanceof Node && stage.contains(event.relatedTarget))) return;
  target = { x: 0, y: 0 };
  request();
}

function stop() {
  box = null;
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  if (windowEl) reset(windowEl);
  windowEl = stage = null;
  target = { x: 0, y: 0 };
}

document.addEventListener('pointermove', onMove, { passive: true });
document.addEventListener('pointerout', onLeave, { passive: true });
document.addEventListener('visibilitychange', () => (document.hidden ? stop() : undefined));
calm.addEventListener('change', () => calm.matches && stop());
fine.addEventListener('change', () => !fine.matches && stop());
// Al hacer scroll las medidas cambian: se vuelven a tomar en el siguiente movimiento
document.addEventListener('scroll', () => (box = null), { passive: true, capture: true });
