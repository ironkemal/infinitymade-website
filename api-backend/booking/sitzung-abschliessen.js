import { istOhneDiagnostik, leseAnalyseStand, setzeAnalyse, warnungOhneAnalyse } from '../lib/ergo-analyse.js';
import { berlinHeute } from '../lib/berlin-tag.js';
import { intervalleAmTag, istErgoBlankoVerordnung, pruefeBlankoLeistungen, zaehleBeratungsTermine } from '../lib/ergo-blanko-behandlung.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPDATE_NOETIG_MELDUNG = 'Für Blanko-Leistungen ist zuerst das Datenbank-Update nötig.';
const MELDUNGEN = new Map([
  ['ANMELDUNG', 'Bitte erneut anmelden.'],
  ['TERMIN_FEHLT', 'Termin nicht gefunden oder keine Berechtigung.'],
  ['TERMIN_GEAENDERT', 'Der Termin wurde geändert. Bitte neu öffnen und prüfen.'],
  ['ZUKUNFT', 'Dieser Termin liegt in der Zukunft. Die Sitzung kann erst ab Terminbeginn abgeschlossen werden.'],
  ['STATUS', 'Termin oder Sitzung können aufgrund des aktuellen Status nicht abgeschlossen werden.'],
  ['GRUPPE', 'Bitte die Sitzung am Termin des jeweiligen Gruppenteilnehmers abschließen.'],
  ['PODO', 'Bitte diese Behandlung in der Podologie-Tagesdokumentation erfassen.'],
  ['FAHRT', 'Bitte zuerst „Fahrt starten“ und „Ich bin angekommen“ auswählen.'],
  ['KEINE_SITZUNG', 'Diesem Termin ist keine Sitzung zugeordnet. Bitte den Termin bearbeiten und eine offene Einheit der bestätigten Verordnung auswählen.'],
  ['VERORDNUNG_FEHLT', 'Die verknüpfte Verordnung konnte nicht geprüft werden.'],
  ['ENTWURF', 'Die verknüpfte Verordnung ist ein Entwurf. Bitte zuerst die Verordnung bestätigen.'],
  ['NOTIZ_NICHT_SPEICHERBAR', 'Ihr Text wurde nicht gespeichert, zum Beispiel weil das Recht ‚Notizen‘ fehlt. Bitte sichern Sie ihn oder wenden Sie sich an die Praxisleitung.'],
  ['LEISTUNGEN_FEST', 'Die Leistungen dieses Termins sind bereits festgeschrieben.'],
  ['LEISTUNGEN_BEREICH', 'Leistungsintervalle sind nur für ergotherapeutische Blankoverordnungen zulässig.'],
  ['LEISTUNGEN_MEHRDEUTIG', 'Leistungen können nur für genau eine offene Einheit am Termin gespeichert werden.'],
  ['LEISTUNGEN_UNGUELTIG', 'Die angegebenen Leistungen oder Zeitintervalle sind ungültig (30 bis 180 Minuten Therapiezeit, höchstens einmal Vor- und Nachbereitung).'],
  ['ABGERECHNET', 'Die Verordnung ist bereits abgerechnet.'],
  ['RECHNUNG', 'Zu dieser Verordnung gibt es bereits eine abgeschlossene Rechnung.'],
]);

/** Erkennt fehlende Spalte `leistungen` oder fehlenden 4. RPC-Parameter auf einer älteren Praxis-Box. @param {any} err */
const istAltBoxFehler = (err) => !!err && (
  ['42703', '42883', 'PGRST202', 'PGRST204'].includes(err.code)
  || (/leistungen/i.test(String(err.message || '')) && /does not exist|schema cache|Could not find/i.test(String(err.message || '')))
);

/**
 * Ein RPC schreibt Termin, Einheiten und Verordnungsfortschritt in derselben Transaktion.
 * @param {{ clientFuerToken: (token: string) => any }} deps
 * @returns {import('express').RequestHandler}
 */
