/**
 * patientenkarte.js — Kopf der Patientenakte: Stammdaten und Verlauf.
 *
 * Warum es das gibt
 * ─────────────────
 * Zwei Beobachtungen aus dem Beta-Gespräch (12.08.2026):
 *
 *   Kemal: „Patientenkarte ist immer noch vom alten geblieben, wir müssen
 *           mit neuen … würde ich nicht alles zeigen, sondern nur Datum und
 *           was du gemacht hast."
 *   Beta-2: „Genau, und wenn ich anklicke, dass automatisch die Maske,
 *            dass ich dorthin gehe."
 *
 * Der Kopf zeigte zwölf gleich gewichtete Felder — darunter „Entfernung",
 * „Fahrzeit" und den alten CRM-Status. In einer Behandlung braucht niemand
 * die Fahrzeit; gebraucht werden Name, Geburtsdatum, Kasse, Versichertennummer.
 * Der Rest hat den Blick verdünnt.
 *
 * Neu daneben: der **Verlauf** — eine Zeile je Ereignis, nur Datum und was
 * passiert ist, neueste zuerst. Ein Klick springt in die zuständige Maske.
 * Bisher musste man dafür durch zehn Reiter blättern und selbst zusammenlegen,
 * was wann war.
 *
 * Was hier NICHT passiert
 * ───────────────────────
 * Kein Schreiben. Diese Datei liest und zeigt. Die Reiter (Notizen, Anamnese,
 * Rezepte, …) bleiben, wo sie sind — der Verlauf ist der Einstieg, nicht ihr
 * Ersatz.
 */

'use strict';

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { zeigeBezugspersonen } from './bezugspersonen.js?v=20261229bez';
import { geschlechtLabel } from './geschlecht.js?v=20260816';
import { zeigeVerordnungsUebersicht } from './verordnung-uebersicht.js?v=20261231ak2';
import { mountBehandlungsbestaetigung } from './behandlungsbestaetigung.js?v=20260930x';
import { leadGeburtsdatum, leadHausbesuch, normalisiereBehandlungsort } from './lead-felder.js?v=20261229ort';
import { fehlerHtml, zeigeFehler } from './liste-werkzeug.js?v=20261225bt2';
import { mitFehlerMelder } from './kopf-dokumente.js?v=20261231ak2';
import { datumDe } from './datum.js?v=20261001a';
import { setzePersonenBild } from './personen-bild.js?v=20261225dk2';
import { zeilenBlock } from './person-bloecke.js?v=20261225zt1';
import { merkeZuletztPatient } from './patient-zuletzt.js?v=20261226p1a';
import { rufnameVon, zeigeVerstorbenHinweis } from './patient-stammdaten.js?v=20261231ak2';

const DE = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/* ═══════════════════════════════════════════════════════════════════════════
   Stammdaten-Kopf
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Altes Design: gleich große Kästchen. Neues Design: drei Blöcke (Person, Versicherung, Kontakt), siehe zeichneBloecke.
 * @param {HTMLElement} grid       Zielelement (#pdInfoGrid)
 * @param {object} lead            Patient aus `leads`
 * @param {object} deps            { name: (lead)=>string, icons: {car} }
 */
