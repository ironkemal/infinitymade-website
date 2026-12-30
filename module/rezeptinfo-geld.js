/**
 * rezeptinfo-geld.js — die Geldzeile der Rezeptinfo im Terminkalender-Panel.
 *
 * Warum es das gibt
 * ─────────────────
 * Die Rezeptinfo zeigte Verordnungsnummer, Arzt und Ausstellungsdatum — Angaben,
 * die man beim Anlegen der Verordnung braucht und danach nie wieder. Was beim
 * Behandeln wirklich gefragt wird, stand nicht da.
 *
 *   Kemal, 31.08.2026: „dann anstatt Nummer, Arzt, Datum in der Rezept-Info …
 *   dass wir Zuzahlung und daneben die gesamte Summe sehen, und daneben mit
 *   einem Euro-Button — also einem Button, wenn man drauf klickt, dass man die
 *   Rechnung erstellt."
 *
 * Der Knopf richtet sich nach dem Patienten
 * ─────────────────────────────────────────
 *   Kemal, 03.09.2026: „bu butona bastığımız hasta eğer privatsa … privat
 *   hesaplanacak, yani tam tutar alınacak, çünkü onun faturasını ödeyecek bir
 *   Krankenkasse yok — yani hastanın durumuna göre davranacak."
 *
 * Also zwei Wege hinter einem Knopf, und sie unterscheiden sich in BEIDEM —
 * im Betrag und in der Preisquelle:
 *
 * | Patient | Betrag | Preisquelle | Knopf tut |
 * |---|---|---|---|
 * | **GKV**    | 10 % je Einheit + Pauschale 10 € / ab 2027 15 € (§ 61 SGB V) | GKV-Katalog | kassieren + quittieren |
 * | **Privat** | die volle Leistung | **eigene** Leistungen der Praxis | Rechnungsentwurf öffnen |
 *
 * Die Preisquelle ist kein Detail. Privat wird frei kalkuliert und liegt in der
 * Regel deutlich über dem Kassensatz; wer den GKV-Preis übernimmt, rechnet unter
 * Wert ab und merkt es nicht. Umgekehrt ist der eigene Preis für die
 * GKV-Zuzahlung falsch — dort zählt der Vertragssatz. Dieselbe Trennung zieht
 * `module/rechnung-bruecke.js` („Warum nicht der GKV-Preis").
 *
 * Wenn der Kassenstatus nicht dasteht, wird NICHT geraten
 * ───────────────────────────────────────────────────────
 * `leads.insurance_type` ist am 03.09.2026 bei 111 von 120 Patienten `NULL`, und
 * die Tabelle des Panels (`prescriptions`) führt gar kein Zahlerfeld —
 * `rezept_typ` sagt „blanko/standard", also die Rezeptart, nicht wer zahlt.
 *
 * Raten kostet hier Geld, und zwar in beide Richtungen: ein Privatpatient als
 * GKV behandelt zahlt 28 € statt 180 €; ein GKV-Patient als Privat behandelt
 * bekommt eine Rechnung über einen Betrag, den er nicht schuldet. Der zweite
 * Fall ist der schlimmere. Deshalb fragt der Knopf in diesem Fall einmal nach,
 * statt eine Vorgabe zu wählen — eine Rückfrage ist billiger als eine falsche
 * Rechnung.
 *
 * WELCHE Rechnung — die dritte gibt es auch noch
 * ──────────────────────────────────────────────
 * Es gibt drei Geldwege: (1) Zuzahlung, (2) § 302 an die Kasse per DTA,
 * (3) Privat-/Selbstzahlerrechnung. Dieser Knopf ist (1) oder (3), je nach
 * Patient. (2) läuft ganz woanders und wird hier nie ausgelöst.
 *
 * Warum der Betrag gerechnet und nicht gelesen wird
 * ─────────────────────────────────────────────────
 * `prescriptions.zuzahlung_eur` ist in ALLEN 51 Verordnungen `NULL` — die Spalte
 * wird nirgends gefüllt. Die farbige Zeile darunter erscheint aber nur, wenn dort
 * ein Betrag steht; sie war also für jede Verordnung unsichtbar und der ganze
 * Kassiervorgang aus dem Panel unerreichbar. Gerechnet wird mit
 * `module/zuzahlung-rechnen.js` — derselben Datei, die per Test Fall für Fall
 * gegen den Backend-Calculator geprüft wird. Damit nennt das Panel denselben
 * Betrag, den die gedruckte Quittung ausweist.
 */

import { befreitAm, berechneZuzahlung, kalendertag, wirksameEinheiten, zuzahlungFuerPodoVerordnung, zuzahlungFuerRezept } from './zuzahlung-rechnen.js?v=20261230of4';
import { ladeBefreiungen } from './zuzahlung-befreiung.js?v=20261229e13';
import { anzeigeStatus, zuzahlungExtern, TEXT_ZUZAHLUNG_EXTERN } from './extern-betrieb.js?v=20261214c1';
import { verordnungStatusInfo } from './abrechnungsstatus.js?v=20261229e13';
import { statusAusTopf } from './verordnung-topf.js?v=20260930c';
import { preisAusService, offeneBehandlungen, zeilenAusBehandlungen } from './rechnung-bruecke.js?v=20261229m5';
import { istErgoVerordnung } from './sitzung-abgleich.js?v=20261230of4';
import { istErgoBg, istGkvLeistung } from './ergo-bg.js?v=20261229m5';
import { ladeRechnungZurVerordnung } from './rechnung-zur-verordnung.js?v=20261230of4';
import { schienenBereichHtml, verdrahteSchienen } from './ergo-schiene.js?v=20261230of4';

const fmt = (n) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n || 0);

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Wer zahlt diese Behandlung?
 *
 * Reihenfolge: die Verordnung schlägt den Patientenstamm. Steht an der
 * podologischen Verordnung ausdrücklich „privat" oder „selbstzahler", gilt das
 * auch dann, wenn der Patient sonst gesetzlich versichert ist — genau dafür
 * gibt es das Feld. Erst danach zählt `leads.insurance_type`.
 *
 * @returns {'gkv'|'privat'|'unbekannt'}
 */
export function zahlerTyp(lead, rx) {
  const art = String(rx?.rezeptart || '').toLowerCase();
  if (art === 'privat' || art === 'pkv' || art === 'selbstzahler' || art === 'bg') return 'privat'; // pkv = Alias wie rezeptart.js
  if (art === 'kassen') return 'gkv';

  const vers = String(lead?.insurance_type || '').toLowerCase();
  if (vers === 'privat' || vers === 'selbstzahler') return 'privat';
  if (vers === 'gkv') return 'gkv';
  return 'unbekannt';
}

