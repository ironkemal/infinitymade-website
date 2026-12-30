// Abrechnungsstatus einer podologischen Verordnung.
//
// PATCH /api/billing/verordnung/:id/abrechnungsstatus
// GET   /api/billing/verordnung/abrechnungsstatus/uebersicht
//
// Seit 04.09.2026 EIN Verordnungstopf (`prescriptions`, `therapie_bereich =
// 'podo'`); die Spalte heisst dort `abrechnung_status`. Diese Datei spricht
// weiterhin die podologische Sprache (aktiv/abrechenbar/…) — uebersetzt wird
// nur am Rand (statusAusAbrechnungStatus / abrechnungStatusAusStatus aus
// ../utils/einreichbar.js).
//
// Warum eigene Datei: der Status ist kein Etikett, sondern ein Tor. Frueher
// setzte die Oberflaeche `verordnungen.status` direkt per Supabase-Update —
// damit konnte jeder Wert auf jeden anderen springen: eine eingereichte
// Verordnung liess sich zurueck auf 'aktiv' setzen und ein zweites Mal
// abrechnen, eine Absetzung liess sich ohne Grund und ohne Betrag setzen.
// Der Uebergang gehoert deshalb hinter eine Regel, nicht hinter ein <select>.
//
// Zustaende (siehe Migration verordnungen_abrechnungsstatus_absetzung):
//   aktiv          in Behandlung
//   abrechenbar    bereit zur Abrechnung
//   abgerechnet    in einer DTA-Datei eingereicht  ← nur maschinell
//   teilabsetzung  Kasse hat gekuerzt gezahlt      ← braucht Betrag + Grund
//   abgesetzt      Kasse hat den Beleg abgesetzt   ← braucht Grund
//   storniert      von der Praxis zurueckgezogen
//   archiviert     abgeschlossen, aus der Arbeitsliste raus

import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { KONTO_ZUGANG_FELDER, leseBearerToken, pruefeKontoZugang } from '../../lib/konto-zugang.js';
// Seit 04.09.2026 EIN Verordnungstopf: `prescriptions.abrechnung_status`
// statt `verordnungen.status`. Diese Datei spricht weiter podologisch
// (UEBERGAENGE unten bleibt unangetastet) — uebersetzt wird nur am Rand.
import { statusAusAbrechnungStatus, abrechnungStatusAusStatus } from '../utils/einreichbar.js';
import { offeneJeVerordnung, pruefeBestaetigung, offeneEinheitenAntwort, protokollZeilen } from '../utils/offene-einheiten.js';
import { fehlendeArztangaben } from '../utils/arztangaben.js';
import { leitsymptomatikAlsBitmaske } from '../dta/leitsymptomatik.js';
import { abrechenbareBehandlungstage } from '../utils/behandlungstage.js';
import { pruefePodologieEmpfangsnachweise } from '../utils/podo-empfangsnachweis.js';
import { hatAbrechnungsRecht } from '../../lib/modulrecht.js';
import { hatGesetzlicheZuzahlung } from '../../lib/rezept-felder.js';
import { logAccess } from '../../_lib/access-log.js';
import { VKZ01_GRUND_FEHLT, absetzungOhneBeleg, centAus, erledigeAeltereBelege, pruefeVolleAbsetzung, rueckfrageGeratenerBetrag, sperreSchonNeuEingereicht, vkz01Grund } from '../utils/absetzung-sperre.js';

const router = express.Router();
/** @type {import('@supabase/supabase-js').SupabaseClient<any>} */
const supabase = createClient(
  /** @type {string} */ (process.env.SUPABASE_URL),
  /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
  { auth: { persistSession: false } }
);

