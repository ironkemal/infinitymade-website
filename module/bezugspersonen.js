/**
 * bezugspersonen.js — Eltern, Vertretung und Ansprechpersonen eines Patienten (E17/S9a, Tabelle `patient_bezugspersonen`, 0197).
 *
 * Warum: In der Ergotherapie und Logopädie sind viele Patienten Kinder oder leben im Heim. Wer angerufen wird, wer
 * abholt und wer auf der Verordnung unterschreibt, stand bisher nur in Notizen.
 * Grenzen: Angaben der Praxis, kein geprüftes Sorgerecht. Keine automatische Nachricht an diese Personen.
 * Erste Verwendung: patientenkarte.js (Kopf der Akte), termin-aktionen.js (Kontakt am Termin).
 */
import { esc } from './start-aufgaben.js?v=20261225bt2';

/** @typedef {{ id?: string, name: string, rolle: string, vertretungsberechtigt: string, abholberechtigt: boolean, telefon: string|null, email: string|null }} Bezugsperson */

/** Schlüssel wie im CHECK der Tabelle. @type {Record<string, string>} */
export const ROLLEN = {
  mutter: 'Mutter', vater: 'Vater', sorgeberechtigt: 'Sorgeberechtigte Person', vormund: 'Vormund',
  rechtliche_betreuung: 'Rechtliche Betreuung', angehoerig: 'Angehörige Person', pflegeperson: 'Pflegeperson',
  einrichtung: 'Ansprechperson der Einrichtung', sonstige: 'Sonstige Person',
};
/** @type {Record<string, string>} */
const VERTRETUNG = { ungeklaert: 'noch nicht geklärt', ja: 'ja, laut Angabe', nein: 'nein' };
const SPALTEN = 'id, name, rolle, vertretungsberechtigt, abholberechtigt, telefon, email';

/** Fachbereiche mit diesem Block. @param {string} sektor */
export const hatBezugspersonen = (sektor) => sektor === 'ergotherapie' || sektor === 'logopaedie';

/**
 * Eingabe säubern und prüfen. Pflicht sind nur Name und Rolle (Datenminimierung).
 * @param {Record<string, unknown>} roh
 * @returns {{ werte: Bezugsperson, fehler: { feld: string, text: string } | null }}
 */
export function pruefeBezugsperson(roh) {
  const t = (/** @type {unknown} */ w) => String(w ?? '').replace(/\s+/g, ' ').trim();
  const werte = {
    name: t(roh.name), rolle: t(roh.rolle), vertretungsberechtigt: t(roh.vertretungsberechtigt) || 'ungeklaert',
    abholberechtigt: roh.abholberechtigt === true, telefon: t(roh.telefon) || null, email: t(roh.email) || null,
  };
  const fehler = !werte.name || werte.name.length > 120 ? { feld: 'name', text: 'Bitte einen Namen mit höchstens 120 Zeichen eintragen.' }
    : !Object.hasOwn(ROLLEN, werte.rolle) ? { feld: 'rolle', text: 'Bitte auswählen, in welcher Beziehung die Person steht.' }
      : !Object.hasOwn(VERTRETUNG, werte.vertretungsberechtigt) ? { feld: 'vertretungsberechtigt', text: 'Bitte eine Angabe zur Vertretung auswählen.' }
        : werte.telefon && (werte.telefon.length > 40 || !/\d{3}/.test(werte.telefon)) ? { feld: 'telefon', text: 'Bitte die Telefonnummer prüfen.' }
          : werte.email && (werte.email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(werte.email)) ? { feld: 'email', text: 'Bitte die E-Mail-Adresse prüfen.' }
            : null;
  return { werte, fehler };
}

/** Anklickbare Nummer. @param {string|null|undefined} nr */
const ruf = (nr) => (nr ? `<a href="tel:${esc(String(nr).replace(/[^\d+]/g, ''))}">${esc(nr)}</a>` : '');