export function renderStammdaten(grid, lead, deps = {}) {
  if (!grid) return;
  zeigeVerstorbenHinweis(grid, lead, deps).catch(e => console.warn('[akte] Termine nach Sterbetag', e));
  const ruf = rufnameVon(lead);
  const md = lead.metadata || {};
  const name = deps.name ? deps.name(lead) : `${lead.first_name || ''} ${lead.last_name || ''}`.trim();

  const geburt = leadGeburtsdatum(lead) || '';
  const alter = berechneAlter(geburt);
  const adresse = [lead.street, [lead.plz, lead.city].filter(Boolean).join(' ')]
    .filter(Boolean).join(', ') || '—';

  // Festnetz und Handy stehen getrennt in der Akte (seit 14.08.2026) — hier
  // in einer Zeile, aber beschriftet, damit erkennbar bleibt welche Nummer
  // welche ist.
  const tel = [
    lead.phone ? `${esc(lead.phone)} <span style="color:var(--text-muted);font-size:11px;">Festnetz</span>` : null,
    lead.handy ? `${esc(lead.handy)} <span style="color:var(--text-muted);font-size:11px;">Handy</span>` : null,
  ].filter(Boolean).join('<br>') || '—';

  // Beschriftung kommt aus module/geschlecht.js — die eine Stelle, an der die
  // Kodierung m/f/d festgelegt ist. Vorher stand hier eine eigene Tabelle.
  const sex = geschlechtLabel(lead.geschlecht || md.geschlecht);

  if (document.documentElement.dataset.design === 'neu') { zeichneBloecke(grid, lead, { geburt, alter, sex, adresse, auto: deps.icons?.car || '' }); return; }

  // Reihenfolge = Häufigkeit im Gebrauch. Die frühere Karte zeigte
  // Entfernung, Fahrzeit und den CRM-Status gleichrangig neben dem Namen;
  // die ersten beiden gehören zur Fahrtenplanung, der dritte existiert nicht
  // mehr (siehe module/abrechnungsstatus.js).
  const felder = [
    // Patienten-Nr. steht ganz oben, weil die Belegnummer der Verordnungen
    // (<Patienten-Nr.>-<Verordnungs-Nr.>) darauf aufbaut — wer eine Kassen-
    // rueckmeldung "12-3" in der Hand hat, sucht hier die 12.
    ['Patienten-Nr.', lead.patientennummer != null
      ? `<span style="font-family:monospace;font-weight:600;">${esc(lead.patientennummer)}</span>`
      : '—'],
    ['Name', esc(name) || '—'],
    ...(ruf ? [['Rufname', esc(ruf)]] : []),
    ['Geburtsdatum', geburt ? `${datumDe(geburt, '—')}${alter ? ` <span style="color:var(--text-muted);font-size:11px;">${alter} J.</span>` : ''}` : '—'],
    ['Geschlecht', esc(sex)],
    ['Krankenkasse', esc(lead.krankenkasse || md.krankenkasse || '—')],
    ['Versicherten-Nr.', esc(lead.versichertennummer || md.krankenkassennummer || '—')],
    ['Telefon', tel],
    ['E-Mail', esc(lead.email || '—')],
    ['Adresse', esc(adresse)],
  ];

  if (leadHausbesuch(lead)) {
    const auto = deps.icons?.car
      ? `<span class="svg-icon" style="width:14px;height:14px;display:inline-flex;">${deps.icons.car}</span> `
      : '';
    const weg = lead.distance_km != null
      ? ` <span style="color:var(--text-muted);font-size:11px;">${Number(lead.distance_km).toFixed(1)} km${lead.duration_min != null ? ` · ${lead.duration_min} min` : ''}</span>`
      : '';
    felder.push(['Hausbesuch', `${auto}Ja${weg}`]);
  }
  const ort = normalisiereBehandlungsort(lead.behandlungsort);
  if (ort) felder.push(['Behandlungsort', esc(ort)]);
  if (lead.rechnung_an_name) felder.push(['Rechnung an', esc(lead.rechnung_an_name)]);

  grid.innerHTML = felder.map(([label, wert]) => `
    <div>
      <div style="color:var(--text-muted);font-size:11px;text-transform:uppercase;letter-spacing:.5px;">${label}</div>
      <div style="font-weight:500;display:flex;align-items:center;gap:4px;flex-wrap:wrap;">${wert}</div>
    </div>`).join('');
}

/**
 * Kopf der Akte im neuen Design: Bild am Namen, darunter drei benannte Blöcke. Der Name steht schon in der
 * Fensterzeile und wird nicht wiederholt. Telefon und E-Mail sind Links. Fehlt etwas, steht dort „—“: Die Lücke soll auffallen.
 * @param {HTMLElement} grid
 * @param {any} lead
 * @param {{ geburt: string, alter: number|null, sex: string, adresse: string, auto: string }} o
 */
