# AGENTS.md — TRUCK PLANNER 2D

## 1. MISSIONE DEL PROGETTO
`truck-planner` è una web app desktop-first ad alta precisione millimetrica per la pianificazione e l'ottimizzazione grafica del carico (stiva) su semirimorchi e motrici (prevalentemente frigorifere).
Sostituisce definitivamente i vecchi layout Excel a celle unite, operando su un piano cartesiano continuo 2D vettoriale.

---

## 2. STACK TECNOLOGICO TASSATIVO (ANTI-OBSOLESCENZA)
- **Framework & Runtime:** React 19 + TypeScript + Vite.
- **Styling:** Tailwind CSS v4 (utilizzare la sintassi moderna `@import "tailwindcss";`, no vecchi file di configurazione deprecati).
- **Icone:** `lucide-react`.
- **Motore Grafico:** **SVG Vettoriale Nativo**. Niente librerie pesanti o deprecate. Coordinate reali espresse in **centimetri (cm)** come numeri continui.
- **Regole TypeScript Rigide:** 
  - Usare SEMPRE `import type { ... } from './types'` quando si importano interfacce o tipi (onde evitare errori di runtime di tipo SyntaxError con Vite).
  - Codice tipizzato rigorosamente (`strict: true`).

---

## 3. DOMINIO LOGISTICO & REGOLE MATEMATICHE

### Orientamento del Pianale
- Il pianale è orientato **esclusivamente in verticale**:
  - `Y = 0` (in alto): **CABINA**
  - `Y = Lunghezza Veicolo` (in basso): **PORTE POSTERIORI**
  - `X = 0` (a sinistra): Parete sinistra
  - `X = Larghezza Veicolo` (a destra): Parete destra

### Preset Veicoli Principali
1. `bilico_cc`: Bilico CC Fiori — Larghezza **250 cm** × Lunghezza **1328 cm** (13,28 m). *(preset di default di ogni nuovo stallo)*
2. `bilico_std`: Bilico Frigo — Larghezza **245 cm** × Lunghezza **1328 cm** (13,28 m).
3. `motrice_3a`: Motrice 3 Assi — Larghezza **250 cm** × Lunghezza **760 cm** (7,60 m).
4. `custom`: Dimensioni libere fornite dall'utente.

### Catalogo Colli Ufficiale
Tutti i colli operano in centimetri reali $(W \times L)$ e sono ruotabili di $90^\circ$ (invertendo $W$ ed $L$), eccetto lo Sfuso:
1. `PLT INDU`: $100 \times 120\text{ cm}$
2. `PLT EUR`: $80 \times 120\text{ cm}$
3. `PLT ½ EUR`: $80 \times 60\text{ cm}$
4. `CC` (Carrello Olandese per piante): $56{,}5 \times 135\text{ cm}$
5. `EC` (Carrello metallico industriale): $61 \times 81\text{ cm}$ (Nota: con 250 cm di larghezza, entrano 4 EC per fila se ruotati sul lato da 61 cm!).
6. `SFUSO`: Collo che occupa l'intera larghezza utile del mezzo ($W = \text{vehicle.width}$) e richiede solo la lunghezza in metri lineari ($L$). Non è ruotabile.
7. `CUSTOM`: Collo fuori sagoma a dimensioni arbitrarie.

---

## 4. ARCHITETTURA MODULARE & PREDISPOSIZIONI FUTURE
- **Modalità Attiva:** `PIANALE` (Focus attuale al 100%), in versione **centrale multi-pianale** (fino a 3 mezzi, vedi §4-bis).
- **Predisposizione Futura:** `GANCIERA` (Carne fresca appesa su 5 o 6 binari al tetto con logica LIFO e bilanciamento baricentro).
  - *Regola per l'Agent:* Non implementare la ganciera adesso, ma mantenere i componenti del pianale isolati (es. dentro cartelle o componenti modulari) per consentire l'inserimento futuro di un selettore di modalità senza dover rifattorizzare il core.

---

## 4-bis. CENTRALE MULTI-PIANALE (FINO A 3 MEZZI)

