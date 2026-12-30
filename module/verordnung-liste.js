import { ladeAktiveVerordnungen } from './verordnung-uebersicht.js?v=20261230of3';
/**
 * verordnung-liste.js — die Seite „Verordnungen" (geteilter Aufbau, 21.12.2026).
 *
 * Links jede Verordnung mit einem Satz, was sie gerade braucht; rechts eine Kurzansicht mit einem
 * Hauptknopf. „Verordnung öffnen" zeigt an derselben Stelle das volle Detail mit der Muster-13-Maske
 * (module/verordnung-detail.js). Was eine Verordnung braucht, rechnet module/verordnung-ansicht.js.
 *
 * Beide Zweige (Physio/Ergo/Logo und Podologie) kommen aus `ladeAktiveVerordnungen` — praxisweit und
 * ohne Filter auf „läuft noch". Eine eigene Ladefunktion wäre die dritte Stelle mit derselben Regel.
 *
 * Die Nummer im Kopf (z. B. „1-3" = Patient 1, dritte Verordnung) steht auch auf der Rechnung und im
 * DTA-Datensatz (Feld INV-4); mit ihr spricht man mit der Kasse. Regel: module/belegnummer.js.
 */
import { zuschnittAufbereitet } from './standort-zuschnitt.js?v=20261209i1';
import { oeffneStatusDialogFuer } from './abrechnungsstatus.js?v=20261229e13';
import { leerHtml, fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import { mitFehlerMelder } from './kopf-dokumente.js?v=20261230of3';
import { zeigeVerordnungDetail, verwerfeVerordnungDetailLauf } from './verordnung-detail.js?v=20261230of3';
import { maskeHeimschicken, istVeraendert } from './verordnung-maske.js?v=20261230of3';
import { darfVerwerfen } from './verwerfen-schutz.js?v=20261229e13';
import { on } from './signal.js?v=20260813';
import { heuteBerlin } from './anfrage-slots.js?v=20261223kd1';
import { verdrahteListe, zeigePerson, mehrMenue, hinweisHtml } from './geteilte-ansicht.js?v=20261223kd1';
import { verdrahteStart, zeigeFilter, zeigeStart } from './start-ansicht.js?v=20261227st5';
import { lageVon, lagenVon, zeileHtml, kurzHtml, mehrVon, suchtextVon, abrechnungsPanel, VERORDNUNG_LAGEN } from './verordnung-ansicht.js?v=20261229e13';
import { planeOffeneTermine } from './verordnung-serie.js?v=20261230of3';

/**
 * Die gewählte Verordnung; überlebt das Neuladen nach dem Speichern.
 * @type {{ quelle: string, id: string } | null}
 */
let _auswahl = null;
/** Steht rechts das volle Detail (Maske) statt der Kurzansicht? */
let _voll = false;
let _suche = '';
/** 'zutun', 'alle' oder eine Zeile der Startansicht (VERORDNUNG_LAGEN). @type {string | null} null = noch nicht gewählt */
let _filter = null;
let _fehler = false;
/** @type {any[]} */
let _liste = [];
/** @type {any} */
let _ctx = null;
let _lauf = 0;
let _hoertZu = false;
/** @type {ReturnType<typeof mehrMenue> | null} */
let _mehr = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let _spaeter;

const el = (/** @type {string} */ id) => document.getElementById(id);
const gleich = (/** @type {any} */ v) => !!_auswahl && v.id === _auswahl.id && v.quelle === _auswahl.quelle;
const aktuelle = () => _liste.find(gleich) || null;
const darf = (/** @type {string} */ panelId) => (_ctx?.darf ? _ctx.darf(panelId) : true);
const lage = (/** @type {any} */ v) => lageVon(v, { heute: heuteBerlin(), darf });

/**
 * Verordnungen laden und zeichnen.
 *
 * @param {object} ctx
 * @param {any} ctx.supabase
 * @param {string} ctx.ownerId
 * @param {(s:string)=>string} ctx.escapeHtml
 * @param {string} [ctx.rolle]
 * @param {string} [ctx.apiBase]
 * @param {() => void} [ctx.onNeu]  „Verordnung erfassen"
 * @param {(o:object) => Promise<any>} [ctx.frage]  Rückfrage-Dialog (`showConfirmModal`)
 * @param {() => (string|null)} [ctx.aktiverStandort]  Standort-Id, wenn getrennt gefiltert werden soll (Phase I)
 * @param {(panelId: string) => boolean} [ctx.darf]  darf die Person diese Seite öffnen?
 * @param {(panelId: string) => any} [ctx.wechsle]
 * @param {(leadId: string) => any} [ctx.oeffneAkte]
 * @param {(preset: any) => Promise<any>} [ctx.starteSerienplanung]
 * @param {(text: string, art?: string) => void} [ctx.toast]
 */
export async function verordnungenListeLaden(ctx) {
  _ctx = ctx;
  const tbody = el('vordTbody');
  if (!tbody) return;
  verdrahten(ctx);
  const lauf = ++_lauf;

  // Neuladen dimmt die Zeilen statt sie zu leeren — sonst blitzt die Liste bei jeder Kleinigkeit weiß auf.
  if (tbody.dataset.geladen === '1') tbody.style.opacity = '0.45';
  else tbody.innerHTML = hinweisHtml('Lädt …');

  // Der gemeinsame Lader macht aus einem Fehler still eine kürzere Liste; der zählende Client merkt es.
  const melder = mitFehlerMelder(ctx.supabase);
  // Phase I: Standort-Zuschnitt wie Podologie-Abrechnung/Fristen (KARARLAR 28.08.: praxisweit, getrennt nur auf
  // Wunsch; Zeilen ohne Patient/Standort bleiben überall sichtbar).
  const roh = await ladeAktiveVerordnungen(melder.client, { ownerId: ctx.ownerId, nurAktive: false, mitTerminen: true });
  if (lauf !== _lauf) return;
  _liste = zuschnittAufbereitet(roh, ctx.aktiverStandort?.());
  tbody.style.opacity = '';
  tbody.dataset.geladen = '1';
  zeichne(melder.fehler());
}

/** @param {boolean} ladefehler */
function zeichne(ladefehler) {
  const tbody = el('vordTbody'), empty = el('vordListEmpty');
  if (!tbody || !empty) return;
  _fehler = ladefehler;
  const zuTun = _liste.filter((v) => lage(v).zuTun).length;
  if (_filter === null && _liste.length) _filter = zuTun ? 'zutun' : 'alle';

  // Ganz oder teilweise nicht geladen: sagen, nicht wie „keine Verordnungen" aussehen lassen.
  empty.innerHTML = ladefehler
    ? fehlerHtml(_liste.length ? 'Nicht alle Verordnungen konnten geladen werden. Die Liste ist unvollständig.' : 'Verordnungen konnten nicht geladen werden. Bitte Verbindung prüfen.')
    : _liste.length ? '' : leerHtml({ text: 'Noch keine Verordnungen erfasst.', symbol: 'dokument', aktion: _ctx?.onNeu ? { schluessel: 'neu', label: 'Verordnung erfassen' } : undefined });
  empty.hidden = !empty.innerHTML;

  // Nur eine Auswahl aus der Suche/dem Speichern bleibt auch dann stehen, wenn sie (noch) nicht in der Liste ist.
  if (!_voll && !aktuelle()) _auswahl = null;
  zeichneZeilen();
}

/** Zeilen nach Umschalter, Zeile der Startansicht oder Suche. Die Suche geht über alle Verordnungen. */
function zeichneZeilen() {
  const tbody = el('vordTbody');
  if (!tbody) return;
  const worte = _suche.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const heute = heuteBerlin(), inLage = (/** @type {any} */ v) => lagenVon(v, heute).includes(String(_filter));
  if (_filter && VERORDNUNG_LAGEN[_filter] && !_liste.some(inLage)) _filter = 'alle';   // die letzte ist erledigt
  const art = _filter ? VERORDNUNG_LAGEN[_filter] : undefined;
  const zeilen = _liste.filter((v) => {
    if (!worte.length && art) return inLage(v);
    if (!worte.length) return _filter !== 'zutun' || lage(v).zuTun || gleich(v);
    const text = suchtextVon(v, lage(v));
    return worte.every((w) => text.includes(w));
  });
  zeigeFilter(el('vordGeteilt'), art && !worte.length ? art.titel : '', zeilen.length);
  tbody.innerHTML = zeilen.map((v) => zeileHtml(v, lage(v), gleich(v))).join('');
  document.querySelectorAll('#vordFilter button').forEach((b) => b.setAttribute('aria-pressed', String(!worte.length && /** @type {HTMLElement} */ (b).dataset.filter === _filter)));
  const info = el('vordSucheInfo');
  if (info) {
    info.textContent = worte.length ? (zeilen.length ? `${zeilen.length} Treffer in allen Verordnungen` : 'Keine Verordnung passt zur Suche.')
      : _liste.length && !zeilen.length ? 'Gerade ist nichts zu tun.' : '';
    info.hidden = !info.textContent;
  }
  zeichneKurz();
}

function zeichneKurz() {
  const box = el('vordKurz');
  if (!box) return;
  box.hidden = _voll;
  if (_voll) { zeigeStart(el('vordGeteilt'), null); return; }
  const v = aktuelle();
  if (!v) { box.innerHTML = ''; box.hidden = true; zeichneStart(); return; }
  zeigeStart(el('vordGeteilt'), null);
  box.innerHTML = kurzHtml(v, lage(v), { darf });
  _mehr?.einsetzen(box);
}

/** Anzahlen statt Namen, solange keine Verordnung gewählt ist. */
function zeichneStart() {
  const huelle = el('vordGeteilt'), n = _liste.length, heute = heuteBerlin(), anlegen = _ctx?.onNeu ? { akt: 'neu', text: 'Verordnung erfassen' } : null;
  if (!n && !_fehler) {
    zeigeStart(huelle, { titel: 'Verordnungen', unter: 'Hier steht später, was jede Verordnung gerade braucht.', schritte: ['Verordnung erfassen', 'Angaben prüfen', 'Termine buchen'] });
    return;
  }
  const lagen = _liste.map((v) => ({ v, l: lagenVon(v, heute) })), zaehle = (/** @type {string} */ k) => lagen.filter((x) => x.l.includes(k)).length;
  const bereit = lagen.filter((x) => x.l.includes('bereit') && darf(abrechnungsPanel(x.v))).length, kasse = lagen.filter((x) => x.l.includes('kasse') && darf(abrechnungsPanel(x.v))).length;
  zeigeStart(huelle, {
    titel: 'Verordnungen', unter: _fehler ? '' : n === 1 ? '1 Verordnung' : `${n} Verordnungen`,
    // Unvollständig geladen: keine Zahl, sonst läse man „nichts eilt".
    zeilen: Object.entries(VERORDNUNG_LAGEN).map(([k, l]) => ({ schluessel: k, titel: l.titel, text: l.text, rot: k !== 'termine', zahl: _fehler ? null : zaehle(k) })),
    fakten: _fehler ? [] : [['Bereit zur Abrechnung', bereit || null], ['Von der Kasse abgesetzt oder gekürzt', kasse || null]],
    aktiv: _filter || '', ruhig: 'Keine Frist eilt, alle Termine sind gebucht.', aktion: anlegen,
    hinweis: 'Die Suche findet auch Patient, Nummer und Stand, zum Beispiel „Bereit“.',
  });
}

/** Einmal verdrahten — sonst sammeln sich mit jedem Laden Zuhörer an. @param {any} ctx */
function verdrahten(ctx) {
  const neu = el('vordNeueBtn');
  if (neu && ctx.onNeu) neu.onclick = ctx.onNeu;
  const huelle = el('vordGeteilt');
  if (huelle && !huelle.dataset.gaVerdrahtet) {
    verdrahteListe(huelle, {
      waehle: (zeile, tastatur) => waehle(zeile, tastatur),
      zurueck: () => zeigePerson(huelle, false),
    });
    verdrahteStart(huelle, { panel: 'verordnungen', tun: { neu: () => _ctx?.onNeu?.() },
      filtere: (k) => {
        const feld = /** @type {HTMLInputElement | null} */ (el('vordSuche'));
        _suche = ''; if (feld) feld.value = '';
        _filter = k || 'alle';
        zeichneZeilen();
      },
      zurStart: () => { if (_voll) return false; _auswahl = null; if (_filter && VERORDNUNG_LAGEN[_filter]) _filter = 'alle'; zeichneZeilen(); return true; } });
    _mehr = mehrMenue('vordMehr', () => {
      const v = aktuelle();
      return v ? mehrVon(v, lage(v), { darf }).map((e) => ({ text: e.text, tun: () => { ausfuehren(e.akt); } })) : [];
    });
    el('vordKurz')?.addEventListener('click', (e) => {
      const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-ga-akt]'));
      if (b) ausfuehren(b.dataset.gaAkt || '');
    });
    el('vordFilter')?.addEventListener('click', (e) => {
      const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-filter]'));
      if (!b) return;
      _filter = b.dataset.filter === 'alle' ? 'alle' : 'zutun';
      const feld = /** @type {HTMLInputElement | null} */ (el('vordSuche'));
      _suche = '';
      if (feld) feld.value = '';
      zeichneZeilen();
    });
    el('vordSuche')?.addEventListener('input', (e) => { _suche = /** @type {HTMLInputElement} */ (e.target).value; zeichneZeilen(); });
    el('vordListEmpty')?.addEventListener('click', (e) => {
      const akt = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-hw-aktion]'))?.dataset.hwAktion;
      if (akt === 'neu') _ctx?.onNeu?.();
      else if (akt === 'neu-laden') verordnungenListeLaden(_ctx);
    });
    el('vordDetailClose')?.addEventListener('click', async () => { if (await darfMaskeVerlassen(_ctx?.frage)) schliesseVoll(); });
  }
  if (_hoertZu) return;
  _hoertZu = true;
  // Wer schreibt, meldet — hier wird zugehört (module/signal.js).
  on('verordnungen:changed', () => { if (el('vordTbody')?.isConnected) verordnungenListeLaden(_ctx); });
  // Termine ändern sich auch durch andere Personen am Kalender (Realtime): Satz und „nächster Termin"
  // nachziehen, gebündelt. Nicht, während jemand in der Maske tippt — das Neuzeichnen würde die
  // noch nicht gespeicherte Eingabe wegwerfen.
  on('bookings:changed', () => {
    clearTimeout(_spaeter);
    _spaeter = setTimeout(() => {
      if (!el('panel-verordnungen')?.classList.contains('active')) return;
      verordnungenListeLaden(_ctx);
      if (_voll && _auswahl && !istVeraendert()) zeigeDetail();
    }, 300);
  });
}

