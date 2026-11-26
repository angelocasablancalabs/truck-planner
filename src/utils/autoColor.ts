import type { DeckBay, PlacedItem } from '../types';
import { CUSTOM_PALLET, PALLET_CATALOG } from '../constants';

/* -------------------------------------------------------------------------- *
 *  COLORAZIONE AUTOMATICA PER CLIENTE ("Colora per cliente")
 *
 *  Funzione pura: entra la flotta, esce la flotta ricolorata. Nessuno stato
 *  React, nessun effetto collaterale — la casualità arriva da `rng`, iniettabile.
 *
 *  Regole (concordate con l'utente sul caso reale `XA846JG (LD2)`):
 *    1. GROUP BY etichetta: la chiave è il nome del collo ripulito (trim, spazi
 *       interni compattati, maiuscolo). Lo stesso cliente ha la stessa tinta su
 *       TUTTI i mezzi della flotta.
 *    2. Formato = sfumatura: dentro un cliente i formati sono ordinati per
 *       superficie e il più piccolo prende la sfumatura più chiara, con passi
 *       leggeri e calibrati ("piccolo chiaro, grande scuro").
 *    3. Vicinanza "a colpo d'occhio": due clienti dello stesso mezzo sono tanto
 *       più vicini quanto meno distano i loro colli più prossimi — peso 1 se si
 *       toccano (tolleranza `ADJACENCY_TOLERANCE_CM`), che cala fino a 0 a
 *       `PROXIMITY_RADIUS_CM`. Più due clienti sono vicini, più le loro tinte
 *       devono essere lontane sul cerchio cromatico (tonalità OKLCH).
 *    4. Distribuzione globale: sullo stesso mezzo si evitano tinte "quasi
 *       gemelle" (< `TWIN_HUE_THRESHOLD_DEG`) anche fra clienti lontani, così,
 *       quando i clienti sono meno delle famiglie, si usa il sottoinsieme di
 *       tinte più distanziato.
 *    5. Clienti diversi → famiglie diverse finché la palette basta; oltre, una
 *       famiglia si riusa solo fra clienti lontani.
 *    6. Colli senza etichetta (nome vuoto o nome di catalogo, es. `PLT EUR`):
 *       grigio riservato `AUTO_COLOR_UNLABELED`, escluso dalla palette.
 *
 *  L'assegnazione minimizza un **costo globale** (vedi `assignmentCost`) con
 *  ricerca locale a partenze casuali multiple; la variante finale si estrae a
 *  caso fra le soluzioni quasi-ottime, così ogni clic è diverso ma sempre buono.
 * -------------------------------------------------------------------------- */

/** Famiglia cromatica della palette automatica: 3 sfumature dalla più chiara. */
export interface AutoColorFamily {
  id: string;
  /** Sfumature pastello, dalla più chiara (indice 0) alla più decisa (indice 2). */
  shades: readonly [string, string, string];
}

/**
 * Palette dedicata alla colorazione automatica (indipendente dalla matrice
 * manuale 7 × 3 di `COLOR_FAMILIES`): 12 famiglie distribuite sul cerchio
 * cromatico. Il grigio è volutamente escluso: resta il colore dei colli senza
 * etichetta. Il viola "purple" è stato escluso perché quasi gemello del
 * "violet" (13° di tonalità): in pastello i due si confondevano a colpo
 * d'occhio. Ogni tinta garantisce un contrasto ≥ 4,5 : 1 con il testo delle
 * etichette (`slate-800`).
 *
 * **Passo di sfumatura calibrato.** La base (indice 0) è la Tailwind 200; le
 * due sfumature successive sono ricavate lungo la rampa Tailwind 200 → 300 →
 * 400 in OKLab, fermandosi a ogni passo quando la luminosità cala di
 * ΔL ≈ 0,042 oppure la distanza percettiva raggiunge ΔE ≈ 0,07. Il riferimento
 * è il lime (200 → 300), giudicato "gradevole" sul carico reale: le tonalità
 * Tailwind non hanno passi uniformi (nel rosso 200 → 300 il calo di luminosità
 * è quasi doppio), quindi senza calibrazione alcuni clienti risultavano con
 * formati "troppo netti" e altri no.
 */