/**
 * Die Katalogposition zu einer Verordnung finden — nur für den GKV-Weg.
 *
 * Zwei Quellen:
 * • **Podologie** — `podoKarte` aus `module/podologie-positionen.js`, also aus
 *   derselben Datei, aus der die Kassendatei ihre Beträge nimmt. Führt `preis`
 *   UND `zuzahlung`, kennt also die zuzahlungsfreien Positionen (78220, 78530).
 * • **Übrige Fachbereiche** — der Frontend-Katalog führt `price`, aber kein
 *   `zuzahlung`. Kein Mangel: für Heilmittel IST die Zuzahlung 10 % vom Brutto
 *   plus 10 € Pauschale, und genau dahin fällt die Rechnung bei unbekanntem
 *   Katalogbetrag.
 *
 * Die Positionsnummern stehen uneinheitlich in der Datenbank — mal „20501", mal
 * „X0501" für dieselbe Leistung. Beides wird probiert, statt eine Schreibweise
 * zur richtigen zu erklären und die andere still zu verlieren.
 *
 * @returns {{preis:number, zuzahlung:number|null, frei:boolean, quelle:string}|null}
 */
export function findePosition(rx, { podoKarte = null, katalog = [] } = {}) {
  const roh = String(
    (typeof rx === 'string' ? rx : (rx?.code || rx?.heilmittel_position || rx?.heilmittel_items?.[0]?.code)) || ''
  ).trim();
  if (!roh) return null;

  const varianten = [roh];
  if (/^\d/.test(roh)) varianten.push('X' + roh.slice(1));
  if (/^X/i.test(roh)) varianten.push('2' + roh.slice(1));

  if (podoKarte) {
    for (const v of varianten) {
      const p = podoKarte.get?.(v);
      if (p) return { preis: Number(p.preis) || 0, zuzahlung: p.zuzahlung, frei: p.zuzahlung == null, zuzahlung_frei: p.zuzahlung == null, quelle: 'podologie' };
    }
  }
  for (const v of varianten) {
    const e = (katalog || []).find(k => String(k.code) === v);
    if (e) return { preis: Number(e.price) || 0, zuzahlung: null, frei: false, zuzahlung_frei: false, quelle: 'katalog' };
  }
  return null;
}

/**
 * Preis einer eigenen Leistung — Alias auf die einzige Stelle, die das rechnet
 * (Ops #288, 17.09.2026: vorher stand dieselbe Rechnung hier ein zweites Mal).
 */
export const preisAusLeistung = preisAusService;

/**
 * Physio und Ergo: die Zuzahlung ist am ersten Behandlungstag für die ganze Verordnung fällig
 * (Verträge § 8 Abs. 4 bzw. Abs. 3). Positivliste wie billing/zuzahlung/verordnung-soll.js.
 */
export function istVolleMenge(rx, sector = null) {
  const bereich = rx?.therapie_bereich || { physiotherapy: 'physio', ergotherapie: 'ergo' }[sector];
  return bereich === 'physio' || bereich === 'ergo';
}

/**
 * Das verbindliche Soll vom Server — dieselbe Funktion, gegen die er die Buchung prüft und aus der
 * der Beleg entsteht. Wirft nie: ein Fehler kommt als `{ladefehler}` zurück, dann wird nicht kassiert.
 */
export async function ladeZuzahlungSoll({ sb, apiBase, rxId }) {
  try {
    const { data: { session } } = await sb.auth.getSession();
    const res = await fetch(`${apiBase}/billing/zuzahlung/soll/${encodeURIComponent(rxId)}`, {
      headers: { Authorization: `Bearer ${session?.access_token || ''}` } });
    const body = await res.json().catch(() => null);
    if (!res.ok || !Number.isFinite(body?.forderung)) {
      return { ladefehler: { message: body?.error || 'Die Zuzahlung konnte nicht geladen werden.' }, status: res.status, code: body?.code || null };
    }
    return body;
  } catch (e) {
    return { ladefehler: { message: e?.message || 'Die Zuzahlung konnte nicht geladen werden.' } };
  }
}

/**
 * Betrag für einen Bezahlt-Knopf, der bisher den gespeicherten Betrag vorschlug. Ergotherapie: das Soll vom Server, denn nach
 * einer zu langen Pause oder nach der Entlassung ist weniger fällig, und mehr nimmt er nicht an. Sonst unverändert.
 * Zuerst benutzt: „Kassieren“ an der Verordnung in der Patientenakte (dashboard.js).
 * @param {{ sb: any, apiBase: string, rx: { id: string, therapie_bereich?: string | null, zuzahlung_eur?: number | string | null }, melde: (text: string, art?: string) => void }} p
 * @returns {Promise<number | null>}  null = nichts zu kassieren, die Meldung ist schon gezeigt
 */
export async function kassierbarerBetrag({ sb, apiBase, rx, melde }) {
  if (!istErgoVerordnung(rx)) return Number(rx.zuzahlung_eur) || 0;
  const soll = await ladeZuzahlungSoll({ sb, apiBase, rxId: rx.id });
  if (soll.ladefehler || soll.unbekannt) { melde(soll.ladefehler?.message || 'Für diese Verordnung fehlt ein Vertragspreis. Bitte das Heilmittel in der Verordnung prüfen.', 'error'); return null; }
  if (soll.forderung > 0) return soll.forderung;
  melde(soll.sperre_hinweis || 'Für diese Verordnung ist keine Zuzahlung mehr offen.', 'warning');
  return null;
}

/**
 * Privatbetrag: die erbrachten Sitzungen, bewertet mit dem Preis der Leistung,
 * die am jeweiligen Termin hing — also mit dem EIGENEN Preis der Praxis.
 *
 * Positionen ohne hinterlegten Preis werden nicht mit 0,00 € mitgezählt,
 * sondern als Lücke gemeldet. Eine sichtbare Lücke ist besser als eine
 * unsichtbar zu niedrige Rechnung.
 *
 * @returns {Promise<{summe:number, positionen:number, offenePreise:number}>}
 */
export async function ladePrivatSumme(sb, prescriptionId, rx = null) {
  const leer = { summe: 0, positionen: 0, offenePreise: 0 };
  if (!sb || !prescriptionId) return leer;

  const { data, error } = await sb
    .from('prescription_sessions')
    .select('id, bookings(id, services(price, price_config, is_gkv, gkv_position_nr))')
    .eq('prescription_id', prescriptionId)
    .eq('status', 'done');
  if (error) { console.error('[rezeptinfo-geld:privat]', error); return leer; }

  const ergoBg = istErgoBg(rx);
  let summe = 0, offenePreise = 0;
  for (const s of (data || [])) {
    const svc = s.bookings?.services;
    if (ergoBg && istGkvLeistung(svc)) { offenePreise++; continue; }
    const preis = preisAusLeistung(svc);
    if (preis > 0) summe += preis; else offenePreise++;
  }
  return { summe, positionen: (data || []).length, offenePreise };
}

