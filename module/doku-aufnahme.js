/**
 * doku-aufnahme.js — Kopf der Dokumentation: was bei der Aufnahme erhoben wurde, in wenigen Zeilen.
 *
 * Warum (31.12.2026): Die Dokumentation soll von der Aufnahme bis zum letzten Termin in einem Zug lesbar sein. Gezeigt wird
 * nur, was schon in Verordnung, Anamnese und Befund steht; gepflegt wird es weiter dort. Keine Wertung (MDR).
 *
 * Rechte: Gelesen wird nur, wessen Reiter dieses Konto in der Akte sieht. Die Ergo-Warnzeichen kommen schon von
 * `ladeFuerTerminkarte` ohne Klartext. Erste Verwendung: behandlungsdoku.js.
 */
'use strict';

import { befundListenZeile, ladeBefundStand } from './physio-befund.js?v=20261231f';
import { ladeFuerTerminkarte } from './anamnese-beschwerden.js?v=20261229e13';
import { darfWarnzeichen, fachbereichAusSektor } from './anamnese-formulare.js?v=20261229e4b';
import { alsBerlinDatum } from './berlin-datum.js';
import { datumDe } from './datum.js?v=20261001a';

/** @typedef {{ label: string, text: string, reiter: string, datum?: string }} Zeile */

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Sieht dieses Konto den Reiter? Gesperrte und nicht passende Reiter sind ausgeblendet. @param {string} name */
const reiterDa = (name) => {
  const r = /** @type {HTMLElement|null} */ (document.querySelector(`.pd-tab[data-tab="${name}"]`));
  return !!r && !r.hidden && r.style.display !== 'none';
};

/** @param {any} befund */
function befundText(befund) {
  const z = befundListenZeile(befund), b = befund.daten?.bericht || {};
  const probleme = Array.isArray(b.betaetigungsprobleme) ? b.betaetigungsprobleme.filter(Boolean).join(', ') : '';
  return [z.regionenStr, z.nrsStr, probleme].filter(Boolean).join(' · ') || 'erfasst';
}
/** @param {any} befund */
const zielText = (befund) => (Array.isArray(befund?.daten?.bericht?.ziele) ? befund.daten.bericht.ziele : []).map((/** @type {any} */ z) => z?.text).filter(Boolean).join(' · ');

/**
 * Zeilen der Aufnahme. Leere Angaben fehlen; nur bei Allergien steht „nicht erfasst“, damit niemand „keine“ liest.
 * @param {{ anamnese: any|null, befunde: any[], verordnung: any|null }} d
 * @returns {Zeile[]}
 */
export function aufnahmeZeilen({ anamnese, befunde, verordnung }) {
  /** @type {Zeile[]} */
  const zeilen = [];
  const dazu = (/** @type {string} */ label, /** @type {any} */ text, /** @type {string} */ reiter, datum = '') => { if (String(text || '').trim()) zeilen.push({ label, text: String(text).trim(), reiter, datum }); };
  if (verordnung) dazu('Diagnose', [verordnung.icd10, verordnung.diagnose_freitext, verordnung.diagnosegruppe && `Diagnosegruppe ${verordnung.diagnosegruppe}`].filter(Boolean).join(' · '), 'rezepte');
  if (anamnese) {
    const am = anamnese.created_at ? alsBerlinDatum(anamnese.created_at) : '';
    dazu('Anamnese', [anamnese.hauptbeschwerde, anamnese.schmerz_skala == null ? '' : `Schmerz ${anamnese.schmerz_skala}/10`].filter(Boolean).join(' · '), 'anamnese', am);
    dazu('Vorerkrankungen', anamnese.vorerkrankungen, 'anamnese');
    dazu('Medikamente', anamnese.medikamente, 'anamnese');
    if (anamnese.klinisch) dazu('Allergien', anamnese.allergien || 'nicht erfasst', 'anamnese');
  }
  const erst = [...befunde].filter((b) => b.befundart === 'erst').sort((a, b) => String(b.befund_datum).localeCompare(String(a.befund_datum)))[0];
  if (erst) {
    dazu('Aufnahmebefund', befundText(erst), 'befund', erst.befund_datum);
    dazu('Ziel', zielText(erst), 'befund');
  }
  return zeilen;
}

