/* -------------------------------------------------------------------------- *
 *  VERIFICA HEADLESS — "COLORA PER CLIENTE" (`#btn-auto-color`)
 *
 *  Pilota Chrome reale via Chrome DevTools Protocol (zero dipendenze aggiunte).
 *  Carica una flotta di due mezzi — il primo riproduce la geometria del caso
 *  reale `XA846JG (LD2)` (31 colli, 9 clienti, tutti grigi) con nomi anonimi —
 *  e verifica le regole della colorazione automatica:
 *
 *    1. pulsante accanto alla densità etichette, spento senza etichette;
 *    2. GROUP BY etichetta (trim / maiuscole): stesso cliente → stessa famiglia
 *       su TUTTI i mezzi; stesso cliente + formato → stessa tinta;
 *    3. clienti diversi → famiglie diverse (11 clienti ≤ 12 famiglie);
 *    4. formati diversi → sfumature diverse, il più piccolo più chiaro
 *       (EUR < INDU; CUSTOM per misure);
 *    5. clienti vicini in 2D (anche affiancati) → famiglie diverse e, su 25
 *       varianti casuali, tonalità lontane: contigui ≥ 40°, vicini non contigui
 *       entro 150 cm ≥ 30° (il caso reale GRAND LIEU / PERASSAY ≥ 40°);
 *    6. colli senza etichetta (vuota o di catalogo) → grigio riservato;
 *    7. contrasto testo `slate-800` ≥ 4,5 : 1 su ogni tinta;
 *    8. la selezione è ignorata, posizioni e misure restano intatte;
 *    9. UN solo `Ctrl + Z` per clic; ogni nuovo clic dà una variante diversa.
 *
 *  Uso:  node scripts/verify-auto-color.mjs [url]
 * -------------------------------------------------------------------------- */

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DEV_URL = process.argv[2] || 'http://127.0.0.1:5199/truck-planner/';
const DEBUG_PORT = Number(process.env.CHROME_DEBUG_PORT || 9351);
const WATCHDOG_MS = 45000;

/** Oracolo indipendente: copia della palette di `src/utils/autoColor.ts`. */
const FAMILIES = {
  red: ['#FECACA', '#FDB6B6', '#FCA1A1'],
  orange: ['#FED7AA', '#FEC488', '#FDB068'],
  yellow: ['#FEF08A', '#FDDF45', '#FACC16'],
  lime: ['#D9F99D', '#BEF264', '#A6E83C'],
  green: ['#BBF7D0', '#93F1B4', '#6FE899'],
  teal: ['#99F6E4', '#6EEDD8', '#4DE1CB'],
  cyan: ['#A5F3FC', '#74EAFA', '#4DDEF4'],
  sky: ['#BAE6FD', '#99DBFD', '#75D0FC'],
  blue: ['#BFDBFE', '#A6CEFE', '#8DC1FD'],
  violet: ['#DDD6FE', '#D0C5FE', '#C4B5FD'],
  fuchsia: ['#F5D0FE', '#F2BAFD', '#EFA3FC'],
  pink: ['#FBCFE8', '#FABADD', '#F9A4D2'],
};
/** Passo di sfumatura calibrato: calo di luminosità OKLab per passo (≈ 0,042). */
const SHADE_STEP_DL = { min: 0.035, max: 0.05 };
const UNLABELED = '#E2E8F0';
const LABEL_TEXT = '#1E293B'; // fill-slate-800 delle etichette
const ADJACENCY_TOLERANCE_CM = 5;
const DEFAULT_NAMES = new Set(
  ['PLT INDU', 'PLT EUR', 'PLT ½ EUR', 'CC', 'EC', 'Sfuso (Metri)', 'Collo Custom'].map((n) =>
    n.toUpperCase()
  )
);

const SHADE_OF = new Map();
for (const [family, shades] of Object.entries(FAMILIES)) {
  shades.forEach((hex, shade) => SHADE_OF.set(hex, { family, shade }));
}

