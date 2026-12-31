/**
 * rechnung-zahlungseingang.js — „Zahlungseingang verbuchen" für eine Rechnung.
 *
 * Was hier passiert und was nicht
 * ───────────────────────────────
 * Dieses Modul stellt den Dialog und rechnet die Vorschau. **Gebucht wird
 * serverseitig**, in einer einzigen Transaktion (RPC `rechnung_zahlung_buchen`,
 * aufgerufen über `POST /api/billing/rechnungen/:id/zahlung`). Der Rechenkern
 * hier ist die Anzeige, nicht die Wahrheit — dieselbe Prüfung läuft nochmal in
 * der Datenbank, dort mit Zeilensperre gegen zwei gleichzeitige Buchungen.
 *
 * Warum ein eigenes Modul neben `rechnung-zahlung.js`
 * ──────────────────────────────────────────────────
 * `rechnung-zahlung.js` beantwortet beim Speichern die Frage „wurde das schon
 * bezahlt?" und hat dafür eine bewusst enge Zuständigkeit (Beta-2, 12.08.2026:
 * dieselbe Zahlung wurde zweimal erfasst). Dieser Dialog ist etwas anderes: ein
 * späterer Zahlungseingang auf eine offene Rechnung, mit Gegenkonto und
 * Restbetrag-Behandlung. Die beiden nicht vermischen.
 *
 * ⚠️ Zwei Verdrahtungsregeln, die hier als Code stehen statt als Kommentar
 * ──────────────────────────────────────────────────────────────────────
 * Untersucht am 08.09.2026. Beide würden sonst den Bug wiederholen, den
 * `rechnung-zahlung.js` behoben hat — „bezahlt, trotzdem gemahnt":
 *
 *   1. `belegTypFuer()` — hängt die Rechnung an einem Rezept und ist sie
 *      keine Privat-, Selbstzahler- oder BG-Rechnung, wird die Beleg-Zeile
 *      als `zuzahlung` gebucht, nicht als `rechnung`. Mahnwesen
 *      (`mahnwesen.routes.js`) und Statistik filtern auf
 *      `type IN ('zuzahlung','storno')` und würden eine `rechnung`-Zeile
 *      übersehen. Privat/SZ/BG haben keine gesetzliche Zuzahlung: ihre
 *      Zahlung ist `rechnung` ohne Rezept (Migration 0187, 16.12.2026).
 *      Gebucht wird in `rechnung_zahlung_buchen`; die Funktion hier hält
 *      die Regel nur fest.
 *   2. `ausbuchungUeberKorrektur()` — eine Ausbuchung erzeugt keinen
 *      Beleg (kein Geldfluss). Bei einer Zuzahlungsrechnung bliebe der
 *      Saldo damit unter dem Soll und es würde weiter gemahnt. Deshalb
 *      läuft sie dort über den bestehenden Korrekturpfad
 *      (`zuzahlung_korrekturen`), nicht über dieses Ledger. Privat-,
 *      Selbstzahler- und BG-Rechnungen werden normal ausgebucht, auch mit
 *      Rezept (Migration 0188, gkv-302 16.12.2026).
 *
 * ⚠️ Seit 08.09.2026 (Ops #271): `belegliste` ist ein Belegjournal, kein
 * reines Bar-Kassenbuch — jede `art='zahlung'`-Buchung erzeugt jetzt einen
 * Beleg, nicht mehr nur Bar (Konto `1000`). Das Gegenkonto-Feld zeigt deshalb
 * nur noch Zahlungskonten (`istZahlungskategorie()`) — Erlösschmälerung/
 * Teilabsetzung sind reine Ausbuchungskonten und bleiben dem zweiten
 * Dropdown vorbehalten.
 */

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import {
  aktiveKonten, kontoAnzeige, istZahlungskategorie,
  AUSBUCHUNGSKONTO_STANDARD,
} from './buchungskonten.js?v=20260909';
import { frageZahlungsstatus } from './rechnung-zahlung.js?v=20261231e';
import { alsISODatum } from './datum.js?v=20261001a';
import { dritterName } from './rechnungsempfaenger.js?v=20261231ak2';

/**
 * Modulweiter Zustand für Rechnungen mit unbestätigter Buchungslage (K4 Finanzsicherheit).
 * Sobald ein Buchungs-POST losgetreten wurde und unklar endet (Timeout, Abort, Netzwerkabbruch,
 * Server-5xx oder unlesbare/ungültige Antwort), wird die Rechnung fail-closed gesperrt.
 * Reopen/Schließen reaktiviert den Buchen-Knopf NICHT.
 */
const unbestaetigteRechnungen = new Map();
const laufendeBuchungen = new Set();

export const UNGEWISSER_BUCHUNGS_HINWEIS =
  'Der Status der Buchung ist unklar (z. B. Zeitüberschreitung, Netzwerk- oder Serverfehler). '
  + 'Eine erneute Buchung ist gesperrt, um doppelte Zahlungen zu verhindern. '
  + 'Bitte prüfen Sie das Belegjournal, bevor Sie eine weitere Buchung vornehmen.';

const LOCK_PREFIX = 'praxura:zahlung_lock:';

function holePersistiertenLock(rechnungId) {
  if (!rechnungId) return null;
  try {
    if (typeof localStorage === 'undefined') return { status: 'uncertain' };
    const raw = localStorage.getItem(LOCK_PREFIX + rechnungId);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.invoice_id === String(rechnungId)
      && ['in_flight', 'uncertain'].includes(parsed.status)) return parsed;
  } catch {}
  // Unlesbare Sperren dürfen keinen erneuten Buchungsversuch freigeben.
  return { status: 'uncertain' };
}

function speicherePersistiertenLock(rechnungId, status) {
  if (!rechnungId) return;
  if (typeof localStorage === 'undefined') {
    throw new Error('localStorage nicht verfügbar');
  }
  // Nur invoiceUUID und status — KEIN Patient, KEIN Betrag, KEIN PHI!
  localStorage.setItem(LOCK_PREFIX + rechnungId, JSON.stringify({
    invoice_id: String(rechnungId),
    status: String(status),
    ts: Date.now(),
  }));
}

function loeschePersistiertenLock(rechnungId) {
  if (!rechnungId) return;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LOCK_PREFIX + rechnungId);
    }
  } catch {}
}

export function istZahlungUnklar(invoiceId) {
  const id = String(invoiceId || '');
  if (!id) return false;
  if (unbestaetigteRechnungen.has(id)) return true;
  const lock = holePersistiertenLock(id);
  return Boolean(lock && (lock.status === 'uncertain' || lock.status === 'in_flight'));
}

/** Beträge werden in Cent verglichen — `numeric(10,2)` kennt keine Rundungsreste. */
const cent = (v) => Math.round((Number(v) || 0) * 100);
const euro = (c) => Math.round(c) / 100;

