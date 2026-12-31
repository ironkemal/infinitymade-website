/**
 * fussbefund.js — Die digitale Fußanalyse-Karte der Podologie.
 *
 * Herkunft
 * ────────
 * Diese Datei ist aus `dashboard.js` herausgelöst worden (Konsey 2026-08-13:
 * „neuer Code in eine neue Datei"). Der Podologie-Block war der erste
 * Einkreisungsschritt — angefasst, also umgezogen. Zurück nach dashboard.js
 * wandert hier nichts.
 *
 * Was sich am 14.08.2026 geändert hat (Besprechung 12.08.2026, Beta-2)
 * ───────────────────────────────────────────────────────────────────
 *
 * 1. Die Legende gehört der Praxis.
 *    Vorher stand fest, dass ✕ „Cross" heisst und ● „Punkt". Das ist keine
 *    Aussage über einen Fuss. Welches Zeichen welchen Befund meint, entscheidet
 *    jetzt die Praxis in den Einstellungen — „vielleicht will der andere das
 *    Kreuz für etwas anderes haben".
 *
 *    ⚠ Jede Markierung speichert Zeichen, Farbe UND Beschriftung als KOPIE.
 *    Wird die Legende später umbenannt, bleibt der alte Befund lesbar wie er
 *    war. Eine Referenz auf die Legende würde die Bedeutung vergangener
 *    Dokumentation rückwirkend verändern — in einer Patientenakte unzulässig.
 *
 * 2. Der Befund hängt am Termin, nicht an einem freien Datum.
 *    Ausgewählt wird aus den Terminen DIESES Patienten, der zeitlich nächste
 *    oben. Und die Liste rechts zeigt nur noch dessen Befunde: „wenn du bei
 *    Klaus Fischer bist, dass du nicht meine Befunde siehst".
 *
 * 3. Der vorherige Befund wird übernommen — als Kopie.
 *    Neuer Termin, leere Karte: das war jeden Tag dieselbe Tipparbeit. Jetzt
 *    kommt der letzte Befund vorausgefüllt, der Therapeut ändert nur, was sich
 *    geändert hat.
 *
 *    ⚠ Die Übernahme legt eine NEUE Zeile an (`currentId = null`). Speichern
 *    schreibt nie in den Befund des vorherigen Termins zurück — „wenn du
 *    speicherst, soll aber nicht das erste verändert werden". Genau daraus
 *    entsteht nebenbei der Verlauf, den die Kasse bei einer Prüfung sehen will.
 *    `uebernommen_von` hält nur fest, woher kopiert wurde.
 *
 * Was sich am 30.08.2026 geändert hat — Versionen statt Überschreiben
 * ───────────────────────────────────────────────────────────────────
 * Punkt 3 galt nur für den Weg „neuer Termin". Wurde dagegen ein bereits
 * gespeicherter Befund nochmal gespeichert, lief ein UPDATE: der Stand von
 * letzter Woche war weg. Damit ließ sich weder „so sah der Fuß vor zwei
 * Sitzungen aus" zeigen noch einer Prüfung ein Verlauf belegen.
 *
 * Jetzt gibt es ZWEI Achsen — sie sehen sich ähnlich, dürfen aber nie
 * zusammenfallen:
 *
 *   eintrag_id   Korrekturkette. DERSELBE Befund wurde erneut gespeichert.
 *                Es entsteht eine neue Zeile mit `version` + 1, die alte
 *                bekommt `ist_aktuell = false` und bleibt lesbar.
 *   serie_id     Farbgruppe über Termine hinweg — das, was der Podologe als
 *                „ein Fußbefund und seine Fortschreibungen" sieht. Sie wird
 *                bei der Übernahme (Punkt 3) vom Vorbefund geerbt; ohne
 *                Übernahme beginnt eine neue Serie mit der nächsten Farbe.
 *
 * Ein einziger Schlüssel für beides ginge nicht: eine spätere Sitzung würde
 * dann die Dokumentation des vergangenen Termins auf `ist_aktuell = false`
 * setzen, und dieser Termin hätte gar keinen gültigen Befund mehr.
 *
 * ⚠ `version` und `ist_aktuell` vergibt der Trigger
 * `pat_fussbefund_versionieren_trg`, nicht dieses Modul. Was hier in diesen
 * beiden Feldern stünde, wird verworfen — „alte Zeile abwählen + neue Zeile
 * einfügen" kann der Client nicht atomar, ein abgebrochener INSERT ließe den
 * Eintrag ohne gültige Version zurück.
 *
 * Gelöscht wird nichts (DSGVO-Audit B-02, Migration 0165): Ein Fußbefund ist
 * Behandlungsdokumentation (§ 630f BGB, 10 Jahre). Die Datenbank sperrt DELETE
 * und jedes UPDATE außer dem Abwählen der Vorversion. Korrektur = neue Version.
 * Storno mit Grund (Phase F, Migration 0168): die aktuelle Fassung wird einmalig
 * als storniert markiert (Zeit/Person setzt die DB), bleibt durchgestrichen im
 * Verlauf und zählt nirgends mehr als gültiger Befund. Danach kann derselbe
 * Termin einen neuen Befund bekommen (neuer Eintrag).
 *
 * Datenlage
 * ─────────
 *   pat_fussbefund   eine Zeile je Befund-VERSION, jede Zeile ein
 *                    vollständiger Schnappschuss (befund + markierungen JSONB)
 *   booking_id       UNIQUE, aber nur unter `ist_aktuell` — ein Termin trägt
 *                    höchstens einen gültigen Befund, dessen Vorversionen
 *                    dürfen daneben stehen
 *   profiles.fussbefund_legende   Owner-Ebene (Einzelpraxen haben keine
 *                    businesses-Zeile, dort wäre die Einstellung unsichtbar)
 *
 * Nachtrag 14.08.2026 — Einstieg aus dem Terminkalender
 * ─────────────────────────────────────────────────────
 * Der Weg „Fußbefund öffnen → Patient suchen → Termin suchen" war doppelte
 * Arbeit: der Podologe steht ohnehin schon auf dem Termin. Jetzt trägt der
 * Termin-Seitenbereich den Knopf, und das Panel kommt mit Patient UND Termin
 * bereits gewählt. Die Fallunterscheidung (Befund vorhanden → bearbeiten,
 * sonst Vorbefund übernehmen) macht weiterhin nur `terminGewaehlt()`.
 */

import { resolveSector } from '../nav-registry.js?v=20261231kim2';
import { ladeAktuelle } from './anamnese-daten.js?v=20261229e4b';
import { risikoKopie, risikoZeilen, befundRisikoHinweis } from './anamnese-formulare.js?v=20261229e4b';
import { WAGNER_OPTIONEN, WAGNER_TEXT, wagnerWert } from './podo-wagner.js?v=20261209f1';
import { emit } from './signal.js?v=20260813';
import { darfVerwerfen } from './verwerfen-schutz.js?v=20261229e13';
import { alsBerlinDatum } from './berlin-datum.js';
import { verdrahteNotizDiktat } from './diktat.js?v=20261227nk2';
import { bausteinKnopfHtml, verdrahteTextbausteine, hatOffenePlatzhalter, PLATZHALTER_HINWEIS } from './textbausteine.js?v=20261209f2';

// ── Legende ────────────────────────────────────────────────────────────────

/** Vorschlag, kein Gesetz. Sobald die Praxis speichert, gilt nur noch ihre Liste. */
export const STANDARD_LEGENDE = [
  { id: 'std-1', symbol: '✕', color: '#ef4444',         label: 'Clavus (Hühnerauge)' },
  { id: 'std-2', symbol: '◯', color: '#3b82f6',         label: 'Hyperkeratose (Hornhaut)' },
  { id: 'std-3', symbol: '●', color: 'var(--text-main)', label: 'Druckstelle' },
];

export const LEGENDE_SYMBOLE = ['✕', '◯', '●', '▲', '■', '✚', '◆', '★'];

export const LEGENDE_FARBEN = [
  { wert: '#ef4444',          name: 'Rot' },
  { wert: '#3b82f6',          name: 'Blau' },
  { wert: '#16a34a',          name: 'Grün' },
  { wert: '#f59e0b',          name: 'Orange' },
  { wert: '#a855f7',          name: 'Violett' },
  { wert: 'var(--text-main)', name: 'Neutral' },
];

/** Alte Markierungen kennen nur `type`. Ohne diese Brücke verschwänden sie. */
const TYP_SYMBOL = { x: '✕', circle: '◯', dot: '●' };

// ── Serienfarben ───────────────────────────────────────────────────────────

/**
 * Die Farbe einer Befund-SERIE — nicht die einer Markierung.
 *
 * Bewusst eine eigene Liste und bewusst andere Werte als `LEGENDE_FARBEN`:
 * dort bedeutet Blau „Hyperkeratose". Stünde dieselbe Blaustufe als Rahmen um
 * einen Listeneintrag, läse ein Podologe eine klinische Aussage, wo nur eine
 * Gruppierung gemeint ist.
 *
 * ⚠ Reihenfolge und Werte sind mit dem Backfill der Migration
 * `pat_fussbefund_versionierung_und_serie` identisch. Wer hier etwas ändert,
 * ändert die Farbe bestehender Serien nicht mit — die Farbe liegt als KOPIE in
 * der Zeile (`serie_farbe`), genau wie die Legende in `markierungen`.
 */
export const SERIE_FARBEN = [
  '#2563eb', '#dc2626', '#ca8a04', '#059669',
  '#7c3aed', '#db2777', '#0891b2', '#ea580c',
];

function normalisiereLegende(roh) {
  if (!Array.isArray(roh)) return [];
  return roh
    .filter(e => e && typeof e === 'object')
    .map((e, i) => ({
      id:     String(e.id || `l${i}`),
      symbol: String(e.symbol || '✕').slice(0, 2),
      color:  String(e.color || '#ef4444').slice(0, 40),
      label:  String(e.label || '').slice(0, 60),
    }))
    .slice(0, 20);
}

// ── Modulzustand ───────────────────────────────────────────────────────────

let ctx = null;                 // Abhängigkeiten aus dashboard.js
let markierungen = [];
/** Stand der Felder nach dem Laden/Speichern (`eingabeStand`); null = nichts zu schützen. */
let grundstand = null;
/** Letzte gültige Terminwahl, falls die Rückfrage „Weiter bearbeiten“ ergibt. */
let terminVorher = '';
let legende = STANDARD_LEGENDE;
let aktiveLegendeId = null;
let patientsMap = {};
let patientsList = [];
let currentId = null;           // offene Zeile
let currentEintragId = null;    // Korrekturkette der offenen Zeile; null = neuer Eintrag
let serieId = null;             // Farbgruppe; null = neue Serie
let serieFarbe = null;          // deren Farbe, als Kopie
let uebernommenVon = null;      // Herkunft der Übernahme, nur Dokumentation
let offeneVersionen = new Set();// Einträge, deren Versionsliste aufgeklappt ist
let termine = [];               // Termine des gewählten Patienten
let befundeDesPatienten = [];   // dessen Befunde, für Liste + Übernahme
let dokumentKlick = null;       // Zuhörer zum Schliessen des Patienten-Dropdowns

// Vorwahl aus dem Terminkalender. `switchPanel('fussstatus')` baut das Panel
// selbst auf — der Preset wird deshalb hier hinterlegt und beim Aufbau
// eingelöst, statt ein zweites Mal zu montieren.
let ausstehenderPreset = null;
let risikoRow = null;           // gültige Podo-Anamnese des gewählten Patienten (führende Quelle der Dauerrisiken)
let befundRisikoAnzeige = null; // `befund.risiken` des gerade offenen Befunds (nur für den Erklärhinweis)
let aktuelleWurzel = null;      // Container, in dem die Karte gerade steht (Panel oder Tagesbehandlung)
let kontextVersion = 0;
let patientenKontext = null;
let geladenerKontext = null;
let speicherLauf = null;