/* --- Fixture: flotta di due mezzi --------------------------------------- */

const GREY = '#F1F5F9';
const BORDER = '#334155';
const VEHICLE = { id: 'bilico_cc', name: 'Bilico CC Fiori (2,50 × 13,28 m)', width: 250, length: 1328 };

/** [code, nome, W, L, x, y, rotazione, colore] */
const BAY1_ROWS = [
  ['EUR', 'CLIENTE A', 120, 80, 0, 0, 90],
  ['EUR', 'CLIENTE A', 120, 80, 120, 0, 90],
  ['EUR', 'CLIENTE B', 80, 120, 0, 80, 0],
  ['EUR', 'CLIENTE B', 80, 120, 80, 80, 0],
  ['EUR', 'CLIENTE B', 80, 120, 160, 80, 0],
  ['EUR', 'CLIENTE B', 80, 120, 0, 200, 0],
  ['EUR', 'CLIENTE B', 80, 120, 80, 200, 0],
  ['EUR', 'CLIENTE B', 80, 120, 160, 200, 0],
  ['EUR', 'CLIENTE B', 80, 120, 0, 320, 0],
  ['EUR', 'CLIENTE B', 80, 120, 80, 320, 0],
  ['EUR', 'CLIENTE B', 80, 120, 160, 320, 0],
  ['INDU', 'CLIENTE B', 120, 100, 0, 440, 90],
  ['INDU', 'CLIENTE B', 120, 100, 120, 440, 90],
  ['INDU', 'CLIENTE C', 120, 100, 0, 540, 90],
  ['INDU', 'CLIENTE C', 120, 100, 120, 540, 90],
  ['EUR', 'CLIENTE D', 120, 80, 0, 640, 90],
  ['EUR', 'CLIENTE D', 120, 80, 120, 640, 90],
  ['EUR', 'CLIENTE D', 80, 120, 0, 720, 0],
  ['EUR', 'CLIENTE D', 80, 120, 80, 720, 0],
  ['EUR', 'CLIENTE D', 80, 120, 160, 720, 0],
  ['EUR', 'CLIENTE E', 80, 120, 0, 840, 0],
  ['EUR', 'CLIENTE E', 80, 120, 80, 840, 0],
  ['EUR', 'CLIENTE E', 80, 120, 160, 840, 0],
  ['INDU', 'CLIENTE E', 120, 100, 0, 960, 90],
  ['EUR', 'CLIENTE F', 120, 80, 120, 960, 90],
  ['EUR', 'CLIENTE F', 120, 80, 120, 1040, 90],
  ['EUR', 'CLIENTE G', 120, 80, 0, 1060, 90],
  ['EUR', 'CLIENTE H', 120, 80, 120, 1120, 90],
  ['EUR', 'CLIENTE H', 120, 80, 0, 1140, 90],
  ['EUR', 'CLIENTE I', 120, 80, 120, 1200, 90],
  ['EUR', 'CLIENTE I', 120, 80, 0, 1220, 90],
];

/** Secondo mezzo: cliente B ripetuto (con spazi e minuscole), clienti nuovi, colli senza etichetta. */
const BAY2_ROWS = [
  ['EUR', ' cliente b ', 80, 120, 0, 0, 0],
  ['EUR', 'Cliente  B', 80, 120, 80, 0, 0],
  ['INDU', 'CLIENTE B', 120, 100, 0, 120, 90],
  ['INDU', 'CLIENTE B', 120, 100, 120, 120, 90],
  ['EUR', 'CLIENTE J', 120, 80, 0, 220, 90],
  ['EUR', 'CLIENTE J', 120, 80, 120, 220, 90],
  ['CUSTOM', 'CLIENTE K', 200, 150, 0, 300, 0],
  ['CUSTOM', 'CLIENTE K', 100, 100, 0, 450, 0],
  ['EUR', 'PLT EUR', 80, 120, 0, 560, 0, '#FEF08A'],
  ['EUR', '', 80, 120, 80, 560, 0, '#FEF08A'],
  ['EUR', '   ', 80, 120, 160, 560, 0, '#FEF08A'],
];