export const AUTO_COLOR_FAMILIES: readonly AutoColorFamily[] = [
  { id: 'red', shades: ['#FECACA', '#FDB6B6', '#FCA1A1'] },
  { id: 'orange', shades: ['#FED7AA', '#FEC488', '#FDB068'] },
  { id: 'yellow', shades: ['#FEF08A', '#FDDF45', '#FACC16'] },
  { id: 'lime', shades: ['#D9F99D', '#BEF264', '#A6E83C'] },
  { id: 'green', shades: ['#BBF7D0', '#93F1B4', '#6FE899'] },
  { id: 'teal', shades: ['#99F6E4', '#6EEDD8', '#4DE1CB'] },
  { id: 'cyan', shades: ['#A5F3FC', '#74EAFA', '#4DDEF4'] },
  { id: 'sky', shades: ['#BAE6FD', '#99DBFD', '#75D0FC'] },
  { id: 'blue', shades: ['#BFDBFE', '#A6CEFE', '#8DC1FD'] },
  { id: 'violet', shades: ['#DDD6FE', '#D0C5FE', '#C4B5FD'] },
  { id: 'fuchsia', shades: ['#F5D0FE', '#F2BAFD', '#EFA3FC'] },
  { id: 'pink', shades: ['#FBCFE8', '#FABADD', '#F9A4D2'] },
];

/** Grigio riservato ai colli senza etichetta (slate-200): mai usato dalla palette. */
export const AUTO_COLOR_UNLABELED = '#E2E8F0';

/** Tolleranza (cm) entro cui due colli "si toccano": la stessa dello snap magnetico. */
export const ADJACENCY_TOLERANCE_CM = 5;

/**
 * Raggio (cm) della vicinanza "a colpo d'occhio": oltre questa distanza fra i
 * colli più prossimi due clienti non si influenzano più. 3 m ≈ due file e mezza
 * di bancali: abbastanza per separare clienti "non contigui ma vicini".
 */
export const PROXIMITY_RADIUS_CM = 300;

/**
 * Finestra di somiglianza (gradi di tonalità OKLCH): due famiglie distanti meno
 * di così sono considerate simili, tanto più quanto più sono vicine.
 */
export const HUE_SIMILARITY_WINDOW_DEG = 90;

/**
 * Distribuzione globale: soglia (gradi) sotto cui due famiglie sono "quasi
 * gemelle" (es. ciano / azzurro 21°, fucsia / rosa 24°) e peso della relativa
 * penalità, applicata a OGNI coppia di clienti dello stesso mezzo, anche
 * lontani. Quando i clienti sono meno delle famiglie, l'ottimizzazione sceglie
 * così il sottoinsieme di tinte più distanziato (con 9 clienti su 12 famiglie
 * la tonalità minima sale da ~22° a ~28°), senza scavalcare la regola sui
 * vicini. Penalità lineare: distingue una coppia a 22° da una a 28°.
 */
export const TWIN_HUE_THRESHOLD_DEG = 32;
const TWIN_PENALTY_WEIGHT = 1;

/** Penalità per ogni coppia di clienti con la stessa famiglia (riuso). */
const REUSE_PENALTY = 10;

/** Partenze casuali della ricerca locale (più partenze = più varianti buone). */
const SEARCH_RESTARTS = 24;

/** Una soluzione è "quasi-ottima" se il suo costo è ≤ migliore × 1,15 + 0,02. */
const NEAR_BEST_RATIO = 1.15;
const NEAR_BEST_SLACK = 0.02;

/* --- Etichette ------------------------------------------------------------- */

/** Chiave di raggruppamento del cliente: trim, spazi compattati, maiuscolo. */
export const normalizeClientKey = (name: string): string =>
  name.trim().replace(/\s+/g, ' ').toLocaleUpperCase('it-IT');

/** Nomi di default dei colli (catalogo + collo custom): non sono etichette cliente. */
const DEFAULT_ITEM_NAMES = new Set(
  [...PALLET_CATALOG, CUSTOM_PALLET].map((pallet) => normalizeClientKey(pallet.name))
);

/** `true` se il collo porta un'etichetta cliente vera (non vuota, non di catalogo). */
export const isLabeledItem = (item: PlacedItem): boolean => {
  const key = normalizeClientKey(item.name ?? '');
  return key !== '' && !DEFAULT_ITEM_NAMES.has(key);
};

/** `true` se almeno un collo della flotta ha un'etichetta cliente. */
export const fleetHasLabeledItems = (bays: DeckBay[]): boolean =>
  bays.some((bay) => bay.items.some(isLabeledItem));