/**
 * Privatbetrag in der PODOLOGIE: die Sitzungen stehen in `podologie_behandlungen`, nicht in
 * `prescription_sessions` — `ladePrivatSumme` fand dort nie etwas, die Geldzeile zeigte „—" und sperrte
 * den €-Knopf (canli-test 10.10.2026 P1; gleiche Fehlerklasse wie der ZU-Beleg, fc8b307b).
 * Gerechnet wird mit denselben Zeilen wie der Rechnungseditor (rechnung-bruecke.js) — eine Zahl, eine Quelle.
 * BG: keine festen Preise → summe 0, offenePreise > 0.
 *
 * @returns {Promise<{summe:number, positionen:number, offenePreise:number}>}
 */
export async function ladePodoPrivatSumme({ sb, ownerId, rx, services = [], katalogPodo = [] }) {
  const leer = { summe: 0, positionen: 0, offenePreise: 0 };
  if (!sb || !ownerId || !rx?.id) return leer;
  const offene = await offeneBehandlungen(sb, { ownerId, verordnungId: rx.id });
  const { zeilen, offenePreise } = zeilenAusBehandlungen(offene, { verordnung: rx, services, katalogPodo });
  const summe = zeilen.reduce((a, z) => a + (Number(z.unit_price) || 0) * (Number(z.quantity) || 1), 0);
  return { summe: Math.round(summe * 100) / 100, positionen: zeilen.length, offenePreise };
}

/**
 * Was für diese Verordnung zu zahlen ist — je nach Zahler.
 *
 * @param {object} args
 * @param {object} args.rx
 * @param {number} args.erbracht        Sitzungen im Status `done`
 * @param {'gkv'|'privat'|'unbekannt'} args.zahler
 * @param {object|null} [args.position] GKV-Katalogposition (findePosition)
 * @param {object|null} [args.privat]   Privatsumme (ladePrivatSumme)
 * @param {object|null} [args.soll]     Serverwert (ladeZuzahlungSoll), nur Physio/Ergo
 * @param {string|null} [args.sector]   Fachbereich der Praxis, falls die Verordnung keinen trägt
 * @returns {{zahler:string, brutto:number, gesamt:number, befreit:boolean,
 *           einheiten:number, unbekannt:boolean, offenePreise:number}}
 */
export function ermittleGeldstand({ rx, erbracht = 0, zahler = 'unbekannt', position = null, privat = null, podo = null, katalog = [], podoKarte = null, opt = {}, soll = null, sector = null }) {
  const einheiten = wirksameEinheiten({ verordnet: rx?.anzahl_einheiten, erbracht });

  if (zahler === 'privat') {
    // Kein Prozentanteil, keine Pauschale: es gibt keine Kasse, die den Rest
    // trägt. Der Patient zahlt die Leistung, nicht seinen Anteil daran.
    const summe = Number(privat?.summe) || 0;
    return {
      zahler, einheiten, brutto: summe, gesamt: summe, befreit: false,
      unbekannt: !privat || (summe <= 0 && (privat?.positionen || 0) > 0),
      offenePreise: privat?.offenePreise || 0,
    };
  }

  // Podologie: Zuzahlung aus den DOKUMENTIERTEN Behandlungen × HPNR — derselbe Weg wie
  // ZU-Beleg und §302 (§ 61 S. 3 SGB V: 10 % der Kosten der erbrachten Leistung; gkv-302
  // 10.10.2026). Die Einheiten-Schätzung zeigte 20,83 € neben einem ZU-Beleg über 15,92 €.
  if (podo) {
    return { ...podo, zahler, einheiten: podo.behandlungen, unbekannt: (podo.unbekannt || []).length > 0,
             offenePreise: 0, ausBehandlungen: true };
  }

  if (soll && !soll.ladefehler) {
    return { zahler, einheiten: soll.einheiten, brutto: soll.brutto, prozent: soll.prozent, pauschale: soll.pauschale,
             befreit: soll.befreit, gesamtSoll: soll.soll, gesamt: soll.forderung, abzug: soll.abzug, guthaben: soll.guthaben,
             quelle: soll.quelle, unbekannt: soll.unbekannt, offenePreise: 0, sperreHinweis: soll.sperre_hinweis || null };
  }

  const resolvePos = (code) => {
    if (typeof opt?.findePosition === 'function') return opt.findePosition(code);
    return findePosition(code, { podoKarte, katalog });
  };

  const hasItems = Array.isArray(rx?.heilmittel_items) && rx.heilmittel_items.length > 1;

  const betrag = zuzahlungFuerRezept(rx, position, {
    erbracht,
    findePosition: resolvePos,
    volleMenge: istVolleMenge(rx, sector),
  });

  const unbekannt = hasItems
    ? rx.heilmittel_items.some(it => !resolvePos(it?.code))
    : !position;

  return { ...betrag, zahler, einheiten: betrag.einheiten, unbekannt, offenePreise: 0 };
}

/**
 * Zuzahlung einer Podologie-Verordnung aus ihren dokumentierten Behandlungen.
 * `null`, solange keine (nicht stornierte) Behandlung existiert — dann bleibt die Schätzung.
 *
 * @returns {Promise<object|null>} Ergebnis von zuzahlungFuerPodoVerordnung + `behandlungen`
 */
export async function ladePodoZuzahlung({ sb, ownerId, rx, ladePodoPositionen }) {
  const { data: behs, error } = await sb.from('podologie_behandlungen')
    .select('behandlungsdatum,hpnr_codes,storniert_am,herkunft')
    .eq('owner_id', ownerId).eq('verordnung_id', rx.id).is('storniert_am', null);
  if (error || !behs?.length) return null;
  const tag = (d) => String(d || '').slice(0, 10);
  const karten = new Map();
  await Promise.all([...new Set(behs.map(b => tag(b.behandlungsdatum)))]
    .map(async t => karten.set(t, await ladePodoPositionen(t).catch(() => null))));
  await ladeBefreiungen(sb, ownerId, [rx]);   // Befreiung je Leistungstag (H1)
  const summe = zuzahlungFuerPodoVerordnung(rx, behs, (code, datum) => karten.get(tag(datum))?.get?.(String(code)) || null);
  summe.ladefehler = [...karten.values()].find(k => k?.ladefehler)?.ladefehler;
  // Übernommene VO: im Altsystem schon kassiert (Migration 0086) — Praxura fordert nur den Rest (Vertrag § 8).
  const altsystem = Number(rx?.zuzahlung_altsystem_eur) || 0;
  if (altsystem > 0 && Number.isFinite(Number(summe?.gesamt))) {
    return { ...summe, gesamtSoll: summe.gesamt, altsystem, gesamt: Math.max(0, Math.round((summe.gesamt - altsystem) * 100) / 100), behandlungen: behs.length };
  }
  return { ...summe, behandlungen: behs.length };
}

