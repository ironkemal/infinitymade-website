/**
 * leistungen-ansicht.js — Praxisfreundliche Master-Detail-Ansicht für #panel-services
 * im neuen Design ([data-design="neu"]).
 *
 * Zweck:
 * - Empfang & Therapeut:innen erhalten eine ruhige Leseansicht (Nachschlagewerk:
 *   Preis, Dauer, Team, Raumausstattung, Online-Buchbarkeit, Kassen-Hinweise)
 *   ohne Fehlbedienungsrisiko und ohne Admin-Knöpfe.
 * - Inhaber:innen sehen zusätzlich den Reiter „Kassenleistungen (Vorlage)“,
 *   den Filter „Prüfbedarf“ sowie „+ Neue Leistung“ / „Bearbeiten“ / „Entfernen“,
 *   wobei alle bestehenden Formulare (#addServiceForm, #gkvServiceForm) und
 *   Speicher-/Löschpfade aus dashboard.js unverändert wiederverwendet werden.
 * - Im Alt-Design ([data-design="alt"]) bleibt das Panel vollständig unberührt.
 */
// @ts-ignore TS2307: tsc löst ?v=-Query nicht auf (Cache-Busting)
import { kostentraegerTyp, istOhneKasse } from './leistungen-liste.js?v=20261228zm';
// @ts-ignore TS2307
import { startHtml, zurStartHtml } from './start-ansicht.js?v=20261228zm';
// @ts-ignore TS2307
import { pruefLagen, SRV_LAGEN } from './leistungen-lagen.js?v=20261228zm';

