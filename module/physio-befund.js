/**
 * physio-befund.js — UI-Modul fuer den physiotherapeutischen Befund in der Patientenakte.
 *
 * Verwaltet Erstbefund, Zwischenbefund und Abschlussbefund (Listen-, Lese- und Formularmodus).
 * Schreibt Datensaetze nach `physio_befunde` und Messwerte nach `messreihen`.
 *
 * Der Rahmen (Liste, Fassungen, Ungespeichert-Wache, Speichern, Behandlerwahl) gilt für alle
 * Fachbereiche; je Bereich liefert ein Eintrag in VORLAGEN das Fachliche. Die Tabelle heisst
 * historisch „physio“, `fachbereich` trennt die Bereiche (ohne Kennzeichen = Physio).
 *
 * Touch-optimiert fuer Tablet (Touch-Ziele >= 44px, Chips statt Dropdowns).
 * Reines Vanilla JS, keine Fremdbibliotheken, Farbwahl ueber CSS-Variablen.
 */

'use strict';

import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import {
  FORM_VERSION,
  BEFUNDARTEN,
  REGIONEN,
  SEITEN,
  NRS_ZEITEN,
  CHARAKTER,
  INSPEKTION,
  PALPATION,
  ROM_BEWEGUNGEN,
  KRAFT_GRUPPEN,
  TESTS,
  ADL,
  ZIEL_VORSCHLAEGE,
  MASSNAHMEN,
  VERLAUF,
  ZIEL_ERREICHT,
} from './physio-befund-katalog.js';

import {
  neuerBefundZustand,
  validiere,
  baueDaten,
  baueMessreihenZeilen,
  leseMesswerte,
  uebernehmeVonVorbefund,
  standardVerordnungId,
} from './physio-befund-logik.js?v=20261213p2c';
import { alsBerlinDatum } from './berlin-datum.js';
import { anzeigeName } from './team-ansicht.js?v=20261209team1';
import { darfVerwerfen } from './verwerfen-schutz.js?v=20261229e13';
import { zeichneKoerperkarte } from './koerperkarte.js?v=20261209g1';
import { behandeltVonErmitteln, behandeltVonFeldHtml, behandeltVonLesen, behandeltVonFehlerText, BEHANDELT_VON_PFLICHT_TEXT } from './behandelt-von.js?v=20261209bl2';
import { fachbereichAusVerordnung } from './anamnese-formulare.js?v=20261229e4b';
import { ERGO_FORM_VERSION } from './ergo-befund-katalog.js?v=20261229e4b';
import {
  neuerErgoZustand, uebernehmeVonErgoVorbefund, validiereErgo, baueErgoDaten, wendeVerordnungAn,
} from './ergo-befund-logik.js?v=20261229e4b';
import { zeichneErgoFormular, ergoLeseHtml, ergoDruckHtml } from './ergo-befund-ansicht.js?v=20261229e4b';

/**
 * HTML-Escaping fuer sichere Textausgabe.
 */
export function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Schrittfunktion fuer den ROM-5-Grad-Stepper (oder beliebige Schritte).
 *
 * @param {number|string|null} aktuell Aktueller Wert
 * @param {number} delta Schrittweite (+5, -5)
 * @param {number} [min=0] Minimalwert
 * @param {number} [max=360] Maximalwert
 * @returns {number} Neuer berechneter Wert im Bereich [min, max]
 */
export function schrittWert(aktuell, delta, min = 0, max = 360) {
  const num = (aktuell === null || aktuell === undefined || aktuell === '' || Number.isNaN(Number(aktuell)))
    ? 0
    : Number(aktuell);
  const neu = num + delta;
  if (min !== undefined && min !== null && neu < min) return min;
  if (max !== undefined && max !== null && neu > max) return max;
  return neu;
}

/**
 * Ermittelt den naechsten Zustand im Dreifach-Schalter fuer klinische Tests.
 * Zyklus: nicht getestet ('nicht') -> positiv ('plus') -> negativ ('minus') -> 'nicht'.
 *
 * @param {string|null} wert Aktueller Wert ('plus', 'minus', 'nicht' oder null)
 * @returns {'plus'|'minus'|'nicht'}
 */
export function naechsterTestWert(wert) {
  if (wert === 'plus') return 'minus';
  if (wert === 'minus') return 'nicht';
  return 'plus';
}

/**
 * Formatiert eine Zeile der Befundliste fuer Anzeigezwecke.
 *
 * @param {object} befund Befundobjekt aus physio_befunde
 * @returns {{ artLabel: string, datumStr: string, regionenStr: string, nrsStr: string, text: string }}
 */
export function befundListenZeile(befund) {
  if (!befund || typeof befund !== 'object') {
    return { artLabel: 'Befund', datumStr: '—', regionenStr: '', nrsStr: '', text: 'Befund' };
  }

  const artObj = BEFUNDARTEN.find(b => b.id === befund.befundart);
  const artLabel = artObj ? artObj.label : (befund.befundart || 'Befund');

  let datumStr = '—';
  if (befund.befund_datum) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(befund.befund_datum));
    datumStr = m ? `${m[3]}.${m[2]}.${m[1]}` : String(befund.befund_datum);
  }

  let regionen = [];
  if (Array.isArray(befund.daten?.bericht?.regionen) && befund.daten.bericht.regionen.length > 0) {
    regionen = befund.daten.bericht.regionen;
  } else if (befund.daten?.regionen && typeof befund.daten.regionen === 'object') {
    regionen = Object.keys(befund.daten.regionen).map(k => {
      const rk = REGIONEN.find(r => r.id === k || r.label === k);
      return rk ? rk.label : k;
    });
  }
  const regionenStr = regionen.join(', ');

  let nrsStr = '';
  if (befund.kurzNrs !== undefined && befund.kurzNrs !== null && befund.kurzNrs !== '') {
    nrsStr = `NRS ${befund.kurzNrs}`;
  } else if (befund.nrs !== undefined && befund.nrs !== null && befund.nrs !== '') {
    nrsStr = `NRS ${befund.nrs}`;
  } else if (Array.isArray(befund.messungen) && befund.messungen.length > 0) {
    const vas = befund.messungen.find(m => m.typ === 'VAS');
    if (vas && vas.wert !== null && vas.wert !== undefined) {
      nrsStr = `NRS ${vas.wert}`;
    }
  }

  const teile = [artLabel, datumStr];
  if (regionenStr) teile.push(regionenStr);
  if (nrsStr) teile.push(nrsStr);
  const text = teile.join(' · ');

  return {
    artLabel,
    datumStr,
    regionenStr,
    nrsStr,
    text,
  };
}

/** Text der Rückfrage; stimmt auch, wenn nur die Messwerte noch fehlen. */
export const BEFUND_UNGESPEICHERT = 'Der Befund mit seinen Messwerten';

/**
 * Das gerade offene Formular (es gibt genau einen Befund-Reiter). B-16: Reiterwechsel, Esc und X
 * verwarfen es ohne Rückfrage.
 * @type {{ leadId: string, aktuellerLead: () => string|null, geaendert: () => boolean, host: HTMLElement, was: string }|null}
 */
let offenesFormular = null;

/** Für den Verwerfen-Schutz: `was` nennt, was im offenen Formular verloren ginge. */
export const BEFUND_WAECHTER = {
  geaendert: () => befundUngespeichert(),
  verwerfen: () => verwerfeBefund(),
  get was() { return offenesFormular?.was || BEFUND_UNGESPEICHERT; },
};

/** Steht in der geöffneten Akte ein Befund mit ungespeicherten Eingaben? */
export function befundUngespeichert() {
  const f = offenesFormular;
  return !!f && f.host.isConnected && f.aktuellerLead() === f.leadId && f.geaendert();
}

/** Nach „Verwerfen“: das Formular darf beim nächsten Öffnen nicht wieder dastehen. */
export function verwerfeBefund() {
  if (offenesFormular) offenesFormular.host.innerHTML = '';
  offenesFormular = null;
}

/** „VO 1.12.2026 · Krankengymnastik“ — dieselbe Schreibweise im Formular und in der Leseansicht. */
export function verordnungText(v) {
  const datum = v?.ausstellungsdatum ? new Date(v.ausstellungsdatum).toLocaleDateString('de-DE') : '';
  return `${datum ? `VO ${datum} · ` : ''}${v?.heilmittel || v?.diagnosegruppe || 'Verordnung'}`;
}

/** Merkt sich die letzte leadId modulweit zur Erkennung von Patientenwechseln. */
let letzteLeadId = null;
/** Zuletzt angezeigte Vorlage je Patient: nach dem Speichern bleibt man im selben Bereich. */
let bereichsWahl = { leadId: null, bereich: null };

const sektorVon = (deps) => (typeof deps?.getSektor === 'function' ? deps.getSektor() : '') || '';

/** Vorlage zu einer Verordnung bzw. zur Praxis. Ohne eigene Vorlage (Logo, Podo): Physio. */
export function befundBereich(rx, sektor) {
  const bereich = fachbereichAusVerordnung(rx, sektor);
  return Object.hasOwn(VORLAGEN, bereich) ? bereich : 'physio';
}

/**
 * Jedem Befund die Ansicht zuordnen. Ein Befund mit Physio-Vorlage an einer Ergo-Verordnung (oder
 * ohne Verordnung in der Ergo-Praxis) stammt von vor der Umstellung: er bleibt in der Ergo-Ansicht
 * lesbar, als `alt` gekennzeichnet.
 */
export function ordneBefunde(befunde, verordnungen, sektor) {
  return (befunde || []).map((b) => {
    const eigen = b.fachbereich || 'physio';
    if (eigen !== 'physio') return { ...b, ansicht: eigen, alt: false };
    const rx = (verordnungen || []).find((v) => v.id === b.prescription_id);
    const ansicht = befundBereich(rx, sektor);
    return { ...b, ansicht, alt: ansicht !== 'physio' };
  });
}

/** Befunde, Kurz-NRS und Verordnungen eines Patienten. Fehler werden geworfen. */
export async function ladeBefundStand(supabase, { ownerId, leadId }) {
  const { data: befunde, error } = await supabase
    .from('physio_befunde')
    .select('id, owner_id, business_id, lead_id, prescription_id, fachbereich, eintrag_id, version, ist_aktuell, befundart, befund_datum, therapeut_id, daten, form_version, created_by, created_at')
    .eq('owner_id', ownerId)
    .eq('lead_id', leadId)
    .eq('ist_aktuell', true)
    .order('befund_datum', { ascending: false });
  if (error) throw error;

  const { data: verordnungen, error: rxError } = await supabase
    .from('prescriptions')
    .select('id, therapie_bereich, status, created_at')
    .eq('owner_id', ownerId)
    .eq('patient_id', leadId)
    .order('created_at', { ascending: false });
  if (rxError) throw rxError;

  // Messwerte (VAS fuer Kurz-NRS) laden
  const befundIds = (befunde || []).map(b => b.id);
  const vasMap = {};
  if (befundIds.length > 0) {
    const { data: messRows, error: messFehler } = await supabase
      .from('messreihen')
      .select('befund_id, wert, koerperteil, typ')
      .eq('owner_id', ownerId)
      .eq('lead_id', leadId)
      .in('befund_id', befundIds)
      .is('storniert_am', null)   // stornierte Messungen zählen nicht (0166)
      .eq('typ', 'VAS');
    if (messFehler) throw messFehler;
    for (const r of messRows || []) (vasMap[r.befund_id] ||= []).push(r);
  }

  return {
    verordnungen: verordnungen || [],
    befunde: (befunde || []).map(b => {
      const messungen = vasMap[b.id] || [];
      const vasRow = messungen.find(m => m.typ === 'VAS');
      return { ...b, messungen, kurzNrs: vasRow ? vasRow.wert : null };
    }),
  };
}

/**
 * Verdrahtet den Befund-Reiter in der Patientenakte.
 *
 * @param {object} deps Abhaengigkeiten
 * @param {object} deps.supabase Supabase-Client
 * @param {Function|string} deps.getOwnerId Mandanten-ID
 * @param {Function|string} deps.getLeadId Patienten-ID
 * @param {Function|string} deps.userId Aktueller Benutzer
 * @param {Function} deps.showToast Toast-Benachrichtigung
 * @param {Function} [deps.getBusinessId] Business-ID
 * @param {Function} [deps.getTherapeutName] Name des Therapeuten
 * @param {Function} [deps.istBehandler] ist_behandler des angemeldeten Kontos (O-33)
 * @param {Function} [deps.behandlerListe] Team der Praxis (O-33)
 * @param {Function} [deps.frage] Rückfrage-Dialog (`showConfirmModal`)
 * @param {Document} [doc=document] DOM-Wurzel
 */
