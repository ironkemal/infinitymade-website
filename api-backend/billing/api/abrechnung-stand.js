// § 302 SGB V — Nur-lesende Bereitschafts- und Standanzeige für Praxisinhaber
// (onprem/REGISTER.md: O-118 Kostenträger-Stand, O-120 ITSG-Zertifikat-Ablauf,
// O-116/O-132 ITSG-Empfängerliste, O-123 Datenaustauschzähler read-only).
//
// Einheitlicher Codepfad (G7) für SaaS und On-Prem-Box: kein Cloud-Dienst,
// keine Env-Variable, kein Schreibweg (Zähler-Vorstellen bleibt ausschließlich
// im Admin-/Restore-Runbook, nie per Browser-Knopf).

import { ladeItsgTrustAnchors, pruefeTrustAnchorFrische } from '../dta/itsg-trust-anchor.js';

const MS_PRO_TAG = 86_400_000;

/**
 * Bewertet den Ablaufstatus des eigenen ITSG-Zertifikats (O-120: 60-Tage-Vorwarnung).
 *
 * @param {{ ik_nummer?: string | null, cert_subject?: string | null, cert_valid_to?: string | null } | null | undefined} cert
 * @param {{ jetzt?: Date, warnTage?: number }} [opts]
 */
export function bewerteItsgZertifikat(cert, { jetzt = new Date(), warnTage = 60 } = {}) {
  if (!cert || (!cert.cert_subject && !cert.cert_valid_to)) {
    return {
      vorhanden: false,
      subject: null,
      validTo: null,
      daysLeft: null,
      status: /** @type {'fehlt'} */ ('fehlt'),
    };
  }
  const validToRoh = cert.cert_valid_to ? String(cert.cert_valid_to) : null;
  if (!validToRoh) {
    return {
      vorhanden: true,
      subject: cert.cert_subject || null,
      validTo: null,
      daysLeft: null,
      status: /** @type {'ungueltig'} */ ('ungueltig'),
    };
  }
  const validToMs = Date.parse(validToRoh);
  if (Number.isNaN(validToMs)) {
    return {
      vorhanden: true,
      subject: cert.cert_subject || null,
      validTo: validToRoh,
      daysLeft: null,
      status: /** @type {'ungueltig'} */ ('ungueltig'),
    };
  }
  const jetztMs = (jetzt instanceof Date ? jetzt : new Date(jetzt)).getTime();
  const daysLeft = Math.ceil((validToMs - jetztMs) / MS_PRO_TAG);
  /** @type {'abgelaufen' | 'bald_ablaufend' | 'ok'} */
  const status = daysLeft <= 0 ? 'abgelaufen' : (daysLeft <= warnTage ? 'bald_ablaufend' : 'ok');
  return {
    vorhanden: true,
    subject: cert.cert_subject || null,
    validTo: validToRoh,
    daysLeft,
    status,
  };
}

/**
 * Ermittelt den aktuellsten Kostenträgerdaten-Stand aus beiden Referenztabellen (O-118).
 *
 * @param {{ quelle?: string | null, quelle_stand?: string | null } | null | undefined} ktZeile
 * @param {{ quelle?: string | null, quelle_stand?: string | null } | null | undefined} annahmeZeile
 */
export function bewerteKostentraegerStand(ktZeile, annahmeZeile) {
  const kStand = ktZeile?.quelle_stand ? String(ktZeile.quelle_stand).slice(0, 10) : null;
  const aStand = annahmeZeile?.quelle_stand ? String(annahmeZeile.quelle_stand).slice(0, 10) : null;

  /** @type {string | null} */
  let stand = null;
  /** @type {string | null} */
  let quelle = null;

  if (kStand && aStand) {
    if (aStand > kStand) {
      stand = aStand;
      quelle = annahmeZeile?.quelle || ktZeile?.quelle || null;
    } else {
      stand = kStand;
      quelle = ktZeile?.quelle || annahmeZeile?.quelle || null;
    }
  } else if (kStand) {
    stand = kStand;
    quelle = ktZeile?.quelle || null;
  } else if (aStand) {
    stand = aStand;
    quelle = annahmeZeile?.quelle || null;
  }

  return {
    stand,
    quelle,
    kostentraegerStand: kStand,
    annahmestellenStand: aStand,
  };
}

/**
 * Bewertet die gebündelten ITSG-Trust-Anchors / Empfängerzertifikate ohne Ausnahme (O-116 / O-132).
 *
 * @param {{
 *   ladeAnchors?: () => { anchors: Buffer[], meta: any },
 *   pruefeFrische?: (opts: { meta: any, jetzt?: Date, warnTageVorher?: number }) => { ok: true, warnung: string | null, ankerGueltigBis: Date, fruehesterAblauf: Date },
 *   jetzt?: Date,
 *   warnTageVorher?: number,
 * }} [opts]
 */