/* --- Formati ---------------------------------------------------------------- */

/**
 * Chiave di formato: il codice di catalogo; per i colli `CUSTOM` contano anche
 * le misure (lato corto × lato lungo, indipendenti dalla rotazione).
 */
const formatKey = (item: PlacedItem): string => {
  if (item.code !== CUSTOM_PALLET.code) return item.code;
  const short = Math.min(item.width, item.length);
  const long = Math.max(item.width, item.length);
  return `${item.code}:${short}x${long}`;
};

/**
 * Indici di sfumatura per `count` formati ordinati dal più piccolo al più grande.
 * I formati di uno stesso cliente usano sfumature **adiacenti** (un solo passo
 * calibrato fra l'una e l'altra): la differenza resta leggera, così il
 * cliente si legge come un unico blocco di colore e il formato come una
 * variazione sottile. Un formato solo prende la base; due formati base / passo
 * 1; tre base / passo 1 / passo 2; oltre il terzo la più decisa si ripete.
 */
const shadeIndexes = (count: number): number[] =>
  Array.from({ length: Math.max(count, 1) }, (_, i) => Math.min(i, 2));

/* --- Tonalità percettiva (OKLCH) ------------------------------------------ */

const srgbToLinear = (channel: number): number =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

/** Tonalità OKLCH (gradi 0–360) di un colore esadecimale `#RRGGBB`. */
export const oklchHue = (hex: string): number => {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = srgbToLinear(((value >> 16) & 255) / 255);
  const g = srgbToLinear(((value >> 8) & 255) / 255);
  const b = srgbToLinear((value & 255) / 255);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const labA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const labB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const hue = (Math.atan2(labB, labA) * 180) / Math.PI;
  return hue < 0 ? hue + 360 : hue;
};

/** Tonalità di riferimento di ogni famiglia (la sfumatura più decisa, la più satura). */
const FAMILY_HUES = AUTO_COLOR_FAMILIES.map((family) => oklchHue(family.shades[2]));

/** Distanza angolare (0–180°) fra due famiglie sul cerchio cromatico. */
const hueDistance = (familyA: number, familyB: number): number => {
  const delta = Math.abs(FAMILY_HUES[familyA] - FAMILY_HUES[familyB]);
  return Math.min(delta, 360 - delta);
};

/**
 * Somiglianza fra due famiglie (0–1): 1 per la stessa famiglia, cala col
 * quadrato fino a 0 a `HUE_SIMILARITY_WINDOW_DEG`. Il quadrato punisce molto
 * le tinte quasi gemelle e poco quelle già ben separate.
 */
const SIMILARITY = AUTO_COLOR_FAMILIES.map((_, a) =>
  AUTO_COLOR_FAMILIES.map((__, b) =>
    Math.max(0, 1 - hueDistance(a, b) / HUE_SIMILARITY_WINDOW_DEG) ** 2
  )
);

/** "Gemellanza" fra due famiglie (0–1): lineare fino a 0 a `TWIN_HUE_THRESHOLD_DEG`. */
const TWINNESS = AUTO_COLOR_FAMILIES.map((_, a) =>
  AUTO_COLOR_FAMILIES.map((__, b) => Math.max(0, 1 - hueDistance(a, b) / TWIN_HUE_THRESHOLD_DEG))
);

/* --- Gruppi e vicinanza ----------------------------------------------------- */

interface ClientGroup {
  key: string;
  /** Formati del cliente, ordinati dal più piccolo al più grande. */
  formats: string[];
}

/**
 * Peso di vicinanza (0–1) fra due colli dello stesso mezzo: distanza euclidea
 * fra i bordi più prossimi, al netto della tolleranza di contatto. Vale 1 se si
 * toccano e cala linearmente fino a 0 a `PROXIMITY_RADIUS_CM`.
 */
const proximityWeight = (a: PlacedItem, b: PlacedItem): number => {
  const gapX = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width), 0);
  const gapY = Math.max(a.y - (b.y + b.length), b.y - (a.y + a.length), 0);
  const gap = Math.max(0, Math.hypot(gapX, gapY) - ADJACENCY_TOLERANCE_CM);
  return Math.max(0, 1 - gap / PROXIMITY_RADIUS_CM);
};