/** @param {HTMLElement} zeile @param {boolean} [tastatur] @returns {Promise<boolean>} false = Auswahl bleibt */
async function waehle(zeile, tastatur = false) {
  const neu = { quelle: zeile.dataset.quelle || '', id: zeile.dataset.vordId || '' };
  if (_voll) {
    // Bei offener Maske wandert mit den Pfeiltasten nur der Fokus; Enter öffnet die andere Verordnung.
    if (tastatur || !await darfMaskeVerlassen(_ctx?.frage)) return false;
    _auswahl = neu;
    markiere();
    zeigeDetail();
    return true;
  }
  _auswahl = neu;
  markiere();
  zeichneKurz();
  return true;
}

/** @param {string} akt */
async function ausfuehren(akt) {
  const v = aktuelle();
  if (!v || !_ctx) return;
  if (akt === 'oeffnen') { oeffneVoll(); el('vordDetailClose')?.focus({ preventScroll: true }); }
  else if (akt === 'akte') _ctx.oeffneAkte?.(v.leadId);
  else if (akt === 'abrechnung') {
    const ziel = abrechnungsPanel(v);
    if (ziel === 'rechnungen' && _ctx.schreibeRechnung) await _ctx.schreibeRechnung(v.id, v.leadId);
    else _ctx.wechsle?.(ziel);
  }
  else if (akt === 'status') oeffneStatusDialogFuer(v.id, { supabase: _ctx.supabase }).catch((err) => console.error('[verordnung-liste] Status:', err.message));
  else if (akt === 'termine') {
    const knopf = /** @type {HTMLButtonElement | null} */ (el('vordKurz')?.querySelector('[data-ga-akt="termine"]'));
    if (knopf?.disabled) return;
    if (knopf) knopf.disabled = true;
    const ok = await planeOffeneTermine({ supabase: _ctx.supabase, ownerId: _ctx.ownerId, v, starteSerienplanung: _ctx.starteSerienplanung, toast: _ctx.toast });
    if (knopf) knopf.disabled = false;
    if (!ok) verordnungenListeLaden(_ctx);   // der angezeigte Stand war alt
  }
}