/**
 * Zustand und Handlung des Euro-Knopfes.
 *
 * Ein Knopf, fünf Zustände. Ein zweiter Knopf „Beleg" daneben wäre nur Unruhe:
 * solange nichts kassiert ist, gibt es nichts zu drucken, und danach nichts
 * mehr zu kassieren.
 *
 * @returns {{ton:string, text:string, label:string,
 *            aktion:'kassieren'|'beleg'|'rechnung'|'fragen'|'keine', titel:string}}
 */
export function euroZustand(rx, stand, lead) {
  const leer = { ton: 'unbekannt', text: '—', label: 'Offen', aktion: 'keine', titel: 'Keine Verordnung gewählt' };
  if (!rx || !stand) return leer;

  // Kassenstatus fehlt → einmal fragen statt eine Vorgabe zu wählen. Beide
  // möglichen Vorgaben kosten Geld, wenn sie falsch sind.
  if (stand.zahler === 'unbekannt') {
    return { ton: 'unbekannt', text: '?', label: 'Zahler',
             aktion: 'fragen',
             titel: 'Für diesen Patienten ist kein Kassenstatus hinterlegt — '
                  + 'gesetzlich oder privat? Einmal hinterlegen, dann fragt der Knopf nicht mehr.' };
  }

  if (stand.zahler === 'privat') {
    // Rechnung liegt schon vor: ihr Betrag, nicht die Summe der noch offenen Behandlungen (canli-test T33).
    if (stand.rechnung) {
      const betrag = Number(stand.rechnung.total_patient ?? stand.rechnung.brutto_gesamt);
      const nr = stand.rechnung.invoice_number || 'Rechnung';
      return { ton: 'offen', text: Number.isFinite(betrag) && betrag > 0 ? fmt(betrag) : 'vorhanden', label: 'Rechnungsbetrag',
               aktion: 'rechnung', titel: `${nr} öffnen` };
    }
    if (stand.unbekannt || !(stand.gesamt > 0)) {
      // Podologie: der Betrag fehlt (BG ohne feste Preise, Leistung ohne Privatpreis, noch keine Behandlung) —
      // die Rechnung zur Verordnung lässt sich trotzdem öffnen, Beträge trägt die Praxis im Editor ein.
      if (stand.rechnungOhneBetrag) {
        return { ton: 'unbekannt', text: '—', label: 'Rechnungsbetrag', aktion: 'rechnung',
                 titel: 'Rechnung zu dieser Verordnung vorbereiten — Beträge im Editor eintragen.' };
      }
      return { ton: 'unbekannt', text: '—', label: 'Rechnungsbetrag', aktion: 'keine',
               titel: 'Für die erbrachten Leistungen ist kein eigener Preis hinterlegt — '
                    + 'Betrag lässt sich nicht berechnen. Preise stehen unter „Leistungen".' };
    }
    return { ton: 'offen', text: fmt(stand.gesamt), label: 'Rechnungsbetrag', aktion: 'rechnung',
             titel: `Privatrechnung über ${fmt(stand.gesamt)} vorbereiten`
                  + (stand.offenePreise ? ` · ${stand.offenePreise} Position(en) ohne Preis` : '') };
  }

  // ── GKV ──
  // Ergotherapie, begonnen übernommen: Der im alten System kassierte Betrag kann über dem Soll liegen (Abbruch).
  // `forderung` ist dann 0, die Zeile sagte „fällt keine Zuzahlung an“.
  const gezahlt = Math.round(((stand.abzug || 0) + (stand.kassiert || 0)) * 100) / 100;
  const zuVielAlt = istErgoVerordnung(rx) && !stand.unbekannt && !stand.vorlaeufig && stand.gesamtSoll != null
    && (stand.abzug || 0) > stand.gesamtSoll + 0.005 ? Math.round((gezahlt - stand.gesamtSoll) * 100) / 100 : 0;
  const befreit = stand.befreit ?? rx.zuzahlung_befreit;
  if (zuVielAlt > 0 && (stand.guthaben || 0) + 0.005 < zuVielAlt && !zuzahlungExtern()) {
    return { ton: 'offen', text: `${fmt(zuVielAlt)} zu viel`, label: 'Zuzahlung', aktion: rx.zuzahlung_kassiert_am || befreit ? 'beleg' : 'keine',
             titel: `Gezahlt ${fmt(gezahlt)}, fällig ${fmt(stand.gesamtSoll)}: ${fmt(zuVielAlt)} erstatten oder über „Zuzahlung korrigieren“ als Guthaben führen.` };
  }
  // `stand.befreit` gilt über alle Leistungstage; das Kennzeichen der Verordnung nur für den Ausstellungstag (H1).
  if (befreit) {
    return { ton: 'befreit', text: 'befreit', label: 'Zuzahlung', aktion: 'beleg',
             titel: 'Zuzahlungsbefreit — Beleg öffnen' };
  }
  // 0181: woanders kassiert — hier weder kassieren noch Beleg. Was Praxura früher kassiert hat, bleibt sichtbar.
  if (zuzahlungExtern() && !(stand.kassiert > 0)) {
    return { ton: 'bezahlt', text: 'extern', label: 'Zuzahlung', aktion: 'keine', titel: TEXT_ZUZAHLUNG_EXTERN };
  }
  if (zuzahlungExtern()) {
    return { ton: 'bezahlt', text: fmt(stand.kassiert), label: 'Zuzahlung', aktion: 'keine',
             titel: `Vor der Umstellung in Praxura kassiert: ${fmt(stand.kassiert)}. ${TEXT_ZUZAHLUNG_EXTERN}` };
  }
  if (rx.zuzahlung_kassiert_am) {
    // Betrag aus dem Kassenbuch, nicht der gerechnete Sollwert: weichen beide ab
    // (z. B. vor dem 21.10.2026 die ganze VO kassiert), muss das sichtbar sein —
    // zu viel Kassiertes ist zu erstatten (Podologie-Vertrag § 8 Abs. 4).
    const ist = stand.kassiert, abw = ist != null && !stand.unbekannt && !stand.vorlaeufig && Math.abs(ist - stand.gesamt) > 0.005;
    // Rest offen (weitere Behandlungen nach dem ersten Kassieren): den Rest kassieren — der
    // Server lässt höchstens Soll − schon kassiert zu (belegliste POST, Vertrag § 8 Abs. 1).
    if (abw && ist < stand.gesamt) {
      const rest = Math.round((stand.gesamt - ist) * 100) / 100;
      return { ton: 'offen', text: `Rest ${fmt(rest)}`, label: 'Zuzahlung', aktion: 'kassieren', betrag: rest,
               titel: `Kassiert ${fmt(ist)}, fällig ${fmt(stand.gesamt)} — ${fmt(rest)} nachkassieren und quittieren` };
    }
    // Nach Abbruch als Guthaben gutgeschrieben: nicht zusätzlich stornieren lassen, sonst wird doppelt erstattet.
    const zuViel = abw ? Math.round((ist - stand.gesamt) * 100) / 100 : 0;
    if (zuViel > 0 && (stand.guthaben || 0) + 0.005 >= zuViel) {
      return { ton: 'bezahlt', text: fmt(ist), label: 'Zuzahlung', aktion: 'beleg',
               titel: `Kassiert ${fmt(ist)}, fällig ${fmt(stand.gesamt)} — ${fmt(zuViel)} sind als Guthaben gutgeschrieben. Beleg öffnen` };
    }
    // Extern abgerechnet (0181): zählt wie ein Abschluss, fällig ist nur das Erbrachte — was die externe
    // Abrechnung wirklich enthielt, weiß Praxura nicht. Abgleich statt Storno-Anweisung (gkv-302, 14.12.2026).
    if (zuViel > 0 && rx.extern_abgerechnet_am) {
      return { ton: 'bezahlt', text: fmt(ist), label: 'Zuzahlung', aktion: 'beleg',
               titel: `Verordnung extern abgerechnet. Kassiert ${fmt(ist)}, nach Praxura-Stand fällig ${fmt(stand.gesamt)}. `
                    + 'Mit der Zuzahlung im abrechnenden System abgleichen; eine Differenz über Storno im Zahlungsjournal erstatten.' };
    }
    // Zu viel kassiert: Erstattung GoBD-sauber über Storno des Belegs + neues Kassieren des richtigen Betrags.
    return { ton: 'bezahlt', text: stand.ladefehler && ist == null ? '—' : fmt(ist ?? stand.gesamt), label: 'Zuzahlung', aktion: 'beleg',
             titel: abw ? `Kassiert ${fmt(ist)}, fällig ${fmt(stand.gesamt)} — ${fmt(Math.round((ist - stand.gesamt) * 100) / 100)} zu viel: Beleg im Zahlungsjournal stornieren (Betrag zurückgeben) und ${fmt(stand.gesamt)} neu kassieren`
                        : 'Bereits kassiert — Beleg öffnen' };
  }
  if (stand.unbekannt) {
    return { ton: 'unbekannt', text: '—', label: 'Zuzahlung', aktion: 'keine',
             titel: stand.ladefehler?.message || 'Für diese Position steht kein Preis im Katalog — Betrag lässt sich nicht berechnen' };
  }
  if (zuVielAlt > 0) {
    return { ton: 'bezahlt', text: fmt(gezahlt), label: 'Zuzahlung', aktion: 'keine',
             titel: `Gezahlt ${fmt(gezahlt)}, fällig ${fmt(stand.gesamtSoll)}. ${fmt(zuVielAlt)} sind als Guthaben gutgeschrieben.` };
  }
  if (!(stand.gesamt > 0)) {
    return { ton: 'unbekannt', text: fmt(0), label: 'Zuzahlung', aktion: 'keine',
             titel: stand.sperreHinweis || 'Für diese Verordnung fällt keine Zuzahlung an' };
  }
  // Physio/Ergo, Serverwert noch unterwegs: zeigen ja, kassieren nein — Hausbesuch, ergänzendes Heilmittel
  // und Korrekturen kennt nur der Server.
  if (stand.vorlaeufig) {
    return { ton: 'offen', text: fmt(stand.gesamt), label: 'Zuzahlung', aktion: 'keine', titel: 'Betrag wird geprüft …' };
  }
  return { ton: 'offen', text: fmt(stand.gesamt), label: 'Zuzahlung', aktion: 'kassieren',
           titel: `${fmt(stand.gesamt)} kassieren und quittieren`
                + (stand.quelle === 'verordnet' ? ` — ${grundlageText(stand)}` : '')
                + (stand.abzug > 0 ? ` (${fmt(stand.gesamtSoll)} abzüglich ${fmt(stand.abzug)} bereits gezahlt)` : '')
                + (stand.altsystem > 0 ? ` (fällig ${fmt(stand.gesamtSoll)} abzüglich ${fmt(stand.altsystem)} im Altsystem kassiert)` : '') };
}

