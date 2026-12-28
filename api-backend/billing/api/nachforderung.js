/**
 * Nachforderung mit Verarbeitungskennzeichen 02: vergessene oder zu niedrig berechnete Leistungen (Anlage 1 TP5 V21 §7.2 bis §7.4.1).
 *
 * Eigene Datei, nur die Differenz, ohne Verordnungsgebühr. Verordnung, Ursprungszeile und Originaldatei bleiben unverändert.
 * Die Routen hängen am Abrechnungs-Router; `d` sind dessen vorhandene Bausteine.
 */
import { createHash } from 'node:crypto';
import { differenz, SPERRTEXTE } from '../utils/nachforderung-differenz.js';
import { centAus } from '../utils/absetzung-sperre.js';
import { pruefeGleichenTarif } from '../utils/korrektur-positionen.js';
import { authFehlerAntwort } from '../../lib/auth-antwort.js';
import { kontoZugangSelect, pruefeKontoZugang } from '../../lib/konto-zugang.js';
import { gemeinsamerSektor } from '../codes/fachbereich.js';
import { hausbesuchKonflikteErgo } from '../codes/ergo-hausbesuch-tag.js';
import { bildeVerordnungenAb, fehlerFuersLog } from '../utils/verordnungen-abbilden.js';
import { haengeBefreiungenAn } from '../zuzahlung/tagesstatus.js';
import { zeilenAusDta, betraegeFuerVerordnung } from '../utils/abrechnung-zeilen.js';
import { externAbgerechnetKonflikt } from '../utils/extern-betrieb.js';
import { ikFehltAntwort } from '../utils/ik-fehlt.js';
import { pruefePodologieEmpfangsnachweise } from '../utils/podo-empfangsnachweis.js';
import { hatGesetzlicheZuzahlung } from '../../lib/rezept-felder.js';
import { ladeAnnahmestelle, annahmestelleFehlt } from '../kostentraeger/annahmestelle.js';
import { buildDtaFile } from '../dta/builder.js';
import { ladeBetriebsart } from './betriebsart.js';
import { verworfeneNummerFesthalten } from './verworfen.js';
import { registriereVeroeffentlicht } from './artefakt-registry.js';
import { BEGLEITZETTEL_FEHLER } from './begleitzettel-neu.routes.js';
import { logAccess } from '../../_lib/access-log.js';
import { berlinHeute } from '../../lib/berlin-tag.js';

/** @param {number} status @param {string} code @param {string} text @param {any} [mehr] */
const halt = (status, code, text, mehr = {}) => Object.assign(new Error(text), { status, code, ...mehr });
const deutsch = (/** @type {string} */ iso) => String(iso).slice(0, 10).split('-').reverse().join('.');

/** Neun Kalendermonate ab Ende des Monats, in dem die Behandlung abgeschlossen wurde (§ 18 Abs. 5 der Verträge, für 02 Auslegung). */
export function fristEnde(/** @type {string} */ letzterTag) {
  const [j, m] = letzterTag.split('-').map(Number);
  return new Date(Date.UTC(j, m + 9, 0)).toISOString().slice(0, 10);
}