function kontextAktuell(lauf) {
  return !!lauf && lauf.version === kontextVersion && lauf.ownerId === ctx?.ownerId()
    && lauf.feld === el('fbpPatient') && lauf.feld?.isConnected !== false && lauf.feld?.value === lauf.leadId;
}

function syncSpeichern() {
  const btn = el('fbpSaveBtn');
  if (btn) {
    btn.disabled = !!speicherLauf || !kontextAktuell(geladenerKontext);
    btn.textContent = speicherLauf ? 'Speichert…' : 'Speichern';
  }
}

function aktiveLegende() {
  return legende.find(e => e.id === aktiveLegendeId) || legende[0] || STANDARD_LEGENDE[0];
}

// ── Hilfen ─────────────────────────────────────────────────────────────────

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatDate(str) {
  if (!str) return '—';
  const d = new Date(str);
  if (isNaN(d.getTime())) return String(str);
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatDateTime(str) {
  if (!str) return '—';
  const d = new Date(str);
  if (isNaN(d.getTime())) return String(str);
  return d.toLocaleString('de-DE', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/** ISO-Datum für <input type="date"> — lokal, damit der Tag nicht kippt. */
function isoDatum(d) {
  const x = new Date(d);
  if (isNaN(x.getTime())) return '';
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

function el(id) { return document.getElementById(id); }
function setCb(id, val) { const e = el(id); if (e) e.checked = !!val; }
function getCb(id) { return el(id)?.checked || false; }

// ── Legende laden / speichern ──────────────────────────────────────────────

export async function ladeLegende(supabase, ownerId) {
  if (!ownerId) return STANDARD_LEGENDE;
  const { data, error } = await supabase
    .from('profiles')
    .select('fussbefund_legende')
    .eq('id', ownerId)
    .maybeSingle();

  if (error) {
    console.error('[fussbefund] Legende laden fehlgeschlagen:', error.message);
    return STANDARD_LEGENDE;
  }
  const eigene = normalisiereLegende(data?.fussbefund_legende);
  return eigene.length ? eigene : STANDARD_LEGENDE;
}

// ── Patientenauswahl ───────────────────────────────────────────────────────

function renderPatientDropdown(query) {
  const dropdown = el('fbpPatientDropdown');
  if (!dropdown) return;

  const matches = (patientsList || []).filter(p => ctx.patientMatchesQuery(p, query));
  if (!matches.length) {
    dropdown.innerHTML = '<div style="padding:10px 12px;font-size:13px;color:var(--text-muted);font-style:italic;">Keine Patienten gefunden</div>';
    dropdown.style.display = 'block';
    return;
  }

  dropdown.innerHTML = matches.slice(0, 50).map(p => {
    const nameBirth = ctx.displayNameWithBirth(p);
    const phone = p.phone || p.metadata?.phone || p.phone_normalized || '';
    const phoneStr = phone ? ` · Tel: ${escapeHtml(phone)}` : '';
    // Patienten-Nr. vorangestellt: dieselbe Nummer steht in der Patientenliste
    // und bildet den ersten Teil der Belegnummer.
    const nrStr = p.patientennummer != null
      ? `<span style="font-family:monospace;color:var(--text-muted);margin-right:6px;">${escapeHtml(String(p.patientennummer))}</span>`
      : '';
    return `
      <div class="fbp-patient-item" data-id="${escapeHtml(p.id)}" style="padding:8px 12px;cursor:pointer;font-size:13px;border-bottom:1px solid var(--border);color:var(--text-main);" onmouseenter="this.style.background='var(--bg-hover)'" onmouseleave="this.style.background='transparent'">
        ${nrStr}<strong>${escapeHtml(nameBirth)}</strong><span style="font-size:11px;color:var(--text-muted);">${phoneStr}</span>
      </div>`;
  }).join('');
  dropdown.style.display = 'block';
}

function autofillStammdaten(patientId) {
  const box = el('fbpStammdatenBox');
  if (!box) return;

  if (!patientId) {
    box.innerHTML = '<div style="color:var(--text-muted);font-style:italic;padding:12px;background:var(--bg-card);border-radius:8px;border:1px dashed var(--border);text-align:center;">Bitte Patient auswählen</div>';
    return;
  }

  const p = patientsMap[patientId];
  if (!p) {
    box.innerHTML = '<div style="color:var(--text-muted);font-style:italic;padding:12px;">Patientendaten werden geladen…</div>';
    return;
  }

  const name  = ctx.displayName(p) || [p.last_name, p.first_name].filter(Boolean).join(', ') || '—';
  const bd    = ctx.leadBirthDate(p);
  const geb   = bd ? formatDate(bd) : '—';
  const kk    = p.krankenkasse || p.metadata?.krankenkasse || '—';
  const phone = p.phone || p.metadata?.phone || p.phone_normalized || '—';
  const plz   = p.plz || p.metadata?.plz || '—';
  const vnr   = p.versichertennummer || p.metadata?.versichertennummer || '—';

  const feld = (l, v) => `<div><span style="color:var(--text-muted);display:block;font-size:11px;font-weight:600;">${l}</span><strong>${escapeHtml(v)}</strong></div>`;

  box.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(140px, 1fr));gap:10px;font-size:13px;background:var(--bg-card);padding:10px;border-radius:8px;border:1px solid var(--border);">
      ${feld('Name, Vorname', name)}${feld('Geburtsdatum', geb)}${feld('Krankenkasse', kk)}
      ${feld('Telefon', phone)}${feld('PLZ', plz)}${feld('Versichertennr.', vnr)}
    </div>`;
}

// ── Markierungen ───────────────────────────────────────────────────────────

function markerSymbol(m) {
  return m.symbol || TYP_SYMBOL[m.type] || '✕';
}

function renderMarkers() {
  document.querySelectorAll('.fbp-diagram-container').forEach(container => {
    const layer = container.querySelector('.fbp-marker-layer');
    if (!layer) return;
    layer.innerHTML = '';
    const view = container.dataset.view;
    const foot = container.dataset.foot;

    markierungen.forEach((m, idx) => {
      if (m.view !== view || m.foot !== foot) return;
      const div = document.createElement('div');
      div.className = 'fbp-marker-item';
      div.dataset.index = idx;
      div.style.cssText = 'position:absolute;transform:translate(-50%,-50%);font-weight:bold;'
        + 'font-size:16px;line-height:1;user-select:none;cursor:pointer;';
      div.style.left  = (m.x * 100) + '%';
      div.style.top   = (m.y * 100) + '%';
      div.style.color = m.color || '#ef4444';
      // Die Beschriftung steckt in der Markierung, nicht in der aktuellen
      // Legende — ein späteres Umbenennen darf alte Befunde nicht umdeuten.
      div.title = (m.label ? `${m.label} — ` : '') + 'Klicken zum Löschen';
      div.innerHTML = `<span style="text-shadow:0 0 2px var(--bg-card-solid,#fff),0 0 4px var(--bg-card-solid,#fff);">${escapeHtml(markerSymbol(m))}</span>`;
      layer.appendChild(div);
    });
  });
}

/** Was auf DIESER Karte tatsächlich vorkommt — inkl. Einträgen, die es in der
 *  heutigen Legende nicht mehr gibt. */
function renderKartenLegende() {
  const box = el('fbpLegendeBox');
  if (!box) return;

  const gesehen = new Map();
  markierungen.forEach(m => {
    const key = `${markerSymbol(m)}|${m.color || ''}`;
    if (!gesehen.has(key)) {
      gesehen.set(key, { symbol: markerSymbol(m), color: m.color || '#ef4444', label: m.label || '', anzahl: 0 });
    }
    gesehen.get(key).anzahl++;
  });

  if (!gesehen.size) {
    box.innerHTML = '<span style="font-size:12px;color:var(--text-muted);font-style:italic;">Noch keine Markierungen gesetzt.</span>';
    return;
  }

  box.innerHTML = Array.from(gesehen.values()).map(e => `
    <span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;padding:3px 9px;border-radius:12px;background:var(--bg-card-solid);border:1px solid var(--border);">
      <span style="color:${escapeHtml(e.color)};font-weight:bold;">${escapeHtml(e.symbol)}</span>
      <span style="color:var(--text-main);">${escapeHtml(e.label || 'ohne Bezeichnung')}</span>
      <span style="color:var(--text-muted);">×${e.anzahl}</span>
    </span>`).join('');
}

function renderWerkzeugleiste() {
  const bar = el('fbpToolBar');
  if (!bar) return;

  if (!legende.length) {
    bar.innerHTML = '<span style="font-size:12px;color:var(--text-muted);">Keine Legende definiert — bitte in den Einstellungen anlegen.</span>';
    return;
  }
  if (!legende.some(e => e.id === aktiveLegendeId)) aktiveLegendeId = legende[0].id;

  bar.innerHTML = `
    <span style="font-size:12px;color:var(--text-muted);font-weight:600;">Werkzeug:</span>
    ${legende.map(e => `
      <button type="button" class="fbp-tool-btn${e.id === aktiveLegendeId ? ' active' : ''}" data-lid="${escapeHtml(e.id)}"
              aria-pressed="${e.id === aktiveLegendeId}" style="font-weight:600;">
        <span aria-hidden="true" style="color:${escapeHtml(e.color)};">${escapeHtml(e.symbol)}</span> ${escapeHtml(e.label || 'ohne Bezeichnung')}
      </button>`).join('')}
    <span style="font-size:11px;color:var(--text-muted);margin-left:auto;">
      Klick setzt Marker, Klick auf Marker löscht ihn · Legende: Einstellungen
    </span>`;
}

// ── Karte füllen / leeren ──────────────────────────────────────────────────

const DEFORMITAETEN = ['senkfuss','spreizfuss','knickfuss_innen','knickfuss_aussen','hohlfuss','plattfuss','andere','fussschwellungen'];
const HAUT          = ['hornhaut','hallux_valgus','warzen','hautpilz'];
const TOE_KEYS      = ['huehneraugen_auf','huehneraugen_zw','hammerzehen','nagelpilz','eingewachsen','zustand_naegel'];

/** Nur die klinischen Felder — Patient und Termin bleiben stehen. */
function schreibeBefundFelder(row) {
  const b = row?.befund || {};

  const def = b.deformitaeten || {};
  DEFORMITAETEN.forEach(k => {
    setCb(`fbp_def_${k}_l`, def[k]?.l);
    setCb(`fbp_def_${k}_r`, def[k]?.r);
  });

  const ein = b.einlagen || {};
  setCb('fbp_ein_konfektion', ein.konfektion);
  setCb('fbp_ein_nach_mass', ein.nach_mass);

  const kr = b.krampfadern || {};
  setCb('fbp_kramp_ober_l',  kr.oberschenkel?.l);
  setCb('fbp_kramp_ober_r',  kr.oberschenkel?.r);
  setCb('fbp_kramp_unter_l', kr.unterschenkel?.l);
  setCb('fbp_kramp_unter_r', kr.unterschenkel?.r);

  // Risiken sind keine Eingabe mehr: der Block zeigt die Anamnese (renderRisikoBox);
  // hier nur merken, was der geöffnete Befund als Kopie trägt.
  befundRisikoAnzeige = b.risiken || null;
  renderRisikoBox();

  const haut = b.haut || {};
  HAUT.forEach(k => setCb(`fbp_haut_${k}`, haut[k]));
  const freitext = el('fbpHautFreitext');
  if (freitext) freitext.value = haut.freitext || '';

  const zn = b.zehen_naegel || {};
  TOE_KEYS.forEach(key => {
    const listL = Array.isArray(zn[key]?.l) ? zn[key].l : [];
    const listR = Array.isArray(zn[key]?.r) ? zn[key].r : [];
    document.querySelectorAll(`.fbp-toe-btn[data-key="${key}"][data-foot="l"]`).forEach(btn => {
      btn.classList.toggle('active', listL.includes(parseInt(btn.dataset.toe)));
    });
    document.querySelectorAll(`.fbp-toe-btn[data-key="${key}"][data-foot="r"]`).forEach(btn => {
      btn.classList.toggle('active', listR.includes(parseInt(btn.dataset.toe)));
    });
  });

  const notiz = el('fbpNotiz');
  if (notiz) notiz.value = row?.notiz || b.bemerkungen || '';

  // Wagner-Grad ist eine Spalte (pat_fussbefund.wagner_grad), kein Teil von `befund`; NULL = nicht erhoben.
  const wagner = el('fbpWagner');
  if (wagner) wagner.value = wagnerWert(row?.wagner_grad) === null ? '' : String(row.wagner_grad);

  // Tiefe Kopie: sonst zeigt die neue Karte auf die Markierungen der alten und
  // ein gelöschter Marker verschwände auch aus dem Befund des Vortermins.
  markierungen = Array.isArray(row?.markierungen)
    ? JSON.parse(JSON.stringify(row.markierungen))
    : [];

  renderMarkers();
  renderKartenLegende();
  grundstand = eingabeStand();
}

/** Alles Erfasste als Text, zum Vergleich mit dem zuletzt geladenen oder gespeicherten Stand. */
function eingabeStand() {
  const { risiken: _risiken, ...befund } = collectBefund();   // Risiken kommen aus der Anamnese, nicht aus der Eingabe
  return JSON.stringify([befund, markierungen, el('fbpNotiz')?.value || '', el('fbpWagner')?.value || '']);
}

/** Steht auf der sichtbaren Karte etwas, das noch nicht gespeichert ist? */
export function fussbefundUngespeichert() {
  return grundstand !== null && !!aktuelleWurzel?.isConnected && aktuelleWurzel.offsetParent !== null
    && eingabeStand() !== grundstand;
}

/** Vor jedem Weg, der die Eingaben ersetzt. true = weiter; danach gilt der Stand als verworfen (keine zweite Frage). */
export async function fussbefundVerlassenErlaubt() {
  if (!fussbefundUngespeichert()) return true;
  const ok = await darfVerwerfen(ctx?.showConfirmModal, 'Der Fußbefund');
  if (ok) grundstand = eingabeStand();
  return ok;
}

function leereBefundFelder() {
  schreibeBefundFelder(null);
}

function collectBefund() {
  const collectToe = key => ({
    l: Array.from(document.querySelectorAll(`.fbp-toe-btn[data-key="${key}"][data-foot="l"].active`)).map(b => parseInt(b.dataset.toe)),
    r: Array.from(document.querySelectorAll(`.fbp-toe-btn[data-key="${key}"][data-foot="r"].active`)).map(b => parseInt(b.dataset.toe)),
  });

  const paar = (pfx, k) => ({ l: getCb(`${pfx}_${k}_l`), r: getCb(`${pfx}_${k}_r`) });

  const deformitaeten = {};
  DEFORMITAETEN.forEach(k => { deformitaeten[k] = paar('fbp_def', k); });

  // Kopie der Dauerrisiken aus der GÜLTIGEN Anamnese, mit Herkunft (`anamnese_id`/`anamnese_version`).
  // Der Befund bleibt ein vollständiger Schnappschuss; alte Befunde werden nie umgeschrieben.
  const risiken = risikoKopie(risikoRow) || {};

  const haut = { freitext: el('fbpHautFreitext')?.value || '' };
  HAUT.forEach(k => { haut[k] = getCb(`fbp_haut_${k}`); });

  const zehen_naegel = {};
  TOE_KEYS.forEach(k => { zehen_naegel[k] = collectToe(k); });

  return {
    deformitaeten,
    einlagen: { konfektion: getCb('fbp_ein_konfektion'), nach_mass: getCb('fbp_ein_nach_mass') },
    krampfadern: {
      oberschenkel:  { l: getCb('fbp_kramp_ober_l'),  r: getCb('fbp_kramp_ober_r') },
      unterschenkel: { l: getCb('fbp_kramp_unter_l'), r: getCb('fbp_kramp_unter_r') },
    },
    risiken,
    haut,
    zehen_naegel,
  };
}

// ── Termine des Patienten ──────────────────────────────────────────────────

/** Neuester Termin oben — wie die Terminlisten der Patientenakte (Podoloji-Reform S5, 01.10.2026).
 *  Vorher „nächstgelegen zu jetzt": Vergangenheit und Zukunft wechselten sich ab, die Liste wirkte ungeordnet. */
/**
 * Welcher Termin ist vorgewählt? Der heutige (bei mehreren der zeitlich
 * nächste), sonst der letzte vergangene — nie ein künftiger: der Befund
 * bekommt das Termindatum, und ein vorgewählter Termin im Dezember datierte
 * ihn unbemerkt in die Zukunft (canli-test 20.10.2026). Ohne passenden
 * Termin: null → „ohne Termin" mit heutigem Datum.
 * @param {{id:string,start_time:string}[]} liste
 * @param {Date} [jetzt]
 */
export function vorauswahlTermin(liste, jetzt = new Date()) {
  const heute = alsBerlinDatum(jetzt);
  const heutige = (liste || []).filter(t => alsBerlinDatum(new Date(t.start_time)) === heute);
  if (heutige.length) {
    return heutige.reduce((a, b) => Math.abs(new Date(a.start_time) - jetzt) <= Math.abs(new Date(b.start_time) - jetzt) ? a : b);
  }
  const vergangen = (liste || []).filter(t => new Date(t.start_time) < jetzt);
  return vergangen.reduce((a, b) => (!a || new Date(b.start_time) > new Date(a.start_time) ? b : a), null);
}

function sortiereTermine(liste) {
  return [...liste].sort((a, b) => new Date(b.start_time) - new Date(a.start_time));
}

async function ladePatientenkontext(leadId, lauf = patientenKontext) {
  if (!kontextAktuell(lauf)) return false;
  termine = [];
  befundeDesPatienten = [];
  if (!leadId) return false;

  const [terminRes, befundRes] = await Promise.all([
    ctx.supabase
      .from('bookings')
      .select('id, start_time, status, service:service_id(title)')
      .eq('owner_id', lauf.ownerId)
      .eq('lead_id', leadId)
      .neq('status', 'cancelled')
      .order('start_time', { ascending: false })
      .limit(100),
    ctx.supabase
      .from('pat_fussbefund')
      .select('id, erstellt_am, created_at, befund, markierungen, notiz, lead_id, booking_id, ' +
              'uebernommen_von, eintrag_id, version, ist_aktuell, serie_id, serie_farbe, wagner_grad, ' +
              'storniert_am, storno_grund')
      .eq('owner_id', lauf.ownerId)
      .eq('lead_id', leadId)
      .order('erstellt_am', { ascending: false })
      .limit(300),
  ]);

  if (!kontextAktuell(lauf)) return false;
  if (terminRes.error) console.error('[fussbefund] Termine laden:', terminRes.error.message);
  if (befundRes.error) console.error('[fussbefund] Befunde laden:', befundRes.error.message);
  if (terminRes.error || befundRes.error) { geladenerKontext = null; syncSpeichern(); return false; }

  termine = sortiereTermine(terminRes.data || []);
  befundeDesPatienten = befundRes.data || [];
  return true;
}

/** Nur gültige Zeilen. Vorversionen und Stornierte sind Geschichte, keine Arbeitsgrundlage. */
function aktuelle() {
  return befundeDesPatienten.filter(b => b.ist_aktuell !== false && !b.storniert_am);
}

/** Ist der Eintrag dieser Zeile storniert? (Storniert wird nur die Kopf-Fassung, 0168.) */
export function eintragStorniert(row, zeilen = befundeDesPatienten) {
  const key = row?.eintrag_id || row?.id;
  return !!key && zeilen.some(b => (b.eintrag_id || b.id) === key && !!b.storniert_am);
}

function befundZuTermin(bookingId) {
  return aktuelle().find(b => b.booking_id === bookingId) || null;
}

/** Der jüngste Befund VOR diesem Zeitpunkt — die Vorlage für die Übernahme. */
function vorherigerBefund(stichtag) {
  const grenze = stichtag ? new Date(stichtag).getTime() : Date.now();
  return aktuelle()
    .filter(b => new Date(b.erstellt_am).getTime() < grenze)
    .sort((a, b) => new Date(b.erstellt_am) - new Date(a.erstellt_am))[0] || null;
}

/**
 * Die Serie eines vorhandenen Befunds fortsetzen — Farbe inbegriffen.
 * `quelle = null` heisst: neue Serie, nächste Farbe.
 */
function setzeSerie(quelle) {
  serieId    = quelle?.serie_id    || null;
  serieFarbe = quelle?.serie_farbe || (quelle ? null : naechsteSerienFarbe());
}

/**
 * Die Farbe, die eine neue Serie dieses Patienten bekommt.
 *
 * Gezählt wird, wie viele Serien er schon hat — die erste ist blau, die
 * zweite rot, dann gelb. Nach acht Serien beginnt die Liste von vorn; bei
 * einem Patienten mit neun Fußbefund-Serien ist die Farbe ohnehin nicht mehr
 * das Unterscheidungsmerkmal, dafür steht das Datum daneben.
 */
function naechsteSerienFarbe() {
  const serien = new Set(befundeDesPatienten.map(b => b.serie_id).filter(Boolean));
  return SERIE_FARBEN[serien.size % SERIE_FARBEN.length];
}

function renderTerminAuswahl() {
  const sel = el('fbpTermin');
  if (!sel) return;

  const optionen = termine.map(t => {
    const hat = befundZuTermin(t.id) ? ' ✓ Befund' : '';
    const leistung = t.service?.title ? ` · ${t.service.title}` : '';
    return `<option value="${escapeHtml(t.id)}">${escapeHtml(formatDateTime(t.start_time) + leistung + hat)}</option>`;
  }).join('');

  sel.innerHTML = `
    <option value="">${termine.length ? '— Termin wählen —' : el('fbpPatient')?.value ? '— Keine Termine vorhanden —' : '— Bitte zuerst Patient wählen —'}</option>
    ${optionen}
    <option value="__ohne__">Ohne Termin (freies Datum)</option>`;
}

/** Datumsfeld nur zeigen, wenn kein Termin dahintersteht — sonst ist das Datum
 *  eine Kopie des Termins und zwei Wahrheiten laufen auseinander. */
function syncDatumsfeld() {
  terminVorher = el('fbpTermin')?.value || '';
  const wrap = el('fbpDatumWrap');
  const info = el('fbpTerminInfo');
  const sel  = el('fbpTermin');
  if (!wrap || !sel) return;

  const wert = sel.value;
  const ohneTermin = wert === '__ohne__' || wert === '';
  wrap.hidden = !ohneTermin;

  if (info) {
    const t = termine.find(x => x.id === wert);
    info.textContent = t ? `Befund-Datum: ${formatDateTime(t.start_time)}` : '';
  }
}

function zeigeUebernahme(quelle) {
  const box = el('fbpUebernahme');
  if (!box) return;
  if (!quelle) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  const farbe = quelle.serie_farbe || SERIE_FARBEN[0];
  box.innerHTML = `
    <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${escapeHtml(farbe)};
                 margin-right:6px;vertical-align:baseline;"></span>
    <strong>Aus dem Befund vom ${escapeHtml(formatDate(quelle.erstellt_am))} übernommen.</strong>
    Ändern Sie nur, was sich geändert hat — beim Speichern entsteht ein neuer Eintrag
    <em>in derselben Serie</em>, der Befund des vorherigen Termins bleibt unverändert.`;
}

/** Herzstück: was passiert, wenn ein Termin gewählt wird. */
function terminGewaehlt() {
  const sel = el('fbpTermin');
  if (!sel) return;
  syncDatumsfeld();

  const wert = sel.value;
  if (!wert) { return; }

  if (wert === '__ohne__') {
    // Freies Datum ohne Vorlage: das ist ein Neuanfang, also eine neue Serie.
    currentId = null;
    currentEintragId = null;
    uebernommenVon = null;
    setzeSerie(null);
    zeigeUebernahme(null);
    const d = el('fbpDatum');
    if (d && !d.value) d.value = isoDatum(new Date());
    return;
  }

  const termin = termine.find(t => t.id === wert);
  const vorhanden = befundZuTermin(wert);

  if (vorhanden) {
    // Vorhandener Befund dieses Termins → bearbeiten. Speichern legt eine neue
    // VERSION desselben Eintrags an, überschreibt also nichts.
    currentId = vorhanden.id;
    currentEintragId = vorhanden.eintrag_id || vorhanden.id;
    uebernommenVon = vorhanden.uebernommen_von || null;
    setzeSerie(vorhanden);
    zeigeUebernahme(null);
    schreibeBefundFelder(vorhanden);
    return;
  }

  // Neuer Termin: Vorbefund als Kopie, ein NEUER Eintrag (currentEintragId
  // bleibt null) — aber in derselben Serie, damit die Farbe den Verlauf hält.
  const quelle = vorherigerBefund(termin?.start_time);
  currentId = null;
  currentEintragId = null;
  uebernommenVon = quelle ? quelle.id : null;
  setzeSerie(quelle);
  schreibeBefundFelder(quelle);
  zeigeUebernahme(quelle);
}

async function patientGewaehlt(leadId) {
  const lauf = { version: ++kontextVersion, leadId, ownerId: ctx.ownerId(), feld: el('fbpPatient') };
  patientenKontext = lauf; geladenerKontext = null; syncSpeichern();
  termine = []; befundeDesPatienten = [];
  try {
    risikoRow = null;
    autofillStammdaten(leadId);
    currentId = null;
    currentEintragId = null;
    serieId = null;
    serieFarbe = null;
    uebernommenVon = null;
    offeneVersionen = new Set();
    zeigeUebernahme(null);
    leereBefundFelder();

    const sel = el('fbpTermin');
    if (sel) sel.innerHTML = '<option value="">Termine werden geladen…</option>';

    renderBefundListe();
    if (!await ladePatientenkontext(leadId, lauf)) {
      // Ohne Patient gibt es nichts zu laden; mit Patient war es ein Fehler, und „wird geladen…“ bliebe sonst stehen.
      if (sel && kontextAktuell(lauf)) sel.innerHTML = `<option value="">${leadId ? '— Termine konnten nicht geladen werden —' : '— Bitte zuerst Patient wählen —'}</option>`;
      if (leadId && kontextAktuell(lauf)) ctx.showToast('Fußbefund konnte nicht geladen werden. Bitte Patient erneut auswählen.', 'error');
      return false;
    }
    if (!await ladeRisiko(leadId, lauf)) return false;
    if (!kontextAktuell(lauf)) return false;
    geladenerKontext = lauf; syncSpeichern();
    renderTerminAuswahl();

    // Heutiger bzw. letzter vergangener Termin ist die Vorauswahl — das ist der
    // Griff, den der Podologe sonst jedes Mal selbst machen müsste. Nie ein
    // künftiger (vorauswahlTermin).
    const vorwahl = vorauswahlTermin(termine);
    if (sel && vorwahl) {
      sel.value = vorwahl.id;
      terminGewaehlt();
    } else {
      if (sel) sel.value = '__ohne__';
      syncDatumsfeld();
      const d = el('fbpDatum');
      if (d) d.value = isoDatum(new Date());
    }

    renderBefundListe();
    return true;
  } catch (error) {
    if (kontextAktuell(lauf)) {
      geladenerKontext = null; syncSpeichern();
      ctx.showToast('Fußbefund konnte nicht geladen werden. Bitte Patient erneut auswählen.', 'error');
    }
    return false;
  }
}

// ── Risikoblock: Nur-Lese-Anzeige der Anamnese ─────────────────────────────

/** Lädt die gültige Podo-Anamnese; bei Fehler bleibt der Block ehrlich leer („nicht ladbar"). */
async function ladeRisiko(leadId, lauf = patientenKontext) {
  const { row, fehler } = await ladeAktuelle(ctx.supabase, leadId, 'podo');
  if (!kontextAktuell(lauf)) return false;
  risikoRow = fehler ? null : row;
  renderRisikoBox(fehler);
  return !fehler;
}

function renderRisikoBox(fehler = false) {
  const box = el('fbpRisikoBox');
  if (!box) return;
  const leadId = el('fbpPatient')?.value;
  const row = risikoRow && risikoRow.patient_id === leadId ? risikoRow : null;
  const stil = 'font-size:13px;color:var(--text-main);';
  let html;
  if (!leadId) {
    html = `<div style="${stil}color:var(--text-muted);">Bitte zuerst einen Patienten wählen.</div>`;
  } else if (fehler) {
    html = `<div style="${stil}color:var(--text-muted);">Die Anamnese konnte nicht geladen werden.</div>`;
  } else if (!row) {
    html = `<div style="${stil}color:var(--text-muted);">Für diesen Patienten liegt noch keine Podologie-Anamnese vor.</div>
      <button type="button" class="btn-ghost btn-sm" data-fbp-anamnese style="margin-top:6px;">Anamnese erfassen</button>`;
  } else {
    const zeilen = risikoZeilen(row);
    const hinweis = befundRisikoHinweis(befundRisikoAnzeige, row);
    html = `<div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(200px, 1fr));gap:6px 14px;${stil}">
        ${zeilen.map(z => `<div><span style="color:var(--text-muted);">${escapeHtml(z.label)}:</span> ${escapeHtml(z.text)}</div>`).join('') || '<div style="color:var(--text-muted);">Keine Risiken angegeben.</div>'}
      </div>
      ${row.geprueft_am ? '' : '<div style="font-size:12px;color:var(--warning-text,var(--text-muted));margin-top:6px;">Anamnese ungeprüft (vom Patienten angegeben).</div>'}
      ${hinweis ? `<div style="font-size:12px;color:var(--text-muted);margin-top:6px;">${escapeHtml(hinweis)}</div>` : ''}
      <button type="button" class="btn-ghost btn-sm" data-fbp-anamnese style="margin-top:8px;">Anamnese ändern</button>`;
  }
  box.innerHTML = html;
  box.querySelector('[data-fbp-anamnese]')?.addEventListener('click', () => {
    if (leadId) ctx.oeffneAnamnese?.(leadId);
  });
}

// ── Speichern ──────────────────────────────────────────────────────────────

async function speichern() {
  if (speicherLauf) return;
  if (!kontextAktuell(geladenerKontext)) {
    ctx.showToast('Bitte Patient auswählen und Fußbefund vollständig laden.', 'error'); return;
  }
  const patientId = el('fbpPatient')?.value;
  const terminId  = el('fbpTermin')?.value || '';

  if (!patientId) {
    ctx.showToast('Bitte zuerst einen Patienten wählen.', 'error');
    return;
  }
  if (!terminId) {
    ctx.showToast('Bitte einen Termin wählen — oder „Ohne Termin".', 'error');
    return;
  }

  let bookingId = null;
  let erstelltAm = null;

  if (terminId === '__ohne__') {
    const datumVal = el('fbpDatum')?.value;
    if (!datumVal) { ctx.showToast('Bitte ein Befund-Datum angeben.', 'error'); return; }
    erstelltAm = new Date(datumVal).toISOString();
  } else {
    const termin = termine.find(t => t.id === terminId);
    if (!termin) { ctx.showToast('Termin nicht gefunden. Bitte neu wählen.', 'error'); return; }
    bookingId = termin.id;
    erstelltAm = new Date(termin.start_time).toISOString();
  }

  const lauf = geladenerKontext;
  const deps = ctx;
  // Capture all editable values and version keys before the first await.
  const felder = {
    erstellt_am:  erstelltAm,
    befund:       collectBefund(),
    markierungen: structuredClone(markierungen),
    notiz:        el('fbpNotiz')?.value?.trim() || '',
    wagner_grad:  wagnerWert(el('fbpWagner')?.value),   // NULL = nicht erhoben; Konsey S0 2a, einzige Eingabestelle
    booking_id:   bookingId,
  };
  if (hatOffenePlatzhalter(felder.notiz)) ctx.showToast(PLATZHALTER_HINWEIS, 'info');   // Hinweis, keine Sperre

  // Immer INSERT — nie UPDATE. Ein bereits geöffneter Befund wird nicht
  // überschrieben, sondern bekommt eine neue Version desselben Eintrags
  // (`eintrag_id`). Nur so bleibt der Stand von letzter Woche sichtbar.
  // `version` und `ist_aktuell` setzt der Trigger, deshalb stehen sie hier nicht.
  const warKorrektur = !!currentEintragId;
  const versionen = { eintrag_id: currentEintragId, serie_id: serieId,
    serie_farbe: serieFarbe || naechsteSerienFarbe(), uebernommen_von: uebernommenVon };
  const standBeimSpeichern = eingabeStand();
  const job = {}; speicherLauf = job; syncSpeichern();
  try {
    // Refresh risks for the captured patient, never read another form afterwards.
    if (!await ladeRisiko(patientId, lauf) || !kontextAktuell(lauf)) return;
    felder.befund.risiken = risikoKopie(risikoRow) || {};
    const { data, error } = await deps.supabase
      .from('pat_fussbefund')
      .insert([{
        ...felder,
        owner_id:        lauf.ownerId,
        lead_id:         patientId,
        ...versionen,
        erfasst_von:     deps.userId() || null,
      }])
      .select('id, eintrag_id, version, serie_id, serie_farbe')
      .single();

    if (!kontextAktuell(lauf)) return;

    if (error) {
      // 23505 = ein zweiter Tab hat denselben Befund parallel fortgeschrieben.
      // Nachladen statt Erzwingen: sonst überholte die eine Version die andere.
      const msg = error.code === '23505'
        ? 'Dieser Befund wurde zwischenzeitlich an anderer Stelle gespeichert. Bitte den Termin neu wählen — der aktuelle Stand wird dann geladen.'
        : /DOKUMENTATION_STORNIERT/.test(error.message || '')
          ? 'Dieser Befund wurde storniert und kann nicht fortgeschrieben werden. Bitte den Termin neu wählen und einen neuen Befund anlegen.'
          : 'Fehler beim Speichern: ' + error.message;
      ctx.showToast(msg, 'error');
      return;
    }

    grundstand       = standBeimSpeichern;
    currentId        = data.id;
    currentEintragId = data.eintrag_id;
    serieId          = data.serie_id;
    serieFarbe       = data.serie_farbe;

    ctx.showToast(
      warKorrektur && data.version > 1
        ? `Version ${data.version} gespeichert ✓ — der vorherige Stand bleibt im Verlauf`
        : 'Befund gespeichert ✓'
    );
    zeigeUebernahme(null);
    emit('fussbefund:changed', { leadId: patientId, id: data.id });   // z. B. Wagner-Rozet der Tagesbehandlung

    // Kontext neu ziehen, damit „✓ Befund" am Termin steht und die Liste stimmt.
    if (!await ladePatientenkontext(patientId, lauf)) return;
    renderTerminAuswahl();
    const sel = el('fbpTermin');
    if (sel) { sel.value = bookingId || '__ohne__'; syncDatumsfeld(); }
    renderBefundListe();
  } catch (error) {
    if (kontextAktuell(lauf)) deps.showToast('Fehler beim Speichern: ' + error.message, 'error');
  } finally {
    if (speicherLauf === job) speicherLauf = null;
    syncSpeichern();
  }
}

// ── Liste der gespeicherten Befunde ────────────────────────────────────────

function kurzBefund(row) {
  const parts = [];
  const mCount = Array.isArray(row.markierungen) ? row.markierungen.length : 0;
  if (mCount > 0) parts.push(`${mCount} Marker`);

  const b = row.befund || {};
  const risk = b.risiken || {};
  if (risk.diabetes) parts.push('Diabetes');
  if (risk.allergien) parts.push('Allergie');
  if (risk.gerinnungshemmer) parts.push('Gerinnungshemmer');

  const def = b.deformitaeten || {};
  const defLabels = {
    senkfuss: 'Senkfuß', spreizfuss: 'Spreizfuß', knickfuss_innen: 'Knickfuß i.',
    knickfuss_aussen: 'Knickfuß a.', hohlfuss: 'Hohlfuß', plattfuss: 'Plattfuß',
    andere: 'Deformität', fussschwellungen: 'Schwellung',
  };
  Object.keys(defLabels).forEach(k => {
    if (def[k]?.l || def[k]?.r) parts.push(defLabels[k]);
  });

  const haut = b.haut || {};
  if (haut.hornhaut) parts.push('Hornhaut');
  if (haut.hallux_valgus) parts.push('Hallux valgus');
  if (haut.warzen) parts.push('Warzen');
  if (haut.hautpilz) parts.push('Hautpilz');

  return parts.length ? parts.join(' · ') : 'Keine Besonderheiten';
}

/**
 * Die flachen Zeilen in die Form bringen, in der sie gelesen werden:
 * Serie (Farbe) → Eintrag (ein Termin) → dessen Versionen (Korrekturen).
 *
 * Reihenfolge innerhalb eines Eintrags über `version`, NICHT über
 * `erstellt_am`: das ist das Termin-/Befunddatum und bei allen Versionen
 * desselben Eintrags identisch.
 *
 * Der Parameter dient nur dem Test (`fussbefund-verlauf.test.js`) — im Modul
 * läuft die Funktion immer auf `befundeDesPatienten`. Reine Funktion, kein
 * DOM: genau deshalb ist sie die Stelle, an der sich der Verlauf prüfen lässt.
 */
export function gruppiereBefunde(zeilen = befundeDesPatienten) {
  const nachEintrag = new Map();
  zeilen.forEach(row => {
    const key = row.eintrag_id || row.id;
    if (!nachEintrag.has(key)) nachEintrag.set(key, []);
    nachEintrag.get(key).push(row);
  });

  const eintraege = [...nachEintrag.entries()].map(([eintragId, zeilen]) => {
    const versionen = zeilen.slice().sort((a, b) => (b.version || 1) - (a.version || 1));
    // Kopf ist die gültige Fassung; bei Altbestand ohne Flag die jüngste.
    const kopf = versionen.find(z => z.ist_aktuell !== false) || versionen[0];
    return { eintragId, kopf, versionen, zeit: new Date(kopf.erstellt_am).getTime() };
  });

  const nachSerie = new Map();
  eintraege.forEach(e => {
    const key = e.kopf.serie_id || e.eintragId;
    if (!nachSerie.has(key)) {
      nachSerie.set(key, {
        farbe: e.kopf.serie_farbe || SERIE_FARBEN[0],
        eintraege: [],
      });
    }
    nachSerie.get(key).eintraege.push(e);
  });

  return [...nachSerie.values()].map(s => {
    s.eintraege.sort((a, b) => b.zeit - a.zeit);
    s.neuste = s.eintraege[0].zeit;
    s.beginn = Math.min(...s.eintraege.map(e => e.zeit));
    return s;
  }).sort((a, b) => b.neuste - a.neuste);
}

/** Eine Version in der aufgeklappten Liste. `created_at` = wann geschrieben. */
function versionHtml(v) {
  const aktiv = v.id === currentId;
  // Die ganze Zeile öffnet die Version — das 👁 allein war als Ziel zu klein.
  return `
    <div class="fbp-btn-open" data-id="${escapeHtml(v.id)}" role="button" tabindex="0"
         title="Diese Version ansehen"
         style="display:flex;align-items:center;gap:6px;padding:5px 4px;border-radius:4px;font-size:11.5px;cursor:pointer;
                color:var(--text-muted);${aktiv ? 'background:var(--bg-hover);' : ''}">
      <span style="min-width:24px;font-variant-numeric:tabular-nums;">v${v.version || 1}</span>
      <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
        ${escapeHtml(formatDateTime(v.created_at || v.erstellt_am))} · ${escapeHtml(kurzBefund(v))}
      </span>
      <span aria-hidden="true">👁</span>
    </div>`;
}

function eintragHtml(e) {
  const kurz     = kurzBefund(e.kopf);
  const offen    = offeneVersionen.has(e.eintragId);
  const mehrere  = e.versionen.length > 1;
  const aktiv    = e.versionen.some(v => v.id === currentId);
  const herkunft = e.kopf.uebernommen_von
    ? ' <span title="Aus dem vorherigen Befund übernommen" style="color:var(--text-muted);">↩</span>'
    : '';
  const storniert = !!e.kopf.storniert_am;

  return `
    <div style="padding:5px 6px;border-radius:6px;${aktiv ? 'background:var(--bg-hover);' : ''}">
      <div style="display:flex;align-items:center;gap:6px;">
        <div class="fbp-btn-open" data-id="${escapeHtml(e.kopf.id)}" role="button" tabindex="0"
             title="Befund ansehen" style="flex:1;min-width:0;cursor:pointer;">
          <div style="font-size:12.5px;color:var(--text-main);white-space:nowrap;${storniert ? 'text-decoration:line-through;color:var(--text-muted);' : ''}">
            ${escapeHtml(formatDate(e.kopf.erstellt_am))}${herkunft}
          </div>
          ${storniert ? `<div style="font-size:11px;color:var(--warning-text);">Storniert ${escapeHtml(formatDate(e.kopf.storniert_am))}: ${escapeHtml(e.kopf.storno_grund || '')}</div>` : ''}
          <div style="font-size:11.5px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"
               title="${escapeHtml(kurz)}">${escapeHtml(kurz)}</div>
        </div>
        <button type="button" class="btn-sm fbp-btn-open" data-id="${escapeHtml(e.kopf.id)}"
                title="Befund ansehen" style="padding:3px 7px;">👁</button>
        ${storniert ? '' : `<button type="button" class="btn-sm fbp-btn-storno" data-id="${escapeHtml(e.kopf.id)}"
                title="Falsch erfassten Befund stornieren (bleibt dokumentiert)" style="padding:3px 7px;">Stornieren</button>`}
      </div>
      ${mehrere ? `
        <button type="button" class="fbp-btn-versionen" data-eintrag="${escapeHtml(e.eintragId)}"
                style="margin-top:3px;background:none;border:none;padding:0;cursor:pointer;
                       font-size:11px;color:var(--text-muted);text-decoration:underline;">
          ${offen ? '▾' : '▸'} ${e.versionen.length} Versionen
        </button>` : ''}
      ${mehrere && offen ? `
        <div style="margin:4px 0 2px 8px;padding-left:8px;border-left:1px dashed var(--border);">
          ${e.versionen.map(versionHtml).join('')}
        </div>` : ''}
    </div>`;
}

/**
 * Eine Serie = eine Farbe = ein Fußbefund und seine Fortschreibungen.
 * Die Farbe ist der Griff, an dem „vor zwei Sitzungen sah das so aus"
 * überhaupt erst sichtbar wird.
 */
function serienHtml(serien) {
  return serien.map(s => `
    <div style="border-left:3px solid ${escapeHtml(s.farbe)};padding-left:10px;margin-bottom:14px;">
      <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;font-size:11px;color:var(--text-muted);">
        <span style="width:8px;height:8px;border-radius:50%;flex:none;background:${escapeHtml(s.farbe)};"></span>
        Serie · seit ${escapeHtml(formatDate(new Date(s.beginn)))}${s.eintraege.length > 1 ? ` · ${s.eintraege.length} Befunde` : ''}
      </div>
      ${s.eintraege.map(eintragHtml).join('')}
    </div>`).join('');
}

/**
 * Zeigt ausschliesslich die Befunde des gewählten Patienten.
 * Ohne Auswahl bleibt die Liste leer — eine Praxisliste „alle Befunde aller
 * Patienten" war der eigentliche Fehler: „dass du nicht meine Befunde siehst,
 * sondern von Klaus Fischer".
 */
function renderBefundListe() {
  const container = el('fbpTableContainer');
  const titel = el('fbpListeTitel');
  if (!container) return;

  const leadId = el('fbpPatient')?.value;
  if (titel) {
    const p = leadId ? patientsMap[leadId] : null;
    titel.textContent = p ? `Befunde: ${ctx.displayName(p) || 'Patient'}` : 'Gespeicherte Befunde';
  }

  if (!leadId) {
    container.innerHTML = '<div style="font-size:13px;color:var(--text-muted);padding:12px 0;text-align:center;">Bitte einen Patienten wählen.</div>';
    return;
  }
  if (!befundeDesPatienten.length) {
    container.innerHTML = '<div style="font-size:13px;color:var(--text-muted);padding:12px 0;text-align:center;">Für diesen Patienten ist noch kein Befund gespeichert.</div>';
    return;
  }

  container.innerHTML = serienHtml(gruppiereBefunde());

  container.querySelectorAll('.fbp-btn-open').forEach(btn => {
    const oeffnen = async () => {
      if (!await fussbefundVerlassenErlaubt()) return;
      const row = befundeDesPatienten.find(r => r.id === btn.dataset.id);
      if (row) oeffneBefund(row);
    };
    btn.addEventListener('click', oeffnen);
    // Zeilen sind <div role="button"> — Enter/Leertaste wie bei einem Knopf.
    if (btn.tagName !== 'BUTTON') btn.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); oeffnen(); }
    });
  });

  container.querySelectorAll('.fbp-btn-storno').forEach(btn => {
    btn.addEventListener('click', () => {
      const row = befundeDesPatienten.find(r => r.id === btn.dataset.id);
      if (row) befundStornieren(row);
    });
  });

  // Aufklappen ist reine Anzeige — der offene Befund ändert sich dadurch nicht.
  container.querySelectorAll('.fbp-btn-versionen').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.eintrag;
      if (offeneVersionen.has(key)) offeneVersionen.delete(key);
      else offeneVersionen.add(key);
      renderBefundListe();
    });
  });
}

/**
 * Einen gespeicherten Befund öffnen — inklusive seines Termins.
 *
 * Auch eine ALTE Version lässt sich so öffnen. Speichern schreibt sie dann als
 * neueste Version desselben Eintrags fort — der Weg zurück zu einem früheren
 * Stand, ohne dass dazwischen etwas verschwindet.
 */
function oeffneBefund(row) {
  // Stornierter Eintrag: nur ansehen. Speichern legt einen NEUEN Befund an (0168: keine Fortschreibung).
  const storniert = eintragStorniert(row);
  currentId = storniert ? null : row.id;
  currentEintragId = storniert ? null : (row.eintrag_id || row.id);
  uebernommenVon = storniert ? null : (row.uebernommen_von || null);
  if (storniert) ctx.showToast('Stornierter Befund — nur zur Ansicht. Speichern legt einen neuen Befund an.', 'info');
  setzeSerie(row);
  zeigeUebernahme(null);

  const sel = el('fbpTermin');
  if (sel) {
    if (row.booking_id && termine.some(t => t.id === row.booking_id)) {
      sel.value = row.booking_id;
    } else {
      sel.value = '__ohne__';
      const d = el('fbpDatum');
      if (d) d.value = isoDatum(row.erstellt_am);
    }
    syncDatumsfeld();
  }

  schreibeBefundFelder(row);
  renderBefundListe();
}

/**
 * Storno mit Grund (Phase F, 0168). Nur die gültige Kopf-Fassung; die DB setzt Zeitpunkt und Person,
 * lehnt alles andere ab. Der Befund bleibt im Verlauf (durchgestrichen) — § 630f BGB.
 */
async function befundStornieren(row) {
  const deps = ctx;
  const lauf = geladenerKontext;
  if (!kontextAktuell(lauf) || !deps.showInputModal) return;
  const eingabe = await deps.showInputModal({
    title: 'Fußbefund stornieren',
    message: `Befund vom ${formatDate(row.erstellt_am)} stornieren. Er bleibt durchgestrichen im Verlauf sichtbar, zählt aber nicht mehr als gültiger Befund. Rückgängig machen lässt sich das nicht.`,
    inputLabel: 'Grund der Stornierung',
    inputPlaceholder: 'z. B. beim falschen Patienten erfasst, doppelt angelegt',
    confirmText: 'Stornieren',
    variant: 'danger',
  });
  if (eingabe === null || eingabe === undefined || eingabe === false) return;
  const grund = String(eingabe).trim();
  if (grund.length < 3) { deps.showToast('Ohne Grund lässt sich nicht stornieren — bitte kurz beschreiben, was nicht stimmte.', 'error'); return; }
  const { error } = await deps.supabase.from('pat_fussbefund')
    .update({ storno_grund: grund.slice(0, 500) })
    .eq('id', row.id).eq('ist_aktuell', true).is('storniert_am', null)
    .select('id').single();
  if (!kontextAktuell(lauf)) return;
  if (error) { deps.showToast('Stornieren fehlgeschlagen: ' + error.message, 'error'); return; }
  deps.showToast('Befund storniert ✓ — bleibt im Verlauf sichtbar');
  if (currentId === row.id) { currentId = null; currentEintragId = null; uebernommenVon = null; }
  emit('fussbefund:changed', { leadId: row.lead_id, id: row.id });
  if (!await ladePatientenkontext(row.lead_id, lauf)) return;
  renderTerminAuswahl();
  renderBefundListe();
}

function neuerBefund() {
  kontextVersion++; patientenKontext = null; geladenerKontext = null; risikoRow = null;
  syncSpeichern();
  currentId = null;
  currentEintragId = null;
  serieId = null;
  serieFarbe = null;
  uebernommenVon = null;
  offeneVersionen = new Set();
  zeigeUebernahme(null);

  const patHidden = el('fbpPatient');
  if (patHidden) patHidden.value = '';
  const patSearch = el('fbpPatientSearch');
  if (patSearch) patSearch.value = '';
  const dropdown = el('fbpPatientDropdown');
  if (dropdown) dropdown.style.display = 'none';

  termine = [];
  befundeDesPatienten = [];
  autofillStammdaten('');
  renderTerminAuswahl();
  const sel = el('fbpTermin');
  if (sel) sel.value = '';
  syncDatumsfeld();

  const d = el('fbpDatum');
  if (d) d.value = isoDatum(new Date());

  leereBefundFelder();
  renderBefundListe();
}

// ── Aufbau ─────────────────────────────────────────────────────────────────

const TOE_ZEILEN = [
  { key: 'huehneraugen_auf', label: 'Hühneraugen auf Zehen' },
  { key: 'huehneraugen_zw',  label: 'Hühneraugen zw. Zehen' },
  { key: 'hammerzehen',      label: 'Hammerzehen' },
  { key: 'nagelpilz',        label: 'Nagelpilz' },
  { key: 'eingewachsen',     label: 'Eingewachsene Nägel' },
  { key: 'zustand_naegel',   label: 'Zustand der Nägel' },
];

function zeheZeilen() {
  return TOE_ZEILEN.map(item => `
    <tr>
      <td>${escapeHtml(item.label)}</td>
      ${['l', 'r'].map(f => `
      <td style="text-align:center;">
        <div class="fbp-toe-group" style="justify-content:center;">
          ${[1,2,3,4,5].map(n => `<button type="button" class="fbp-toe-btn" data-key="${item.key}" data-foot="${f}" data-toe="${n}">${n}</button>`).join('')}
        </div>
      </td>`).join('')}
    </tr>`).join('');
}

function paarZeile(label, idBase) {
  return `<tr><td>${escapeHtml(label)}</td>
    <td style="text-align:center;"><label class="fbp-paar-feld"><input type="checkbox" id="${idBase}_l" aria-label="${escapeHtml(label)} links"></label></td>
    <td style="text-align:center;"><label class="fbp-paar-feld"><input type="checkbox" id="${idBase}_r" aria-label="${escapeHtml(label)} rechts"></label></td></tr>`;
}

function checkbox(id, label) {
  return `<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
    <input type="checkbox" id="${id}"> ${escapeHtml(label)}</label>`;
}

function diagramm(view, foot, datei, maxW) {
  return `
    <div class="fbp-diagram-container" data-view="${view}" data-foot="${foot}" style="position:relative;flex:1;max-width:${maxW}px;">
      <img src="/assets/img/foot/${datei}.png" alt="${view}" style="width:100%;height:auto;display:block;pointer-events:none;user-select:none;" draggable="false">
      <div class="fbp-marker-layer" style="position:absolute;top:0;left:0;width:100%;height:100%;cursor:crosshair;z-index:2;"></div>
    </div>`;
}

function kartenHtml(heute) {
  const feldStil = 'width:100%;padding:8px 10px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid);color:var(--text-main);font-size:14px;';

  return `
    <!-- Steuerzeile -->
    <div style="display:flex;gap:12px;align-items:flex-end;margin-bottom:16px;background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:12px;flex-wrap:wrap;">
      <div style="position:relative;flex:1;min-width:240px;">
        <label for="fbpPatientSearch" style="font-size:12px;color:var(--text-muted);display:block;margin-bottom:4px;font-weight:600;">Patient</label>
        <input type="text" id="fbpPatientSearch" placeholder="Patient suchen (Name, Geb.-Datum oder Telefon)…" autocomplete="off" class="input-control" style="${feldStil}">
        <input type="hidden" id="fbpPatient" value="">
        <div id="fbpPatientDropdown" style="display:none;position:absolute;top:100%;left:0;right:0;max-height:220px;overflow-y:auto;background:var(--bg-card-solid);border:1px solid var(--border);border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,0.15);z-index:100;margin-top:2px;"></div>
      </div>

      <div style="flex:1;min-width:240px;">
        <label for="fbpTermin" style="font-size:12px;color:var(--text-muted);display:block;margin-bottom:4px;font-weight:600;">Termin</label>
        <select id="fbpTermin" class="input-control" style="${feldStil}">
          <option value="">Bitte zuerst Patient wählen</option>
        </select>
        <div id="fbpTerminInfo" style="font-size:11px;color:var(--text-muted);margin-top:4px;"></div>
      </div>

      <div style="width:160px;" id="fbpDatumWrap" hidden>
        <label for="fbpDatum" style="font-size:12px;color:var(--text-muted);display:block;margin-bottom:4px;font-weight:600;">Befund-Datum</label>
        <input type="date" id="fbpDatum" value="${heute}" class="input-control" style="${feldStil}">
      </div>

      <div style="display:flex;gap:8px;">
        <button type="button" id="fbpNewBtn" class="btn" style="height:38px;padding:0 14px;">+ Neuer Befund</button>
        <button type="button" id="fbpSaveBtn" class="btn-primary" style="height:38px;padding:0 18px;">Speichern</button>
      </div>
    </div>

    <div id="fbpUebernahme" hidden style="margin-bottom:14px;padding:10px 12px;border-radius:8px;font-size:12.5px;line-height:1.5;
         background:rgba(37,99,235,0.10);border:1px solid rgba(37,99,235,0.32);color:var(--text-main);"></div>

    <div class="fbp-card-container">
      <div class="fbp-paper-card">

        <div class="fbp-section">
          <div class="fbp-section-title">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            Patienten-Stammdaten (aus Akte)
          </div>
          <div id="fbpStammdatenBox">
            <div style="color:var(--text-muted);font-style:italic;padding:12px;background:var(--bg-card);border-radius:8px;border:1px dashed var(--border);text-align:center;">Bitte Patient auswählen</div>
          </div>
        </div>

        <div class="fbp-section">
          <div class="fbp-section-title">Fußdeformitäten</div>
          <table class="fbp-grid-table">
            <thead><tr><th>Befund</th><th style="width:65px;text-align:center;">Links</th><th style="width:65px;text-align:center;">Rechts</th></tr></thead>
            <tbody>
              ${paarZeile('Senkfuß', 'fbp_def_senkfuss')}
              ${paarZeile('Spreizfuß', 'fbp_def_spreizfuss')}
              ${paarZeile('Knickfuß nach innen', 'fbp_def_knickfuss_innen')}
              ${paarZeile('Knickfuß nach außen', 'fbp_def_knickfuss_aussen')}
              ${paarZeile('Hohlfuß', 'fbp_def_hohlfuss')}
              ${paarZeile('Plattfuß', 'fbp_def_plattfuss')}
              ${paarZeile('Andere Fußdeformitäten', 'fbp_def_andere')}
              ${paarZeile('Fußschwellungen', 'fbp_def_fussschwellungen')}
            </tbody>
          </table>
        </div>

        <div class="fbp-section">
          <div class="fbp-section-title">Einlagen</div>
          <div style="display:flex;gap:24px;font-size:13px;">
            ${checkbox('fbp_ein_konfektion', 'Konfektion')}
            ${checkbox('fbp_ein_nach_mass', 'Nach Maß')}
          </div>
        </div>

        <div class="fbp-section">
          <div class="fbp-section-title">Krampfadern</div>
          <table class="fbp-grid-table">
            <thead><tr><th>Bereich</th><th style="width:65px;text-align:center;">Links</th><th style="width:65px;text-align:center;">Rechts</th></tr></thead>
            <tbody>
              ${paarZeile('Oberschenkel', 'fbp_kramp_ober')}
              ${paarZeile('Unterschenkel', 'fbp_kramp_unter')}
            </tbody>
          </table>
        </div>

        <div class="fbp-section">
          <div class="fbp-section-title">Risiken</div>
          <!-- Nur lesend: die Dauerrisiken führt allein die Anamnese (Konsey/db-ustasi 30.09.2026). -->
          <div id="fbpRisikoBox"></div>
        </div>

        <div class="fbp-section">
          <div class="fbp-section-title">Haut-Befund</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(140px, 1fr));gap:10px;font-size:13px;margin-bottom:12px;">
            ${checkbox('fbp_haut_hornhaut', 'Hornhaut')}
            ${checkbox('fbp_haut_hallux_valgus', 'Hallux valgus')}
            ${checkbox('fbp_haut_warzen', 'Warzen')}
            ${checkbox('fbp_haut_hautpilz', 'Hautpilz')}
          </div>
          <input type="text" id="fbpHautFreitext" class="input-control" placeholder="Freitext / Ergänzungen zum Hautbefund…" style="${feldStil}font-size:13px;">
        </div>

        <div class="fbp-section">
          <div class="fbp-section-title">Zehen &amp; Nägel</div>
          <table class="fbp-grid-table">
            <thead><tr><th>Befund</th><th style="width:150px;text-align:center;">Links (Zehe 1–5)</th><th style="width:150px;text-align:center;">Rechts (Zehe 1–5)</th></tr></thead>
            <tbody>${zeheZeilen()}</tbody>
          </table>
        </div>

        <div class="fbp-section">
          <div class="fbp-section-title">Fußdiagramme (Interaktive Befund-Markierung)</div>

          <div class="fbp-toolbar" id="fbpToolBar"></div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(300px, 1fr));gap:20px;align-items:start;">
            <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:12px 14px;">
              <div style="font-weight:700;font-size:13px;color:var(--text-main);margin-bottom:10px;text-align:center;">Plantar (Sohle)</div>
              <div style="display:flex;gap:6px;justify-content:center;align-items:flex-start;">
                ${diagramm('plantar', 'r', 'plantar-right', 165)}
                ${diagramm('plantar', 'l', 'plantar-left', 165)}
              </div>
            </div>

            <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:12px 14px;">
              <div style="font-weight:700;font-size:13px;color:var(--text-main);margin-bottom:10px;text-align:center;">Dorsal (Rücken)</div>
              <div style="display:flex;gap:6px;justify-content:center;align-items:flex-start;">
                ${diagramm('dorsal', 'l', 'dorsal-left', 165)}
                ${diagramm('dorsal', 'r', 'dorsal-right', 165)}
              </div>
            </div>

            <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:10px;padding:12px 14px;">
              <div style="font-weight:700;font-size:13px;color:var(--text-main);margin-bottom:10px;text-align:center;">Lateral</div>
              <div style="display:flex;gap:8px;justify-content:center;align-items:center;">
                ${diagramm('lateral', 'l', 'lateral-left', 210)}
                ${diagramm('lateral', 'r', 'lateral-right', 210)}
              </div>
            </div>
          </div>

          <div style="margin-top:14px;">
            <div style="font-size:12px;font-weight:700;color:var(--text-muted);margin-bottom:8px;">Legende dieser Karte</div>
            <div id="fbpLegendeBox" style="display:flex;flex-wrap:wrap;gap:8px;"></div>
          </div>
        </div>

        <div class="fbp-section">
          <div class="fbp-section-title">Wagner-Grad (diabetisches Fußsyndrom)</div>
          <select id="fbpWagner" class="input-control" style="${feldStil}max-width:320px;" title="Einzige Eingabestelle — wird in Akte und Tagesbehandlung nur angezeigt">
            ${WAGNER_OPTIONEN.map(o => `<option value="${o.wert}">${o.label}${o.wert !== '' ? ' — ' + WAGNER_TEXT[o.wert] : ''}</option>`).join('')}
          </select>
        </div>

        <div class="fbp-section">
          <div class="fbp-section-title" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">Bemerkungen ${bausteinKnopfHtml('fbpNotiz', 'podo', 'befund')}</div>
          <textarea id="fbpNotiz" rows="3" style="width:100%;padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-card-solid);color:var(--text-main);font-size:13px;resize:vertical;" placeholder="Therapieempfehlungen, Folgetermin-Notizen..."></textarea>
        </div>

      </div>

      <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:16px;box-shadow:var(--shadow-sm, 0 1px 3px rgba(0,0,0,0.05));position:sticky;top:20px;">
        <h4 id="fbpListeTitel" style="margin:0 0 14px;color:var(--text-main);font-size:15px;">Gespeicherte Befunde</h4>
        <div id="fbpTableContainer">
          <div style="font-size:13px;color:var(--text-muted);padding:12px 0;text-align:center;">Bitte einen Patienten wählen.</div>
        </div>
      </div>
    </div>`;
}

function verdrahte(wurzel) {
  const searchInput = el('fbpPatientSearch');
  const dropdown = el('fbpPatientDropdown');
  const hidden = el('fbpPatient');

  if (searchInput && dropdown) {
    searchInput.addEventListener('input', e => {
      if (!e.target.value.trim()) {
        if (hidden) hidden.value = '';
        autofillStammdaten('');
      }
      renderPatientDropdown(e.target.value);
    });
    // Klick in ein Feld, in dem schon ein Patient steht: ganze Liste zeigen und
    // den alten Namen markieren, statt nach dem fertigen Text zu filtern.
    // Vorher blieb dabei nur der ohnehin gewählte Patient übrig — man musste
    // den Namen erst löschen, um einen anderen wählen zu können.
    let markierungOffen = false;
    searchInput.addEventListener('focus', () => {
      if (searchInput.value) {
        markierungOffen = true;
        try { searchInput.select(); } catch { /* nicht jeder Feldtyp kann das */ }
      }
      renderPatientDropdown('');
    });
    // Der Klick, der den Fokus setzt, würde die Markierung sofort aufheben.
    searchInput.addEventListener('mouseup', e => {
      if (!markierungOffen) return;
      markierungOffen = false;
      e.preventDefault();
    });
    searchInput.addEventListener('blur', () => { markierungOffen = false; });
    // Zweiter Klick ins bereits fokussierte Feld: wieder aufklappen.
    searchInput.addEventListener('click', () => {
      if (dropdown.style.display === 'none') renderPatientDropdown('');
    });

    dropdown.addEventListener('click', async e => {
      const item = e.target.closest('.fbp-patient-item');
      if (!item) return;
      const p = patientsMap[item.dataset.id];
      if (!p) return;
      dropdown.style.display = 'none';
      if (!await fussbefundVerlassenErlaubt()) {
        const bisher = patientsMap[hidden?.value];
        searchInput.value = bisher ? ctx.displayNameWithBirth(bisher) : '';
        return;
      }
      if (hidden) hidden.value = p.id;
      searchInput.value = ctx.displayNameWithBirth(p);
      await patientGewaehlt(p.id);
    });

    // Das Panel wird bei jedem Öffnen neu aufgebaut. Ohne das Abmelden sammelte
    // sich je Besuch ein weiterer Zuhörer am document an.
    if (dokumentKlick) document.removeEventListener('click', dokumentKlick);
    dokumentKlick = e => {
      if (!searchInput.contains(e.target) && !dropdown.contains(e.target)) {
        dropdown.style.display = 'none';
      }
    };
    document.addEventListener('click', dokumentKlick);
  }

  el('fbpTermin')?.addEventListener('change', async () => {
    const sel = el('fbpTermin');
    const neu = sel.value;
    // Nur ein echter Termin lädt andere Werte in die Felder.
    if (neu && neu !== '__ohne__' && fussbefundUngespeichert()) {
      sel.value = terminVorher;
      if (!await fussbefundVerlassenErlaubt()) return;
      sel.value = neu;
    }
    terminGewaehlt();
  });
  el('fbpNewBtn')?.addEventListener('click', async () => { if (await fussbefundVerlassenErlaubt()) neuerBefund(); });
  el('fbpSaveBtn')?.addEventListener('click', speichern);
  verdrahteTextbausteine();   // Phase F: Textbausteine an den Bemerkungen
  verdrahteNotizDiktat('fbpNotiz', () => `${el('fbpPatient')?.value || ''}|${currentEintragId || ''}`);

  wurzel.querySelectorAll('.fbp-toe-btn').forEach(btn => {
    btn.addEventListener('click', e => { e.preventDefault(); btn.classList.toggle('active'); });
  });

  el('fbpToolBar')?.addEventListener('click', e => {
    const btn = e.target.closest('.fbp-tool-btn');
    if (!btn) return;
    e.preventDefault();
    aktiveLegendeId = btn.dataset.lid;
    renderWerkzeugleiste();
  });

  wurzel.querySelectorAll('.fbp-diagram-container').forEach(container => {
    const layer = container.querySelector('.fbp-marker-layer');
    if (!layer) return;

    layer.addEventListener('click', e => {
      const item = e.target.closest('.fbp-marker-item');
      if (item) {
        e.stopPropagation();
        const idx = parseInt(item.dataset.index);
        if (!isNaN(idx) && idx >= 0 && idx < markierungen.length) {
          markierungen.splice(idx, 1);
          renderMarkers();
          renderKartenLegende();
        }
        return;
      }

      const rect = layer.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const eintrag = aktiveLegende();
      markierungen.push({
        view: container.dataset.view,
        foot: container.dataset.foot,
        x: Math.round(((e.clientX - rect.left) / rect.width) * 10000) / 10000,
        y: Math.round(((e.clientY - rect.top) / rect.height) * 10000) / 10000,
        // Kopie der Legende, nicht Verweis darauf — siehe Kopfkommentar.
        symbol: eintrag.symbol,
        color:  eintrag.color,
        label:  eintrag.label,
        legende_id: eintrag.id,
        type:   'x',   // Rückwärtskompatibilität für ältere Leser dieser Daten
      });
      renderMarkers();
      renderKartenLegende();
    });
  });
}

/**
 * Panel aufbauen. Wird von dashboard.js beim Öffnen des Moduls gerufen.
 *
 * @param {object} deps    supabase, ownerId(), userId(), bizScope(), showToast(),
 *                         showConfirmModal(), showInputModal(), displayName(), displayNameWithBirth(),
 *                         leadBirthDate(), patientMatchesQuery(), sector(),
 *                         switchPanel(), closePanel()
 * @param {object} [preset] { leadId, bookingId } — Vorwahl aus dem Terminkalender.
 *                         Ohne Preset bleibt das Verhalten unverändert.
 * @param {object} [optionen] { wurzel } — anderer Container statt #fussstatusContent
 *                         (Tagesbehandlung, Reform S4 Paket 2). Die Karte hat feste ids
 *                         und Modulzustand: es gibt sie nur EINMAL; der bisherige
 *                         Container wird geleert, und im Panel bleibt #fussstatusContent
 *                         leer, solange die Karte eingebettet steht. Der Patient steht
 *                         dann fest, die Patientensuche ist ausgeblendet.
 */
export async function mountFussbefund(deps, preset, optionen) {
  const montage = ++kontextVersion; patientenKontext = null; geladenerKontext = null;
  ctx = deps;
  // Sofort einlösen, nicht erst am Ende: `oeffneFussbefundFuerTermin` erkennt am
  // geleerten Feld, dass der Panelwechsel den Aufbau bereits angestossen hat.
  const vorwahl = preset || ausstehenderPreset;
  ausstehenderPreset = null;

  const eingebettet = !!optionen?.wurzel;
  const wurzel = optionen?.wurzel || el('fussstatusContent');
  if (!wurzel) return;
  // Feste ids: die Karte darf nur an EINER Stelle stehen.
  for (const alt of [aktuelleWurzel, el('fussstatusContent')]) {
    if (alt && alt !== wurzel && alt.isConnected) alt.innerHTML = '';
  }
  aktuelleWurzel = wurzel;
  wurzel.innerHTML = '<span style="color:var(--text-muted);font-size:13px;">Lade Fußbefund-Karte…</span>';

  const ownerId = ctx.ownerId();

  // bizScope ist Pflicht: ohne sie zeigte die Karte Patienten ALLER Standorte
  // und wich damit von Patientenliste und Verordnung ab.
  const [patRes, legendeGeladen] = await Promise.all([
    ctx.bizScope(ctx.supabase
      .from('leads')
      .select('id, first_name, last_name, geburtsdatum, metadata, krankenkasse, phone, phone_normalized, plz, versichertennummer, patientennummer')
      .eq('owner_id', ownerId)
      .order('last_name', { ascending: true }), 'patients'),
    ladeLegende(ctx.supabase, ownerId),
  ]);
  if (montage !== kontextVersion || aktuelleWurzel !== wurzel || ctx !== deps) return;

  if (patRes.error) console.error('[fussbefund] Patienten laden:', patRes.error.message);

  patientsList = patRes.data || [];
  patientsMap = {};
  patientsList.forEach(p => { patientsMap[p.id] = p; });

  legende = legendeGeladen;
  aktiveLegendeId = legende[0]?.id || null;

  currentId = null;
  currentEintragId = null;
  serieId = null;
  serieFarbe = null;
  uebernommenVon = null;
  offeneVersionen = new Set();
  markierungen = [];
  termine = [];
  befundeDesPatienten = [];

  wurzel.innerHTML = kartenHtml(isoDatum(new Date()));
  syncSpeichern();
  verdrahte(wurzel);
  if (eingebettet && el('fbpPatientSearch')?.parentElement) el('fbpPatientSearch').parentElement.hidden = true;
  renderWerkzeugleiste();
  renderTerminAuswahl();
  syncDatumsfeld();
  leereBefundFelder();
  renderBefundListe();

  if (vorwahl?.leadId) await wendePresetAn(vorwahl);
}

// ── Einstieg aus dem Terminkalender ────────────────────────────────────────

/**
 * Patient und Termin so setzen, als hätte der Podologe beides selbst gewählt.
 * Bewusst über `patientGewaehlt()` + `terminGewaehlt()` — die Entscheidung
 * „bearbeiten oder Vorbefund übernehmen" darf es nur an einer Stelle geben.
 */
async function wendePresetAn(preset) {
  const p = patientsMap[preset.leadId];
  if (!p) {
    ctx.showToast('Der Patient dieses Termins steht nicht in Ihrer Patientenliste.', 'error');
    return;
  }

  const hidden = el('fbpPatient');
  if (hidden) hidden.value = p.id;
  const suche = el('fbpPatientSearch');
  if (suche) suche.value = ctx.displayNameWithBirth(p);

  if (!await patientGewaehlt(p.id)) return;
  const lauf = patientenKontext;

  // Einstieg aus dem Archiv in der Patientenkarte: dort wird eine konkrete
  // Zeile angeklickt, also soll genau dieser Befund offen sein — nicht der
  // zuletzt angelegte, den `patientGewaehlt()` vorwaehlt.
  if (preset.befundId) {
    const row = befundeDesPatienten.find(b => b.id === preset.befundId);
    if (row) { oeffneBefund(row); return; }
    ctx.showToast('Dieser Befund wurde nicht gefunden — vielleicht inzwischen geloescht.', 'error');
    return;
  }

  if (!preset.bookingId) return;
  const sel = el('fbpTermin');
  if (!sel) return;

  // canli-test 30.09 (P3): aus dem Seitenbereich kam der Termin nicht vorgewählt an, ein
  // künftiger Termin fehlte in der Liste. Der Termin, von dem der Sprung ausging, wird
  // deshalb — falls die Patientenliste ihn nicht enthält — gezielt nachgeladen.
  if (!termine.some(t => t.id === preset.bookingId)) {
    const { data: nach } = await ctx.supabase.from('bookings')
      .select('id, start_time, status, service:service_id(title)')
      .eq('owner_id', lauf.ownerId).eq('lead_id', p.id).eq('id', preset.bookingId).maybeSingle();
    if (!kontextAktuell(lauf)) return;
    if (nach && nach.status !== 'cancelled') {
      termine = sortiereTermine([...termine, nach]);
      renderTerminAuswahl();
    }
  }

  // Abgesagte Termine stehen nicht in der Liste — dann bleibt die Vorauswahl
  // aus `patientGewaehlt()` stehen, statt ins Leere zu zeigen.
  if (!termine.some(t => t.id === preset.bookingId)) {
    ctx.showToast('Dieser Termin steht nicht in der Terminliste — bitte manuell wählen.', 'error');
    return;
  }

  sel.value = preset.bookingId;
  terminGewaehlt();
}

/**
 * Aus dem Archiv in der Patientenkarte einen bestimmten Befund oeffnen.
 *
 * Warum es das gibt (27.08.2026): in der Patientenkarte stand bis dahin ein
 * ZWEITES, eigenes Fussbefund-Formular. Es schrieb in dieselbe Tabelle, aber
 * ohne `booking_id` und ohne `uebernommen_von` — ein dort gespeicherter Befund
 * tauchte hier als „Ohne Termin" auf und der Termin bekam kein „✓ Befund".
 * Zwei Formulare fuer dieselbe Sache, eins davon stiller kaputt. Das Formular
 * ist jetzt weg; die Patientenkarte zeigt nur noch ein Archiv und springt
 * hierher. Erfasst und geaendert wird ausschliesslich an dieser Stelle.
 */
export async function oeffneFussbefundEintrag(deps, { leadId, befundId }) {
  if (!leadId || !await fussbefundVerlassenErlaubt()) return;

  ausstehenderPreset = { leadId, befundId: befundId || null };
  deps.closePanel?.();

  if (typeof deps.switchPanel === 'function') await deps.switchPanel('fussstatus');

  // Gleiches Sicherheitsnetz wie beim Termin-Einstieg: hat der Panelwechsel
  // den Aufbau nicht ausgeloest, liegt der Preset noch da.
  if (ausstehenderPreset) await mountFussbefund(deps);
}

/**
 * Vom Termin-Seitenbereich in die Fußbefund-Karte springen.
 * Der Panelwechsel baut das Modul selbst auf; der Preset liegt so lange bereit.
 */
export async function oeffneFussbefundFuerTermin(deps, booking) {
  if (!booking?.lead_id || !await fussbefundVerlassenErlaubt()) return;

  ausstehenderPreset = { leadId: booking.lead_id, bookingId: booking.id };
  deps.closePanel?.();

  if (typeof deps.switchPanel === 'function') await deps.switchPanel('fussstatus');

  // Sicherheitsnetz: hat der Panelwechsel den Aufbau nicht ausgelöst, liegt der
  // Preset noch da — dann selbst montieren.
  if (ausstehenderPreset) await mountFussbefund(deps);
}

/**
 * Den Fußbefund-Knopf im Termin-Seitenbereich einrichten.
 * Sichtbar nur in der Podologie und nur bei einem Termin mit Patientenakte:
 * ältere Termine tragen den Namen bloss als Text (`customer_name`), dort gibt
 * es keinen Patienten, an dem ein Befund hängen könnte.
 */
export async function verdrahteFussbefundKnopf(deps, booking) {
  const btn = document.getElementById('bkActionFussbefundBtn');
  if (!btn) return;

  const podologie = resolveSector(deps.sector?.() || '') === 'podologie';
  if (!podologie || !booking?.lead_id || !document.getElementById('panel-fussstatus')) {
    btn.hidden = true;
    return;
  }

  btn.hidden = false;
  btn.dataset.bookingId = booking.id;
  btn.textContent = '🦶 Fußbefund';
  btn.onclick = () => oeffneFussbefundFuerTermin(deps, booking);

  // Beschriftung erst, wenn feststeht, ob es schon einen Befund gibt.
  // `ist_aktuell` ist Pflicht: seit der Versionierung (30.08.2026) liegen die
  // Vorversionen desselben Termins daneben, ohne Filter kämen mehrere Zeilen
  // zurück und `.maybeSingle()` liefe auf einen Fehler statt auf ein Ergebnis.
  const { data, error } = await deps.supabase
    .from('pat_fussbefund')
    .select('id')
    .eq('booking_id', booking.id)
    .eq('ist_aktuell', true)
    .is('storniert_am', null)   // 0168: stornierte Fassungen zählen nicht
    .maybeSingle();

  // Inzwischen ein anderer Termin geöffnet → diese Antwort ist veraltet.
  if (btn.dataset.bookingId !== booking.id) return;
  if (error) { console.error('[fussbefund] Befund-Prüfung:', error.message); return; }

  btn.textContent = data ? '🦶 Fußbefund öffnen' : '🦶 Fußbefund anlegen';
}

// ── Einstellungen: Legende bearbeiten ──────────────────────────────────────

let legendeEntwurf = null;   // Bearbeitungsstand, erst beim Speichern verbindlich

function zeileHtml(e, idx) {
  return `
    <div class="fbp-leg-row" data-idx="${idx}" style="display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap;">
      <select class="form-select fbp-leg-symbol" style="width:74px;font-size:16px;text-align:center;">
        ${LEGENDE_SYMBOLE.map(s => `<option value="${s}"${s === e.symbol ? ' selected' : ''}>${s}</option>`).join('')}
      </select>
      <select class="form-select fbp-leg-color" style="width:130px;color:${escapeHtml(e.color)};font-weight:600;">
        ${LEGENDE_FARBEN.map(f => `<option value="${escapeHtml(f.wert)}"${f.wert === e.color ? ' selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}
      </select>
      <input class="form-input fbp-leg-label" type="text" maxlength="60" style="flex:1;min-width:180px;"
             placeholder="Bedeutung, z. B. Hühnerauge" value="${escapeHtml(e.label)}">
      <button type="button" class="btn-sm btn-danger fbp-leg-del" title="Eintrag entfernen" style="padding:4px 9px;">✕</button>
    </div>`;
}

function renderLegendeListe() {
  const liste = el('setLegendeList');
  if (!liste) return;

  liste.innerHTML = legendeEntwurf.length
    ? legendeEntwurf.map(zeileHtml).join('')
    : '<div style="font-size:13px;color:var(--text-muted);padding:8px 0;">Keine Einträge — mit „＋ Eintrag" beginnen.</div>';

  liste.querySelectorAll('.fbp-leg-row').forEach(row => {
    const idx = parseInt(row.dataset.idx);
    row.querySelector('.fbp-leg-symbol')?.addEventListener('change', ev => {
      legendeEntwurf[idx].symbol = ev.target.value;
    });
    row.querySelector('.fbp-leg-color')?.addEventListener('change', ev => {
      legendeEntwurf[idx].color = ev.target.value;
      ev.target.style.color = ev.target.value;
    });
    row.querySelector('.fbp-leg-label')?.addEventListener('input', ev => {
      legendeEntwurf[idx].label = ev.target.value;
    });
    row.querySelector('.fbp-leg-del')?.addEventListener('click', () => {
      legendeEntwurf.splice(idx, 1);
      renderLegendeListe();
    });
  });
}

/**
 * Einstellungen → „Legende der Fußgrafik".
 * Nur für Owner: die Legende ist eine Praxisfestlegung, keine persönliche.
 * Bereits gesetzte Markierungen ändern sich durch eine Umbenennung NICHT.
 */
export async function renderLegendeSettings(deps) {
  const section = document.getElementById('settingsLegendeSection');
  if (!section) return;

  // Pflichtpunkt 2 (Box-Test 22.11.2026): nur Podologie-Praxen — Physio-Inhaber sahen eine Fußgrafik-Legende.
  const zeigen = deps.profile?.role === 'owner' && resolveSector(deps.sector?.() || '') === 'podologie';
  section.hidden = !zeigen;
  if (!zeigen) return;

  const geladen = await ladeLegende(deps.supabase, deps.ownerId());
  // Kopie: solange nicht gespeichert ist, darf die laufende Karte nichts merken.
  legendeEntwurf = geladen.map(e => ({ ...e }));
  renderLegendeListe();

  if (section.dataset.wired) return;
  section.dataset.wired = '1';

  document.getElementById('setLegendeAddBtn')?.addEventListener('click', () => {
    if (legendeEntwurf.length >= 20) {
      deps.showToast('Mehr als 20 Einträge sind nicht sinnvoll lesbar.', 'error');
      return;
    }
    legendeEntwurf.push({
      id: `l${Date.now()}${legendeEntwurf.length}`,
      symbol: LEGENDE_SYMBOLE[legendeEntwurf.length % LEGENDE_SYMBOLE.length],
      color: LEGENDE_FARBEN[legendeEntwurf.length % LEGENDE_FARBEN.length].wert,
      label: '',
    });
    renderLegendeListe();
  });

  document.getElementById('setLegendeResetBtn')?.addEventListener('click', () => {
    legendeEntwurf = STANDARD_LEGENDE.map(e => ({ ...e }));
    renderLegendeListe();
  });

  document.getElementById('setLegendeSaveBtn')?.addEventListener('click', async () => {
    const btn = document.getElementById('setLegendeSaveBtn');
    const sauber = normalisiereLegende(legendeEntwurf).filter(e => e.label.trim());

    if (legendeEntwurf.length && !sauber.length) {
      deps.showToast('Bitte jedem Zeichen eine Bedeutung geben.', 'error');
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = '…'; }
    const { error } = await deps.supabase
      .from('profiles')
      .update({ fussbefund_legende: sauber })
      .eq('id', deps.ownerId());
    if (btn) { btn.disabled = false; btn.textContent = 'Speichern'; }

    if (error) {
      console.error('[fussbefund] Legende speichern:', error.message);
      deps.showToast('Fehler beim Speichern: ' + error.message, 'error');
      return;
    }

    // Die offene Karte sofort nachziehen, ohne bestehende Markierungen zu berühren.
    legende = sauber.length ? sauber : STANDARD_LEGENDE;
    aktiveLegendeId = legende[0]?.id || null;
    renderWerkzeugleiste();

    deps.showToast('Legende gespeichert ✓');
  });
}