/** „fällig am 1. Behandlungstag, 3 Einheiten + 10,00 €“ — woraus der volle Betrag besteht. */
export function grundlageText(stand) {
  return `fällig am 1. Behandlungstag, ${stand.einheiten} ${stand.einheiten === 1 ? 'Einheit' : 'Einheiten'} + ${fmt(stand.pauschale)}`;
}

const TON_FARBE = {
  befreit:   'var(--success)',
  bezahlt:   'var(--success)',
  offen:     'var(--warning-text)',
  unbekannt: 'var(--text-muted)',
};

/**
 * Zeichnet die Geldzeile: Summe · (Zuzahlung|Rechnungsbetrag) · Status · €.
 *
 * @param {HTMLElement} el
 * @param {object} args
 * @param {object} args.rx
 * @param {object} args.stand      Rückgabe von ermittleGeldstand()
 * @param {object} [args.lead]
 * @param {function} args.aufEuro  (aktion, stand) — Klick auf den €-Knopf
 */
export function rendereGeldzeile(el, { rx, stand, lead, aufEuro }) {
  if (!el) return;
  const zz = euroZustand(rx, stand, lead);
  // Podologie hat ihre eigene Statusachse (abrechnung_status); `status` ist die Physio-Spalte
  // und blieb bei Podo-VOs auf „Bestätigt — Serie noch nicht begonnen" (canli-test 21.10.2026).
  const st = rx?.therapie_bereich === 'podo'
    ? verordnungStatusInfo('podologie', anzeigeStatus(rx, statusAusTopf(rx?.abrechnung_status)))
    : verordnungStatusInfo('physio', anzeigeStatus(rx, rx?.status));
  const aktiv = zz.aktion !== 'keine';

  // Beim Privatpatienten sind Summe und Forderung dieselbe Zahl — sie zweimal
  // nebeneinander zu stellen sieht aus wie zwei Beträge. Dann nur einer.
  const zeigeSumme = stand?.zahler !== 'privat';
  const summeText = stand?.unbekannt ? '—' : fmt(stand?.brutto);

  const feld = (titel, wert, farbe, hilfe) =>
    '<div style="min-width:0;">'
    + '<div style="font-size:9px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);">' + titel + '</div>'
    + '<div style="font-size:13px;font-weight:700;color:' + farbe + ';"'
    + (hilfe ? ' title="' + escapeHtml(hilfe) + '"' : '') + '>' + wert + '</div>'
    + '</div>';

  el.innerHTML =
    '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">'
    + (zeigeSumme
        ? feld('Summe', escapeHtml(summeText), 'var(--text-main)',
               stand?.ladefehler?.message || (stand?.unbekannt ? 'Position steht nicht im Katalog'
                                : stand.ausBehandlungen
                                  ? `${stand.einheiten} dokumentierte Behandlung(en) — Grundlage der Zuzahlung`
                                  : `${stand.einheiten} Einheit(en) — Grundlage der Zuzahlung`))
        : '')
    + feld(zz.label + (stand?.geschaetzt ? ' (voraussichtlich)' : ''), escapeHtml(zz.text), TON_FARBE[zz.ton], zz.titel)
    + (st ? feld('Status', escapeHtml(st.label), st.farbe, st.hilfe) : '')
    + '<button type="button" id="bkRxEuroBtn" title="' + escapeHtml(zz.titel) + '"'
    + ' style="margin-left:auto;flex-shrink:0;width:34px;height:34px;border-radius:9px;'
    + 'border:1px solid ' + (aktiv ? 'var(--primary)' : 'var(--border)') + ';'
    + 'background:' + (aktiv ? 'hsla(var(--primary-h),var(--primary-s),var(--primary-l),0.12)' : 'transparent') + ';'
    + 'color:' + (aktiv ? 'var(--text-main)' : 'var(--text-muted)') + ';'
    + 'font-size:16px;font-weight:700;font-family:inherit;'
    + 'cursor:' + (aktiv ? 'pointer' : 'not-allowed') + ';">€</button>'
    + '</div>'
    + (stand?.quelle === 'verordnet' && stand.gesamt > 0 && !rx?.zuzahlung_kassiert_am
        ? '<div style="font-size:12px;color:var(--text-muted);margin-top:4px;">' + escapeHtml(grundlageText(stand)) + '</div>' : '')
    + (stand?.ladefehler ? '<div role="status" style="font-size:14px;color:var(--text-muted);margin-top:6px;">' + escapeHtml(stand.ladefehler.message) + '</div>' : '')
    + (stand?.hinweisBlattgebuehr ? '<div role="status" style="font-size:13px;color:var(--warning-text);margin-top:6px;">' + escapeHtml(stand.hinweisBlattgebuehr) + '</div>' : '');

  const knopf = el.querySelector('#bkRxEuroBtn');
  if (knopf) {
    knopf.disabled = !aktiv;
    // `betrag` (Rest nachkassieren) ersetzt den Gesamtbetrag nur für diesen Klick.
    if (aktiv && aufEuro) knopf.onclick = () => aufEuro(zz.aktion, zz.betrag != null ? { ...stand, gesamt: zz.betrag, rest: true } : stand);
  }
}