/** Dieselbe Verordnung und derselbe Stand ergeben dieselbe Kennung: Von zwei gleichzeitigen Klicks scheitert einer am Primärschlüssel. */
function kennung(/** @type {string} */ rxId, /** @type {number} */ n) {
  const h = createHash('sha256').update(`nachforderung|${rxId}|${n}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Stände, in denen die Datei draußen sein kann und niemand ihre Annahme vermerkt hat. */
const ABWEISBAR = ['heruntergeladen', 'gesendet', 'rejected'];
const ABGEWIESEN_GRUND = 'ANNAHMESTELLE_ABGEWIESEN: Datei von der Annahmestelle abgewiesen, nichts bezahlt.';
const istFreigegeben = (/** @type {any} */ ab) => ab?.status === 'verworfen' && String(ab.verwerfungsgrund || '').startsWith('ANNAHMESTELLE_ABGEWIESEN');

export function registriereNachforderung(router, d) {
  const { supabase } = d;

  /** Anmeldung, Zugang und Recht „Abrechnung". Antwortet selbst → null. */
  async function konto(req, res) {
    const hdr = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) { res.status(401).json({ error: 'Missing bearer token' }); return null; }
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) { authFehlerAntwort(res, uErr); return null; }
    const { data: profile, error: pErr } = await supabase.from('profiles')
      .select(kontoZugangSelect('business_name, phone, city, zip, street, house_number, sector')).eq('id', u.user.id).single();
    if (pErr || !profile) { res.status(403).json({ error: 'Profile not found' }); return null; }
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) { res.status(zugang.status).json({ error: zugang.error }); return null; }
    const tenantId = zugang.tenantId;
    if (await d.ohneAbrechnungsRecht(res, { userId: u.user.id, role: profile.role, tenantId, token })) return null;
    let praxisProfil = profile;
    if (profile.role === 'employee' && profile.owner_id) {
      const { data: op } = await supabase.from('profiles')
        .select('business_name, phone, city, zip, street, house_number, ik_number, sector').eq('id', tenantId).maybeSingle();
      if (op) praxisProfil = { ...profile, ...op };
    }
    return { userId: u.user.id, tenantId, praxisProfil };
  }

  /** Zahlung oder Absetzung an dieser Datei? Lesefehler werfen. */
  async function traegtGeld(tenantId, abrechnungId) {
    const [zahlungen, zeilen] = await Promise.all([
      supabase.from('abrechnung_zahlung').select('id').eq('owner_id', tenantId).eq('abrechnung_id', abrechnungId).limit(1),
      supabase.from('abrechnung_zeile').select('status, absetzung_eur').eq('owner_id', tenantId).eq('abrechnung_id', abrechnungId),
    ]);
    if (zahlungen.error) throw zahlungen.error;
    if (zeilen.error) throw zeilen.error;
    return !!zahlungen.data?.length || (zeilen.data || []).some(z => z.status !== 'eingereicht' || centAus(z.absetzung_eur) > 0);
  }

  /** Die heutige Verordnung in der Form der Kassendatei, mit denselben Gates wie die Korrektur. */
  async function ladeVerordnung(tenantId, zeile, praxisProfil) {
    const { data: rx, error } = await supabase.from('prescriptions').select(`
        *,
        leads:patient_id (id, first_name, last_name, geburtsdatum, versichertennummer, versichertenstatus, patientennummer, street, plz, city),
        aerzte:arzt_id   (id, arzt_name, lanr, bsnr),
        prescription_sessions (
          id, session_number, status, done_at, heilmittel_index, ergaenzend_erbracht,
          bookings:booking_id ( id, user_id, service_id, hausbesuch, is_group, group_parent_id, services:service_id (id, required_certificate) )
        )`).eq('owner_id', tenantId).eq('id', zeile.prescription_id).maybeSingle();
    if (error) throw error;
    if (!rx) throw halt(404, 'VERORDNUNG_FEHLT', 'Die Verordnung zu diesem Beleg wurde nicht gefunden.');
    const extern = externAbgerechnetKonflikt([rx]);
    if (extern) return { fehler: { status: 409, body: extern } };
    const podo = zeile.therapie_bereich === 'podo';
    const bereich = podo ? 'podologie' : gemeinsamerSektor([zeile], praxisProfil.sector || 'physiotherapy');
    let behandlungen = [];
    if (podo) {
      if (!hatGesetzlicheZuzahlung(rx)) throw halt(422, 'NICHT_GKV', 'Diese Rezeptart ist nicht GKV-abrechenbar und kann nicht per §302 eingereicht werden.');
      const { data, error: bErr } = await supabase.from('podologie_behandlungen')
        .select('id, verordnung_id, behandlungsdatum, hpnr_codes, herkunft')
        .is('storniert_am', null).eq('owner_id', tenantId).eq('verordnung_id', rx.id).order('behandlungsdatum', { ascending: true });
      if (bErr) throw bErr;
      behandlungen = data || [];
      const gate = await pruefePodologieEmpfangsnachweise({ supabase, tenantId, behandlungen, therapieBereich: 'podo', rezeptart: 'kassen' });
      if (!gate.ok) return { fehler: { status: gate.status, body: { error: gate.error, fehlendeBehandlungIds: gate.fehlendeBehandlungIds } } };
    }
    const certs = new Map();
    if (!podo) {
      const { data, error: cErr } = await supabase.from('therapist_certificates').select('profile_id, certificate').eq('owner_id', tenantId);
      if (cErr) throw cErr;
      for (const c of data || []) {
        if (!certs.has(c.profile_id)) certs.set(c.profile_id, new Set());
        certs.get(c.profile_id).add(c.certificate);
      }
    }
    await haengeBefreiungenAn(supabase, tenantId, [rx]);
    const doppelt = podo ? new Map() : await hausbesuchKonflikteErgo(supabase, { rxRows: [rx], tenantId, sektor: bereich });
    const [prescription] = bildeVerordnungenAb([rx], () => (podo
      ? d.mapVerordnungToDtaShape(rx, rx.leads, rx.aerzte, behandlungen)
      : d.mapPrescriptionToDtaShape(rx, rx.leads, rx.aerzte, certs, bereich)), doppelt);
    return { rx, prescription, bereich, behandlungen };
  }

  /** Datei bauen und speichern. Die Verordnung wird nicht angefasst. */
  async function erstelle(req, l, gewaehlt, grund) {
    const { tenantId, praxisProfil, zeile, ursprung, prescription: p, bereich } = l;
    const podo = zeile.therapie_bereich === 'podo';
    let { data: cert, error: cErr } = await supabase.from('terapeut_zertifikat')
      .select('ik_nummer, betriebsart, zulassung_referenz, zulassung_datum').eq('owner_id', tenantId).maybeSingle();
    if (cErr) throw cErr;
    if (!cert?.ik_nummer && praxisProfil.ik_number) cert = { ...cert, ik_nummer: praxisProfil.ik_number };
    if (!cert?.ik_nummer) return ikFehltAntwort();
    if (cert.ik_nummer !== ursprung.ik) {
      throw halt(422, 'IK_ABWEICHUNG', 'Die erste Abrechnung ging mit einem anderen IK hinaus als heute eingetragen ist. Praxura fordert dann nicht nach.');
    }
    const kostentraegerIk = zeile.kostentraeger_ik;
    const { data: kk } = await supabase.from('kostentraeger').select('ik, name').eq('ik', kostentraegerIk).maybeSingle();
    if (!kk) throw halt(400, 'KASSE_UNBEKANNT', 'Krankenkasse unbekannt.');
    const das = await ladeAnnahmestelle(supabase, { kostentraegerIk, bereich,
      eigenerAbrechnungscode: podo ? '71' : d.abrechnungscodeFuer(bereich), bundeslandVkg: await d.ladePraxisBundeslandVkg(tenantId) });
    if (!das.ok) { let antwort; annahmestelleFehlt({ status: (status) => ({ json: (body) => { antwort = { status, body }; } }) }, { ik: kostentraegerIk, name: kk.name }); return antwort; }
    const betriebsart = await ladeBetriebsart({ ownerId: tenantId, empfaengerIk: das.ik, cert, db: supabase });
    if (l.testOriginal && betriebsart !== 'test') {
      throw halt(422, 'URSPRUNG_TESTDATEI', 'Die erste Abrechnung war nur eine Testdatei. Eine Nachforderung dazu gibt es nicht.');
    }

    // Tarif und Zuzahlungskennzeichen wie in der Originaldatei; weicht die Akte ab, anhalten statt raten.
    pruefeGleichenTarif(p, zeile, ursprung);
    if (String(p.verordnung.zuzahlungskennzeichen) !== ursprung.kennzeichen) {
      throw halt(422, 'KENNZEICHEN_ABWEICHUNG', 'Die Zuzahlungsangaben der Akte passen nicht mehr zur ersten Rechnung. Praxura fordert dann nicht nach.');
    }
    p.patient.belegnummer = zeile.belegnummer;
    p.urspruenglich = { ikLeistungserbringer: ursprung.ik, sammelRechnungsnummer: zeile.abrechnung.rechnungsnummer,
      einzelRechnungsnummer: zeile.einzel_rechnungsnummer, rechnungsdatum: ursprung.datum, belegnummer: zeile.belegnummer };
    p.sessions = gewaehlt.map(x => ({ positionsnummer: x.positionsnummer, anzahl: x.anzahl, einzelbetrag: x.einzelbetrag,
      datumLeistung: x.datum, zuzahlungProPos: x.zuzahlung, ...(x.statt ? { statt: x.statt } : {}) }))
      .sort((a, b) => a.datumLeistung.localeCompare(b.datumLeistung));
    // Die Verordnungsgebühr ist mit der ersten Rechnung abgegolten, auch wenn die Nachforderung allein sie ergäbe.
    p.verordnung = { ...p.verordnung, pauschaleFrei: true, pauschZuzahlung: 0 };

    // Weiter geht es nur über verworfene Versuche und über Nachforderungen, die die Rechnung oben schon kannte. Alles andere
    // ist in diesem Augenblick entstanden und soll am Primärschlüssel scheitern.
    let id = kennung(zeile.prescription_id, 0);
    for (let n = 0; ;) {
      const { data: alt, error } = await supabase.from('abrechnung').select('status').eq('id', id).eq('owner_id', tenantId).maybeSingle();
      if (error) throw error;
      if (!alt || (alt.status !== 'verworfen' && !l.bekannt.has(id))) break;
      id = kennung(zeile.prescription_id, ++n);
    }

    const now = new Date();
    const { year, week } = d.isoWeek(now);
    const { datennummer, transfernummer } = await d.vergebeNummern({ ownerId: tenantId, absenderIk: cert.ik_nummer, empfaengerIk: das.ik });
    const sammelRechnungsnummer = d.buildSammelRechnungsnummer(year, week, datennummer);
    const verworfen = (error) => verworfeneNummerFesthalten({ db: supabase, ownerId: tenantId, kostentraegerIk, sammelRechnungsnummer,
      datennummer, transfernummer, empfaengerIk: das.ik, error });
    let dta;
    try {
      dta = buildDtaFile({
        absender: { ik: cert.ik_nummer, name: praxisProfil.business_name || 'Praxis' },
        empfaenger: { ik: das.ik, name: das.name || kk.name },
        rechnung: { sammelRechnungsnummer, einzelRechnungsnummer: '0', datum: now, datennummer,
          rechnungsart: d.rechnungsartFuer({ absenderIk: cert.ik_nummer }) },
        prescriptions: [p], kind: betriebsart, vkz: '02', transfernummer, davIk: das.ik,
        kassenart: das.treffer?.kassenart || undefined,
        rechnungssteller: { name: praxisProfil.business_name || 'Praxis', telefon: praxisProfil.phone || '' },
      });
    } catch (e) {
      await verworfen(e);
      if (e.preflight) throw halt(422, 'PREFLIGHT', 'Die Nachforderung enthält Fehler, die von der Annahmestelle abgelehnt würden.', { preflight: e.preflight });
      throw e;
    }
    const summen = betraegeFuerVerordnung(p);

    const { data: ab, error: abErr } = await supabase.from('abrechnung').insert({
      id, owner_id: tenantId, kostentraeger_ik: kostentraegerIk, dateiname: dta.filename, rechnungsnummer: sammelRechnungsnummer,
      total_eur: summen.brutto, zuzahlung_total: summen.zuzahlung, status: 'erstellt', dta_file_size: dta.byteLength,
      dta_segment_count: dta.segmentCount, prescription_count: 1, datenaustauschreferenz: datennummer,
      transfernummer: dta.transfernummer, empfaenger_ik: das.ik, betriebsart, verarbeitungskennzeichen: '02',
    }).select('id, business_id').single();
    if (abErr) {
      if (abErr.code !== '23505') throw new Error(`abrechnung insert: ${abErr.message}`);
      await verworfen(abErr);
      throw halt(409, 'STAND_GEAENDERT', 'Diese Nachforderung wird gerade schon erstellt. Bitte neu laden.');
    }

    const verzeichnis = `${tenantId}/${year}/${String(now.getMonth() + 1).padStart(2, '0')}/${ab.id}`;
    const dtaPath = `${verzeichnis}/${dta.filename}.dta`;
    const dtaBuffer = Buffer.from(dta.content, 'latin1');
    const verwerfen = async (grundCode) => {
      const { error } = await supabase.from('abrechnung').update({ status: 'verworfen', verwerfungsgrund: grundCode }).eq('id', ab.id).eq('owner_id', tenantId);
      if (error) return { status: 500, body: { code: 'ABRECHNUNG_STATUS_UNKLAR', error: `Die Nachforderung ${sammelRechnungsnummer} wurde nicht vollständig gespeichert. Bitte die Datei NICHT einreichen und den Support informieren.` } };
      return { status: 500, body: { code: grundCode, error: 'Die Nachforderung konnte nicht gespeichert werden. Sie wurde verworfen und nicht eingereicht. Bitte erneut versuchen.' } };
    };
    const up = await supabase.storage.from('abrechnungen').upload(dtaPath, dtaBuffer, { contentType: 'application/octet-stream', upsert: true });
    if (up.error) return verwerfen('DATEI_NICHT_GESPEICHERT');
    const auftrag = await d.speichereAuftragsdatei({ dta, verzeichnis });
    const begleitHtml = await d.baueBegleitzettel({
      dta, kk, kostentraegerIk, now, sammelRechnungsnummer, bereich, eigenerAbrechnungscode: podo ? '71' : d.abrechnungscodeFuer(bereich),
      belege: [{ belegnummer: zeile.belegnummer, patient_nachname: p.patient.nachname, patient_vorname: p.patient.vorname,
        verordnungsdatum: p.verordnung.ausstellungsdatum, brutto: summen.brutto.toFixed(2), _i: 0 }],
      praxis: { name: praxisProfil.business_name || 'Praxis', strasse: [praxisProfil.street, praxisProfil.house_number].filter(Boolean).join(' '),
        plz_ort: [praxisProfil.zip, praxisProfil.city].filter(Boolean).join(' ').trim(), telefon: praxisProfil.phone || '', ik: cert.ik_nummer },
    });
    const begleitPath = `${verzeichnis}/begleitzettel.html`;
    const upBeg = await supabase.storage.from('abrechnungen').upload(begleitPath, Buffer.from(begleitHtml, 'utf8'), { contentType: 'text/html', upsert: true });
    const { error: kopfErr } = await supabase.from('abrechnung').update({
      storage_path: dtaPath, begleitzettel_path: upBeg.error ? null : begleitPath, auftragsdatei_path: auftrag.pfad,
      auftragsdatei_size: auftrag.groesse, auftragsdatei_sha256: auftrag.sha256, dta_sha256: d.sha256Hex(dtaBuffer),
    }).eq('id', ab.id).eq('owner_id', tenantId);
    if (kopfErr) return verwerfen('VEROEFFENTLICHUNG_FEHLGESCHLAGEN');

    // Ohne diese Zeile wüsste niemand, dass die Differenz schon gefordert ist.
    const { error: zErr } = await supabase.from('abrechnung_zeile').insert(zeilenAusDta({
      abrechnungId: ab.id, ownerId: tenantId, businessId: ab.business_id || null, kostentraegerIk, dta, prescriptions: [p], quellen: [l.rx],
    }));
    if (zErr) return verwerfen('BELEG_NICHT_GESPEICHERT');
    await registriereVeroeffentlicht({ db: supabase, ownerId: tenantId, abrechnungId: ab.id, dateien: [
      { pfad: dtaPath, role: 'dta', sha256: d.sha256Hex(dtaBuffer) },
      { pfad: auftrag.pfad, role: 'auftrag', sha256: auftrag.sha256 },
      { pfad: upBeg.error ? null : begleitPath, role: 'begleit', sha256: d.sha256Hex(Buffer.from(begleitHtml, 'utf8')) },
    ] });

    logAccess(supabase, {
      userId: l.userId, ownerId: tenantId, ip: req.ip, userAgent: req.headers['user-agent'], method: 'POST', path: req.path,
      resource: 'abrechnung', resourceId: ab.id, action: 'nachforderung', statusCode: 200,
      metadata: { kostentraegerIk, vkz: '02', dateiname: dta.filename,
        ursprung: `${zeile.abrechnung.rechnungsnummer}:${zeile.einzel_rechnungsnummer}/${zeile.belegnummer}`,
        grund: typeof grund === 'string' ? grund.trim().slice(0, 500) : null },
    });
    return { status: 200, body: { ok: true, abrechnungId: ab.id, sammelRechnungsnummer, vkz: '02', totalBrutto: summen.brutto,
      totalZu: summen.zuzahlung, ...(upBeg.error ? { begleitzettelFehler: BEGLEITZETTEL_FEHLER } : {}) } };
  }

  /** Konto, Recht, Ursprungszeile, Originaldatei und die Differenz. Schreibt nichts. Antwortet selbst → null. */
  async function lage(req, res) {
    const angemeldet = await konto(req, res);
    if (!angemeldet) return null;
    const { tenantId, praxisProfil } = angemeldet;

    const { data: zeile, error } = await supabase.from('abrechnung_zeile')
      .select(`*, ${d.ursprungKopf}`).eq('owner_id', tenantId).eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!zeile) { res.status(404).json({ error: 'Beleg nicht gefunden.' }); return null; }
    if (!zeile.prescription_id) throw halt(422, 'VERORDNUNG_FEHLT', 'Die Verordnung zu diesem Beleg existiert nicht mehr.');

    const { data: belege, error: bErr } = await supabase.from('abrechnung_zeile')
      .select('id, abrechnung_id, status, netto_eur, absetzung_eur, leistungen, abrechnung:abrechnung_id (verarbeitungskennzeichen, status, betriebsart, created_at, verwerfungsgrund)')
      .eq('owner_id', tenantId).eq('prescription_id', zeile.prescription_id).order('id');
    if (bErr) throw bErr;
    // Eine als abgewiesen freigegebene 02, an der doch Geld erfasst wurde, gilt wieder als gefordert.
    const freigegeben = (belege || []).filter(z => istFreigegeben(z.abrechnung));
    const bezahlt = new Set();
    for (const id of new Set(freigegeben.map(z => z.abrechnung_id))) {
      if (await traegtGeld(tenantId, id)) bezahlt.add(id);
    }
    const gueltig = (belege || []).filter(z => (z.abrechnung?.status !== 'verworfen' || bezahlt.has(z.abrechnung_id))
      && z.abrechnung?.verarbeitungskennzeichen !== '03');
    const vkzVon = (/** @type {any} */ z) => z.abrechnung?.verarbeitungskennzeichen || '01';
    const eigen = gueltig.find(z => z.id === zeile.id);
    if (!eigen || !['01', '10'].includes(vkzVon(eigen))) {
      throw halt(422, 'KEINE_ERSTRECHNUNG', 'Nachgefordert wird immer an der ersten Rechnung. Bitte den Beleg dort wählen.');
    }
    const testOriginal = eigen.abrechnung.betriebsart === 'test';
    const echt = gueltig.filter(z => z.abrechnung?.betriebsart !== 'test');
    const spaeter = echt.find(z => z.id !== eigen.id && ['01', '10'].includes(vkzVon(z))
      && String(z.abrechnung.created_at) > String(eigen.abrechnung.created_at));
    if (spaeter) throw halt(422, 'KEINE_ERSTRECHNUNG', 'Diese Verordnung steht in einer neueren Erstrechnung. Bitte den Beleg dort wählen.');
    // TA1 §7.2: nur nach angenommener Ursprungsdatei.
    // Eine Kürzung ist Prüfstufe 4 (TA1 6.4): Dann war die Datei angenommen, auch wenn ihr Kopf `rejected` trägt.
    let angenommen = ['accepted', 'paid'].includes(eigen.abrechnung.status) || zeile.status === 'akzeptiert';
    if (!angenommen) {
      const { data: datei, error: dErr } = await supabase.from('abrechnung_zeile').select('status, absetzung_eur')
        .eq('owner_id', tenantId).eq('abrechnung_id', eigen.abrechnung_id).in('status', ['abgesetzt', 'teilabgesetzt', 'nachgereicht']);
      if (dErr) throw dErr;
      angenommen = (datei || []).some(z => z.status === 'nachgereicht' || centAus(z.absetzung_eur) > 0);
    }
    if (!angenommen) {
      throw halt(422, 'NICHT_ANGENOMMEN', 'Die erste Abrechnung ist nicht als angenommen vermerkt. Bitte zuerst dort die Annahme bestätigen. '
        + 'Wurde die Datei abgewiesen, reichen Sie neu ein statt nachzufordern.');
    }

    const ursprung = await d.ursprungDesBelegs(zeile, new Map());
    if (ursprung.mitSteuer || centAus(ursprung.brutto) !== centAus(zeile.brutto_eur)) {
      throw halt(422, 'URSPRUNG_ABWEICHUNG', 'Originaldatei und gespeicherter Beleg passen nicht zusammen. Es wurde nichts eingereicht.');
    }

    const geladen = await ladeVerordnung(tenantId, zeile, praxisProfil);
    if (geladen.fehler) { res.status(geladen.fehler.status).json(geladen.fehler.body); return null; }
    const { rx, prescription, bereich, behandlungen } = geladen;
    if (prescription.sessions.some(s => s.kilometer || !Number.isInteger(Number(s.anzahl || 1)))) {
      throw halt(422, 'URSPRUNG_KILOMETER', 'Die Verordnung enthält Kilometer oder gebrochene Mengen. Das kann Praxura noch nicht nachfordern.');
    }

    // Testdateien fordern nichts: Ihre Zeilen zählen weder als gefordert noch als gekürzt.
    const kette = echt.filter(z => z.id === eigen.id || vkzVon(z) === '04').concat(testOriginal ? [eigen] : [])
      .map(z => ({ ...z, vkz: vkzVon(z) }));
    const leistungen = (/** @type {string} */ vkz) => echt.filter(z => vkzVon(z) === vkz)
      .sort((a, b) => String(a.abrechnung.created_at).localeCompare(String(b.abrechnung.created_at))).map(z => z.leistungen || []);
    const ergebnis = differenz({ original: ursprung.positionen, korrekturen: leistungen('04'), nachforderungen: leistungen('02'),
      kette, live: prescription.sessions, rechnungsdatum: ursprung.datum });
    // Frist nur aus dem, was mit der Rechnung abgeschlossen war: Spätere Tage schöben das Ende zu weit hinaus.
    const tage = prescription.sessions.map(s => String(s.datumLeistung || '').slice(0, 10)).filter(t => t && t <= ursprung.datum).sort();
    return { ...angemeldet, zeile, rx, prescription, bereich, behandlungen, ursprung, testOriginal, ...ergebnis,
      bekannt: new Set((belege || []).map(z => z.abrechnung_id)), frist: fristEnde(tage.at(-1) || ursprung.datum) };
  }

  const fehler = (res, e, sonst = 'Die Nachforderung konnte nicht geprüft werden. Bitte erneut versuchen.') => {
    console.error('[abrechnung/nachforderung]', fehlerFuersLog(e));
    return res.status(e.status || 500).json({ error: e.status ? e.message : sonst,
      ...(e.code && e.status ? { code: e.code } : {}), ...(e.bestaetigungErforderlich ? { bestaetigungErforderlich: true } : {}), ...(e.preflight ? { preflight: e.preflight } : {}) });
  };

  // Die Annahmestelle hat die Datei abgewiesen (Prüfstufe 1 bis 3): Ihre Posten sind wieder frei. Datei und Nummer bleiben.
  router.post('/abrechnung/:id/nachforderung-abgewiesen', async (req, res) => {
    try {
      const angemeldet = await konto(req, res);
      if (!angemeldet) return;
      const { tenantId, userId } = angemeldet;
      const { data: ab, error } = await supabase.from('abrechnung')
        .select('id, status, betriebsart, verarbeitungskennzeichen, rechnungsnummer').eq('owner_id', tenantId).eq('id', req.params.id).maybeSingle();
      if (error) throw error;
      if (!ab) throw halt(404, 'NICHT_GEFUNDEN', 'Abrechnung nicht gefunden.');
      if (ab.verarbeitungskennzeichen !== '02' || !['erprobung', 'echt'].includes(ab.betriebsart)) {
        throw halt(422, 'KEINE_NACHFORDERUNG', 'Freigeben lässt sich nur eine Nachforderung (VKZ 02), die keine Testdatei ist.');
      }
      const stand = () => halt(409, 'STAND_GEAENDERT', 'Der Stand dieser Datei erlaubt keine Freigabe. Bitte neu laden.');
      if (!ABWEISBAR.includes(ab.status)) throw stand();
      const geld = () => halt(409, 'NACHFORDERUNG_MIT_GELD', 'Zu dieser Datei ist schon eine Zahlung, Annahme oder Absetzung erfasst. Sie gilt damit als angekommen.');
      if (await traegtGeld(tenantId, ab.id)) throw geld();
      if (req.body?.bestaetigt !== true) {
        throw halt(428, 'ABWEISUNG_BESTAETIGEN', 'Datei von der Annahmestelle abgewiesen, nichts bezahlt?', { bestaetigungErforderlich: true });
      }
      const { data: geaendert, error: uErr } = await supabase.from('abrechnung')
        .update({ status: 'verworfen', verwerfungsgrund: ABGEWIESEN_GRUND })
        .eq('id', ab.id).eq('owner_id', tenantId).eq('status', ab.status).select('id');
      if (uErr) throw uErr;
      if (!geaendert?.length) throw stand();
      // Zahlung und Absetzung liegen in anderen Tabellen: nachlesen und zurückdrehen, was dazwischen erfasst wurde.
      let dazwischen = true;
      try { dazwischen = await traegtGeld(tenantId, ab.id); } catch (e) { console.error('[abrechnung/nachforderung]', fehlerFuersLog(e)); }
      if (dazwischen) {
        const { error: zErr } = await supabase.from('abrechnung').update({ status: ab.status, verwerfungsgrund: null })
          .eq('id', ab.id).eq('owner_id', tenantId).eq('status', 'verworfen');
        if (zErr) throw halt(500, 'ABRECHNUNG_STATUS_UNKLAR', `Die Nachforderung ${ab.rechnungsnummer} steht in einem unklaren Stand. Bitte den Support informieren.`);
        throw geld();
      }
      logAccess(supabase, {
        userId, ownerId: tenantId, ip: req.ip, userAgent: req.headers['user-agent'], method: 'POST', path: req.path,
        resource: 'abrechnung', resourceId: ab.id, action: 'nachforderung_abgewiesen', statusCode: 200, metadata: { vorher: ab.status },
      });
      return res.json({ ok: true });
    } catch (e) { return fehler(res, e, 'Die Freigabe ist fehlgeschlagen. Bitte erneut versuchen.'); }
  });

  router.get('/abrechnung/zeile/:id/nachforderung', async (req, res) => {
    try {
      const l = await lage(req, res);
      if (!l) return;
      return res.json({ ok: true, frist: l.frist, fristAbgelaufen: l.frist < berlinHeute(), rechnungsdatum: l.ursprung.datum,
        posten: l.posten.map(p => ({ ...p, sperrtext: p.gesperrt ? SPERRTEXTE[p.gesperrt] : null })), zuViel: l.zuViel });
    } catch (e) { return fehler(res, e); }
  });

  router.post('/abrechnung/zeile/:id/nachforderung', async (req, res) => {
    try {
      const l = await lage(req, res);
      if (!l) return;
      const { posten: wahl, gesehenCent, bestaetigt, grund } = req.body || {};
      if (!Array.isArray(wahl) || !wahl.length || new Set(wahl).size !== wahl.length) {
        throw halt(422, 'AUSWAHL_UNGUELTIG', 'Bitte mindestens eine Leistung wählen.');
      }
      const gewaehlt = wahl.map(k => l.posten.find(p => p.key === k));
      if (gewaehlt.some(p => !p)) throw halt(409, 'STAND_GEAENDERT', 'Der Stand hat sich geändert, zum Beispiel weil schon nachgefordert wurde. Bitte neu laden.');
      const gesperrt = gewaehlt.find(p => p.gesperrt);
      if (gesperrt) throw halt(422, gesperrt.gesperrt, `${deutsch(gesperrt.datum)}, ${gesperrt.positionsnummer}: ${SPERRTEXTE[gesperrt.gesperrt]}`);
      if (gewaehlt.reduce((a, p) => a + Math.round(p.einzelbetrag * 100) * p.anzahl, 0) !== gesehenCent) {
        throw halt(409, 'STAND_GEAENDERT', 'Der Betrag hat sich geändert. Bitte neu laden.');
      }
      if (bestaetigt !== true) {
        throw halt(428, 'NACHFORDERUNG_BESTAETIGEN', 'War die Leistung beim ersten Einreichen schon erbracht und auf dem eingereichten Beleg bestätigt? '
          + 'Nur dann ist eine Nachforderung zulässig.', { bestaetigungErforderlich: true });
      }
      const antwort = await erstelle(req, l, gewaehlt, grund);
      return res.status(antwort.status).json(antwort.body);
    } catch (e) { return fehler(res, e); }
  });
}