/** Zwischen- und Abschlussbefunde als eigene Zeilen im Ablauf. @param {any[]} befunde */
export const befundPunkte = (befunde) => befunde.filter((b) => b.befundart !== 'erst' && b.befund_datum)
  .map((b) => ({ datum: String(b.befund_datum).slice(0, 10), titel: befundListenZeile(b).artLabel, text: befundText(b) }));

/**
 * Wirft nie. `fehler`: mindestens eine Quelle war nicht lesbar — dann nie „noch nichts erfasst“ anzeigen.
 * @param {any} sb @param {{ ownerId: string, leadId: string, sektor?: string, profil?: any }} o
 */
export async function ladeAufnahme(sb, { ownerId, leadId, sektor, profil }) {
  const darf = { anamnese: reiterDa('anamnese'), befund: reiterDa('befund'), rezepte: reiterDa('rezepte') };
  const fb = fachbereichAusSektor(sektor);
  const sicher = async (/** @type {() => PromiseLike<any>} */ f) => { try { return { wert: await f(), fehler: false }; } catch { return { wert: null, fehler: true }; } };
  const oderWurf = (/** @type {any} */ r) => { if (r?.error) throw r.error; return r?.data ?? null; };
  const [anamnese, befund, verordnung] = await Promise.all([
    darf.anamnese ? sicher(async () => oderWurf(await ladeFuerTerminkarte(sb, leadId, fb, { ownerId, behandler: darfWarnzeichen(profil) }))) : { wert: null, fehler: false },
    darf.befund ? sicher(() => ladeBefundStand(sb, { ownerId, leadId })) : { wert: null, fehler: false },
    darf.rezepte ? sicher(async () => oderWurf(await sb.from('prescriptions').select('id, icd10, diagnose_freitext, diagnosegruppe, status, created_at')
      .eq('owner_id', ownerId).eq('patient_id', leadId).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(1).maybeSingle())) : { wert: null, fehler: false },
  ]);
  const befunde = befund.wert?.befunde || [];
  const a = anamnese.wert ? { ...anamnese.wert, klinisch: 'allergien' in anamnese.wert } : null;
  return { darf, fehler: anamnese.fehler || befund.fehler || verordnung.fehler, zeilen: aufnahmeZeilen({ anamnese: a, befunde, verordnung: verordnung.wert }), punkte: befundPunkte(befunde) };
}

/** @param {Awaited<ReturnType<typeof ladeAufnahme>>|null} d */
export function aufnahmeHtml(d) {
  if (!d || !(d.darf.anamnese || d.darf.befund)) return '';
  const hat = (/** @type {string} */ r) => d.zeilen.some((z) => z.reiter === r);
  const knopf = (/** @type {string} */ reiter, /** @type {string} */ text) => `<button type="button" class="btn-ghost btn-sm" data-doku="reiter" data-id="${reiter}">${text}</button>`;
  const fehlt = d.fehler ? [] : [d.darf.anamnese && !hat('anamnese') ? 'Anamnese' : '', d.darf.befund && !hat('befund') ? 'Aufnahmebefund' : ''].filter(Boolean);
  return `<section class="doku-aufnahme"><h4>Aufnahme</h4>
    ${d.zeilen.length ? `<dl>${d.zeilen.map((z) => `<div><dt>${esc(z.label)}</dt><dd>${esc(z.text)}${z.datum ? ` <span class="doku-meta">${esc(datumDe(z.datum, ''))}</span>` : ''}</dd></div>`).join('')}</dl>` : ''}
    ${d.fehler ? '<p class="doku-meta" role="status">Ein Teil der Aufnahme konnte nicht geladen werden.</p>' : ''}
    ${fehlt.length ? `<p class="doku-meta">Noch nicht erfasst: ${fehlt.join(' und ')}.</p>` : ''}
    <span class="doku-aktionen">${d.darf.anamnese ? knopf('anamnese', 'Anamnese öffnen') : ''}${d.darf.befund ? knopf('befund', 'Befunde öffnen') : ''}</span></section>`;
}