/**
 * Die Geldzeile aufbauen und verdrahten — der ganze Ablauf, injiziert.
 *
 * Steht hier und nicht in dashboard.js: die Datei waechst nicht mehr
 * (Konsey 2026-08-13), und an die Oberflaeche ist der Ablauf ohnehin nur ueber
 * die hereingereichten Funktionen gebunden. Dasselbe Muster wie
 * `starteRechnungAusVerordnung` in module/rechnung-bruecke.js.
 *
 * Gezeichnet wird bis zu dreimal, und das mit Absicht:
 *   1. sofort — mit dem GKV-Katalog, damit die Zeile nicht leer beginnt
 *   2. nach dem Nachladen von Privatsumme und Podologie-Katalog
 *   3. sobald der Patient geladen ist — erst dann steht der Zahler fest
 * Ohne (3) fragt der Knopf beim Privatpatienten nach, obwohl die Antwort im
 * Patientenstamm steht.
 *
 * @param {object} args
 * @param {HTMLElement} args.el       #bkRxGeldZeile
 * @param {object} args.rx            angezeigte Verordnung
 * @param {object} args.booking
 * @param {number} args.erbracht      Sitzungen im Status `done`
 * @param {object} args.deps          alles aus dashboard.js — siehe unten
 * @returns {{ patientGesetzt: (lead:object) => void, beiStand: (fn:(stand:any, lead:any) => void) => void }}
 *   `beiStand` meldet jeden gezeichneten Stand, damit eine zweite Anzeige (gelbe Zeile) nie etwas anderes sagt.
 */