### Modello dati
- **`DeckBay` (`src/types.ts`)** — lo **stallo**: `{ id, vehicle, plate, items, notes }`. È l'unità di lavoro della centrale: ogni mezzo ha mezzo, targa, colli e note **propri**, su **coordinate locali** (`0…width`, `0…length`). La posizione dello stallo nella scena **non è mai un dato salvato**.
- **`HistorySnapshot`** = `{ bays, activeBayId, labelDensity }`: Undo/Redo copre l'intera flotta (aggiunta ed eliminazione di un mezzo sono passi pieni).
- **`ProjectFile` — schema `version: 2`**: `{ version: 2, app, timestamp, bays, activeBayId, labelDensity }`. I file **v1** (pianale singolo) restano apribili: `utils/fileStorage.ts` li riconosce e li **migra al volo** in un unico stallo `bay-1`.

### Dove vive cosa
| Responsabilità | File |
| --- | --- |
| Stato flotta, `activeBayId`, getter del mezzo attivo, `updateActiveBay` / `updateActiveItems` / `updateActiveNotes`, `handleAddBay` / `handleDeleteBay`, **clonazione del mezzo** (`handleCloneBay`), **riordino stalli** (`handleReorderBay`), **duplicazione della selezione** (`handleDuplicateSelected`), **travaso colli fra stalli** (`handleTransferItems`, `handleMoveItemsToBay`) | `src/App.tsx` |
| Geometria degli stalli: `BAY_SPACING_CM` (180 cm), `bayOffsets`, `nextBayOffset`, geometria dell'header, `MAX_BAYS` | `src/utils/bays.ts` |
| Fabbrica dello stallo di default (`createDefaultBay`) e `MAX_BAYS` | `src/constants.ts` |
| Canvas affiancato + header di stallo (pillola pulita, senza "X") + **Drag Overlay cross-pianale** (`#canvas-drag-overlay`) | `src/components/TruckCanvas.tsx` |
| Pillole del Mezzo Attivo + Totale Flotta + comando `Elimina` + **`[ 📋 Clona ]`** (`#btn-clone-bay`) e **frecce di riordino stalli** (`#btn-reorder-bay-left` / `-right`) + orientamento di stampa | `src/components/ControlDeck.tsx` |
| Pulsanti rapidi `➔ MEZZO n` ("Sposta su altro Mezzo") e **`[ 📋 Duplica ]`** (`#btn-duplicate-selected`, gemello della scorciatoia `Ctrl / Cmd + D`) nella card dei colli selezionati | `src/components/ItemInspector.tsx` |
| **Colora per cliente** (`#btn-auto-color`, nell'HUD del canvas accanto alla densità etichette): funzione pura `autoColorFleet`, palette dedicata `AUTO_COLOR_FAMILIES` (12 famiglie × 3 sfumature a passo calibrato), grigio riservato `AUTO_COLOR_UNLABELED` | `src/utils/autoColor.ts` (logica), `handleAutoColorFleet` in `src/App.tsx`, pulsante in `src/components/TruckCanvas.tsx` |
| Una pagina A4 per mezzo + foglio unico di flotta (verticale con 1–2 mezzi, panoramico con 3) | `src/components/PrintReport.tsx`, `src/utils/export.ts` (`getFleetExtent`, `buildFleetSvg`) |

### Regole non negoziabili
1. **Coordinate locali:** colli e note di uno stallo vivono sempre in `0…width` / `0…length`. La traslazione che li affianca è **solo presentazione** (`bayOffsets`) e non deve mai entrare nei dati salvati.
2. **Una sola porta d'ingresso:** ogni mutazione della stiva passa da `updateActiveBay` / `updateActiveItems` / `updateActiveNotes` — mai `setBays` sparso nei gestori. **Unica eccezione documentata: il travaso di colli fra due stalli** (`handleTransferItems` / `handleMoveItemsToBay` in `App.tsx`), che deve toccare **due** stalli nella **stessa** transizione di stato — altrimenti produrrebbe due fotogrammi e due render intermedi con i colli "in nessun pianale". **Seconda eccezione documentata: la colorazione per cliente** (`handleAutoColorFleet`), che ricolora **tutta la flotta** in un unico `setBays` perché lo stesso cliente deve avere la stessa tinta su ogni mezzo.
3. **Getter del mezzo attivo:** `resolveActiveBay(bays, activeBayId)` con fallback al primo stallo, così l'app non resta mai senza bersaglio dopo un Undo o l'apertura di un file.
4. **Limiti:** massimo `MAX_BAYS = 3` mezzi; l'ultimo stallo rimasto non è mai eliminabile e l'eliminazione di uno stallo con carico chiede conferma (`window.confirm`).
5. **Separazione degli spazi:** lo stacco `BAY_SPACING_CM = 180` cm accoglie righello metrico e badge LDM senza collisioni; l'header di stallo resta entro `BAY_HEADER_WIDTH_CM` per non invadere il pianale successivo.
6. **Stampa a due modalità:** `clean` = un unico foglio con tutti i pianali affiancati — **A4 verticale** con 1 o 2 mezzi, **A4 panoramico** con 3 (`bays.length >= 3`); `full` = **A4 verticale**, una pagina per mezzo più la pagina di servizio `TOTALE FLOTTA`. L'orientamento è deciso da `ControlDeck.triggerPrint`, che inietta la regola `@page` in `<head>` durante la stampa e — solo in orizzontale — marca `<html>` con `data-print-landscape="true"` (il CSS adatta `.print-clean-sheet`): in CSS `@page` non ammette selettori di modalità. Entrambi gli attributi e il foglio temporaneo sono rimossi all'`afterprint`.
7. **Nessun comando distruttivo sul canvas:** l'header di stallo è una pillola cliccabile (`MEZZO n` + badge `ATTIVO`) e **non** porta alcuna icona "X" / cestino; l'eliminazione di un mezzo passa solo dal pulsante `Elimina` della sidebar (`#btn-delete-bay`).
8. **Travaso colli cross-pianale (fase 2):** i colli in movimento vivono **solo** nel layer SVG globale `#canvas-drag-overlay`, reso **in coda** al gruppo di mondo (dopo tutti gli stalli) e mai dentro il gruppo dello stallo di partenza: è l'unico modo perché il fondo bianco (`fill="white"`) del camion adiacente non li copra. Nello stallo di partenza restano come **sagoma fantasma** (`opacity 0.35` + bordo tratteggiato). Lo snap magnetico e il clamping di gruppo usano **veicolo e colli dello stallo sotto il cursore** (`view.offset ≤ X ≤ view.offset + view.width`), con uno scarto **unico** per tutti i membri, quindi la geometria reciproca del blocco non cambia mai. Il rilascio nel **canale di 180 cm** è **annullamento elastico (Opzione A)**: nessuna mutazione, nessun passo in cronologia, ritorno elastico alla partenza. Il rilascio su un altro mezzo è **atomico** (due stalli nella stessa transizione), rende il bersaglio il **Mezzo Attivo** e vale **UN solo passo** di Undo insieme al rilascio sullo stesso pianale. Il pulsante rapido `➔ MEZZO n` dell'`ItemInspector` usa `findSmartSpawnPosition` (first-fit Cabina → Porte) e segue la stessa regola di cronologia.
9. **Clonazione, riordino e duplicazione (fase 3):** clonare un mezzo (`handleCloneBay`) significa **rigenerare tutti gli ID** — colli con `makeItemId`, note col prefisso `note_` — perché due stalli non possono mai condividere un ID; il gemello diventa subito il Mezzo Attivo e la sua targa porta il suffisso ` (copia)`. Riordinare (`handleReorderBay`) scambia due stalli **nella stessa transizione** senza toccare colli, note o quote: l'affiancamento si riallinea da solo via `bayOffsets`. Duplicare la selezione (`handleDuplicateSelected`) piazza le copie nel **primo slot utile** (`findSmartSpawnPosition`) e sposta la selezione su di esse. Tutte e tre le operazioni valgono **UN solo passo** di Undo e i duplicati si calcolano **fuori** dagli updater di stato (React 19 li invoca due volte in `StrictMode`: generarli dentro produrrebbe ID fantasma).
10. **Ancoraggio verticale unico (asse Y):** la posizione verticale della centrale è calcolata da **una sola** formula, `anchoredPanY(zoom) = PAN_TOP_MARGIN_PX + CABINA_LABEL_OFFSET_CM × zoom` (40 px + 128 cm × zoom), condivisa da `fitView` (inquadratura automatica e `Reset`) e da `clampPanY` in `TruckCanvas.tsx`. É un'**ancora**, non una centratura: il bordo alto dell'header di stallo resta sempre a 40 px dal bordo alto del viewport. Aggiungere, eliminare o riconfigurare un mezzo può cambiare lo zoom (e quindi la larghezza della vista), **mai** traslare verticalmente i pianali già in scena. Nel clamp, il Caso A («la scena logica entra interamente nel viewport») deve restituire **esattamente** lo stesso valore di `fitView`, e il Caso B deve avere un intervallo ben definito (`minPanY ≤ maxPanY`).

11. **Colora per cliente:** `#btn-auto-color` ricolora l'**intera flotta** ignorando la selezione. GROUP BY etichetta (`normalizeClientKey`: trim, spazi compattati, maiuscolo): stesso cliente → stessa famiglia su tutti i mezzi; dentro un cliente i formati (`code`, più le misure per i `CUSTOM`) sono ordinati per superficie e il **più piccolo è il più chiaro**, con sfumature **adiacenti** (base Tailwind 200, poi un passo e due passi) perché la differenza di formato resti leggera. Il passo è **calibrato in OKLab** (calo di luminosità ΔL ≈ 0,042, riferimento lime 200 → 300) e uguale per tutte le famiglie: le rampe Tailwind non sono uniformi (nel rosso 200 → 300 il salto è quasi doppio). La **vicinanza è "a colpo d'occhio"**: per ogni coppia di clienti dello stesso mezzo il peso vale 1 se due loro colli si toccano (entro 5 cm, anche affiancati) e cala linearmente fino a 0 a `PROXIMITY_RADIUS_CM = 300` cm fra i bordi più prossimi. L'assegnazione minimizza un **costo globale** = Σ coppie [peso × somiglianza di tonalità OKLCH (finestra 90°, al quadrato)] + penalità di riuso della famiglia, con **ricerca locale a 24 partenze casuali** (mosse: assegna / scambia famiglia) ed estrazione casuale fra le soluzioni quasi-ottime (costo ≤ migliore × 1,15 + 0,02). Così due clienti vicini ma non contigui non ricevono mai tinte quasi gemelle. **Distribuzione globale:** ogni coppia di clienti dello **stesso mezzo**, anche lontani, paga una penalità lineare di "gemellanza" sotto `TWIN_HUE_THRESHOLD_DEG = 32°` (peso 1): quando i clienti sono meno delle famiglie si usa il sottoinsieme di tinte più distanziato (con 9 clienti la tonalità minima sullo stesso mezzo sale da ~21° a ~28°). Le famiglie si riusano solo a palette esaurita. La palette ha **12 famiglie**: il "purple" è escluso perché gemello del "violet" (13° di tonalità). I colli senza etichetta (nome vuoto o nome di catalogo, es. `PLT EUR`) vanno nel grigio riservato `#E2E8F0`, escluso dalla palette. La nuova flotta si calcola **fuori** dall'updater (StrictMode), ogni clic dà una variante diversa (ritentativi finché almeno una tinta cambia) e vale **UN solo passo** di Undo; il pulsante è spento se nessun collo ha un'etichetta.

### Verifica automatica
`node scripts/verify-multi-bay.mjs http://localhost:5199/truck-planner/` (con il dev server attivo) copre affiancamento, limite di flotta, pillole, totale flotta, salvataggio v2, migrazione v1, eliminazione con conferma, l'assenza di ogni icona "X" sul canvas, la geometria dell'header di stallo e le due stampe con l'orientamento misurato sotto emulazione di stampa (verticale con 1–2 mezzi, panoramico con 3).

`node scripts/verify-bay-transfer.mjs http://localhost:5199/truck-planner/` copre il **travaso colli cross-pianale**: layer `#canvas-drag-overlay` in coda agli stalli, sagoma fantasma nello stallo di partenza, transito libero nel canale di 180 cm (`zona neutra`), contorno blu e badge `📥 Rilascia per caricare su MEZZO n` sul pianale bersaglio, snap magnetico a filo parete, trasferimento reale con coordinate locali e Mezzo Attivo che segue, **un solo `Ctrl + Z`** per annullare l'intero gesto, annullamento elastico nel canale e pulsante rapido `➔ MEZZO n` dell'`ItemInspector`. Entrambe le suite usano **eventi mouse reali** via CDP e non richiedono dipendenze aggiunte.

`node scripts/verify-fleet-advanced.mjs http://localhost:5199/truck-planner/` copre la **flotta avanzata**: comparsa di `[ 📋 Clona ]` e assenza delle frecce con un solo mezzo, clonazione con configurazione veicolo identica, targa ` (copia)`, colli e note identici per posizione/misure/tinta ma con **ID tutti nuovi**, originale intatto, nuovo mezzo reso attivo, **un solo `Ctrl + Z`** che riporta la flotta a un mezzo. Poi il **riordino**: frecce nascoste con 1 mezzo e disabilitate agli estremi, `[ ◀ ]` che scambia lo stallo attivo col precedente riallineando gli offset (0 / 430 / 860 cm), le intestazioni `MEZZO n`, il carico agganciato al proprio mezzo (confronto per ID, non per posizione) e la sequenza delle pagine A4, con Undo singolo. Infine la **duplicazione**: riga azioni a tre pulsanti (`Ruota 90° · Duplica · Cancella`), `[ 📋 Duplica ]` e `Ctrl + D` che piazzano le copie nel **primo slot utile** (verificato con un oracolo first-fit indipendente), selezione spostata sui duplicati, Undo singolo, scorciatoia inerte senza selezione e mentre si scrive in un campo.

`node scripts/verify-auto-color.mjs http://localhost:5199/truck-planner/` copre il **Colora per cliente** (regola 11) su una flotta di due mezzi — il primo riproduce la geometria di un carico reale (31 colli, 9 clienti) con nomi anonimi: pulsante accanto alla densità e spento senza etichette, GROUP BY con normalizzazione, stessa tinta per cliente + formato anche fra mezzi, sfumatura più chiara per il formato più piccolo (EUR / INDU e `CUSTOM` per misure), famiglie diverse fra clienti e fra vicini 2D, e su 25 varianti casuali tonalità lontane fra clienti contigui (≥ 40°) e vicini non contigui entro 150 cm (≥ 30°; il caso reale a 60 cm ≥ 40°) e nessuna coppia di tinte quasi gemelle sullo stesso mezzo (≥ 26°), grigio riservato per i colli senza etichetta, contrasto testo ≥ 4,5 : 1 su tutta la palette, selezione ignorata, posizioni intatte, **un solo `Ctrl + Z`** per clic e una variante diversa a ogni clic.

`node scripts/verify-view-anchor.mjs http://localhost:5199/truck-planner/` copre l'**ancoraggio verticale della centrale** (regola 10): su tre formati di viewport (1600 × 1113, 1024 × 1400 stretto e alto, 1500 × 620 basso, imposti con `Emulation.setDeviceMetricsOverride`) verifica che il bordo alto dell'header di stallo resti a `PAN_TOP_MARGIN_PX = 40` px dal bordo alto del canvas, che il pianale sia sempre interamente visibile e che **aggiungere un mezzo (2 e 3) o cambiare configurazione non produca alcuna traslazione verticale** dei pianali già in scena (Δ esattamente `128 × Δzoom`: 0 px quando il fit non cambia zoom, sola riscalatura attorno all'ancora quando la larghezza è il vincolo del fit), oltre al `Reset / Adatta a schermo` che torna esattamente su `pan.y = 40 + 128 × zoom` ed è idempotente.

---

## 5. REQUISITI FUNZIONALI ATTUALI (ROADMAP OPERATIVA)

### Step 1: Canvas Base & Interattività (COMPLETATO)
- Rendering SVG del camion con quote metriche, Cabina e Porte.
- Aggiunta colli con click rapido o input sfuso.
- Trascina colli con pointer events.
- Rotazione rapida 90° con tasto Spazio o icona.
- Cancellazione con tasto `Canc` o icona cestino.

### Step 2: Precisione, Snapping Magnetico & Selezione (IN CORSO)
- **Snap Magnetico:** Quando un collo viene trascinato entro 5 cm dalla parete del camion o dal bordo di un collo adiacente, deve agganciarsi magneticamente a filo.
- **Rilevamento Collisioni:** Segnalazione visiva (bordo rosso/arancio) se due colli si sovrappongono o se escono dalla sagoma utile del camion.
- **Selezione Multipla:** Supporto per `Ctrl + Click` per selezionare più colli contemporaneamente e spostarli o cancellarli assieme.

### Step 3: Input Sequenziale a Lotti (Multi-Tappa)
- Form per inserimento rapido a righe (es. `4 INDU [Cliente A]` + `3 EUR [Cliente B]`).
- Motore di stiva automatica progressivo (dalla cabina verso le porte).

### Step 4: Condivisione & Output
- Pulsante per copiare negli appunti di sistema lo screenshot PNG ad alta risoluzione del pianale (per WhatsApp / Mail).
- Esportazione report di carico in PDF pulito.

---

## 6. LINEE GUIDA OPERATIVE PER GLI AGENTS
1. **Modifiche Mirate:** Non riscrivere interi file se basta modificare poche righe. Rispetta la struttura esistente.
2. **Nessun Regression Bug:** Prima di completare un task, assicurarsi che il server Vite non segnali errori di compilazione TypeScript.
3. **Design Sober & CAD-like:** Rispettare lo stile grafico minimale (sfondo bianco/grigio tenue, linee 1px nette, colori pastello ad alto contrasto per i colli, niente ombre superflue o 3D).