/**
 * rechnung-verordnung.js — abgerechnet wird die Verordnung, nicht der Termin.
 *
 * Befund (Kemal, Live-Test 15.08.2026):
 *   „Nicht den Termin, die Behandlung müssen wir wählen lassen. Eine Behandlung
 *   kann zehn Sitzungen haben. Normalerweise muss die ganze Verordnung gewählt
 *   werden. Darunter, mit einem Pfeil, kann aufklappen wie viele Behandlungen
 *   es sind — wer will, stellt es einzeln ein, aber in der Regel läuft es über
 *   die Verordnung."
 *
 * Warum die Verordnung die richtige Abrechnungseinheit ist:
 *   Eine gesetzliche Heilmittelverordnung (Muster 13 / Rezept) autorisiert eine
 *   bestimmte Anzahl von Behandlungseinheiten. Die Kasse erwartet die Abrechnung
 *   auf Verordnungsebene, nicht auf Terminebene. Einzeltermine in die Rechnung
 *   zu übernehmen (bisheriger Fehler) erzeugt Belege, die nicht zur Struktur des
 *   Rezepts passen.
 *
 * Zwei getrennte Verordnungstöpfe — sie werden nicht vereinheitlicht:
 *
 *   Fachbereich            | Verordnung     | Behandlung
 *   ─────────────────────  | ────────────── | ──────────────────────
 *   Physio · Ergo · Logo   | prescriptions  | prescription_sessions
 *   Podologie              | verordnungen   | podologie_behandlungen
 *
 *   Welcher Topf gilt, entscheidet profiles.sector (getSector() im Frontend).
 *   Die Trennung ist bewusst (db/README.md §2) — Podologie hat eigene Spalten,
 *   eigene HPNR-Codes und ein eigenes Preisgefüge. Einen gemeinsamen Weg zu
 *   erzwingen würde beide Töpfe kaputt machen.
 *
 *   Podologie-Bezug an der Rechnung:
 *     invoices.prescription_id hat einen Fremdschlüssel auf prescriptions(id),
 *     nicht auf verordnungen. Eine verordnungen.id dort einzutragen schlägt am
 *     FK fehl. Deshalb bleibt prescription_id für Podologie NULL; der Bezug wird
 *     als Klartext in invoices.notes eingetragen, z. B.:
 *     „Verordnung vom 12.08.2026 (ID: 6f3a…-…)".
 *
 * Exporte: verordnungenLaden · verordnungenRendern · verordnungAuswahl
 *          verordnungAuswahlLeeren
 */

import { alsBerlinDatum } from './berlin-datum.js';
import { belegnummerText } from './belegnummer.js?v=20260817';
import { ausTopf } from './verordnung-topf.js?v=20260930c';
import { terminLeistungen } from './rechnung-editor.js?v=20261230pp1';
import { rechnungsTitel } from './rechnung-anzeige.js?v=20261006q';
import { privatpreisFuer, istPrivatRezeptart, zahlertypAusRezeptart } from './rechnung-bruecke.js?v=20261229m5';
import { istErgoBg, BG_TARIF_FEHLT_KURZ } from './ergo-bg.js?v=20261229m5';

// ─── Modulzustand (wird bei jedem verordnungenRendern zurückgesetzt) ──────────
let _liste = [];    // normalisierte Verordnungsliste aus verordnungenLaden
let _onAuswahl = null; // Callback bei Änderung

// Zustand je Verordnung:
//   aktiv        — ob der Nutzer diese Verordnung explizit ausgewählt hat.
//                  Startwert: false. Nur true nach Benutzerinteraktion.
//   behandlungIds — Set der derzeit gehakten Behandlungs-IDs (Voreinstellung:
//                  alle Behandlungen). Die gesetzten Unterhaken sind eine
//                  Voreinstellung, keine Auswahl. Erst `aktiv = true` macht
//                  daraus eine echte Auswahl — damit verhindert man, dass eine
//                  Rechnung Behandlungen fremder Verordnungen mitnimmt, die
//                  niemand angeklickt hat.
//   vordCb       — Referenz auf das Verordnungs-Checkbox-Element (für Reset).
//   subCbs       — Referenzen auf alle Behandlungs-Checkboxen (für Reset).
//   allBehIds    — Snapshot aller Behandlungs-IDs beim Zeichnen (für Reset).
let _zustand = [];

// ─── Hilfsfunktionen ──────────────────────────────────────────────────────────