const esc = (/** @type {any} */ s) => String(s ?? '').replace(/[&<>"']/g, c => /** @type {string} */ (({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]));

/** Praxissprachliche Kostenträger-Gruppen in Alltags-Reihenfolge. */
export const PRAXIS_GRUPPEN = [
  { key: 'gkv', label: 'Kasse (GKV)', short: 'Kasse', full: 'Gesetzliche Krankenkasse (GKV)' },
  { key: 'privat', label: 'Privat', short: 'Privat', full: 'Privatpatienten' },
  { key: 'selbstzahler', label: 'Selbstzahler', short: 'Selbstzahler', full: 'Selbstzahler (ohne Verordnung)' },
  { key: 'bg', label: 'BG (Unfall)', short: 'BG', full: 'Berufsgenossenschaft (BG)' },
  { key: 'intern', label: 'Intern', short: 'Intern', full: 'Interner Blocker (nicht für Patienten)' },
];

/**
 * Extrahiert aktive Dauer-/Preis-Stufen aus `price_config.durations`.
 * @param {any} leistung
 * @returns {Array<{ min: number, price: number }>}
 */
export function aktiveDauerStufen(leistung) {
  const cfg = leistung?.price_config?.durations;
  if (!cfg || typeof cfg !== 'object') return [];
  return Object.entries(cfg)
    .filter(([, v]) => v && v.active)
    .map(([k, v]) => ({ min: parseInt(k, 10), price: Number(v.price ?? 0) }))
    .filter(d => !Number.isNaN(d.min))
    .sort((a, b) => a.min - b.min);
}

/**
 * Prüft Einrichtungs-Lücken für Inhaber:innen (fehlender Preis, keine aktive Dauer
 * oder online buchbar ohne Raumausstattung).
 * @param {any} leistung
 * @returns {string[]}
 */
export function pruefbedarfFuerLeistung(leistung) {
  if (!leistung) return [];
  const typ = kostentraegerTyp(leistung);
  /** @type {string[]} */
  const hinweise = [];
  if (typ !== 'intern') {
    const stufen = aktiveDauerStufen(leistung);
    if (leistung.price_config?.durations) {
      if (!stufen.length) hinweise.push('Keine aktive Dauer ausgewählt.');
      else if (!stufen.some(d => d.price > 0)) hinweise.push('Es ist noch kein Preis hinterlegt.');
    } else if (!(Number(leistung.price) > 0)) {
      hinweise.push('Es ist noch kein Preis hinterlegt.');
    }
  }
  if (leistung.online_buchbar === true && (!Array.isArray(leistung.raum_ausstattung) || !leistung.raum_ausstattung.length)) {
    hinweise.push('Online buchbar, aber noch keine Raumausstattung zugeordnet.');
  }
  return hinweise;
}

/**
 * Kurztext für die Dauer-Angabe in der linken Liste.
 * @param {any} leistung
 * @param {any} [katalogEintrag]
 * @returns {string}
 */
export function formatDauerKurz(leistung, katalogEintrag = null) {
  const stufen = aktiveDauerStufen(leistung);
  if (stufen.length > 1) return stufen.map(d => `${d.min}'`).join(' · ');
  if (stufen.length === 1) return `${stufen[0].min} Min`;
  const dur = leistung?.duration_minutes ?? katalogEintrag?.duration;
  if (dur == null) return '—';
  const pat = katalogEintrag?.therapiezeit;
  return pat ? `${dur} Min (${pat}' Pat.)` : `${dur} Min`;
}

/**
 * Kurztext für den Preis in der linken Liste.
 * @param {any} leistung
 * @param {(v: number) => string} [formatEur]
 * @returns {string}
 */
export function formatPreisKurz(leistung, formatEur = (v) => `${Number(v).toFixed(2).replace('.', ',')} €`) {
  if (kostentraegerTyp(leistung) === 'intern') return 'Intern';
  const stufen = aktiveDauerStufen(leistung);
  if (stufen.length > 0) {
    const preise = stufen.map(d => d.price).filter(p => Number.isFinite(p));
    const minP = preise.length ? Math.min(...preise) : 0;
    if (minP <= 0 && !preise.some(p => p > 0)) return 'Preis fehlt';
    return stufen.length > 1 ? `ab ${formatEur(minP)}` : formatEur(minP);
  }
  const p = Number(leistung?.price);
  return p > 0 ? formatEur(p) : 'Preis fehlt';
}

/**
 * Ist die Leistung für die angegebene Mitarbeiter-ID freigegeben?
 * Leere `employee_services` bedeutet in Praxura „Alle Behandelnden“.
 * @param {any} leistung
 * @param {string | null | undefined} mitarbeiterId
 * @returns {boolean}
 */
export function istFuerMitarbeiterFreigegeben(leistung, mitarbeiterId) {
  const liste = leistung?.employee_services;
  if (!Array.isArray(liste) || liste.length === 0) return true;
  if (!mitarbeiterId) return false;
  return liste.some(es => String(es?.employee_id) === String(mitarbeiterId));
}

/**
 * Lesbare Teamnamen einer Leistung.
 * @param {any} leistung
 * @param {any[]} [teamMembers]
 * @returns {string[]}
 */
export function teamNamenFuerLeistung(leistung, teamMembers = []) {
  return (leistung?.employee_services || []).map((/** @type {any} */ es) => {
    const m = teamMembers.find(tm => String(tm.id) === String(es.employee_id));
    return m ? (m.business_name || m.email?.split('@')[0] || null) : null;
  }).filter(Boolean);
}

/**
 * Filtert Praxisleistungen für die Master-Detail-Ansicht.
 * @param {any[]} leistungen
 * @param {{ suche?: string, filter?: string, mitarbeiterId?: string | null, teamMembers?: any[], istInhaber?: boolean }} [opts]
 * @returns {any[]}
 */
export function filtereLeistungenAnsicht(leistungen = [], {
  suche = '',
  filter = 'alle',
  mitarbeiterId = null,
  teamMembers = [],
  istInhaber = false,
} = {}) {
  const q = String(suche || '').trim().toLowerCase();
  const f = String(filter || 'alle').trim().toLowerCase();
  return (leistungen || []).filter(l => {
    if (f === 'mine' && !istFuerMitarbeiterFreigegeben(l, mitarbeiterId)) return false;
    if (f === 'online' && l.online_buchbar !== true) return false;
    if (SRV_LAGEN[f] && !pruefLagen(l).includes(f)) return false;
    if (f === 'check' && (!istInhaber || !pruefbedarfFuerLeistung(l).length)) return false;
    if (['gkv', 'privat', 'selbstzahler', 'bg', 'intern'].includes(f) && kostentraegerTyp(l) !== f) return false;
    if (!q) return true;
    const felder = [
      l.title,
      l.code,
      l.gkv_position_nr,
      l.description,
      ...(Array.isArray(l.raum_ausstattung) ? l.raum_ausstattung : []),
      ...teamNamenFuerLeistung(l, teamMembers),
    ];
    return felder.some(v => v && String(v).toLowerCase().includes(q));
  });
}

/* ── Zustand & DOM-Steuerung (nur Browser, nur [data-design="neu"]) ─────────── */

/** @type {any} */
let letzteOpts = null;
let menueVerdrahtet = false;

const zustand = {
  tab: 'praxis',
  suche: '',
  filter: 'alle',
  katalogSuche: '',
  katalogFilter: 'alle',
  gewaehltId: /** @type {string | null} */ (null),
  mobilDetail: false,
  /** @type {any} */
  letzterAufruf: null,
};

let beobachterAktiv = false;
let formBeobachterAktiv = false;
let escapeGebunden = false;

const istNeuDesign = () => typeof document !== 'undefined' && document.documentElement.dataset.design === 'neu';

function sicherBackdrop() {
  if (typeof document === 'undefined') return null;
  let bd = document.getElementById('pxSrvFormBackdrop');
  if (!bd) {
    bd = document.createElement('div');
    bd.id = 'pxSrvFormBackdrop';
    bd.className = 'px-srv-form-backdrop';
    bd.hidden = true;
    bd.addEventListener('click', schliesseOffenesFormular);
    document.getElementById('panel-services')?.appendChild(bd);
  }
  return bd;
}

function schliesseOffenesFormular() {
  const addF = document.getElementById('addServiceForm');
  const gkvF = document.getElementById('gkvServiceForm');
  if (addF && !addF.hidden) document.getElementById('srvCancelBtn')?.click();
  if (gkvF && !gkvF.hidden) document.getElementById('gkvFormCancel')?.click();
}

function aktualisiereFormBackdrop() {
  const bd = document.getElementById('pxSrvFormBackdrop');
  if (!bd) return;
  if (!istNeuDesign()) { bd.hidden = true; return; }
  const addOffen = document.getElementById('addServiceForm')?.hidden === false;
  const gkvOffen = document.getElementById('gkvServiceForm')?.hidden === false;
  bd.hidden = !(addOffen || gkvOffen);
}

function bindeFormulareUndDesign() {
  if (typeof document === 'undefined') return;
  if (!beobachterAktiv && typeof MutationObserver === 'function') {
    beobachterAktiv = true;
    new MutationObserver(() => {
      if (!istNeuDesign()) {
        entferneNeuAnsicht();
      } else if (zustand.letzterAufruf) {
        renderLeistungenAnsicht(zustand.letzterAufruf);
      }
      aktualisiereFormBackdrop();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-design'] });
  }
  if (!formBeobachterAktiv && typeof MutationObserver === 'function') {
    formBeobachterAktiv = true;
    const obs = new MutationObserver(aktualisiereFormBackdrop);
    const addF = document.getElementById('addServiceForm');
    const gkvF = document.getElementById('gkvServiceForm');
    if (addF) obs.observe(addF, { attributes: true, attributeFilter: ['hidden'] });
    if (gkvF) obs.observe(gkvF, { attributes: true, attributeFilter: ['hidden'] });
  }
  if (!escapeGebunden) {
    escapeGebunden = true;
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && istNeuDesign()) {
        const panel = document.getElementById('panel-services');
        if (panel?.classList.contains('active')) schliesseOffenesFormular();
      }
    });
  }
}

function entferneNeuAnsicht() {
  if (typeof document === 'undefined') return;
  document.getElementById('pxLeistungenAnsicht')?.remove();
  document.getElementById('pxSrvFormBackdrop')?.remove();
  const neuBtn = document.getElementById('panelServicesNeuBtn');
  if (neuBtn) neuBtn.hidden = false;
  document.getElementById('panel-services')?.classList.remove('px-srv-neu-aktiv');
}

/**
 * Zeigt im Neu-Design eine klare Fehlermeldung mit Wiederholen-Knopf.
 * @param {() => unknown} neuLaden
 */
export function zeigeLeistungenFehlerNeu(neuLaden) {
  if (!istNeuDesign()) return;
  const panel = document.getElementById('panel-services');
  if (!panel) return;
  let host = document.getElementById('pxLeistungenAnsicht');
  if (!host) {
    host = document.createElement('div');
    host.id = 'pxLeistungenAnsicht';
    host.className = 'px-srv-root';
    panel.prepend(host);
  }
  panel.classList.add('px-srv-neu-aktiv');
  host.innerHTML = `
    <div class="px-srv-empty-card" role="alert">
      <h3>Leistungen konnten nicht geladen werden</h3>
      <p>Bitte prüfen Sie die Verbindung und versuchen Sie es erneut.</p>
      <button type="button" class="btn-primary" id="pxSrvRetryBtn">Erneut laden</button>
    </div>`;
  host.querySelector('#pxSrvRetryBtn')?.addEventListener('click', () => neuLaden && neuLaden());
}

/**
 * Zeichnet die neue Master-Detail-Ansicht in `#panel-services` (nur bei `data-design="neu"`).
 *
 * @param {{
 *   leistungen?: any[],
 *   katalog?: any[],
 *   teamMembers?: any[],
 *   formatEur?: (v: number) => string,
 *   istInhaber?: boolean,
 *   mitarbeiterId?: string | null,
 *   onNeu?: () => void,
 *   onBearbeiten?: (id: string) => void,
 *   onGkvEinrichten?: (code: string) => void,
 *   onLoeschen?: (id: string) => void,
 * }} opts
 */
export function renderLeistungenAnsicht(opts) {
  letzteOpts = opts;
  if (!menueVerdrahtet) {
    menueVerdrahtet = true;
    // Öffnen über die Menüleiste schlägt keine Leistung vor, wie auf den übrigen Seiten (verdrahteStart).
    document.addEventListener('click', (e) => {
      if (!(/** @type {HTMLElement} */ (e.target)).closest?.('.sidebar-item[data-panel="services"]')) return;
      Object.assign(zustand, { gewaehltId: null, mobilDetail: false, filter: 'alle' });
      if (document.getElementById('pxLeistungenAnsicht') && letzteOpts) renderLeistungenAnsicht(letzteOpts);
    }, true);
  }
  zustand.letzterAufruf = opts;
  bindeFormulareUndDesign();

  if (!istNeuDesign()) {
    entferneNeuAnsicht();
    return;
  }

  const panel = document.getElementById('panel-services');
  if (!panel) return;

  const {
    leistungen = [],
    katalog = [],
    teamMembers = [],
    formatEur = (/** @type {number} */ v) => `${Number(v || 0).toFixed(2).replace('.', ',')} €`,
    istInhaber = true,
    mitarbeiterId = null,
    onNeu,
    onBearbeiten,
    onGkvEinrichten,
    onLoeschen,
  } = opts || {};

  panel.classList.add('px-srv-neu-aktiv');
  sicherBackdrop();
  aktualisiereFormBackdrop();

  if (!istInhaber || !katalog.length) zustand.tab = 'praxis';

  let host = document.getElementById('pxLeistungenAnsicht');
  if (!host) {
    host = document.createElement('div');
    host.id = 'pxLeistungenAnsicht';
    host.className = 'px-srv-root';
    panel.prepend(host);
  }

  const headerHtml = `
    <div class="px-srv-header">
      <div>
        <h2>Leistungen</h2>
        <p class="px-srv-sub">${istInhaber
          ? 'Praxisleistungen, Kassen-Vorlagen, Preise, Räume und Teamzuordnung verwalten.'
          : 'Alle Behandlungen, Preise, Dauern, Räume und Kassen-Hinweise schnell nachschlagen.'}</p>
      </div>
      ${istInhaber ? '<button type="button" class="btn-primary" id="pxSrvNeuBtn">+ Neue Leistung</button>' : ''}
    </div>`;

  const katalogNachCode = new Map(katalog.map(k => [String(k.code), k]));
  const aktivImKatalog = katalog.filter(k => leistungen.some(l => l.gkv_position_nr === k.code)).length;
  const pruefAnzahl = istInhaber ? leistungen.filter(l => pruefbedarfFuerLeistung(l).length > 0).length : 0;

  // Reiter (nur Inhaber & wenn Kassen-Vorlage existiert)
  const tabsHtml = (istInhaber && katalog.length > 0) ? `
    <div class="px-srv-tabs" role="tablist" aria-label="Leistungsansicht">
      <button type="button" class="px-srv-tab" role="tab" data-px-tab="praxis" aria-selected="${zustand.tab === 'praxis'}">
        Praxisleistungen <span class="px-srv-badge num">${leistungen.length}</span>
      </button>
      <button type="button" class="px-srv-tab" role="tab" data-px-tab="katalog" aria-selected="${zustand.tab === 'katalog'}">
        Kassenleistungen (Vorlage) <span class="px-srv-badge num">${aktivImKatalog} / ${katalog.length}</span>
      </button>
    </div>` : '';

  if (zustand.tab === 'katalog') {
    const q = zustand.katalogSuche.trim().toLowerCase();
    const gefiltertKat = katalog.filter(k => {
      const aktiv = leistungen.some(l => l.gkv_position_nr === k.code);
      if (zustand.katalogFilter === 'aktiv' && !aktiv) return false;
      if (zustand.katalogFilter === 'offen' && aktiv) return false;
      if (!q) return true;
      return [k.title, k.kuerzel, k.code, k.hinweis].some(v => v && String(v).toLowerCase().includes(q));
    });

    host.innerHTML = `
      ${headerHtml}
      ${tabsHtml}
      <div class="px-srv-toolbar">
        <div class="px-srv-search-wrap">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input type="search" class="px-srv-search" id="pxSrvKatSuche" value="${esc(zustand.katalogSuche)}" placeholder="Kassenleistung oder Positionsnr. suchen…" aria-label="Kassen-Vorlagen durchsuchen" />
        </div>
        <div class="px-srv-filters" role="group" aria-label="Katalogstatus filtern">
          <button type="button" class="px-srv-pill" data-kat-filter="alle" aria-pressed="${zustand.katalogFilter === 'alle'}">Alle (${katalog.length})</button>
          <button type="button" class="px-srv-pill" data-kat-filter="aktiv" aria-pressed="${zustand.katalogFilter === 'aktiv'}">Im Angebot (${aktivImKatalog})</button>
          <button type="button" class="px-srv-pill" data-kat-filter="offen" aria-pressed="${zustand.katalogFilter === 'offen'}">Noch nicht übernommen</button>
        </div>
      </div>
      <div class="px-srv-catalog-card">
        <div class="px-srv-catalog-intro">
          <strong>Bundeseinheitliche Kassenleistungen (§ 125 SGB V).</strong>
          Übernehmen Sie benötigte Positionen in Ihre Praxisleistungen. Abrechnungshinweise bleiben dauerhaft sichtbar.
        </div>
        ${gefiltertKat.length ? gefiltertKat.map(k => {
          const vorhanden = leistungen.find(l => l.gkv_position_nr === k.code);
          const spanne = k.price_min != null && k.price_max != null && k.price_min !== k.price_max;
          const preisTxt = vorhanden
            ? formatEur(parseFloat(vorhanden.price || k.price))
            : (spanne ? `${formatEur(k.price_min)} – ${formatEur(k.price_max)}` : formatEur(k.price));
          const dauerTxt = k.duration == null
            ? '—'
            : `${k.duration_label || k.duration} Min${k.therapiezeit ? ` (${k.therapiezeit}' Pat.)` : ''}`;
          return `
            <div class="px-srv-catalog-row">
              <div class="px-srv-catalog-main">
                <div class="px-srv-item-title">${esc(k.title)}</div>
                <div class="px-srv-meta-line num">
                  ${esc(k.kuerzel)} <span class="px-srv-sep">·</span> Position ${esc(k.code)}
                  ${vorhanden ? '<span class="px-srv-sep">·</span> <span class="px-srv-dot-ok">Im Angebot</span>' : ''}
                </div>
                ${k.hinweis ? `<div class="px-srv-catalog-hint">${esc(k.hinweis)}</div>` : ''}
              </div>
              <div class="px-srv-catalog-tariff num">
                <strong>${esc(preisTxt)}</strong>
                <span>${esc(dauerTxt)}</span>
              </div>
              <div class="px-srv-catalog-act">
                ${vorhanden
                  ? `<button type="button" class="btn-ghost btn-sm px-srv-kat-btn" data-kat-open="${esc(vorhanden.id)}">Öffnen</button>`
                  : `<button type="button" class="btn-primary btn-sm px-srv-kat-btn" data-kat-adopt="${esc(k.code)}">Übernehmen</button>`}
              </div>
            </div>`;
        }).join('') : `
          <div class="px-srv-empty">
            <h3>Keine Kassen-Vorlage gefunden</h3>
            <p>Prüfen Sie Ihre Suche oder wählen Sie „Alle“.</p>
          </div>`}
      </div>`;

    bindeBasisEvents(host, opts);
    return;
  }

  // ── Ansicht 1: Praxisleistungen (Master-Detail) ──
  const pillListe = [{ id: 'alle', label: `Alle (${leistungen.length})`, warn: false }];
  for (const g of PRAXIS_GRUPPEN) {
    const cnt = leistungen.filter(l => kostentraegerTyp(l) === g.key).length;
    if (cnt > 0) pillListe.push({ id: g.key, label: `${g.short} (${cnt})`, warn: false });
  }
  if (leistungen.some(l => l.online_buchbar === true)) {
    pillListe.push({ id: 'online', label: 'Online buchbar', warn: false });
  }
  if (!istInhaber && mitarbeiterId) {
    pillListe.push({ id: 'mine', label: 'Für mich freigegeben', warn: false });
  } else if (istInhaber && pruefAnzahl > 0) {
    pillListe.push({ id: 'check', label: `Prüfbedarf (${pruefAnzahl})`, warn: true });
  }
  // Zeile der Startansicht: steht als eigener Knopf da, solange sie gilt.
  const lage = istInhaber ? SRV_LAGEN[zustand.filter] : undefined, lageZahl = lage ? leistungen.filter(l => pruefLagen(l).includes(zustand.filter)).length : 0;
  if (lage && lageZahl) pillListe.push({ id: zustand.filter, label: `${lage.titel} (${lageZahl})`, warn: !!lage.rot });
  if (!pillListe.some(p => p.id === zustand.filter)) zustand.filter = 'alle';

  const gefiltert = filtereLeistungenAnsicht(leistungen, {
    suche: zustand.suche,
    filter: zustand.filter,
    mitarbeiterId,
    teamMembers,
    istInhaber,
  });

  const gewaehlt = gefiltert.find(l => String(l.id) === String(zustand.gewaehltId)) || null;

  // Linke Liste
  let listeHtml = '';
  if (!leistungen.length) {
    listeHtml = `
      <div class="px-srv-empty">
        <h3>Noch keine Leistungen angelegt</h3>
        <p>${istInhaber ? 'Legen Sie Ihre erste Leistung an oder übernehmen Sie Positionen aus der Kassen-Vorlage.' : 'Die Praxisleitung hat noch keine Leistungen eingerichtet.'}</p>
        ${istInhaber ? '<button type="button" class="btn-primary btn-sm" id="pxSrvEmptyNewBtn">+ Neue Leistung</button>' : ''}
      </div>`;
  } else if (!gefiltert.length) {
    listeHtml = `
      <div class="px-srv-empty">
        <h3>Keine passende Leistung</h3>
        <p>Passen Sie Suche oder Filter an, um wieder alle Behandlungen zu sehen.</p>
        <button type="button" class="btn-ghost btn-sm" id="pxSrvResetBtn">Filter zurücksetzen</button>
      </div>`;
  } else {
    for (const g of PRAXIS_GRUPPEN) {
      const eintraege = gefiltert
        .filter(l => kostentraegerTyp(l) === g.key)
        .sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'de'));
      if (!eintraege.length) continue;

      listeHtml += `<div class="px-srv-group-head"><span>${esc(g.label)}</span><span class="num">${eintraege.length}</span></div>`;
      for (const l of eintraege) {
        const kat = l.gkv_position_nr ? katalogNachCode.get(String(l.gkv_position_nr)) : null;
        const aktiv = String(l.id) === String(zustand.gewaehltId);
        const warns = istInhaber ? pruefbedarfFuerLeistung(l) : [];
        /** @type {string[]} */
        const sub = [];
        if (l.code) sub.push(esc(l.code));
        if (l.online_buchbar === true) sub.push('<span class="px-srv-dot-ok">Online</span>');
        if (Array.isArray(l.raum_ausstattung) && l.raum_ausstattung.length) {
          const r0 = l.raum_ausstattung[0];
          sub.push(esc(l.raum_ausstattung.length > 1 ? `${r0} +${l.raum_ausstattung.length - 1}` : r0));
        }
        if (warns.length) sub.push('<span class="px-srv-dot-warn">Prüfen</span>');

        listeHtml += `
          <button type="button" class="px-srv-row" data-px-srv-id="${esc(l.id)}" aria-current="${aktiv}">
            <span class="px-srv-color" style="background:${esc(l.color || '#22c55e')}" aria-hidden="true"></span>
            <span class="px-srv-row-title">${esc(l.title)}</span>
            <span class="px-srv-row-price num">${esc(formatPreisKurz(l, formatEur))}</span>
            <span class="px-srv-row-sub">${sub.join(' <span class="px-srv-sep">·</span> ')}</span>
            <span class="px-srv-row-dur num">${esc(formatDauerKurz(l, kat))}</span>
          </button>`;
      }
    }
  }

  // Rechter Praxis-Steckbrief
  const detailHtml = gewaehlt
    ? zurStartHtml() + baueSteckbriefHtml(gewaehlt, {
        kat: gewaehlt.gkv_position_nr ? katalogNachCode.get(String(gewaehlt.gkv_position_nr)) : null,
        teamMembers,
        formatEur,
        istInhaber,
      })
    : `<div class="ga-start">${startHtml({
        titel: 'Leistungen im Überblick',
        unter: !leistungen.length ? 'Aus den Leistungen entstehen Termine, Online-Anfragen und Rechnungen.' : 'Links eine Behandlung wählen: Preis, Dauer, Team, Raum und Hinweise stehen dann hier.',
        zeilen: istInhaber && leistungen.length ? Object.entries(SRV_LAGEN).map(([k, s]) => ({ schluessel: k, titel: s.titel, text: s.text, rot: s.rot, zahl: leistungen.filter(l => pruefLagen(l).includes(k)).length })) : [],
        fakten: PRAXIS_GRUPPEN.map(g => [g.full, leistungen.filter(l => kostentraegerTyp(l) === g.key).length || null]),
        faktenTitel: 'Eingerichtet', aktiv: zustand.filter, ruhig: 'Alle Leistungen haben Dauer und Preis.',
      })}</div>`;

  host.innerHTML = `
    ${headerHtml}
    ${tabsHtml}
    <div class="px-srv-toolbar">
      <div class="px-srv-search-wrap">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" class="px-srv-search" id="pxSrvSuche" value="${esc(zustand.suche)}" placeholder="Leistung, Kürzel oder Raum suchen…" aria-label="Leistungen durchsuchen" />
      </div>
      <div class="px-srv-filters" role="group" aria-label="Leistungen filtern">
        ${pillListe.map(p => `
          <button type="button" class="px-srv-pill" data-px-filter="${esc(p.id)}" aria-pressed="${zustand.filter === p.id}">
            ${p.warn ? '<span class="px-srv-pill-warn" aria-hidden="true"></span>' : ''}${esc(p.label)}
          </button>`).join('')}
      </div>
    </div>
    <div class="px-srv-workspace ${zustand.mobilDetail && gewaehlt ? 'px-srv-mobile-detail ga--auf' : ''}">
      <div class="px-srv-list" role="region" aria-label="Leistungsliste">${listeHtml}</div>
      <div class="px-srv-detail" role="region" aria-label="Leistungsdetails" aria-live="polite">${detailHtml}</div>
    </div>
    ${istInhaber ? '<p class="px-srv-nur-computer">Leistungen und Preise ändern Sie am Computer.</p>' : ''}`;

  bindeBasisEvents(host, opts);
}