function zeichneBloecke(grid, lead, { geburt, alter, sex, adresse, auto }) {
  const md = lead.metadata || {};
  setzePersonenBild(document.getElementById('pdModalTitle'), lead);
  const leise = (/** @type {string} */ t) => ` <span class="pk-leise">${t}</span>`;
  const ruf = (/** @type {string|null|undefined} */ nr, /** @type {string} */ art) => nr ? `<a href="tel:${esc(String(nr).replace(/[^\d+]/g, ''))}">${esc(nr)}</a>${leise(art)}` : '';
  const km = lead.distance_km != null ? leise(`${Number(lead.distance_km).toFixed(1).replace('.', ',')} km${lead.duration_min != null ? ` · ${esc(lead.duration_min)} Min.` : ''}`) : '';
  /** @type {Array<[import('./person-bloecke.js').BlockArt, string, Array<[string, string]>]>} */
  const bloecke = [
    ['person', 'Person', [
      ...(rufnameVon(lead) ? /** @type {Array<[string, string]>} */ ([['Rufname', esc(rufnameVon(lead))]]) : []),
      ['Geboren', geburt ? `${datumDe(geburt, '—')}${alter !== null ? leise(`${alter} Jahre`) : ''}` : ''],
      ['Geschlecht', esc(sex)],
      ['Patienten-Nr.', lead.patientennummer != null ? esc(lead.patientennummer) : ''],
    ]],
    ['versicherung', 'Versicherung', [
      ['Krankenkasse', esc(lead.krankenkasse || md.krankenkasse || '')],
      ['Versicherten-Nr.', esc(lead.versichertennummer || md.krankenkassennummer || '')],
    ]],
    ['kontakt', 'Kontakt', [
      ['Telefon', [ruf(lead.phone, 'Festnetz'), ruf(lead.handy, 'Handy')].filter(Boolean).join('<br>')],
      ['E-Mail', lead.email ? `<a href="mailto:${esc(lead.email)}">${esc(lead.email)}</a>` : ''],
      ['Adresse', esc(adresse === '—' ? '' : adresse)],
      ...(leadHausbesuch(lead) ? /** @type {Array<[string, string]>} */ ([['Hausbesuch', `${auto ? `<span class="svg-icon pk-auto">${auto}</span>` : ''}Ja${km}`]]) : []),
      ...(normalisiereBehandlungsort(lead.behandlungsort) ? /** @type {Array<[string, string]>} */ ([['Behandlungsort', esc(normalisiereBehandlungsort(lead.behandlungsort))]]) : []),
      ...(lead.rechnung_an_name ? /** @type {Array<[string, string]>} */ ([['Rechnung an', esc(lead.rechnung_an_name)]]) : []),
    ]],
  ];
  grid.innerHTML = bloecke.map(([art, titel, zeilen]) => zeilenBlock(art, titel, zeilen)).join('');
}

function berechneAlter(iso) {
  if (!iso) return null;
  const g = new Date(iso);
  if (isNaN(g)) return null;
  const heute = new Date();
  let a = heute.getFullYear() - g.getFullYear();
  const m = heute.getMonth() - g.getMonth();
  if (m < 0 || (m === 0 && heute.getDate() < g.getDate())) a--;
  return a >= 0 && a < 130 ? a : null;
}

/* ═══════════════════════════════════════════════════════════════════════════
   Verlauf
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Alle datierten Ereignisse eines Patienten, neueste zuerst.
 *
 * Eine Abfrage je Quelle, parallel. Fehlschläge einzelner Quellen werden
 * geschluckt: ein Verlauf ohne Rechnungen ist brauchbar, eine leere Karte
 * wegen einer fehlenden Tabelle nicht.
 *
 * @returns {Promise<Array<{datum:string, art:string, text:string, ziel:string, id:string}>>}
 */