/**
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
async function resolveAuth(req, res) {
  const token = leseBearerToken(req);
  if (!token) { res.status(401).json({ error: 'Missing bearer token' }); return null; }

  const { data: u, error: uErr } = await supabase.auth.getUser(token);
  if (uErr || !u?.user) { res.status(401).json({ error: 'Invalid token' }); return null; }

  const { data: profile, error: pErr } = await supabase
    .from('profiles').select(KONTO_ZUGANG_FELDER).eq('id', u.user.id).maybeSingle();
  if (pErr || !profile) { res.status(403).json({ error: 'Profile not found' }); return null; }

  const zugang = pruefeKontoZugang(profile, u.user.id);
  if (!zugang.ok) { res.status(zugang.status).json({ error: zugang.error }); return null; }

  return { user: u.user, profile, tenantId: zugang.tenantId, token };
}

/**
 * Praxen, für die ein Mitarbeiter das Recht 'abrechnung' haben kann: die der Verordnung, sonst seine eigenen Zuordnungen beim Inhaber
 * (prescriptions.business_id darf leer sein). Fehler → leere Liste → Ablehnung (fail closed).
 * @param {any} db
 * @param {{ userId: string, ownerId: string, businessId?: string | null }} p
 * @returns {Promise<string[]>}
 */
export async function praxenFuerPruefung(db, { userId, ownerId, businessId }) {
  if (businessId) return [businessId];
  try {
    const { data: zuo } = await db.from('employee_business_assignments').select('business_id').eq('employee_id', userId);
    const ids = (zuo || []).map((/** @type {any} */ z) => z.business_id).filter(Boolean);
    if (!ids.length) return [];
    const { data: eigene } = await db.from('businesses').select('id').eq('owner_id', ownerId).in('id', ids);
    return (eigene || []).map((/** @type {any} */ b) => b.id);
  } catch { return []; }
}

// Erlaubte Uebergaenge. Was hier nicht steht, geht nicht.
//
// 'abgerechnet' taucht als Ziel nirgends auf: diesen Zustand vergibt
// ausschliesslich /abrechnung/create-podologie beim Erzeugen der DTA-Datei.
// Von Hand gesetzt hiesse er "ich glaube, das ist eingereicht" — und die
// Verordnung faellt aus der Abrechnungsliste, ohne dass je eine Datei existiert
// hat. Das ist der stille Einnahmeverlust, den wir schon einmal hatten.
/** @type {Record<string, string[]>} */
const UEBERGAENGE = {
  aktiv:         ['abrechenbar', 'storniert', 'archiviert'],
  abrechenbar:   ['aktiv', 'storniert', 'archiviert'],
  abgerechnet:   ['teilabsetzung', 'abgesetzt', 'storniert'],
  teilabsetzung: ['abgesetzt', 'storniert', 'archiviert'],
  abgesetzt:     ['aktiv', 'teilabsetzung', 'storniert', 'archiviert'],
  storniert:     ['archiviert'],
  archiviert:    [],
};

/** @type {Record<string, string>} */
const LABEL = {
  aktiv:         'In Behandlung',
  abrechenbar:   'Bereit zur Abrechnung',
  abgerechnet:   'Abgerechnet',
  teilabsetzung: 'Teilabsetzung',
  abgesetzt:     'Absetzung',
  storniert:     'Storniert',
  archiviert:    'Archiviert',
};

/**
 * Diagnosegruppen, bei denen der behandelte Zehennagel Pflichtangabe ist.
 * Spiegel von `POD_NAGEL_DGS` in `module/verordnung-podo.js`.
 */
const NAGEL_PFLICHT_DGS = ['UI1', 'UI2'];

/**
 * „UI1-a" → „UI1", „UI 1" → „UI1", „DF-c" → „DF". Spiegel von `dgWurzel()`
 * in `module/verordnung-regeln.js` — Backend kann das Frontend-Modul nicht
 * importieren (getrennte Laufzeiten), deshalb eigene Kopie. Muss den
 * Whitespace-Strip mittragen: „UI 1" ist das Format, wie es auf Muster 13
 * gedruckt steht (`module/verordnung-pruefung.test.js` deckt genau das ab).
 * @param {unknown} roh
 */
