/**
 * mahnwesen-ansicht.js — Seite „Mahnwesen": links die Forderungen, rechts eine mit dem nächsten Schritt.
 *
 * Geteilter Aufbau seit 22.12.2026 (module/geteilte-ansicht.js). Hier entsteht keine Geldregel:
 *   offene Forderungen  GET  /billing/mahnwesen/offene     (Restbetrag rechnet der Server; Privatrechnungen seit 0194,
 *                       sobald ihr gespeichertes Zahlungsziel vorbei ist)
 *   Ausfallrechnungen   GET  /billing/ausfall/list
 *   Mahnbrief           POST /billing/mahnwesen/create     (nur Inhaber; Stufe prüft der Server)
 *   Mahnung vermerken   PATCH /billing/mahnwesen/:id/status (ändert NUR die Mahnung, bucht nichts)
 *   Zahlung             `bucheZahlung` aus offene-posten.js — derselbe Kassierweg wie bei den Offenen Posten
 *
 * Der Server vermerkt eine Mahnung schon beim Erstellen als verschickt. Deshalb öffnet sich das Druckfenster
 * ZUERST; ist es blockiert, wird nichts erstellt — sonst stünde eine Mahnung im System, die niemand hat.
 *
 * Fachprüfung gkv-302, 22.12.2026: „Fällig" rechnet nur der Mahnbrief (Ausstellung + 14 Tage). Verträge nennen den
 * Tag der ersten Behandlung; darum steht hier „Offen seit" aus den Offenen Posten und kein Tageszähler. Weicht der
 * Abgleich ab, wird Mahnen nicht vorgeschlagen: Die Forderung kann schon bei der Kasse liegen (VKZ 03).
 */
import { esc, eintragHtml, hinweisHtml, knoepfeHtml, markiere, mehrMenue, paareHtml, verdrahteListe, zeigePerson, zurueckHtml } from './geteilte-ansicht.js?v=20261223kd1';
import { bucheZahlung, ladeOffenePosten } from './offene-posten.js?v=20261231ak2';
import { druckeAusfallrechnung, setzeAusfallStatus } from './ausfallrechnung.js?v=20261225sa5';
import { alsBerlinDatum } from './berlin-datum.js';
import { datumDe } from './datum.js?v=20261001a';
import { fmtEur } from './geld.js?v=20260909';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';

const TITEL = 'Mahnwesen';
/** Namen wie auf dem Brief (api-backend/billing/pdf/mahnung.template.js). @type {Record<number, string>} */
const STUFE = { 1: 'Zahlungserinnerung', 2: '1. Mahnung', 3: '2. Mahnung' };
/** Zahlungsfrist je Stufe in Tagen, wie LEVEL_DAYS in api-backend/billing/mahnwesen/stufe.js. @type {Record<number, number>} */
export const FRIST_TAGE = { 1: 14, 2: 10, 3: 7 };
/** @type {Record<string, string>} */
const GRUND = { no_show: 'Nicht erschienen', late_cancel: 'Kurzfristig abgesagt' };
/** Ab so vielen Einträgen lohnt ein Suchfeld. */
const SUCHE_AB = 12;

/**
 * @typedef {object} Forderung
 * @property {string} schluessel  `art:id`
 * @property {'zuzahlung' | 'ausfall' | 'rechnung'} art
 * @property {string} id
 * @property {string} name
 * @property {number} betrag      offener Rest
 * @property {number} gesamt
 * @property {number} gezahlt
 * @property {boolean} faellig    steht in der Liste der mahnbaren Forderungen
 * @property {string} status      Ausfallrechnung: offen | bezahlt | storniert | abgeschrieben
 * @property {string} [nummer]
 * @property {string} [datum]     Ausstellungstag JJJJ-MM-TT
 * @property {string} [leistungDatum]
 * @property {string} [leistung]
 * @property {string} [grund]
 * @property {string} [bezahltAm]
 * @property {string} [ziel]           Rechnung: gespeichertes Zahlungsziel JJJJ-MM-TT
 * @property {boolean} [minderjaehrig] der Brief geht an die gesetzliche Vertretung
 * @property {boolean} [verstorben]  Patient als verstorben eingetragen: nicht mahnbar
 * @property {{ id: string, level: number, status: string, sent_at: string } | null} mahnung  die letzte
 * @property {any} [posten]       derselbe Posten in „Offene Posten"
 */