/**
 * Clienti della flotta nell'ordine di carico (mezzo per mezzo, poi Cabina →
 * Porte, sinistra → destra), matrice simmetrica dei pesi di vicinanza fra
 * clienti (massimo fra le coppie di colli; solo dentro lo stesso mezzo) e
 * matrice "stesso mezzo" (1 se i due clienti condividono almeno un mezzo).
 */
const buildClientGraph = (bays: DeckBay[]) => {
  const groups: ClientGroup[] = [];
  const groupIndex = new Map<string, number>();
  const formatAreas = new Map<string, Map<string, number>>();

  for (const bay of bays) {
    const labeled = bay.items.filter(isLabeledItem).sort((a, b) => a.y - b.y || a.x - b.x);
    for (const item of labeled) {
      const key = normalizeClientKey(item.name);
      if (!groupIndex.has(key)) {
        groupIndex.set(key, groups.length);
        groups.push({ key, formats: [] });
        formatAreas.set(key, new Map());
      }
      // Superficie rappresentativa del formato: la minima fra i suoi colli
      // (lo Sfuso, per esempio, ha lunghezze diverse sotto lo stesso codice).
      const areas = formatAreas.get(key)!;
      const fKey = formatKey(item);
      areas.set(fKey, Math.min(areas.get(fKey) ?? Infinity, item.width * item.length));
    }
  }

  for (const group of groups) {
    const areas = formatAreas.get(group.key)!;
    group.formats = [...areas.keys()].sort(
      (a, b) => areas.get(a)! - areas.get(b)! || a.localeCompare(b)
    );
  }

  const weights = groups.map(() => new Array<number>(groups.length).fill(0));
  const sharedBay = groups.map(() => new Array<number>(groups.length).fill(0));
  for (const bay of bays) {
    const labeled = bay.items.filter(isLabeledItem);
    for (let i = 0; i < labeled.length; i++) {
      const groupA = groupIndex.get(normalizeClientKey(labeled[i].name))!;
      for (let j = i + 1; j < labeled.length; j++) {
        const groupB = groupIndex.get(normalizeClientKey(labeled[j].name))!;
        if (groupA === groupB) continue;
        sharedBay[groupA][groupB] = 1;
        sharedBay[groupB][groupA] = 1;
        const weight = proximityWeight(labeled[i], labeled[j]);
        if (weight > weights[groupA][groupB]) {
          weights[groupA][groupB] = weight;
          weights[groupB][groupA] = weight;
        }
      }
    }
  }

  return { groups, groupIndex, graph: { weights, sharedBay } };
};

/* --- Assegnazione delle famiglie (costo globale + ricerca locale) ---------- */

/** Relazioni fra clienti: pesi di vicinanza e appartenenza allo stesso mezzo. */
interface ClientGraph {
  weights: number[][];
  sharedBay: number[][];
}

/**
 * Costo di una coppia di clienti `a`, `b` con le famiglie date:
 *  - `REUSE_PENALTY` se condividono la famiglia (ovunque siano);
 *  - peso di vicinanza × somiglianza di tonalità (regola dei vicini);
 *  - se stanno sullo stesso mezzo, penalità di "gemellanza" (distribuzione
 *    globale delle tinte, anche fra clienti lontani).
 */
const pairCost = (graph: ClientGraph, a: number, b: number, familyA: number, familyB: number): number =>
  (familyA === familyB ? REUSE_PENALTY : 0) +
  graph.weights[a][b] * SIMILARITY[familyA][familyB] +
  graph.sharedBay[a][b] * TWIN_PENALTY_WEIGHT * TWINNESS[familyA][familyB];

/** Contributo di un cliente al costo totale (somma delle sue coppie). */
const rowCost = (graph: ClientGraph, assigned: number[], group: number): number => {
  let total = 0;
  for (let other = 0; other < assigned.length; other++) {
    if (other !== group) total += pairCost(graph, group, other, assigned[group], assigned[other]);
  }
  return total;
};

/** Costo globale di un'assegnazione (ogni coppia contata una volta). */
const assignmentCost = (graph: ClientGraph, assigned: number[]): number => {
  let total = 0;
  for (let a = 0; a < assigned.length; a++) {
    for (let b = a + 1; b < assigned.length; b++) {
      total += pairCost(graph, a, b, assigned[a], assigned[b]);
    }
  }
  return total;
};

/** Permutazione casuale Fisher–Yates degli indici di famiglia. */
const shuffledFamilies = (rng: () => number): number[] => {
  const order = AUTO_COLOR_FAMILIES.map((_, index) => index);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
};

