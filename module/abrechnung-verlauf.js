/**
 * abrechnung-verlauf.js — die Liste „Bisherige Abrechnungen" (seit 22.12.2026 links, geteilter Aufbau).
 *
 * Auftrag (Kemal, 08.09.2026):
 *   „Eskilerine bak deyince … üstte maviler, altta yeşiller ve kırmızılar,
 *    sarı yarı reddedilmiş. Üst yarıda liste, alt yarıda tıklananın bilgileri."
 *
 * Muster
 * ──────
 * Dieselbe Bauart wie `panel-verordnungen`: `verordnung-liste.js` (oben) +
 * `verordnung-detail.js` (unten), gekoppelt über `module/signal.js`. Der Plan
 * lässt genau zwei Wege zu — dem Muster folgen oder eine gemeinsame Hülle
 * herausziehen —, aber keine dritte Handschrift. Eine Hülle für zwei Nutzer zu
 * bauen wäre die teurere Variante; also das Muster.
 *
 * Was diese Datei ablöst
 * ──────────────────────
 * `renderAbrechnungHistory()` (`dashboard.js`, Stufe 4 des alten Assistenten).
 * Mit ihr geht das `ab_status_*`-Wörterbuch: dessen Wortlaut („Abgelehnt")
 * verwischt genau die Unterscheidung, die `gkv-302` mit Veto V2 verlangt —
 * abgewiesene DATEI (Prüfstufe 1–3) gegen abgesetzten BELEG (Prüfstufe 4).
 * Verbindlich ist ab hier der Wortlaut aus `abrechnung-status.js`.
 *
 * ⚠️ Ein Knopf ist NICHT mitgekommen: „Korrigieren & erneut vorbereiten".
 * Er setzte die Rezepte einer abgesetzten Datei zurück auf `bereit`, womit sie
 * in der nächsten ERSTrechnung (VKZ 01) gelandet wären — für die Kasse
 * derselbe Beleg zum zweiten Mal, also Doppelabrechnung (gkv-302, Veto V1:
 * Anlage 1 TP5 V21 Kap. 7.4.3, Korrekturverfahren Nr. 3). Der richtige Weg
 * (VKZ 04 + URI, seit Phase 5) steht stattdessen in `abrechnung-detail.js` —
 * `korrekturHtml()` für den Regelfall, `vkz01AusnahmeHtml()` für die zwei
 * Ausnahmen Nr. 21/22.
 */

import { fmtEur } from './geld.js?v=20260909';
import { aggregierterDateiStatus, dateiAnzeige, istVerworfen } from './abrechnung-status.js?v=20261225bt3';
import { emit } from './signal.js?v=20260813';
import { ladeAlleSeiten, ladeInBloecken } from './alle-seiten.js?v=20261227ef2';
import { zahlungsfrist } from './abrechnung-frist.js?v=20261230of2';
import { eintragHtml, hinweisHtml, markiere, verdrahteListe } from './geteilte-ansicht.js?v=20261223kd1';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import { zeigeAbrechnungAnsicht } from './abrechnung-ansicht.js?v=20261223kd1';

// ─── Reines Sortieren (ohne DOM — hier liegen die Tests) ────────────────────

/**
 * „Offen zuerst": was die Praxis noch anfassen muss, steht oben; was erledigt
 * ist, unten. Kleinere Zahl = weiter oben.
 *
 * Die Reihenfolge ist keine Statusachse, sondern eine Dringlichkeitsachse:
 *   0  Geld ist in Gefahr und es gibt etwas zu tun (absetzen/abweisen)
 *   1  teilweise — dasselbe, nur für einen Teil der Belege
 *   2  liegt hier herum und ist noch nicht bei der Kasse
 *   3  unterwegs, wir warten auf die Antwort
 *   4  angenommen, wir warten auf das Geld
 *   5  fertig
 *   9  abgebrochen — nie eine Datei gewesen
 */
export const DRINGLICHKEIT = {
  rejected: 0, abgewiesen: 0,
  teilweise_abgesetzt: 1,
  erstellt: 2, heruntergeladen: 2,
  gesendet: 3,
  accepted: 4,
  paid: 5,
  verworfen: 9,
};