const toItems = (rows, prefix) =>
  rows.map(([code, name, width, length, x, y, rotation, color], index) => ({
    id: `${code}_${prefix}_${index}`,
    code,
    name,
    width,
    length,
    x,
    y,
    rotation,
    color: color ?? GREY,
    borderColor: BORDER,
  }));

const FIXTURE = {
  version: 2,
  app: 'truck-planner',
  timestamp: '2026-11-26T12:00:00.000Z',
  bays: [
    { id: 'bay-1', vehicle: VEHICLE, plate: 'TEST 1', items: toItems(BAY1_ROWS, 'b1'), notes: [] },
    { id: 'bay-2', vehicle: VEHICLE, plate: 'TEST 2', items: toItems(BAY2_ROWS, 'b2'), notes: [] },
  ],
  activeBayId: 'bay-1',
  labelDensity: 'all',
};

/** Indice di riferimento: id → { bayId, item } della fixture. */
const FIXTURE_ITEMS = new Map(
  FIXTURE.bays.flatMap((bay) => bay.items.map((item) => [item.id, { bayId: bay.id, item }]))
);

/* --- Oracolo geometrico e cromatico ------------------------------------- */

const clientKey = (name) => name.trim().replace(/\s+/g, ' ').toUpperCase();
const isLabeled = (item) => clientKey(item.name) !== '' && !DEFAULT_NAMES.has(clientKey(item.name));
const formatKey = (item) =>
  item.code === 'CUSTOM'
    ? `CUSTOM:${Math.min(item.width, item.length)}x${Math.max(item.width, item.length)}`
    : item.code;

const touch = (a, b) => {
  const gapX = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width), 0);
  const gapY = Math.max(a.y - (b.y + b.length), b.y - (a.y + a.length), 0);
  return gapX <= ADJACENCY_TOLERANCE_CM && gapY <= ADJACENCY_TOLERANCE_CM;
};

/** Coppie di clienti vicini (stesso mezzo, colli che si toccano). */
const ADJACENT_PAIRS = (() => {
  const pairs = new Set();
  for (const bay of FIXTURE.bays) {
    const labeled = bay.items.filter(isLabeled);
    for (let i = 0; i < labeled.length; i++) {
      for (let j = i + 1; j < labeled.length; j++) {
        const a = clientKey(labeled[i].name);
        const b = clientKey(labeled[j].name);
        if (a !== b && touch(labeled[i], labeled[j])) pairs.add([a, b].sort().join(' | '));
      }
    }
  }
  return [...pairs].map((p) => p.split(' | '));
})();

/** Coppie di clienti che condividono almeno un mezzo (distribuzione globale delle tinte). */
const SAME_BAY_PAIRS = (() => {
  const pairs = new Set();
  for (const bay of FIXTURE.bays) {
    const keys = [...new Set(bay.items.filter(isLabeled).map((item) => clientKey(item.name)))];
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) pairs.add([keys[i], keys[j]].sort().join(' | '));
    }
  }
  return [...pairs].map((p) => p.split(' | '));
})();

/** Distanza (cm) fra i bordi più prossimi di due colli, al netto della tolleranza di contatto. */
const edgeGap = (a, b) => {
  const gapX = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width), 0);
  const gapY = Math.max(a.y - (b.y + b.length), b.y - (a.y + a.length), 0);
  return Math.max(0, Math.hypot(gapX, gapY) - ADJACENCY_TOLERANCE_CM);
};

/** Soglia della vicinanza "a colpo d'occhio" verificata (cm, non contigui). */
const NEAR_GAP_CM = 150;

/**
 * Coppie di clienti **vicini ma non contigui** (stesso mezzo, bordi più
 * prossimi entro `NEAR_GAP_CM`): il caso reale "ZESTE @GRAND LIEU" /
 * "PERASSAY" (qui CLIENTE E / CLIENTE H, 60 cm) rientra in questa classe.
 */