export function bewerteTrustAnker({
  ladeAnchors = ladeItsgTrustAnchors,
  pruefeFrische = pruefeTrustAnchorFrische,
  jetzt = new Date(),
  warnTageVorher = 60,
} = {}) {
  try {
    const { anchors, meta } = ladeAnchors();
    const anzahl = Array.isArray(meta?.zertifikate) ? meta.zertifikate.length : (Array.isArray(anchors) ? anchors.length : 0);
    if (!meta || anzahl === 0) {
      return {
        status: /** @type {'fehlt'} */ ('fehlt'),
        anzahl: 0,
        gueltigBis: null,
        fruehesterAblauf: null,
        warnung: 'Keine gebündelte ITSG-Empfängerliste gefunden.',
      };
    }
    const pruefung = pruefeFrische({ meta, jetzt, warnTageVorher });
    return {
      status: /** @type {'warnung' | 'ok'} */ (pruefung.warnung ? 'warnung' : 'ok'),
      anzahl,
      gueltigBis: pruefung.ankerGueltigBis ? pruefung.ankerGueltigBis.toISOString().slice(0, 10) : null,
      fruehesterAblauf: pruefung.fruehesterAblauf ? pruefung.fruehesterAblauf.toISOString().slice(0, 10) : null,
      warnung: pruefung.warnung || null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const istAbgelaufen = /abgelaufen/i.test(msg);
    return {
      status: /** @type {'abgelaufen' | 'fehlt'} */ (istAbgelaufen ? 'abgelaufen' : 'fehlt'),
      anzahl: 0,
      gueltigBis: null,
      fruehesterAblauf: null,
      warnung: msg,
    };
  }
}

/**
 * Liest den kompletten §302-Stand mandantenbezogen und rein lesend.
 *
 * @param {{
 *   supabase: any,
 *   tenantId: string,
 *   jetzt?: Date,
 *   ladeAnchors?: () => { anchors: Buffer[], meta: any },
 *   pruefeFrische?: (opts: { meta: any, jetzt?: Date, warnTageVorher?: number }) => { ok: true, warnung: string | null, ankerGueltigBis: Date, fruehesterAblauf: Date },
 * }} deps
 */
export async function sammleAbrechnungStand({
  supabase,
  tenantId,
  jetzt = new Date(),
  ladeAnchors = ladeItsgTrustAnchors,
  pruefeFrische = pruefeTrustAnchorFrische,
}) {
  const [ktRes, annRes, certRes, zaehlerRes] = await Promise.all([
    supabase
      .from('kostentraeger')
      .select('quelle, quelle_stand')
      .not('quelle_stand', 'is', null)
      .order('quelle_stand', { ascending: false })
      .limit(1),
    supabase
      .from('kostentraeger_annahmestellen')
      .select('quelle, quelle_stand')
      .not('quelle_stand', 'is', null)
      .order('quelle_stand', { ascending: false })
      .limit(1),
    supabase
      .from('terapeut_zertifikat')
      .select('ik_nummer, cert_subject, cert_valid_to')
      .eq('owner_id', tenantId)
      .maybeSingle(),
    supabase
      .from('datenaustausch_zaehler')
      .select('absender_ik, empfaenger_ik, letzte_referenz, letzte_transfernummer, aktualisiert_am')
      .eq('owner_id', tenantId)
      .order('aktualisiert_am', { ascending: false })
      .limit(100),
  ]);

  const ktZeile = !ktRes?.error && Array.isArray(ktRes?.data) ? ktRes.data[0] || null : null;
  const annZeile = !annRes?.error && Array.isArray(annRes?.data) ? annRes.data[0] || null : null;
  const cert = !certRes?.error ? certRes?.data || null : null;

  // Falls datenaustausch_zaehler noch nicht migriert ist (42P01), sauber leere Liste statt 500.
  const zaehlerRoh = !zaehlerRes?.error && Array.isArray(zaehlerRes?.data) ? zaehlerRes.data : [];
  const datenaustauschZaehler = zaehlerRoh.map((/** @type {any} */ z) => ({
    absender_ik: String(z.absender_ik || ''),
    empfaenger_ik: String(z.empfaenger_ik || ''),
    letzte_referenz: Number(z.letzte_referenz ?? 0),
    letzte_transfernummer: Number(z.letzte_transfernummer ?? 0),
    aktualisiert_am: z.aktualisiert_am ? String(z.aktualisiert_am) : null,
  }));

  return {
    kostentraeger: bewerteKostentraegerStand(ktZeile, annZeile),
    itsgZertifikat: bewerteItsgZertifikat(cert, { jetzt }),
    empfaengerAnker: bewerteTrustAnker({ ladeAnchors, pruefeFrische, jetzt }),
    datenaustauschZaehler,
  };
}