/** @param {any} sb @param {string} ownerId @param {string} leadId @returns {Promise<Bezugsperson[]>} */
async function lade(sb, ownerId, leadId) {
  const { data, error } = await sb.from('patient_bezugspersonen').select(SPALTEN)
    .eq('owner_id', ownerId).eq('lead_id', leadId).order('created_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

/** @param {Bezugsperson} p */
function personHtml(p) {
  const zusatz = [
    p.vertretungsberechtigt === 'ja' ? 'Vertretung laut Angabe' : p.vertretungsberechtigt === 'ungeklaert' ? 'Vertretung noch nicht geklärt' : '',
    p.abholberechtigt ? 'darf abholen' : '',
  ].filter(Boolean).join(' · ');
  return `<li class="bezug-person">
    <div class="bezug-wer"><strong>${esc(p.name)}</strong> <span>${esc(ROLLEN[p.rolle] || p.rolle)}</span>${zusatz ? `<small>${esc(zusatz)}</small>` : ''}</div>
    <div class="bezug-kontakt">${[ruf(p.telefon), p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : ''].filter(Boolean).join('<br>')}</div>
    <div class="bezug-tun"><button type="button" class="btn-ghost" data-bezug-aendern="${esc(p.id)}" aria-label="${esc(p.name)} bearbeiten">Bearbeiten</button>
      <button type="button" class="btn-ghost" data-bezug-weg="${esc(p.id)}" aria-label="${esc(p.name)} entfernen">Entfernen</button></div></li>`;
}

/** @param {Bezugsperson|null} p */
function formHtml(p) {
  const wahl = (/** @type {Record<string, string>} */ liste, /** @type {string} */ wert) =>
    Object.entries(liste).map(([k, text]) => `<option value="${k}"${k === wert ? ' selected' : ''}>${text}</option>`).join('');
  return `<form class="bezug-form" novalidate>
    <label for="bezugName">Name <span class="req">*</span></label><input class="form-input" id="bezugName" name="name" maxlength="120" autocomplete="off" value="${esc(p?.name || '')}">
    <label for="bezugRolle">Beziehung <span class="req">*</span></label><select class="form-select" id="bezugRolle" name="rolle"><option value="">Bitte wählen</option>${wahl(ROLLEN, p?.rolle || '')}</select>
    <label for="bezugTelefon">Telefon</label><input class="form-input" id="bezugTelefon" name="telefon" type="tel" maxlength="40" autocomplete="off" value="${esc(p?.telefon || '')}">
    <label for="bezugEmail">E-Mail</label><input class="form-input" id="bezugEmail" name="email" type="email" maxlength="200" autocomplete="off" value="${esc(p?.email || '')}">
    <label for="bezugVertretung">Darf die Person rechtlich vertreten?</label><select class="form-select" id="bezugVertretung" name="vertretungsberechtigt">${wahl(VERTRETUNG, p?.vertretungsberechtigt || 'ungeklaert')}</select>
    <label class="bezug-haken"><input type="checkbox" name="abholberechtigt"${p?.abholberechtigt ? ' checked' : ''}> Darf den Patienten abholen</label>
    <p class="bezug-fehler" id="bezugFehler" role="alert" hidden></p>
    <div class="bezug-knoepfe"><button type="submit" class="btn-primary">Speichern</button><button type="button" class="btn-ghost" data-bezug-abbruch>Abbrechen</button></div></form>`;
}

/**
 * Block unter den Stammdaten der Akte. Ein Wechsel des Patienten verwirft laufende Antworten.
 * @param {HTMLElement|null} nach  Element, hinter dem der Block steht (#pdInfoGrid)
 * @param {{ sb: any, ownerId: string, leadId: string, alter: number|null, melde?: (t: string, art?: string) => void, bestaetige?: (o: any) => Promise<boolean> }|null} d  null = Block entfernen
 */
export async function zeigeBezugspersonen(nach, d) {
  document.getElementById('pdBezug')?.remove();
  if (!nach || !d) return;
  const block = document.createElement('section');
  block.id = 'pdBezug';
  block.className = 'bezug';
  block.setAttribute('aria-labelledby', 'pdBezugTitel');
  nach.after(block);
  const offen = () => block.isConnected;
  /** @type {Bezugsperson[]} */ let liste = [];

  const zeichne = (/** @type {Bezugsperson|null|undefined} */ form = undefined) => {
    const hinweis = d.alter !== null && d.alter < 10
      ? '<p class="bezug-hinweis">Unter 10 Jahren unterschreibt die Verordnung eine Vertretung oder Betreuungsperson, nie die Praxis. Hat das Kind selbst unterschrieben, bestätigt eine erwachsene Person einmal am Ende der Serie.</p>' : '';
    block.innerHTML = `<div class="bezug-kopf"><h3 id="pdBezugTitel">Eltern und Ansprechpersonen</h3>${form === undefined ? '<button type="button" class="btn-ghost" data-bezug-neu>Person hinzufügen</button>' : ''}</div>${hinweis}
      ${liste.length ? `<ul class="bezug-liste">${liste.map(personHtml).join('')}</ul>` : form === undefined ? '<p class="bezug-leer">Noch niemand eingetragen.</p>' : ''}${form === undefined ? '' : formHtml(form)}`;
    if (form !== undefined) {
      block.querySelectorAll('.bezug-tun').forEach((e) => e.remove());   // eine Sache zur Zeit
      const f = /** @type {HTMLFormElement} */ (block.querySelector('form'));
      f.addEventListener('submit', (e) => { e.preventDefault(); speichere(f, form?.id); });
      /** @type {HTMLElement|null} */ (f.querySelector('#bezugName'))?.focus();
    }
  };

  const neuLaden = async () => {
    try { liste = await lade(d.sb, d.ownerId, d.leadId); if (offen()) zeichne(); }
    catch (err) {
      console.error('[bezugspersonen] laden:', err);
      if (offen()) block.innerHTML = '<div class="bezug-kopf"><h3 id="pdBezugTitel">Eltern und Ansprechpersonen</h3></div><p class="bezug-fehler" role="alert">Konnte nicht geladen werden.</p><button type="button" class="btn-ghost" data-bezug-laden>Erneut laden</button>';
    }
  };

  async function speichere(/** @type {HTMLFormElement} */ f, /** @type {string|undefined} */ id) {
    const fd = new FormData(f), box = /** @type {HTMLElement} */ (f.querySelector('#bezugFehler'));
    const { werte, fehler } = pruefeBezugsperson({ ...Object.fromEntries(fd), abholberechtigt: fd.has('abholberechtigt') });
    f.querySelectorAll('[aria-invalid]').forEach((e) => { e.removeAttribute('aria-invalid'); e.removeAttribute('aria-describedby'); });
    if (fehler) {
      const feld = /** @type {HTMLElement} */ (f.elements.namedItem(fehler.feld));
      box.textContent = fehler.text; box.hidden = false;
      feld.setAttribute('aria-invalid', 'true'); feld.setAttribute('aria-describedby', 'bezugFehler'); feld.focus();
      return;
    }
    const knopf = /** @type {HTMLButtonElement} */ (f.querySelector('[type=submit]'));
    if (knopf.disabled) return;
    knopf.disabled = true; box.hidden = true;
    const t = d.sb.from('patient_bezugspersonen');
    const { data, error } = await (id ? t.update(werte).eq('id', id).eq('owner_id', d.ownerId) : t.insert({ ...werte, owner_id: d.ownerId, lead_id: d.leadId })).select('id');
    if (error || !data?.length) {
      console.error('[bezugspersonen] speichern:', error);
      knopf.disabled = false; box.textContent = 'Nicht gespeichert. Ihre Eingaben stehen noch hier, bitte erneut versuchen.'; box.hidden = false;
      return;
    }
    d.melde?.('Gespeichert.');
    await neuLaden();
  }

  block.addEventListener('click', async (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest('button');
    if (!b) return;
    if (b.dataset.bezugNeu !== undefined) zeichne(null);
    else if (b.dataset.bezugAbbruch !== undefined) { zeichne(); /** @type {HTMLElement|null} */ (block.querySelector('[data-bezug-neu]'))?.focus(); }
    else if (b.dataset.bezugLaden !== undefined) neuLaden();
    else if (b.dataset.bezugAendern) zeichne(liste.find((p) => p.id === b.dataset.bezugAendern) || null);
    else if (b.dataset.bezugWeg) {
      const p = liste.find((x) => x.id === b.dataset.bezugWeg);
      if (!p || !await d.bestaetige?.({ title: 'Person entfernen', message: `${p.name} wird bei diesem Patienten gelöscht.`, confirmText: 'Entfernen', variant: 'danger' })) return;
      const { data, error } = await d.sb.from('patient_bezugspersonen').delete().eq('id', p.id).eq('owner_id', d.ownerId).select('id');
      if (error || !data?.length) { console.error('[bezugspersonen] entfernen:', error); d.melde?.('Nicht entfernt. Bitte erneut versuchen.', 'error'); return; }
      await neuLaden();
    }
  });
  await neuLaden();
}

/**
 * Kontakte am Termin: Name, Beziehung und Nummer zum Antippen. Ohne Eintrag bleibt der Bereich leer.
 * @param {HTMLElement|null} nach  Element, hinter dem die Zeilen stehen
 * @param {{ sb: any, ownerId: string, leadId: string }|null} d  null = entfernen
 */
export async function zeigeBezugAmTermin(nach, d) {
  document.getElementById('bkBezug')?.remove();
  if (!nach || !d) return;
  const box = document.createElement('div');
  box.id = 'bkBezug';
  box.className = 'bezug-termin';
  box.hidden = true;
  nach.after(box);
  try {
    const liste = (await lade(d.sb, d.ownerId, d.leadId)).filter((p) => p.telefon);
    if (!box.isConnected || !liste.length) return;
    box.innerHTML = `<div class="bezug-termin-titel">Eltern und Ansprechpersonen</div>${liste.map((p) => `<div>${esc(p.name)} <span>(${esc(ROLLEN[p.rolle] || p.rolle)})</span> ${ruf(p.telefon)}</div>`).join('')}`;
    box.hidden = false;
  } catch (err) { console.error('[bezugspersonen] Termin:', err); }
}
