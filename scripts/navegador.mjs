/**
 * Maneja el Chrome, Edge o Brave que ya tengas instalado, sin ventana y sin dependencias.
 * Lo usan `capturas.mjs` y las pruebas que escriba el tester:
 *
 *   import { abrirNavegador } from './navegador.mjs';
 *   const navegador = await abrirNavegador();
 *   const pagina = await navegador.abrirPagina({ ancho: 390, alto: 844, movil: true });
 *   await pagina.ir('http://localhost:4330/');
 *   await pagina.clic('[data-menu-button]');
 *   await pagina.tecla('Escape');
 *   console.log(await pagina.evaluar('document.title'), pagina.problemas);
 *   await navegador.cerrar();
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function buscarNavegador() {
  const { PROGRAMFILES = '', 'PROGRAMFILES(X86)': X86 = '', LOCALAPPDATA = '', CHROME_PATH } = process.env;
  const rutas = [
    CHROME_PATH,
    `${PROGRAMFILES}/Google/Chrome/Application/chrome.exe`,
    `${X86}/Google/Chrome/Application/chrome.exe`,
    `${LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
    `${X86}/Microsoft/Edge/Application/msedge.exe`,
    `${PROGRAMFILES}/Microsoft/Edge/Application/msedge.exe`,
    `${PROGRAMFILES}/BraveSoftware/Brave-Browser/Application/brave.exe`,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  const ruta = rutas.find((candidata) => candidata && existsSync(candidata));
  if (!ruta) throw new Error('No encuentro Chrome, Edge ni Brave. Indica la ruta en la variable CHROME_PATH.');
  return ruta;
}

/** Cliente mínimo del protocolo de Chrome DevTools (usa el WebSocket que trae Node) */
async function conectar(direccion) {
  const socket = new WebSocket(direccion);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('No se pudo conectar con el navegador')), { once: true });
  });
  let ultimoId = 0;
  const pendientes = new Map();
  const oyentes = [];
  socket.addEventListener('message', ({ data }) => {
    const mensaje = JSON.parse(data);
    if (!mensaje.id) {
      for (const oyente of oyentes) oyente(mensaje);
      return;
    }
    const { resolve, reject } = pendientes.get(mensaje.id) ?? {};
    pendientes.delete(mensaje.id);
    if (mensaje.error) reject?.(new Error(mensaje.error.message));
    else resolve?.(mensaje.result);
  });
  return {
    enviar: (method, params = {}, sessionId = undefined) =>
      new Promise((resolve, reject) => {
        const id = ++ultimoId;
        pendientes.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      }),
    alRecibir: (oyente) => oyentes.push(oyente),
  };
}