export async function ladeVerlauf(sb, ownerId, leadId, { mitNotizen = false } = {}) {
  const frag = (p) => p.then(r => r.data || []).catch(() => []);

  // Achtung Spaltennamen (gegen db/SCHEMA.sql geprüft, nicht geraten):
  //   • `podologie_behandlungen` hat KEIN lead_id — die Behandlung hängt an der
  //     Verordnung. Deshalb erst die Verordnungen, dann deren Behandlungen.
  //   • `pat_fussbefund` heisst lead_id und datiert über `erstellt_am`.
  //   • `bookings` führt keinen Leistungsnamen, nur `service_id` → Join.
  //
  // Seit 04.09.2026 EIN Verordnungstopf (`prescriptions`, patient_id):
  // EINE Abfrage statt zwei getrennter (`verordnungen` + `prescriptions`).
  // Zwei Abfragen auf dieselbe Tabelle hätten dieselbe podologische Zeile
  // zweimal in den Verlauf gesetzt — einmal als „Verordnung", einmal als
  // „Rezept". `therapie_bereich` trennt die beiden Zweige unten.
  const [termine, alleRx, befunde, doku] = await Promise.all([
    frag(sb.from('bookings')
      // `cancellation_reason` traegt beim no_show den Grund, den der Anwender im
      // Absagegrund-Dialog eingetippt hat (dieselbe Spalte wie bei der Absage —
      // ein zweites Feld haette nur zwei Orte fuer denselben Satz geschaffen).
      // Die Akte ist die einzige Stelle, an der er spaeter wieder auftaucht.
      // Die Sitzungsnotiz aus „Sitzung abschließen“ stand bis 24.12.2026 nur in der Tabelle, in
      // keiner Ansicht. Sie kommt nur mit, wenn die Rolle Notizen sehen darf (`mitNotizen`).
      .select('id, start_time, status, cancellation_reason, services:service_id (title)' + (mitNotizen ? ', prescription_sessions (notes)' : ''))
      .eq('owner_id', ownerId).eq('lead_id', leadId)
      .neq('status', 'cancelled')
      .order('start_time', { ascending: false }).limit(50)),
    frag(sb.from('prescriptions')
      .select('id, ausstellungsdatum, diagnosegruppe, status, rezeptart, therapie_bereich')
      .eq('owner_id', ownerId).eq('patient_id', leadId)
      .order('ausstellungsdatum', { ascending: false }).limit(50)),
    // `ist_aktuell`: seit der Versionierung (30.08.2026) liegen Korrekturen als
    // eigene Zeilen daneben. Ohne den Filter stünde derselbe Befund mehrfach im
    // Verlauf — die Zeitleiste zeigt Ereignisse, nicht Schreibvorgänge.
    frag(sb.from('pat_fussbefund')
      .select('id, erstellt_am')
      .eq('owner_id', ownerId).eq('lead_id', leadId)
      .eq('ist_aktuell', true).is('storniert_am', null)   // 0168: Storno ist kein Ereignis
      .order('erstellt_am', { ascending: false }).limit(50)),
    // Zeitleiste „Dokumentation“ (0190). Einträge mit Termin stehen beim Termin, die übrigen als eigene Zeile.
    mitNotizen ? frag(sb.from('behandlungsnotizen')
      .select('id, booking_id, datum, text')
      .eq('owner_id', ownerId).eq('lead_id', leadId)
      .eq('ist_aktuell', true).is('storniert_am', null)
      .order('created_at', { ascending: false }).limit(200)) : [],
  ]);
  const beimTermin = (id) => doku.filter(n => n.booking_id === id).reverse().map(n => n.text.trim());
  const terminIds = new Set(termine.map(t => t.id));

  const verordnungen = alleRx.filter(r => r.therapie_bereich === 'podo');
  const rezepte = alleRx.filter(r => r.therapie_bereich !== 'podo');

  const behandlungen = verordnungen.length
    ? await frag(sb.from('podologie_behandlungen')
        .select('id, behandlungsdatum, hpnr_codes, verordnung_id')
        .eq('owner_id', ownerId)
        .is('storniert_am', null)      // stornierte Behandlungen zaehlen nicht (Migration 0026)
        .in('verordnung_id', verordnungen.map(v => v.id))
        .order('behandlungsdatum', { ascending: false }).limit(100))
    : [];

  const STATUS_TERMIN = {
    completed: 'wahrgenommen', cancelled: 'abgesagt',
    no_show: 'nicht erschienen', confirmed: 'bestätigt',
  };

  const zeilen = [
    ...termine.map(t => ({
      datum: t.start_time, art: 'Termin', ziel: 'kalender', id: t.id,
      // Beim no_show steht der Grund mit in der Zeile und die Zeile wird rot:
      // „nicht erschienen" ist die Information, wegen der jemand die Akte
      // aufschlaegt, nicht eine Fussnote am Termin (Ops-Karte a8186cb8).
      text: [t.services?.title, STATUS_TERMIN[t.status], t.status === 'no_show' ? t.cancellation_reason : null]
        .filter(Boolean).join(' · ') || 'Termin',
      notiz: [...new Set([...(t.prescription_sessions || []).map(s => (s.notes || '').trim()), ...beimTermin(t.id)].filter(Boolean))].join('\n'),
      farbe: t.status === 'no_show' ? AUSFALL_ROT : null,
    })),
    ...verordnungen.map(v => ({
      datum: v.ausstellungsdatum, art: 'Verordnung', ziel: 'podologie', id: v.id,
      text: [v.diagnosegruppe, v.rezeptart && v.rezeptart !== 'kassen' ? v.rezeptart : null]
        .filter(Boolean).join(' · ') || 'Verordnung',
    })),
    ...behandlungen.map(b => ({
      // Sprungziel ist die VERORDNUNG, nicht die Behandlung: die Podologie-Liste
      // wählt über `selectedVordId` aus, mit einer Behandlungs-ID träfe sie nichts.
      datum: b.behandlungsdatum, art: 'Behandlung', ziel: 'podologie', id: b.verordnung_id,
      text: (b.hpnr_codes || []).join(', ') || 'Behandlung',
    })),
    ...rezepte.map(r => ({
      datum: r.ausstellungsdatum, art: fb('Rezept'), ziel: 'verordnungen', id: r.id,
      text: r.diagnosegruppe || fb('Rezept'),
    })),
    ...befunde.map(f => ({
      datum: f.erstellt_am, art: 'Fußbefund', ziel: 'fussbefund', id: f.id,
      text: 'Fußbefund erhoben',
    })),
    ...doku.filter(n => !terminIds.has(n.booking_id)).map(n => ({ datum: n.datum, art: 'Dokumentation', ziel: 'doku', id: n.id, text: n.text })),
  ].filter(z => z.datum);

  zeilen.sort((a, b) => String(b.datum).localeCompare(String(a.datum)));
  for (const z of zeilen) z.leadId = leadId;
  return zeilen;
}