function _datumDE(isoStr) {
  if (!isoStr) return '—';
  try {
    return new Date(isoStr).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch { return isoStr; }
}

/**
 * Anzeigenummer einer Verordnung für die Auswahlliste.
 *
 * Die eingefrorene `belegnummer` (<Patienten-Nr.>-<Verordnungs-Nr.>) hat Vorrang.
 * Ist noch keine vergeben — das ist bei jeder nicht abgerechneten Verordnung der
 * Fall — reicht hier die Verordnungsnummer, weil die Liste ohnehin nur die
 * Verordnungen EINES Patienten zeigt. Ohne Nummer stand hier bisher nur das
 * Datum: zwei Verordnungen desselben Tages waren nicht auseinanderzuhalten.
 */
function _nummerAnzeige(row) {
  // Ohne `patientennummer` liefert belegnummerText genau das: eingefrorene
  // Belegnummer, sonst `#<Verordnungsnummer>`, sonst leer.
  return belegnummerText(row);
}

/**
 * Löst HPNR-Codes einer Podologie-Behandlung gegen den Katalog auf.
 * Gibt Rechnungszeilen zurück. Unbekannte Codes werden als Hinweis-Zeile gemeldet.
 * Ist hpnr_codes leer, fällt die Funktion auf betrag_gkv zurück.
 *
 * @param {object} beh         podologie_behandlungen-Zeile (bereits geladen)
 * @param {Array}  katalogPodo GKV_LEISTUNGSKATALOG.podologie (nach applyGueltigePreise)
 * @param {string} vordTitel   Fallback-Titel aus der Verordnung
 * @param {number} betraGkv    betrag_gkv als letzter Fallback
 * @returns {{ zeilen: Array, hinweis: string|null }}
 */
function _zeilenAusCodes(beh, katalogPodo, vordTitel, betraGkv, rezeptart, services) {
  const codes = beh.hpnr_codes || [];
  if (!codes.length) {
    // Kein Code — auf betrag_gkv zurückfallen
    const preis = Number(betraGkv) || 0;
    const hinweis = preis === 0 ? 'kein Betrag hinterlegt' : null;
    return {
      zeilen: [{ title: vordTitel, quantity: 1, unit_price: preis }],
      hinweis,
    };
  }

  const zeilen = [];
  const unbekannt = [];
  const offen = [];
  for (const code of codes) {
    const entry = katalogPodo.find(k => k.code === String(code));
    if (entry) {
      // Rechnung an Patient/PKV/BG: Klartext statt „… (groß)" (Live-Test G1); Kassen-Zeilen behalten den amtlichen Titel.
      const nichtKasse = istPrivatRezeptart(rezeptart);
      // Privat/BG: frei kalkuliert — der GKV-Preis gilt dort nicht (podoloji; wer ihn still übernimmt, rechnet unter Wert ab).
      // Preis und Name kommen aus der eigenen Leistung der Praxis; fehlt der Preis, bleibt 0,00 € + Hinweis.
      // Ohne übergebene Leistungen (alte Aufrufer/Tests) bleibt der bisherige Katalogpreis.
      const eigen = nichtKasse && Array.isArray(services) ? privatpreisFuer(code, services) : null;
      const titel = nichtKasse ? rechnungsTitel(code, eigen?.title, entry.title) : entry.title;
      const preis = nichtKasse && Array.isArray(services) ? (eigen?.preis || 0) : entry.price;
      if (nichtKasse && Array.isArray(services) && !preis) offen.push(code);
      zeilen.push({ title: titel, quantity: 1, unit_price: preis });
    } else {
      unbekannt.push(code);
    }
  }
  const hinweis = unbekannt.length
    ? 'Position' + (unbekannt.length > 1 ? 'en' : '') + ' ' + unbekannt.join(', ') + ' unbekannt'
    : (offen.length ? 'kein Privatpreis hinterlegt (' + offen.join(', ') + ') — bitte Betrag eintragen' : null);
  return { zeilen, hinweis };
}

// ─── Öffentliche API ──────────────────────────────────────────────────────────

/**
 * Lädt und normalisiert die Verordnungen eines Patienten.
 *
 * @param {object} sb           Supabase-Client
 * @param {object} opts
 * @param {string} opts.ownerId
 * @param {string} opts.leadId  Patienten-ID (aus leads.id)
 * @param {string} opts.sector  getSector()-Rückgabe
 * @param {Array}  opts.katalogPodo  GKV_LEISTUNGSKATALOG.podologie (nach applyGueltigePreise)
 * @param {Array}  [opts.services]   eigene Leistungen der Praxis — für Privat/Selbstzahler/BG-Preise (sonst GKV-Preis)
 *
 * @returns {Promise<Array>} Liste normalisierter Verordnungen:
 *   [{
 *     id, quelle:'podologie'|'physio', datum, titel,
 *     einheiten, behandlungen:[{id, datum, betrag, hinweis, zeilen:[{title,quantity,unit_price}]}],
 *     gesamt
 *   }]
 */
export async function verordnungenLaden(sb, { ownerId, leadId, sector, katalogPodo, services }) {
  if (!ownerId || !leadId) return [];

  // ── Podologie-Weg ──────────────────────────────────────────────────────────
  // Seit 04.09.2026 EIN Verordnungstopf (`prescriptions`, therapie_bereich =
  // 'podo') — `ausTopf()` übersetzt zurück in den podologischen Wortschatz
  // (behandlungseinheiten, lead_id), den der Rest dieser Funktion erwartet.
  if (sector === 'podologie') {
    const { data: vordsRoh, error: vErr } = await sb
      .from('prescriptions')
      .select('id, ausstellungsdatum, diagnosegruppe, heilmittel_items, anzahl_einheiten, abrechnung_status, rezeptart, belegnummer, verordnungsnummer')
      .eq('owner_id', ownerId)
      .eq('patient_id', leadId)
      .eq('therapie_bereich', 'podo')
      .order('ausstellungsdatum', { ascending: false });
    if (vErr) { console.error('[verordnungenLaden:podo]', vErr); return []; }
    const vords = (vordsRoh || []).map(ausTopf);

    const vordIds = (vords || []).map(v => v.id);
    let behandlungenMap = {};
    if (vordIds.length) {
      const { data: behs, error: bErr } = await sb
        .from('podologie_behandlungen')
        .select('id, verordnung_id, behandlungsdatum, hpnr_codes, diagnosegruppe, betrag_gkv')
        .eq('owner_id', ownerId)
        .is('storniert_am', null)      // stornierte Behandlungen gehören auf keine Rechnung (0026)
        // Eine Behandlung, die schon auf einer Rechnung steht, ist nicht mehr wählbar — sonst Doppelabrechnung
        // (Live-Nachtest: alte Behandlungen waren vorangehakt). `verknuepfungLoesen` setzt invoice_id beim Storno zurück.
        .is('invoice_id', null)
        .in('verordnung_id', vordIds)
        .order('behandlungsdatum', { ascending: true });
      if (bErr) { console.error('[verordnungenLaden:podo:behandlungen]', bErr); }
      for (const b of (behs || [])) {
        if (!behandlungenMap[b.verordnung_id]) behandlungenMap[b.verordnung_id] = [];
        behandlungenMap[b.verordnung_id].push(b);
      }
    }

    return (vords || []).map(v => {
      const behs = behandlungenMap[v.id] || [];
      const kpodo = katalogPodo || [];
      const heilmittelItems = Array.isArray(v.heilmittel_items) ? v.heilmittel_items : [];

      // Verordnungstitel aus heilmittel_items-Codes ermitteln
      let vordTitelStr = '';
      if (heilmittelItems.length) {
        const titels = heilmittelItems.map(it => {
          const entry = kpodo.find(k => k.code === String(it.code || it));
          return entry ? entry.title : null;
        }).filter(Boolean);
        vordTitelStr = titels.join(' · ');
      }
      if (!vordTitelStr) vordTitelStr = v.diagnosegruppe || 'Verordnung';

      const behandlungen = behs.map(b => {
        const { zeilen, hinweis } = _zeilenAusCodes(b, kpodo, vordTitelStr, b.betrag_gkv, v.rezeptart, services);
        const betrag = zeilen.reduce((s, z) => s + (z.quantity || 1) * (z.unit_price || 0), 0);
        return {
          id: b.id,
          datum: b.behandlungsdatum,
          betrag,
          hinweis,
          zeilen,
        };
      });

      const gesamt = behandlungen.reduce((s, b) => s + b.betrag, 0);

      return {
        id: v.id,
        quelle: 'podologie',
        rezeptart: v.rezeptart,
        datum: v.ausstellungsdatum,
        titel: vordTitelStr,
        nummer: _nummerAnzeige(v),
        einheiten: v.behandlungseinheiten || 0,
        behandlungen,
        gesamt,
        _heilmittelItems: heilmittelItems,
        _diagnosegruppe: v.diagnosegruppe,
      };
    });
  }

  // ── Physio / Ergo / Logopädie-Weg ─────────────────────────────────────────
  const { data: rxs, error: rErr } = await sb
    .from('prescriptions')
    .select('id, therapie_bereich, ausstellungsdatum, diagnosegruppe, heilmittel, heilmittel_items, anzahl_einheiten, status, rezeptart, belegnummer, verordnungsnummer, prescription_sessions(id, booking_id, status, done_at, heilmittel_index)')
    .eq('owner_id', ownerId)
    .eq('patient_id', leadId)
    .order('ausstellungsdatum', { ascending: false });
  if (rErr) { console.error('[verordnungenLaden:physio]', rErr); return []; }

  // Booking-IDs sammeln für Preisauflösung
  const allBookingIds = [];
  for (const rx of (rxs || [])) {
    for (const s of (rx.prescription_sessions || [])) {
      if (s.booking_id) allBookingIds.push(s.booking_id);
    }
  }

  let bookingsMap = {};
  if (allBookingIds.length) {
    // booking_leistungen (seit Ops 235: mehrere Leistungen je Termin) +
    // Rückfall auf bookings.services — gleicher Select wie in
    // module/rechnung-editor.js:68, sonst liest terminLeistungen() unten
    // bei modernen Kombi-Terminen `bk.services` (leer) statt der echten
    // Leistungen und der Preis fällt still auf 0 (Ops #293-Nebenfund).
    const { data: bkgs } = await sb
      .from('bookings')
      .select('id, services(title, price, price_config, is_gkv, gkv_position_nr), booking_leistungen(anzahl, sort_order, services(title, price, price_config, is_gkv, gkv_position_nr))')
      .in('id', allBookingIds);
    for (const bk of (bkgs || [])) bookingsMap[bk.id] = bk;
  }

  const DONE_STATUS = ['done', 'completed'];

  return (rxs || []).map(rx => {
    const ergoBg = istErgoBg({ rezeptart: rx.rezeptart, therapie_bereich: rx.therapie_bereich || (sector === 'ergotherapie' ? 'ergo' : null) });
    const sessions = (rx.prescription_sessions || [])
      .filter(s => DONE_STATUS.includes(s.status));

    const rxTitel = (Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.length > 1)
      ? rx.heilmittel_items.map(it => it.bezeichnung || it.code).filter(Boolean).join(' · ')
      : (rx.heilmittel || rx.diagnosegruppe || 'Behandlung');

    const behandlungen = sessions.map(s => {
      let zeilen;
      let hinweis = null;

      if (!s.booking_id) {
        let title = rxTitel;
        if (Array.isArray(rx.heilmittel_items) && rx.heilmittel_items[s.heilmittel_index ?? 0]) {
          const item = rx.heilmittel_items[s.heilmittel_index ?? 0];
          title = item.bezeichnung || item.code || rxTitel;
        }
        zeilen = [{ title, quantity: 1, unit_price: 0 }];
        hinweis = 'kein Termin verknüpft';
      } else {
        const bk = bookingsMap[s.booking_id];
        const roh = terminLeistungen(bk, { keinGkvPreis: ergoBg });
        const gkvGesperrt = roh.some(z => z.gkvGesperrt);
        zeilen = roh.map(z => ({ title: z.title, quantity: z.quantity, unit_price: z.unit_price }));
        if (!zeilen.length) zeilen = [{ title: rxTitel, quantity: 1, unit_price: 0 }];
        if (gkvGesperrt) hinweis = BG_TARIF_FEHLT_KURZ;
        else if (!zeilen.some(z => z.unit_price > 0)) hinweis = 'kein Termin verknüpft';
      }

      const betrag = zeilen.reduce((s, z) => s + (z.quantity || 1) * (z.unit_price || 0), 0);
      const tag = s.done_at ? { leistungsdaten: [alsBerlinDatum(s.done_at)] } : {};   // ergibt den Leistungszeitraum
      // Sitzungs-ID je Position: daran erkennt die Rücknahme (0182) auch Sammelrechnungen.
      return { id: s.id, datum: s.done_at, betrag, hinweis, zeilen: zeilen.map(z => ({ ...z, sitzung_ids: [s.id], ...tag })) };
    });

    const gesamt = behandlungen.reduce((s, b) => s + b.betrag, 0);

    return {
      id: rx.id,
      quelle: 'physio',
      rezeptart: rx.rezeptart,
      datum: rx.ausstellungsdatum,
      titel: rxTitel,
      nummer: _nummerAnzeige(rx),
      einheiten: rx.anzahl_einheiten || 0,
      behandlungen,
      gesamt,
      _heilmittel: rx.heilmittel,
      _diagnosegruppe: rx.diagnosegruppe,
    };
  });
}

/**
 * Zeichnet die Auswahlliste in `container`.
 *
 * Zustandslogik:
 *  - Verordnungszeile startet UNGEHAKT (aktiv = false), Behandlungen starten GEHAKT.
 *  - Die gesetzten Unterhaken sind eine Voreinstellung, keine Auswahl. Erst
 *    `aktiv = true` (durch Haken der Verordnungszeile oder einer Behandlung)
 *    macht daraus eine echte Auswahl. So wird verhindert, dass verordnungAuswahl()
 *    Behandlungen aller Verordnungen zurückgibt, bevor der Nutzer irgendetwas
 *    angeklickt hat.
 *  - Verordnung abhaken → alle Behandlungen mit; aktiv = false.
 *  - Einzelne Behandlung ändern → aktiv = (mindestens eine Beh. gehakt).
 *  - Verordnung ohne Behandlungen → disabled mit Hinweis.
 *
 * @param {HTMLElement} container   Ziel-Element (wird geleert und befüllt)
 * @param {Array}       liste       Rückgabe von verordnungenLaden
 * @param {object}      deps
 * @param {Function}    deps.escapeHtml
 * @param {Function}    deps.formatEur
 * @param {Function}    deps.onAuswahl  Callback bei Änderung
 */
export function verordnungenRendern(container, liste, { escapeHtml, formatEur, onAuswahl }) {
  // Zustand zurücksetzen
  _liste = liste;
  _zustand = [];
  _onAuswahl = onAuswahl || null;

  if (!container) return;
  if (!liste || liste.length === 0) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = '';

  for (let vi = 0; vi < liste.length; vi++) {
    const vord = liste[vi];
    const hasBeh = vord.behandlungen.length > 0;
    const anzahl = vord.behandlungen.length;
    const einheiten = vord.einheiten || 0;

    // Behandlungen, die garantiert 0,00 € tragen (Physio: kein verknüpfter
    // Termin · Podologie: kein HPNR-Code und kein betrag_gkv hinterlegt),
    // werden nicht automatisch mitgehakt — sonst rutscht eine 0-€-Zeile
    // unbemerkt in die Rechnung (Ops #293/#296, Kemal-Entscheidung
    // 17.09.2026, auf Podologie erweitert). Ein Kode, der nur teilweise im
    // Katalog fehlt ("Position X unbekannt"), sperrt NICHT — da steht ein
    // echter Teilbetrag drin, der abrechenbar bleibt.
    const gesperrt = (b) => b.hinweis === 'kein Termin verknüpft' || b.hinweis === 'kein Betrag hinterlegt';
    const verfuegbareBehandlungen = vord.behandlungen.filter(b => !gesperrt(b));

    // Startzustand: Verordnung inaktiv (noch keine Auswahl), alle Behandlungen
    // als Voreinstellung in der Menge — aber aktiv erst nach Benutzerinteraktion.
    const zst = {
      vordId: vord.id,
      aktiv: false,
      behandlungIds: new Set(verfuegbareBehandlungen.map(b => b.id)),
      allBehIds: vord.behandlungen.map(b => b.id),
      vordCb: null,  // wird unten gesetzt
      subCbs: [],    // wird unten befüllt
    };
    _zustand.push(zst);

    // ── Verordnungs-Kopfzeile ───────────────────────────────────────────────
    const vordRow = document.createElement('div');
    vordRow.style.cssText = [
      'display:flex', 'align-items:center', 'gap:8px',
      'padding:8px 10px', 'border-radius:var(--radius-sm)',
      'border:1px solid var(--border)', 'background:var(--bg-card)',
      'margin-bottom:2px', 'user-select:none',
    ].join(';');

    // Aufklapp-Pfeil
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.textContent = '▸';
    toggleBtn.style.cssText = [
      'background:none', 'border:none', 'cursor:pointer',
      'font-size:11px', 'padding:0 2px', 'color:var(--text-muted)',
      'flex-shrink:0', 'line-height:1', 'width:16px', 'text-align:center',
    ].join(';');
    if (!hasBeh) toggleBtn.style.visibility = 'hidden';

    // Verordnungs-Checkbox
    const vordCb = document.createElement('input');
    vordCb.type = 'checkbox';
    vordCb.id = 'vord-cb-' + vi;
    vordCb.checked = false;
    vordCb.disabled = !hasBeh || verfuegbareBehandlungen.length === 0;
    vordCb.style.cssText = 'flex-shrink:0;cursor:' + (hasBeh ? 'pointer' : 'default');
    zst.vordCb = vordCb; // Referenz für verordnungAuswahlLeeren

    // Beschriftung
    const label = document.createElement('label');
    label.setAttribute('for', 'vord-cb-' + vi);
    label.style.cssText = [
      'flex:1', 'min-width:0', 'cursor:' + (hasBeh ? 'pointer' : 'default'),
      'display:flex', 'flex-direction:column', 'gap:1px',
    ].join(';');

    const titelSpan = document.createElement('span');
    titelSpan.style.cssText = 'font-size:13px;font-weight:600;color:var(--text-main);';
    if (vord.nummer) {
      const nrSpan = document.createElement('span');
      nrSpan.style.cssText = 'font-family:monospace;color:var(--text-muted);margin-right:6px;';
      nrSpan.textContent = vord.nummer;
      titelSpan.appendChild(nrSpan);
    }
    titelSpan.appendChild(
      document.createTextNode(_datumDE(vord.datum) + ' · ' + vord.titel)
    );

    const metaSpan = document.createElement('span');
    metaSpan.style.cssText = 'font-size:11px;color:var(--text-muted);';
    if (!hasBeh) {
      metaSpan.textContent = 'noch keine Behandlung dokumentiert';
    } else {
      const einheitenHinweis = einheiten > 0 ? ' von ' + einheiten : '';
      metaSpan.textContent = anzahl + einheitenHinweis + ' Behandlung' + (anzahl !== 1 ? 'en' : '') + ' dokumentiert';
    }

    label.appendChild(titelSpan);
    label.appendChild(metaSpan);

    // Betrag rechtsbündig
    const betragSpan = document.createElement('span');
    betragSpan.style.cssText = 'font-size:13px;font-weight:600;color:var(--text-main);flex-shrink:0;';
    betragSpan.textContent = hasBeh ? formatEur(vord.gesamt) : '—';

    vordRow.appendChild(toggleBtn);
    vordRow.appendChild(vordCb);
    vordRow.appendChild(label);
    vordRow.appendChild(betragSpan);
    container.appendChild(vordRow);

    // ── Unterzeilen (Behandlungen) ─────────────────────────────────────────
    const subList = document.createElement('div');
    subList.style.cssText = [
      'display:none', 'margin-left:32px', 'margin-bottom:4px',
      'border-left:2px solid var(--border)', 'padding-left:8px',
    ].join(';');

    for (let bi = 0; bi < vord.behandlungen.length; bi++) {
      const beh = vord.behandlungen[bi];
      const subRow = document.createElement('label');
      subRow.style.cssText = [
        'display:flex', 'align-items:center', 'gap:8px',
        'padding:4px 6px', 'border-radius:var(--radius-sm)',
        'font-size:12px', 'cursor:pointer',
        'color:var(--text-main)',
      ].join(';');
      subRow.addEventListener('mouseenter', () => { subRow.style.background = 'var(--bg-hover)'; });
      subRow.addEventListener('mouseleave', () => { subRow.style.background = ''; });

      const subCb = document.createElement('input');
      subCb.type = 'checkbox';
      subCb.checked = !gesperrt(beh); // Voreinstellung: alle verfügbaren Behandlungen gehakt
      subCb.disabled = gesperrt(beh);
      if (gesperrt(beh)) {
        subCb.title = 'Kein Termin verknüpft — erst nach Verknüpfung abrechenbar';
        subRow.style.opacity = '0.6';
      }
      subCb.dataset.vordIdx = vi;
      subCb.dataset.behId = beh.id;
      zst.subCbs.push(subCb); // Referenz für verordnungAuswahlLeeren

      const datumSpan = document.createElement('span');
      datumSpan.style.cssText = 'color:var(--text-muted);flex-shrink:0;';
      datumSpan.textContent = _datumDE(beh.datum);

      const betragBeh = document.createElement('span');
      betragBeh.style.cssText = 'margin-left:auto;font-weight:600;flex-shrink:0;';
      betragBeh.textContent = formatEur(beh.betrag);

      subRow.appendChild(subCb);
      subRow.appendChild(datumSpan);

      if (beh.hinweis) {
        const hw = document.createElement('span');
        hw.style.cssText = 'color:var(--text-muted);font-style:italic;';
        // textContent maskiert bereits — escapeHtml hier nicht nötig
        // (der Hinweis kommt aus eigenem Code, kein Freitext-Datenbankfeld).
        hw.textContent = beh.hinweis;
        subRow.appendChild(hw);
      }

      subRow.appendChild(betragBeh);
      subList.appendChild(subRow);

      // Behandlungs-Checkbox-Handler
      subCb.addEventListener('change', () => {
        if (subCb.checked) {
          zst.behandlungIds.add(beh.id);
        } else {
          zst.behandlungIds.delete(beh.id);
        }
        // Jede Interaktion mit einer Unterzeile aktiviert diese Verordnung.
        // Damit gilt: aufklappen + eine Behandlung entfernen = bewusste Auswahl
        // dieser Verordnung, nur ohne diese eine Behandlung.
        zst.aktiv = zst.behandlungIds.size > 0;
        // Verordnungshaken aus Mengengrösse ableiten — gesperrte Behandlungen
        // zählen nicht mit, sonst wird der Kopfhaken nie "voll".
        const total = verfuegbareBehandlungen.length;
        const checked = zst.behandlungIds.size;
        if (checked === 0) {
          vordCb.checked = false;
          vordCb.indeterminate = false;
        } else if (checked === total) {
          vordCb.checked = true;
          vordCb.indeterminate = false;
        } else {
          vordCb.checked = false;
          vordCb.indeterminate = true;
        }
        if (_onAuswahl) _onAuswahl();
      });
    }

    // Verordnungs-Checkbox-Handler
    vordCb.addEventListener('change', () => {
      zst.aktiv = vordCb.checked;
      if (vordCb.checked) {
        // Alle verfügbaren Behandlungen haken — gesperrte bleiben unangetastet
        for (const b of verfuegbareBehandlungen) zst.behandlungIds.add(b.id);
        for (const sc of zst.subCbs) { if (!sc.disabled) sc.checked = true; }
        vordCb.indeterminate = false;
      } else {
        // Alle Behandlungen abhaken
        zst.behandlungIds.clear();
        for (const sc of zst.subCbs) sc.checked = false;
        vordCb.indeterminate = false;
      }
      if (_onAuswahl) _onAuswahl();
    });

    // Aufklapp-Pfeil-Handler
    if (hasBeh) {
      toggleBtn.addEventListener('click', () => {
        const expanded = toggleBtn.getAttribute('aria-expanded') === 'true';
        toggleBtn.setAttribute('aria-expanded', String(!expanded));
        toggleBtn.textContent = expanded ? '▸' : '▾';
        subList.style.display = expanded ? 'none' : 'block';
      });
    }

    container.appendChild(subList);

    // Hover-Effekt auf Verordnungszeile
    vordRow.addEventListener('mouseenter', () => {
      if (hasBeh) vordRow.style.background = 'var(--bg-hover)';
    });
    vordRow.addEventListener('mouseleave', () => {
      vordRow.style.background = 'var(--bg-card)';
    });
  }
}

/**
 * Wirft Liste und Auswahl weg — für den Patientenwechsel.
 *
 * Das DOM zu leeren genügt nicht: `_liste` und `_zustand` sind Modulzustand und
 * überleben jedes `innerHTML = ''`. Ohne diesen Aufruf liefert
 * `verordnungAuswahl()` beim nächsten Speichern noch die Verordnung des
 * vorigen Patienten — dieselbe Klasse Fehler, die `leereTerminAuswahl()` für
 * die Termine bereits behebt (Kemal, 15.08.2026).
 */
export function verordnungenZuruecksetzen() {
  _liste = [];
  _zustand = [];
  _onAuswahl = null;
}

/**
 * Hebt die Auswahl auf, ohne die gezeichnete Liste anzufassen.
 *
 * Setzt bei allen Einträgen aktiv = false, stellt die Voreinstellung wieder
 * her (alle Behandlungen in der Menge, alle Unterhaken gesetzt) und setzt
 * alle Verordnungshaken auf checked = false, indeterminate = false.
 * Ergebnis: identischer Zustand wie direkt nach verordnungenRendern.
 *
 * Wird aufgerufen, wenn der Nutzer stattdessen einen Termin hakt — dann soll
 * die Verordnungsliste sichtbar bleiben, aber keine Auswahl enthalten.
 */
export function verordnungAuswahlLeeren() {
  for (const zst of _zustand) {
    zst.aktiv = false;
    // Voreinstellung: alle Behandlungen wieder in die Menge
    zst.behandlungIds = new Set(zst.allBehIds);
    // Alle Unterhaken zurücksetzen
    for (const sc of zst.subCbs) sc.checked = true;
    // Verordnungshaken zurücksetzen
    if (zst.vordCb) {
      zst.vordCb.checked = false;
      zst.vordCb.indeterminate = false;
    }
  }
}

/**
 * Gegenstück zu `verordnungAuswahlLeeren`: eine Verordnung als gewählt
 * vormerken, OHNE `onAuswahl` auszulösen.
 *
 * Für „Rechnung aus Verordnung" (module/rechnung-bruecke.js): die Zeilen sind
 * dort schon vorbefüllt, das Häkchen stand aber leer daneben (canli-test
 * 10.10.2026, P3). `onAuswahl` darf hier nicht laufen — es würde die
 * vorbefüllten Zeilen durch die aus den Positionskodes ersetzen.
 *
 * @param {string} vordId
 * @param {string[]} [behandlungIds]  leer/fehlend = alle verfügbaren
 * @param {{ auswahlMelden?: boolean }} [optionen] Auswahl wie bei einem Klick übernehmen
 * @returns {boolean} ob die Verordnung in der Liste stand und vorgemerkt wurde
 */
export function verordnungVormerken(vordId, behandlungIds, { auswahlMelden = false } = {}) {
  const zst = _zustand.find(z => z.vordId === vordId);
  if (!zst) return false;
  const verfuegbar = zst.subCbs.filter(sc => !sc.disabled).map(sc => sc.dataset.behId);
  const wunsch = Array.isArray(behandlungIds) && behandlungIds.length ? new Set(behandlungIds) : null;
  const gewaehlt = wunsch ? verfuegbar.filter(id => wunsch.has(id)) : verfuegbar;
  if (!gewaehlt.length) return false;
  zst.behandlungIds = new Set(gewaehlt);
  zst.aktiv = true;
  for (const sc of zst.subCbs) sc.checked = !sc.disabled && zst.behandlungIds.has(sc.dataset.behId);
  if (zst.vordCb) {
    zst.vordCb.checked = true;
    zst.vordCb.indeterminate = gewaehlt.length < verfuegbar.length;
  }
  if (auswahlMelden) _onAuswahl?.();
  return true;
}

/**
 * Gibt den aktuellen Auswahlstand zurück.
 *
 * @returns {{
 *   zeilen: Array,                // {title, quantity, unit_price} — für invLines
 *   prescriptionId: string|null,  // nur wenn genau eine Verordnung aktiv
 *   invoiceType: string|null,    // Zahler der eindeutigen Verordnung
 *   notizZeile: string|null,      // Podologie-Bezug für invoices.notes
 *   anzahl: number,               // Anzahl gewählter Behandlungen
 *   podoBehandlungIdsJe: Object<string, string[]>  // gewählte podologie_behandlungen je Verordnung — für invoice_id
 * }}
 */
export function verordnungAuswahl() {
  const zeilen = [];
  const aktiveVerordnungen = [];
  const notizTeile = [];
  const podoBehandlungIdsJe = {};

  for (let vi = 0; vi < _liste.length; vi++) {
    const vord = _liste[vi];
    const zst = _zustand[vi];
    // Überspringe Verordnungen, die nicht aktiv oder leer sind.
    // aktiv = false bedeutet: die gesetzten Unterhaken sind nur Voreinstellung,
    // noch keine Auswahl durch den Nutzer.
    if (!zst || !zst.aktiv || zst.behandlungIds.size === 0) continue;

    for (const beh of vord.behandlungen) {
      if (!zst.behandlungIds.has(beh.id)) continue;
      zeilen.push(...beh.zeilen);
      if (vord.quelle === 'podologie') (podoBehandlungIdsJe[vord.id] ||= []).push(beh.id);
    }

    aktiveVerordnungen.push(vord);
    if (vord.quelle === 'podologie') {
      notizTeile.push('Verordnung vom ' + _datumDE(vord.datum) + ' (ID: ' + vord.id + ')');
    }
  }

  const rezept = aktiveVerordnungen.length === 1 ? aktiveVerordnungen[0] : null;
  const prescriptionId = rezept?.id || null;
  const invoiceType = rezept
    ? (istPrivatRezeptart(rezept.rezeptart) ? zahlertypAusRezeptart(rezept.rezeptart) : 'gkv')
    : null;
  const notizZeile = notizTeile.length ? notizTeile.join(' · ') : null;

  return { zeilen, prescriptionId, invoiceType, notizZeile, anzahl: zeilen.length, podoBehandlungIdsJe };
}
