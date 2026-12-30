/**
 * rechnung-editor.js — der Rechnungseditor, Stück für Stück aus dashboard.js
 * herausgelöst (Umzingelung nach Konsey 2026-08-13: was angefasst wird, zieht um).
 *
 * Hier landen die Teile, die beim Live-Test vom 15.08.2026 aufgefallen sind.
 */

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { istInternerBlocker } from './kalender-blocker-regel.js?v=20261228bi1';
import { alsBerlinDatum } from './berlin-datum.js';
import { istKasse } from './rezeptart.js?v=20261006a';
import { verordnungenZuruecksetzen } from './rechnung-verordnung.js?v=20261230pp1';
import { normalizeBereich } from './heilmittel-zeilen.js?v=20261230pp1';
import { rechnungspositionenFehler } from './rechnung-editor-betraege.js?v=20261214n1';
import { zeilenSteuerVon } from './rechnung-steuer.js?v=20261214n1';
import { preisAusService } from './rechnung-bruecke.js?v=20261229m5';
import { istErgoBg, istGkvLeistung, BG_TARIF_FEHLT_TEXT } from './ergo-bg.js?v=20261229m5';

/**
 * Lädt die Termine eines Patienten für die Einzeltermin-Auswahl (Selbstzahler).
 *
 * Umzug aus dashboard.js (loadPatientBookings) — Konsey/Aufgabe 2026-08-15:
 * Der Verordnungsblock ist die neue primäre Abrechnungseinheit. Diese Funktion
 * bleibt für Selbstzahler ohne Verordnung und für Praxen, die noch keine
 * Verordnungen erfasst haben.
 *
 * Inhalt: unverändert aus dashboard.js — inklusive der Kommentare über lead_id,
 * die teuer erkämpft sind. Einzige Anpassungen: supabase → sb, getOwnerId() → ownerId.
 *
 * @param {object} sb        Supabase-Client
 * @param {object} opts
 * @param {string} opts.ownerId
 * @param {string} opts.leadId   Patient-ID (leads.id)
 * @returns {Promise<Array>} bookings-Zeilen mit services-Join
 */