const NEAR_PAIRS = (() => {
  const best = new Map();
  for (const bay of FIXTURE.bays) {
    const labeled = bay.items.filter(isLabeled);
    for (let i = 0; i < labeled.length; i++) {
      for (let j = i + 1; j < labeled.length; j++) {
        const a = clientKey(labeled[i].name);
        const b = clientKey(labeled[j].name);
        if (a === b) continue;
        const key = [a, b].sort().join(' | ');
        best.set(key, Math.min(best.get(key) ?? Infinity, edgeGap(labeled[i], labeled[j])));
      }
    }
  }
  return [...best.entries()]
    .filter(([, gap]) => gap > 0 && gap <= NEAR_GAP_CM)
    .map(([key, gap]) => [...key.split(' | '), gap]);
})();

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgbOf = (hex) => {
  const v = Number.parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255].map(srgbToLinear);
};
const luminance = (hex) => {
  const [r, g, b] = rgbOf(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const oklchHue = (hex) => {
  const [r, g, b] = rgbOf(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return h < 0 ? h + 360 : h;
};
/** Luminosità percettiva OKLab (L, 0–1). */
const oklabL = (hex) => {
  const [r, g, b] = rgbOf(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
};
const familyHueDistance = (fa, fb) => {
  const d = Math.abs(oklchHue(FAMILIES[fa][2]) - oklchHue(FAMILIES[fb][2]));
  return Math.min(d, 360 - d);
};

/* --- Harness ------------------------------------------------------------ */

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const CHROME_PATH = CHROME_CANDIDATES.find((path) => existsSync(path)) || CHROME_CANDIDATES[0];

let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, timeoutMs, label) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timeout in attesa di ${label}`);
    await sleep(120);
  }
};

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
        return;
      }
      if (msg.method === 'Page.javascriptDialogOpening') {
        this.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push(`exception: ${msg.params?.exceptionDetails?.exception?.description ?? 'n/d'}`);
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        this.consoleErrors.push(
          `console.error: ${(msg.params?.args ?? []).map((a) => a.value ?? a.description).join(' ')}`
        );
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression: `(async () => { ${expression} })()`,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) throw new Error(`eval: ${result.exceptionDetails.exception?.description}`);
    return result.result.value;
  }
}

const connect = async (wsUrl, timeoutMs = 8000) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const ws = new WebSocket(wsUrl);
    try {
      await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve, { once: true });
        ws.addEventListener('error', () => reject(new Error('websocket error')), { once: true });
      });
      return ws;
    } catch {
      if (Date.now() > deadline) throw new Error('impossibile aprire il websocket CDP');
      await sleep(150);
    }
  }
};

const clickAt = async (cdp, x, y) => {
  const base = { x, y, button: 'left', clickCount: 1 };
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...base });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...base });
  await sleep(200);
};

const clickElement = async (cdp, id) => {
  const point = await cdp.eval(`
    const el = document.getElementById(${JSON.stringify(id)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  `);
  if (!point) throw new Error(`elemento #${id} non trovato`);
  await clickAt(cdp, point.x, point.y);
};

const pressUndo = async (cdp) => {
  await cdp.eval(`document.activeElement?.blur?.(); return 1;`);
  const key = { key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90 };
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers: 2, ...key });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 2, ...key });
  await sleep(260);
};

/** Colli in scena: id → { bayId, x, y, width, length, fill, selected }. */
const readScene = (cdp) =>
  cdp.eval(`
    const num = (v) => {
      const m = /translate\\(([-\\d.]+)(?:,\\s*([-\\d.]+))?\\)/.exec(v || '');
      return m ? { x: Number(m[1]), y: Number(m[2] ?? 0) } : { x: NaN, y: NaN };
    };
    const out = {};
    for (const g of document.querySelectorAll('[data-canvas-bay]')) {
      const bayId = g.getAttribute('data-canvas-bay');
      for (const n of g.querySelectorAll('[data-item-id]')) {
        const rect = n.querySelector('rect');
        const t = num(n.getAttribute('transform'));
        out[n.getAttribute('data-item-id')] = {
          bayId,
          x: t.x,
          y: t.y,
          width: Number(rect?.getAttribute('width') ?? 0),
          length: Number(rect?.getAttribute('height') ?? 0),
          fill: (rect?.getAttribute('fill') || '').toUpperCase(),
          selected: getComputedStyle(rect).stroke === 'rgb(37, 99, 235)',
        };
      }
    }
    return out;
  `);