function dgStamm(roh) {
  const v = String(roh || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!v) return '';
  return v.startsWith('DF') ? 'DF' : v.split('-')[0];
}

/**
 * Was auf dem Weg zur Kasse nicht fehlen darf.
 *
 * Nagel: Der Podologie-Vertrag Anlage 3 o2) nennt die Lokalisation
 * „Pflichtangabe"; § 3b Satz 5 verlangt sie einmalig auf der Rückseite jeder
 * Verordnung. Ohne sie läuft ausserdem die Serien-Sperre der Erstbefundung
 * still ins Leere — `darfErstbefundungNagel()` gibt dann `nagel_unbekannt`
 * zurück und sperrt bewusst nicht, weil eine ratende Sperre eine zu Recht
 * erbrachte Leistung kosten würde. Der Riegel gehört deshalb hierher, wo der
 * Mensch ohnehin gerade hinschaut.
 *
 * @param {any} v
 * @returns {string[]} leer = darf freigegeben werden
 */
export function fehlendeVerordnungsangaben(v) {
  // Reform S3.7: Arzt-Nr. + Unterschrift/Stempel — harte Sperre, kein Override.
  const fehlt = fehlendeArztangaben(v);
  if (NAGEL_PFLICHT_DGS.includes(dgStamm(v.diagnosegruppe)) && !String(v.nagel || '').trim()) {
    fehlt.push('Bei UI 1 / UI 2 fehlt der behandelte Zehennagel (§ 3b Satz 5, Anlage 3 o2)');
  }
  // Leitsymptomatik (gkv-302 30.09.2026): „0000" ohne Freitext weist die Annahme-
  // stelle als ganze Datei ab (TA V21 Kap. 5.5.3.3, S. 71). Der Preflight fing das
  // erst beim DTA-Bau ab (V:01006/V:01011) — hier schon beim Freigeben. UI1/UI2
  // ausgenommen: dort folgt a/b aus der Diagnosegruppe (Anlage 3 l).
  if (!NAGEL_PFLICHT_DGS.includes(dgStamm(v.diagnosegruppe))) {
    const maske = leitsymptomatikAlsBitmaske(v.leitsymptomatik, {
      diagnosegruppe: dgStamm(v.diagnosegruppe),
      patientenText: v.pat_leitsymptomatik,
    });
    if (maske === '0000' && !String(v.pat_leitsymptomatik || '').trim()) {
      fehlt.push('Leitsymptomatik fehlt — weder a/b/c angekreuzt noch patientenindividueller Text. '
        + 'Im Einvernehmen mit der Ärztin/dem Arzt nachtragen (ohne neue Unterschrift zulässig).');
    }
  }
  return fehlt;
}

// Nach der Einreichung ist Geld unterwegs. Wer hier storniert, hat eine
// Mitteilungspflicht gegenueber der Kasse (schriftlich oder telefonisch),
// wenn bereits zuviel gezahlt wurde. Die Oberflaeche muss das bestaetigen,
// sonst laeuft der Storno nicht durch.
const STORNO_NACH_EINREICHUNG = ['abgerechnet', 'teilabsetzung', 'abgesetzt'];