export function createSitzungsabschluss({ clientFuerToken }) {
  return async (req, res) => {
    const id = req.params.id;
    const { startzeit, notiz, leistungen, analyse } = req.body || {};
    const erwarteterStart = typeof startzeit === 'string' ? Date.parse(startzeit) : NaN;
    if (!UUID.test(id) || !Number.isFinite(erwarteterStart) || (notiz != null && typeof notiz !== 'string') || (analyse !== undefined && typeof analyse !== 'boolean')) {
      return res.status(400).json({ error: 'Ungültige Angaben zum Sitzungsabschluss.' });
    }
    const { tenantId, userId } = req.auth || {};
    const authHeader = req.headers.authorization;
    const token = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!tenantId || !userId || !token) return res.status(401).json({ error: 'Bitte erneut anmelden.' });

    const mitLeistungen = leistungen !== undefined && leistungen !== null;
    if (mitLeistungen) {
      const formPruefung = pruefeBlankoLeistungen(leistungen);
      if (!formPruefung.ok) return res.status(formPruefung.status).json({ error: formPruefung.error });
    }

    try {
      const client = clientFuerToken(token);
      /** @type {any} */
      const rpcArgs = { p_booking_id: id, p_startzeit: startzeit, p_notiz: notiz || null };

      // Ohne Leistungen darf kein Termin einer Ergo-Blankoverordnung als erbracht gelten: Zeit, Ampel und Rechnung fehlten.
      if (!mitLeistungen && typeof client.from === 'function') {
        const { data: offene, error: oErr } = await client
          .from('prescription_sessions')
          .select('id, leistungen, prescriptions!inner(is_blanko, rezept_typ, therapie_bereich)')
          .eq('booking_id', id)
          .eq('status', 'planned');
        // Ältere Praxis-Box ohne Spalte: Dort lässt sich nichts eintragen, der Abschluss bleibt wie bisher.
        if (oErr && !istAltBoxFehler(oErr)) throw oErr;
        if ((offene || []).some((/** @type {any} */ s) => istErgoBlankoVerordnung(s.prescriptions))) {
          return res.status(422).json({ code: 'LEISTUNGEN_FEHLEN', error: 'Bitte bei dieser Blankoverordnung die erbrachten Leistungen und Minuten eintragen.' });
        }
      }

      if (mitLeistungen) {
        if (typeof client.from === 'function') {
          const { data: terminSitzungen, error: sErr } = await client
            .from('prescription_sessions')
            .select('id, prescription_id, status')
            .eq('booking_id', id)
            .neq('status', 'cancelled');
          if (sErr) {
            if (istAltBoxFehler(sErr)) return res.status(409).json({ code: 'UPDATE_NOETIG', error: UPDATE_NOETIG_MELDUNG });
            throw sErr;
          }
          const rxIds = [...new Set((terminSitzungen || []).map((/** @type {any} */ s) => s.prescription_id).filter(Boolean))];
          if (rxIds.length === 1) {
            const rxId = rxIds[0];
            const [{ data: rx, error: rxErr }, { data: erledigte, error: erlErr }] = await Promise.all([
              client.from('prescriptions')
                .select('id, therapie_bereich, is_blanko, rezept_typ, diagnosegruppe, heilmittel_items')
                .eq('id', rxId)
                .maybeSingle(),
              client.from('prescription_sessions')
                .select('id, booking_id, status, done_at, leistungen')
                .eq('prescription_id', rxId)
                .in('status', ['done', 'completed']),
            ]);
            if (rxErr || erlErr) {
              if (istAltBoxFehler(rxErr) || istAltBoxFehler(erlErr)) {
                return res.status(409).json({ code: 'UPDATE_NOETIG', error: UPDATE_NOETIG_MELDUNG });
              }
              throw rxErr || erlErr;
            }
            if (rx) {
              const bisherigeBeratungsTermine = zaehleBeratungsTermine(erledigte || [], rx.heilmittel_items, { ohneBookingId: id });
              const fachPruefung = pruefeBlankoLeistungen(leistungen, {
                heilmittelItems: rx.heilmittel_items,
                diagnosegruppe: rx.diagnosegruppe,
                bisherigeBeratungsTermine,
                intervalleAmSelbenTag: intervalleAmTag(erledigte || [], berlinHeute(new Date(erwarteterStart)), { ohneBookingId: id }),
              });
              if (!fachPruefung.ok) return res.status(fachPruefung.status).json({ error: fachPruefung.error });
            }
          }
        }
        rpcArgs.p_leistungen = leistungen;
      }

      // Ohne Angabe (älterer Browserstand) bleibt eine vorgemerkte Analyse, wie sie ist.
      const vorgemerkt = analyse === undefined ? {} : await setzeAnalyse(client, id, analyse);
      if (vorgemerkt.fehler) return res.status(vorgemerkt.fehler.status).json(vorgemerkt.fehler.body);

      const { data, error } = await client.rpc('sitzung_abschliessen', rpcArgs);
      if (error) {
        await vorgemerkt.zurueck?.().catch(() => {});
        if (mitLeistungen && istAltBoxFehler(error)) {
          return res.status(409).json({ code: 'UPDATE_NOETIG', error: UPDATE_NOETIG_MELDUNG });
        }
        if (['PT401', 'PT404', 'PT409'].includes(error.code) && MELDUNGEN.has(error.message)) {
          return res.status(Number(error.code.slice(2))).json({ error: MELDUNGEN.get(error.message) });
        }
        if (error.message === 'PRAXIS_NUR_LESEN' && error.code === 'P0001') {
          return res.status(403).json({ error: 'Die Praxis ist auf „Nur Lesen“ gestellt. Es wurde nichts gespeichert.' });
        }
        throw error;
      }
      if (!Array.isArray(data)) throw new Error('ABSCHLUSS_UNBESTAETIGT');
      const warnung = analyse === true ? await warnungOhneAnalyse(client, id) : null;
      return res.json({ prescriptionIds: data, ...(warnung ? { warnung } : {}) });
    } catch (error) {
      const err = /** @type {any} */ (error);
      console.warn('[sitzungsabschluss]', err?.code || err?.name || 'FEHLER');
      return res.status(503).json({ error: 'Der Sitzungsabschluss konnte nicht bestätigt werden. Bitte erneut versuchen.' });
    }
  };
}