export function verdrahtePhysioBefund(deps, doc = document) {
  const tab = doc.querySelector('.pd-tab[data-tab="befund"]');
  if (!tab) return;
  if (tab.dataset.pdBefundWacht) return;
  tab.dataset.pdBefundWacht = '1';

  async function ladeUndZeichne() {
    const host = doc.getElementById('pdBefundHost');
    if (!host) return;

    const leadId = typeof deps?.getLeadId === 'function' ? deps.getLeadId() : deps?.getLeadId;
    const ownerId = typeof deps?.getOwnerId === 'function' ? deps.getOwnerId() : deps?.getOwnerId;
    if (!leadId || !ownerId) {
      host.innerHTML = '<div class="pd-empty" style="padding:24px;text-align:center;color:var(--text-muted);">Kein Patient ausgewählt.</div>';
      letzteLeadId = null;
      return;
    }

    // Zurück auf dem Reiter: ein angefangener Befund bleibt stehen, statt neu gezeichnet zu werden.
    if (befundUngespeichert() && offenesFormular?.leadId === leadId) return;

    // Bei Lead-Wechsel Host leeren und neu laden
    if (letzteLeadId !== leadId) {
      letzteLeadId = leadId;
      host.innerHTML = '';
    }

    await zeigeUebersicht(host, deps, { ownerId, leadId });
  }

  tab.addEventListener('click', () => {
    ladeUndZeichne();
  });
}

/**
 * Laedt alle aktuellen Befunde des Patienten und rendert die Listenansicht.
 */
async function zeigeUebersicht(host, deps, { ownerId, leadId }) {
  offenesFormular = null;
  host.innerHTML = `
    <div style="padding:24px;text-align:center;color:var(--text-muted);font-size:14px;">
      <div class="spinner-sm" style="display:inline-block;vertical-align:middle;margin-right:8px;"></div>
      Befunde werden geladen...
    </div>
  `;

  try {
    const stand = await ladeBefundStand(deps.supabase, { ownerId, leadId });
    const sektor = sektorVon(deps);
    const alle = ordneBefunde(stand.befunde, stand.verordnungen, sektor);
    const offene = stand.verordnungen.filter(v => v.status !== 'cancelled');
    const bereiche = [...new Set([...offene.map(v => befundBereich(v, sektor)), ...alle.map(b => b.ansicht)])];
    if (!bereiche.length) bereiche.push(befundBereich(null, sektor));

    // Vorauswahl: zuletzt gezeigt, sonst die laufende Verordnung, sonst der jüngste Befund.
    const laufend = stand.verordnungen.find(v => v.id === standardVerordnungId(stand.verordnungen));
    const wunsch = bereichsWahl.leadId === leadId ? bereichsWahl.bereich : null;
    const bereich = [wunsch, laufend && befundBereich(laufend, sektor), alle[0]?.ansicht, bereiche[0]]
      .find(x => x && bereiche.includes(x) && Object.hasOwn(VORLAGEN, x)) || befundBereich(null, sektor);
    bereichsWahl = { leadId, bereich };

    renderListenAnsicht(host, deps, {
      ownerId, leadId, bereich, bereiche: bereiche.filter(x => Object.hasOwn(VORLAGEN, x)),
      befunde: alle.filter(b => b.ansicht === bereich),
    });
  } catch (err) {
    host.innerHTML = `
      <div style="padding:20px;color:var(--danger);background:var(--danger-dim);border:1px solid var(--danger);border-radius:8px;">
        Fehler beim Laden der Befunde: ${escapeHtml(err?.message || err)}
      </div>
    `;
  }
}

/**
 * Rendert die Listenansicht (mit Knoepfen fuer Neu/Zwischen/Abschluss).
 */
