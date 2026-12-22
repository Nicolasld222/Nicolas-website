import { ColorManagement, LinearSRGBColorSpace, MathUtils, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { layerPosition, measurePage, type PageMetrics } from '../../lib/sections';
import { SUNRISE_SECONDS, createEarth } from './earth';
import { createMoon } from './moon';
import { detectQuality, type Quality } from './quality';
import { createSharedUniforms, updateView, type SharedUniforms, type ViewState } from './screen';
import { createNearStars, createStars } from './stars';
import { createTextureLoader, createTextureSlots, disposeTextures, type TextureSlots } from './textures';
import type { Frame, Placement, SpaceObject } from './types';

/** Unidades de mundo que baja la cámara por cada pantalla de scroll */
const UNITS_PER_SCREEN = 46;
/** Campo de visión fijo, en grados */
const FOV = 55;
/** Giro máximo de la cámara con el ratón, en radianes (horizontal y vertical) */
const MAX_YAW = (0.5 * Math.PI) / 180;
const MAX_PITCH = (0.35 * Math.PI) / 180;

export interface SpaceOptions {
  reducedMotion: boolean;
  /** Modo captura: no anima sola; dibuja un fotograma cuando se le pide (para pruebas) */
  capture?: boolean;
}

interface Entry {
  kind: string;
  sectionIndex: number;
  item: SpaceObject;
}

export class SpaceScene {
  /** Se cumple cuando las imágenes están cargadas, o han fallado (la escena sigue con negro) */
  readonly ready: Promise<void>;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 4000);
  private readonly quality: Quality;
  private readonly textures: TextureSlots = createTextureSlots();
  private readonly loader: ReturnType<typeof createTextureLoader>;
  private readonly shared: SharedUniforms = createSharedUniforms();
  private readonly stars: ReturnType<typeof createStars>;
  private readonly nearStars: ReturnType<typeof createNearStars>;
  private readonly entries: Entry[] = [];
  private readonly frame: Frame;
  private readonly view: ViewState = { width: 1, foot: 0.2, compact: false };
  private page: PageMetrics;

  private frameId = 0;
  private lastTime = 0;
  private cameraY = 0;
  private velocity = 0;
  private sunrise = 0;
  private pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
  /** Lo que había en pantalla en el último dibujo: si no cambia nada, no se vuelve a dibujar */
  private drawn = { cameraY: 0, pointerX: 0, pointerY: 0, sunrise: -1, streak: 0 };
  private dirty = true;
  private pixelRatio = 1;
  private pixelRatioCap = 2;
  private slowFrames = 0;
  private lastWidth = 0;
  private lastHeight = 0;
  private lastRatio = 0;
  /** Fotogramas que adaptQuality ignora tras subir una imagen: la subida los alarga y no es lentitud del equipo */
  private skipFrames = 0;
  private moonRequested = false;
  private sampledFrames = 0;
  private busy = false;
  private disposed = false;
  private resizeTimer = 0;
  private resizeObserver?: ResizeObserver;
  private readonly motionScale: number;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly options: SpaceOptions,
  ) {
    // Colores tal cual se escriben en hexadecimal, sin conversiones de espacio de color
    ColorManagement.enabled = false;

    this.quality = detectQuality();
    this.pixelRatioCap = this.quality.maxPixelRatio;
    this.motionScale = options.reducedMotion ? 0.35 : 1;
    this.sunrise = options.reducedMotion || options.capture ? 1 : 0;

    // Sin antialias ni profundidad: los bordes se suavizan en los sombreadores
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: Boolean(options.capture),
    });
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setClearColor(0x02030a, 1);
    this.frame = { camera: this.camera, reducedMotion: options.reducedMotion, sunrise: this.sunrise };

    this.stars = createStars(this.shared, this.quality.stars);
    // Sin movimiento reducido, unas estrellas cercanas dan la sensación de descenso
    this.nearStars = createNearStars(this.shared, Math.round(this.quality.stars / 5));
    this.nearStars.object.visible = !options.reducedMotion;
    this.scene.add(this.stars.object, this.nearStars.object);

    this.page = measurePage();
    this.page.sections.forEach((section, sectionIndex) => {
      const item = this.createObject(section.scene);
      if (!item) return;
      this.entries.push({ kind: section.scene, sectionIndex, item });
      this.scene.add(item.object);
    });

    this.loader = createTextureLoader(
      this.renderer,
      this.textures,
      this.quality,
      () => {
        this.skipFrames = 3;
        this.dirty = true;
        this.wake();
      },
      () => this.disposed,
    );
    this.ready = this.loadImages();
    this.resize();
    this.bindEvents();
  }

  /** Portada primero; la Luna llega aparte, cuando Contacto está cerca (en captura, antes de dibujar) */
  private async loadImages() {
    await this.loader.ground();
    if (this.options.capture) {
      await this.loader.moon();
    }
  }

  private whenIdle(task: () => void) {
    const run = () => !this.disposed && task();
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 2000 });
    else window.setTimeout(run, 200);
  }

  /** La Luna se pide cuando Contacto queda a menos de dos pantallas */
  private checkMoon() {
    if (this.moonRequested) return;
    const last = this.page.sections[this.page.sections.length - 1];
    if (!last || last.center - window.scrollY > 2 * this.page.viewport) return;
    this.moonRequested = true;
    this.whenIdle(() => void this.loader.moon());
  }

  /** Cada tipo de sección tiene su objeto: la Tierra (`planet`) o la Luna (`moon`); las secciones centrales (`sky`) no llevan ninguno. Añade aquí los tuyos. */
  private createObject(kind: string): SpaceObject | null {
    switch (kind) {
      case 'planet':
        return createEarth(this.textures, this.shared);
      case 'moon':
        return createMoon(this.textures);
      default:
        return null;
    }
  }

  start() {
    if (this.frameId || this.options.capture) return;
    this.lastTime = performance.now();
    this.frameId = requestAnimationFrame(this.loop);
  }

  /** Reanuda el bucle si estaba parado */
  private wake() {
    if (!this.frameId && !document.hidden) this.start();
  }

  stop() {
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
  }

  /**
   * Dibuja un fotograma con la cámara ya en su sitio (lo usan las pruebas automáticas).
   * Los datos de `options` se aceptan por compatibilidad: nada se anima con el tiempo.
   */
  renderNow(_options: { time?: number; velocity?: number } = {}) {
    this.dirty = true;
    this.step(0, true);
    this.renderer.render(this.scene, this.camera);
  }

  private readonly loop = (now: number) => {
    this.frameId = requestAnimationFrame(this.loop);
    const delta = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    this.checkMoon();
    const changed = this.step(delta, false);
    if (!changed) {
      // Nada se mueve y nada depende del tiempo: se para hasta que el scroll, el ratón o el tamaño lo despierten
      this.busy = false;
      this.stop();
      return;
    }
    this.renderer.render(this.scene, this.camera);
    if (this.skipFrames > 0) this.skipFrames--;
    else if (changed && this.busy) this.adaptQuality(delta);
    this.busy = changed;
  };

  private targetCameraY() {
    return -(window.scrollY / window.innerHeight) * UNITS_PER_SCREEN * this.motionScale;
  }

  /** Avanza la cámara y coloca los objetos. Devuelve false si lo que se ve sería idéntico al último dibujo */
  private step(delta: number, snap: boolean) {
    const { camera, pointer, drawn } = this;

    // Cámara: sigue al scroll con un pequeño amortiguado
    const previousY = this.cameraY;
    this.cameraY = snap ? this.targetCameraY() : MathUtils.damp(this.cameraY, this.targetCameraY(), 8, delta);
    this.velocity = snap ? 0 : delta > 0 ? MathUtils.damp(this.velocity, (this.cameraY - previousY) / delta, 6, delta) : this.velocity;
    // Con scroll rápido las cercanas se estiran en estelas
    const streak = this.options.reducedMotion ? 0 : Math.min(Math.max(Math.abs(this.velocity) - 9, 0) * 0.04, 9);
    pointer.x = snap ? pointer.x : MathUtils.damp(pointer.x, pointer.targetX, 2.5, delta);
    pointer.y = snap ? pointer.y : MathUtils.damp(pointer.y, pointer.targetY, 2.5, delta);
    if (this.sunrise < 1) this.sunrise = Math.min(1, this.sunrise + delta / SUNRISE_SECONDS);

    const changed =
      this.dirty ||
      Math.abs(this.cameraY - drawn.cameraY) > 2e-4 ||
      Math.abs(pointer.x - drawn.pointerX) > 1e-4 ||
      Math.abs(pointer.y - drawn.pointerY) > 1e-4 ||
      this.sunrise !== drawn.sunrise ||
      Math.abs(streak - drawn.streak) > 1e-3;
    if (!changed) return false;
    this.dirty = false;
    drawn.cameraY = this.cameraY;
    drawn.pointerX = pointer.x;
    drawn.pointerY = pointer.y;
    drawn.sunrise = this.sunrise;
    drawn.streak = streak;

    // El ratón solo gira la cámara un poco; no la desplaza
    camera.position.set(0, this.cameraY, 0);
    camera.rotation.set(-pointer.y * MAX_PITCH, -pointer.x * MAX_YAW, 0);

    // El velo y las estrellas usan la posición suavizada de la cámara, no el scroll: así van sincronizados con los cuerpos
    const screens = -this.cameraY / (UNITS_PER_SCREEN * this.motionScale);
    const position = layerPosition(screens * this.page.viewport, this.page.sections);
    const gain = updateView(this.shared, position, this.page.sections.length, this.view);
    this.stars.setGain(gain);
    this.nearStars.update(camera.position.y, streak);

    this.frame.sunrise = this.sunrise;
    for (const { item } of this.entries) item.update?.(this.frame);
    return true;
  }

  /** Si el dispositivo no llega a ~45 fps, baja la resolución del lienzo */
  private adaptQuality(delta: number) {
    if (delta <= 0) return;
    this.sampledFrames++;
    if (delta > 1 / 45) this.slowFrames++;
    if (this.sampledFrames < 30) return;
    if (this.slowFrames > 15 && this.pixelRatioCap > 0.6) {
      this.pixelRatioCap = Math.max(0.6, Math.min(this.pixelRatio, this.pixelRatioCap) - 0.5);
      this.resize();
    }
    this.sampledFrames = 0;
    this.slowFrames = 0;
  }

  private layout() {
    this.page = measurePage();
    const viewport = this.page.viewport;
    const { aspect, view } = { aspect: this.camera.aspect, view: this.view };
    const tanHalf = Math.tan(MathUtils.degToRad(FOV / 2));
    const compact = aspect < 0.85;

    view.width = window.innerWidth;
    view.compact = compact;
    // 7,5 rem (el pie de página en móvil) expresados en la escala de pantalla, de -1 a 1
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    view.foot = (2 * 7.5 * rem) / (this.canvas.clientHeight || window.innerHeight);

    for (const { sectionIndex, item } of this.entries) {
      const section = this.page.sections[sectionIndex];
      if (!section) continue;
      const placement: Placement = {
        anchorY: -(section.center / viewport) * UNITS_PER_SCREEN * this.motionScale,
        aspect,
        width: this.canvas.clientWidth || window.innerWidth,
        height: this.canvas.clientHeight || window.innerHeight,
        tanHalf,
        compact,
        unitsPerScreen: UNITS_PER_SCREEN * this.motionScale,
      };
      item.place(placement);
    }
    this.stars.setSize(Math.max(this.pixelRatio, 1) * (compact ? 0.8 : 1));
    this.nearStars.setView(tanHalf, aspect, (this.canvas.clientHeight || window.innerHeight) * this.pixelRatio / 2 / tanHalf, this.pixelRatio);
  }

  private resize() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, this.pixelRatioCap);
    // Si el lienzo no cambió, solo cambió la altura del contenido: basta recolocar los objetos
    if (width === this.lastWidth && height === this.lastHeight && ratio === this.lastRatio) {
      this.layout();
      this.dirty = true;
      this.wake();
      return;
    }
    this.lastWidth = width;
    this.lastHeight = height;
    this.lastRatio = ratio;
    this.pixelRatio = ratio;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.layout();
    // Cambiar el tamaño del lienzo lo borra: hay que dibujar de nuevo aunque todo esté quieto
    this.dirty = true;
    this.wake();
  }

  private readonly onResize = () => {
    window.clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => this.resize(), 150);
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    this.wake();
    this.pointer.targetX = (event.clientX / window.innerWidth) * 2 - 1;
    this.pointer.targetY = (event.clientY / window.innerHeight) * 2 - 1;
  };

  private readonly onScroll = () => this.wake();

  private readonly onVisibility = () => {
    if (document.hidden) this.stop();
    else {
      // Al volver de una pestaña oculta el lienzo puede haberse borrado
      this.dirty = true;
      this.start();
    }
  };

  private readonly onContextLost = (event: Event) => {
    event.preventDefault();
    this.stop();
    this.loader.lose();
    document.documentElement.classList.add('no-webgl');
  };

  /** Three.js recupera su estado solo; aquí se quita el respaldo, se vuelven a pedir las imágenes y se retoma el bucle */
  private readonly onContextRestored = () => {
    document.documentElement.classList.remove('no-webgl');
    this.skipFrames = 3;
    this.dirty = true;
    void this.loader.reload();
    this.wake();
  };

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('scroll', this.onScroll, { passive: true });
    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibility);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    // Si cambia la altura del contenido (fuentes, imágenes…), se recolocan los objetos
    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(document.body);
  }

  dispose() {
    this.disposed = true;
    this.stop();
    window.clearTimeout(this.resizeTimer);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('scroll', this.onScroll);
    window.removeEventListener('pointermove', this.onPointerMove);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.resizeObserver?.disconnect();
    this.entries.forEach(({ item }) => item.dispose());
    this.stars.dispose();
    this.nearStars.dispose();
    disposeTextures(this.textures);
    this.renderer.dispose();
  }
}