/**
 * Darf das Abschlussfenster nach der Analyse fragen? Fehlt die Tabelle auf einer älteren Praxis-Box, fragt es nicht.
 * @param {{ clientFuerToken: (token: string) => any }} deps @returns {import('express').RequestHandler}
 */
export function createAnalyseStand({ clientFuerToken }) {
  return async (req, res) => {
    const id = String(req.params.id), token = String(req.headers.authorization || '').replace(/^Bearer /, '').trim();
    if (!UUID.test(id)) return res.status(400).json({ error: 'Ungültiger Termin.' });
    if (!req.auth?.tenantId || !token) return res.status(401).json({ error: 'Bitte erneut anmelden.' });
    try {
      const { moeglich, gesetzt, grund, hinweis, umfeld, position } = await leseAnalyseStand(clientFuerToken(token), id);
      return res.json({ moeglich, gesetzt, grund, hinweis, umfeld, position });
    } catch (error) {
      if (istOhneDiagnostik(error)) return res.json({ moeglich: false, gesetzt: false, grund: null, hinweis: null, position: null });
      console.warn('[analyse-stand]', /** @type {any} */ (error)?.code || 'FEHLER');
      return res.status(503).json({ error: 'Ob die Analyse abrechenbar ist, konnte nicht geprüft werden.' });
    }
  };
}