router.patch('/verordnung/:id/abrechnungsstatus', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { tenantId } = auth;

    const ziel = String(req.body?.status || '').trim();
    const grund = (req.body?.grund || '').trim();
    const betragRaw = req.body?.betrag;
    const meldepflichtBestaetigt = req.body?.meldepflichtBestaetigt === true;

    if (!Object.prototype.hasOwnProperty.call(UEBERGAENGE, ziel)) {
      return res.status(400).json({ error: `Unbekannter Status „${ziel}".` });
    }
    if (ziel === 'abgerechnet') {
      return res.status(422).json({
        error: '„Abgerechnet" wird nicht von Hand gesetzt. Dieser Status entsteht beim Erzeugen der §302-Datei.',
      });
    }

    const { data: vRoh, error: vErr } = await supabase
      .from('prescriptions')
      .select('id, owner_id, business_id, status, abrechnung_status, patient_name, abrechnung_id, belegnummer, ausstellungsdatum, absetzung_betrag, absetzung_grund, absetzung_am, abrechnung_status_manuell_am, abrechnung_status_manuell_von, extern_abgerechnet_am, rezeptart, therapie_bereich, diagnosegruppe, nagel, anzahl_einheiten, doctor_lanr, unterschrift_vorhanden, leitsymptomatik, pat_leitsymptomatik')
      .eq('id', req.params.id)
      .maybeSingle();
    if (vErr) return res.status(500).json({ error: vErr.message });
    if (!vRoh) return res.status(404).json({ error: 'Verordnung nicht gefunden' });
    if (vRoh.owner_id !== tenantId) return res.status(403).json({ error: 'Kein Zugriff' });
    // guvenlik S-65: Der Abrechnungsstatus (auch Storno/Absetzung/Archiv) ist Geldsache — Inhaber oder Mitarbeiter mit dem Recht 'abrechnung'.
    // Das Backend liest mit service_role an RLS vorbei, deshalb hier prüfen (wie Rechnungen, Migration 0121).
    const praxen = auth.profile.role === 'employee'
      ? await praxenFuerPruefung(supabase, { userId: auth.user.id, ownerId: tenantId, businessId: vRoh.business_id })
      : [];
    if (!(await hatAbrechnungsRecht({ auth: { userId: auth.user.id, role: auth.profile.role }, ownerId: tenantId, businessIds: praxen, token: auth.token }))) {
      return res.status(403).json({ error: 'Für Änderungen am Abrechnungsstatus fehlt die Berechtigung „Abrechnung“. Bitte die Praxisinhaberin oder den Praxisinhaber fragen.', code: 'KEINE_BERECHTIGUNG' });
    }
    // Dieser Statuswechsel ist podologisch — eine physiotherapeutische Zeile
    // liefe hier durch UEBERGAENGE-Regeln, die für sie nie gedacht waren.
    if (vRoh.therapie_bereich !== 'podo') {
      return res.status(400).json({ error: 'Diese Verordnung ist keine podologische Verordnung.' });
    }
    if (vRoh.extern_abgerechnet_am) {
      return res.status(409).json({ code: 'VERORDNUNG_EXTERN_ABGERECHNET', error: 'Diese Verordnung ist als extern abgerechnet markiert. Bitte zuerst die Markierung zurücknehmen.' });
    }
    if (ziel === 'abrechenbar' && vRoh.status === 'parsed') {
      return res.status(409).json({ code: 'VERORDNUNG_ENTWURF', error: 'Entwurf kann nicht freigegeben werden. Bitte Verordnung ergänzen, erneut prüfen und speichern.' });
    }
    const v = { ...vRoh, status: statusAusAbrechnungStatus(vRoh.abrechnung_status) };

    const jetzt = v.status || 'aktiv';
    if (jetzt === ziel) return res.json({ ok: true, status: ziel, unveraendert: true });

    const erlaubt = UEBERGAENGE[jetzt] || [];
    if (!erlaubt.includes(ziel)) {
      return res.status(409).json({
        error: `„${LABEL[jetzt] || jetzt}" kann nicht auf „${LABEL[ziel]}" gesetzt werden.`,
        erlaubt: erlaubt.map(s => ({ status: s, label: LABEL[s] })),
      });
    }

    // Pflichtangaben, die erst hier zählen dürfen.
    //
    // Warum nicht als CHECK in der Datenbank: das würde den Scan-Weg schon
    // beim Anlegen abweisen — dieselbe Falle wie beim Unterschriftsfeld. Eine
    // frisch eingescannte Verordnung darf unvollständig sein; sie darf nur
    // nicht in dieser Verfassung zur Kasse gehen.
    //
    // Warum nicht in `module/verordnung-pruefung.js`: der Motor dort ist
    // ausdrücklich beratend („speichert nicht, blockiert nicht"). Ein Riegel,
    // der nur im Browser sitzt, ist kein Riegel.
    if (ziel === 'abrechenbar') {
      const fehlt = fehlendeVerordnungsangaben(v);
      if (fehlt.length) {
        return res.status(422).json({
          error: `Diese Verordnung kann noch nicht freigegeben werden: ${fehlt.join(' · ')}`,
          fehlend: fehlt,
        });
      }
    }

    // `status` in podologischer Sprache — geschrieben wird unten in
    // `abrechnung_status` uebersetzt. Alle Feldnamen darunter (absetzung_*,
    // storno_*, abrechnung_id) heissen in `prescriptions` genauso.
    /** @type {Record<string, any>} */
    const patch = { status: ziel };
    /** @type {any[]} */
    let offenBestaetigt = [];   // Reform S2.3

    // ── bereit zur Abrechnung ────────────────────────────────────────────
    // Ohne dokumentierte Behandlung entsteht in der DTA-Datei ein Beleg ohne
    // eine einzige Position. Die Kasse setzt ihn ab, und die Absetzung kostet
    // mehr Zeit als die Sperre hier.
    if (ziel === 'abrechenbar') {
      const { data: behRows, error: behErr } = await supabase
        .from('podologie_behandlungen')
        .select('id, behandlungsdatum, hpnr_codes, storniert_am')
        // Eine stornierte Behandlung ist keine dokumentierte Behandlung
        // (Migration 0026) — sonst gaelte eine Verordnung als abrechenbar,
        // deren einzige Behandlung zurueckgenommen wurde.
        .is('storniert_am', null)
        .eq('verordnung_id', v.id)
        .eq('owner_id', tenantId);
      if (behErr) return res.status(500).json({ error: behErr.message });
      // Bis 30.09.2026 zählte jede nicht stornierte Zeile — auch ein Tag nur mit
      // Befund (78030) oder Zuschlag (78620). Jetzt: abrechenbare Behandlungstage
      // (78010/78020/78610, gleicher Tag einmal; gkv-302 30.09.2026), dieselbe
      // Regel wie abrechenbareBehandlungstage() im Frontend.
      const count = abrechenbareBehandlungstage(behRows || []);
      // Reform S2.3: offene Einheiten -> Bereit beendet die Verordnung; nur mit
      // ausdrücklicher Bestätigung (428), sonst kein Statuswechsel.
      if (count) {
        const offeneEine = offeneJeVerordnung([v], Array.from({ length: count }, () => ({ verordnung_id: v.id })));
        const pruef = pruefeBestaetigung(offeneEine, req.body?.offeneEinheitenBestaetigt === true ? true : undefined);
        if (pruef.fehlt.length) {
          const a428 = offeneEinheitenAntwort(pruef.fehlt);
          return res.status(a428.status).json(a428.body);
        }
        offenBestaetigt = pruef.bestaetigt;
      }
      if (!count) {
        return res.status(422).json({
          error: 'Noch keine abrechenbare Behandlung dokumentiert (78010, 78020 oder 78610) — '
            + 'ein Tag nur mit Befund oder Zuschlag reicht nicht.',
        });
      }
      if (!hatGesetzlicheZuzahlung(v)) {
        return res.status(422).json({
          error: `Rezeptart „${v.rezeptart}" wird nicht über §302 abgerechnet. Diese Verordnung läuft über die Privatrechnung.`,
        });
      }

      // M1.9: Vor Bereitstellung prüfen, ob alle 78040-Empfangsnachweise vorliegen und bestätigt sind
      const nachweisGate = await pruefePodologieEmpfangsnachweise({
        supabase: /** @type {any} */ (supabase),
        tenantId,
        verordnungId: v.id,
        behandlungen: behRows || [],
      });
      if (!nachweisGate.ok) {
        return res.status(nachweisGate.status ?? 422).json({
          error: nachweisGate.error,
          fehlendeBehandlungIds: nachweisGate.fehlendeBehandlungIds,
        });
      }
    }

    // Der eingereichte Beleg dazu: an ihm stehen Kassenanteil und Absetzungsbetrag (SK0, 23.12.2026).
    const wiederOeffnen = ziel === 'aktiv' && jetzt === 'abgesetzt';
    /** @type {any} */
    let zeile = null;
    if ((ziel === 'teilabsetzung' || ziel === 'abgesetzt' || wiederOeffnen) && v.abrechnung_id) {
      const { data, error: zeileErr } = await supabase
        .from('abrechnung_zeile')
        .select('id, abrechnung_id, status, belegnummer, patient_name, netto_eur, absetzung_eur, herkunft')
        .eq('abrechnung_id', v.abrechnung_id).eq('prescription_id', v.id).eq('owner_id', tenantId)
        .maybeSingle();
      if (zeileErr) return res.status(500).json({ error: zeileErr.message });
      zeile = data;
    }

    // ── Absetzung / Teilabsetzung ────────────────────────────────────────
    if (ziel === 'teilabsetzung' || ziel === 'abgesetzt') {
      if (!grund) {
        return res.status(422).json({
          error: 'Absetzungsgrund fehlt. Ohne Grund ist später nicht nachvollziehbar, warum die Kasse gekürzt hat.',
        });
      }
      patch.absetzung_grund = grund.slice(0, 2000);
      patch.absetzung_am = req.body?.datum || new Date().toISOString().slice(0, 10);

      const cent = centAus(betragRaw);
      if (ziel === 'teilabsetzung' && !cent) {
        return res.status(422).json({
          error: 'Gekürzter Betrag fehlt. Eine Teilabsetzung ohne Betrag lässt sich der Kasse gegenüber nicht nachfordern.',
        });
      }
      // „Abgesetzt" geht ohne Betrag, aber nur sichtbar ohne: nichts eintragen, was niemand gelesen hat.
      if (cent === null && ![undefined, null, ''].includes(betragRaw)) {
        return res.status(422).json({ error: 'Bitte einen Betrag in Euro und Cent eintragen (höchstens zwei Nachkommastellen).' });
      }
      const nettoCent = centAus(zeile?.netto_eur);
      if (cent && nettoCent !== null && cent > nettoCent && zeile.herkunft !== 'rekonstruiert') {
        return res.status(422).json({ error: `Der Betrag ist höher als der Kassenanteil des Belegs (${zeile.netto_eur} €). Bitte mit dem Absetzungsschreiben vergleichen.` });
      }
      // Der alte Teilbetrag darf nicht als Betrag der ganzen Absetzung stehen bleiben.
      if (!cent && jetzt === 'teilabsetzung') {
        return res.status(422).json({
          code: 'ABSETZUNG_BETRAG_FEHLT',
          error: 'Bitte den Betrag eintragen. Bisher ist nur ein Teil als abgesetzt vermerkt. Wurde nichts bezahlt, ist es der volle Kassenanteil dieses Belegs.',
        });
      }
      if (cent) patch.absetzung_betrag = cent / 100;
    }

    // ── Storno ───────────────────────────────────────────────────────────
    if (ziel === 'storniert') {
      if (!grund) {
        return res.status(422).json({ error: 'Stornogrund fehlt.' });
      }
      if (STORNO_NACH_EINREICHUNG.includes(jetzt) && !meldepflichtBestaetigt) {
        return res.status(428).json({
          error: 'Diese Verordnung wurde bereits bei der Kasse eingereicht.',
          hinweis:
            'Wenn dadurch zu viel gezahlt wurde, muss die Krankenkasse informiert werden ' +
            '(schriftlich oder telefonisch). Der Storno wird erst nach Bestätigung gebucht.',
          bestaetigungErforderlich: true,
        });
      }
      patch.storno_grund = grund.slice(0, 2000);
      patch.storno_am = new Date().toISOString().slice(0, 10);
    }

    // ── Wiedereröffnen nach Absetzung ────────────────────────────────────
    // Der alte Absetzungsgrund bleibt stehen, solange er nicht bearbeitet
    // wurde — er ist die Arbeitsanweisung für die Korrektur. Erst mit der
    // erneuten Einreichung wird er hinfällig.
    //
    // Danach folgt eine neue Erstrechnung (VKZ 01) über ALLE Termine. Das geht nur, wenn die Kasse nichts bezahlt hat und
    // einer der zwei Gründe vorliegt, sonst ist es die Korrekturrechnung (VKZ 04) an der Abrechnung (SK0).
    if (wiederOeffnen) {
      const paare = [{ rx: v, zeile }];
      const sperre = !zeile ? absetzungOhneBeleg(v)
        : pruefeVolleAbsetzung(zeile) || await sperreSchonNeuEingereicht(supabase, { ownerId: tenantId, paare });
      if (sperre) return res.status(sperre.status).json(sperre);
      if (!vkz01Grund(grund)) return res.status(422).json(VKZ01_GRUND_FEHLT);
      const rueckfrage = rueckfrageGeratenerBetrag(paare, req.body?.betragBestaetigt);
      if (rueckfrage) return res.status(rueckfrage.status).json(rueckfrage);
      const offen = await erledigeAeltereBelege(supabase, { ownerId: tenantId, rx: v, zeile });
      if (offen) return res.status(offen.status).json(offen);
      patch.abrechnung_id = null;
      // Die Belegnummer hält die Verordnung unlöschbar, sobald `abrechnung_id` leer ist. Altbestand trägt sie nur am Beleg.
      patch.belegnummer = v.belegnummer ?? zeile.belegnummer;
    }
    // CHECK prescriptions_absetzung_betrag_check: der Betrag ist nur bei Absetzung erlaubt. Die Geschichte steht im Beleg.
    if (['teilabsetzung', 'abgesetzt'].includes(jetzt) && !['teilabsetzung', 'abgesetzt'].includes(ziel)) patch.absetzung_betrag = null;

    // `status` → `abrechnung_status` uebersetzen, den Rest unveraendert
    // durchreichen (absetzung_*, storno_*, abrechnung_id — gleiche Namen).
    const { status: statusZiel, ...restPatch } = patch;
    // Ops #310: JEDER Wechsel ueber diese Route ist eine Handentscheidung —
    // der Stempel haelt fest, dass ab hier ein Mensch entschieden hat. Die
    // automatische "bereit"-Markierung (podologie-abrechnung.js,
    // sitzungsfortschritt.js) fragt danach, bevor sie erneut hochsetzt, und
    // ueberschreibt eine einmal getroffene Entscheidung nie wieder still.
    const dbPatch = {
      ...restPatch,
      abrechnung_status: abrechnungStatusAusStatus(statusZiel),
      abrechnung_status_manuell_am: new Date().toISOString(),
      abrechnung_status_manuell_von: auth.user.id,
    };

    let schreiben = supabase
      .from('prescriptions').update(dbPatch)
      .eq('id', v.id).eq('owner_id', tenantId).eq('therapie_bereich', 'podo');
    // Nur wenn sie noch abgesetzt am selben Beleg steht: eine gleichzeitige Korrektur gewinnt sonst doppelt (SK0).
    if (wiederOeffnen) schreiben = schreiben.eq('abrechnung_status', vRoh.abrechnung_status).eq('abrechnung_id', zeile.abrechnung_id);
    const { data: geschrieben, error: upErr } = await schreiben.select('id');
    if (upErr) return res.status(500).json({ error: upErr.message });
    if (wiederOeffnen && !geschrieben?.length) {
      return res.status(409).json({ code: 'BELEG_SCHON_NEU_EINGEREICHT', error: 'Diese Verordnung ist nicht mehr abgesetzt. Bitte die Ansicht neu laden.' });
    }

    // F7: Absetzung / Teilabsetzung auch auf `abrechnung_zeile` synchronisieren,
    // damit die Korrekturrechnung (VKZ 04) die Zeile direkt als abgesetzt/teilabgesetzt erkennt.
    if ((ziel === 'teilabsetzung' || ziel === 'abgesetzt') && zeile) {
      const { error: zErr } = await supabase
        .from('abrechnung_zeile')
        .update({
          status: ziel === 'teilabsetzung' ? 'teilabgesetzt' : 'abgesetzt',
          // Ohne Angabe bleibt der bisherige Stand (0 = unbekannt). Bis 23.12.2026 stand hier still der volle Kassenanteil.
          ...(patch.absetzung_betrag ? { absetzung_eur: patch.absetzung_betrag } : {}),
          absetzung_grund: patch.absetzung_grund,
          absetzung_am: patch.absetzung_am,
        })
        .eq('id', zeile.id).eq('owner_id', tenantId);
      if (zErr) {
        // Verordnung und Beleg dürfen nicht auseinanderlaufen: zurück auf den alten Stand, Fehler zeigen (SK0).
        console.error('[verordnung/abrechnungsstatus] abrechnung_zeile Sync fehlgeschlagen:', zErr.message);
        const { error: rbErr } = await supabase.from('prescriptions')
          .update(Object.fromEntries(Object.keys(dbPatch).map(k => [k, /** @type {any} */ (vRoh)[k] ?? null])))
          .eq('id', v.id).eq('owner_id', tenantId).eq('therapie_bereich', 'podo');
        if (rbErr) console.error('[verordnung/abrechnungsstatus] Ruecknahme fehlgeschlagen:', rbErr.message);
        return res.status(500).json({
          error: rbErr ? 'Der Status wurde nur an der Verordnung gespeichert, nicht am Beleg. Bitte den Vorgang wiederholen oder den Support informieren.'
            : 'Der Status konnte nicht gespeichert werden. Es wurde nichts geändert. Bitte erneut versuchen.',
        });
      }
    }

    if (wiederOeffnen) {
      logAccess(supabase, {
        userId: auth.user.id, ownerId: tenantId, ip: req.ip, userAgent: String(req.headers['user-agent'] || ''),
        method: 'PATCH', path: req.path, resource: 'abrechnung_zeile', resourceId: zeile.id,
        action: 'vkz01-ausnahme', statusCode: 200, metadata: { belegnummer: zeile.belegnummer, grund: vkz01Grund(grund) },
      });
    }

    if (offenBestaetigt.length) {
      const { error: protErr } = await supabase.from('prescription_validations').insert(
        protokollZeilen(offenBestaetigt, { aktion: 'bereit', userId: auth.user.id }));
      if (protErr) console.error('[verordnung/abrechnungsstatus] Teilabrechnungs-Protokoll fehlgeschlagen', protErr);
    }

    return res.json({ ok: true, status: ziel, label: LABEL[ziel], vorher: jetzt });
  } catch (e) {
    console.error('[verordnung/abrechnungsstatus]', e);
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

// Ein Zaehler je Status — die Filterleiste der Patientenliste haengt daran.
router.get('/verordnung/abrechnungsstatus/uebersicht', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;

    const { data, error } = await supabase
      .from('prescriptions')
      .select('abrechnung_status')
      .eq('owner_id', auth.tenantId)
      .eq('therapie_bereich', 'podo');
    if (error) return res.status(500).json({ error: error.message });

    /** @type {Record<string, number>} */
    const zaehler = {};
    for (const r of (data || [])) {
      const s = statusAusAbrechnungStatus(r.abrechnung_status);
      zaehler[s] = (zaehler[s] || 0) + 1;
    }
    return res.json({ ok: true, zaehler, labels: LABEL });
  } catch (e) {
    console.error('[verordnung/uebersicht]', e);
    return res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

export { UEBERGAENGE, LABEL };
export default router;