export function verdrahteGeldzeile({ el, rx, booking, erbracht, deps }) {
  const {
    sb, ownerId, sector, katalog = [], patientName = '',
    ladePodoPositionen: ladePodo, kassieren, belegOeffnen, rechnungAusVerordnung, services = [],
    rechnungsEditorFuerPatient, frage, panelSchliessen, nachKassieren, ladeSoll = null,
  } = deps;

  let lead = null;
  let standGkv = null, standPrivat = null;
  // Nachgeladenes (Position, Privatsumme, Rechnung, Kassenbuch-Saldo, Podo-Zuzahlung) —
  // `ladeGeldDaten` schreibt schrittweise hinein, `bildeGeldstand` liest es (V7.03p).
  const daten = { position: null };
  const ladePodoPositionen = tagesweiseGeteilt(ladePodo);

  // Das Element steht fest im HTML. Ohne diese Marke schriebe die späte Antwort der vorigen Verordnung ins neue Panel.
  const lauf = {};
  if (el) laufendeGeldzeile.set(el, lauf);

  // Temporäre Schienen am Termin der Anpassung (Ergotherapie, Scheibe E7) — direkt unter der Geldzeile in #bkRxInfoCard.
  const kartenHost = el?.parentElement || null;
  if (kartenHost && typeof kartenHost.querySelector === 'function') {
    let schienenWrap = /** @type {HTMLElement | null} */ (kartenHost.querySelector('[data-bk-ergo-schienen]'));
    const schienenHtml = schienenBereichHtml(rx, { kompakt: true, prefix: 'bk' });
    if (schienenHtml) {
      if (!schienenWrap) {
        schienenWrap = kartenHost.ownerDocument.createElement('div');
        schienenWrap.setAttribute('data-bk-ergo-schienen', '1');
        schienenWrap.style.padding = '0 10px 10px';
        kartenHost.appendChild(schienenWrap);
      }
      schienenWrap.innerHTML = schienenHtml;
      verdrahteSchienen(schienenWrap, {
        supabase: sb,
        rx,
        kompakt: true,
        prefix: 'bk',
        defaultAbgabeDatum: booking?.start_time ? String(booking.start_time).slice(0, 10) : '',
        onGespeichert: () => { zeichne(); },
      });
    } else if (schienenWrap) {
      schienenWrap.remove();
    }
  }
  /** @type {any} */ let stand = null;
  /** @type {((stand:any, lead:any) => void) | null} */ let melde = null;
  const zeichne = () => {
    if (!el || !el.isConnected || laufendeGeldzeile.get(el) !== lauf) return;
    ({ stand, standGkv, standPrivat } = bildeGeldstand({ rx, erbracht, lead, sector, katalog, daten }));
    rendereGeldzeile(el, { rx, stand, lead, aufEuro });
    melde?.(stand, lead);
  };

  async function aufEuro(aktion, stand) {
    if (aktion === 'beleg') return belegOeffnen(rx.id);

    // Kassenstatus fehlt: einmal fragen statt raten. Beide Vorgaben kosten
    // Geld, wenn sie falsch sind — die falsche Privatrechnung trifft dabei
    // den Patienten, und das ist der schlimmere der beiden Fehler.
    if (aktion === 'fragen') {
      const istPrivat = await frage(patientName);
      return aufEuro(istPrivat ? 'rechnung' : 'kassieren', istPrivat ? standPrivat : standGkv);
    }

    // Privat: die volle Leistung. Die Podologie hat dafuer eine gebaute
    // Bruecke (podologie_behandlungen → Rechnungszeilen); sie wird ueber den
    // PATIENTEN gefunden, gefiltert auf therapie_bereich='podo' (seit der
    // Zusammenlegung der Verordnungstöpfe, 04.09.2026, dieselbe Tabelle wie
    // `prescriptions`). Ohne solche Verordnung bleibt der vorhandene
    // Rechnungseditor.
    if (aktion === 'rechnung') {
      // canli-test 10.10.2026 (P1): die Verordnung, die hier angezeigt wird — nicht „die neueste des Patienten"
      // (bei gleichem Ausstellungsdatum war das Zufall). Ohne rx.id bleibt die alte Suche als Rückfall.
      if (sector === 'podologie' && rx?.id) { panelSchliessen(); return rechnungAusVerordnung(rx.id); }
      if (sector === 'podologie' && booking?.lead_id) {
        const { data: vs } = await sb.from('prescriptions')
          .select('id').eq('owner_id', ownerId).eq('patient_id', booking.lead_id)
          .eq('therapie_bereich', 'podo')
          .order('ausstellungsdatum', { ascending: false }).limit(1);
        if (vs?.[0]) { panelSchliessen(); return rechnungAusVerordnung(vs[0].id); }
      }
      panelSchliessen();
      return rechnungsEditorFuerPatient(rx.patient_id || booking?.lead_id || '');
    }

    if (aktion !== 'kassieren' || stand.unbekannt || stand.ladefehler || stand.vorlaeufig) return;
    const ok = await kassieren({
      rxId: rx.id,
      patientId: rx.patient_id || booking?.lead_id || null,
      patientName,
      betragEur: stand.gesamt,
      rest: !!stand.rest,   // Nachkassieren: VO ist schon als kassiert markiert (canli-test P1 21.10.2026)
    });
    if (ok) await nachKassieren(rx.id);
  }

  daten.position = findePosition(rx, { katalog });
  daten.vorlaeufig = !!ladeSoll && istVolleMenge(rx, sector);
  zeichne();

  (async () => {
    await ladeGeldDaten({ sb, ownerId, rx, sector, katalog, services, ladePodoPositionen, ladeSoll }, daten);
    zeichne();
  })().catch(e => console.error('[verdrahteGeldzeile]', e));

  return {
    patientGesetzt: (l) => { lead = l; zeichne(); },
    beiStand: (fn) => { melde = fn; if (stand && laufendeGeldzeile.get(el) === lauf) fn(stand, lead); },
  };
}

/** Welche Verordnung die Geldzeile gerade zeigt (je Element die zuletzt verdrahtete). */
const laufendeGeldzeile = new WeakMap();

/**
 * Was die gelbe Zeile „Zuzahlung offen · Kassieren“ unter der Geldzeile zeigt, aus demselben Stand.
 * Vorher las sie nur das Kennzeichen der Verordnung: beim Kind unter 18 stand oben „befreit“, unten „offen“.
 * Teilweise befreit (18. Geburtstag in der Serie) heißt `stand.befreit === false` und bleibt kassierbar.
 * Schon kassiert: weiter das Kennzeichen, damit „Rückgängig“ für die Erstattung erreichbar bleibt.
 * @param {{rx:any, stand:any, lead?:any, heute?:string|null}} o
 */
export function warnzeileStand({ rx, stand, lead = null, heute = kalendertag(new Date()) }) {
  const kennzeichen = !!rx?.zuzahlung_befreit, bezahlt = !!rx?.zuzahlung_kassiert_am;
  const heuteFrei = kennzeichen && befreitAm(rx)(heute);
  const befreit = bezahlt ? heuteFrei : !!(stand?.befreit ?? kennzeichen) && (heuteFrei || !kennzeichen);
  // Ergotherapie, übernommen: Der alte Betrag deckt alles, „offen · Kassieren“ stünde neben „nichts fällig“ in der Geldzeile.
  const nichtsOffen = istErgoVerordnung(rx) && !bezahlt && !befreit && !stand?.unbekannt && !stand?.vorlaeufig
    && stand?.gesamtSoll != null && stand.abzug > 0 && !(stand.gesamt > 0);
  return { befreit, bezahlt, nurAusstellungFrei: kennzeichen && !befreit, ohneZuzahlung: !bezahlt && zahlerTyp(lead, rx) === 'privat', nichtsOffen };
}

/**
 * Tagesabfragen der Podologie-Positionen teilen: je Aufruf (Panel, Kassierstand) eine Anfrage
 * je Tag — auch eine fehlgeschlagene wird geteilt, kein stiller Retry. Ohne Lader bleibt es ohne.
 */
function tagesweiseGeteilt(ladePodo) {
  if (!ladePodo) return ladePodo;
  const tagesabfragen = new Map();
  return (datum) => {
    const tag = String(datum || '').slice(0, 10);
    if (!tagesabfragen.has(tag)) tagesabfragen.set(tag, ladePodo(datum));
    return tagesabfragen.get(tag);
  };
}