/** Ablehnungen der Rücknahme: [HTTP-Status, Text]. Schlüssel ist die Meldung der Datenbank oder der SQLSTATE. */
const RUECKNAHME_MELDUNGEN = new Map(/** @type {Array<[string, [number, string]]>} */ ([
  ['ANMELDUNG', [401, 'Bitte erneut anmelden.']],
  ['TERMIN_FEHLT', [404, 'Termin nicht gefunden oder keine Berechtigung.']],
  ['NUR_INHABER', [403, 'Nur eigene Termine am selben Tag lassen sich selbst zurücknehmen. Bitte die Praxisleitung fragen.']],
  ['TERMIN_GEAENDERT', [409, 'Der Termin wurde geändert. Bitte neu öffnen und prüfen.']],
  ['NICHT_ABGESCHLOSSEN', [409, 'Dieser Termin ist nicht mehr abgeschlossen. Bitte neu laden.']],
  ['PODO', [409, 'Podologische Behandlungen bitte in der Tagesdokumentation stornieren.']],
  ['GRUPPE', [409, 'Bitte den Abschluss am Termin des jeweiligen Gruppenteilnehmers zurücknehmen.']],
  ['GRUPPE_GANZ', [409, 'Dieser Termin gehört zu einer abgeschlossenen Gruppe. Bitte den Abschluss am Gruppentermin im Ganzen zurücknehmen.']],
  ['KEINE_SITZUNG', [409, 'Zu diesem Termin ist keine erbrachte Einheit gespeichert.']],
  ['VERORDNUNG_FEHLT', [409, 'Die verknüpfte Verordnung konnte nicht geprüft werden.']],
  ['GRUND', [400, 'Bitte einen Grund mit mindestens 3 Zeichen angeben.']],
  ['ABGERECHNET', [409, 'Die Verordnung ist bereits abgerechnet oder in Abrechnung. Der Abschluss lässt sich nicht mehr zurücknehmen.']],
  ['PHYSIO_CLAIMED_SESSION_FROZEN', [409, 'Die Verordnung ist bereits abgerechnet oder in Abrechnung. Der Abschluss lässt sich nicht mehr zurücknehmen.']],
  ['EXTERN', [409, 'Die Verordnung ist als extern abgerechnet markiert. Bitte zuerst die Markierung zurücknehmen.']],
  ['RECHNUNG', [409, 'Zu dieser Verordnung gibt es eine abgeschlossene Rechnung. Bitte zuerst die Rechnung stornieren.']],
  ['PRAXIS_NUR_LESEN', [403, 'Die Praxis ist auf „Nur Lesen“ gestellt. Es wurde nichts geändert.']],
  ['STANDORT_ARCHIVIERT', [409, 'Der Standort dieses Termins ist archiviert. Der Abschluss lässt sich nicht zurücknehmen.']],
  ['PHYSIO_SOURCE_OWNER_BUSY', [409, 'Gerade läuft ein anderer Vorgang. Bitte in einigen Sekunden erneut versuchen.']],
  ['PHYSIO_SOURCE_OWNER_CHANGED', [409, 'Gerade läuft ein anderer Vorgang. Bitte in einigen Sekunden erneut versuchen.']],
  ['23P01', [409, 'Die Zeit ist inzwischen mit einem anderen Termin belegt. Bitte zuerst den anderen Termin verschieben.']],
  ['40P01', [409, 'Gerade läuft ein anderer Vorgang. Bitte in einigen Sekunden erneut versuchen.']],
  ['55P03', [409, 'Gerade läuft ein anderer Vorgang. Bitte in einigen Sekunden erneut versuchen.']],
]));

/**
 * Gegenstück zum Abschluss (Ops #419, B-18): Rechte, Sperren und Schreiben liegen in `sitzung_zuruecknehmen` (0182).
 * `nurPruefen: true` liefert nur die Angaben für die Rückfrage und schreibt nichts.
 * @param {{ clientFuerToken: (token: string) => any }} deps
 * @returns {import('express').RequestHandler}
 */