function renderListenAnsicht(host, deps, { ownerId, leadId, befunde, bereich, bereiche }) {
  const vorlage = VORLAGEN[bereich];
  // Alte Befunde sind lesbar, aber nie Grundlage für Zwischen- oder Abschlussbefund.
  const eigene = befunde.filter(b => !b.alt);
  const hatBefunde = eigene.length > 0;
  const hatErst = eigene.some(b => b.befundart === 'erst');
  const juengster = hatBefunde ? eigene[0] : null;
  const start = (befundart, vorBefund) => starteFormular(host, deps, { ownerId, leadId, bereich, befundart, vorBefund });

  host.innerHTML = `
    ${bereiche.length > 1 ? `
      <div role="group" aria-label="Befundvorlage" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
        ${bereiche.map(x => `<button type="button" class="btn ${x === bereich ? 'btn-primary' : 'btn-secondary'}" data-bereich="${x}" aria-pressed="${x === bereich}" style="min-height:44px;padding:0 16px;">${VORLAGEN[x].label}</button>`).join('')}
      </div>
    ` : ''}
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:18px;">
      <div>
        <h3 style="margin:0;font-size:17px;font-weight:600;color:var(--text-main);">${vorlage.titel}</h3>
        <p style="margin:2px 0 0;font-size:13px;color:var(--text-muted);">${vorlage.unterzeile}</p>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        ${!hatErst ? `
          <button type="button" class="btn btn-primary" id="btnNeuerErstbefund" style="min-height:44px;padding:0 18px;font-weight:600;">
            + Erstbefund erfassen
          </button>
        ` : ''}
        ${hatBefunde ? `
          <button type="button" class="btn btn-primary" id="btnNeuerZwischenbefund" style="min-height:44px;padding:0 16px;font-weight:500;">
            + Zwischenbefund
          </button>
          <button type="button" class="btn btn-secondary" id="btnNeuerAbschlussbefund" style="min-height:44px;padding:0 16px;font-weight:500;">
            + Abschlussbefund
          </button>
        ` : ''}
      </div>
    </div>
    <div id="pdBefundListeContainer"></div>
  `;

  for (const knopf of host.querySelectorAll('[data-bereich]')) {
    knopf.addEventListener('click', () => {
      bereichsWahl = { leadId, bereich: knopf.dataset.bereich };
      zeigeUebersicht(host, deps, { ownerId, leadId });
    });
  }
  host.querySelector('#btnNeuerErstbefund')?.addEventListener('click', () => start('erst', null));
  host.querySelector('#btnNeuerZwischenbefund')?.addEventListener('click', () => start('zwischen', juengster));
  host.querySelector('#btnNeuerAbschlussbefund')?.addEventListener('click', () => start('abschluss', juengster));

  const container = host.querySelector('#pdBefundListeContainer');

  if (!befunde.length) {
    container.innerHTML = `
      <div style="border:1px dashed var(--border);border-radius:12px;padding:36px 20px;text-align:center;background:var(--bg-card-solid);color:var(--text-muted);">
        <p style="margin:0 0 16px 0;font-size:15px;color:var(--text-main);font-weight:500;">
          Noch kein Befund für diesen Patienten erfasst.
        </p>
        <p style="margin:0 0 20px 0;font-size:13px;color:var(--text-muted);">
          ${vorlage.leerText}
        </p>
        <button type="button" class="btn btn-primary" id="btnErstEmpty" style="min-height:44px;padding:0 24px;font-weight:600;">
          Erstbefund erfassen
        </button>
      </div>
    `;
    container.querySelector('#btnErstEmpty')?.addEventListener('click', () => start('erst', null));
    return;
  }

  // Liste der vorhandenen Befunde
  container.innerHTML = '';
  for (const b of befunde) {
    const info = b.alt
      ? { ...befundListenZeile(b), zusatz: 'alter Befund (Physio-Vorlage)' }
      : vorlage.listenZeile(b);
    const card = document.createElement('div');
    card.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 18px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);margin-bottom:10px;cursor:pointer;transition:border-color 0.15s ease;';

    const artBadgeStyle = b.befundart === 'erst'
      ? 'background:var(--primary-dim);color:var(--primary);border:1px solid var(--primary);'
      : 'background:var(--bg-input);color:var(--text-main);border:1px solid var(--border);';

    card.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;min-width:0;flex:1;">
        <span style="display:inline-block;padding:3px 10px;border-radius:14px;font-size:12px;font-weight:600;${artBadgeStyle}">
          ${escapeHtml(info.artLabel)}
        </span>
        <span style="font-weight:600;font-size:14px;color:var(--text-main);white-space:nowrap;">
          ${escapeHtml(info.datumStr)}
        </span>
        ${info.regionenStr ? `
          <span style="color:var(--text-muted);font-size:13px;">
            Regionen: <strong style="color:var(--text-main);font-weight:500;">${escapeHtml(info.regionenStr)}</strong>
          </span>
        ` : ''}
        ${info.zusatz ? `
          <span style="color:var(--text-muted);font-size:13px;overflow-wrap:anywhere;">${escapeHtml(info.zusatz)}</span>
        ` : ''}
        ${info.nrsStr ? `
          <span style="display:inline-block;padding:2px 8px;border-radius:6px;font-size:12px;font-weight:600;background:var(--bg-input);color:var(--text-main);border:1px solid var(--border);">
            ${escapeHtml(info.nrsStr)}
          </span>
        ` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <button type="button" class="btn btn-secondary btn-sm" style="min-height:44px;padding:0 14px;pointer-events:none;">
          Details ansehen
        </button>
      </div>
    `;

    card.addEventListener('click', () => {
      (b.alt ? zeigeLesemodus : vorlage.lesemodus)(host, deps, { ownerId, leadId, bereich, befund: b, juengsterId: juengster ? juengster.id : null });
    });

    container.appendChild(card);
  }
}

/**
 * Rendert die Detail-/Zusammenfassungsansicht eines Befunds (Lesemodus).
 */
async function zeigeLesemodus(host, deps, { ownerId, leadId, bereich, befund, juengsterId }) {
  host.innerHTML = `
    <div style="padding:20px;text-align:center;color:var(--text-muted);font-size:14px;">
      <div class="spinner-sm" style="display:inline-block;vertical-align:middle;margin-right:8px;"></div>
      Befunddetails werden geladen...
    </div>
  `;

  let messungen = [], messFehler = false;
  try {
    const { data: mRows, error } = await deps.supabase
      .from('messreihen')
      .select('id, typ, koerperteil, wert, einheit, seite, notiz, gemessen_am')
      .eq('owner_id', ownerId)
      .eq('lead_id', leadId)
      .eq('befund_id', befund.id)
      .is('storniert_am', null)   // stornierte Messungen ausblenden (0166)
      .order('gemessen_am', { ascending: true });
    if (error) throw error;
    messungen = mRows || [];
  } catch (e) { console.error('[physio-befund] Messwerte laden', e); messFehler = true; }

  const verordnung = await ladeVerordnung(deps, ownerId, befund.prescription_id);

  const info = befundListenZeile(befund);
  const daten = befund.daten || {};
  const bericht = daten.bericht || {};

  host.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
      <button type="button" class="btn btn-secondary" id="btnZurueckZurListe" style="min-height:44px;padding:0 16px;">
        &larr; Zurück zur Übersicht
      </button>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        ${befund.id === juengsterId ? `
          <button type="button" class="btn btn-primary" id="btnLeseZwischen" style="min-height:44px;padding:0 16px;">
            + Zwischenbefund aus diesem
          </button>
          <button type="button" class="btn btn-secondary" id="btnLeseAbschluss" style="min-height:44px;padding:0 16px;">
            + Abschlussbefund aus diesem
          </button>
        ` : ''}
      </div>
    </div>

    ${befund.alt ? '<p role="note" style="margin:0 0 12px;padding:10px 14px;border:1px solid var(--border);border-radius:8px;background:var(--bg-input);color:var(--text-main);font-size:13px;">alter Befund (Physio-Vorlage)</p>' : ''}

    <!-- Stammdaten Karte -->
    <div style="border:1px solid var(--border);border-radius:8px;padding:16px;background:var(--bg-card-solid);margin-bottom:12px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
        <h4 style="margin:0;font-size:16px;font-weight:600;color:var(--text-main);">
          ${escapeHtml(info.artLabel)} · ${escapeHtml(info.datumStr)}
        </h4>
        <span style="font-size:13px;color:var(--text-muted);">
          Version ${escapeHtml(befund.version || 1)}
        </span>
      </div>
      <div style="font-size:13px;color:var(--text-muted);display:flex;flex-wrap:wrap;gap:16px;">
        <span>Regionen: <strong style="color:var(--text-main);">${escapeHtml(info.regionenStr || 'Keine')}</strong></span>
        ${befund.prescription_id ? `<span>Verordnung: <strong style="color:var(--text-main);">${escapeHtml(verordnung ? verordnungText(verordnung) : 'verknüpft')}</strong></span>` : '<span>Keine Verordnung verknüpft</span>'}
      </div>
    </div>

    <!-- Regionen & Messungen -->
    <div style="border:1px solid var(--border);border-radius:8px;padding:16px;background:var(--bg-card-solid);margin-bottom:12px;">
      <h5 style="margin:0 0 12px 0;font-size:14px;font-weight:600;color:var(--text-main);">Messwerte & Befunde je Region</h5>
      <div id="pdLeseRegionenHost"></div>
    </div>

    <!-- Inspektion & Palpation -->
    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(280px, 1fr));gap:12px;margin-bottom:12px;">
      <div style="border:1px solid var(--border);border-radius:8px;padding:14px;background:var(--bg-card-solid);">
        <strong style="font-size:13px;color:var(--text-main);display:block;margin-bottom:6px;">Inspektion</strong>
        <div style="font-size:13px;color:var(--text-main);">
          ${(bericht.inspektion && bericht.inspektion.length > 0) ? escapeHtml(bericht.inspektion.join(', ')) : '<span style="color:var(--text-muted);">Keine Auffälligkeiten</span>'}
        </div>
        ${daten.inspektion?.text ? `<div style="margin-top:6px;font-size:13px;color:var(--text-muted);">${escapeHtml(daten.inspektion.text)}</div>` : ''}
      </div>
      <div style="border:1px solid var(--border);border-radius:8px;padding:14px;background:var(--bg-card-solid);">
        <strong style="font-size:13px;color:var(--text-main);display:block;margin-bottom:6px;">Palpation</strong>
        <div style="font-size:13px;color:var(--text-main);">
          ${(bericht.palpation && bericht.palpation.length > 0) ? escapeHtml(bericht.palpation.join(', ')) : '<span style="color:var(--text-muted);">Keine Auffälligkeiten</span>'}
        </div>
        ${daten.palpation?.text ? `<div style="margin-top:6px;font-size:13px;color:var(--text-muted);">${escapeHtml(daten.palpation.text)}</div>` : ''}
      </div>
    </div>

    <!-- ADL & Funktion -->
    <div style="border:1px solid var(--border);border-radius:8px;padding:14px;background:var(--bg-card-solid);margin-bottom:12px;">
      <strong style="font-size:13px;color:var(--text-main);display:block;margin-bottom:6px;">Alltagsaktivitäten (ADL) & Funktion</strong>
      <div style="font-size:13px;color:var(--text-main);margin-bottom:6px;">
        ${(bericht.adl && bericht.adl.length > 0) ? escapeHtml(bericht.adl.join(', ')) : '<span style="color:var(--text-muted);">Keine Einschränkungen gewählt</span>'}
      </div>
      <div style="font-size:13px;color:var(--text-muted);display:flex;gap:16px;">
        ${daten.adl?.gehstrecke_m != null ? `<span>Gehstrecke: <strong style="color:var(--text-main);">${escapeHtml(daten.adl.gehstrecke_m)} m</strong></span>` : ''}
        ${daten.adl?.sitzdauer_min != null ? `<span>Sitzdauer: <strong style="color:var(--text-main);">${escapeHtml(daten.adl.sitzdauer_min)} min</strong></span>` : ''}
      </div>
    </div>

    <!-- Behandlungsziele -->
    <div style="border:1px solid var(--border);border-radius:8px;padding:14px;background:var(--bg-card-solid);margin-bottom:12px;">
      <strong style="font-size:13px;color:var(--text-main);display:block;margin-bottom:8px;">Behandlungsziele</strong>
      ${Array.isArray(daten.ziele) && daten.ziele.some(z => z.text) ? `
        <ol style="margin:0;padding-left:18px;font-size:13px;color:var(--text-main);">
          ${daten.ziele.filter(z => z.text).map(z => `
            <li style="margin-bottom:4px;">
              ${escapeHtml(z.text)}
              ${z.erreicht ? ` <span style="font-size:12px;color:var(--text-muted);font-weight:600;">(${escapeHtml(z.erreicht)})</span>` : ''}
            </li>
          `).join('')}
        </ol>
      ` : '<div style="font-size:13px;color:var(--text-muted);">Keine Ziele hinterlegt.</div>'}
    </div>

    <!-- Therapieplan -->
    <div style="border:1px solid var(--border);border-radius:8px;padding:14px;background:var(--bg-card-solid);margin-bottom:12px;">
      <strong style="font-size:13px;color:var(--text-main);display:block;margin-bottom:6px;">Therapieplan & Hausaufgaben</strong>
      <div style="font-size:13px;color:var(--text-main);margin-bottom:6px;">
        ${(bericht.massnahmen && bericht.massnahmen.length > 0) ? escapeHtml(bericht.massnahmen.join(', ')) : '<span style="color:var(--text-muted);">Keine Maßnahmen gewählt</span>'}
      </div>
      ${daten.therapieplan?.hausaufgaben ? `
        <div style="font-size:13px;color:var(--text-muted);">
          Hausaufgaben: <span style="color:var(--text-main);">${escapeHtml(daten.therapieplan.hausaufgaben)}</span>
        </div>
      ` : ''}
    </div>

    ${(daten.verlauf || daten.empfehlung?.folge_vo) ? `
      <div style="border:1px solid var(--border);border-radius:8px;padding:14px;background:var(--bg-card-solid);margin-bottom:12px;">
        <strong style="font-size:13px;color:var(--text-main);display:block;margin-bottom:6px;">Verlauf & Empfehlung</strong>
        <div style="font-size:13px;color:var(--text-main);display:flex;gap:16px;flex-wrap:wrap;">
          ${daten.verlauf ? `<span>Verlauf: <strong style="color:var(--text-main);">${escapeHtml(daten.verlauf)}</strong></span>` : ''}
          ${daten.empfehlung?.folge_vo ? `<span>Folge-VO: <strong style="color:var(--text-main);">${escapeHtml(daten.empfehlung.folge_vo)}</strong></span>` : ''}
          ${daten.empfehlung?.eigentraining ? `<span>Eigentraining: <strong style="color:var(--text-main);">ja</strong></span>` : ''}
        </div>
      </div>
    ` : ''}

    ${daten.notiz ? `
      <div style="border:1px solid var(--border);border-radius:8px;padding:14px;background:var(--bg-card-solid);margin-bottom:12px;">
        <strong style="font-size:13px;color:var(--text-main);display:block;margin-bottom:4px;">Zusätzliche Notiz</strong>
        <div style="font-size:13px;color:var(--text-main);white-space:pre-wrap;">${escapeHtml(daten.notiz)}</div>
      </div>
    ` : ''}
  `;

  // Regionen-Messwerte rendern
  const regHost = host.querySelector('#pdLeseRegionenHost');
  const regKeys = Object.keys(daten.regionen || {});
  if (messFehler) regHost.insertAdjacentHTML('beforebegin', fehlerHtml('Die Messwerte konnten nicht geladen werden. Die Übersicht ist unvollständig.'));
  regHost.parentElement?.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => zeigeLesemodus(host, deps, { ownerId, leadId, befund, juengsterId }));
  if (regKeys.length === 0) {
    regHost.innerHTML = '<div style="font-size:13px;color:var(--text-muted);">Keine Regionen im Befund erfasst.</div>';
  } else {
    regHost.innerHTML = '';
    for (const rKey of regKeys) {
      const rVal = daten.regionen[rKey];
      const rKat = REGIONEN.find(r => r.id === rKey || r.label === rKey) || { label: rKey };
      const regBox = document.createElement('div');
      regBox.style.cssText = 'padding:10px 12px;border:1px solid var(--border);border-radius:6px;background:var(--bg-input);margin-bottom:8px;font-size:13px;';

      const passendeMess = messungen.filter(m => m.koerperteil && (m.koerperteil === rKat.label || m.koerperteil.startsWith(rKat.label + ' · ')));
      const nrsRows = passendeMess.filter(m => m.typ === 'VAS');
      const romRows = passendeMess.filter(m => m.typ === 'ROM');
      const kraftRows = passendeMess.filter(m => m.typ === 'kraft');

      const testItems = [];
      for (const [tId, tVal] of Object.entries(rVal?.tests || {})) {
        if (typeof tVal === 'object') {
          for (const [s, v] of Object.entries(tVal)) {
            if (v && v !== 'nicht') testItems.push(`${escapeHtml(tId)} (${escapeHtml(s)}): ${escapeHtml(v)}`);
          }
        } else if (tVal && tVal !== 'nicht') {
          testItems.push(`${escapeHtml(tId)}: ${escapeHtml(tVal)}`);
        }
      }

      regBox.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <strong style="font-size:14px;color:var(--text-main);">${escapeHtml(rKat.label)}</strong>
          ${rVal?.seite ? `<span style="font-size:12px;color:var(--text-muted);">${escapeHtml(rVal.seite)}</span>` : ''}
        </div>
        ${rVal?.charakter && rVal.charakter.length > 0 ? `
          <div style="margin-bottom:4px;color:var(--text-muted);font-size:12px;">Charakter: ${escapeHtml(rVal.charakter.join(', '))}</div>
        ` : ''}
        ${nrsRows.length > 0 ? `
          <div style="margin-bottom:4px;">
            <span style="font-weight:600;">NRS:</span> ${nrsRows.map(n => `${escapeHtml(n.koerperteil.replace(rKat.label, '').replace(' · ', '') || 'aktuell')}: ${escapeHtml(n.wert)}`).join(', ')}
          </div>
        ` : ''}
        ${romRows.length > 0 ? `
          <div style="margin-bottom:4px;">
            <span style="font-weight:600;">ROM:</span> ${romRows.map(r => `${escapeHtml(r.koerperteil.replace(rKat.label + ' · ', ''))} ${r.seite ? '(' + escapeHtml(r.seite) + ')' : ''}: ${escapeHtml(r.wert)}°${r.notiz ? ' (' + escapeHtml(r.notiz) + ')' : ''}`).join(', ')}
          </div>
        ` : ''}
        ${kraftRows.length > 0 ? `
          <div style="margin-bottom:4px;">
            <span style="font-weight:600;">Kraft (MFT):</span> ${kraftRows.map(k => `${escapeHtml(k.koerperteil.replace(rKat.label + ' · ', ''))} ${k.seite ? '(' + escapeHtml(k.seite) + ')' : ''}: ${escapeHtml(k.wert)}/5`).join(', ')}
          </div>
        ` : ''}
        ${testItems.length > 0 ? `
          <div>
            <span style="font-weight:600;">Tests:</span> ${testItems.join(', ')}
          </div>
        ` : ''}
      `;
      regHost.appendChild(regBox);
    }
  }

  // Listener
  host.querySelector('#btnZurueckZurListe').addEventListener('click', () => {
    zeigeUebersicht(host, deps, { ownerId, leadId });
  });

  const btnZw = host.querySelector('#btnLeseZwischen');
  if (btnZw) {
    btnZw.addEventListener('click', () => {
      starteFormular(host, deps, { ownerId, leadId, bereich, befundart: 'zwischen', vorBefund: befund });
    });
  }

  const btnAb = host.querySelector('#btnLeseAbschluss');
  if (btnAb) {
    btnAb.addEventListener('click', () => {
      starteFormular(host, deps, { ownerId, leadId, bereich, befundart: 'abschluss', vorBefund: befund });
    });
  }
}

/** M-33: Datum und Heilmittel statt der technischen Kennung. */
async function ladeVerordnung(deps, ownerId, id) {
  if (!id) return null;
  try {
    const { data } = await deps.supabase.from('prescriptions')
      .select('id, ausstellungsdatum, heilmittel, diagnosegruppe')
      .eq('owner_id', ownerId).eq('id', id).maybeSingle();
    return data || null;
  } catch (_) { return null; }
}

/** Gespeicherter Ergo-Befund, mit Druck. */
async function zeigeErgoLesemodus(host, deps, { ownerId, leadId, bereich, befund, juengsterId }) {
  const verordnung = await ladeVerordnung(deps, ownerId, befund.prescription_id);
  const info = VORLAGEN.ergo.listenZeile(befund);
  const rxText = !befund.prescription_id ? 'Keine Verordnung verknüpft'
    : `Verordnung: ${verordnung ? verordnungText(verordnung) : 'verknüpft'}`;
  host.innerHTML = `
    <div class="ergo-bf-kopf">
      <button type="button" class="btn btn-secondary ergo-bf-knopf" id="btnZurueckZurListe">&larr; Zurück zur Übersicht</button>
      <div class="ergo-bf-aktionen">
        <button type="button" class="btn btn-secondary ergo-bf-knopf" id="btnBefundDrucken">Drucken</button>
        ${befund.id === juengsterId ? `
          <button type="button" class="btn btn-primary ergo-bf-knopf" id="btnLeseZwischen">+ Zwischenbefund aus diesem</button>
          <button type="button" class="btn btn-secondary ergo-bf-knopf" id="btnLeseAbschluss">+ Abschlussbefund aus diesem</button>
        ` : ''}
      </div>
    </div>
    <div class="pd-befund-karte ergo-bf-karte">
      <h4>${escapeHtml(info.artLabel)} · ${escapeHtml(info.datumStr)}</h4>
      <p class="ergo-bf-hinweis">${escapeHtml(rxText)} · Version ${escapeHtml(befund.version || 1)}</p>
      ${ergoLeseHtml(befund.daten)}
    </div>
  `;
  host.querySelector('#btnZurueckZurListe').addEventListener('click', () => zeigeUebersicht(host, deps, { ownerId, leadId }));
  host.querySelector('#btnBefundDrucken').addEventListener('click', () => druckeErgoBefund(host, deps, {
    ownerId, leadId, befund, titel: `Ergotherapeutischer Befund · ${info.artLabel} vom ${info.datumStr}`, rxText,
  }));
  for (const [id, befundart] of [['#btnLeseZwischen', 'zwischen'], ['#btnLeseAbschluss', 'abschluss']]) {
    host.querySelector(id)?.addEventListener('click', () => starteFormular(host, deps, { ownerId, leadId, bereich, befundart, vorBefund: befund }));
  }
}

async function druckeErgoBefund(host, deps, { ownerId, leadId, befund, titel, rxText }) {
  // Fenster sofort öffnen: nach dem Warten auf die Datenbank blockiert es der Browser.
  const fenster = host.ownerDocument.defaultView?.open('', '_blank');
  if (!fenster) { deps.showToast('Das Druckfenster wurde blockiert.', 'error'); return; }
  const [{ data: lead, error }, wer] = await Promise.all([
    deps.supabase.from('leads').select('first_name, last_name, geburtsdatum')
      .eq('owner_id', ownerId).eq('id', leadId).maybeSingle(),
    // Aus der Datenbank, nicht aus der Teamliste: dort fehlen Ausgeschiedene.
    befund.therapeut_id
      ? deps.supabase.from('profiles').select('role, owner_first_name, owner_last_name, business_name')
        .or(`id.eq.${ownerId},owner_id.eq.${ownerId}`).eq('id', befund.therapeut_id).maybeSingle()
      : { data: null, error: null },
  ]);
  if (error || wer.error || !lead) {
    fenster.close();
    deps.showToast('Der Druck konnte nicht vorbereitet werden.', 'error');
    return;
  }
  const geboren = lead.geburtsdatum ? `geb. ${new Date(lead.geburtsdatum).toLocaleDateString('de-DE')}` : '';
  const behandler = wer.data ? anzeigeName(wer.data) : '';
  fenster.document.write(ergoDruckHtml({
    daten: befund.daten, titel,
    praxis: deps.getPraxis?.() || {},
    befundDatum: befund.befund_datum,
    behandler: behandler === '—' || behandler.includes('@') ? '' : behandler,
    gedrucktAm: alsBerlinDatum(new Date()),
    patient: [`${lead.first_name || ''} ${lead.last_name || ''}`.trim(), geboren].filter(Boolean).join(', '),
    kopf: [rxText],
  }));
  fenster.document.close();
  fenster.focus();
  fenster.print();
}

/**
 * Initialisiert den Formularzustand und startet die Formularansicht.
 */
async function starteFormular(host, deps, { ownerId, leadId, bereich, befundart, vorBefund }) {
  const vorlage = VORLAGEN[bereich];
  bereichsWahl = { leadId, bereich };
  host.innerHTML = `
    <div style="padding:24px;text-align:center;color:var(--text-muted);font-size:14px;">
      <div class="spinner-sm" style="display:inline-block;vertical-align:middle;margin-right:8px;"></div>
      Befundformular wird vorbereitet...
    </div>
  `;

  const uid = typeof deps.userId === 'function' ? deps.userId() : deps.userId;
  const todayStr = alsBerlinDatum(new Date());

  // Verordnungen des Patienten laden, nur die des gewählten Bereichs
  let verordnungen = [];
  try {
    const { data: rxData, error } = await deps.supabase
      .from('prescriptions')
      .select('id, rezept_typ, therapie_bereich, status, icd10, diagnosegruppe, heilmittel, frequenz, ausstellungsdatum, created_at')
      .eq('owner_id', ownerId)
      .eq('patient_id', leadId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    verordnungen = (rxData || []).filter(v => befundBereich(v, sektorVon(deps)) === bereich);
  } catch (e) {
    console.error('[physio-befund] Verordnungen laden', e);
    deps.showToast?.('Die Verordnungen konnten nicht geladen werden. Bitte das Formular neu öffnen, bevor Sie speichern.', 'error');
  }

  // Standard-Verordnung: falls vorBefund vorhanden dessen prescription_id, sonst juengste laufende
  let selectedRxId = vorBefund?.prescription_id || null;
  if (!selectedRxId) selectedRxId = standardVerordnungId(verordnungen);

  const state = await vorlage.startZustand(deps, {
    ownerId, leadId, befundart, datum: todayStr, therapeutId: uid || null, vorBefund,
    verordnung: verordnungen.find(v => v.id === selectedRxId) || null,
  });

  renderFormular(host, deps, { ownerId, leadId, bereich, state, verordnungen, selectedRxId, vorBefund });
}

/** Physio: neuer Zustand oder Übernahme samt Messwerten des Vorbefunds. */
async function physioStartZustand(deps, { ownerId, leadId, befundart, datum, therapeutId, vorBefund }) {
  if (vorBefund && (befundart === 'zwischen' || befundart === 'abschluss')) {
    let vorMessungen = [];
    try {
      const { data: mRows, error } = await deps.supabase
        .from('messreihen')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('lead_id', leadId)
        .eq('befund_id', vorBefund.id)
        .is('storniert_am', null);   // stornierte Messungen nicht vergleichen (0166)
      if (error) throw error;
      vorMessungen = mRows || [];
    } catch (e) {
      console.error('[physio-befund] Vormesswerte laden', e);
      deps.showToast?.('Die Messwerte des letzten Befunds konnten nicht geladen werden. Der Vergleich fehlt in diesem Formular.', 'error');
    }

    return uebernehmeVonVorbefund({
      befundart, datum, therapeutId,
      vorDaten: vorBefund.daten || {},
      vorMessungen,
    });
  }
  const state = neuerBefundZustand({ befundart: 'erst', datum, therapeutId });
  state.vorher = {};
  return state;
}

/** Abschnitte 2–8 der Physio-Vorlage. */
function physioAbschnitte(state) {
  return `
      <!-- 2. Regionen-Auswahl -->
      <div class="pd-befund-karte" style="padding:16px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);">
        <div style="margin-bottom:10px;">
          <h4 style="margin:0 0 4px 0;font-size:15px;font-weight:600;color:var(--text-main);">2. Regionen & Befund (Mehrfachauswahl)</h4>
          <span style="font-size:12px;color:var(--text-muted);">Wählen Sie mindestens eine betroffene Region für Schmerz, ROM und Kraft.</span>
        </div>
        <div id="pdKoerperkarteHost" style="margin-bottom:12px;"></div>
        <div id="pdRegionenChipsHost" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;"></div>
        <div id="pdRegionenKartenHost" style="display:flex;flex-direction:column;gap:12px;"></div>
      </div>

      <!-- 3. Inspektion & Palpation -->
      <div class="pd-befund-karte" style="padding:16px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);">
        <h4 style="margin:0 0 12px 0;font-size:15px;font-weight:600;color:var(--text-main);">3. Inspektion & Palpation</h4>
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(280px, 1fr));gap:14px;">
          <div>
            <label style="display:block;font-size:13px;font-weight:600;color:var(--text-main);margin-bottom:6px;">Inspektion (Sichtbefund)</label>
            <div id="pdInspChipsHost" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;"></div>
            <input type="text" id="pdInspText" class="form-input" placeholder="Zusätzliche Notiz zur Inspektion..." value="${escapeHtml(state.inspektion?.text || '')}" style="min-height:44px;width:100%;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:6px;padding:8px 12px;font-size:13px;">
          </div>
          <div>
            <label style="display:block;font-size:13px;font-weight:600;color:var(--text-main);margin-bottom:6px;">Palpation (Tastbefund)</label>
            <div id="pdPalpChipsHost" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;"></div>
            <input type="text" id="pdPalpText" class="form-input" placeholder="Zusätzliche Notiz zur Palpation..." value="${escapeHtml(state.palpation?.text || '')}" style="min-height:44px;width:100%;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:6px;padding:8px 12px;font-size:13px;">
          </div>
        </div>
      </div>

      <!-- 4. Funktion & Alltagsaktivitäten (ADL) -->
      <div class="pd-befund-karte" style="padding:16px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);">
        <h4 style="margin:0 0 10px 0;font-size:15px;font-weight:600;color:var(--text-main);">4. Funktion & Alltagsaktivitäten (ADL)</h4>
        <div id="pdAdlChipsHost" style="display:flex;flex-wrap:gap:6px;margin-bottom:12px;"></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(200px, 1fr));gap:12px;">
          <div>
            <label for="pdInpGehstrecke" style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Gehstrecke (Meter)</label>
            <input type="number" id="pdInpGehstrecke" class="form-input" min="0" step="50" placeholder="z. B. 500" value="${state.adl?.gehstrecke_m != null ? escapeHtml(state.adl.gehstrecke_m) : ''}" style="min-height:44px;width:100%;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:6px;padding:8px 12px;font-size:14px;">
          </div>
          <div>
            <label for="pdInpSitzdauer" style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Sitzdauer (Minuten)</label>
            <input type="number" id="pdInpSitzdauer" class="form-input" min="0" step="5" placeholder="z. B. 30" value="${state.adl?.sitzdauer_min != null ? escapeHtml(state.adl.sitzdauer_min) : ''}" style="min-height:44px;width:100%;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:6px;padding:8px 12px;font-size:14px;">
          </div>
        </div>
      </div>

      <!-- 5. Behandlungsziele -->
      <div class="pd-befund-karte" style="padding:16px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;">
          <h4 style="margin:0;font-size:15px;font-weight:600;color:var(--text-main);">
            5. Behandlungsziele ${state.befundart === 'erst' ? '(mind. 1 Pflicht) *' : ''}
          </h4>
        </div>
        <div id="pdZielVorschlaegeBox" style="margin-bottom:12px;padding:10px;border:1px dashed var(--border);border-radius:6px;background:var(--bg-input);">
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:6px;">Vorschläge aus gewählten Regionen (Klick übernimmt):</div>
          <div id="pdZielVorschlaegeChips" style="display:flex;flex-wrap:wrap;gap:6px;"></div>
        </div>
        <div id="pdZieleInputsHost" style="display:flex;flex-direction:column;gap:10px;"></div>
      </div>

      <!-- 6. Therapieplan -->
      <div class="pd-befund-karte" style="padding:16px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);">
        <h4 style="margin:0 0 10px 0;font-size:15px;font-weight:600;color:var(--text-main);">6. Therapieplan</h4>
        <div style="margin-bottom:10px;">
          <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:6px;">Maßnahmen (Mehrfachauswahl)</label>
          <div id="pdMassnahmenChipsHost" style="display:flex;flex-wrap:wrap;gap:6px;"></div>
        </div>
        <div>
          <label for="pdInpHausaufgaben" style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Hausaufgaben / Eigenübungen</label>
          <input type="text" id="pdInpHausaufgaben" class="form-input" placeholder="z. B. Dehnübungen 2x tgl., Kälteanwendung..." value="${escapeHtml(state.therapieplan?.hausaufgaben || '')}" style="min-height:44px;width:100%;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:6px;padding:8px 12px;font-size:13px;">
        </div>
      </div>

      <!-- 7. Nur Zwischen/Abschluss: Verlauf & Empfehlung -->
      ${(state.befundart === 'zwischen' || state.befundart === 'abschluss') ? `
        <div class="pd-befund-karte" style="padding:16px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);">
          <h4 style="margin:0 0 12px 0;font-size:15px;font-weight:600;color:var(--text-main);">7. Verlauf & Empfehlung</h4>
          <div style="margin-bottom:12px;">
            <label style="display:block;font-size:13px;font-weight:600;color:var(--text-main);margin-bottom:6px;">Verlauf der Behandlung *</label>
            <div id="pdVerlaufChipsHost" style="display:flex;gap:8px;flex-wrap:wrap;"></div>
          </div>
          ${state.befundart === 'abschluss' ? `
            <div style="margin-bottom:12px;">
              <label style="display:block;font-size:13px;font-weight:600;color:var(--text-main);margin-bottom:6px;">Empfehlung Folge-Verordnung *</label>
              <div id="pdFolgeVoChipsHost" style="display:flex;gap:8px;flex-wrap:wrap;"></div>
            </div>
            <div>
              <label style="display:flex;align-items:center;gap:10px;font-size:14px;color:var(--text-main);cursor:pointer;min-height:44px;">
                <input type="checkbox" id="pdChkEigentraining" ${state.empfehlung?.eigentraining ? 'checked' : ''} style="width:20px;height:20px;cursor:pointer;">
                <span>Eigentraining möglich und empfohlen</span>
              </label>
            </div>
          ` : ''}
        </div>
      ` : ''}

      <!-- 8. Zusätzliche Befundnotiz -->
      <div class="pd-befund-karte" style="padding:16px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);">
        <h4 style="margin:0 0 8px 0;font-size:15px;font-weight:600;color:var(--text-main);">8. Zusätzliche Befundnotiz</h4>
        <textarea id="pdInpNotiz" class="form-input" rows="3" placeholder="Freitext-Bemerkungen..." style="width:100%;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:6px;padding:8px 12px;font-size:13px;resize:vertical;">${escapeHtml(state.notiz || '')}</textarea>
      </div>`;
}

function physioVerdrahte(host, state) {
  // Listener ADL
  host.querySelector('#pdInpGehstrecke').addEventListener('input', (e) => {
    const val = e.target.value.trim();
    state.adl.gehstrecke_m = val !== '' ? Number(val) : null;
  });
  host.querySelector('#pdInpSitzdauer').addEventListener('input', (e) => {
    const val = e.target.value.trim();
    state.adl.sitzdauer_min = val !== '' ? Number(val) : null;
  });

  // Listener Inspektion / Palpation Text
  host.querySelector('#pdInspText').addEventListener('input', (e) => {
    state.inspektion.text = e.target.value;
  });
  host.querySelector('#pdPalpText').addEventListener('input', (e) => {
    state.palpation.text = e.target.value;
  });

  // Listener Hausaufgaben
  host.querySelector('#pdInpHausaufgaben').addEventListener('input', (e) => {
    state.therapieplan.hausaufgaben = e.target.value;
  });

  // Listener Notiz
  host.querySelector('#pdInpNotiz').addEventListener('input', (e) => {
    state.notiz = e.target.value;
  });

  // Listener Abschluss Eigentraining
  const chkEigen = host.querySelector('#pdChkEigentraining');
  if (chkEigen) {
    chkEigen.addEventListener('change', (e) => {
      state.empfehlung.eigentraining = e.target.checked;
    });
  }

  // --- Sub-Renderer verdrahten ---
  zeichneRegionenBereich(host, state);
  zeichneInspektionPalpation(host, state);
  zeichneAdlChips(host, state);
  zeichneZieleBereich(host, state);
  zeichneMassnahmenChips(host, state);
  zeichneVerlaufChips(host, state);
}

/**
 * Das Fachliche je Bereich. Logo bekommt hier einen eigenen Eintrag (und in
 * api-backend/lib/physio-befund-bericht.js MIT_EIGENER_VORLAGE).
 */
const VORLAGEN = {
  physio: {
    label: 'Physio',
    was: BEFUND_UNGESPEICHERT,
    titel: 'Physiotherapeutische Befunde',
    unterzeile: 'Erfassung nach Neutral-Null-ROM, MFT-Kraft und klinischen Tests',
    leerText: 'Legen Sie einen Erstbefund an, um Regionen, Schmerzskala (NRS), Beweglichkeit und Behandlungsziele zu dokumentieren.',
    formVersion: FORM_VERSION,
    listenZeile: befundListenZeile,
    lesemodus: zeigeLesemodus,
    startZustand: physioStartZustand,
    abschnitte: physioAbschnitte,
    verdrahte: physioVerdrahte,
    pruefe: validiere,
    fehlerFeld: (host, pruefung) => fehlerFeld(host, pruefung.fehler[0]),
    baueDaten,
    messZeilen: baueMessreihenZeilen,
  },
  ergo: {
    label: 'Ergo',
    was: 'Der Befund',
    titel: 'Ergotherapeutische Befunde',
    unterzeile: 'Anliegen, Betätigungsprobleme, Ziele und Therapieplan',
    leerText: 'Legen Sie einen Erstbefund an, um Anliegen, Betätigungsprobleme, Ziele und Therapieplan festzuhalten.',
    formVersion: ERGO_FORM_VERSION,
    listenZeile: (b) => {
      const { artLabel, datumStr } = befundListenZeile(b);
      const problem = b.daten?.probleme?.[0]?.betaetigung;
      return { artLabel, datumStr, regionenStr: '', nrsStr: '', zusatz: problem ? `Problem: ${problem}` : '' };
    },
    lesemodus: zeigeErgoLesemodus,
    startZustand: (deps, { befundart, datum, therapeutId, vorBefund, verordnung }) => (vorBefund
      ? uebernehmeVonErgoVorbefund({ befundart, datum, therapeutId, verordnung, vorDaten: vorBefund.daten || {} })
      : neuerErgoZustand({ befundart, datum, therapeutId, verordnung })),
    abschnitte: () => '<div id="pdErgoFormHost"></div>',
    verdrahte: (host, state) => {
      const neuZeichnen = zeichneErgoFormular(host.querySelector('#pdErgoFormHost'), state);
      return (rx) => { wendeVerordnungAn(state, rx); neuZeichnen(); };
    },
    pruefe: validiereErgo,
    fehlerFeld: (host, pruefung) => host.querySelector(pruefung.ziel),
    baueDaten: baueErgoDaten,
    messZeilen: () => [],
  },
};

/**
 * Rendert das Befund-Formular mit allen Abschnitten als scrollbaren Bereich.
 */
function renderFormular(host, deps, { ownerId, leadId, bereich, state, verordnungen, selectedRxId, vorBefund }) {
  const vorlage = VORLAGEN[bereich];
  let prescriptionId = selectedRxId;
  const artLabelObj = BEFUNDARTEN.find(b => b.id === state.befundart);
  const titel = artLabelObj ? artLabelObj.label : 'Befund';
  const uid = typeof deps.userId === 'function' ? deps.userId() : deps.userId;
  const thName = typeof deps.getTherapeutName === 'function' ? deps.getTherapeutName() : (uid ? 'Angemeldeter Therapeut' : '—');
  // O-33: Behandler:innen tragen sich selbst ein; Empfangskonten müssen eine behandelnde Person wählen.
  const bvE = behandeltVonErmitteln({
    sessionId: uid || null,
    selbstBehandler: typeof deps.istBehandler === 'function' ? deps.istBehandler() : undefined,
    members: typeof deps.behandlerListe === 'function' ? deps.behandlerListe() : [],
  });

  host.innerHTML = `
    <!-- Kopfzeile mit Aktionen -->
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid var(--border);">
      <button type="button" class="btn btn-secondary" id="btnFormAbbrechen" style="min-height:44px;padding:0 18px;">
        &larr; Abbrechen
      </button>
      <h3 style="margin:0;font-size:18px;font-weight:600;color:var(--text-main);">
        ${escapeHtml(titel)} erfassen
      </h3>
      <button type="button" class="btn btn-primary" id="btnFormSpeichern" style="min-height:44px;padding:0 22px;font-weight:600;">
        Befund speichern
      </button>
    </div>

    <!-- Fehleranzeige -->
    <div id="pdBefundFehlerBox" role="alert" style="display:none;position:sticky;top:0;z-index:3;max-height:30vh;overflow-y:auto;margin-bottom:16px;padding:12px 16px;border:1px solid var(--danger);background:linear-gradient(var(--danger-dim),var(--danger-dim)),var(--bg-card-solid);color:var(--text-main);border-radius:8px;font-size:13px;">
      <strong id="pdBefundFehlerKopf" style="color:var(--danger);display:block;margin-bottom:4px;"></strong>
      <ul id="pdBefundFehlerListe" style="margin:0;padding-left:18px;"></ul>
    </div>

    <!-- Scrollbarer Formularinhalt -->
    <div id="pdBefundFormScroll" style="display:flex;flex-direction:column;gap:14px;">

      <!-- 1. Basisdaten -->
      <div class="pd-befund-karte" style="padding:16px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);">
        <h4 style="margin:0 0 12px 0;font-size:15px;font-weight:600;color:var(--text-main);">1. Basisdaten</h4>
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:12px;align-items:end;">
          <div>
            <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Befundart</label>
            <div style="min-height:44px;display:flex;align-items:center;padding:0 12px;background:var(--bg-input);border:1px solid var(--border);border-radius:6px;font-size:14px;font-weight:600;color:var(--text-main);">
              ${escapeHtml(titel)}
            </div>
          </div>
          <div>
            <label for="pdInpDatum" style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Datum *</label>
            <input type="date" id="pdInpDatum" class="form-input" value="${escapeHtml(state.datum)}" style="min-height:44px;width:100%;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:6px;padding:8px 12px;font-size:14px;">
          </div>
          ${bvE.brauchtAuswahl ? behandeltVonFeldHtml({ entscheidung: bvE, id: 'pdInpTherapeut', label: 'Therapeut *' }) : `<div>
            <label style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Therapeut</label>
            <div style="min-height:44px;display:flex;align-items:center;padding:0 12px;background:var(--bg-input);border:1px solid var(--border);border-radius:6px;font-size:13px;color:var(--text-main);">
              ${escapeHtml(thName)}
            </div>
          </div>`}
          <div>
            <label for="pdInpPrescription" style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">Zugehörige Verordnung</label>
            <select id="pdInpPrescription" class="form-input" style="min-height:44px;width:100%;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:6px;padding:8px 12px;font-size:13px;">
              <option value="">-- Keine Verordnung zuordnen --</option>
              ${verordnungen.map(v => {
                const sel = v.id === prescriptionId ? 'selected' : '';
                return `<option value="${escapeHtml(v.id)}" ${sel}>${escapeHtml(verordnungText(v))}</option>`;
              }).join('')}
            </select>
          </div>
        </div>
      </div>

      ${vorlage.abschnitte(state)}

      <!-- Speichern-Button unten -->
      <div style="margin-top:10px;margin-bottom:20px;display:flex;justify-content:flex-end;gap:10px;">
        <button type="button" class="btn btn-secondary" id="btnFormAbbrechenUnten" style="min-height:48px;padding:0 20px;">
          Abbrechen
        </button>
        <button type="button" class="btn btn-primary" id="btnFormSpeichernUnten" style="min-height:48px;padding:0 28px;font-weight:600;font-size:15px;">
          Befund speichern
        </button>
      </div>

    </div>
  `;

  // Listener Basisdaten
  host.querySelector('#pdInpDatum').addEventListener('change', (e) => {
    state.datum = e.target.value;
  });
  host.querySelector('#pdInpPrescription').addEventListener('change', (e) => {
    prescriptionId = e.target.value || null;
    nachVerordnung?.(verordnungen.find(v => v.id === prescriptionId) || null);
  });

  const nachVerordnung = vorlage.verdrahte(host, state);

  // Vergleichsstand erst nach dem Zeichnen: die Bausteine ergänzen dabei leere Vorgaben im Zustand.
  const stand = () => JSON.stringify([state, prescriptionId, host.querySelector('#pdInpTherapeut')?.value ?? null]);
  const anfang = stand();
  offenesFormular = {
    leadId, host, was: vorlage.was,
    aktuellerLead: () => (typeof deps.getLeadId === 'function' ? deps.getLeadId() : deps.getLeadId),
    geaendert: () => stand() !== anfang,
  };

  // Abbruch
  const abbrechen = async () => {
    if (stand() !== anfang && !await darfVerwerfen(deps.frage, vorlage.was)) return;
    zeigeUebersicht(host, deps, { ownerId, leadId });
  };
  host.querySelector('#btnFormAbbrechen').addEventListener('click', abbrechen);
  host.querySelector('#btnFormAbbrechenUnten').addEventListener('click', abbrechen);

  // Fehlerliste oben statt Meldung unten rechts: die läge bei 390 px über „Befund speichern“.
  const fehlerBox = host.querySelector('#pdBefundFehlerBox');
  const zeigeFehler = (meldungen, kopf = 'Bitte prüfen Sie folgende Angaben:') => {
    host.querySelector('#pdBefundFehlerKopf').textContent = kopf;
    host.querySelector('#pdBefundFehlerListe').replaceChildren(...meldungen.map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
    fehlerBox.style.display = meldungen.length ? 'block' : 'none';
  };
  const bvLesen = () => behandeltVonLesen(bvE, host.querySelector('#pdInpTherapeut'));
  const pruefen = () => {
    const pruefung = vorlage.pruefe(state);
    return { pruefung, fehler: [...(pruefung.ok ? [] : pruefung.fehler), ...(bvLesen().fehlt ? [BEHANDELT_VON_PFLICHT_TEXT] : [])] };
  };
  // Behobenes verschwindet beim Bearbeiten; Neues kommt erst beim nächsten Speichern dazu.
  let offen = [];
  const nachpruefen = () => {
    if (!offen.length) return;
    const jetzt = pruefen().fehler;
    const rest = offen.filter((f) => jetzt.includes(f));
    if (rest.length !== offen.length) { offen = rest; zeigeFehler(offen); }
  };
  for (const art of ['input', 'change', 'click', 'keyup']) {
    host.querySelector('#pdBefundFormScroll').addEventListener(art, nachpruefen);
  }

  // Speichern
  const speichern = async () => {
    const { pruefung, fehler } = pruefen();
    offen = fehler;
    zeigeFehler(offen);
    if (offen.length) {
      // M-15: Box oben, Feld oft weit unten
      const feld = pruefung.ok ? host.querySelector('#pdInpTherapeut') : vorlage.fehlerFeld(host, pruefung);
      if (feld) { feld.scrollIntoView({ behavior: 'smooth', block: 'center' }); feld.focus?.({ preventScroll: true }); }
      else fehlerBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const bvWahl = bvLesen();

    const btnOben = host.querySelector('#btnFormSpeichern');
    const btnUnten = host.querySelector('#btnFormSpeichernUnten');
    btnOben.disabled = true;
    btnUnten.disabled = true;
    btnOben.textContent = 'Speichert...';
    btnUnten.textContent = 'Speichert...';

    try {
      const datenPayload = vorlage.baueDaten(state);
      const bId = (typeof deps?.getBusinessId === 'function' ? deps.getBusinessId() : deps?.getBusinessId) || null;

      // Sicherstellen, dass das Datum fuer messreihen valide ist
      const gemessenAmIso = (() => {
        try {
          if (state.datum && /^\d{4}-\d{2}-\d{2}$/.test(state.datum)) {
            const d = new Date(state.datum + 'T12:00:00Z');
            return !Number.isNaN(d.getTime()) ? d.toISOString() : new Date().toISOString();
          }
        } catch (_) {}
        return new Date().toISOString();
      })();

      // (1) physio_befunde Insert
      const { data: befundData, error: befundError } = await deps.supabase
        .from('physio_befunde')
        .insert({
          owner_id: ownerId,
          business_id: bId,
          lead_id: leadId,
          prescription_id: prescriptionId || null,
          fachbereich: bereich,
          befundart: state.befundart,
          befund_datum: state.datum,
          therapeut_id: bvE.brauchtAuswahl ? bvWahl.id : (state.therapeutId || uid || null),
          daten: datenPayload,
          form_version: vorlage.formVersion,
          created_by: uid || null,
        })
        .select('id, eintrag_id')
        .maybeSingle();

      if (befundError) throw befundError;
      if (!befundData?.id) throw new Error('Befund konnte nicht angelegt werden.');

      const befundId = befundData.id;

      // (2) messreihen Insert
      const messZeilen = vorlage.messZeilen(state, {
        ownerId,
        leadId,
        prescriptionId: prescriptionId || null,
        befundId,
        erfasstVon: uid || null,
        gemessenAm: gemessenAmIso,
      });

      if (messZeilen.length > 0) {
        const { error: messError } = await deps.supabase
          .from('messreihen')
          .insert(messZeilen);

        if (messError) {
          // Wiederholen-Dialog anzeigen
          zeigeWiederholenDialog(host, deps, { ownerId, leadId, befundId, messZeilen, messError });
          return;
        }
      }

      deps.showToast('Befund erfolgreich gespeichert.');
      await zeigeUebersicht(host, deps, { ownerId, leadId });
    } catch (err) {
      const text = behandeltVonFehlerText(err, String(err?.message || err));
      if (fehlerBox.isConnected) {
        zeigeFehler([text], 'Der Befund wurde nicht gespeichert:');
        fehlerBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else deps.showToast('Fehler beim Speichern: ' + text, 'error');
      btnOben.disabled = false;
      btnUnten.disabled = false;
      btnOben.textContent = 'Befund speichern';
      btnUnten.textContent = 'Befund speichern';
    }
  };

  host.querySelector('#btnFormSpeichern').addEventListener('click', speichern);
  host.querySelector('#btnFormSpeichernUnten').addEventListener('click', speichern);
}

/**
 * Zeigt den Wiederholen-Dialog, falls das Speichern der Messwerte fehlschlug.
 */
function zeigeWiederholenDialog(host, deps, { ownerId, leadId, befundId, messZeilen, messError }) {
  host.innerHTML = `
    <div style="border:1px solid var(--danger);background:var(--danger-dim);border-radius:8px;padding:24px;text-align:center;margin:20px 0;">
      <h4 style="margin:0 0 8px 0;color:var(--danger);font-size:16px;">Befund gespeichert, Messwerte nicht</h4>
      <p style="margin:0 0 16px 0;font-size:13px;color:var(--text-main);">
        Der Befund wurde erfolgreich gesichert, beim Übertragen der ${escapeHtml(messZeilen.length)} Messwerte nach messreihen ist jedoch ein Fehler aufgetreten:
        <br><code style="font-size:12px;">${escapeHtml(messError?.message || messError)}</code>
      </p>
      <div style="display:flex;justify-content:center;gap:12px;">
        <button type="button" class="btn btn-secondary" id="btnWiederholenUeberspringen" style="min-height:44px;padding:0 16px;">
          Trotzdem zur Übersicht
        </button>
        <button type="button" class="btn btn-primary" id="btnWiederholenSenden" style="min-height:44px;padding:0 20px;font-weight:600;">
          Messwerte erneut senden
        </button>
      </div>
    </div>
  `;

  host.querySelector('#btnWiederholenUeberspringen').addEventListener('click', () => {
    zeigeUebersicht(host, deps, { ownerId, leadId });
  });

  const btnSenden = host.querySelector('#btnWiederholenSenden');
  btnSenden.addEventListener('click', async () => {
    btnSenden.disabled = true;
    btnSenden.textContent = 'Wird gesendet...';
    try {
      const { error: erneutError } = await deps.supabase
        .from('messreihen')
        .insert(messZeilen);
      if (erneutError) throw erneutError;
      deps.showToast('Messwerte erfolgreich nachgetragen.');
      await zeigeUebersicht(host, deps, { ownerId, leadId });
    } catch (err) {
      deps.showToast('Erneuter Fehler: ' + (err?.message || err), 'error');
      btnSenden.disabled = false;
      btnSenden.textContent = 'Messwerte erneut senden';
    }
  });
}

/**
 * Zeichnet die Regionen-Auswahlchips und deren Detailkarten.
 */
/** Neue Region im Befund-Zustand — gleiche Form für Chip und Körperkarte (Phase G). */
function neueRegionState(reg, seite) {
  return {
    seite: reg.seitig ? (seite || 'rechts') : null,
    nrs: { aktuell: null, ruhe: null, belastung: null, nacht: null },
    charakter: [],
    rom: {},
    kraft: {},
    tests: {},
  };
}

function zeichneRegionenBereich(host, state) {
  const chipsHost = host.querySelector('#pdRegionenChipsHost');
  const kartenHost = host.querySelector('#pdRegionenKartenHost');
  zeichneKoerperkarte(host.querySelector('#pdKoerperkarteHost'), state, REGIONEN, neueRegionState, () => {
    zeichneRegionenBereich(host, state);
    zeichneZieleVorschlaege(host, state);
  });

  chipsHost.innerHTML = '';
  for (const reg of REGIONEN) {
    const istGewaehlt = Boolean(state.regionen && state.regionen[reg.id]);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pd-chip';
    btn.style.cssText = `min-height:44px;padding:0 16px;border-radius:22px;font-size:14px;font-weight:500;cursor:pointer;user-select:none;transition:all 0.15s ease;${
      istGewaehlt
        ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
        : 'background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);'
    }`;
    btn.textContent = reg.label;

    btn.addEventListener('click', () => {
      if (state.regionen[reg.id]) {
        delete state.regionen[reg.id];
      } else {
        state.regionen[reg.id] = neueRegionState(reg, null);
      }
      zeichneRegionenBereich(host, state);
      zeichneZieleVorschlaege(host, state);
    });

    chipsHost.appendChild(btn);
  }

  // Detailkarten je gewaehlter Region
  kartenHost.innerHTML = '';
  const gewaehlteKeys = Object.keys(state.regionen || {});
  if (gewaehlteKeys.length === 0) {
    kartenHost.innerHTML = `
      <div style="padding:16px;text-align:center;color:var(--text-muted);font-size:13px;border:1px dashed var(--border);border-radius:6px;">
        Klicken Sie oben auf eine oder mehrere Regionen (z. B. HWS, Schulter), um deren Befundmaske zu öffnen.
      </div>
    `;
    return;
  }

  for (const regId of gewaehlteKeys) {
    const regKatalog = REGIONEN.find(r => r.id === regId || r.label === regId) || { id: regId, label: regId, seitig: true };
    const rState = state.regionen[regId];
    const vorherReg = state.vorher?.[regId] || {};

    const karte = document.createElement('div');
    karte.style.cssText = 'border:1px solid var(--border);border-radius:8px;padding:16px;background:var(--bg-input);margin-bottom:8px;';

    karte.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--border);">
        <strong style="font-size:16px;color:var(--text-main);">${escapeHtml(regKatalog.label)}</strong>
        ${regKatalog.seitig ? `
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="font-size:12px;color:var(--text-muted);margin-right:4px;">Seite:</span>
            ${SEITEN.map(s => `
              <button type="button" class="btn btn-sm btn-seite-${regId}" data-seite="${escapeHtml(s.id)}" style="min-height:44px;min-width:44px;padding:0 12px;border-radius:6px;cursor:pointer;font-weight:500;${
                rState.seite === s.id
                  ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
                  : 'background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);'
              }">
                ${escapeHtml(s.label)}
              </button>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <!-- Schmerz NRS -->
      <div style="margin-bottom:14px;">
        <label style="display:block;font-size:13px;font-weight:600;color:var(--text-main);margin-bottom:6px;">
          Schmerz aktuell (NRS 0–10) *
          ${vorherReg.nrs?.aktuell != null ? `<span style="font-size:12px;color:var(--text-muted);font-weight:normal;"> (vorher: ${escapeHtml(vorherReg.nrs.aktuell)})</span>` : ''}
        </label>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
          ${Array.from({ length: 11 }, (_, i) => i).map(n => `
            <button type="button" class="btn btn-sm btn-nrs-akt-${regId}" data-nrs="${n}" style="min-height:44px;min-width:44px;border-radius:6px;font-weight:600;cursor:pointer;${
              rState.nrs?.aktuell === n
                ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
                : 'background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);'
            }">
              ${n}
            </button>
          `).join('')}
        </div>

        <details style="margin-top:6px;">
          <summary style="font-size:12px;color:var(--text-muted);cursor:pointer;padding:4px 0;">Weitere Schmerzwerte erfassen (Ruhe, Belastung, Nacht)</summary>
          <div style="padding-top:8px;display:flex;flex-direction:column;gap:8px;">
            ${NRS_ZEITEN.map(z => `
              <div>
                <span style="font-size:12px;font-weight:500;color:var(--text-main);display:block;margin-bottom:4px;">
                  NRS ${escapeHtml(z.label)}:
                  ${vorherReg.nrs?.[z.id] != null ? `<span style="color:var(--text-muted);font-size:11px;"> (vorher: ${escapeHtml(vorherReg.nrs[z.id])})</span>` : ''}
                </span>
                <div style="display:flex;flex-wrap:wrap;gap:6px;">
                  ${Array.from({ length: 11 }, (_, i) => i).map(n => `
                    <button type="button" class="btn btn-sm btn-nrs-zeit-${regId}" data-zeit="${escapeHtml(z.id)}" data-nrs="${n}" style="min-height:44px;min-width:44px;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;${
                      rState.nrs?.[z.id] === n
                        ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
                        : 'background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);'
                    }">
                      ${n}
                    </button>
                  `).join('')}
                </div>
              </div>
            `).join('')}
          </div>
        </details>
      </div>

      <!-- Schmerzcharakter -->
      <div style="margin-bottom:14px;">
        <label style="display:block;font-size:12px;font-weight:600;color:var(--text-muted);margin-bottom:6px;">Schmerzcharakter</label>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${CHARAKTER.map(c => {
            const active = Array.isArray(rState.charakter) && rState.charakter.includes(c.id);
            return `
              <button type="button" class="btn btn-sm btn-charakter-${regId}" data-char="${escapeHtml(c.id)}" style="min-height:44px;padding:0 14px;border-radius:22px;cursor:pointer;font-size:13px;${
                active
                  ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
                  : 'background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);'
              }">
                ${escapeHtml(c.label)}
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <!-- ROM Bewegungen -->
      <div style="margin-bottom:14px;">
        <label style="display:block;font-size:13px;font-weight:600;color:var(--text-main);margin-bottom:6px;">
          ROM – Bewegungsumfang (Neutral-Null)
        </label>
        <div id="pdRomHost-${regId}" style="display:flex;flex-direction:column;gap:8px;"></div>
      </div>

      <!-- Kraft MFT -->
      <div style="margin-bottom:14px;">
        <label style="display:block;font-size:13px;font-weight:600;color:var(--text-main);margin-bottom:6px;">
          Kraft (MFT 0–5)
        </label>
        <div id="pdKraftHost-${regId}" style="display:flex;flex-direction:column;gap:8px;"></div>
      </div>

      <!-- Klinische Tests -->
      <div>
        <label style="display:block;font-size:13px;font-weight:600;color:var(--text-main);margin-bottom:6px;">
          Klinische Tests (+ / − / nicht)
        </label>
        <div id="pdTestsHost-${regId}" style="display:flex;flex-direction:column;gap:6px;"></div>
      </div>
    `;

    // Seiten-Chips
    karte.querySelectorAll(`.btn-seite-${regId}`).forEach(btn => {
      btn.addEventListener('click', () => {
        rState.seite = btn.dataset.seite;
        zeichneRegionenBereich(host, state);
      });
    });

    // NRS aktuell
    karte.querySelectorAll(`.btn-nrs-akt-${regId}`).forEach(btn => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.nrs);
        rState.nrs.aktuell = rState.nrs.aktuell === val ? null : val;
        zeichneRegionenBereich(host, state);
      });
    });

    // NRS Ruhe/Belastung/Nacht
    karte.querySelectorAll(`.btn-nrs-zeit-${regId}`).forEach(btn => {
      btn.addEventListener('click', () => {
        const zeit = btn.dataset.zeit;
        const val = Number(btn.dataset.nrs);
        rState.nrs[zeit] = rState.nrs[zeit] === val ? null : val;
        zeichneRegionenBereich(host, state);
      });
    });

    // Charakter
    karte.querySelectorAll(`.btn-charakter-${regId}`).forEach(btn => {
      btn.addEventListener('click', () => {
        const charId = btn.dataset.char;
        if (!Array.isArray(rState.charakter)) rState.charakter = [];
        const idx = rState.charakter.indexOf(charId);
        if (idx >= 0) {
          rState.charakter.splice(idx, 1);
        } else {
          rState.charakter.push(charId);
        }
        zeichneRegionenBereich(host, state);
      });
    });

    kartenHost.appendChild(karte);

    // ROM Zeilen rendern
    zeichneRomZeilen(karte.querySelector(`#pdRomHost-${regId}`), regId, rState, vorherReg);

    // Kraft Zeilen rendern
    zeichneKraftZeilen(karte.querySelector(`#pdKraftHost-${regId}`), regId, rState, vorherReg);

    // Tests Zeilen rendern
    zeichneTestsZeilen(karte.querySelector(`#pdTestsHost-${regId}`), regId, rState);
  }
}