/** Abre el navegador con un perfil temporal propio: no toca tus pestañas, sesiones ni extensiones */
export async function abrirNavegador({ sinWebgl = false } = {}) {
  const perfil = mkdtempSync(path.join(tmpdir(), 'capturas-'));
  const proceso = spawn(
    buscarNavegador(),
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${perfil}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--mute-audio',
      ...(sinWebgl ? ['--disable-gpu', '--disable-webgl', '--disable-3d-apis'] : ['--ignore-gpu-blocklist']),
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  const direccion = await new Promise((resolve, reject) => {
    let registro = '';
    proceso.stderr.on('data', (trozo) => {
      registro += trozo;
      const encontrada = registro.match(/DevTools listening on (ws:\/\/\S+)/);
      if (encontrada) resolve(encontrada[1]);
    });
    proceso.on('exit', () => reject(new Error(`El navegador se cerró antes de tiempo:\n${registro}`)));
    setTimeout(() => reject(new Error('El navegador no respondió en 20 s')), 20_000).unref();
  });
  const cliente = await conectar(direccion);

  return {
    abrirPagina: (opciones) => abrirPagina(cliente, opciones),
    async cerrar() {
      const cerrado = new Promise((resolve) => proceso.once('exit', resolve));
      await Promise.race([cliente.enviar('Browser.close').catch(() => {}), esperar(2000)]);
      await Promise.race([cerrado, esperar(4000)]);
      if (proceso.exitCode === null) proceso.kill();
      try {
        rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        // Windows puede tardar en soltar el perfil; queda en la carpeta temporal y no molesta
      }
    },
  };
}

const CODIGOS = { Tab: 9, Enter: 13, Escape: 27, End: 35, Home: 36, PageDown: 34, ArrowDown: 40, ArrowUp: 38 };

async function abrirPagina(cliente, { ancho = 1440, alto = 900, movil = false, escala, movimientoReducido = false } = {}) {
  const { targetId } = await cliente.enviar('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cliente.enviar('Target.attachToTarget', { targetId, flatten: true });
  const enviar = (method, params) => cliente.enviar(method, params, sessionId);
  const problemas = [];
  let alCargar = () => {};

  cliente.alRecibir((mensaje) => {
    if (mensaje.sessionId !== sessionId) return;
    const { method, params } = mensaje;
    if (method === 'Page.loadEventFired') alCargar();
    if (method === 'Runtime.exceptionThrown') {
      const { exceptionDetails: detalle } = params;
      problemas.push(`excepción: ${detalle.exception?.description ?? detalle.text}`);
    }
    if (method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(params.type)) {
      problemas.push(`consola (${params.type}): ${params.args.map((arg) => arg.value ?? arg.description).join(' ')}`);
    }
    if (method === 'Log.entryAdded' && params.entry.level === 'error') {
      problemas.push(`registro: ${params.entry.text} ${params.entry.url ?? ''}`);
    }
    if (method === 'Network.responseReceived' && params.response.status >= 400) {
      problemas.push(`HTTP ${params.response.status}: ${params.response.url}`);
    }
    if (method === 'Network.loadingFailed' && !params.canceled) problemas.push(`no cargó: ${params.errorText}`);
  });

  for (const dominio of ['Page', 'Runtime', 'Log', 'Network']) await enviar(`${dominio}.enable`);
  await enviar('Emulation.setDeviceMetricsOverride', {
    width: ancho,
    height: alto,
    deviceScaleFactor: escala ?? (movil ? 2 : 1),
    mobile: movil,
  });
  if (movil) await enviar('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  if (movimientoReducido) {
    await enviar('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  }

  const evaluar = async (expresion) => {
    const salida = await enviar('Runtime.evaluate', { expression: expresion, awaitPromise: true, returnByValue: true });
    if (salida.exceptionDetails) {
      throw new Error(salida.exceptionDetails.exception?.description ?? salida.exceptionDetails.text);
    }
    return salida.result.value;
  };

  return {
    /** Errores de consola, excepciones y recursos que no cargaron desde que se abrió la página */
    problemas,
    /** Orden directa del protocolo DevTools, para lo que no cubran los demás métodos */
    enviar,
    /** Ejecuta JavaScript en la página y devuelve el resultado (admite promesas) */
    evaluar,
    async ir(url) {
      const cargada = new Promise((resolve) => (alCargar = resolve));
      await enviar('Page.navigate', { url });
      await Promise.race([cargada, esperar(20_000)]);
    },
    /** Clic real de ratón en el centro del elemento */
    async clic(selector) {
      const punto = await evaluar(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (!punto) throw new Error(`No existe ${selector}`);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await enviar('Input.dispatchMouseEvent', { type, ...punto, button: 'left', clickCount: 1 });
      }
    },
    async rueda(deltaY) {
      await enviar('Input.dispatchMouseEvent', { type: 'mouseWheel', x: ancho / 2, y: alto / 2, deltaX: 0, deltaY });
    },
    /** tecla('Tab'), tecla('Tab', { mayus: true }), tecla('Escape')… */
    async tecla(key, { mayus = false } = {}) {
      const codigo = CODIGOS[key];
      const datos = { key, code: key, windowsVirtualKeyCode: codigo, modifiers: mayus ? 8 : 0 };
      await enviar('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...datos });
      if (key === 'Enter') await enviar('Input.dispatchKeyEvent', { type: 'char', text: '\r', ...datos });
      await enviar('Input.dispatchKeyEvent', { type: 'keyUp', ...datos });
    },
    async captura(archivo) {
      const { data } = await enviar('Page.captureScreenshot', { format: 'png' });
      writeFileSync(archivo, Buffer.from(data, 'base64'));
    },
    cerrar: () => cliente.enviar('Target.closeTarget', { targetId }),
  };
}
