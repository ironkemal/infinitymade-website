/**
 * rechnung-zahlung.js — „Wurde bereits bezahlt?" nur noch EINMAL fragen.
 *
 * Das Problem (Beta-2, 12.08.2026)
 * ────────────────────────────────
 *     „bei der Rechnung wird gefragt: bezahlt oder nicht bezahlt — das ist
 *      alles doppelt … wenn bezahlt ist, dann braucht er gar nicht ins
 *      Mahnwesen reinzugehen."
 *
 * Es gab zwei Wege, dieselbe Zahlung zu erfassen, die nichts voneinander
 * wussten:
 *
 *   1. Kassieren (Termin-Panel / Patientenakte) → `kassiereZuzahlung`.
 *      Fragt die Zahlart, bucht einen Beleg, setzt
 *      `prescriptions.zuzahlung_kassiert_am`. Nur DAS sieht das Mahnwesen
 *      (api-backend/billing/zuzahlung/bezahlt.js).
 *
 *   2. Rechnung speichern → ein eigener Dialog hier. Schrieb ausschliesslich
 *      `invoices.payment_status`. Kein Beleg, kein Vermerk am Rezept.
 *
 * Wer also Weg 2 ging, hatte die Frage beantwortet — und wurde trotzdem
 * gemahnt, weil das Mahnwesen die Antwort nirgends finden konnte. Danach
 * fragte ihn die Oberfläche beim Kassieren ein zweites Mal.
 *
 * Die Auflösung
 * ─────────────
 * Hängt an der Rechnung ein Rezept mit offener Zuzahlung, wird hier gar nichts
 * mehr gefragt: der vorhandene Kassieren-Ablauf übernimmt (eine Frage, ein
 * Beleg, ein Vermerk), und die Rechnung übernimmt anschliessend nur noch das
 * Ergebnis.
 *
 * ⚠️ Seit Ops #271 (08.09.2026): der eigene Dialog für „alles ohne Rezept"
 * (Fall 3, Privatrechnungen/Selbstzahler) ist HIER entfernt. Der Aufrufer
 * (`dashboard.js`) öffnet für diesen Fall direkt den Ledger-Dialog aus
 * `module/rechnung-zahlungseingang.js` — mit Gegenkonto
 * (Bar/Karte/Überweisung/PayPal) statt der alten Bezahlt/Nicht-bezahlt-Frage.
 * Grund: der alte Weg schrieb `payment_status='paid'` OHNE Ledger-Zeile;
 * `rechnung_zahlung_buchen()` lehnt eine so markierte Rechnung danach
 * dauerhaft ab („hat aber keinen Zahlungsbeleg"). Diese Funktion bleibt für
 * Fall 1/2 (Rezept) unverändert zuständig.
 *
 * Bewusst NICHT hier: eine zweite Definition von „bezahlt". Ob kassiert wurde,
 * wird am selben Feld abgelesen, das auch der Rest der Oberfläche liest
 * (`zuzahlung_kassiert_am`); gebucht wird ausschliesslich über den
 * übergebenen `kassiere`-Ablauf. Diese Datei bucht nichts selbst.
 */
import { pruefeZuzahlungsBezug } from './rechnung-editor.js?v=20261230of4';

// prescriptions.zuzahlung_zahlart (bar|ec|ueberweisung|paypal|sonstiges) →
// invoices.payment_method (bar|karte|lastschrift|ueberweisung|sonstiges).
// Zwei Tabellen, zwei alte CHECK-Constraints — „ec" und „karte" meinen dasselbe;
// invoices.payment_method hat keinen eigenen Platz für „paypal" (Ops #271,
// 08.09.2026 nur in prescriptions/belegliste ergänzt), fällt deshalb auf
// „sonstiges" — sonst stand hier `undefined`, und die Rechnung verlor ihren
// Zahlungsweg lautlos (payment_method || null -> null).
/** @type {Record<string, string>} */
export const ZAHLART_ZU_PAYMENT_METHOD = {
  bar: 'bar',
  ec: 'karte',
  ueberweisung: 'ueberweisung',
  paypal: 'sonstiges',
  sonstiges: 'sonstiges',
};