function oeffneVoll() {
  _voll = true;
  const panel = el('vordDetailPanel');
  if (panel) panel.hidden = false;
  el('vordGeteilt')?.classList.add('ga--voll');
  zeichneKurz();
  zeigePerson(el('vordGeteilt'), true);
  panel?.parentElement?.scrollTo?.(0, 0);
  return zeigeDetail();
}

/** Zurück vom vollen Detail zur Kurzansicht derselben Verordnung. */
function schliesseVoll() {
  _voll = false;
  const titel = el('vordDetailName'), inhalt = el('vordDetailContent'), panel = el('vordDetailPanel');
  verwerfeVerordnungDetailLauf(inhalt);
  // Die Maske steht in diesem Bereich — sie muss RAUS, bevor `innerHTML` ihn leert, sonst ist das
  // einzige Exemplar weg (siehe verordnung-maske.js).
  if (inhalt?.querySelector('#rzMaskeWrap')) maskeHeimschicken();
  if (titel) titel.textContent = 'Verordnung';
  if (inhalt) { inhalt.innerHTML = ''; delete inhalt.dataset.geladen; }
  if (panel) panel.hidden = true;
  el('vordGeteilt')?.classList.remove('ga--voll');
  zeichneZeilen();
  if (!aktuelle()) zeigePerson(el('vordGeteilt'), false);
  /** @type {HTMLElement | null} */ (el('vordKurz')?.querySelector('[data-ga-akt="oeffnen"]'))?.focus({ preventScroll: true });
}