export async function terminAuswahlLaden(sb, { ownerId, leadId }) {
  const patientId = leadId;
  if (!patientId) return [];

  // 1. Bookings linked through prescription_sessions for this patient
  // B-07: ohne diese Auskunft keine Liste — ungeprüft angeboten wären
  // Verordnungs-Termine wieder als Selbstzahler wählbar (Doppelabrechnung).
  const { data: linkedRows, error: linkedErr } = await sb
    .from('prescription_sessions')
    .select('booking_id, prescriptions!inner(patient_id)')
    .eq('prescriptions.patient_id', patientId)
    .not('booking_id', 'is', null);
  if (linkedErr) { console.error('[bookings:verordnung]', linkedErr); return []; }
  const linkedIds = (linkedRows || []).map(r => r.booking_id).filter(Boolean);

  // 2. Bookings matched by lead_id / prescription_sessions (UUID-only) plus legacy
  //    rows without lead_id matched in memory — P5: keine Namen, Telefonnummern oder
  //    E-Mails mehr in PostgREST-GET-URLs.
  const { data: lead } = await sb
    .from('leads')
    .select('first_name,last_name,title,phone,email,phone_normalized')
    .eq('id', patientId)
    .maybeSingle();

  const BOOKING_SELECT = 'id,start_time,end_time,status,no_show,customer_name,service_id,verordnung_id, services(title,price,duration_minutes,price_config), booking_leistungen(anzahl,sort_order,services(title,price,duration_minutes,price_config))';
  const BOOKING_SELECT_ALT = 'id,lead_id,start_time,end_time,status,no_show,customer_name,customer_phone,customer_phone_normalized,customer_email,service_id,verordnung_id, services(title,code,price,duration_minutes,price_config), booking_leistungen(anzahl,sort_order,services(title,price,duration_minutes,price_config))';

  // `booking_leistungen` seit Ops 235: ein Termin trägt mehrere Leistungen.
  // Ohne diesen Join las die Rechnungsmaske nur `service_id` — also die
  // Hauptleistung (sort_order 0) — und liess jede weitere lautlos weg.
  let directQuery = sb.from('bookings')
    .select(BOOKING_SELECT)
    .eq('owner_id', ownerId)
    .neq('status', 'cancelled')
    .order('start_time', { ascending: false });

  if (linkedIds.length) {
    directQuery = directQuery.or(`id.in.(${linkedIds.join(',')}),lead_id.eq.${patientId}`);
  } else {
    directQuery = directQuery.eq('lead_id', patientId);
  }

  const { data: directData, error } = await directQuery;
  if (error) { console.error('[bookings]', error); return []; }

  const names = new Set();
  if (lead?.title) names.add(String(lead.title).trim());
  const composed = [lead?.first_name, lead?.last_name].filter(Boolean).join(' ').trim();
  if (composed) names.add(composed);
  const telRoh = String(lead?.phone || '').trim();
  const telNorm = String(lead?.phone_normalized || '').trim();
  const telZiffern = (telNorm || telRoh).replace(/\D/g, '');
  const mailLc = String(lead?.email || '').trim().toLowerCase();

  let legacyMatches = [];
  if (names.size || telRoh || telNorm || mailLc) {
    const { data: orphanRows, error: orphanErr } = await sb.from('bookings')
      .select(BOOKING_SELECT_ALT)
      .eq('owner_id', ownerId)
      .is('lead_id', null)
      .neq('status', 'cancelled')
      .order('start_time', { ascending: false });
    if (orphanErr) {
      console.error('[bookings:legacy]', orphanErr);
    } else {
      legacyMatches = (orphanRows || []).filter((b) => {
        if (b.lead_id != null || istInternerBlocker(b)) return false;
        const bName = String(b.customer_name || '').trim();
        if (bName && names.has(bName)) return true;
        if (telRoh && b.customer_phone === telRoh) return true;
        if (telNorm && b.customer_phone_normalized === telNorm) return true;
        if (telZiffern) {
          const bZiff = String(b.customer_phone_normalized || b.customer_phone || '').replace(/\D/g, '');
          if (bZiff && bZiff === telZiffern) return true;
        }
        if (mailLc && String(b.customer_email || '').trim().toLowerCase() === mailLc) return true;
        return false;
      });
    }
  }

  // Dedupe just in case linkedIds overlapped with lead_id or legacy matches.
  // B-01 (#419): Termine, die über prescription_sessions oder bookings.verordnung_id
  // an einer Verordnung hängen, werden als verordnung_gebunden markiert, damit sie
  // im Selbstzahler-Editor nicht doppelt abgerechnet werden können.
  const linkedIdSet = new Set(linkedIds);
  const seen = new Set();
  return [...(directData || []), ...legacyMatches]
    .filter(b => (seen.has(b.id) ? false : (seen.add(b.id), true)))
    .map(b => ((linkedIdSet.has(b.id) || Boolean(b.verordnung_id)) ? { ...b, verordnung_gebunden: true } : b))
    // B-07 (gkv-302): Nicht erschienen ist keine Behandlung; ein Ausfall läuft nur
    // über ausfallrechnungen. Die Sitzungen werden dabei freigegeben
    // (no_show_session_links) — ohne diese Marke stünde der Termin als Privatbehandlung da.
    .map(b => ((b.status === 'no_show' || b.no_show === true) ? { ...b, nicht_erschienen: true } : b))
    .sort((a, b) => String(b.start_time || '').localeCompare(String(a.start_time || '')));
}

/* ═══════════════════════════════════════════════════════════════════════════
   Die Leistungen EINES Termins — Ops-Karte 59e8e698
   ═══════════════════════════════════════════════════════════════════════════

   Seit Ops 235 kann ein Termin mehrere Leistungen tragen („Behandlung +
   Eingangsbefundung"). Die Rechnungsmaske las aber weiterhin nur
   `bookings.service_id`. Das ist die Hauptleistung, die
   `trg_booking_hauptleistung` aus `sort_order = 0` zurückschreibt — also genau
   EINE von zwei. Die zweite tauchte auf der Selbstzahlerrechnung nie auf.

   Kein Fehler, keine Warnung: die Rechnung sah vollständig aus und war zu
   billig. Das ist dieselbe Klasse wie der stille Kombi-Termin (42a66a3b) —
   was schweigend weniger wird, merkt niemand.

   ⚠️ Preis: hier wird der PRIVATpreis aus dem Leistungskatalog gebildet, nicht
   der GKV-Tarif. Das ist Absicht und in `module/rechnung-bruecke.js`
   ausführlich begründet („Warum nicht der GKV-Preis"): die Selbstzahlerrechnung
   ist frei kalkuliert. Der GKV-Fall wird vom Aufrufer oben drübergelegt, wenn
   der Patient gesetzlich versichert ist.
*/