const buttonState = (cdp) =>
  cdp.eval(`
    const btn = document.getElementById('btn-auto-color');
    const density = document.querySelector('[aria-label="Densità etichette"]');
    return btn
      ? {
          present: true,
          disabled: btn.disabled === true,
          besideDensity: !!density && density.parentElement === btn.parentElement,
        }
      : { present: false };
  `);

const loadProjectFile = async (cdp, name, content) => {
  await cdp.eval(`
    const input = document.getElementById('project-file-input');
    if (!input) return 0;
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(content)}], ${JSON.stringify(name)}, { type: 'application/json' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return 1;
  `);
  await sleep(450);
};

/**
 * Valida una variante colorata contro tutte le regole.
 * @returns firma della variante (id → fill) per i confronti successivi.
 */
const validateVariant = (label, scene) => {
  const entries = [...FIXTURE_ITEMS.entries()].map(([id, { bayId, item }]) => ({
    id,
    bayId,
    item,
    live: scene[id],
  }));
  const missing = entries.filter((e) => !e.live);
  check(`${label}: tutti i colli in scena`, missing.length === 0, `${entries.length - missing.length}/${entries.length}`);
  if (missing.length) return null;

  const labeled = entries.filter((e) => isLabeled(e.item));
  const unlabeled = entries.filter((e) => !isLabeled(e.item));

  const outside = labeled.filter((e) => !SHADE_OF.has(e.live.fill));
  check(`${label}: ogni collo etichettato ha una tinta della palette`, outside.length === 0,
    outside.map((e) => `${e.id}=${e.live.fill}`).join(', '));

  check(`${label}: colli senza etichetta (vuota, spazi, "PLT EUR") in grigio riservato`,
    unlabeled.length === 3 && unlabeled.every((e) => e.live.fill === UNLABELED),
    unlabeled.map((e) => `"${e.item.name}"=${e.live.fill}`).join(', '));

  if (outside.length) return null;

  // GROUP BY cliente.
  const byClient = new Map();
  for (const e of labeled) {
    const key = clientKey(e.item.name);
    if (!byClient.has(key)) byClient.set(key, []);
    byClient.get(key).push(e);
  }
  check(`${label}: GROUP BY etichetta → 11 clienti (trim / maiuscole)`, byClient.size === 11, [...byClient.keys()].join(', '));

  const familyOf = new Map();
  let sameFamily = true;
  let sameShadePerFormat = true;
  let orderOk = true;
  const orderDetail = [];
  for (const [key, list] of byClient) {
    const families = new Set(list.map((e) => SHADE_OF.get(e.live.fill).family));
    if (families.size !== 1) sameFamily = false;
    familyOf.set(key, [...families][0]);

    const formats = new Map();
    for (const e of list) {
      const fk = formatKey(e.item);
      const area = e.item.width * e.item.length;
      const prev = formats.get(fk);
      if (prev && prev.fill !== e.live.fill) sameShadePerFormat = false;
      formats.set(fk, { fill: e.live.fill, area: Math.min(prev?.area ?? Infinity, area) });
    }
    if (formats.size > 1) {
      const sorted = [...formats.entries()].sort((a, b) => a[1].area - b[1].area);
      for (let i = 1; i < sorted.length; i++) {
        const lighter = luminance(sorted[i - 1][1].fill) > luminance(sorted[i][1].fill);
        const distinct = sorted[i - 1][1].fill !== sorted[i][1].fill;
        // Differenza leggera: sfumature adiacenti (un solo passo di tonalità).
        const step = SHADE_OF.get(sorted[i][1].fill).shade - SHADE_OF.get(sorted[i - 1][1].fill).shade;
        if (!lighter || !distinct || step !== 1) orderOk = false;
      }
      orderDetail.push(`${key}: ${sorted.map(([fk, v]) => `${fk} ${v.fill}`).join(' < ')}`);
    }
  }
  check(`${label}: stesso cliente → stessa famiglia (anche fra mezzi diversi)`, sameFamily);
  check(`${label}: stesso cliente + formato → stessa tinta`, sameShadePerFormat);
  check(`${label}: formati diversi → sfumature adiacenti (un passo), il più piccolo più chiaro`,
    orderOk && orderDetail.length === 3, orderDetail.join(' · '));

  const crossBay = labeled.filter((e) => clientKey(e.item.name) === 'CLIENTE B');
  const bayFills = (bayId, code) =>
    new Set(crossBay.filter((e) => e.bayId === bayId && e.item.code === code).map((e) => e.live.fill));
  check(`${label}: CLIENTE B identico su MEZZO 1 e MEZZO 2 (EUR e INDU)`,
    [...bayFills('bay-1', 'EUR')].join() === [...bayFills('bay-2', 'EUR')].join() &&
      [...bayFills('bay-1', 'INDU')].join() === [...bayFills('bay-2', 'INDU')].join());

  const families = [...familyOf.values()];
  check(`${label}: clienti diversi → famiglie diverse`, new Set(families).size === families.length,
    [...familyOf.entries()].map(([k, f]) => `${k.replace('CLIENTE ', '')}=${f}`).join(' '));

  const clashing = ADJACENT_PAIRS.filter(([a, b]) => familyOf.get(a) === familyOf.get(b));
  const minAdjacent = Math.min(...ADJACENT_PAIRS.map(([a, b]) => familyHueDistance(familyOf.get(a), familyOf.get(b))));
  check(`${label}: clienti vicini in 2D → famiglie diverse (${ADJACENT_PAIRS.length} coppie)`, clashing.length === 0,
    `distanza di tonalità minima fra vicini ${minAdjacent.toFixed(0)}°`);

  const lowContrast = labeled.filter((e) => contrast(e.live.fill, LABEL_TEXT) < 4.5);
  check(`${label}: contrasto testo ≥ 4,5 : 1 su ogni tinta usata`, lowContrast.length === 0);

  const moved = entries.filter(
    (e) =>
      e.live.bayId !== e.bayId ||
      Math.abs(e.live.x - e.item.x) > 0.01 ||
      Math.abs(e.live.y - e.item.y) > 0.01 ||
      e.live.width !== e.item.width ||
      e.live.length !== e.item.length
  );
  check(`${label}: posizioni, misure e mezzo di ogni collo intatti`, moved.length === 0, moved.map((e) => e.id).join(', '));

  return JSON.stringify(entries.map((e) => [e.id, e.live.fill]));
};

