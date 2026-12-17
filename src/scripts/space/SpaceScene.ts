import { ColorManagement, LinearSRGBColorSpace, MathUtils, PerspectiveCamera, Scene, WebGLRenderer, type DataTexture } from 'three';
import { measurePage, clamp, type PageMetrics } from '../../lib/sections';
import { createAsteroids } from './asteroids';
import { createBackground } from './background';
import { createBlackHole } from './blackhole';
import { createNebula } from './nebula';
import { createNoiseTexture } from './noise';
import { createEarth, createMoon, createRingedPlanet } from './planets';
import { detectQuality, type Quality } from './quality';
import { createStars } from './stars';
import type { Frame, Placement, SpaceObject } from './types';

/** Unidades de mundo que baja la cámara por cada pantalla de scroll */
const UNITS_PER_SCREEN = 46;
/** Campo de visión en reposo y máximo extra al hacer scroll rápido ("warp") */
const BASE_FOV = 55;
const WARP_FOV = 7;

export interface SpaceOptions {
  reducedMotion: boolean;
  /** Modo captura: no anima sola; dibuja un fotograma cuando se le pide (para pruebas) */
  capture?: boolean;
}

interface Entry {
  sectionIndex: number;
  item: SpaceObject;
}

export class SpaceScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(BASE_FOV, 1, 0.1, 4000);
  private readonly quality: Quality;
  private readonly noise: DataTexture;
  private readonly background: ReturnType<typeof createBackground>;
  private readonly stars: ReturnType<typeof createStars>;
  private readonly entries: Entry[] = [];
  private page: PageMetrics;

  private frameId = 0;
  private lastTime = 0;
  private time = 0;
  private cameraY = 0;
  private velocity = 0;
  private sunrise = 0;
  private pointer = { x: 0, y: 0, targetX: 0, targetY: 0, lastMove: 0 };
  private pixelRatio = 1;
  private pixelRatioCap = 2;
  private slowFrames = 0;
  private sampledFrames = 0;
  private skipNext = false;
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

    this.renderer = new WebGLRenderer({
      canvas,
      antialias: window.devicePixelRatio < 2,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: Boolean(options.capture),
    });
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setClearColor(0x02030a, 1);

    this.noise = createNoiseTexture(256);
    this.background = createBackground(this.noise);
    this.stars = createStars(this.quality.stars);
    this.scene.add(this.background.mesh, this.stars.object);

    this.page = measurePage();
    this.page.sections.forEach((section, sectionIndex) => {
      const item = this.createObject(section.scene);
      if (!item) return;
      this.entries.push({ sectionIndex, item });
      this.scene.add(item.object);
    });

    this.resize();
    this.bindEvents();
  }

  /** Cada tipo de sección tiene su objeto. Añade aquí los tuyos. */
  private createObject(kind: string): SpaceObject | null {
    switch (kind) {
      case 'planet':
        return createEarth(this.quality);
      case 'moon':
        return createMoon(this.quality);
      case 'asteroids':
        return createAsteroids(this.quality.asteroids);
      case 'ringed':
        return createRingedPlanet(this.quality, this.noise);
      case 'nebula':
        return createNebula(this.noise, this.quality.nebulaClouds);
      case 'blackhole':
        return createBlackHole(this.noise);
      default:
        return null;
    }
  }

  start() {
    if (this.frameId || this.options.capture) return;
    this.lastTime = performance.now();
    this.frameId = requestAnimationFrame(this.loop);
  }

  stop() {
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
  }

  /** Dibuja un fotograma con la cámara ya en su sitio (lo usan las pruebas automáticas) */
  renderNow(options: { time?: number; velocity?: number } = {}) {
    this.cameraY = this.targetCameraY();
    this.velocity = options.velocity ?? 0;
    this.time = options.time ?? this.time;
    this.step(0, true);
    this.renderer.render(this.scene, this.camera);
  }

  private readonly loop = (now: number) => {
    this.frameId = requestAnimationFrame(this.loop);

    // Si nada se mueve, se dibuja a la mitad de frecuencia para ahorrar batería
    const idle = this.isIdle(now);
    if (idle) {
      this.skipNext = !this.skipNext;
      if (this.skipNext) return;
    }
    const delta = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    this.step(delta, false);
    this.renderer.render(this.scene, this.camera);
    if (!idle) this.adaptQuality(delta);
  };

  private targetCameraY() {
    return -(window.scrollY / window.innerHeight) * UNITS_PER_SCREEN * this.motionScale;
  }

  private step(delta: number, snap: boolean) {
    const { camera, options } = this;
    this.time += delta;

    // Cámara: sigue al scroll con un pequeño amortiguado
    const previousY = this.cameraY;
    this.cameraY = snap ? this.targetCameraY() : MathUtils.damp(this.cameraY, this.targetCameraY(), 8, delta);
    if (!snap && delta > 0) {
      this.velocity = MathUtils.damp(this.velocity, (this.cameraY - previousY) / delta, 6, delta);
    }
    const speed = Math.abs(this.velocity);

    // Paralaje con el ratón
    this.pointer.x = MathUtils.damp(this.pointer.x, this.pointer.targetX, 2.5, delta);
    this.pointer.y = MathUtils.damp(this.pointer.y, this.pointer.targetY, 2.5, delta);
    camera.position.set(this.pointer.x * 1.6, this.cameraY - this.pointer.y * 0.9, 0);
    camera.rotation.set(-this.pointer.y * 0.012, -this.pointer.x * 0.02, 0);

    // Al ir rápido, el campo de visión se abre un poco (sensación de velocidad)
    const fov = BASE_FOV + (options.reducedMotion ? 0 : Math.min(speed * 0.03, WARP_FOV));
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    // Amanecer al cargar
    if (this.sunrise < 1) this.sunrise = Math.min(1, this.sunrise + delta / 3.2);
    const sunrise = 1 - Math.pow(1 - this.sunrise, 3);

    // El cielo lejano usa la posición suavizada de la cámara para ir sincronizado con las estrellas
    const screens = -this.cameraY / (UNITS_PER_SCREEN * this.motionScale);
    const progress = clamp((screens * this.page.viewport) / this.page.maxScroll, 0, 1);
    this.background.update(progress, screens);
    const streak = options.reducedMotion ? 0 : Math.min(Math.max(speed - 9, 0) * 0.04, 9);
    this.stars.update(camera.position.y, this.time, streak, options.reducedMotion ? 0 : 1);

    const frame: Frame = {
      time: this.time,
      delta,
      camera,
      velocity: this.velocity,
      reducedMotion: options.reducedMotion,
      sunrise,
    };
    for (const entry of this.entries) entry.item.update?.(frame);
  }

  private isIdle(now: number) {
    return Math.abs(this.velocity) < 0.25 && this.sunrise >= 1 && now - this.pointer.lastMove > 1500;
  }

  /** Si el dispositivo no llega a ~45 fps, baja la resolución del lienzo */
  private adaptQuality(delta: number) {
    if (delta <= 0) return;
    this.sampledFrames++;
    if (delta > 1 / 45) this.slowFrames++;
    if (this.sampledFrames < 90) return;
    if (this.slowFrames > 45 && this.pixelRatioCap > 0.75) {
      this.pixelRatioCap = Math.max(0.75, Math.min(this.pixelRatio, this.pixelRatioCap) - 0.25);
      this.resize();
    }
    this.sampledFrames = 0;
    this.slowFrames = 0;
  }

  private layout() {
    this.page = measurePage();
    const viewport = this.page.viewport;
    const aspect = this.camera.aspect;
    const tanHalf = Math.tan(MathUtils.degToRad(BASE_FOV / 2));
    const compact = aspect < 0.85;

    for (const { sectionIndex, item } of this.entries) {
      const section = this.page.sections[sectionIndex];
      if (!section) continue;
      const placement: Placement = {
        anchorY: -(section.center / viewport) * UNITS_PER_SCREEN * this.motionScale,
        spanY: (section.height / viewport) * UNITS_PER_SCREEN * this.motionScale,
        aspect,
        tanHalf,
        compact,
        unitsPerScreen: UNITS_PER_SCREEN * this.motionScale,
      };
      item.place(placement);
    }
  }

  private resize() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.pixelRatioCap);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    const bufferHeight = height * this.pixelRatio;
    const tanHalf = Math.tan(MathUtils.degToRad(BASE_FOV / 2));
    const wrapTanHalf = Math.tan(MathUtils.degToRad((BASE_FOV + WARP_FOV) / 2));
    this.background.resize(width * this.pixelRatio, bufferHeight);
    this.stars.setView(wrapTanHalf, this.camera.aspect, bufferHeight / 2 / tanHalf, this.pixelRatio);
    this.layout();
  }

  private readonly onResize = () => {
    window.clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => this.resize(), 150);
  };

  private readonly onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    this.pointer.targetX = (event.clientX / window.innerWidth) * 2 - 1;
    this.pointer.targetY = (event.clientY / window.innerHeight) * 2 - 1;
    this.pointer.lastMove = performance.now();
  };

  private readonly onVisibility = () => {
    if (document.hidden) this.stop();
    else this.start();
  };

  private readonly onContextLost = (event: Event) => {
    event.preventDefault();
    this.stop();
    document.documentElement.classList.add('no-webgl');
  };

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibility);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    // Si cambia la altura del contenido (fuentes, imágenes…), se recolocan los objetos
    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(document.body);
  }

  dispose() {
    this.stop();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointermove', this.onPointerMove);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.resizeObserver?.disconnect();
    this.entries.forEach(({ item }) => item.dispose());
    this.background.dispose();
    this.stars.dispose();
    this.noise.dispose();
    this.renderer.dispose();
  }
}