/** Was ist auf dieser Rechnung noch offen? */
export function offenerBetrag({ rechnungsbetrag, bereitsGebucht = 0 }) {
  return euro(cent(rechnungsbetrag) - cent(bereitsGebucht));
}

/**
 * Schritt 8 (#419, 0183): Wertet Ledger-Zeilen für die Anzeige aus und trennt
 * Fehlbuchung-Storno (`art='storno'`) sauber von echter Rückzahlung (`art='erstattung'`).
 *
 * @param {Array<{ id?: string, art?: string, betrag_eur?: number | string, storniert_zeile_id?: string | null, zahlungsdatum?: string | null, gegenkonto_code?: string | null, gegenkonto_label?: string | null, bemerkung?: string | null }>} zahlungen
 * @param {string | null | undefined} [rechnungStatus]
 */
export function berechneZahlungsBuchungen(zahlungen, rechnungStatus = null) {
  const liste = Array.isArray(zahlungen) ? zahlungen : [];
  const stornierteIds = new Set(
    liste.filter(z => z?.art === 'storno' && z?.storniert_zeile_id).map(z => z.storniert_zeile_id),
  );
  /** @type {Map<string, number>} */
  const erstattetCentJeId = new Map();
  for (const z of liste) {
    if (z?.art === 'erstattung' && z?.storniert_zeile_id) {
      const prev = erstattetCentJeId.get(z.storniert_zeile_id) || 0;
      erstattetCentJeId.set(z.storniert_zeile_id, prev + Math.abs(cent(z.betrag_eur)));
    }
  }
  const aktiv = rechnungStatus !== 'cancelled';
  return liste.map(z => {
    const art = z?.art || 'zahlung';
    const artText = art === 'storno'
      ? 'Storno (Fehlbuchung)'
      : (art === 'erstattung' ? 'Erstattung' : (art === 'ausbuchung' ? 'Ausbuchung' : 'Zahlung'));
    const istStorniert = Boolean(z?.id && stornierteIds.has(z.id));
    const erstattetC = (z?.id && erstattetCentJeId.get(z.id)) || 0;
    const betragC = cent(z?.betrag_eur);
    const erstattbarC = art === 'zahlung' && !istStorniert ? Math.max(0, betragC - erstattetC) : 0;
    return {
      ...z,
      art,
      artText,
      istStorniert,
      erstattetEur: euro(erstattetC),
      erstattbarEur: euro(erstattbarC),
      kannFehlbuchungStornieren: aktiv && (art === 'zahlung' || art === 'ausbuchung') && !istStorniert && erstattetC === 0,
      kannErstatten: aktiv && art === 'zahlung' && !istStorniert && erstattbarC > 0,
    };
  });
}

/** Rechnungsarten mit eigenem Erlöskonto — keine gesetzliche Zuzahlung (wie api-backend/lib/beleg-art.js). */
const RECHNUNGSARTEN = ['privat', 'selbstzahler', 'bg'];

/**
 * Der Kassenbuch-Typ einer Rechnungszahlung. Siehe Regel 1 im Dateikopf.
 * @param {boolean} hatRezeptbezug  invoices.prescription_id ODER verordnung_id gesetzt
 * @param {string | null} [rechnungsart]  invoices.invoice_type
 */
export function belegTypFuer(hatRezeptbezug, rechnungsart = null) {
  return hatRezeptbezug && !RECHNUNGSARTEN.includes(String(rechnungsart ?? '')) ? 'zuzahlung' : 'rechnung';
}

/**
 * Erzeugt diese Zahlung einen Beleg im Journal? Seit Ops #271 (08.09.2026)
 * bei JEDER Zahlart — die Funktion bleibt als Begriffserklärung stehen, damit
 * der Aufrufer nicht selbst raten muss, aber sie ist keine Fallunterscheidung
 * mehr. Nur die Ausbuchung (kein Geldfluss) bleibt ohne Beleg, siehe Regel 2.
 */
export function erzeugtKassenbuchBeleg() {
  return true;
}

/**
 * Ausbuchung einer Zuzahlungsrechnung läuft über die Zuzahlungskorrektur. Siehe Regel 2 im Dateikopf.
 * @param {boolean} hatRezeptbezug  Zuzahlungsbezug: Rezept UND keine Privat-/SZ-/BG-Rechnung (Server-Feld `hat_rezeptbezug`)
 */
export function ausbuchungUeberKorrektur(hatRezeptbezug) {
  return !!hatRezeptbezug;
}

/**
 * Prüft die Eingabe und sagt, was gebucht würde. Rein — keine DB, kein DOM.
 *
 * Überzahlung ist ein harter Fehler, kein Guthaben: „mehr als die Rechnung" im
 * Moment der Erfassung ist ein Tippfehler. (Das echte Guthaben-Verfahren
 * `zuzahlung_guthaben` löst eine andere Lage — Patient zahlt für sechs
 * Einheiten und bricht nach drei ab.)
 *
 * @returns {{ok: true, offenVorher: number, restbetrag: number,
 *            buchungen: Array<{art: string, betrag_eur: number, gegenkonto_code: string}>,
 *            neuerStatus: string, kassenbuchBeleg: boolean, ueberKorrektur: boolean}
 *          | {ok: false, fehler: string}}
 */
export function planeZahlung({
  rechnungsbetrag,
  bereitsGebucht = 0,
  eingegangen,
  restbetragModus = 'offen_lassen',
  gegenkontoCode,
  ausbuchungskontoCode = AUSBUCHUNGSKONTO_STANDARD,
  hatRezeptbezug = false,
} = {}) {
  const betrag = Number(rechnungsbetrag);
  if (!Number.isFinite(betrag) || betrag <= 0) {
    return { ok: false, fehler: 'Die Rechnung hat keinen Betrag — bitte zuerst die Rechnung prüfen.' };
  }
  if (!gegenkontoCode) {
    return { ok: false, fehler: 'Bitte ein Gegenkonto auswählen.' };
  }

  const eingang = Number(eingegangen);
  if (!Number.isFinite(eingang) || cent(eingang) <= 0) {
    return { ok: false, fehler: 'Der eingegangene Betrag muss über 0 € liegen.' };
  }

  const offenC = cent(betrag) - cent(bereitsGebucht);
  if (offenC <= 0) {
    return { ok: false, fehler: 'Auf diese Rechnung ist bereits alles gebucht.' };
  }
  if (cent(eingang) > offenC) {
    return { ok: false, fehler: `Mehr als offen: es stehen noch ${euro(offenC).toFixed(2).replace('.', ',')} € aus.` };
  }

  const restC = offenC - cent(eingang);
  const ausbuchen = restbetragModus === 'ausbuchen' && restC > 0;

  // Regel 2 aus dem Dateikopf: eine rezeptgebundene Forderung wird über die
  // Zuzahlungskorrektur reduziert, nicht hier. Der bestehende Weg protokolliert
  // GoBD-fest, kennt Guthaben und Gründe — ihn hier nachzubauen wäre der zweite
  // Weg, dieselbe Forderung kleinzurechnen. Genau das soll es nicht geben.
  if (ausbuchen && ausbuchungUeberKorrektur(hatRezeptbezug)) {
    return {
      ok: false,
      fehler: fb('Diese Rechnung hängt an einem Rezept.') + ' Den Restbetrag über „Zuzahlung korrigieren" '
        + 'reduzieren — nur dort wird die Forderung sauber protokolliert. Hier den Rest offen lassen.',
    };
  }

  const buchungen = [
    { art: 'zahlung', betrag_eur: euro(cent(eingang)), gegenkonto_code: String(gegenkontoCode) },
  ];
  if (ausbuchen) {
    buchungen.push({
      art: 'ausbuchung',
      betrag_eur: euro(restC),
      gegenkonto_code: String(ausbuchungskontoCode || AUSBUCHUNGSKONTO_STANDARD),
    });
  }

  return {
    ok: true,
    offenVorher: euro(offenC),
    restbetrag: euro(restC),
    buchungen,
    neuerStatus: (restC === 0 || ausbuchen) ? 'paid' : 'partial',
    kassenbuchBeleg: erzeugtKassenbuchBeleg(),
  };
}