/**
 * Ausgefallene Termine tragen ihre eigene Farbe — dieselbe wie im Kalender
 * (module/kalender-farben.js STATUS_FARBEN.no_show). Bewusst dupliziert statt
 * importiert: die Akte soll nicht von der Kalenderdarstellung abhaengen, und
 * ein Import fuer einen Hexwert verbindet zwei Module, die sonst nichts
 * miteinander zu tun haben. Aendert sich der Ton, sind es zwei Stellen — das
 * ist hier billiger als die Kopplung.
 */
const AUSFALL_ROT = '#dc2626';

// Die Farbe sagt sonst, WAS fuer ein Ereignis das war (Termin, Verordnung, …).
// Einzige Ausnahme: der ausgefallene Termin faerbt nach seinem Zustand, weil
// genau der die Zeile interessant macht — siehe `farbe` in ladeVerlauf().
const FARBE = {
  Termin:      '#2563eb',
  Verordnung:  '#7c3aed',
  Behandlung:  '#15803d',
  Rezept:      '#7c3aed',
  'Fußbefund': '#c2410c',
};

/**
 * Verlauf zeichnen. `onSprung(ziel, id)` wird beim Klick auf eine Zeile
 * gerufen — das Springen selbst kennt nur dashboard.js.
 * `neuLaden` heißt: mindestens eine Abfrage ist gescheitert. Dann steht das über der Liste,
 * sonst läse sich eine lückenhafte Akte wie eine vollständige (PR-02).
 */