/**
 * Den Geldstand aus dem Geladenen bilden — die Rechnung der Geldzeile, an EINER Stelle
 * (vorher inline in `verdrahteGeldzeile`; seit V7.03p auch vom Kassierstand benutzt).
 *
 * @param {object} args
 * @param {object} args.daten  {position, privat, podo, rechnung, kassiert, ladefehler} — fehlendes = nicht geladen
 * @returns {{stand:object, standGkv:object, standPrivat:object}}  `stand` = der des Zahlers
 */
export function bildeGeldstand({ rx, erbracht = 0, lead = null, sector, katalog = [], daten = {} }) {
  const { position = null, privat = null, podo = null, rechnung = null, kassiert = null, ladefehler = null, soll = null, vorlaeufig = false } = daten;
  const zahler = zahlerTyp(lead, rx);
  const standGkv = ermittleGeldstand({ rx, erbracht, zahler: 'gkv', position, podo, katalog, soll, sector });
  standGkv.vorlaeufig = vorlaeufig;
  // Podologie ohne dokumentierte Behandlung: der Betrag ist nur eine Schätzung über die Einheiten.
  standGkv.geschaetzt = sector === 'podologie' && !podo;
  standGkv.ladefehler = podo?.ladefehler || ladefehler;
  // Auch ein vorhandener Frontendpreis macht den ausgefallenen Katalog nicht belastbar.
  if (standGkv.ladefehler) standGkv.unbekannt = true;
  standGkv.kassiert = kassiert;
  const standPrivat = ermittleGeldstand({ rx, erbracht, zahler: 'privat', privat });
  standPrivat.rechnungOhneBetrag = sector === 'podologie' && !!rx?.id;
  standPrivat.rechnung = rechnung;
  const stand = zahler === 'privat' ? { ...standPrivat, zahler }
              : zahler === 'gkv'    ? { ...standGkv, zahler }
              : { ...standGkv, zahler: 'unbekannt' };
  return { stand, standGkv, standPrivat };
}

/**
 * Nachladen, was die Geldzeile nach dem ersten Zeichnen braucht. Schreibt SCHRITTWEISE in
 * `daten` (wie vorher die Closure-Variablen): bricht ein Schritt ab, bleibt das bis dahin
 * Geladene stehen. `nurGkv` lässt Privatsumme und Rechnung weg — für den Kassierstand,
 * der nur den GKV-Weg braucht (privat heißt nie „kassieren").
 *
 * @returns {Promise<object>} `daten`
 */
export async function ladeGeldDaten({ sb, ownerId, rx, sector, katalog = [], services = [], ladePodoPositionen, ladeSoll = null, nurGkv = false }, daten = {}) {
  if (!nurGkv) {
    daten.privat = sector === 'podologie'
      // services darf eine Funktion sein: direkt nach dem Laden sind die Leistungen der Praxis noch nicht da (canli-test P2).
      ? await ladePodoPrivatSumme({ sb, ownerId, rx, services: typeof services === 'function' ? await services() : services, katalogPodo: katalog })
      : await ladePrivatSumme(sb, rx.id, rx);
    if (sector === 'podologie' && rx?.id) daten.rechnung = await ladeRechnungZurVerordnung(sb, rx.id);
  }
  if (rx?.zuzahlung_kassiert_am && rx?.id) {   // Kassenbuch-Saldo (Zuzahlung + Storno negativ)
    const { data: belege } = await sb.from('belegliste').select('amount_eur').eq('owner_id', ownerId).eq('prescription_id', rx.id);
    if (belege?.length) daten.kassiert = Math.round(belege.reduce((s, b) => s + (Number(b.amount_eur) || 0), 0) * 100) / 100;
  }
  if (ladeSoll && rx?.id && istVolleMenge(rx, sector)) {
    daten.soll = await ladeSoll(rx.id);
    daten.ladefehler = daten.soll?.ladefehler || null;
    daten.vorlaeufig = false;
  }
  if (sector === 'podologie' && ladePodoPositionen) {
    const karte = await ladePodoPositionen(rx.ausstellungsdatum).catch(() => null);
    daten.ladefehler = karte?.ladefehler || null;
    daten.position = findePosition(rx, { podoKarte: karte, katalog }) || daten.position || null;
    daten.podo = await ladePodoZuzahlung({ sb, ownerId, rx, ladePodoPositionen }).catch(() => null);
  }
  return daten;
}

/**
 * Zahlerangaben des Patienten für `zahlerTyp` — genau das Feld, das die Geldzeile liest.
 * Wirft nie; ohne Treffer oder bei Fehler `null` (dann entscheidet allein die Verordnung,
 * sonst „unbekannt" — und „unbekannt" kassiert nie).
 */
export async function ladeZahlerLead(sb, leadId) {
  if (!sb || !leadId) return null;
  try {
    const { data, error } = await sb.from('leads').select('id, insurance_type').eq('id', leadId).maybeSingle();
    return error ? null : (data || null);
  } catch { return null; }
}

/**
 * Kassierstand einer Verordnung ohne Geldzeile: derselbe Stand und derselbe Euro-Zustand,
 * den die Geldzeile zeigen würde (V7.03p, Abschluss der Podologie-Behandlung). Rechnet
 * NICHTS neu — `ladeGeldDaten` + `bildeGeldstand` + `euroZustand`, wie oben.
 *
 * Nur der GKV-Weg wird nachgeladen: „kassieren" gibt es nur dort (privat → Rechnung,
 * unbekannt → Rückfrage). Ein Ladefehler liefert `{stand:null, zustand:null}` — wer
 * kassieren anbieten will, bietet dann nichts an.
 *
 * @returns {Promise<{stand:?object, zustand:?object}>}
 */
export async function ladeKassierstand({ sb, ownerId, rx, lead = null, katalog = [], ladePodoPositionen, sector, erbracht = 0 }) {
  if (!rx) return { stand: null, zustand: null };
  const daten = { position: findePosition(rx, { katalog }) };
  if (zahlerTyp(lead, rx) === 'gkv') {
    try {
      await ladeGeldDaten({ sb, ownerId, rx, sector, katalog, ladePodoPositionen: tagesweiseGeteilt(ladePodoPositionen), nurGkv: true }, daten);
    } catch {
      console.warn('[ladeKassierstand] Stand nicht ermittelbar');
      return { stand: null, zustand: null };
    }
  }
  const { stand } = bildeGeldstand({ rx, erbracht, lead, sector, katalog, daten });
  return { stand, zustand: euroZustand(rx, stand, lead) };
}