// ── Dialog ──────────────────────────────────────────────────────────────────

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const eur = (v) => (Number(v) || 0).toFixed(2).replace('.', ',') + ' €';

/**
 * Einstiegspunkt direkt nach dem Speichern einer Rechnung (Ops #271,
 * 08.09.2026). Verzweigt EINMAL nach Rezeptbezug, damit `dashboard.js` diese
 * Entscheidung nicht selbst treffen muss:
 *   - Rezept (ggf. offene Zuzahlung) -> `frageZahlungsstatus()` — der
 *     bestehende Kassieren-Ablauf bleibt zuständig, keine zweite Frage.
 *   - kein Rezept (Privatrechnung/Selbstzahler) -> dieser Ledger-Dialog,
 *     Gegenkonto Bar/Karte/Überweisung/PayPal.
 * Ersetzt den alten Bezahlt/Nicht-bezahlt-Dialog aus `rechnung-zahlung.js`
 * (dessen Fall 3 schrieb `payment_status='paid'` ohne Ledger-Zeile — genau
 * das lehnt `rechnung_zahlung_buchen()` seither ab).
 *
 * @param {object} opts
 * @param {string} opts.invoiceId
 * @param {boolean} opts.hatRezeptbezug  invoices.prescription_id ODER verordnung_id gesetzt
 * @param {string|null} [opts.prescriptionId]
 * @param {string|null} [opts.patientId]
 * @param {string} [opts.patientName]
 * @param {object} opts.supabase
 * @param {string} opts.apiBasis
 * @param {object} opts.profile
 * @param {Function} opts.showToast
 * @param {Function} opts.kassiere  siehe frageZahlungsstatus()
 * @param {Function} opts.token    async () => access_token
 */
export async function zahlungsartNachRechnungAbfragen({
  invoiceId, hatRezeptbezug, prescriptionId = null, patientId = null, patientName = '',
  supabase, apiBasis, profile, showToast, kassiere, token,
}) {
  if (hatRezeptbezug) {
    const r = await frageZahlungsstatus(invoiceId, {
      supabase, prescriptionId, patientId, patientName, kassiere, apiBasis, toast: showToast,
    });
    // Verordnung ohne Zuzahlungsfall (Podologie Privat/BG): wie eine Rechnung ohne Rezept (canli-test 10.10.2026 P2).
    if (r !== 'ohne_zuzahlungsfall') return r;
  }
  return starteZahlungseingang({ invoiceId, apiBasis, profile, showToast, token });
}

/**
 * Einstiegspunkt: Zahlungsstand laden, dann den Dialog öffnen.
 *
 * Der Stand kommt bewusst vom Server und nicht aus dem Listen-Cache: `offen`
 * ist die Summe des Ledgers, und die kann sich geändert haben, seit die Liste
 * geladen wurde (zweiter Arbeitsplatz, zweiter Tab).
 *
 * @returns {Promise<boolean>} true, wenn gebucht wurde
 */
/**
 * F13 (14.12.2026): Kopf des Zahlungsdialogs. Ein Entwurf hat noch keine Nummer — dann kein führender
 * „· “, und ein Hinweis, dass die Buchung ihn abschließt (Teilzahlung auf Entwurf: abschließen + buchen).
 * @param {{ invoice_number?: string|null, patient_name?: string|null, status?: string|null, empfaenger_snapshot?: any } | null | undefined} rechnung
 */
export function kopfZeilen(rechnung) {
  const entwurf = rechnung?.status === 'draft' || !rechnung?.invoice_number;
  return {
    unterzeile: [rechnung?.invoice_number || (entwurf ? 'Entwurf' : ''), rechnung?.patient_name, dritterName(rechnung) && `an ${dritterName(rechnung)}`].filter(Boolean).join(' · '),
    entwurfHinweis: entwurf ? 'Die Buchung schließt den Entwurf ab: Die Rechnung erhält ihre Rechnungsnummer und ist danach nicht mehr änderbar.' : '',
  };
}

export async function starteZahlungseingang({ invoiceId, apiBasis, token, profile, showToast }) {
  let stand;
  // Ops #293: kein Timeout hing hier hängen lassen, wenn das Backend nicht
  // antwortet — dieselbe Absicherung wie module/podologie-positionen.js:80f.
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), 8000);
  try {
    const jwt = await token();
    const res = await fetch(`${apiBasis}/billing/rechnungen/${invoiceId}/zahlungen`, {
      headers: { 'Authorization': 'Bearer ' + jwt },
      signal: abbruch.signal,
    });
    stand = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(stand.error || `Serverfehler (${res.status})`);
  } catch (e) {
    console.error('[zahlungseingang] laden:', e);
    showToast('Zahlungsstand konnte nicht geladen werden: ' + (e.name === 'AbortError' ? 'Zeitüberschreitung — bitte erneut versuchen.' : e.message), 'error');
    return false;
  } finally {
    clearTimeout(uhr);
  }

  return oeffneZahlungseingang({
    rechnung: { ...stand.rechnung, id: invoiceId },
    bereitsGebucht: stand.bereits_gebucht || 0,
    zahlungen: Array.isArray(stand.zahlungen) ? stand.zahlungen : [],
    // Vom Server, bereits korrekt auf den Tenant aufgelöst (Angestellte haben
    // keinen eigenen Kontenrahmen, ihrer wäre sonst leer/falsch — Ops #271,
    // 08.09.2026, gefunden bei der Bestandsaufnahme zu #271).
    konten: stand.konten,
    profile,
    apiBasis,
    token,
    showToast,
  });
}