/** @typedef {{ satz: string, rot?: boolean, zuTun: boolean, haupt: string, stufe: number | null }} Lage */

// ── Rechnung ─────────────────────────────────────────────────────────────

const plusTage = (/** @type {string} */ iso, /** @type {number} */ n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const tag = (/** @type {any} */ wert) => (!wert ? '' : /^\d{4}-\d{2}-\d{2}$/.test(String(wert)) ? String(wert) : alsBerlinDatum(String(wert)) || '');

/**
 * Drei Antworten zu einer Liste: mahnbare Forderungen, dazu die übrigen Ausfallrechnungen.
 * @param {any[]} offene @param {any[]} ausfaelle @param {any[] | null} posten  null = nicht geladen
 * @returns {Forderung[]}
 */
export function forderungenAus(offene, ausfaelle, posten) {
  const postenVon = new Map((posten || []).map((p) => [`${p.art}:${p.id}`, p]));
  const afVon = new Map(ausfaelle.map((a) => [a.id, a]));
  const faellige = offene.map((r) => {
    const art = ['ausfall', 'rechnung'].includes(r.art) ? r.art : 'zuzahlung', schluessel = `${art}:${r.id}`, af = art === 'ausfall' ? afVon.get(r.id) : null;
    return /** @type {Forderung} */ ({
      schluessel, art, id: r.id,
      name: `${r.patient?.first_name || ''} ${r.patient?.last_name || ''}`.trim() || af?.patient_name || 'Ohne Namen',
      betrag: Number(r.zuzahlung_eur) || 0, gesamt: Number(r.zuzahlung_gesamt) || 0, gezahlt: Number(r.bereits_gezahlt) || 0,
      faellig: true, status: 'offen', nummer: r.rechnung_nr, datum: tag(r.ausstellungsdatum), leistungDatum: tag(r.leistung_datum),
      leistung: r.service_name, grund: af?.reason, mahnung: r.latest_mahnung || null, posten: postenVon.get(schluessel), ...(r.verstorben === true ? { verstorben: true } : {}),
      ...(art === 'rechnung' ? { ziel: tag(r.faellig_am), minderjaehrig: r.minderjaehrig === true } : {}),
    });
  });
  const schon = new Set(faellige.map((f) => f.schluessel));
  const uebrige = ausfaelle.filter((a) => !schon.has(`ausfall:${a.id}`)).map((a) => /** @type {Forderung} */ ({
    schluessel: `ausfall:${a.id}`, art: 'ausfall', id: a.id, name: a.patient_name || 'Ohne Namen',
    betrag: Number(a.amount_eur) || 0, gesamt: Number(a.amount_eur) || 0, gezahlt: 0, faellig: false, status: a.status, nummer: a.nummer,
    datum: tag(a.created_at), leistungDatum: tag(a.leistung_datum), leistung: a.service_name, grund: a.reason, bezahltAm: tag(a.bezahlt_at),
    mahnung: null, posten: postenVon.get(`ausfall:${a.id}`),
  }));
  return [...faellige, ...uebrige];
}

/** Fällig am: Rechnung wie gespeichert, Zuzahlung wie auf dem Mahnbrief Ausstellung + 14 Tage; Ausfallrechnungen liefern den Tag nicht. @param {Forderung} f */
export const faelligAm = (f) => (f.art === 'rechnung' ? f.ziel || '' : f.art === 'zuzahlung' && f.datum ? plusTage(f.datum, 14) : '');

/**
 * Was ist jetzt dran? Solange die Frist der letzten Mahnung läuft, wird keine weitere vorgeschlagen
 * (sie bleibt im Menü „Mehr" erreichbar). Rot erst, wenn eine gesetzte Frist verstrichen ist.
 * @param {Forderung} f @param {string} heute @returns {Lage}
 */
export function lageVon(f, heute) {
  if (!f.faellig) {
    const satz = f.status === 'offen' ? 'Offen, derzeit nicht mahnbar' : f.status === 'bezahlt' ? `Bezahlt${f.bezahltAm ? ` am ${datumDe(f.bezahltAm)}` : ''}`
      : f.status === 'storniert' ? 'Storniert' : f.status === 'abgeschrieben' ? 'Abgeschrieben' : f.status;
    return { satz, zuTun: false, haupt: f.status === 'offen' ? 'kassieren' : 'drucken', stufe: null };
  }
  if (f.verstorben) return { satz: 'Patient verstorben, keine Mahnung möglich', zuTun: false, haupt: 'kassieren', stufe: null };
  const m = f.mahnung, stufe = !m ? 1 : m.level >= 3 ? null : m.level + 1;
  if (!m) {
    const am = faelligAm(f), seit = tag(f.posten?.datum);
    if (am && heute <= am) return { satz: `Fällig am ${datumDe(am)}`, zuTun: false, haupt: 'kassieren', stufe };
    return { satz: f.art === 'rechnung' && am ? `Überfällig seit ${datumDe(plusTage(am, 1))}` : f.art === 'ausfall' ? 'Zahlungsziel abgelaufen' : seit ? `Offen seit ${datumDe(seit)}` : 'Noch nicht gemahnt', zuTun: true, haupt: 'mahnen', stufe };
  }
  if (m.status === 'abgeschrieben') return { satz: 'Mahnung abgeschrieben, Forderung weiter offen', zuTun: false, haupt: '', stufe };
  if (m.status === 'bezahlt') return { satz: 'Als bezahlt vermerkt, Zahlung nicht gebucht', rot: true, zuTun: true, haupt: 'kassieren', stufe };
  const frist = plusTage(tag(m.sent_at) || heute, FRIST_TAGE[m.level] || 14), name = STUFE[m.level] || 'Mahnung';
  if (heute <= frist) return { satz: `${name}, Frist bis ${datumDe(frist)}`, zuTun: false, haupt: 'kassieren', stufe };
  return { satz: `Frist abgelaufen: ${name}`, rot: true, zuTun: true, haupt: stufe ? 'mahnen' : 'kassieren', stufe };
}

/**
 * Die Zahlungsart entscheidet, ob hier kassiert werden kann: Ausfallrechnungen bucht nur der Inhaber,
 * Zuzahlungen und Rechnungen brauchen den Posten aus „Offene Posten" (Patient und Rest).
 * @param {Forderung} f @param {boolean} istInhaber
 */
export const kannKassieren = (f, istInhaber) => (f.art === 'ausfall' ? istInhaber && f.status === 'offen' : !!f.posten);

/** Stimmt der Abgleich mit „Offene Posten" nicht, darf das vor einer Mahnung niemand übersehen. @param {Forderung} f @param {string} abgleich  Status von ladeOffenePosten */
export function hinweisZu(f, abgleich) {
  if (!f.faellig || abgleich === 'kein_recht') return '';
  if (abgleich !== 'ok') return 'Die Offenen Posten konnten nicht geladen werden. Vor dem Mahnen bitte prüfen.';
  if (!f.posten) return 'Steht nicht in den Offenen Posten. Vor dem Mahnen bitte prüfen.';
  return Math.abs(Number(f.posten.betrag) - f.betrag) >= 0.01 ? `In den Offenen Posten stehen ${fmtEur(f.posten.betrag)}. Vor dem Mahnen bitte prüfen.` : '';
}

/** Offene Zuzahlungen, die diese Liste nicht kennt (v. a. Physio/Ergo/Logo) — sonst hieße „keine" fälschlich „nichts offen". @param {any[]} posten @param {Forderung[]} liste */
export const nurInOffenenPosten = (posten, liste) => posten.filter((p) => p.art === 'zuzahlung' && !liste.some((f) => f.schluessel === `zuzahlung:${p.id}`)).length;

/** @param {Forderung} f @param {Lage} lage @param {boolean} istInhaber @param {string} [hinweis] @returns {{ haupt: { akt: string, text: string } | null, neben: Array<{ akt: string, text: string }>, mehr: Array<{ akt: string, text: string }> }} */
export function schritteVon(f, lage, istInhaber, hinweis = '') {
  const kasse = kannKassieren(f, istInhaber) ? { akt: 'kassieren', text: 'Zahlung buchen' } : null;
  const mahnen = f.faellig && lage.stufe && istInhaber ? { akt: 'mahnen', text: `${STUFE[lage.stufe]} erstellen und drucken` } : null;
  const drucken = f.art === 'ausfall' ? { akt: 'drucken', text: 'Rechnung drucken' } : null;
  const haupt = (lage.haupt === 'mahnen' && !hinweis && mahnen) || (lage.haupt !== 'drucken' && lage.haupt && kasse) || (lage.haupt === 'drucken' && drucken) || null;
  const vermerk = istInhaber && f.mahnung?.status === 'offen';
  const da = (/** @type {any[]} */ l) => l.filter((x) => x && x !== haupt);
  const neben = da([kasse, f.posten?.patient_id && { akt: 'akte', text: 'Akte öffnen' }]);
  return { haupt, neben, mehr: da([mahnen, drucken,
    vermerk && { akt: 'vermerk-bezahlt', text: 'Mahnung als bezahlt vermerken' },
    vermerk && { akt: 'vermerk-abgeschrieben', text: 'Mahnung abschreiben' },
    istInhaber && f.art === 'ausfall' && f.status === 'offen' && { akt: 'stornieren', text: 'Ausfallrechnung stornieren' }]) };
}

// ── Zustand und Zeichnung ────────────────────────────────────────────────

/** @type {any} */
let ctx = null;
/** @type {Forderung[]} */
let alle = [];
/** @type {Map<string, string>} */
let telefone = new Map();
let abgleich = 'fehler', nurPosten = 0, ausfallFehler = false, zuzahlungExtern = false;
/** @type {string | null} */
let gewaehlt = null;
/** @type {'zutun' | 'alle' | null} */
let filter = null;
let suche = '', lauf = 0, arbeitet = false;
/** @type {ReturnType<typeof mehrMenue> | null} */
let mehr = null;

const el = (/** @type {string} */ id) => document.getElementById(id);
const heute = () => alsBerlinDatum(new Date().toISOString()) || '';
const aktuelle = () => alle.find((f) => f.schluessel === gewaehlt) || null;
const wofuer = (/** @type {Forderung} */ f) => (f.art === 'ausfall'
  ? [`Ausfallrechnung ${f.nummer || ''}`.trim(), [f.leistung, f.leistungDatum && `am ${datumDe(f.leistungDatum)}`].filter(Boolean).join(' '), f.grund && (GRUND[f.grund] || f.grund)].filter(Boolean).join('\n')
  : f.art === 'rechnung' ? `Rechnung ${f.nummer || ''}`.trim() : `Zuzahlung${f.datum ? `, Verordnung vom ${datumDe(f.datum)}` : ''}`);

/**
 * Laden und zeichnen.
 * @param {object} c
 * @param {any} c.supabase
 * @param {string} c.apiBase
 * @param {string} c.ownerId
 * @param {boolean} c.istInhaber
 * @param {(o: object) => Promise<any>} c.frage  Rückfrage-Dialog
 * @param {(text: string, art?: string) => void} c.showToast
 * @param {Function} c.starteZahlungseingang
 * @param {() => Promise<string>} c.token
 * @param {() => any} c.profile
 * @param {Function} c.kassiereZuzahlung
 * @param {Function} c.kassiereAusfall
 * @param {boolean} c.darfAkte
 * @param {(leadId: string) => any} c.oeffneAkte
 * @param {() => any} c.oeffneOffenePosten
 */
export async function ladeMahnwesen(c) {
  ctx = c;
  const liste = el('mahnwesenBody');
  if (!liste) return;
  verdrahten();
  const meiner = ++lauf;
  if (!alle.length) liste.innerHTML = hinweisHtml('Lädt …');
  const token = await sitzung();
  const hole = async (/** @type {string} */ pfad) => {
    const res = await fetch(`${c.apiBase}${pfad}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    const daten = await res.json();
    if (!Array.isArray(daten)) throw new Error('Antwort ohne Liste');
    return daten;
  };
  const [offene, ausfaelle, op] = await Promise.all([
    hole('/billing/mahnwesen/offene').catch((e) => { console.warn('[mahnwesen]', e.message); return null; }),
    hole('/billing/ausfall/list').catch((e) => { if (e.status !== 403) console.warn('[mahnwesen] Ausfallrechnungen', e.message); return e.status === 403 ? [] : null; }),
    ladeOffenePosten({ supabase: c.supabase, apiBase: c.apiBase }),
  ]);
  if (meiner !== lauf) return;
  abgleich = op.status;
  zuzahlungExtern = op.status === 'ok' && op.daten.zuzahlung_extern;
  ausfallFehler = !ausfaelle;
  alle = offene ? forderungenAus(offene, ausfaelle || [], op.status === 'ok' ? op.daten.posten : null) : [];
  nurPosten = offene && op.status === 'ok' ? nurInOffenenPosten(op.daten.posten, alle) : 0;
  const h = heute();
  const rang = (/** @type {Forderung} */ f) => { const l = lageVon(f, h); return l.rot ? 0 : l.zuTun ? 1 : 2; };
  alle.sort((a, b) => (a.faellig && b.faellig ? rang(a) - rang(b) || String(a.datum).localeCompare(String(b.datum)) : 0));
  if (filter === null && offene) filter = alle.some((f) => lageVon(f, h).zuTun) ? 'zutun' : 'alle';
  if (!aktuelle()) { gewaehlt = null; zeigePerson(el('mwGeteilt'), false); }
  zeichne(!offene, true);
  await ladeTelefone(meiner);
}

const sitzung = async () => (await ctx.supabase.auth.getSession()).data.session?.access_token || '';

/** Telefon steht nicht in der Forderung; es wird über den Patienten aus „Offene Posten" geholt. @param {number} meiner */
async function ladeTelefone(meiner) {
  const ids = [...new Set(alle.map((f) => f.posten?.patient_id).filter(Boolean))];
  const neu = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await ctx.supabase.from('leads').select('id, phone').eq('owner_id', ctx.ownerId).in('id', ids.slice(i, i + 100));
    if (error) { console.warn('[mahnwesen] Telefon', error.message); return; }
    for (const l of data || []) if (l.phone) neu.set(l.id, l.phone);
  }
  if (meiner !== lauf) return;
  telefone = neu;
  const platz = el('mwTelefon'), f = aktuelle();
  if (platz && f) platz.innerHTML = telefonHtml(f);
}

/** @param {Forderung} f */
function telefonHtml(f) {
  const t = String(telefone.get(f.posten?.patient_id) || '').trim();
  return t ? `<a href="tel:${esc(t.replace(/[^\d+]/g, ''))}">${esc(t)}</a>` : esc(f.art === 'rechnung' ? 'Rechnung' : f.art === 'ausfall' ? 'Ausfallrechnung' : 'Zuzahlung');
}

/** @param {boolean} fehler @param {boolean} [waehleErste] */
function zeichne(fehler, waehleErste = false) {
  const liste = el('mahnwesenBody'), weitere = el('ausfallBody'), leer = el('mahnwesenEmpty'), info = el('mwSummary'), afHinweis = el('ausfallEmpty'), feld = el('mwSuche');
  if (!liste || !weitere || !leer || !info || !afHinweis) return;
  const h = heute(), worte = suche.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const sichtbar = alle.filter((f) => {
    if (!worte.length) return filter !== 'zutun' || lageVon(f, h).zuTun || f.schluessel === gewaehlt;
    const text = [f.name, f.nummer, wofuer(f), lageVon(f, h).satz].join(' ').toLowerCase();
    return worte.every((w) => text.includes(w));
  });
  if (waehleErste && !gewaehlt && sichtbar[0]) gewaehlt = sichtbar[0].schluessel;
  const zeile = (/** @type {Forderung} */ f) => { const l = lageVon(f, h); return eintragHtml({ id: f.schluessel, name: f.name, rechts: fmtEur(f.betrag), unten: l.satz, rot: l.rot, aktiv: f.schluessel === gewaehlt }); };
  const faellige = sichtbar.filter((f) => f.faellig), uebrige = sichtbar.filter((f) => !f.faellig);
  liste.innerHTML = fehler ? fehlerHtml('Die offenen Forderungen konnten nicht geladen werden. Bitte Verbindung prüfen.') : faellige.map(zeile).join('');
  weitere.innerHTML = uebrige.length ? `<p class="ga-info ga-info--trenner">Weitere Ausfallrechnungen</p>${uebrige.map(zeile).join('')}` : '';
  const summe = faellige.reduce((s, f) => s + Math.round(f.betrag * 100), 0) / 100;
  info.textContent = fehler || !faellige.length ? '' : `Angezeigt: ${faellige.length === 1 ? '1 Forderung' : `${faellige.length} Forderungen`}, ${fmtEur(summe)}`;
  info.hidden = !info.textContent;
  leer.textContent = fehler || sichtbar.length ? '' : worte.length ? 'Keine Forderung passt zur Suche.' : alle.length ? 'Gerade ist nichts zu mahnen.'
    : zuzahlungExtern ? 'Keine mahnbaren Forderungen. Zuzahlungen werden in einem anderen System kassiert.' : 'Keine mahnbaren Forderungen.';
  leer.hidden = !leer.textContent;
  afHinweis.hidden = !ausfallFehler || fehler;
  const verweis = el('mwPosten');
  if (verweis) {
    verweis.hidden = !nurPosten || !!worte.length;
    verweis.innerHTML = verweis.hidden ? '' : `${nurPosten === 1 ? '1 weitere offene Zuzahlung steht' : `${nurPosten} weitere offene Zuzahlungen stehen`} nur in den <button type="button" class="ga-link" data-mw-posten>Offenen Posten</button>.`;
  }
  if (feld) feld.hidden = alle.length < SUCHE_AB && !suche;
  document.querySelectorAll('#mwFilter [data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(!worte.length && /** @type {HTMLElement} */ (b).dataset.filter === filter)));
  zeichneDetail();
}

function zeichneDetail() {
  const box = el('mwDetail');
  if (!box) return;
  const f = aktuelle();
  if (!f) { box.innerHTML = ''; return; }
  const h = heute(), lage = lageVon(f, h), hinweis = hinweisZu(f, abgleich), s = schritteVon(f, lage, ctx.istInhaber, hinweis), am = faelligAm(f), m = f.mahnung;
  if (!ctx.darfAkte) s.neben = s.neben.filter((n) => n.akt !== 'akte');
  box.innerHTML = `${zurueckHtml(TITEL)}<h2>${esc(f.name)}</h2><p class="ga-unter" id="mwTelefon">${telefonHtml(f)}</p>${paareHtml([
    ['Bitte prüfen', hinweis, true],
    [f.faellig || f.status === 'offen' ? 'Offen' : 'Betrag', f.gezahlt > 0 ? `${fmtEur(f.betrag)}, bereits gezahlt ${fmtEur(f.gezahlt)} von ${fmtEur(f.gesamt)}` : fmtEur(f.betrag)],
    ['Wofür', wofuer(f)],
    f.art !== 'zuzahlung' ? ['Rechnung vom', f.datum && datumDe(f.datum)] : ['Offen seit', f.posten?.datum && datumDe(tag(f.posten.datum))],
    [f.art === 'rechnung' ? 'Zahlbar bis' : 'Fällig laut Mahnbrief', am && datumDe(am)],
    ['Brief geht an', f.minderjaehrig && 'die gesetzliche Vertretung (Patient ist unter 18)'],
    ['Zuletzt', m && `${STUFE[m.level] || 'Mahnung'} vom ${datumDe(tag(m.sent_at))}`],
    ['Stand', lage.satz, !!lage.rot],
  ])}${knoepfeHtml(s)}`;
  mehr?.einsetzen(box);
}

function verdrahten() {
  const huelle = el('mwGeteilt');
  if (!huelle || huelle.dataset.gaVerdrahtet) return;
  verdrahteListe(huelle, { waehle: (/** @type {HTMLElement} */ z) => { gewaehlt = z.dataset.gaId || null; markiere(huelle, gewaehlt); zeichneDetail(); } });
  mehr = mehrMenue('mwMehr', () => {
    const f = aktuelle();
    return f ? schritteVon(f, lageVon(f, heute()), ctx.istInhaber, hinweisZu(f, abgleich)).mehr.map((e) => ({ text: e.text, tun: () => { ausfuehren(e.akt); } })) : [];
  });
  huelle.addEventListener('click', (e) => {
    const ziel = /** @type {HTMLElement} */ (e.target);
    if (ziel.closest('[data-hw-aktion="neu-laden"]')) { ladeMahnwesen(ctx); return; }
    if (ziel.closest('[data-mw-posten]')) { ctx.oeffneOffenePosten(); return; }
    const reiter = /** @type {HTMLElement | null} */ (ziel.closest('#mwFilter [data-filter]'));
    if (reiter) {
      filter = reiter.dataset.filter === 'alle' ? 'alle' : 'zutun';
      suche = '';
      const feld = /** @type {HTMLInputElement | null} */ (el('mwSuche'));
      if (feld) feld.value = '';
      zeichne(false, true);
      return;
    }
    const b = /** @type {HTMLElement | null} */ (ziel.closest('#mwDetail [data-ga-akt]'));
    if (b) ausfuehren(b.dataset.gaAkt || '');
  });
  el('mwSuche')?.addEventListener('input', (e) => { suche = /** @type {HTMLInputElement} */ (e.target).value; zeichne(false); });
}

/** Ein Klick, ein Lauf — auch bei Doppelklick. @param {string} akt */
async function ausfuehren(akt) {
  const f = aktuelle();
  if (!f || arbeitet) return;
  if (akt === 'akte') { ctx.oeffneAkte(f.posten?.patient_id); return; }
  arbeitet = true;
  let neuLaden = true;   // auch nach einem Fehler: Der Server kann schon geschrieben haben, sonst mahnt man dieselbe Stufe zweimal
  try {
    neuLaden = await fuehreAus(akt, f);
  } catch (e) {
    ctx.showToast(/** @type {any} */ (e)?.message || 'Das hat nicht geklappt.', 'error');
  }
  try { if (neuLaden) await ladeMahnwesen(ctx); } finally { arbeitet = false; }
}

/** @param {string} akt @param {Forderung} f @returns {Promise<boolean>} true = neu laden */
async function fuehreAus(akt, f) {
  const { apiBase, showToast, frage } = ctx;
  if (akt === 'mahnen') return mahne(f);
  if (akt === 'kassieren') {
    // Zuzahlung: Rest und Patient aus „Offene Posten"; der Dialog fragt die Zahlart und bucht den Beleg.
    const p = f.art === 'ausfall' ? { art: 'ausfall', id: f.id, betrag: f.betrag, patient: f.name } : f.posten;
    return bucheZahlung(p, ctx);
  }
  if (akt === 'drucken') {
    if (!await druckeAusfallrechnung({ apiBase, token: await sitzung(), id: f.id })) showToast('Das Druckfenster wurde blockiert. Bitte Popups erlauben.', 'error');
    return false;
  }
  if (akt === 'stornieren') {
    if (!await frage({ title: 'Ausfallrechnung stornieren', message: 'Diese Ausfallrechnung wirklich stornieren?', confirmText: 'Stornieren', cancelText: 'Abbrechen', variant: 'danger' })) return false;
    await setzeAusfallStatus({ apiBase, token: await sitzung(), id: f.id, status: 'storniert' });
    showToast('Ausfallrechnung storniert.');
    return true;
  }
  const status = akt === 'vermerk-bezahlt' ? 'bezahlt' : akt === 'vermerk-abgeschrieben' ? 'abgeschrieben' : '';
  if (!status || !f.mahnung) return false;
  const nachweis = f.art === 'rechnung' ? '' : ' Die Mahnung zählt danach nicht mehr als Nachweis gegenüber der Kasse.';
  if (!await frage(status === 'bezahlt'
    ? { title: 'Mahnung als bezahlt vermerken', message: `Das ändert nur die Mahnung. Die Zahlung wird damit nicht gebucht; dafür gibt es „Zahlung buchen".${nachweis} Das lässt sich nicht zurücknehmen.`, confirmText: 'Vermerken', cancelText: 'Abbrechen' }
    : { title: 'Mahnung abschreiben', message: `Die Mahnung wird als abgeschrieben vermerkt. Die Forderung selbst bleibt offen.${nachweis} Das lässt sich nicht zurücknehmen.`, confirmText: 'Abschreiben', cancelText: 'Abbrechen', variant: 'danger' })) return false;
  const res = await fetch(`${apiBase}/billing/mahnwesen/${f.mahnung.id}/status`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await sitzung()}` }, body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(await fehlertext(res));
  showToast(status === 'bezahlt' ? 'Mahnung als bezahlt vermerkt.' : 'Mahnung abgeschrieben.');
  return true;
}

/** @param {Response} res */
async function fehlertext(res) {
  const text = await res.text();
  try { return JSON.parse(text).error || text; } catch { return text; }
}

/** @param {Forderung} f */
async function mahne(f) {
  const { stufe } = lageVon(f, heute());
  if (!stufe) return false;
  const hinweis = hinweisZu(f, abgleich);
  if (hinweis && !await ctx.frage({ title: 'Trotzdem mahnen?', message: hinweis, confirmText: 'Trotzdem erstellen', cancelText: 'Abbrechen', variant: 'danger' })) return false;
  const w = window.open('', '_blank');
  if (!w) { ctx.showToast('Das Druckfenster wurde blockiert. Bitte Popups erlauben; es wurde keine Mahnung erstellt.', 'error'); return false; }
  try {
    w.document.write('<p style="font-family:sans-serif;padding:24px">Der Brief wird erstellt …</p>');
    const res = await fetch(`${ctx.apiBase}/billing/mahnwesen/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await sitzung()}` },
      body: JSON.stringify({ [f.art === 'rechnung' ? 'invoiceId' : f.art === 'ausfall' ? 'ausfallrechnungId' : 'prescriptionId']: f.id, level: stufe }),
    });
    if (!res.ok) throw new Error(await fehlertext(res));
    const html = await res.text();
    w.document.open(); w.document.write(html); w.document.close();
    w.onload = () => w.print();
  } catch (e) { w.close(); throw e; }
  ctx.showToast(`${STUFE[stufe]} erstellt.`);
  return true;
}