/**
 * Exportiert für den Regressionstest — der stille Fall (unbekannte Zahlart -> null) ist der Fehler, der hier passiert war.
 * @param {string | null | undefined} zahlart
 * @returns {string | null}
 */
export function paymentMethodFuerZahlart(zahlart) {
  return ZAHLART_ZU_PAYMENT_METHOD[/** @type {string} */ (zahlart)] || null;
}

// onprem §7AI (iii): Fehler nicht verschlucken — seit 0075 friert `paid` die Rechnung ein;
// ein stiller Fehlschlag liesse eine kassierte Zuzahlung neben einem offenen Entwurf stehen.
// KHS §6 KALAN İŞ 2 (vi): Rückgabe { ok, meldung } — `meldung` ist der Datenbanktext (z. B. der Trigger
// `invoice_snapshot_pflicht`, 0080), damit der Aufrufer ihn anzeigen kann statt eines Sammeltexts.
/**
 * @param {any} supabase
 * @param {string} invoiceId
 * @param {string | null} [method]
 * @returns {Promise<{ ok: boolean, meldung: string | null }>}
 */
export async function markiereRechnungBezahlt(supabase, invoiceId, method) {
  try {
    const { error } = await supabase.from('invoices').update({
      payment_status: 'paid',
      payment_method: method || null,
      paid_at: new Date().toISOString(),
      status: 'paid',
    }).eq('id', invoiceId);
    return error ? { ok: false, meldung: error.message || null } : { ok: true, meldung: null };
  } catch (err) {
    return { ok: false, meldung: /** @type {any} */ (err)?.message || null };
  }
}

/**
 * Schreibt einen Rechnungsentwurf GoBD-konform fest (draft -> sent, F-01 / K-2, Konsey 13.12.2026;
 * #419 B-08/B-10, 0180: über POST /billing/rechnungen/:id/abschliessen). Die DB vergibt dabei Nummer
 * und Ausstellungsdatum und prüft die Snapshots; danach greift die 0075-Festschreibung.
 *
 * @param {any} supabase
 * @param {string} invoiceId
 * @param {{ apiBasis?: string, token?: () => Promise<string | undefined> }} [opts]
 * @returns {Promise<{ ok: boolean, daten?: { id?: string, invoice_number?: string | null, issued_at?: string | null }, meldung: string | null }>}
 */