/** Die gewählte Verordnung ganz aufschlagen, mit der änderbaren Muster-13-Maske (Kemal, 06.09.2026). */
function zeigeDetail() {
  if (!_auswahl || !_ctx) return Promise.resolve();
  return zeigeVerordnungDetail({
    supabase: _ctx.supabase,
    quelle: _auswahl.quelle,
    verordnungId: _auswahl.id,
    titel: el('vordDetailName'),
    inhalt: el('vordDetailContent'),
    escapeHtml: _ctx.escapeHtml,
    rolle: _ctx.rolle,
    apiBase: _ctx.apiBase,
    mitNotizen: _ctx.mitNotizen,
    toast: _ctx.toast,
    frage: _ctx.frage || null,   // F12: Rückfrage im Therapiebericht
    bearbeitbar: true,           // in der Patientenakte bleibt es bei der Leseansicht — es gibt nur EIN Exemplar der Maske
  });
}

/**
 * V2.09b (13.11.2026): Sprung aus der Inhaber-Dokumentsuche der Kopfleiste (module/kopf-dokumente.js)
 * und aus Aufgaben. Öffnet das volle Detail — kein zweiter Detailweg (fonksiyon-ustasi). Rolle/Scope
 * prüft der Aufrufer vorher. Ungespeicherte Eingaben in der Maske werden nicht verworfen.
 * @returns {boolean} false, wenn nicht geöffnet
 */
export function oeffneVerordnungAusSuche({ supabase, escapeHtml, quelle, id, rolle, apiBase }) {
  if (!['physio', 'podologie'].includes(quelle) || !id || istVeraendert()) return false;
  // Die Liste lädt der Seitenwechsel; bis dahin reicht, was der Aufrufer mitgibt.
  _ctx = { ...(_ctx || {}), supabase, escapeHtml, rolle, apiBase };
  _auswahl = { quelle, id };
  markiere();
  oeffneVoll();
  return true;
}

/** B-16: ein Klick auf eine andere Zeile verwarf die angefangene Änderung ohne Rückfrage. */
async function darfMaskeVerlassen(frage) {
  return !istVeraendert() || await darfVerwerfen(frage, 'Die Änderung an der geöffneten Verordnung');
}

function markiere() {
  document.querySelectorAll('#vordTbody .vord-row').forEach((r) => {
    const z = /** @type {HTMLElement} */ (r);
    const treffer = !!_auswahl && z.dataset.vordId === _auswahl.id && z.dataset.quelle === _auswahl.quelle;
    z.classList.toggle('vord-row-gewaehlt', treffer);
    z.setAttribute('aria-current', String(treffer));
  });
}