// preisAusService kommt jetzt aus module/rechnung-bruecke.js (Ops #288,
// 17.09.2026 zusammengeführt) — hier weiterhin re-exportiert, weil Aufrufer
// und Test in dieser Datei den Namen von hier importieren.
export { preisAusService };

/**
 * Was auf diesem Termin erbracht wurde — eine Zeile je Leistung.
 *
 * Rückfall auf `bookings.services`, wenn keine `booking_leistungen` da sind:
 * Termine von vor dem 03.09.2026 und alle Wege ausserhalb der Terminmaske
 * (Backend `booking/create`, Serien, Warteliste-Nachrücker, Termin-Anfrage)
 * schreiben bis heute keine Zeile — sie tragen genau eine Leistung, und die
 * steht in `service_id`. Ohne den Rückfall wäre für sie die Liste leer.
 *
 * @param {object} booking  Zeile aus `terminAuswahlLaden()`
 * @returns {{title:string, unit_price:number, quantity:number, duration:number}[]}
 */
export function terminLeistungen(booking, { keinGkvPreis = false } = {}) {
  const preis = (svc) => (keinGkvPreis && istGkvLeistung(svc) ? 0 : preisAusService(svc));
  const zeilen = (booking?.booking_leistungen || [])
    .slice()
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map(z => ({
      title: z.services?.title || 'Leistung',
      unit_price: preis(z.services),
      quantity: Math.max(1, parseInt(z.anzahl, 10) || 1),
      duration: parseInt(z.services?.duration_minutes, 10) || 0,
      ...(keinGkvPreis && istGkvLeistung(z.services) ? { gkvGesperrt: true } : {}),
    }));
  if (zeilen.length) return zeilen;

  if (!booking?.services && !booking?.service_id) return [];
  return [{
    title: booking?.services?.title || 'Leistung',
    unit_price: preis(booking?.services),
    quantity: 1,
    duration: parseInt(booking?.services?.duration_minutes, 10) || 0,
    ...(keinGkvPreis && istGkvLeistung(booking?.services) ? { gkvGesperrt: true } : {}),
  }];
}

/**
 * Die Beschriftung eines Termins in der Auswahlliste.
 *
 * Bei mehreren Leistungen werden sie mit „+" genannt und die Summe gezeigt —
 * sonst stünde dort ein Preis, den die Zeile darunter nicht erklärt.
 */