export function renderVerlauf(el, zeilen, onSprung, neuLaden = null) {
  if (!el) return;
  if (neuLaden && !zeilen.length) { zeigeFehler(el, 'Der Verlauf konnte nicht geladen werden.', neuLaden); return; }

  if (!zeilen.length) {
    el.innerHTML = '<div class="pd-empty">Noch nichts dokumentiert.</div>';
    return;
  }

  const jetzt = Date.now();
  const zukunft = zeilen.filter(z => z.art === 'Termin' && Date.parse(z.datum) > jetzt);
  const kommende = new Set(zukunft);
  const historie = zeilen.filter(z => !kommende.has(z));
  const gruppen = zukunft.length
    ? [['Kommende Termine', zukunft.sort((a, b) => Date.parse(a.datum) - Date.parse(b.datum))], ['Bisheriger Verlauf', historie]]
    : [['', historie]];
  el.innerHTML = (neuLaden ? fehlerHtml('Der Verlauf ist unvollständig: Ein Teil konnte nicht geladen werden.') : '') + gruppen.filter(([, rows]) => rows.length).map(([titel, rows]) =>
    (titel ? `<h3>${titel}</h3>` : '') + rows.map(z => `
    <button type="button" class="pk-verlauf-zeile" data-ziel="${esc(z.ziel)}" data-id="${esc(z.id)}"
      data-lead="${esc(z.leadId || '')}" data-datum="${esc(z.datum || '')}"
      style="display:grid;grid-template-columns:92px 108px 1fr;gap:10px;align-items:baseline;width:100%;
             text-align:left;padding:8px 10px;border:0;border-bottom:1px solid var(--border);
             background:transparent;color:var(--text-main);font-size:13px;cursor:pointer;">
      <span style="color:var(--text-muted);">${DE(z.datum)}</span>
      <span class="pk-art" style="--pk-art:${z.farbe || FARBE[z.art] || 'var(--text-muted)'};color:var(--pk-art);font-weight:600;font-size:12px;"><span>${esc(z.art)}</span></span>
      <span${z.farbe ? ` style="color:${z.farbe};"` : ''}>${esc(z.text)}${z.notiz ? `<span style="display:block;margin-top:2px;color:var(--text-muted);white-space:pre-line;overflow-wrap:anywhere;">${esc(z.notiz)}</span>` : ''}</span>
    </button>`).join('')).join('');

  if (neuLaden) el.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => { neuLaden(); });
  el.querySelectorAll('.pk-verlauf-zeile').forEach(b => {
    // Datum und Patient wandern mit: das Zielpanel soll nicht nur aufgehen,
    // sondern den Patienten schon ausgewählt haben — sonst muss der Anwender
    // ihn dort ein zweites Mal suchen und der Sprung hat nichts gespart.
    b.addEventListener('click', () => onSprung?.(b.dataset.ziel, b.dataset.id, {
      leadId: b.dataset.lead, datum: b.dataset.datum,
    }));
  });
}

/** Kopf + Verlauf in einem Aufruf — das ist die Schnittstelle für dashboard.js. */
export async function renderPatientenkarte(lead, deps = {}) {
  if (deps.ownerId && lead?.id) merkeZuletztPatient(deps.ownerId, lead.id);
  renderStammdaten(document.getElementById('pdInfoGrid'), lead, deps);
  zeigeBezugspersonen(document.getElementById('pdInfoGrid'), deps.bezug && deps.sb && deps.ownerId && lead?.id
    ? { sb: deps.sb, ownerId: deps.ownerId, leadId: lead.id, alter: berechneAlter(leadGeburtsdatum(lead)), ...deps.bezug } : null);

  const verlaufEl = document.getElementById('pdVerlaufContent');
  if (!verlaufEl || !deps.sb || !deps.ownerId) return;
  verlaufEl.innerHTML = '<div class="pd-empty">Laden…</div>';

  // Die laufenden Verordnungen im Reiter „Rezepte" hängen mit an dieser Stelle,
  // weil die Akte hier ohnehin einmal geöffnet wird und `dashboard.js` nicht
  // wachsen darf (Konsey 2026-08-13). Sie laufen parallel zum Verlauf — der
  // Verlauf soll nicht darauf warten.
  const uebersicht = zeigeVerordnungsUebersicht(document.getElementById('pdVeroUebersicht'), {
    sb: deps.sb, ownerId: deps.ownerId, leadId: lead.id, onSprung: deps.onSprung, onBeleg: deps.onBeleg,
  });

  // Behandlungsbestätigung (Ops-Kart #272): eigener Container über dem
  // Verlauf, gleiche Begründung wie die Verordnungs-Übersicht oben — Akte ist
  // ohnehin offen, dashboard.js darf nicht wachsen (Konsey 2026-08-13).
  const bbEl = document.getElementById('pdBescheinigung');
  if (bbEl) {
    mountBehandlungsbestaetigung(bbEl, {
      sb: deps.sb, ownerId: deps.ownerId, lead, name: deps.name,
      praxis: deps.praxis, logoUrl: deps.logoUrl,
    });
  }

  const zeichne = async () => {
    const melder = mitFehlerMelder(deps.sb);
    const zeilen = await ladeVerlauf(melder.client, deps.ownerId, lead.id, { mitNotizen: !!deps.mitNotizen });
    renderVerlauf(verlaufEl, zeilen, deps.onSprung, melder.fehler() ? zeichne : null);
  };
  await zeichne();
  await uebersicht;
}