const fixtureSignature = () =>
  JSON.stringify([...FIXTURE_ITEMS.entries()].map(([id, { item }]) => [id, item.color.toUpperCase()]));
const sceneSignature = (scene) =>
  JSON.stringify([...FIXTURE_ITEMS.keys()].map((id) => [id, scene[id]?.fill ?? null]));

/* --- Script ------------------------------------------------------------- */

const main = async () => {
  const startedAt = Date.now();

  // Controllo statico della palette (indipendente dal browser).
  const allShades = Object.values(FAMILIES).flat();
  const worst = Math.min(...allShades.map((hex) => contrast(hex, LABEL_TEXT)));
  check('palette: 12 famiglie × 3 sfumature, contrasto testo ≥ 4,5 : 1', allShades.length === 36 && worst >= 4.5,
    `minimo ${worst.toFixed(2)} : 1`);
  const steps = Object.values(FAMILIES).flatMap((s) => [oklabL(s[0]) - oklabL(s[1]), oklabL(s[1]) - oklabL(s[2])]);
  check('palette: passo di sfumatura uniforme fra tutte le famiglie (ΔL OKLab ≈ 0,042)',
    steps.every((d) => d >= SHADE_STEP_DL.min && d <= SHADE_STEP_DL.max),
    `ΔL da ${Math.min(...steps).toFixed(3)} a ${Math.max(...steps).toFixed(3)}`);
  check('palette: grigio riservato escluso dalla palette', !SHADE_OF.has(UNLABELED));

  const profileDir = mkdtempSync(join(tmpdir(), 'autocolor-profile-'));
  const chrome = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--window-size=1600,1113',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let ws;
  let cdp;
  try {
    const target = await waitFor(
      async () => {
        try {
          const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
          const list = await res.json();
          return list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)?.webSocketDebuggerUrl ?? null;
        } catch {
          return null;
        }
      },
      6000,
      'Chrome DevTools endpoint'
    );
    ws = await connect(target);
    cdp = new Cdp(ws);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: DEV_URL });
    await waitFor(async () => cdp.eval(`return document.getElementById('btn-auto-color') ? 1 : 0;`), 10000, 'pulsante Colora');
    await cdp.eval(`
      Object.defineProperty(window, 'showOpenFilePicker', { configurable: true, writable: true, value: undefined });
      return 1;
    `);

    /* 1) Pulsante accanto alla densità, spento su piano vuoto ------------ */
    const empty = await buttonState(cdp);
    check('pulsante #btn-auto-color presente accanto alla densità etichette', empty.present && empty.besideDensity);
    check('pulsante spento senza colli etichettati', empty.disabled === true);

    /* 2) Caricamento della flotta di prova ------------------------------- */
    await loadProjectFile(cdp, 'fixture-auto-color.json', JSON.stringify(FIXTURE));
    await waitFor(
      async () => Object.keys(await readScene(cdp)).length === FIXTURE_ITEMS.size,
      6000,
      'colli della fixture in scena'
    );
    const loaded = await readScene(cdp);
    check('fixture caricata: 2 mezzi, 42 colli con le tinte originali', sceneSignature(loaded) === fixtureSignature());
    check('pulsante acceso con colli etichettati', (await buttonState(cdp)).disabled === false);

    /* 3) Selezione attiva: deve essere ignorata -------------------------- */
    const world = await cdp.eval(`
      const w = document.querySelector('[data-canvas-world="world"]');
      const m = /translate\\(([-\\d.eE+]+),\\s*([-\\d.eE+]+)\\)\\s*scale\\(([-\\d.eE+]+)\\)/.exec(w.getAttribute('transform'));
      const r = document.querySelector('svg').getBoundingClientRect();
      return { panX: +m[1], panY: +m[2], zoom: +m[3], left: r.left, top: r.top };
    `);
    const target0 = loaded['EUR_b1_2'];
    await clickAt(
      cdp,
      world.left + world.panX + (target0.x + target0.width / 2) * world.zoom,
      world.top + world.panY + (target0.y + target0.length / 2) * world.zoom
    );
    const selectedBefore = Object.entries(await readScene(cdp)).filter(([, v]) => v.selected).map(([id]) => id);
    check('preparazione: un collo selezionato prima del clic', selectedBefore.length === 1, selectedBefore.join());

    /* 4) Primo clic: variante 1 ----------------------------------------- */
    await clickElement(cdp, 'btn-auto-color');
    const v1Scene = await readScene(cdp);
    const v1 = validateVariant('variante 1', v1Scene);

    /* 5) UN Ctrl + Z riporta le tinte originali -------------------------- */
    await pressUndo(cdp);
    check('un solo Ctrl + Z ripristina tutte le tinte originali', sceneSignature(await readScene(cdp)) === fixtureSignature());

    /* 6) Nuovi clic: varianti diverse, sempre valide, un passo ciascuna -- */
    await clickElement(cdp, 'btn-auto-color');
    const v2 = validateVariant('variante 2', await readScene(cdp));
    await clickElement(cdp, 'btn-auto-color');
    const v3 = validateVariant('variante 3', await readScene(cdp));
    check('ogni clic produce una variante diversa dalla precedente', v2 !== null && v3 !== null && v2 !== v3);
    await pressUndo(cdp);
    check('Ctrl + Z dopo la variante 3 torna esattamente alla variante 2',
      validateVariant('dopo Undo', await readScene(cdp)) === v2);

    /* 7) Vicinanza "a colpo d'occhio" su molte varianti casuali ---------- */
    const familiesOf = (scene) => {
      const map = new Map();
      for (const [id, { item }] of FIXTURE_ITEMS) {
        if (isLabeled(item)) map.set(clientKey(item.name), SHADE_OF.get(scene[id]?.fill)?.family);
      }
      return map;
    };
    const RUNS = 25;
    let minTouch = 180;
    let minNear = 180;
    let minEH = 180;
    let minGlobal = 180;
    let allDistinct = true;
    for (let run = 0; run < RUNS; run++) {
      await clickElement(cdp, 'btn-auto-color');
      const fam = familiesOf(await readScene(cdp));
      if (new Set(fam.values()).size !== fam.size || [...fam.values()].some((f) => !f)) allDistinct = false;
      for (const [a, b] of ADJACENT_PAIRS) minTouch = Math.min(minTouch, familyHueDistance(fam.get(a), fam.get(b)));
      for (const [a, b] of NEAR_PAIRS) minNear = Math.min(minNear, familyHueDistance(fam.get(a), fam.get(b)));
      minEH = Math.min(minEH, familyHueDistance(fam.get('CLIENTE E'), fam.get('CLIENTE H')));
      for (const [a, b] of SAME_BAY_PAIRS) minGlobal = Math.min(minGlobal, familyHueDistance(fam.get(a), fam.get(b)));
    }
    check(`${RUNS} varianti: clienti sempre su famiglie distinte`, allDistinct);
    check(`${RUNS} varianti: clienti contigui ≥ 40° di tonalità (${ADJACENT_PAIRS.length} coppie)`, minTouch >= 40,
      `minimo ${minTouch.toFixed(0)}°`);
    check(`${RUNS} varianti: clienti vicini non contigui (≤ ${NEAR_GAP_CM} cm) ≥ 30° (${NEAR_PAIRS.length} coppie)`,
      minNear >= 30, `minimo ${minNear.toFixed(0)}°`);
    check(`${RUNS} varianti: caso reale E / H (60 cm, ex GRAND LIEU / PERASSAY) ≥ 40°`, minEH >= 40,
      `minimo ${minEH.toFixed(0)}°`);
    // Distribuzione globale: con 9 clienti su 12 famiglie il massimo ottenibile
    // è ~28° (prima ~21°, es. ciano / azzurro su clienti lontani).
    check(`${RUNS} varianti: nessuna coppia di tinte quasi gemelle sullo stesso mezzo (≥ 26°, ${SAME_BAY_PAIRS.length} coppie)`,
      minGlobal >= 26, `minimo ${minGlobal.toFixed(1)}°`);

    check('variante 1 valida', v1 !== null);
    check('nessun errore in console', cdp.consoleErrors.length === 0, cdp.consoleErrors.join(' | '));

    console.log(`\n${passed}/${passed + failed} controlli superati`);
    console.log(`Durata della verifica: ${((Date.now() - startedAt) / 1000).toFixed(2)} s`);
  } finally {
    try {
      ws?.close();
    } catch {
      /* già chiuso */
    }
    chrome.kill();
    await sleep(150);
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* profilo già rimosso */
    }
  }
};

const watchdog = setTimeout(() => {
  console.error('WATCHDOG: verifica interrotta oltre il limite');
  process.exit(1);
}, WATCHDOG_MS);
watchdog.unref?.();

main()
  .then(() => process.exit(failed === 0 ? 0 : 1))
  .catch((error) => {
    console.error('ERRORE:', error?.message ?? error);
    process.exit(1);
  });