export async function schliesseRechnungAb(supabase, invoiceId, opts = {}) {
  // Vorwarnung im Browser (spart einen Serverweg); verbindlich prüft der Trigger set_invoice_nummer (0180).
  const sperre = await snapshotSperreVorZahlung(supabase, invoiceId);
  if (sperre) return { ok: false, meldung: sperre };
  const apiBasis = String(opts.apiBasis || '').replace(/\/+$/, '');
  if (!apiBasis) return { ok: false, meldung: 'Backend-Adresse fehlt.' };
  try {
    const jwt = typeof opts.token === 'function'
      ? await opts.token()
      : (await supabase?.auth?.getSession?.())?.data?.session?.access_token;
    if (!jwt) return { ok: false, meldung: 'Anmeldung abgelaufen — bitte neu anmelden.' };
    // 0180 (#419 B-08/B-10): Abschluss nur noch über das Backend — Nummer (E6) und Ausstellungsdatum vergibt die DB.
    const res = await fetch(`${apiBasis}/billing/rechnungen/${encodeURIComponent(invoiceId)}/abschliessen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + jwt },
      body: '{}',
    });
    const daten = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, meldung: daten?.error || `Abschluss fehlgeschlagen (${res.status})` };
    return { ok: true, daten, meldung: null };
  } catch (err) {
    return { ok: false, meldung: /** @type {any} */ (err)?.message || 'Netzwerkfehler beim Abschließen.' };
  }
}

/**
 * K-1 (#419, Konsey 13.12.2026): Festgeschriebene Rechnung (sent/paid, kein ZU/Gegenbeleg)
 * über das Backend GoBD-konform stornieren (erzeugt Gegenbeleg + storniert offene Zahlungen atomar).
 *
 * @param {any} supabase
 * @param {string} invoiceId
 * @param {{ grund?: string | null, apiBasis?: string, token?: () => Promise<string | undefined> }} [opts]
 * @returns {Promise<{ ok: boolean, daten?: any, meldung: ?string }>}
 */
export async function storniereRechnung(supabase, invoiceId, opts = {}) {
  if (!invoiceId) return { ok: false, meldung: 'Rechnungs-ID fehlt.' };
  const apiBasis = String(opts.apiBasis || '').replace(/\/+$/, '');
  if (!apiBasis) return { ok: false, meldung: 'Backend-Adresse fehlt.' };
  try {
    const jwt = typeof opts.token === 'function'
      ? await opts.token()
      : (await supabase?.auth?.getSession?.())?.data?.session?.access_token;
    if (!jwt) return { ok: false, meldung: 'Anmeldung abgelaufen — bitte neu anmelden.' };
    const res = await fetch(`${apiBasis}/billing/rechnungen/${encodeURIComponent(invoiceId)}/storno`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + jwt },
      body: JSON.stringify({ grund: opts.grund || null }),
    });
    const daten = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, meldung: daten?.error || `Storno fehlgeschlagen (${res.status})` };
    return { ok: true, daten, meldung: null };
  } catch (err) {
    return { ok: false, meldung: /** @type {any} */ (err)?.message || 'Netzwerkfehler beim Stornieren.' };
  }
}

/**
 * K-3 (#419, Konsey 13.12.2026): Einzelne Zahlungs-/Ausbuchungszeile einer Rechnung
 * atomar über das Backend stornieren (rechnung_zahlungen + belegliste + invoices + ggf. Rezept).
 *
 * @param {any} supabase
 * @param {string} invoiceId
 * @param {string} zahlungId
 * @param {{ grund?: string | null, apiBasis?: string, token?: () => Promise<string | undefined> }} [opts]
 * @returns {Promise<{ ok: boolean, daten?: any, meldung: ?string }>}
 */
export async function storniereRechnungszahlung(supabase, invoiceId, zahlungId, opts = {}) {
  if (!invoiceId || !zahlungId) return { ok: false, meldung: 'Rechnungs- oder Zahlungs-ID fehlt.' };
  const apiBasis = String(opts.apiBasis || '').replace(/\/+$/, '');
  if (!apiBasis) return { ok: false, meldung: 'Backend-Adresse fehlt.' };
  try {
    const jwt = typeof opts.token === 'function'
      ? await opts.token()
      : (await supabase?.auth?.getSession?.())?.data?.session?.access_token;
    if (!jwt) return { ok: false, meldung: 'Anmeldung abgelaufen — bitte neu anmelden.' };
    const res = await fetch(
      `${apiBasis}/billing/rechnungen/${encodeURIComponent(invoiceId)}/zahlungen/${encodeURIComponent(zahlungId)}/storno`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + jwt },
        body: JSON.stringify({ grund: opts.grund || null }),
      },
    );
    const daten = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, meldung: daten?.error || `Zahlungsstorno fehlgeschlagen (${res.status})` };
    return { ok: true, daten, meldung: null };
  } catch (err) {
    return { ok: false, meldung: /** @type {any} */ (err)?.message || 'Netzwerkfehler beim Zahlungsstorno.' };
  }
}

/**
 * Schritt 8 (#419, 0183): Echte Rückzahlung (Erstattung) zu einer Zahlungsbuchung einer Rechnung
 * atomar über das Backend buchen — getrennt von Fehlbuchung/Storno, mit Pflichtgrund.
 *
 * @param {any} supabase
 * @param {string} invoiceId
 * @param {string} zahlungId
 * @param {{ betrag_eur: number, erstattungsdatum?: string | null, gegenkonto_code: string, grund: string, apiBasis?: string, token?: () => Promise<string | undefined> }} opts
 * @returns {Promise<{ ok: boolean, daten?: any, meldung: ?string }>}
 */
export async function erstatteRechnungszahlung(supabase, invoiceId, zahlungId, opts) {
  if (!invoiceId || !zahlungId) return { ok: false, meldung: 'Rechnungs- oder Zahlungs-ID fehlt.' };
  const betrag = Number(opts?.betrag_eur);
  if (!Number.isFinite(betrag) || betrag <= 0) {
    return { ok: false, meldung: 'Der Erstattungsbetrag muss über 0 € liegen.' };
  }
  const grund = String(opts?.grund || '').trim();
  if (!grund) return { ok: false, meldung: 'Bitte einen Grund für die Erstattung angeben.' };
  if (!opts?.gegenkonto_code) return { ok: false, meldung: 'Bitte ein Erstattungskonto auswählen.' };
  const apiBasis = String(opts?.apiBasis || '').replace(/\/+$/, '');
  if (!apiBasis) return { ok: false, meldung: 'Backend-Adresse fehlt.' };
  try {
    const jwt = typeof opts.token === 'function'
      ? await opts.token()
      : (await supabase?.auth?.getSession?.())?.data?.session?.access_token;
    if (!jwt) return { ok: false, meldung: 'Anmeldung abgelaufen — bitte neu anmelden.' };
    const res = await fetch(
      `${apiBasis}/billing/rechnungen/${encodeURIComponent(invoiceId)}/zahlungen/${encodeURIComponent(zahlungId)}/erstatten`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + jwt },
        body: JSON.stringify({
          betrag_eur: betrag,
          erstattungsdatum: opts.erstattungsdatum || null,
          gegenkonto_code: opts.gegenkonto_code,
          grund,
        }),
      },
    );
    const daten = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, meldung: daten?.error || `Erstattung fehlgeschlagen (${res.status})` };
    return { ok: true, daten, meldung: null };
  } catch (err) {
    return { ok: false, meldung: /** @type {any} */ (err)?.message || 'Netzwerkfehler bei der Erstattung.' };
  }
}

/**
 * Fund Schritt 6 (Melih 14.12.2026): Erkennt ältere Verordnungs-Entwürfe ohne `sitzung_ids`
 * in den Positionen, die serverseitig nicht gegen Sitzungs-Rücknahmen geprüft werden können.
 *
 * @param {{ status?: string | null, prescription_id?: string | null, verordnung_id?: string | null, line_items?: Array<any> | null } | null | undefined} inv
 * @returns {boolean}
 */
export function istAltentwurfOhneSitzungen(inv) {
  if (!inv || (inv.status || 'draft') !== 'draft') return false;
  const items = Array.isArray(inv.line_items) ? inv.line_items : [];
  if (!items.length) return false;
  const hatVerordnungsbezug = Boolean(inv.prescription_id || inv.verordnung_id)
    || items.some(l => Boolean(l?.prescription_id || l?.verordnung_id));
  if (!hatVerordnungsbezug) return false;
  return !items.some(l => Array.isArray(l?.sitzung_ids) && l.sitzung_ids.length > 0);
}

/**
 * Darf dieser Entwurf bezahlt werden? Ab 0080 verlässt eine Rechnung den Entwurf nur mit beiden Snapshots.
 * VOR dem Kassieren prüfen — sonst entsteht ein Kassenbeleg, und die Rechnung bleibt danach Entwurf.
 * Altbelege (status ≠ draft) sind frei (0080 prüft nur den Übergang). Lesefehler → nicht blockieren:
 * die Datenbank prüft beim Markieren ohnehin, und deren Meldung wird angezeigt.
 * @param {any} supabase
 * @param {string} invoiceId
 * @returns {Promise<?string>} Hinweistext, wenn blockiert; sonst null
 */
export async function snapshotSperreVorZahlung(supabase, invoiceId) {
  try {
    const { data, error } = await supabase.from('invoices')
      .select('status, aussteller_snapshot, empfaenger_snapshot').eq('id', invoiceId).maybeSingle();
    if (error || !data) return null;
    if ((data.status || 'draft') !== 'draft') return null;
    const obj = (/** @type {any} */ v) => v !== null && typeof v === 'object' && !Array.isArray(v);
    if (obj(data.aussteller_snapshot) && obj(data.empfaenger_snapshot)) return null;
    return 'Die Rechnung kann noch nicht bezahlt werden: Praxis- oder Empfängerangaben sind nicht eingefroren. Bitte die Rechnung öffnen und erneut speichern.';
  } catch {
    return null;
  }
}

/**
 * Markiert die aktive ZU-Zeile eines Rezepts nach dem Kassieren als bezahlt
 * (status: 'paid', payment_status: 'paid', paid_at, payment_method).
 *
 * Wenn keine ZU-Zeile existiert -> true (nichts zu tun).
 * Fehler werden nicht verschluckt (gibt false zurück).
 *
 * @param {any} supabase
 * @param {string} rxId
 * @param {string} zahlart  bar|ec|ueberweisung|paypal|sonstiges
 * @returns {Promise<boolean>}
 */
export async function markiereZuBelegBezahlt(supabase, rxId, zahlart) {
  if (!supabase || !rxId) return true;
  try {
    const { data: zu, error: findErr } = await supabase
      .from('invoices')
      .select('id, status, payment_status')
      .eq('prescription_id', rxId)
      .eq('invoice_type', 'zuzahlung')
      .is('storno_von', null)
      .neq('status', 'cancelled')
      .maybeSingle();

    if (findErr) {
      console.error('[markiereZuBelegBezahlt] Suche fehlgeschlagen:', findErr);
      return false;
    }

    if (!zu) return true;
    if (zu.status === 'paid' && zu.payment_status === 'paid') return true;

    // Eine Schreibstelle für „bezahlt“ (fonksiyon-ustasi 10.10.2026): künftige Regeln greifen hier mit.
    return (await markiereRechnungBezahlt(supabase, zu.id, paymentMethodFuerZahlart(zahlart))).ok;
  } catch (err) {
    console.error('[markiereZuBelegBezahlt] Unerwarteter Fehler:', err);
    return false;
  }
}

const BEZAHLT_FEHLER = 'Rechnung konnte nicht als bezahlt markiert werden — bitte in der Rechnung erneut versuchen.';

/**
 * @param {string} invoiceId
 * @param {object} [opts]
 * @param {any} [opts.supabase]
 * @param {string|null} [opts.prescriptionId]  invoices.prescription_id
 * @param {string|null} [opts.patientId]
 * @param {string} [opts.patientName]
 * @param {Function|null} [opts.kassiere]  ({rxId, patientId, patientName, betragEur}) => Promise<boolean>
 * @param {string} [opts.apiBasis]  für die Sperrprüfung am Server (Ergotherapie)
 * @param {Function} [opts.toast]
 */
export async function frageZahlungsstatus(invoiceId, {
  supabase,
  prescriptionId = null,
  patientId = null,
  patientName = '',
  kassiere = null,
  apiBasis = '',
  toast = () => {},
} = {}) {
  if (!invoiceId) return;

  // (vi): vor jedem Kassieren/Markieren — kein Kassenbeleg neben einem Entwurf, der nicht ausgestellt werden darf.
  const sperre = await snapshotSperreVorZahlung(supabase, invoiceId);
  if (sperre) { toast(sperre, 'error'); return; }

  let rx = null;
  if (prescriptionId) {
    const { data, error } = await supabase
      .from('prescriptions')
      .select('id, therapie_bereich, zuzahlung_eur, zuzahlung_befreit, zuzahlung_kassiert_am, zuzahlung_zahlart')
      .eq('id', prescriptionId)
      .maybeSingle();
    // Ohne Verordnung ist nicht zu sehen, ob eine Zuzahlung offen ist: „bezahlt“ entstünde ohne Kassenbeleg.
    if (error) { toast('Die Verordnung konnte nicht geladen werden. Die Rechnung bleibt offen, bitte erneut versuchen.', 'error'); return; }
    rx = data || null;
  }

  // Fall 1: schon kassiert. Die Frage wäre die zweite zur selben Zahlung.
  if (rx?.zuzahlung_kassiert_am) {
    // E18b: gesperrte Ergo-Verordnung nicht am Server vorbei als bezahlt buchen.
    const gesperrt = await pruefeZuzahlungsBezug({ supabase, rezeptId: rx.id, betrag: 0, apiBase: apiBasis });
    if (gesperrt) { toast(gesperrt, 'error'); return; }
    const m = await markiereRechnungBezahlt(supabase, invoiceId, paymentMethodFuerZahlart(rx.zuzahlung_zahlart));
    if (!m.ok) { toast(m.meldung || BEZAHLT_FEHLER, 'error'); return; }
    toast('Zuzahlung war bereits kassiert — Rechnung als bezahlt übernommen ✓');
    return;
  }

  // Fall 2: offene Zuzahlung am Rezept → der Kassieren-Ablauf ist zuständig.
  // Nur dort entsteht der Kassenbuch-Beleg, den das Mahnwesen sehen muss.
  // Podologie: der beim Abrechnen festgeschriebene Betrag gilt, nicht das Kennzeichen vom Ausstellungstag (H1).
  const offeneZuzahlung = rx
    && (!rx.zuzahlung_befreit || rx.therapie_bereich === 'podo')
    && Number(rx.zuzahlung_eur) > 0;

  if (offeneZuzahlung && typeof kassiere === 'function') {
    const gebucht = await kassiere({
      rxId: rx.id,
      patientId,
      patientName,
      betragEur: Number(rx.zuzahlung_eur),
    });
    if (gebucht) {
      // Zahlart frisch lesen: sie wurde gerade im Kassieren-Dialog gewählt.
      const { data: nach } = await supabase
        .from('prescriptions')
        .select('zuzahlung_zahlart')
        .eq('id', rx.id)
        .maybeSingle();
      const m = await markiereRechnungBezahlt(supabase, invoiceId, paymentMethodFuerZahlart(nach?.zuzahlung_zahlart));
      if (!m.ok) toast(m.meldung || BEZAHLT_FEHLER, 'error');
    } else {
      // Abgebrochen oder fehlgeschlagen: die Rechnung bleibt offen. Kein
      // stiller „bezahlt"-Vermerk ohne Beleg — genau daraus entstand das
      // Auseinanderlaufen von Rechnung und Mahnwesen.
      await supabase.from('invoices').update({ payment_status: 'pending' }).eq('id', invoiceId);
    }
    return;
  }

  // Fall 3 (kein Rezept — Privat/Selbstzahler) ist hier absichtlich NICHT
  // mehr behandelt: der Aufrufer (dashboard.js) erreicht diesen Zweig gar
  // nicht mehr, er öffnet stattdessen direkt den Ledger-Dialog aus
  // module/rechnung-zahlungseingang.js (Ops #271, 08.09.2026 — Begründung
  // im Dateikopf). Doch erreicht wird er bei Rechnungen MIT Verordnung, aber ohne Zuzahlungsfall
  // (Podologie Privat/BG: verordnung_id gesetzt, keine Kassen-Zuzahlung) — canli-test 10.10.2026 P2.
  // Signal an den Aufrufer: Ledger-Dialog öffnen (rechnung-zahlungseingang.js).
  return 'ohne_zuzahlungsfall';
}