export function createSitzungsruecknahme({ clientFuerToken }) {
  return async (req, res) => {
    const id = req.params.id;
    const { startzeit, grund, nurPruefen } = req.body || {};
    if (!UUID.test(id) || typeof startzeit !== 'string' || !Number.isFinite(Date.parse(startzeit))
        || (grund != null && typeof grund !== 'string') || (nurPruefen != null && typeof nurPruefen !== 'boolean')) {
      return res.status(400).json({ error: 'Ungültige Angaben zur Rücknahme.' });
    }
    const { tenantId, userId } = req.auth || {};
    const authHeader = req.headers.authorization;
    const token = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!tenantId || !userId || !token) return res.status(401).json({ error: 'Bitte erneut anmelden.' });

    try {
      const { data, error } = await clientFuerToken(token).rpc('sitzung_zuruecknehmen', {
        p_booking_id: id, p_startzeit: startzeit, p_grund: grund || null, p_nur_pruefen: nurPruefen === true,
      });
      if (error) {
        const bekannt = RUECKNAHME_MELDUNGEN.get(error.message) || RUECKNAHME_MELDUNGEN.get(error.code);
        if (bekannt) return res.status(bekannt[0]).json({ error: bekannt[1] });
        throw error;
      }
      if (!data || data.zurueckgenommen !== (nurPruefen !== true)) throw new Error('RUECKNAHME_UNBESTAETIGT');
      return res.json(data);
    } catch (error) {
      const err = /** @type {any} */ (error);
      console.warn('[sitzungsruecknahme]', err?.code || err?.name || 'FEHLER');
      return res.status(503).json({ error: 'Die Rücknahme konnte nicht bestätigt werden. Bitte den Termin neu öffnen und prüfen.' });
    }
  };
}

/** Ablehnungen von `gruppe_abschliessen` (0204 Abschnitt 5). */
const GRUPPE_MELDUNGEN = new Map([
  ...MELDUNGEN,
  ['TEILNEHMER_UNGUELTIG', 'Ungültige Teilnehmerangaben für den Gruppenabschluss.'],
  ['NOTIZ_GRUPPENTEXT', 'Alle Anwesenden haben denselben Verlaufstext. Bitte bei jeder Person die individuelle Wirkung ergänzen.'],
  ['KEINE_GRUPPE', 'Dieser Termin ist kein Gruppentermin.'],
  ['TEILNEHMER_GEAENDERT', 'Die Teilnehmerliste wurde geändert. Bitte neu öffnen und prüfen.'],
  ['GRUPPE_LEER', 'In dieser Gruppe sind keine aktiven Teilnehmenden gebucht.'],
  ['EINHEIT_VORHANDEN', 'Für diese Person ist bereits eine Verordnungseinheit verknüpft.'],
  ['GRUPPE_GEAENDERT', 'Die Teilnehmerzahl wurde bereits abweichend festgeschrieben. Bitte zuerst die ganze Gruppe zurücknehmen.'],
  ['ABGESCHLOSSEN', 'Ein Teilnehmender ist bereits abgeschlossen. Bitte neu öffnen.'],
  ['ABGERECHNET', 'Mindestens eine Verordnung ist bereits abgerechnet.'],
  ['EXTERN', 'Mindestens eine Verordnung ist als extern abgerechnet markiert.'],
  ['RECHNUNG', 'Zu mindestens einer Verordnung gibt es eine abgeschlossene Rechnung.'],
]);

/**
 * Schließt eine Gruppe in einer Transaktion über `gruppe_abschliessen` (0204) ab.
 * @param {{ clientFuerToken: (token: string) => any }} deps
 * @returns {import('express').RequestHandler}
 */