/**
 * Rendert die ROM-Zeilen mit 5-Grad-Steppern.
 */
function zeichneRomZeilen(hostEl, regId, rState, vorherReg) {
  if (!hostEl) return;
  const katBewegungen = ROM_BEWEGUNGEN[regId] || [];
  hostEl.innerHTML = '';

  for (const bew of katBewegungen) {
    if (!rState.rom[bew.id]) {
      rState.rom[bew.id] = {
        links: null,
        rechts: null,
        beidseits: null,
        schmerzhaft: { links: false, rechts: false, beidseits: false },
      };
    }
    const bState = rState.rom[bew.id];
    const vorBew = vorherReg.rom?.[bew.id] || {};

    const zeile = document.createElement('div');
    zeile.style.cssText = 'padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg-card-solid);';

    const renderStepper = (seiteKey, labelPrefix = '') => {
      const val = bState[seiteKey];
      const vorVal = vorBew[seiteKey];
      const isSchmerz = !!(bState.schmerzhaft && bState.schmerzhaft[seiteKey]);

      return `
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${labelPrefix ? `<span style="font-size:12px;font-weight:600;min-width:20px;color:var(--text-muted);">${escapeHtml(labelPrefix)}</span>` : ''}
          <button type="button" class="btn btn-secondary btn-rom-minus" data-seite="${escapeHtml(seiteKey)}" style="min-height:44px;min-width:44px;font-weight:700;font-size:16px;">−5</button>
          <input type="number" class="form-input inp-rom-val" data-seite="${escapeHtml(seiteKey)}" min="0" max="360" step="5" placeholder="°" value="${val != null ? escapeHtml(val) : ''}" style="min-height:44px;width:64px;text-align:center;font-size:14px;box-sizing:border-box;">
          <button type="button" class="btn btn-secondary btn-rom-plus" data-seite="${escapeHtml(seiteKey)}" style="min-height:44px;min-width:44px;font-weight:700;font-size:16px;">+5</button>
          <button type="button" class="btn btn-sm btn-rom-schmerz" data-seite="${escapeHtml(seiteKey)}" style="min-height:44px;padding:0 10px;border-radius:6px;cursor:pointer;font-size:12px;${
            isSchmerz
              ? 'background:var(--danger);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--danger);'
              : 'background:var(--bg-input);color:var(--text-muted);border:1px solid var(--border);'
          }">
            schmerzhaft
          </button>
          ${vorVal != null ? `<span style="font-size:12px;color:var(--text-muted);white-space:nowrap;">(vorher: ${escapeHtml(vorVal)}°)</span>` : ''}
        </div>
      `;
    };

    zeile.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
        <span style="font-weight:600;font-size:13px;color:var(--text-main);">${escapeHtml(bew.label)}</span>
        <span style="font-size:12px;color:var(--text-muted);">Richtwert: ${escapeHtml(bew.richtwert || '—')}</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${bew.seitig ? `
          ${renderStepper('links', 'L:')}
          ${renderStepper('rechts', 'R:')}
        ` : `
          ${renderStepper('beidseits', '')}
        `}
      </div>
    `;

    // Stepper Events
    zeile.querySelectorAll('.btn-rom-minus').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.seite;
        bState[s] = schrittWert(bState[s], -5, 0, 360);
        zeichneRomZeilen(hostEl, regId, rState, vorherReg);
      });
    });

    zeile.querySelectorAll('.btn-rom-plus').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.seite;
        bState[s] = schrittWert(bState[s], 5, 0, 360);
        zeichneRomZeilen(hostEl, regId, rState, vorherReg);
      });
    });

    zeile.querySelectorAll('.inp-rom-val').forEach(inp => {
      inp.addEventListener('input', (e) => {
        const s = inp.dataset.seite;
        const v = e.target.value.trim();
        bState[s] = v !== '' ? Number(v) : null;
      });
    });

    zeile.querySelectorAll('.btn-rom-schmerz').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.seite;
        if (!bState.schmerzhaft) bState.schmerzhaft = {};
        bState.schmerzhaft[s] = !bState.schmerzhaft[s];
        zeichneRomZeilen(hostEl, regId, rState, vorherReg);
      });
    });

    hostEl.appendChild(zeile);
  }
}

/**
 * Rendert die Kraft-Gruppen mit MFT-0–5-Chips.
 */
function zeichneKraftZeilen(hostEl, regId, rState, vorherReg) {
  if (!hostEl) return;
  const katKraft = KRAFT_GRUPPEN[regId] || [];
  hostEl.innerHTML = '';

  for (const grp of katKraft) {
    if (!rState.kraft[grp.id]) {
      rState.kraft[grp.id] = { links: null, rechts: null, beidseits: null };
    }
    const gState = rState.kraft[grp.id];
    const vorGrp = vorherReg.kraft?.[grp.id] || {};

    const zeile = document.createElement('div');
    zeile.style.cssText = 'padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg-card-solid);';

    const renderMftChips = (seiteKey, labelPrefix = '') => {
      const val = gState[seiteKey];
      const vorVal = vorGrp[seiteKey];

      return `
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${labelPrefix ? `<span style="font-size:12px;font-weight:600;min-width:20px;color:var(--text-muted);">${escapeHtml(labelPrefix)}</span>` : ''}
          ${[0, 1, 2, 3, 4, 5].map(n => `
            <button type="button" class="btn btn-sm btn-mft" data-grp="${escapeHtml(grp.id)}" data-seite="${escapeHtml(seiteKey)}" data-val="${n}" style="min-height:44px;min-width:44px;border-radius:6px;font-weight:600;cursor:pointer;${
              val === n
                ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
                : 'background:var(--bg-input);color:var(--text-main);border:1px solid var(--border);'
            }">
              ${n}
            </button>
          `).join('')}
          ${vorVal != null ? `<span style="font-size:12px;color:var(--text-muted);white-space:nowrap;">(vorher: ${escapeHtml(vorVal)}/5)</span>` : ''}
        </div>
      `;
    };

    zeile.innerHTML = `
      <div style="font-weight:600;font-size:13px;color:var(--text-main);margin-bottom:6px;">
        ${escapeHtml(grp.label)}
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${grp.seitig ? `
          ${renderMftChips('links', 'L:')}
          ${renderMftChips('rechts', 'R:')}
        ` : `
          ${renderMftChips('beidseits', '')}
        `}
      </div>
    `;

    zeile.querySelectorAll('.btn-mft').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.seite;
        const v = Number(btn.dataset.val);
        gState[s] = gState[s] === v ? null : v;
        zeichneKraftZeilen(hostEl, regId, rState, vorherReg);
      });
    });

    hostEl.appendChild(zeile);
  }
}

/**
 * Rendert die Tests mit Dreifach-Schalter (+ / − / nicht).
 */
function zeichneTestsZeilen(hostEl, regId, rState) {
  if (!hostEl) return;
  const katTests = TESTS[regId] || [];
  hostEl.innerHTML = '';

  for (const t of katTests) {
    if (!rState.tests[t.id]) {
      rState.tests[t.id] = t.seitig ? { links: 'nicht', rechts: 'nicht' } : 'nicht';
    }
    const tState = rState.tests[t.id];

    const zeile = document.createElement('div');
    zeile.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg-card-solid);';

    const renderTestToggle = (seiteKey, labelPrefix = '') => {
      const curVal = t.seitig ? (tState?.[seiteKey] || 'nicht') : (tState || 'nicht');
      const badgeText = curVal === 'plus' ? '+ Positiv' : curVal === 'minus' ? '− Negativ' : 'Nicht getestet';
      const badgeStyle = curVal === 'plus'
        ? 'background:var(--danger);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--danger);'
        : curVal === 'minus'
        ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
        : 'background:var(--bg-input);color:var(--text-muted);border:1px solid var(--border);';

      return `
        <div style="display:flex;align-items:center;gap:6px;">
          ${labelPrefix ? `<span style="font-size:12px;font-weight:600;min-width:20px;color:var(--text-muted);">${escapeHtml(labelPrefix)}</span>` : ''}
          <button type="button" class="btn btn-sm btn-test-toggle" data-test="${escapeHtml(t.id)}" data-seite="${escapeHtml(seiteKey || '')}" style="min-height:44px;min-width:110px;padding:0 12px;border-radius:6px;font-weight:600;cursor:pointer;font-size:13px;${badgeStyle}">
            ${escapeHtml(badgeText)}
          </button>
        </div>
      `;
    };

    zeile.innerHTML = `
      <span style="font-weight:600;font-size:13px;color:var(--text-main);">${escapeHtml(t.label)}</span>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        ${t.seitig ? `
          ${renderTestToggle('links', 'L:')}
          ${renderTestToggle('rechts', 'R:')}
        ` : `
          ${renderTestToggle('', '')}
        `}
      </div>
    `;

    zeile.querySelectorAll('.btn-test-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.seite;
        if (t.seitig && s) {
          if (typeof rState.tests[t.id] !== 'object') rState.tests[t.id] = {};
          rState.tests[t.id][s] = naechsterTestWert(rState.tests[t.id][s]);
        } else {
          rState.tests[t.id] = naechsterTestWert(rState.tests[t.id]);
        }
        zeichneTestsZeilen(hostEl, regId, rState);
      });
    });

    hostEl.appendChild(zeile);
  }
}

/**
 * Zeichnet Inspektion & Palpation Chips ("unauffaellig" exklusiv).
 */
function zeichneInspektionPalpation(host, state) {
  const inspHost = host.querySelector('#pdInspChipsHost');
  const palpHost = host.querySelector('#pdPalpChipsHost');

  if (inspHost) {
    inspHost.innerHTML = '';
    for (const item of INSPEKTION) {
      const active = Array.isArray(state.inspektion?.auswahl) && state.inspektion.auswahl.includes(item.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.style.cssText = `min-height:44px;padding:0 12px;border-radius:22px;cursor:pointer;font-size:13px;${
        active
          ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
          : 'background:var(--bg-input);color:var(--text-main);border:1px solid var(--border);'
      }`;
      btn.textContent = item.label;

      btn.addEventListener('click', () => {
        if (!Array.isArray(state.inspektion.auswahl)) state.inspektion.auswahl = [];
        if (item.exklusiv) {
          state.inspektion.auswahl = active ? [] : [item.id];
        } else {
          state.inspektion.auswahl = state.inspektion.auswahl.filter(id => id !== 'unauffaellig');
          const idx = state.inspektion.auswahl.indexOf(item.id);
          if (idx >= 0) state.inspektion.auswahl.splice(idx, 1);
          else state.inspektion.auswahl.push(item.id);
        }
        zeichneInspektionPalpation(host, state);
      });

      inspHost.appendChild(btn);
    }
  }

  if (palpHost) {
    palpHost.innerHTML = '';
    for (const item of PALPATION) {
      const active = Array.isArray(state.palpation?.auswahl) && state.palpation.auswahl.includes(item.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.style.cssText = `min-height:44px;padding:0 12px;border-radius:22px;cursor:pointer;font-size:13px;${
        active
          ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
          : 'background:var(--bg-input);color:var(--text-main);border:1px solid var(--border);'
      }`;
      btn.textContent = item.label;

      btn.addEventListener('click', () => {
        if (!Array.isArray(state.palpation.auswahl)) state.palpation.auswahl = [];
        if (item.exklusiv) {
          state.palpation.auswahl = active ? [] : [item.id];
        } else {
          state.palpation.auswahl = state.palpation.auswahl.filter(id => id !== 'unauffaellig');
          const idx = state.palpation.auswahl.indexOf(item.id);
          if (idx >= 0) state.palpation.auswahl.splice(idx, 1);
          else state.palpation.auswahl.push(item.id);
        }
        zeichneInspektionPalpation(host, state);
      });

      palpHost.appendChild(btn);
    }
  }
}

/**
 * Zeichnet die ADL-Chips.
 */
function zeichneAdlChips(host, state) {
  const adlHost = host.querySelector('#pdAdlChipsHost');
  if (!adlHost) return;
  adlHost.innerHTML = '';

  for (const item of ADL) {
    const active = Array.isArray(state.adl?.auswahl) && state.adl.auswahl.includes(item.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm';
    btn.style.cssText = `min-height:44px;padding:0 14px;border-radius:22px;cursor:pointer;font-size:13px;${
      active
        ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
        : 'background:var(--bg-input);color:var(--text-main);border:1px solid var(--border);'
    }`;
    btn.textContent = item.label;

    btn.addEventListener('click', () => {
      if (!Array.isArray(state.adl.auswahl)) state.adl.auswahl = [];
      const idx = state.adl.auswahl.indexOf(item.id);
      if (idx >= 0) state.adl.auswahl.splice(idx, 1);
      else state.adl.auswahl.push(item.id);
      zeichneAdlChips(host, state);
    });

    adlHost.appendChild(btn);
  }
}

/**
 * Zeichnet die Ziele-Inputs und deren Erreicht-Chips.
 */
function zeichneZieleBereich(host, state) {
  const zieleHost = host.querySelector('#pdZieleInputsHost');
  if (!zieleHost) return;

  if (!Array.isArray(state.ziele) || state.ziele.length === 0) {
    state.ziele = [{ text: '', erreicht: null }];
  }

  // Sicherstellen, dass bis zu 3 Slots moeglich sind
  while (state.ziele.length < 3) {
    state.ziele.push({ text: '', erreicht: null });
  }

  zieleHost.innerHTML = '';
  state.ziele.forEach((ziel, idx) => {
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg-input);';

    box.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;">
        <span style="font-weight:600;font-size:13px;color:var(--text-muted);min-width:44px;">Ziel ${idx + 1}:</span>
        <input type="text" class="form-input inp-ziel-text" data-idx="${idx}" placeholder="z. B. Schmerzfreies Gehen..." value="${escapeHtml(ziel.text || '')}" style="min-height:44px;flex:1;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:6px;padding:8px 12px;font-size:13px;">
      </div>
      ${(state.befundart === 'zwischen' || state.befundart === 'abschluss') ? `
        <div style="display:flex;align-items:center;gap:8px;padding-left:52px;flex-wrap:wrap;">
          <span style="font-size:12px;color:var(--text-muted);">Erreicht:</span>
          ${ZIEL_ERREICHT.map(ze => `
            <button type="button" class="btn btn-sm btn-ziel-erreicht" data-idx="${idx}" data-val="${escapeHtml(ze.id)}" style="min-height:44px;padding:0 12px;border-radius:6px;cursor:pointer;font-size:12px;${
              ziel.erreicht === ze.id
                ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
                : 'background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);'
            }">
              ${escapeHtml(ze.label)}
            </button>
          `).join('')}
        </div>
      ` : ''}
    `;

    box.querySelector('.inp-ziel-text').addEventListener('input', (e) => {
      state.ziele[idx].text = e.target.value;
    });

    box.querySelectorAll('.btn-ziel-erreicht').forEach(btn => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.val;
        state.ziele[idx].erreicht = state.ziele[idx].erreicht === val ? null : val;
        zeichneZieleBereich(host, state);
      });
    });

    zieleHost.appendChild(box);
  });

  zeichneZieleVorschlaege(host, state);
}