/**
 * Öffnet den Dialog und bucht bei Bestätigung über das Backend.
 *
 * @param {object} opts
 * @param {object} opts.rechnung        Zeile aus `invoices` (id, total_patient, invoice_number, …)
 * @param {number} opts.bereitsGebucht  Summe der bisherigen Zahlungen (vom Server)
 * @param {Array}  [opts.konten]        Kontenrahmen vom Server (bevorzugt — schon auf den
 *                                      richtigen Tenant aufgelöst). Ohne das: Fallback auf
 *                                      `profile` (nur für Aufrufer ohne Server-Roundtrip).
 * @param {object} [opts.profile]       currentProfile — Fallback-Kontenrahmen, siehe oben
 * @param {string} opts.apiBasis        z. B. `${API}`
 * @param {Function} opts.token         async () => access_token
 * @param {Function} opts.showToast
 * @returns {Promise<boolean>} true, wenn gebucht wurde
 */
export function oeffneZahlungseingang(opts) {
  const {
    rechnung, bereitsGebucht = 0, zahlungen = [], konten: kontenVomServer, profile, apiBasis, token, showToast,
  } = opts;

  const konten = Array.isArray(kontenVomServer) ? kontenVomServer : aktiveKonten(profile);
  // Gegenkonto (Zahlung) zeigt nur Zahlungskonten — Erlösschmälerung/
  // Teilabsetzung gehören ins Ausbuchungs-Feld, nie hierher (Ops #271).
  // Kein eigenes UI-Element für die geforderte Bar/Karte/Überweisung/PayPal-
  // Abfrage nötig: bei Standardrahmen sind das genau diese vier Optionen.
  const zahlungskonten = konten.filter(k => istZahlungskategorie(k.kategorie));
  // Der Server liefert `hat_rezeptbezug` bereits ausgewertet (er kennt beide
  // Spalten — prescription_id für Physio/Ergo/Logo, verordnung_id für
  // Podologie — und seit 0188 die Rechnungsart). Die Einzelspalten bleiben
  // als Rückfall, falls der Dialog einmal direkt aus einem Listeneintrag
  // geöffnet wird; ohne Rechnungsart gilt eine Rechnung mit Rezept weiter
  // als Zuzahlungsrechnung (Ausbuchen gesperrt).
  const hatRezeptbezug = rechnung?.hat_rezeptbezug != null
    ? !!rechnung.hat_rezeptbezug
    : belegTypFuer(!!(rechnung?.prescription_id || rechnung?.verordnung_id), rechnung?.invoice_type) === 'zuzahlung';
  const rechnungsbetrag = Number(rechnung?.total_patient) || 0;
  const offen = offenerBetrag({ rechnungsbetrag, bereitsGebucht });

  const rechnungId = String(rechnung?.id || opts.invoiceId || '');

  // 1. Wenn aktuell irgendeine Buchung in-flight ist: existierenden Dialog nicht zerstören!
  if (laufendeBuchungen.size > 0) {
    if (typeof showToast === 'function') {
      showToast('Eine Buchung wird bereits verarbeitet. Bitte warten.', 'error');
    }
    return Promise.resolve(false);
  }

  // 2. Existierendes Modal im DOM prüfen: nicht zerstören, falls in-flight
  const altesModal = typeof document !== 'undefined' ? document.getElementById('_zeModal') : null;
  if (altesModal) {
    if (altesModal.dataset?.submitting === 'true') {
      return Promise.resolve(false);
    }
    altesModal.remove();
  }

  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.id = '_zeModal';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:10001;'
      + 'display:flex;align-items:flex-start;justify-content:center;padding:min(8vh,56px) 16px 16px;overflow-y:auto;';

    const feld = 'width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:7px;'
      + 'background:var(--bg-input,var(--bg-card));color:var(--text-main);font-size:13px;font-family:inherit;';
    const label = 'margin-bottom:4px;color:var(--text-muted);font-size:12px;';
    const zeile = 'display:flex;justify-content:space-between;gap:12px;font-size:12px;padding:2px 0;';

    // Gegenkonto: nur Zahlungskonten (Bar/Karte/Überweisung/PayPal, #271).
    const zahlungskontoOptionen = zahlungskonten
      .map(k => `<option value="${esc(k.code)}">${esc(kontoAnzeige(k))}</option>`).join('');
    // Ausbuchen: weiterhin alle aktiven Konten — dort gehören Erlösschmälerung
    // und Teilabsetzung hin.
    const ausbuchungskontoOptionen = konten
      .map(k => `<option value="${esc(k.code)}">${esc(kontoAnzeige(k))}</option>`).join('');

    // K-3 & Schritt 8 (#419, 0183): Bisherige Buchungen mit getrennten Aktionen für
    // Fehlbuchung (Storno) und echte Rückzahlung (Erstattung).
    const buchungen = berechneZahlungsBuchungen(zahlungen, rechnung?.status);
    const buchungenHtml = buchungen.length
      ? `<div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:16px;">
          <div style="font-size:12px;font-weight:600;margin-bottom:6px;">Bisherige Buchungen</div>
          <div style="display:grid;gap:6px;">
            ${buchungen.map(z => {
              const datum = z.zahlungsdatum ? String(z.zahlungsdatum).split('-').reverse().join('.') : '';
              const negativ = Number(z.betrag_eur) < 0;
              const statusHinweis = z.istStorniert
                ? '<span style="color:var(--text-muted);"> (storniert)</span>'
                : (z.erstattetEur > 0
                  ? `<span style="color:var(--text-muted);"> (${z.erstattbarEur <= 0 ? 'vollständig erstattet' : 'erstattet: ' + esc(eur(z.erstattetEur))})</span>`
                  : '');
              const grundZeile = (z.art === 'storno' || z.art === 'erstattung') && z.bemerkung
                ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px;">Grund: ${esc(z.bemerkung)}</div>`
                : '';
              return `<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;font-size:12px;padding:6px 0;border-top:1px solid var(--border);">
                <div style="min-width:0;">
                  <span style="font-weight:600;color:${negativ ? 'var(--danger,#dc2626)' : 'inherit'};">${esc(eur(Number(z.betrag_eur) || 0))}</span>
                  <span style="color:var(--text-muted);"> · ${esc(z.artText)}${datum ? ' · ' + esc(datum) : ''}${z.gegenkonto_label ? ' · ' + esc(z.gegenkonto_label) : ''}</span>
                  ${statusHinweis}
                  ${grundZeile}
                </div>
                <div style="display:flex;gap:4px;flex-shrink:0;">
                  ${z.kannErstatten ? `<button type="button" class="btn-ghost _zeErstattenBtn" data-zahlung-id="${esc(z.id)}" data-max="${z.erstattbarEur.toFixed(2)}" data-konto="${esc(z.gegenkonto_code || '')}" style="padding:2px 8px;font-size:11px;" title="Echte Rückzahlung an den Patienten buchen">Erstatten</button>` : ''}
                  ${z.kannFehlbuchungStornieren ? `<button type="button" class="btn-ghost _zeStornoBtn" data-zahlung-id="${esc(z.id)}" style="padding:2px 8px;font-size:11px;color:var(--danger,#dc2626);" title="Fehlbuchung per GoBD-Gegenbuchung stornieren">Fehlbuchung</button>` : ''}
                </div>
              </div>`;
            }).join('')}
          </div>
          <div id="_zeAktionBox" hidden style="margin-top:10px;padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg-input,var(--bg-card));"></div>
        </div>`
      : '';
    const vollBezahlt = offen <= 0;
    const kopf = kopfZeilen(rechnung);

    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" aria-labelledby="_zeTitle"
        style="background:var(--bg-card-solid);border:1px solid var(--border);border-radius:12px;
               padding:24px;max-width:460px;width:100%;color:var(--text-main);font-family:inherit;
               max-height:90vh;overflow-y:auto;">
        <div id="_zeTitle" style="font-size:15px;font-weight:700;margin-bottom:2px;">Zahlung buchen</div>
        <div style="font-size:12px;color:var(--text-muted);margin-bottom:16px;">
          ${esc(kopf.unterzeile)}
        </div>
        ${kopf.entwurfHinweis ? `<p style="font-size:12px;margin:-8px 0 14px;padding:8px 10px;border:1px solid var(--warning);border-radius:8px;background:var(--warning-dim);color:var(--warning-text);">${esc(kopf.entwurfHinweis)}</p>` : ''}

        <div style="background:var(--bg-input,var(--bg-card));border:1px solid var(--border);
                    border-radius:8px;padding:10px 12px;margin-bottom:16px;">
          <div style="${zeile}"><span style="color:var(--text-muted);">Rechnungsbetrag</span>
            <span style="font-weight:600;">${esc(eur(rechnungsbetrag))}</span></div>
          <div style="${zeile}"><span style="color:var(--text-muted);">Bereits gebucht</span>
            <span style="font-weight:600;">${esc(eur(bereitsGebucht))}</span></div>
          <div style="${zeile}"><span style="color:var(--text-muted);">Offen</span>
            <span style="font-weight:700;">${esc(eur(offen))}</span></div>
        </div>

        ${buchungenHtml}

        <div style="display:grid;gap:12px;">
          <label style="display:${vollBezahlt ? 'none' : 'block'};">
            <div style="${label}">Eingegangener Betrag</div>
            <input id="_zeBetrag" type="number" min="0" step="0.01" value="${offen.toFixed(2)}" style="${feld}">
          </label>

          <label style="display:${vollBezahlt ? 'none' : 'block'};">
            <div style="${label}">Zahlungsdatum</div>
            <input id="_zeDatum" type="date" value="${alsISODatum(new Date())}" style="${feld}">
          </label>

          <label style="display:${vollBezahlt ? 'none' : 'block'};">
            <div style="${label}">Zahlungsart</div>
            <select id="_zeKonto" style="${feld}">${zahlungskontoOptionen}</select>
          </label>

          <div id="_zeRestSlot" style="display:${vollBezahlt ? 'none' : 'block'};min-height:112px;">
            <div id="_zeVollHinweis" style="display:flex;align-items:center;justify-content:center;min-height:112px;
                 border:1px dashed var(--border);border-radius:8px;padding:10px 12px;font-size:12px;color:var(--text-muted);">
              Vollständige Zahlung — kein Restbetrag.
            </div>
            <div id="_zeRestWrap" style="display:none;border:1px solid var(--border);border-radius:8px;
                 padding:10px 12px;background:var(--bg-input,var(--bg-card));">
              <div style="${zeile}"><span style="color:var(--text-muted);">Restbetrag</span>
                <span id="_zeRest" style="font-weight:700;">—</span></div>
              <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;margin-top:8px;">
                <input id="_zeOffenLassen" type="radio" name="_zeRestModus" value="offen_lassen" checked>
                Restbetrag offen lassen
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;margin-top:4px;">
                <input id="_zeAusbuchen" type="radio" name="_zeRestModus" value="ausbuchen">
                Forderung tilgen, Differenz ausbuchen
              </label>
              <label id="_zeAusKontoWrap" style="display:none;margin-top:8px;">
                <div style="${label}">Ausbuchen auf</div>
                <select id="_zeAusKonto" style="${feld}">${ausbuchungskontoOptionen}</select>
              </label>
            </div>
          </div>

          <div id="_zeHinweis" style="display:none;font-size:11px;color:var(--text-muted);"></div>
          <div id="_zeFehler" style="display:none;font-size:12px;color:var(--danger,#dc2626);"></div>

          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px;">
            <button type="button" id="_zeAbbrechen" class="btn-ghost">${vollBezahlt ? 'Schließen' : 'Abbrechen'}</button>
            <button type="button" id="_zeBuchen" class="btn-primary" style="display:${vollBezahlt ? 'none' : ''};">Buchen</button>
          </div>
        </div>
      </div>`;

    document.body.appendChild(overlay);

    const $ = (id) => overlay.querySelector('#' + id);
    const betragEl = $('_zeBetrag');
    const datumEl = $('_zeDatum');
    const kontoEl = $('_zeKonto');
    const ausKontoEl = $('_zeAusKonto');
    const restWrap = $('_zeRestWrap');
    const vollHinweis = $('_zeVollHinweis');
    const restEl = $('_zeRest');
    const ausKontoWrap = $('_zeAusKontoWrap');
    const hinweisEl = $('_zeHinweis');
    const fehlerEl = $('_zeFehler');
    const abbrechenBtn = $('_zeAbbrechen');
    const buchenBtn = $('_zeBuchen');

    const rechnungId = String(rechnung?.id || opts.invoiceId || '');
    let dialogZustand = 'idle'; // 'idle' | 'submitting' | 'uncertain' | 'success'
    let geschlossen = false;

    if (ausKontoEl) ausKontoEl.value = AUSBUCHUNGSKONTO_STANDARD;

    function modus() {
      return overlay.querySelector('input[name="_zeRestModus"]:checked')?.value || 'offen_lassen';
    }

    function setzeSteuerelementeGesperrt(gesperrt) {
      if (betragEl) betragEl.disabled = gesperrt;
      if (datumEl) datumEl.disabled = gesperrt;
      if (kontoEl) kontoEl.disabled = gesperrt;
      if (ausKontoEl) ausKontoEl.disabled = gesperrt;
      overlay.querySelectorAll('input[name="_zeRestModus"]').forEach(r => {
        r.disabled = gesperrt;
      });
      if (abbrechenBtn) abbrechenBtn.disabled = gesperrt;
      if (buchenBtn) buchenBtn.disabled = gesperrt;
    }

    function wechsleZuUnbestaetigt(nachricht = UNGEWISSER_BUCHUNGS_HINWEIS) {
      dialogZustand = 'uncertain';
      overlay.dataset.submitting = 'false';
      if (rechnungId) {
        unbestaetigteRechnungen.set(rechnungId, nachricht);
        try { speicherePersistiertenLock(rechnungId, 'uncertain'); } catch {}
        laufendeBuchungen.delete(rechnungId);
      }
      setzeSteuerelementeGesperrt(true);
      if (abbrechenBtn) {
        abbrechenBtn.disabled = false;
        abbrechenBtn.textContent = 'Schließen';
      }
      if (buchenBtn) {
        buchenBtn.disabled = true;
        buchenBtn.textContent = 'Buchung unklar';
      }
      if (fehlerEl) {
        fehlerEl.textContent = nachricht;
        fehlerEl.style.display = '';
      }
    }

    function aktualisiere() {
      if (dialogZustand !== 'idle') return;

      const plan = planeZahlung({
        rechnungsbetrag, bereitsGebucht,
        eingegangen: betragEl?.value,
        restbetragModus: modus(),
        gegenkontoCode: kontoEl?.value,
        ausbuchungskontoCode: ausKontoEl?.value,
        hatRezeptbezug,
      });

      if (!plan.ok) {
        fehlerEl.textContent = plan.fehler;
        fehlerEl.style.display = '';
        buchenBtn.disabled = true;
        restWrap.style.display = 'none';
        if (vollHinweis) vollHinweis.style.display = 'flex';
        hinweisEl.style.display = 'none';
        return;
      }

      fehlerEl.style.display = 'none';
      buchenBtn.disabled = false;

      const hatRest = plan.restbetrag > 0;
      restWrap.style.display = hatRest ? '' : 'none';
      if (vollHinweis) vollHinweis.style.display = hatRest ? 'none' : 'flex';
      if (hatRest) restEl.textContent = eur(plan.restbetrag);
      ausKontoWrap.style.display = (hatRest && modus() === 'ausbuchen') ? '' : 'none';

      const hinweise = [];
      if (plan.kassenbuchBeleg) hinweise.push('Es entsteht ein Beleg im Belegjournal.');
      hinweisEl.textContent = hinweise.join(' ');
      hinweisEl.style.display = hinweise.length ? '' : 'none';
    }

    betragEl?.addEventListener('input', aktualisiere);
    datumEl?.addEventListener('change', aktualisiere);
    kontoEl?.addEventListener('change', aktualisiere);
    ausKontoEl?.addEventListener('change', aktualisiere);
    overlay.querySelectorAll('input[name="_zeRestModus"]').forEach(r =>
      r.addEventListener('change', aktualisiere));

    function schliessen(ergebnis) {
      if (dialogZustand === 'submitting') return;
      if (geschlossen) return;
      geschlossen = true;
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('keydown', onKeyDown);
      }
      overlay.remove();
      resolve(Boolean(ergebnis));
    }

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (dialogZustand === 'submitting') {
          e.preventDefault?.();
          return;
        }
        schliessen(false);
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('keydown', onKeyDown);
    }

    abbrechenBtn?.addEventListener('click', () => {
      if (dialogZustand === 'submitting') return;
      schliessen(false);
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        if (dialogZustand === 'submitting') return;
        schliessen(false);
      }
    });

    // K-3 & Schritt 8 (#419, 0183): App-Inline-Formulare für Fehlbuchung (Storno) und Erstattung (kein window.confirm).
    const aktionBox = $('_zeAktionBox');
    function leereAktionBox() {
      if (!aktionBox) return;
      aktionBox.hidden = true;
      aktionBox.innerHTML = '';
    }

    overlay.querySelectorAll('._zeStornoBtn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (dialogZustand !== 'idle' || !aktionBox) return;
        const zahlungId = btn.getAttribute('data-zahlung-id');
        if (!zahlungId) return;
        fehlerEl.style.display = 'none';
        aktionBox.hidden = false;
        aktionBox.innerHTML = `
          <div style="font-size:12px;font-weight:600;margin-bottom:4px;color:var(--danger,#dc2626);">Fehlbuchung stornieren</div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:8px;">
            Nur für irrtümlich gebuchte Zahlungen. Für echte Rückzahlungen an den Patienten bitte „Erstatten“ nutzen. Belegjournal und Rechnungsstatus werden atomar korrigiert.
          </div>
          <label style="display:block;margin-bottom:8px;">
            <div style="${label}">Grund (optional)</div>
            <input id="_zeStornoGrund" type="text" placeholder="z. B. Doppelbuchung, falsche Rechnung" style="${feld}">
          </label>
          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button type="button" id="_zeAktionCancel" class="btn-ghost" style="font-size:12px;">Abbrechen</button>
            <button type="button" id="_zeAktionConfirm" class="btn-danger" style="font-size:12px;">Fehlbuchung stornieren</button>
          </div>`;
        aktionBox.querySelector('#_zeAktionCancel')?.addEventListener('click', leereAktionBox);
        aktionBox.querySelector('#_zeAktionConfirm')?.addEventListener('click', async () => {
          if (dialogZustand !== 'idle') return;
          const grund = String(/** @type {HTMLInputElement | null} */ (aktionBox.querySelector('#_zeStornoGrund'))?.value || '').trim() || null;
          dialogZustand = 'submitting';
          overlay.dataset.submitting = 'true';
          const confirmBtn = /** @type {HTMLButtonElement | null} */ (aktionBox.querySelector('#_zeAktionConfirm'));
          if (confirmBtn) { confirmBtn.disabled = true; confirmBtn.textContent = '…'; }
          try {
            const jwt = await token();
            const res = await fetch(
              `${apiBasis}/billing/rechnungen/${encodeURIComponent(rechnungId)}/zahlungen/${encodeURIComponent(zahlungId)}/storno`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + jwt },
                body: JSON.stringify({ grund }),
              },
            );
            const daten = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(daten.error || `Storno fehlgeschlagen (${res.status})`);
            const beleg = daten.storno_beleg_nr ? ` · Storno-Beleg ${String(daten.storno_beleg_nr).padStart(6, '0')}` : '';
            showToast?.(`Fehlbuchung storniert${beleg} ✓`, 'success');
            dialogZustand = 'idle';
            delete overlay.dataset.submitting;
            schliessen(true);
          } catch (err) {
            dialogZustand = 'idle';
            delete overlay.dataset.submitting;
            if (confirmBtn) { confirmBtn.disabled = false; confirmBtn.textContent = 'Fehlbuchung stornieren'; }
            fehlerEl.textContent = /** @type {any} */ (err)?.message || 'Zahlung konnte nicht storniert werden.';
            fehlerEl.style.display = '';
          }
        });
      });
    });

    overlay.querySelectorAll('._zeErstattenBtn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (dialogZustand !== 'idle' || !aktionBox) return;
        const zahlungId = btn.getAttribute('data-zahlung-id');
        const maxEur = Number(btn.getAttribute('data-max') || 0);
        const origKonto = btn.getAttribute('data-konto') || '';
        if (!zahlungId || !(maxEur > 0)) return;
        fehlerEl.style.display = 'none';
        aktionBox.hidden = false;
        aktionBox.innerHTML = `
          <div style="font-size:12px;font-weight:600;margin-bottom:4px;">Erstattung buchen (Rückzahlung)</div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:8px;">
            Höchstens der noch nicht erstattete Zahlungsbetrag (${esc(eur(maxEur))}). Es entsteht ein negativer Beleg im Zahlungsjournal.
          </div>
          <div style="display:grid;gap:8px;">
            <label style="display:block;">
              <div style="${label}">Erstattungsbetrag (€)</div>
              <input id="_zeErstBetrag" type="number" min="0.01" max="${maxEur.toFixed(2)}" step="0.01" value="${maxEur.toFixed(2)}" style="${feld}">
            </label>
            <label style="display:block;">
              <div style="${label}">Erstattungsdatum</div>
              <input id="_zeErstDatum" type="date" value="${alsISODatum(new Date())}" style="${feld}">
            </label>
            <label style="display:block;">
              <div style="${label}">Erstattungskonto</div>
              <select id="_zeErstKonto" style="${feld}">${zahlungskontoOptionen}</select>
            </label>
            <label style="display:block;">
              <div style="${label}">Grund (Pflicht)</div>
              <input id="_zeErstGrund" type="text" placeholder="z. B. Überzahlung, Kulanz, Terminausfall" style="${feld}">
            </label>
          </div>
          <div id="_zeErstFehler" role="alert" hidden style="margin-top:8px;font-size:12px;color:var(--danger,#c0392b);"></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px;">
            <button type="button" id="_zeAktionCancel" class="btn-ghost" style="font-size:12px;">Abbrechen</button>
            <button type="button" id="_zeAktionConfirm" class="btn-primary" style="font-size:12px;">Erstattung buchen</button>
          </div>`;
        const erstKontoEl = /** @type {HTMLSelectElement | null} */ (aktionBox.querySelector('#_zeErstKonto'));
        if (erstKontoEl && origKonto && [...erstKontoEl.options].some(o => o.value === origKonto)) {
          erstKontoEl.value = origKonto;
        }
        // Abnahme 14.12.2026: Prüfmeldungen direkt am Erstattungsformular statt unten am Dialog.
        /** @param {string} text @param {string} feldId */
        const erstFehler = (text, feldId) => {
          const el = /** @type {HTMLElement | null} */ (aktionBox.querySelector('#_zeErstFehler'));
          if (el) { el.textContent = text; el.hidden = false; }
          /** @type {HTMLElement | null} */ (aktionBox.querySelector('#' + feldId))?.focus();
        };
        aktionBox.querySelector('#_zeAktionCancel')?.addEventListener('click', leereAktionBox);
        aktionBox.querySelector('#_zeAktionConfirm')?.addEventListener('click', async () => {
          if (dialogZustand !== 'idle') return;
          const betragWert = Number(/** @type {HTMLInputElement | null} */ (aktionBox.querySelector('#_zeErstBetrag'))?.value);
          const datumWert = String(/** @type {HTMLInputElement | null} */ (aktionBox.querySelector('#_zeErstDatum'))?.value || '').trim() || null;
          const kontoWert = String(erstKontoEl?.value || '');
          const grundWert = String(/** @type {HTMLInputElement | null} */ (aktionBox.querySelector('#_zeErstGrund'))?.value || '').trim();
          if (!Number.isFinite(betragWert) || cent(betragWert) <= 0) {
            erstFehler('Der Erstattungsbetrag muss über 0 € liegen.', '_zeErstBetrag');
            return;
          }
          if (cent(betragWert) > cent(maxEur)) {
            erstFehler(`Höchstens ${eur(maxEur)} erstattbar.`, '_zeErstBetrag');
            return;
          }
          if (!grundWert) {
            erstFehler('Bitte einen Grund für die Erstattung angeben.', '_zeErstGrund');
            return;
          }
          if (!kontoWert) {
            erstFehler('Bitte ein Erstattungskonto auswählen.', '_zeErstKonto');
            return;
          }
          /** @type {HTMLElement | null} */ (aktionBox.querySelector('#_zeErstFehler'))?.setAttribute('hidden', '');
          fehlerEl.style.display = 'none';
          dialogZustand = 'submitting';
          overlay.dataset.submitting = 'true';
          const confirmBtn = /** @type {HTMLButtonElement | null} */ (aktionBox.querySelector('#_zeAktionConfirm'));
          if (confirmBtn) { confirmBtn.disabled = true; confirmBtn.textContent = '…'; }
          try {
            const jwt = await token();
            const res = await fetch(
              `${apiBasis}/billing/rechnungen/${encodeURIComponent(rechnungId)}/zahlungen/${encodeURIComponent(zahlungId)}/erstatten`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + jwt },
                body: JSON.stringify({
                  betrag_eur: euro(cent(betragWert)),
                  erstattungsdatum: datumWert,
                  gegenkonto_code: kontoWert,
                  grund: grundWert,
                }),
              },
            );
            const daten = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(daten.error || `Erstattung fehlgeschlagen (${res.status})`);
            const beleg = daten.beleg_nr ? ` · Beleg ${String(daten.beleg_nr).padStart(6, '0')}` : '';
            showToast?.(`Erstattung gebucht${beleg} ✓`, 'success');
            dialogZustand = 'idle';
            delete overlay.dataset.submitting;
            schliessen(true);
          } catch (err) {
            dialogZustand = 'idle';
            delete overlay.dataset.submitting;
            if (confirmBtn) { confirmBtn.disabled = false; confirmBtn.textContent = 'Erstattung buchen'; }
            erstFehler(/** @type {any} */ (err)?.message || 'Erstattung konnte nicht gebucht werden.', '_zeErstBetrag');
          }
        });
      });
    });

    buchenBtn?.addEventListener('click', async () => {
      if (dialogZustand !== 'idle') return;
      if (rechnungId && istZahlungUnklar(rechnungId)) {
        wechsleZuUnbestaetigt(unbestaetigteRechnungen.get(rechnungId));
        return;
      }
      if (rechnungId && laufendeBuchungen.has(rechnungId)) {
        return;
      }

      // 1. Snapshot aller Eingaben VOR jeglichem await einfrieren
      const eingegangenRaw = betragEl?.value;
      const datumRaw = datumEl?.value || null;
      const gegenkontoRaw = kontoEl?.value;
      const restModusRaw = modus();
      const ausKontoRaw = ausKontoEl?.value || AUSBUCHUNGSKONTO_STANDARD;

      const plan = planeZahlung({
        rechnungsbetrag, bereitsGebucht,
        eingegangen: eingegangenRaw,
        restbetragModus: restModusRaw,
        gegenkontoCode: gegenkontoRaw,
        ausbuchungskontoCode: ausKontoRaw,
        hatRezeptbezug,
      });

      if (!plan.ok) {
        fehlerEl.textContent = plan.fehler;
        fehlerEl.style.display = '';
        buchenBtn.disabled = true;
        return;
      }

      const snapshot = Object.freeze({
        eingegangener_betrag: plan.buchungen[0].betrag_eur,
        zahlungsdatum: datumRaw,
        gegenkonto_code: gegenkontoRaw,
        restbetrag_modus: restModusRaw,
        ausbuchungskonto_code: ausKontoRaw,
      });

      // 2. In-flight Zustand aktivieren und Interaktionen sperren
      dialogZustand = 'submitting';
      overlay.dataset.submitting = 'true';
      if (rechnungId) laufendeBuchungen.add(rechnungId);
      setzeSteuerelementeGesperrt(true);
      buchenBtn.textContent = '…';
      fehlerEl.style.display = 'none';

      // 3. Token vor POST anfordern mit strikter 8s-Frist (späteres Auflösen darf niemals POST senden)
      let jwt;
      let tokenAbgelaufen = false;
      const tokenAbbruch = new AbortController();
      const tokenUhr = setTimeout(() => {
        tokenAbgelaufen = true;
        tokenAbbruch.abort();
      }, 8000);

      try {
        const tokenP = Promise.resolve().then(() => token({ signal: tokenAbbruch.signal }));
        const timeoutP = new Promise((_, reject) => {
          tokenAbbruch.signal.addEventListener('abort', () => {
            reject(new Error('Zeitüberschreitung beim Abrufen des Authentifizierungs-Tokens.'));
          });
        });

        jwt = await Promise.race([tokenP, timeoutP]);
        clearTimeout(tokenUhr);

        if (tokenAbgelaufen || !jwt) {
          throw new Error(tokenAbgelaufen
            ? 'Zeitüberschreitung beim Abrufen des Authentifizierungs-Tokens.'
            : 'Kein Sitzungstoken vorhanden.');
        }
      } catch (tokenFehler) {
        clearTimeout(tokenUhr);
        console.error('[zahlungseingang] Sitzung konnte vor der Buchung nicht bestätigt werden.');
        dialogZustand = 'idle';
        overlay.dataset.submitting = 'false';
        if (rechnungId) laufendeBuchungen.delete(rechnungId);
        setzeSteuerelementeGesperrt(false);
        buchenBtn.textContent = 'Buchen';
        fehlerEl.textContent = 'Sitzung konnte vor der Buchung nicht bestätigt werden. Bitte erneut anmelden.';
        fehlerEl.style.display = '';
        aktualisiere();
        return;
      }

      try {
        speicherePersistiertenLock(rechnungId, 'in_flight');
      } catch {
        wechsleZuUnbestaetigt('Buchung nicht gesendet: Zahlungssperre konnte nicht gespeichert werden. Bitte Browserspeicher prüfen.');
        return;
      }

      // 4. POST und vollständiges Parsen der Antwort unter EINEM Timeout (8s)
      const postAbbruch = new AbortController();
      const postUhr = setTimeout(() => postAbbruch.abort(), 8000);
      let res;
      let json;

      try {
        res = await fetch(`${apiBasis}/billing/rechnungen/${rechnungId}/zahlung`, {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + jwt, 'Content-Type': 'application/json' },
          body: JSON.stringify(snapshot),
          signal: postAbbruch.signal,
        });

        if (res.status >= 500) {
          console.error('[zahlungseingang] server error:', res.status);
          wechsleZuUnbestaetigt(UNGEWISSER_BUCHUNGS_HINWEIS);
          return;
        }

        if (!res.ok) {
          // Explizite 4xx-Ablehnung -> Korrektur möglich
          loeschePersistiertenLock(rechnungId);
          const errJson = await res.json().catch(() => ({}));
          dialogZustand = 'idle';
          overlay.dataset.submitting = 'false';
          if (rechnungId) laufendeBuchungen.delete(rechnungId);
          setzeSteuerelementeGesperrt(false);
          buchenBtn.textContent = 'Buchen';
          fehlerEl.textContent = errJson.error || `Fehler bei der Buchung (${res.status})`;
          fehlerEl.style.display = '';
          aktualisiere();
          return;
        }

        // 2xx-Antwort: Parsen MUSS vor dem Timeout-Clear erfolgen (hängender Body = unklar)
        json = await res.json();
      } catch (postOrParseError) {
        console.error('[zahlungseingang] post/parse error:', postOrParseError);
        wechsleZuUnbestaetigt(UNGEWISSER_BUCHUNGS_HINWEIS);
        return;
      } finally {
        clearTimeout(postUhr);
      }

      // 5. Validierung des exakten RPC-Rückgabe-Shapes aus rechnung_zahlung_buchen:
      // RETURN jsonb_build_object('zahlung_id', v_zahlung_id, 'ausbuchung_id', v_ausbuchung_id,
      //                          'beleg_nr', v_beleg_nr, 'payment_status', v_status, 'offen_eur', ...)
      const istGueltigerRpcPayload = json
        && typeof json === 'object'
        && typeof json.zahlung_id === 'string'
        && json.zahlung_id.length > 0
        && ['paid', 'partial'].includes(json.payment_status);

      if (!istGueltigerRpcPayload) {
        console.error('[zahlungseingang] ungültiger Rückgabe-Payload:', json);
        wechsleZuUnbestaetigt(UNGEWISSER_BUCHUNGS_HINWEIS);
        return;
      }

      // 6. Eindeutiger Erfolg
      loeschePersistiertenLock(rechnungId);
      if (rechnungId) {
        laufendeBuchungen.delete(rechnungId);
        unbestaetigteRechnungen.delete(rechnungId);
      }
      overlay.dataset.submitting = 'false';
      showToast(json?.beleg_nr
        ? `Zahlung gebucht ✓ · Beleg ${String(json.beleg_nr).padStart(6, '0')}`
        : 'Zahlung gebucht ✓');
      dialogZustand = 'success';
      schliessen(true);
    });

    if (rechnungId && istZahlungUnklar(rechnungId)) {
      wechsleZuUnbestaetigt(unbestaetigteRechnungen.get(rechnungId));
    } else if (!vollBezahlt) {
      // Voll bezahlt: Eingabefelder sind ausgeblendet, es gibt nichts zu prüfen.
      // Sonst stünde beim Öffnen „Betrag muss über 0 € liegen“ (Live-Test 19.12.2026).
      aktualisiere();
      if (typeof betragEl?.focus === 'function') betragEl.focus();
      if (typeof betragEl?.select === 'function') betragEl.select();
    }
  });
}