/**
 * Una discesa di ricerca locale da una partenza casuale: per ogni cliente si
 * prova ogni altra famiglia, sia **assegnandola** sia **scambiandola** col
 * cliente che già la usa, e si accetta ogni mossa che abbassa il costo, finché
 * nessuna mossa migliora più. Le variazioni di costo si calcolano solo sulle
 * righe toccate (O(clienti) per mossa).
 */
const localSearch = (graph: ClientGraph, rng: () => number) => {
  const count = graph.weights.length;
  const order = shuffledFamilies(rng);
  const assigned = Array.from({ length: count }, (_, i) => order[i % order.length]);
  let cost = assignmentCost(graph, assigned);

  for (let improved = true; improved; ) {
    improved = false;
    for (let group = 0; group < count; group++) {
      for (let family = 0; family < AUTO_COLOR_FAMILIES.length; family++) {
        const current = assigned[group];
        if (family === current) continue;

        // Mossa 1: assegnazione diretta.
        const before = rowCost(graph, assigned, group);
        assigned[group] = family;
        const deltaAssign = rowCost(graph, assigned, group) - before;
        assigned[group] = current;

        // Mossa 2: scambio con il cliente che già usa la famiglia.
        const holder = assigned.indexOf(family);
        let deltaSwap = Infinity;
        if (holder >= 0) {
          const beforePair =
            rowCost(graph, assigned, group) +
            rowCost(graph, assigned, holder) -
            pairCost(graph, group, holder, current, family);
          assigned[group] = family;
          assigned[holder] = current;
          deltaSwap =
            rowCost(graph, assigned, group) +
            rowCost(graph, assigned, holder) -
            pairCost(graph, group, holder, family, current) -
            beforePair;
          assigned[group] = current;
          assigned[holder] = family;
        }

        const delta = Math.min(deltaAssign, deltaSwap);
        if (delta < -1e-9) {
          if (deltaSwap <= deltaAssign) assigned[holder] = current;
          assigned[group] = family;
          cost += delta;
          improved = true;
        }
      }
    }
  }

  return { assigned, cost };
};

/**
 * Famiglia di ogni cliente: `SEARCH_RESTARTS` discese da partenze casuali, poi
 * estrazione casuale fra le soluzioni quasi-ottime.
 */
const assignFamilies = (graph: ClientGraph, rng: () => number): number[] => {
  if (graph.weights.length === 0) return [];
  const solutions = Array.from({ length: SEARCH_RESTARTS }, () => localSearch(graph, rng));
  const best = Math.min(...solutions.map((solution) => solution.cost));
  const nearBest = solutions.filter(
    (solution) => solution.cost <= best * NEAR_BEST_RATIO + NEAR_BEST_SLACK
  );
  return nearBest[Math.floor(rng() * nearBest.length)].assigned;
};

/* --- API pubblica ------------------------------------------------------------ */

/**
 * Ricolora l'intera flotta per cliente. Restituisce **nuovi** stalli (gli input
 * non vengono mai mutati); posizioni, misure, ID, note e bordi restano intatti.
 *
 * @param bays Flotta corrente (da 1 a `MAX_BAYS` stalli).
 * @param rng  Sorgente casuale in [0, 1) — `Math.random` di default.
 */
export const autoColorFleet = (bays: DeckBay[], rng: () => number = Math.random): DeckBay[] => {
  const { groups, groupIndex, graph } = buildClientGraph(bays);
  const families = assignFamilies(graph, rng);

  const colorFor = (item: PlacedItem): string => {
    if (!isLabeledItem(item)) return AUTO_COLOR_UNLABELED;
    const index = groupIndex.get(normalizeClientKey(item.name))!;
    const group = groups[index];
    const shades = shadeIndexes(group.formats.length);
    const shade = shades[group.formats.indexOf(formatKey(item))];
    return AUTO_COLOR_FAMILIES[families[index]].shades[shade];
  };

  return bays.map((bay) => ({
    ...bay,
    items: bay.items.map((item) => ({ ...item, color: colorFor(item) })),
  }));
};

/** `true` se almeno un collo ha cambiato tinta fra le due flotte (stesso ordine). */
export const fleetColorsDiffer = (before: DeckBay[], after: DeckBay[]): boolean =>
  before.some((bay, bayIdx) =>
    bay.items.some((item, itemIdx) => item.color !== after[bayIdx]?.items[itemIdx]?.color)
  );