/**
 * Zeichnet Vorschlagschips fuer Ziele basierend auf den ausgewaehlten Regionen.
 */
function zeichneZieleVorschlaege(host, state) {
  const vorschlaegeHost = host.querySelector('#pdZielVorschlaegeChips');
  if (!vorschlaegeHost) return;
  vorschlaegeHost.innerHTML = '';

  const regKeys = Object.keys(state.regionen || {});
  const gesammelteVorschlaege = [];

  for (const rKey of regKeys) {
    const list = ZIEL_VORSCHLAEGE[rKey] || [];
    for (const v of list) {
      if (!gesammelteVorschlaege.includes(v)) gesammelteVorschlaege.push(v);
    }
  }

  if (gesammelteVorschlaege.length === 0) {
    vorschlaegeHost.innerHTML = '<span style="font-size:12px;color:var(--text-muted);">Wählen Sie oben Regionen aus, um Zielvorschläge zu erhalten.</span>';
    return;
  }

  for (const v of gesammelteVorschlaege) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm';
    btn.style.cssText = 'min-height:44px;padding:0 12px;border-radius:18px;cursor:pointer;font-size:12px;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);text-align:left;';
    btn.textContent = '+ ' + v;

    btn.addEventListener('click', () => {
      if (!Array.isArray(state.ziele)) state.ziele = [];
      // In erstes leeres Ziel eintragen oder an Ziel 1 anhaengen
      let targetZiel = state.ziele.find(z => !z.text || z.text.trim().length === 0);
      if (!targetZiel) {
        if (state.ziele.length < 3) {
          targetZiel = { text: '', erreicht: null };
          state.ziele.push(targetZiel);
        } else {
          targetZiel = state.ziele[0];
        }
      }
      targetZiel.text = v;
      zeichneZieleBereich(host, state);
    });

    vorschlaegeHost.appendChild(btn);
  }
}