export function terminBeschriftung(booking, { escapeHtml, formatEur }) {
  const zeilen = terminLeistungen(booking);
  const dt = new Date(booking.start_time).toLocaleString('de-DE', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const namen = zeilen.map(z => (z.quantity > 1 ? `${z.quantity}× ${z.title}` : z.title)).join(' + ');
  const summe = zeilen.reduce((s, z) => s + z.unit_price * z.quantity, 0);
  const dauer = zeilen.reduce((s, z) => s + z.duration, 0);
  return `${escapeHtml(dt)} — <strong>${escapeHtml(namen || 'Leistung')}</strong>`
    + (dauer > 0 ? ` (${dauer} Min)` : '')
    + (summe > 0 ? ` — ${escapeHtml(formatEur(summe))}` : '');
}

/**
 * Rendert die Checkbox-Liste für die Einzeltermin-Auswahl im Rechnungseditor.
 * Verordnungsgebundene Termine (B-01, #419) sind gesperrt und klar markiert,
 * um Doppelabrechnungen zwischen Kassen-/Verordnungsweg und Selbstzahlerrechnung
 * auszuschließen.
 *
 * @param {Array<Record<string, any>>} bookings
 * @param {{ escapeHtml: Function, formatEur: Function }} deps
 * @returns {string}
 */
export function terminCheckboxenHtml(bookings, { escapeHtml, formatEur }) {
  return (bookings || []).map((b) => {
    const vo = Boolean(b?.verordnung_gebunden || b?.verordnung_id);
    const gesperrt = vo || Boolean(b?.nicht_erschienen);
    const id = escapeHtml(String(b?.id ?? ''));
    const text = terminBeschriftung(b, { escapeHtml, formatEur });
    const hinweis = gesperrt
      ? ` <span style="color:var(--text-muted);font-size:12px;">· ${vo ? 'gehört zu Verordnung' : 'nicht erschienen'}</span>`
      : '';
    const stil = gesperrt
      ? 'display:flex;align-items:center;gap:8px;font-size:13px;padding:3px 0;opacity:0.6;cursor:not-allowed;'
      : 'display:flex;align-items:center;gap:8px;font-size:13px;padding:3px 0;cursor:pointer;';
    const titel = vo ? 'Gehört zu einer Verordnung — Abrechnung über Verordnungsblock' : 'Nicht erschienen — keine Behandlung, Ausfall nur über Ausfallrechnung';
    const attr = gesperrt ? ` disabled aria-disabled="true" title="${titel}"` : '';
    return `<label style="${stil}">
      <input type="checkbox" id="invchk-${id}" data-bid="${id}"${attr} />
      <span>${text}${hinweis}</span>
    </label>`;
  }).join('');
}

/**
 * Die Auswahlliste einer Rechnungszeile.
 *
 * Fehler aus dem Live-Test: „Hizmet seçin yazıyor hala dropdown'da ve hizmet boş
 * gözüküyor … fiyat iniyor ama ismi inmiyor."
 *
 * Ursache: die Liste wurde ausschliesslich aus dem Leistungskatalog der Praxis
 * (`ownerServices`) gebaut. Eine Zeile, die aus einem Termin übernommen wurde,
 * trägt aber den Titel, unter dem der Termin gebucht war — heisst der im
 * Katalog anders oder steht er gar nicht (mehr) darin, passte kein `<option>`,
 * und das Feld fiel auf „-- Leistung wählen --" zurück. Der Titel war die ganze
 * Zeit in der Zeile; nur die Liste konnte ihn nicht darstellen.
 *
 * Deshalb: ein Titel, der nicht im Katalog steht, bekommt seinen eigenen
 * Eintrag. Der Beleg zeigt damit, was tatsächlich gebucht wurde, statt einer
 * leeren Auswahl.
 *
 * @param {Array} ownerServices
 * @param {string} selectedTitle
 * @param {Function} escapeHtml
 * @returns {string} HTML der <option>-Liste
 */
export function leistungOptionen(ownerServices, selectedTitle, escapeHtml) {
  const katalog = ownerServices || [];
  const titel = (selectedTitle || '').trim();
  const imKatalog = katalog.some(s => (s.title || '') === titel);

  const eigener = (titel && !imKatalog)
    ? `<option value="${escapeHtml(titel)}" data-price="0" selected>${escapeHtml(titel)}</option>`
    : '';

  const opts = katalog.map(s =>
    `<option value="${escapeHtml(s.title || '')}" data-price="${parseFloat(s.price) || 0}"${(s.title || '') === titel ? ' selected' : ''}>${escapeHtml(s.title || '')}</option>`
  ).join('');

  return `<option value="" data-price="0"${titel ? '' : ' selected'}>-- Leistung wählen --</option>${eigener}${opts}`;
}

/**
 * Leert die Terminauswahl und den Verordnungsblock über der Leistungstabelle.
 *
 * Fehler aus dem Live-Test: Rechnungen verlassen, zurückkommen — kein Patient
 * ausgewählt, aber die Termine des vorigen Patienten stehen noch da, samt
 * gesetzter Haken. `resetInvEditor()` räumte Zeilen, Patient und Summen auf,
 * fasste diesen Block aber nicht an. Wer dann speicherte, hängte die Termine
 * des einen Patienten an die Rechnung des nächsten.
 *
 * Dasselbe gilt für den Verordnungsblock: invVordList und invVordWrap werden
 * hier ebenfalls geleert/versteckt, damit die Verordnungen des vorigen Patienten
 * nicht stehen bleiben.
 */
export function leereTerminAuswahl() {
  const checks = document.getElementById('invBookingChecks');
  if (checks) checks.innerHTML = '';
  const wrap = document.getElementById('invBookingWrap');
  if (wrap) wrap.hidden = true;
  // Verordnungsblock (neu): ebenfalls leeren, damit der vorige Patient
  // nicht in der Auswahl der nächsten Rechnung erscheint. Das DOM allein
  // reicht dafür nicht — die Auswahl lebt als Modulzustand weiter.
  verordnungenZuruecksetzen();
  const vordList = document.getElementById('invVordList');
  if (vordList) vordList.innerHTML = '';
  const vordWrap = document.getElementById('invVordWrap');
  if (vordWrap) vordWrap.hidden = true;
  const info = document.getElementById('invPatientInfo');
  if (info) info.textContent = '';
}


/**
 * Baut eine Tabellenzeile für den Rechnungseditor.
 *
 * Umzug aus dashboard.js (buildInvLineRow) — Konsey 2026-08-13: was angefasst
 * wird, zieht um. Der Picker (rechnung-leistung-picker.js) ersetzt das Anlegen
 * leerer Zeilen; diese Funktion rendert Zeilen, die bereits einen Titel tragen.
 *
 * @param {object} line          {title, quantity, unit_price}
 * @param {number} idx           Zeilenindex in invLines
 * @param {object} deps
 * @param {Array}  deps.ownerServices
 * @param {Function} deps.escapeHtml
 * @param {Function} deps.formatEur
 * @param {boolean} [deps.steuerAktiv]
 * @returns {string} HTML-String für ein <tr>
 */
export function baueLeistungszeile(line, idx, { ownerServices, escapeHtml, formatEur, steuerAktiv }) {
  const netto = steuerAktiv && line.netto_einzelpreis != null;
  const menge = Number(line.quantity ?? 1);
  const preis = Number(netto ? line.netto_einzelpreis : line.unit_price ?? 0);
  const positionsbetrag = rechnungspositionenFehler([line]) ? '—' : formatEur(menge * preis) + (netto ? ' netto' : '');
  const steuerart = line.ust_satz == null ? '' : Number(line.ust_satz) === 19 ? 'kosmetisch' : 'medizinisch';
  return `<tr data-idx="${idx}">
    <td><select class="form-select inv-line-svc" style="min-width:180px;font-size:13px;">${leistungOptionen(ownerServices, line.title || '', escapeHtml)}</select>
      ${steuerAktiv ? `<select class="form-select inv-line-tax" aria-label="Leistungsart Position ${idx + 1}" style="margin-top:4px;">
        <option value="" disabled ${!steuerart ? 'selected' : ''}>Leistungsart wählen</option>
        <option value="medizinisch" ${steuerart === 'medizinisch' ? 'selected' : ''}>Medizinisch</option>
        <option value="kosmetisch" ${steuerart === 'kosmetisch' ? 'selected' : ''}>Kosmetisch (19 %)</option>
      </select>` : ''}
    </td>
    <td><input type="number" class="form-input inv-line-qty" aria-label="Menge Position ${idx + 1}" value="${menge}" min="0" required style="width:72px;text-align:center;" /></td>
    <td>
      <input type="number" class="form-input inv-line-price" aria-label="Einzelpreis Position ${idx + 1}" value="${preis}" min="0" step="0.01" required style="width:100px;text-align:right;" />
      ${steuerAktiv ? `<select class="form-select inv-line-price-basis" aria-label="Preisbasis Position ${idx + 1}" style="margin-top:4px;">
        <option value="brutto" ${!netto ? 'selected' : ''}>Brutto · Endpreis</option>
        <option value="netto" ${netto ? 'selected' : ''}>Netto · vor USt</option>
      </select>` : ''}
    </td>
    <td class="inv-line-amount" style="text-align:right;font-weight:600;">${positionsbetrag}</td>
    <td><button class="btn-icon inv-del-line" type="button" title="Entfernen">🗑</button></td>
  </tr>`;
}

/**
 * Preis einer Leistung im Rechnungseditor / Leistungs-Picker.
 * Bei BG-Verordnungen in der Ergotherapie wird kein § 125-Kassenpreis übernommen; selbst eingetragene Preise bleiben möglich.
 * @param {any} service
 * @param {{ typ?: string | null, bereich?: string | null, gkvPreise?: Record<string, number> | null }} [opt]
 * @returns {number}
 */
export function rechnungsLeistungPreis(service, { typ = null, bereich = null, gkvPreise = null } = {}) {
  if (istErgoBg({ rezeptart: typ, bereich }) && istGkvLeistung(service)) return 0;
  return (typ === 'gkv' && service?.gkv_position_nr && gkvPreise?.[service.gkv_position_nr]) || parseFloat(service?.price) || 0;
}

/**
 * Bindet Preisbearbeitung und Steuerwahl je Position. Beim Wechsel der Preisbasis
 * bleibt der eingegebene Wert stehen und wird nach der neuen Basis interpretiert.
 */
export function verdrahteRechnungspositionen(tbody, getLines, katalog, gkvPreise, formatEur, aktualisieren, opt = {}) {
  tbody.querySelectorAll('tr[data-idx]').forEach((row, i) => {
    const position = () => getLines()[i];
    const preis = row.querySelector('.inv-line-price');
    const basis = row.querySelector('.inv-line-price-basis');
    const art = row.querySelector('.inv-line-tax');
    const leistung = row.querySelector('.inv-line-svc');
    const menge = row.querySelector('.inv-line-qty');
    const gesamt = row.querySelector('.inv-line-amount');
    const betrag = () => preis.valueAsNumber;
    const aktualisiereBetrag = () => {
      const netto = basis?.value === 'netto';
      gesamt.textContent = rechnungspositionenFehler([position()])
        ? '—' : formatEur(Number(position().quantity ?? 1) * betrag()) + (netto ? ' netto' : '');
      aktualisieren();
    };

    leistung.onchange = () => {
      const zeile = position();
      const option = leistung.options[leistung.selectedIndex];
      const service = katalog.find(s => s.title === option.value);
      zeile.title = option.value;
      const sperrtBg = istErgoBg({ rezeptart: opt?.typ, bereich: opt?.bereich }) && istGkvLeistung(service);
      zeile.unit_price = sperrtBg ? 0 : (gkvPreise?.[service?.gkv_position_nr] || Number(option.dataset.price) || 0);
      if (sperrtBg) opt?.melde?.(BG_TARIF_FEHLT_TEXT, 'warning');
      delete zeile.netto_einzelpreis;
      aktualisieren(leistung);
    };
    menge.oninput = () => { position().quantity = menge.valueAsNumber; aktualisiereBetrag(); };
    preis.oninput = () => {
      const zeile = position();
      if (basis?.value === 'netto') zeile.netto_einzelpreis = betrag();
      else { zeile.unit_price = betrag(); delete zeile.netto_einzelpreis; }
      aktualisiereBetrag();
    };
    if (basis) basis.onchange = () => {
      const zeile = position();
      if (basis.value === 'netto') zeile.netto_einzelpreis = betrag();
      else { zeile.unit_price = betrag(); delete zeile.netto_einzelpreis; }
      aktualisieren(basis);
    };
    if (art) art.onchange = () => { Object.assign(position(), zeilenSteuerVon(art.value)); aktualisieren(art); };
    row.querySelector('.inv-del-line').onclick = () => { getLines().splice(i, 1); aktualisieren(row); };
  });
}

/**
 * Summiert Mengen nur für identische Positionen. Steuer, Leistungsdatum und
 * Herkunft bleiben für den gespeicherten Beleg und den Ausdruck erhalten.
 * `sitzung_ids` und `leistungsdaten` (Behandlungstage) trennen nicht, sondern werden je Position gesammelt.
 *
 * Umzug aus dashboard.js — wird von rechnung-druck.js als übergebene
 * Abhängigkeit genutzt und muss daher exportiert sein.
 *
 * @param {Array} lines  [{title, quantity, unit_price}]
 * @returns {Array}
 */
export function aggregateInvLines(lines) {
  const groups = new Map();
  for (const l of lines || []) {
    const { quantity, sitzung_ids: ids, leistungsdaten: tage, ...position } = l;
    position.title = (position.title || '').trim();
    position.unit_price = parseFloat(position.unit_price) || 0;
    const key = JSON.stringify(Object.keys(position).sort().map(k => [k, position[k]]));
    if (!groups.has(key)) {
      groups.set(key, { ...position, quantity: 0 });
    }
    const gruppe = groups.get(key);
    gruppe.quantity += parseFloat(quantity) || 1;
    if (Array.isArray(ids) && ids.length) gruppe.sitzung_ids = [...new Set([...(gruppe.sitzung_ids || []), ...ids])];
    if (Array.isArray(tage) && tage.length) gruppe.leistungsdaten = [...new Set([...(gruppe.leistungsdaten || []), ...tage])].sort();
  }
  return Array.from(groups.values());
}

/**
 * Der leere Editor-Zustand — an einer Stelle, damit ein vergessenes Feld
 * auffällt statt im Stillen liegen zu bleiben.
 *
 * `invPatientInsuranceType` fehlte hier bis 09.09.2026: nach einer
 * Privatrechnung blieb der Wert stehen, und `preisFuer()` im Leistungs-Picker
 * sowie `updateInvForInsuranceType()` rechneten für die nächste Rechnung
 * (z. B. einen GKV-Patienten) mit dem alten Versichertentyp weiter — bis der
 * Patienten-`change`-Handler ihn überschrieb.
 *
 * @returns {{invLines:Array, invPatientId:null, invPrescriptionId:null,
 *            invVerordnungId:null, invBehandlungIds:Array, invPatientInsuranceType:null}}
 */
export function leererEditorZustand() {
  return {
    invLines: [],
    invPatientId: null,
    invPrescriptionId: null,
    invVerordnungId: null,
    invBehandlungIds: [],
    invPatientInsuranceType: null,
  };
}

/** Codes aus ergoSperre() (api-backend/billing/codes/ergo-125a.js). */
const ERGO_SPERREN = ['ERGO_BLANKO_NICHT_ABRECHENBAR', 'TELEMEDIZIN_NICHT_ABRECHENBAR', 'POSITION_54503_ALTFALL', 'ERGO_VERTRAG_GEMISCHT'];

const ZUZAHLUNG_UNGEPRUEFT = 'Die Zuzahlung konnte nicht geprüft werden. Bitte erneut versuchen.';

/** Verbindliches Soll vom Server. null = keine Antwort (kein Netz, nicht angemeldet, Adresse fehlt).
 * @param {{supabase:any,rezeptId:string,apiBase:string|null,fetchFn?:typeof fetch}} opts
 * @returns {Promise<{ok:boolean,status:number,daten:any}|null>}
 */
async function holeServerSoll({ supabase, rezeptId, apiBase, fetchFn }) {
  if (!apiBase || !fetchFn) return null;
  try {
    const tok = (await supabase.auth?.getSession?.())?.data?.session?.access_token;
    if (!tok) return null;
    const r = await fetchFn(`${apiBase}/billing/zuzahlung/soll/${encodeURIComponent(rezeptId)}`, {
      headers: { Authorization: `Bearer ${tok}` },
    });
    return { ok: r.ok, status: r.status, daten: await r.json().catch(() => null) };
  } catch { return null; }
}

/** Prüft den Rezeptbezug, bevor Eigenanteil oder Kassenzuzahlung gespeichert werden.
 * Nutzt bei gesetzter `apiBase` die verbindliche E1-Soll-Berechnung (`GET /billing/zuzahlung/soll/:id`).
 * Ergo und Logo speichern nur mit Serverantwort; Physio und Podologie fallen auf den hinterlegten Betrag zurück.
 * @param {{supabase:any,rezeptId?:string|null,invoiceType?:string|null,betrag:number,apiBase?:string|null,fetchFn?:typeof fetch}} opts
 */
export async function pruefeZuzahlungsBezug({ supabase, rezeptId, invoiceType, betrag, apiBase = null, fetchFn = typeof fetch === 'function' ? fetch : undefined }) {
  const ohneBetrag = !(betrag > 0);
  if (['privat', 'selbstzahler', 'bg'].includes(invoiceType) || (ohneBetrag && !rezeptId)) return null;
  const BEFREIT = 'Die Verordnung ist zuzahlungsbefreit. Bitte Eigenanteil und Kassenzuzahlung auf 0 setzen.';
  if (!rezeptId) return 'Zuzahlung erfordert eine zugeordnete GKV-Verordnung. Bitte zuerst die Verordnung wählen.';
  const { data, error } = await supabase.from('prescriptions')
    .select('therapie_bereich,rezeptart,zuzahlung_befreit,zuzahlung_kassiert_am,zuzahlung_eur')
    .eq('id', rezeptId).maybeSingle();
  const bereich = data?.therapie_bereich ? normalizeBereich(data.therapie_bereich) : null;
  if (ohneBetrag) {
    // Auch mit Zuzahlung 0 speichert die Rechnung Leistungszeilen und Zwischensumme, der DMRZ-Export macht daraus
    // einen Kassenbetrag. Deshalb hält nur die Ergo-Sperre an; befreit, kassiert oder abweichend bleibt erlaubt.
    if (error) return ZUZAHLUNG_UNGEPRUEFT;
    if (!data || !istKasse(data.rezeptart) || (bereich && bereich !== 'ergo')) return null;
    const antwort = await holeServerSoll({ supabase, rezeptId, apiBase, fetchFn });
    if (antwort?.status === 422) return ERGO_SPERREN.includes(antwort.daten?.code) ? antwort.daten.error : null;
    return bereich === 'ergo' && !antwort?.ok ? ZUZAHLUNG_UNGEPRUEFT : null;
  }
  if (error || !data) return 'GKV-Verordnung konnte nicht geprüft werden. Bitte erneut versuchen.';
  if (!istKasse(data.rezeptart)) return 'Zuzahlung ist nur bei einer GKV-Verordnung möglich.';
  if (data.zuzahlung_kassiert_am) return 'Für diese Verordnung wurde bereits kassiert. ' + fb('Bitte den Zahlungsstand am Rezept prüfen.');
  // B1: Wenn apiBase vorliegt, E1-Soll vom Server prüfen (statt nur prescriptions.zuzahlung_eur).
  const antwort = await holeServerSoll({ supabase, rezeptId, apiBase, fetchFn });
  const soll = antwort?.ok ? antwort.daten : null;
  if (soll?.befreit) return BEFREIT;
  if (soll && Number.isFinite(Number(soll.forderung)) && Number(soll.forderung) >= 0) {
    if (Math.round(Number(soll.forderung) * 100) !== Math.round(betrag * 100)) {
      const sollTxt = Number(soll.forderung).toFixed(2).replace('.', ',') + ' €';
      return `Der Zahlbetrag weicht vom Zuzahlungs-Soll (${sollTxt}) ab. ${fb('Bitte den Betrag am Rezept prüfen.')}`;
    }
    return null;
  }
  const nurMitServer = bereich ? ['ergo', 'logo'].includes(bereich) : ERGO_SPERREN.includes(antwort?.daten?.code);
  if (nurMitServer) {
    if (antwort?.status !== 422) return ZUZAHLUNG_UNGEPRUEFT;
    return antwort.daten?.error || 'Die Zuzahlung kann für diese Verordnung nicht berechnet werden. Bitte die Verordnung prüfen.';
  }
  // Nur ohne Serverantwort: das Kennzeichen gilt für den Ausstellungstag, der Server rechnet je Leistungstag (H1).
  if (data.zuzahlung_befreit) return BEFREIT;
  // Ältere Rezepte können noch kein hinterlegtes Soll haben. Eine gespeicherte 0 ist ein bekanntes Soll.
  if (data.zuzahlung_eur != null && Math.round(Number(data.zuzahlung_eur) * 100) !== Math.round(betrag * 100)) {
    return 'Der Zahlbetrag weicht von der hinterlegten Zuzahlung ab. ' + fb('Bitte den Betrag am Rezept prüfen.');
  }
  return null;
}

/** Markierte Einzeltermine mit dem Preis der gewählten Rechnungsart übernehmen. */
export function gewaehlteTerminpositionen(container, termine, leistungen, typ, gkvPreise, bereich = null) {
  // BG in der Ergotherapie: kein § 125-Kassenpreis, auch nicht über den Termin.
  const keinGkvPreis = istErgoBg({ rezeptart: typ, bereich });
  const gewaehlt = Array.from(container.querySelectorAll('input[type="checkbox"]:checked'))
    .map(cb => termine.find(b => b.id === cb.dataset.bid))
    .filter(b => b && !b.verordnung_gebunden && !b.verordnung_id && !b.nicht_erschienen);
  // Behandlungstag je Position: daraus entsteht der Leistungszeitraum der Rechnung (§ 14 Abs. 4 Nr. 6 UStG).
  return gewaehlt.flatMap(b => terminLeistungen(b, { keinGkvPreis }).map(({ gkvGesperrt: _, ...z }) => (b.start_time ? { ...z, leistungsdaten: [alsBerlinDatum(b.start_time)] } : z))).map(zeile => {
    const leistung = leistungen.find(s => s.title === zeile.title);
    const tarif = typ === 'gkv' && leistung?.gkv_position_nr && gkvPreise?.[leistung.gkv_position_nr];
    return { ...zeile, unit_price: tarif || zeile.unit_price };
  });
}

export function zeigeRechnungsQuellen(verordnungen, termine) {
  const info = document.getElementById('invPatientInfo');
  if (!info) return;
  const teile = [];
  if (verordnungen) teile.push(verordnungen + ' Verordnung(en)');
  if (termine) teile.push(termine + ' Termin(e)');
  info.textContent = teile.length ? teile.join(', ') + ' gefunden.' : 'Keine Verordnung hinterlegt.';
}