/**
 * Baut den lesbaren Praxis-Steckbrief für die rechte Spalte.
 * @param {any} l
 * @param {{ kat: any, teamMembers: any[], formatEur: (v: number) => string, istInhaber: boolean }} ctx
 */
function baueSteckbriefHtml(l, { kat, teamMembers, formatEur, istInhaber }) {
  const typ = kostentraegerTyp(l);
  const gruppe = PRAXIS_GRUPPEN.find(g => g.key === typ) || PRAXIS_GRUPPEN[1];
  const warns = istInhaber ? pruefbedarfFuerLeistung(l) : [];
  const stufen = aktiveDauerStufen(l);
  const namen = teamNamenFuerLeistung(l, teamMembers);
  const raeume = Array.isArray(l.raum_ausstattung) ? l.raum_ausstattung : [];

  /** @type {string[]} */
  const meta = [gruppe.full];
  if (l.code) meta.push(`Kürzel ${l.code}`);
  if (l.gkv_position_nr && !istOhneKasse(typ)) meta.push(`Position ${l.gkv_position_nr}`);

  let tarifHtml = '';
  if (typ === 'intern') {
    tarifHtml = `
      <div class="px-srv-tariff">
        <div class="px-srv-tariff-label">Kalender-Blocker</div>
        <div class="px-srv-tariff-row"><span class="px-srv-tariff-time num">${l.duration_minutes || 30} Minuten</span></div>
        <div class="px-srv-tariff-note">Keine Abrechnung — erscheint nicht in der Patientenauswahl.</div>
      </div>`;
  } else if (stufen.length > 0) {
    tarifHtml = `
      <div class="px-srv-tariff">
        <div class="px-srv-tariff-label">Preis &amp; Dauer${stufen.length > 1 ? ' (mehrere Optionen)' : ''}</div>
        <div class="px-srv-tiers">
          ${stufen.map(d => `
            <div class="px-srv-tier">
              <span class="num">${d.min} Minuten</span>
              <strong class="num">${d.price > 0 ? esc(formatEur(d.price)) : 'Noch kein Preis'}</strong>
            </div>`).join('')}
        </div>
      </div>`;
  } else {
    const p = Number(l.price);
    const dur = l.duration_minutes ?? kat?.duration;
    const spanne = kat && kat.price_min != null && kat.price_max != null && kat.price_min !== kat.price_max;
    /** @type {string[]} */
    const notizen = [];
    if (kat?.therapiezeit && dur) notizen.push(`Kalenderzeit ${dur} Min · davon ${kat.therapiezeit} Min direkt am Patienten`);
    if (typ === 'gkv') {
      notizen.push(spanne
        ? `Zulässige Kassen-Spanne: ${formatEur(kat.price_min)} – ${formatEur(kat.price_max)}`
        : 'Bundeseinheitlicher Kassentarif (§\u00A0125\u00A0SGB\u00A0V)');
    }
    tarifHtml = `
      <div class="px-srv-tariff">
        <div class="px-srv-tariff-label">Preis &amp; Dauer</div>
        <div class="px-srv-tariff-row">
          <span class="px-srv-tariff-price num">${p > 0 ? esc(formatEur(p)) : 'Noch kein Preis'}</span>
          <span class="px-srv-tariff-time num">${dur != null ? `${dur} Minuten` : '—'}</span>
        </div>
        ${notizen.length ? `<div class="px-srv-tariff-note">${notizen.map(esc).join(' · ')}</div>` : ''}
      </div>`;
  }

  /** @type {string[]} */
  const hinweisTeile = [];
  if (kat?.hinweis) hinweisTeile.push(kat.hinweis);
  if (l.required_certificate) hinweisTeile.push(`Zertifikatspflicht: ${l.required_certificate}`);

  const onlineText = l.online_buchbar === true
    ? '<span class="px-srv-dot-ok">Ja — Patienten können online anfragen</span>'
    : 'Nein — nur telefonisch oder am Empfang';

  return `
    <button type="button" class="px-srv-back ga-zurueck" id="pxSrvBackBtn">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
      Alle Leistungen
    </button>

    <div class="px-srv-detail-head">
      <div class="px-srv-detail-title-wrap">
        <span class="px-srv-detail-dot" style="background:${esc(l.color || '#22c55e')}" aria-hidden="true"></span>
        <div>
          <h3 class="px-srv-detail-title">${esc(l.title)}</h3>
          <div class="px-srv-meta-line num">${meta.map(esc).join(' <span class="px-srv-sep">·</span> ')}</div>
        </div>
      </div>
      ${istInhaber ? `
        <div class="px-srv-detail-acts">
          <button type="button" class="btn-ghost btn-sm" id="pxSrvEditBtn" data-id="${esc(l.id)}" data-gkv="${esc(kat ? l.gkv_position_nr : '')}">Bearbeiten</button>
          <button type="button" class="btn-ghost btn-sm px-srv-del-link" id="pxSrvDelBtn" data-id="${esc(l.id)}">Entfernen</button>
        </div>` : ''}
    </div>

    ${warns.length ? `
      <div class="px-srv-notice" role="status">
        <svg class="px-srv-notice-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4M12 17h.01"/></svg>
        <div>
          <strong>Prüfbedarf für die Einrichtung</strong>
          <span>${warns.map(esc).join(' ')}</span>
        </div>
      </div>` : ''}

    ${tarifHtml}

    <dl class="px-srv-dl">
      <dt>Wer führt durch?</dt>
      <dd>${namen.length ? esc(namen.join(', ')) : 'Alle Behandelnden der Praxis'}</dd>

      <dt>Raum &amp; Ausstattung</dt>
      <dd>${raeume.length ? esc(raeume.join(', ')) : 'Keine besondere Ausstattung nötig'}</dd>

      <dt>Online buchbar</dt>
      <dd>${onlineText}</dd>

      ${l.description ? `<dt>Beschreibung</dt><dd>${esc(l.description)}</dd>` : ''}
    </dl>

    ${hinweisTeile.length ? `
      <div class="px-srv-notice">
        <svg class="px-srv-notice-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>
        <div>
          <strong>Wichtiger Hinweis für Empfang &amp; Abrechnung</strong>
          <span>${hinweisTeile.map(esc).join(' · ')}</span>
        </div>
      </div>` : ''}

    ${!istInhaber ? `
      <div class="px-srv-readonly-note">
        Leseansicht für Empfang &amp; Team — Änderungen an Preisen, Räumen und Zuordnungen nimmt die Praxisleitung vor.
      </div>` : ''}`;
}