/**
 * Zeichnet die Maßnahmen-Chips im Therapieplan.
 */
function zeichneMassnahmenChips(host, state) {
  const massHost = host.querySelector('#pdMassnahmenChipsHost');
  if (!massHost) return;
  massHost.innerHTML = '';

  for (const item of MASSNAHMEN) {
    const active = Array.isArray(state.therapieplan?.massnahmen) && state.therapieplan.massnahmen.includes(item.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm';
    btn.style.cssText = `min-height:44px;padding:0 14px;border-radius:22px;cursor:pointer;font-size:13px;${
      active
        ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
        : 'background:var(--bg-input);color:var(--text-main);border:1px solid var(--border);'
    }`;
    btn.textContent = item.label;

    btn.addEventListener('click', () => {
      if (!Array.isArray(state.therapieplan.massnahmen)) state.therapieplan.massnahmen = [];
      const idx = state.therapieplan.massnahmen.indexOf(item.id);
      if (idx >= 0) state.therapieplan.massnahmen.splice(idx, 1);
      else state.therapieplan.massnahmen.push(item.id);
      zeichneMassnahmenChips(host, state);
    });

    massHost.appendChild(btn);
  }
}

// M-15 / V-06 (Live-Gesamttest 10.12.2026): die Fehlerbox steht oben, das Pflichtfeld oft weit
// unten — ohne Hilfe musste man es suchen. Fehlertext → Feld, erstes vorhandenes Ziel gewinnt.
// Neutest 10.12.: beim leeren Erstbefund ist „Region“ der erste Fehler — darum auch Region,
// Datum und der Schmerzwert genau der Region, die der Text nennt (Anzeigename → id, „OSG/Fuß“ → OSG).
/** @type {Array<[RegExp, string[] | ((treffer: RegExpExecArray) => string[])]>} */
const FEHLER_FELD = [
  [/Region muss erfasst/, ['#pdRegionenChipsHost button', '#pdRegionenChipsHost']],
  [/Befunddatum/, ['#pdInpDatum']],
  [/NRS aktuell\) für Region (.+?) ist Pflicht/, (t) => {
    const reg = REGIONEN.find(r => r.label === t[1]);
    return reg ? [`.btn-nrs-akt-${reg.id}`] : [];
  }],
  [/Behandlungsziel/, ['.inp-ziel-text', '#pdZieleInputsHost']],
  [/Verlauf Pflicht/, ['#pdVerlaufChipsHost button', '#pdVerlaufChipsHost']],
  [/Folge-Verordnung/, ['#pdFolgeVoChipsHost button', '#pdFolgeVoChipsHost']],
];