/** @param {string} key @returns {number} */
export function dringlichkeit(key) {
  const r = DRINGLICHKEIT[key];
  // Unbekanntes nach ganz oben: ein Status, den niemand kennt, ist eher etwas,
  // das jemand ansehen sollte, als etwas, das erledigt ist.
  return r === undefined ? -1 : r;
}

const txt = (v) => String(v ?? '').toLocaleLowerCase('de-DE');
const num = (v) => Number(v) || 0;

/**
 * Sortiert die Dateiliste.
 *
 * `key === null` ist die Vorgabe „offen zuerst, dann Datum absteigend".
 * Ein Klick auf eine Spaltenüberschrift schaltet auf REINE Spaltensortierung —
 * die Dringlichkeit fällt dann weg, sonst wäre die Spalte nicht sortiert,
 * sondern nur innerhalb von Gruppen sortiert, und niemand fände die grösste
 * Summe. (Muster: `docSortCity`, dashboard.js — das einzige Vorbild im Projekt.)
 *
 * @param {Array<object>} zeilen  angereicherte Zeilen aus `ladeVerlauf()`
 * @param {string|null} key
 * @param {'asc'|'desc'} dir
 */
export function sortiereVerlauf(zeilen, key = null, dir = 'desc') {
  const liste = [...(zeilen || [])];
  const vz = dir === 'asc' ? 1 : -1;

  if (!key) {
    return liste.sort((a, b) =>
      dringlichkeit(a.anzeigeStatus) - dringlichkeit(b.anzeigeStatus)
      || String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }

  const wert = {
    datei:  (r) => txt(r.dateiname || r.rechnungsnummer || r.id),
    kasse:  (r) => txt(r.kassenName),
    belege: (r) => num(r.prescription_count),
    soll:   (r) => num(r.soll),
    offen:  (r) => num(r.offen),
    status: (r) => dringlichkeit(r.anzeigeStatus),
    datum:  (r) => String(r.created_at || ''),
  }[key] || ((r) => String(r.created_at || ''));

  return liste.sort((a, b) => {
    const x = wert(a), y = wert(b);
    if (x < y) return -1 * vz;
    if (x > y) return 1 * vz;
    // Gleichstand: immer dieselbe Reihenfolge, sonst springen Zeilen beim
    // Neuzeichnen sichtbar hin und her.
    return String(a.id).localeCompare(String(b.id));
  });
}

/**
 * Rechnet je Datei die vier Geldzahlen aus den drei Roh-Listen.
 * Rein, weil hier der Unterschied zwischen „Soll" und „Zuzahlung" sitzt, den
 * die alte Podologie-Liste vertauscht hatte.
 *
 * @param {Array<object>} dateien   `abrechnung`-Zeilen
 * @param {Array<object>} zeilen    `abrechnung_zeile` (netto_eur, absetzung_eur, abrechnung_id)
 * @param {Array<object>} zahlungen `abrechnung_zahlung` (betrag_eur, abrechnung_id)
 * @param {(ik:string)=>string} kassenName
 */
export function reichereAn(dateien, zeilen, zahlungen, kassenName = (ik) => ik) {
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const jeDatei = new Map();
  for (const z of zeilen || []) {
    const e = jeDatei.get(z.abrechnung_id) || { netto: 0, absetzung: 0 };
    e.netto     = r2(e.netto     + num(z.netto_eur));
    e.absetzung = r2(e.absetzung + num(z.absetzung_eur));
    jeDatei.set(z.abrechnung_id, e);
  }
  const bezahltJe = new Map();
  for (const z of zahlungen || []) {
    bezahltJe.set(z.abrechnung_id, r2((bezahltJe.get(z.abrechnung_id) || 0) + num(z.betrag_eur)));
  }

  return (dateien || []).map(a => {
    const e = jeDatei.get(a.id);
    // Ohne Zeilenbeträge (rekonstruierte Altdatei) gilt der Kopfsatz —
    // dieselbe Rückfallregel wie in fn_abrechnung_zahlung_status().
    const soll = e && e.netto > 0
      ? e.netto
      : r2(num(a.total_eur) - num(a.zuzahlung_total));
    const absetzung = e ? e.absetzung : 0;
    const bezahlt = bezahltJe.get(a.id) || 0;
    return {
      ...a,
      kassenName: kassenName(a.kostentraeger_ik) || a.kostentraeger_ik || '—',
      anzeigeStatus: aggregierterDateiStatus(a),
      soll, absetzung, bezahlt,
      offen: r2(soll - absetzung - bezahlt),
    };
  });
}

// ─── Zustand + Zeichnen ─────────────────────────────────────────────────────

let ctx = null;
let _zeilen = [];
let _sort = { key: null, dir: 'desc' };
let _auswahl = null;   // abrechnung.id
let _verdrahtet = false;

/**
 * @param {object} deps supabase · getOwnerId · escapeHtml · kassenName
 */
export function initAbrechnungVerlauf(deps) { ctx = deps; }

/** Nur für Tests/Fehlersuche. */
export function _verlaufZustand() { return { zeilen: _zeilen, sort: _sort, auswahl: _auswahl }; }

/** Welche Datei ist gerade aufgeschlagen? */
export function gewaehlteAbrechnung() { return _auswahl; }

export async function ladeAbrechnungVerlauf() {
  const tbody = document.getElementById('abVerlaufTbody');
  const empty = document.getElementById('abVerlaufEmpty');
  const ownerId = ctx?.getOwnerId?.();
  if (!tbody || !ownerId) return;
  _verdrahteEinmal();

  if (tbody.dataset.geladen === '1') tbody.style.opacity = '0.45';
  else tbody.innerHTML = hinweisHtml('Lädt…');

  // Alle Dateien, nicht nur die neuesten: sonst fehlen ältere in der Liste und in der Summe „offen“.
  const dateiRes = await ladeAlleSeiten((von, bis) => ctx.supabase.from('abrechnung')
    .select('id, kostentraeger_ik, dateiname, rechnungsnummer, verwerfungsgrund, total_eur, zuzahlung_total, prescription_count, rejected_count, status, storage_path, auftragsdatei_path, begleitzettel_path, signed_storage_path, signed_sha256, signed_at, encrypted_storage_path, encrypted_sha256, verschluesselt_am, verschluesselung_hinweis, zaa_uploaded_at, paid_at, created_at, betriebsart')
    .eq('owner_id', ownerId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(von, bis));
  // Nur die Summanden, nicht die ganzen Zeilen: die Detailansicht holt sie
  // ohnehin je Datei über den Server (GET /abrechnung/:id/zeilen). In Blöcken
  // je Datei und seitenweise: ungefiltert endete die Antwort still nach
  // 1000 Zeilen, Soll/Bezahlt/Offen älterer Dateien stimmten dann nicht.
  const ids = (dateiRes.data || []).map((/** @type {any} */ a) => a.id);
  /** @param {string} tabelle @param {string} spalten */
  const jeDatei = (tabelle, spalten) => ladeInBloecken(ids, (teil, von, bis) => ctx.supabase.from(tabelle).select(spalten)
    .eq('owner_id', ownerId).in('abrechnung_id', teil).order('id', { ascending: true }).range(von, bis));
  const [zeilenRes, zahlungRes] = await Promise.all([
    jeDatei('abrechnung_zeile', 'abrechnung_id, netto_eur, absetzung_eur'),
    jeDatei('abrechnung_zahlung', 'abrechnung_id, betrag_eur'),
  ]);

  if (dateiRes.error)   console.error('[abrechnung-verlauf/dateien]', dateiRes.error);
  if (zeilenRes.error)  console.error('[abrechnung-verlauf/zeilen]', zeilenRes.error);
  if (zahlungRes.error) console.error('[abrechnung-verlauf/zahlungen]', zahlungRes.error);

  if (dateiRes.error || zeilenRes.error || zahlungRes.error) {
    _zeilen = [];
    tbody.style.opacity = '';
    delete tbody.dataset.geladen;
    if (empty) empty.hidden = true;
    tbody.innerHTML = fehlerHtml('Die bisherigen Abrechnungen konnten nicht vollständig geladen werden.');
    tbody.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => ladeAbrechnungVerlauf());
    return;
  }

  _zeilen = reichereAn(dateiRes.data || [], zeilenRes.data || [], zahlungRes.data || [],
                       (ik) => ctx.kassenName?.(ik));

  _einstiegAktualisieren();

  tbody.style.opacity = '';
  if (!_zeilen.length) {
    tbody.innerHTML = '';
    delete tbody.dataset.geladen;
    if (empty) empty.hidden = false;
    return;
  }
  if (empty) empty.hidden = true;
  zeichneVerlauf();
}

/**
 * Eine Datei als Listenzeile: Kasse, rechts EIN Betrag, darunter ein Satz.
 * Rechts steht, was offen ist; ist nichts offen oder nach Kassenanteil sortiert, der Kassenanteil.
 * @param {any} a  angereicherte Zeile aus `reichereAn()`
 * @param {string | null} [sortKey]
 */
export function zeileVon(a, sortKey = null) {
  const verworfen = istVerworfen(a);
  const info = dateiAnzeige(a, a.anzeigeStatus);
  const b = String(a.betriebsart || '').trim();
  const ueber = istUeberfaellig(a);
  // O-131-Nachaudit (22.09.2026): signiert, aber nie verschlüsselt, darf nicht wie erledigt aussehen.
  const offenGelegt = !!a.signed_storage_path && !a.encrypted_storage_path;
  const n = a.prescription_count || 0;
  const istOffen = a.offen > 0.005 && sortKey !== 'soll';
  return {
    id: a.id,
    name: a.kassenName,
    rechts: verworfen ? '' : istOffen ? `${fmtEur(a.offen)} offen` : fmtEur(a.soll),
    unten: [
      !verworfen && b !== 'erprobung' && b !== 'echt' ? 'Test' : '',
      info.kurz,
      ueber ? 'Zahlung überfällig' : '',
      offenGelegt ? 'nicht verschlüsselt' : '',
      a.created_at ? new Date(a.created_at).toLocaleDateString('de-DE') : '',
      verworfen ? '' : `${n} Beleg${n === 1 ? '' : 'e'}`,
      verworfen ? (a.rechnungsnummer || '') : (a.dateiname || a.rechnungsnummer || ''),
    ].filter(Boolean).join(' · '),
    rot: ueber || offenGelegt || ['rejected', 'abgewiesen', 'teilweise_abgesetzt'].includes(a.anzeigeStatus),
  };
}

function zeichneVerlauf() {
  const liste = document.getElementById('abVerlaufTbody');
  if (!liste) return;
  liste.innerHTML = sortiereVerlauf(_zeilen, _sort.key, _sort.dir)
    .map((a) => eintragHtml({ ...zeileVon(a, _sort.key), aktiv: _auswahl === a.id, klasse: 'ab-verlauf-row' })).join('');
  liste.dataset.geladen = '1';
}

/** Zahlungsfrist abgelaufen (abrechnung-frist.js), und es ist noch Geld offen. */
export function istUeberfaellig(a, heute = new Date()) {
  if (!a?.zaa_uploaded_at) return false;
  if (!(Number(a.offen) > 0.005)) return false;
  // Wie `faelligkeit()` im Detail: Testdatei, abgelehnte und verworfene Datei werden nicht bezahlt.
  if (!['erprobung', 'echt'].includes(String(a.betriebsart || '').trim()) || a.status === 'rejected' || istVerworfen(a)) return false;
  return zahlungsfrist(a.zaa_uploaded_at, heute)?.ueberfaellig === true;
}

/**
 * Die Zeile über der Liste. `verworfen` zählt hier NICHT als Datei: es ist
 * kein Beleg unterwegs, kein Euro offen, nichts abgesetzt — nur eine
 * verbrannte Nummer. Wer sie mitzählt, meldet der Praxis Arbeit, die es
 * nicht gibt.
 * @returns {{dateien:number, offenZahl:number, offenSumme:number, rot:number, verworfen:number, text:string}}
 */
export function verlaufZusammenfassung(zeilen) {
  const alle = zeilen || [];
  const verworfen = alle.filter(a => istVerworfen(a)).length;
  const echt = alle.filter(a => !istVerworfen(a));
  const dateien = echt.length;
  const offenZahl = echt.filter(a => a.offen > 0.005).length;
  const offenSumme = echt.reduce((s, a) => s + (a.offen > 0 ? a.offen : 0), 0);
  const rot = echt.filter(a => a.anzeigeStatus === 'rejected' || a.anzeigeStatus === 'abgewiesen').length;

  let text;
  if (!alle.length) {
    text = 'Noch keine Abrechnungen erstellt';
  } else if (dateien === 0) {
    text = `Noch keine Abrechnungen erstellt · ${verworfen} verworfen`;
  } else {
    text = `${dateien} Datei${dateien > 1 ? 'en' : ''} · ${offenZahl} offen`
      + (rot ? ` · ${rot} abgesetzt` : '')
      + (verworfen ? ` · ${verworfen} verworfen` : '')
      + ` · ${fmtEur(offenSumme)} offen`;
  }

  return { dateien, offenZahl, offenSumme, rot, verworfen, text };
}

function _einstiegAktualisieren() {
  const el = document.getElementById('abEinstiegAltInfo');
  if (!el) return;
  el.textContent = verlaufZusammenfassung(_zeilen).text;
}

// ─── Ereignisse ─────────────────────────────────────────────────────────────

/** Einmal je Sitzung. Die Liste wird nur neu befüllt, deshalb hängen die Zuhörer an der Hülle. */
function _verdrahteEinmal() {
  if (_verdrahtet) return;
  _verdrahtet = true;
  verdrahteListe(document.getElementById('abGeteilt'), {
    waehle: (zeile) => {
      if (!zeile.dataset.abGoto) { waehle(zeile.dataset.gaId); return; }
      waehle(null);
      zeigeAbrechnungAnsicht('neu');
    },
    zurueck: () => zeigeAbrechnungAnsicht('einstieg'),
  });
  document.getElementById('abVerlaufSort')?.addEventListener('change', (e) => {
    const key = /** @type {HTMLSelectElement} */ (e.target).value || null;
    // Namen von A an, Zahlen und Daten vom größten an; umdrehen mit dem Knopf daneben.
    _sort = { key, dir: ['kasse', 'datei', 'status'].includes(key || '') ? 'asc' : 'desc' };
    _zeichneRichtung();
    zeichneVerlauf();
  });
  document.getElementById('abVerlaufRichtung')?.addEventListener('click', () => {
    _sort.dir = _sort.dir === 'asc' ? 'desc' : 'asc';
    _zeichneRichtung();
    zeichneVerlauf();
  });
}

function _zeichneRichtung() {
  const knopf = document.getElementById('abVerlaufRichtung');
  if (!knopf) return;
  knopf.hidden = !_sort.key;
  const pfeil = knopf.querySelector('.sort-icon');
  if (pfeil) pfeil.textContent = _sort.dir === 'asc' ? '↑' : '↓';
  knopf.setAttribute('aria-label', _sort.dir === 'asc' ? 'Aufsteigend, umdrehen' : 'Absteigend, umdrehen');
}

/**
 * Datei aufschlagen (oder Auswahl aufheben). Der rechte Bereich hört über
 * `signal.js` zu — dieselbe Kopplung wie zwischen Verordnungsliste und
 * Verordnungsdetail. So muss diese Datei nichts über die Detailansicht wissen.
 */
export function waehle(id) {
  _auswahl = id || null;
  markiere(document.getElementById('abVerlaufTbody'), _auswahl);
  zeigeAbrechnungAnsicht(_auswahl ? 'bisherige' : 'einstieg');
  emit('abrechnung:gewaehlt', { id: _auswahl });
}