/**
 * Verdrahtet alle Events der gerenderten Ansicht.
 * @param {HTMLElement} host
 * @param {any} opts
 */
function bindeBasisEvents(host, opts) {
  host.querySelectorAll('[data-px-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      zustand.tab = /** @type {HTMLElement} */ (btn).dataset.pxTab || 'praxis';
      zustand.mobilDetail = false;
      renderLeistungenAnsicht(opts);
    });
  });

  const sucheEl = /** @type {HTMLInputElement | null} */ (host.querySelector('#pxSrvSuche'));
  sucheEl?.addEventListener('input', (ev) => {
    const target = /** @type {HTMLInputElement} */ (ev.target);
    const pos = target.selectionStart;
    zustand.suche = target.value || '';
    renderLeistungenAnsicht(opts);
    const neuInput = /** @type {HTMLInputElement | null} */ (document.getElementById('pxSrvSuche'));
    if (neuInput) { neuInput.focus(); if (pos != null) neuInput.setSelectionRange(pos, pos); }
  });

  const katSucheEl = /** @type {HTMLInputElement | null} */ (host.querySelector('#pxSrvKatSuche'));
  katSucheEl?.addEventListener('input', (ev) => {
    const target = /** @type {HTMLInputElement} */ (ev.target);
    const pos = target.selectionStart;
    zustand.katalogSuche = target.value || '';
    renderLeistungenAnsicht(opts);
    const neuInput = /** @type {HTMLInputElement | null} */ (document.getElementById('pxSrvKatSuche'));
    if (neuInput) { neuInput.focus(); if (pos != null) neuInput.setSelectionRange(pos, pos); }
  });

  host.querySelectorAll('[data-px-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      zustand.filter = /** @type {HTMLElement} */ (btn).dataset.pxFilter || 'alle';
      renderLeistungenAnsicht(opts);
    });
  });

  host.querySelectorAll('[data-kat-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      zustand.katalogFilter = /** @type {HTMLElement} */ (btn).dataset.katFilter || 'alle';
      renderLeistungenAnsicht(opts);
    });
  });

  host.querySelectorAll('[data-ga-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      zustand.filter = /** @type {HTMLElement} */ (btn).dataset.gaFilter || 'alle';
      zustand.suche = '';
      renderLeistungenAnsicht(opts);
      /** @type {HTMLElement | null} */ (document.querySelector('#pxLeistungenAnsicht [data-px-srv-id]'))?.focus({ preventScroll: true });
    });
  });
  host.querySelector('[data-ga-start]')?.addEventListener('click', () => {
    zustand.gewaehltId = null;
    zustand.mobilDetail = false;
    renderLeistungenAnsicht(opts);
    /** @type {HTMLElement | null} */ (document.querySelector('#pxLeistungenAnsicht .ga-start h2'))?.focus({ preventScroll: true });
  });

  const zeilen = /** @type {HTMLElement[]} */ ([...host.querySelectorAll('[data-px-srv-id]')]);
  zeilen.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      zustand.gewaehltId = btn.dataset.pxSrvId || null;
      zustand.mobilDetail = true;
      renderLeistungenAnsicht(opts);
    });
    btn.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown' && zeilen[idx + 1]) {
        ev.preventDefault();
        zustand.gewaehltId = zeilen[idx + 1].dataset.pxSrvId || null;
        renderLeistungenAnsicht(opts);
        /** @type {HTMLElement | null} */ (document.querySelector(`[data-px-srv-id="${CSS.escape(zustand.gewaehltId || '')}"]`))?.focus();
      } else if (ev.key === 'ArrowUp' && zeilen[idx - 1]) {
        ev.preventDefault();
        zustand.gewaehltId = zeilen[idx - 1].dataset.pxSrvId || null;
        renderLeistungenAnsicht(opts);
        /** @type {HTMLElement | null} */ (document.querySelector(`[data-px-srv-id="${CSS.escape(zustand.gewaehltId || '')}"]`))?.focus();
      }
    });
  });

  host.querySelector('#pxSrvBackBtn')?.addEventListener('click', () => {
    zustand.mobilDetail = false;
    renderLeistungenAnsicht(opts);
  });

  host.querySelector('#pxSrvResetBtn')?.addEventListener('click', () => {
    zustand.suche = '';
    zustand.filter = 'alle';
    renderLeistungenAnsicht(opts);
  });

  host.querySelector('#pxSrvNeuBtn')?.addEventListener('click', () => opts?.onNeu && opts.onNeu());
  host.querySelector('#pxSrvEmptyNewBtn')?.addEventListener('click', () => opts?.onNeu && opts.onNeu());

  host.querySelector('#pxSrvEditBtn')?.addEventListener('click', (ev) => {
    const el = /** @type {HTMLElement} */ (ev.currentTarget);
    if (el.dataset.gkv && opts?.onGkvEinrichten) {
      opts.onGkvEinrichten(el.dataset.gkv);
    } else if (el.dataset.id && opts?.onBearbeiten) {
      opts.onBearbeiten(el.dataset.id);
    }
  });

  host.querySelector('#pxSrvDelBtn')?.addEventListener('click', (ev) => {
    const id = /** @type {HTMLElement} */ (ev.currentTarget).dataset.id;
    if (id && opts?.onLoeschen) opts.onLoeschen(id);
  });

  host.querySelectorAll('[data-kat-adopt]').forEach(btn => {
    btn.addEventListener('click', () => {
      const code = /** @type {HTMLElement} */ (btn).dataset.katAdopt;
      if (code && opts?.onGkvEinrichten) opts.onGkvEinrichten(code);
    });
  });

  host.querySelectorAll('[data-kat-open]').forEach(btn => {
    btn.addEventListener('click', () => {
      zustand.tab = 'praxis';
      zustand.gewaehltId = /** @type {HTMLElement} */ (btn).dataset.katOpen || null;
      zustand.filter = 'alle'; zustand.suche = '';   // sonst kann der Filter das Ziel verstecken
      zustand.mobilDetail = true;
      renderLeistungenAnsicht(opts);
    });
  });
}