/**
 * Feld zum ersten Befund-Fehler, sonst null (dann bleibt es bei der Fehlerbox).
 * @param {ParentNode} host
 * @param {string | undefined} fehler
 * @returns {HTMLElement | null}
 */
export function fehlerFeld(host, fehler) {
  for (const [muster, ziel] of FEHLER_FELD) {
    const t = muster.exec(fehler || '');
    if (!t) continue;
    for (const sel of typeof ziel === 'function' ? ziel(t) : ziel) {
      const el = /** @type {HTMLElement | null} */ (host.querySelector(sel));
      if (el) return el;
    }
    return null;
  }
  return null;
}

/**
 * Zeichnet Verlauf- und Folge-VO-Chips.
 */
function zeichneVerlaufChips(host, state) {
  const verlaufHost = host.querySelector('#pdVerlaufChipsHost');
  if (verlaufHost) {
    verlaufHost.innerHTML = '';
    for (const item of VERLAUF) {
      const active = state.verlauf === item.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.style.cssText = `min-height:44px;padding:0 16px;border-radius:6px;cursor:pointer;font-size:13px;font-weight:600;${
        active
          ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
          : 'background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);'
      }`;
      btn.textContent = item.label;

      btn.addEventListener('click', () => {
        state.verlauf = state.verlauf === item.id ? null : item.id;
        zeichneVerlaufChips(host, state);
      });

      verlaufHost.appendChild(btn);
    }
  }

  const folgeHost = host.querySelector('#pdFolgeVoChipsHost');
  if (folgeHost) {
    folgeHost.innerHTML = '';
    const optionen = [
      { id: 'ja', label: 'Ja, Folge-VO empfohlen' },
      { id: 'nein', label: 'Nein, keine Folge-VO erforderlich' },
    ];
    for (const opt of optionen) {
      const active = state.empfehlung?.folge_vo === opt.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm';
      btn.style.cssText = `min-height:44px;padding:0 16px;border-radius:6px;cursor:pointer;font-size:13px;font-weight:600;${
        active
          ? 'background:var(--primary);color:var(--on-accent, var(--bg-card-solid));border:1px solid var(--primary);'
          : 'background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);'
      }`;
      btn.textContent = opt.label;

      btn.addEventListener('click', () => {
        state.empfehlung.folge_vo = state.empfehlung.folge_vo === opt.id ? null : opt.id;
        zeichneVerlaufChips(host, state);
      });

      folgeHost.appendChild(btn);
    }
  }
}