export function createGruppenabschluss({ clientFuerToken }) {
  return async (req, res) => {
    const id = req.params.id;
    const { startzeit, teilnehmer } = req.body || {};
    const erwarteterStart = typeof startzeit === 'string' ? Date.parse(startzeit) : NaN;
    if (!UUID.test(id) || !Number.isFinite(erwarteterStart) || !Array.isArray(teilnehmer)) {
      return res.status(400).json({ error: 'Ungültige Angaben zum Gruppenabschluss.' });
    }
    const { tenantId, userId } = req.auth || {};
    const authHeader = req.headers.authorization;
    const token = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!tenantId || !userId || !token) return res.status(401).json({ error: 'Bitte erneut anmelden.' });

    try {
      const { data, error } = await clientFuerToken(token).rpc('gruppe_abschliessen', {
        p_gruppe_id: id, p_startzeit: startzeit, p_teilnehmer: teilnehmer,
      });
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') {
          return res.status(503).json({ code: 'UPDATE_NOETIG', error: 'Für den Gruppenabschluss ist zuerst das Praxis-Update nötig.' });
        }
        if (['PT401', 'PT404', 'PT409'].includes(error.code) && GRUPPE_MELDUNGEN.has(error.message)) {
          return res.status(Number(error.code.slice(2))).json({
            code: error.message,
            error: GRUPPE_MELDUNGEN.get(error.message),
            ...(error.details ? { detail: error.details } : {}),
          });
        }
        if (error.message === 'PRAXIS_NUR_LESEN' && error.code === 'P0001') {
          return res.status(403).json({ error: 'Die Praxis ist auf „Nur Lesen“ gestellt. Es wurde nichts gespeichert.' });
        }
        throw error;
      }
      if (!data || typeof data.anwesend !== 'number') throw new Error('GRUPPENABSCHLUSS_UNBESTAETIGT');
      return res.json(data);
    } catch (error) {
      const err = /** @type {any} */ (error);
      console.warn('[gruppenabschluss]', err?.code || err?.name || 'FEHLER');
      return res.status(503).json({ error: 'Der Gruppenabschluss konnte nicht bestätigt werden. Bitte erneut versuchen.' });
    }
  };
}

/**
 * Nimmt den Abschluss einer ganzen Gruppe über `gruppe_zuruecknehmen` (0204) zurück.
 * @param {{ clientFuerToken: (token: string) => any }} deps
 * @returns {import('express').RequestHandler}
 */
export function createGruppenruecknahme({ clientFuerToken }) {
  return async (req, res) => {
    const id = req.params.id;
    const { startzeit, grund, nurPruefen } = req.body || {};
    if (!UUID.test(id) || typeof startzeit !== 'string' || !Number.isFinite(Date.parse(startzeit))
        || (grund != null && typeof grund !== 'string') || (nurPruefen != null && typeof nurPruefen !== 'boolean')) {
      return res.status(400).json({ error: 'Ungültige Angaben zur Gruppenrücknahme.' });
    }
    const { tenantId, userId } = req.auth || {};
    const authHeader = req.headers.authorization;
    const token = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!tenantId || !userId || !token) return res.status(401).json({ error: 'Bitte erneut anmelden.' });

    try {
      const { data, error } = await clientFuerToken(token).rpc('gruppe_zuruecknehmen', {
        p_gruppe_id: id, p_startzeit: startzeit, p_grund: grund || null, p_nur_pruefen: nurPruefen === true,
      });
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') {
          return res.status(503).json({ code: 'UPDATE_NOETIG', error: 'Für die Gruppenrücknahme ist zuerst das Praxis-Update nötig.' });
        }
        if (error.message === 'KEINE_GRUPPE') return res.status(409).json({ error: 'Dieser Termin ist kein Gruppentermin.' });
        const bekannt = RUECKNAHME_MELDUNGEN.get(error.message) || RUECKNAHME_MELDUNGEN.get(error.code);
        if (bekannt) return res.status(bekannt[0]).json({ error: bekannt[1] });
        throw error;
      }
      if (!data || data.zurueckgenommen !== (nurPruefen !== true)) throw new Error('GRUPPENRUECKNAHME_UNBESTAETIGT');
      return res.json(data);
    } catch (error) {
      const err = /** @type {any} */ (error);
      console.warn('[gruppenruecknahme]', err?.code || err?.name || 'FEHLER');
      return res.status(503).json({ error: 'Die Gruppenrücknahme konnte nicht bestätigt werden. Bitte den Termin neu öffnen und prüfen.' });
    }
  };
}
