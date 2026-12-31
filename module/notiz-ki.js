/**
 * notiz-ki.js — „Mit KI verbessern“ (Stern-Knopf) an Behandlungsnotizen (27.12.2026).
 *
 * Warum: diktierte Notizen sind ungeordnet. Ablauf: Pflichtvorschau (ki-client.js) → Vorschlag neben dem Original,
 * jede Änderung markiert → ausdrückliches Übernehmen. Gespeichert wird nie automatisch.
 * „Kürzen“ (31.12.2026) ordnet ein Diktat Abschnitten zu und lässt weg, was nicht zur Behandlung gehört. Der Rohtext bleibt bis zum
 * Schließen des Fensters daneben stehen und wird nirgends gespeichert.
 * Wird nur geladen, wenn der Server `capabilities.notizKorrektur` meldet (Testkonten, ki-notiz-freigabe.js).
 */
import { requestKiTask, createKiSourceGuard } from './ki-client.js?v=20261231k3';

export const NOTIZ_KI_HINWEIS = 'Korrigiert Rechtschreibung, Grammatik und Satzbau. Der Text wird dafür maskiert an Microsoft Azure (EU) übermittelt. Diagnosen und Beschwerden bleiben lesbar.';
// Die Aufgabe ist überall nur für Tests frei (S-109). Der Hinweis steht deshalb immer da, die Bestätigung kommt vor dem ersten Lauf.
export const NOTIZ_KI_NUR_TEST = 'Testfunktion: Nur mit erfundenen Patienten verwenden, keine echten oder umbenannten Fälle.';
let nurErfundeneBestaetigt = false;
export const NOTIZ_KI_PRUEFEN = 'KI-Vorschlag. Bitte mit dem Original vergleichen, besonders Diagnosen, Seitenangaben, Zahlen und Verneinungen. Gespeichert wird erst, wenn Sie übernehmen und speichern.';
export const NOTIZ_KI_KUERZEN = 'KI-Entwurf. Bitte jede Angabe mit dem Rohtext vergleichen, besonders Seitenangaben, Zahlen und Verneinungen. Gespeichert wird erst, wenn Sie übernehmen und speichern.';
const MAX_ZEICHEN = 4000;
const RE_UUID = /^[0-9a-f-]{36}$/i;
const STERN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M10 3l1.9 5.1L17 10l-5.1 1.9L10 17l-1.9-5.1L3 10l5.1-1.9z"/><path d="M18.5 14l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z"/></svg>';

/**
 * Wortweiser Vergleich (längste gemeinsame Folge). Leerraum zählt nicht als Änderung.
 * @param {string} alt @param {string} neu
 * @returns {{ alt: Array<{ t: string, x: boolean }>, neu: Array<{ t: string, x: boolean }> }}
 */
export function wortVergleich(alt, neu) {
  const a = alt.split(/(\s+)/).filter(Boolean), b = neu.split(/(\s+)/).filter(Boolean);
  const wa = a.filter((t) => t.trim()), wb = b.filter((t) => t.trim());
  const l = Array.from({ length: wa.length + 1 }, () => new Uint16Array(wb.length + 1));
  for (let i = wa.length - 1; i >= 0; i--) for (let j = wb.length - 1; j >= 0; j--) l[i][j] = wa[i] === wb[j] ? l[i + 1][j + 1] + 1 : Math.max(l[i + 1][j], l[i][j + 1]);
  const ga = new Set(), gb = new Set();
  for (let i = 0, j = 0; i < wa.length && j < wb.length;) {
    if (wa[i] === wb[j]) { ga.add(i++); gb.add(j++); } else if (l[i + 1][j] >= l[i][j + 1]) i++; else j++;
  }
  const mit = (/** @type {string[]} */ liste, /** @type {Set<any>} */ gleich) => { let n = 0; return liste.map((t) => ({ t, x: Boolean(t.trim()) && !gleich.has(n++) })); };
  return { alt: mit(a, ga), neu: mit(b, gb) };
}

/**
 * @param {any} feld Textarea
 * @param {{ getToken: () => Promise<string | null | undefined>, apiBase?: string, zielSchluessel?: () => string, document?: Document, requestKiTask?: typeof requestKiTask, [k: string]: any }} deps
 */
export function haengeNotizKiAn(feld, deps) {
  if (!feld || feld.tagName !== 'TEXTAREA') return;
  feld._notizKi?.dispose();
  const doc = deps.document || feld.ownerDocument;
  const ziel = () => String(deps.zielSchluessel?.() ?? '');
  const neu = (/** @type {string} */ tag, text = '', css = '') => { const e = doc.createElement(tag); if (text) e.textContent = text; if (css) e.style.cssText = css; return /** @type {any} */ (e); };
  const knopf = (/** @type {string} */ text, /** @type {string} */ klasse, /** @type {() => void} */ tun) => {
    const b = neu('button', text, 'min-height:40px;'); b.type = 'button'; b.className = klasse; b.addEventListener('click', tun); return b;
  };

  const wurzel = neu('div', '', 'margin-top:8px;display:flex;flex-direction:column;gap:8px;color:var(--text-main);');
  wurzel.className = 'notiz-ki';
  const start = knopf('Mit KI verbessern', 'btn-ghost btn-sm', () => { starte(); });
  start.style.cssText += 'align-self:flex-start;display:inline-flex;align-items:center;gap:8px;';
  start.insertAdjacentHTML?.('afterbegin', STERN);
  // Ohne Patient kann der Server dessen Namen nicht schwärzen, deshalb nur an Feldern mit Akte oder Termin.
  const kurz = deps.darfGliedern && feld._abschnitte && RE_UUID.test(ziel()) ? knopf('Kürzen und in Abschnitte ordnen', 'btn-ghost btn-sm', () => { starte(true); }) : null;
  const leiste0 = neu('div', '', 'display:flex;flex-wrap:wrap;gap:8px;');
  leiste0.append(...(kurz ? [start, kurz] : [start]));
  const hinweis = neu('p', `${NOTIZ_KI_NUR_TEST} ${NOTIZ_KI_HINWEIS}`, 'margin:0;font-size:12.5px;line-height:1.45;color:var(--text-muted);');
  const status = neu('p', '', 'margin:0;font-size:13px;line-height:1.45;');
  status.setAttribute('role', 'status');
  const ergebnis = neu('div');
  wurzel.append(leiste0, hinweis, status, ergebnis);
  feld.insertAdjacentElement('afterend', wurzel);

  let lauf = 0;
  const melde = (text = '', fehler = false) => { status.textContent = text; status.style.color = fehler ? 'var(--danger,#b91c1c)' : 'var(--text-muted)'; };
  const setze = (/** @type {string} */ text) => { feld.value = text; feld.dispatchEvent(new Event('input', { bubbles: true })); };

  async function starte(kuerzen = false) {
    const original = String(feld.value || ''), schluessel = ziel();
    ergebnis.replaceChildren();
    if (feld.disabled) return;
    if (!original.trim()) { melde('Bitte zuerst eine Notiz eingeben.', true); return; }
    if (original.length > MAX_ZEICHEN) { melde(`Die Notiz ist zu lang. Möglich sind ${MAX_ZEICHEN} Zeichen.`, true); return; }
    if (!nurErfundeneBestaetigt) {
      melde('Sind auf diesem Testzugang ausschließlich erfundene Patienten erfasst? Echte Patientendaten, auch umbenannte, dürfen hier nicht an die KI.');
      const ja = knopf('Ja, nur erfundene Patienten', 'btn-primary btn-sm', () => { nurErfundeneBestaetigt = true; ergebnis.replaceChildren(); melde(); starte(kuerzen); });
      ja.style.alignSelf = 'flex-start'; ergebnis.append(ja); ja.focus();
      return;
    }
    const meiner = ++lauf;
    const guard = createKiSourceGuard([feld], () => [feld.value, ziel()]);
    const veraltet = () => meiner !== lauf || !wurzel.isConnected || guard.isSourceEdited();
    start.disabled = true; if (kurz) kurz.disabled = true;
    melde('Vorschau wird vorbereitet …');
    try {
      const res = await (deps.requestKiTask || requestKiTask)('notiz-korrektur', kuerzen ? { text: original, modus: 'gliedern', bezug_id: schluessel } : { text: original }, {
        ...deps, fokusZurueck: kuerzen && kurz ? kurz : start, isSourceEdited: veraltet, onKiGesendet: () => { if (meiner === lauf) melde(kuerzen ? 'Die KI kürzt den Text …' : 'Die KI überarbeitet den Text …'); }
      });
      if (meiner !== lauf) return;
      if (veraltet()) { melde('Notiz oder Patient wurde inzwischen gewechselt. Der Vorschlag wurde verworfen.'); return; }
      const text = String(res.text || '');
      if (text.trim() === original.trim()) { melde('Keine sprachlichen Änderungen nötig.'); return; }
      melde();
      if (kuerzen) zeigeKurz(original, text, schluessel, Array.isArray(res.fehlt) ? res.fehlt.map(String) : []); else zeige(original, text, schluessel);
    } catch (/** @type {any} */ err) {
      if (meiner !== lauf) return;
      if (err?.canceled) melde('Abgebrochen. Es wurden keine Daten an den KI-Dienst übertragen.');
      else if (err?.status === 502) melde('Kein brauchbarer Vorschlag: Er blieb aus oder hätte den Inhalt verändern können. Ihre Notiz ist unverändert.', true);
      else melde(err?.message || 'Die Überarbeitung ist gerade nicht möglich. Ihre Notiz ist unverändert.', true);
    } finally {
      guard.dispose();
      if (meiner === lauf) { start.disabled = false; if (kurz) kurz.disabled = false; }
    }
  }

  /** @param {string} original @param {string} text @param {string} schluessel */
  function zeige(original, text, schluessel) {
    const v = wortVergleich(original, text);
    const spalte = (/** @type {string} */ titel, /** @type {Array<{ t: string, x: boolean }>} */ teile, /** @type {string} */ tag) => {
      const s = neu('div', '', 'min-width:0;');
      const p = neu('div', '', 'white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.55;');
      for (const { t, x } of teile) p.append(x ? neu(tag, t, 'background:var(--primary-dim,rgba(37,99,235,.14));color:var(--text-main);border-radius:3px;padding:0 2px;') : doc.createTextNode(t));
      s.append(neu('strong', titel, 'display:block;font-size:12.5px;margin-bottom:4px;'), p);
      return s;
    };
    const karte = neu('div', '', 'border:1px solid var(--border);border-radius:10px;padding:12px;background:var(--bg-card-solid);display:flex;flex-direction:column;gap:12px;');
    const raster = neu('div', '', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px;');
    raster.append(spalte('Original', v.alt, 'del'), spalte('Vorschlag', v.neu, 'ins'));
    const leiste = neu('div', '', 'display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;');
    leiste.append(
      knopf('Verwerfen', 'btn-ghost btn-sm', () => { ergebnis.replaceChildren(); start.focus(); }),
      knopf('Übernehmen', 'btn-primary btn-sm', () => {
        ergebnis.replaceChildren();
        if (feld.disabled || feld.value !== original || ziel() !== schluessel) { melde('Notiz oder Patient wurde inzwischen gewechselt. Der Vorschlag wurde verworfen.'); return; }
        setze(text);
        melde('Übernommen, aber noch nicht gespeichert.');
        const zurueck = knopf('Rückgängig', 'btn-ghost btn-sm', () => {
          ergebnis.replaceChildren();
          if (feld.value !== text || ziel() !== schluessel) { melde('Der Text wurde danach geändert und bleibt deshalb stehen.'); return; }
          setze(original); melde('Ihr ursprünglicher Text ist wieder da.');
        });
        ergebnis.append(zurueck); zurueck.focus();
      })
    );
    karte.append(neu('p', NOTIZ_KI_PRUEFEN, 'margin:0;font-size:13px;line-height:1.45;'), raster, leiste);
    ergebnis.replaceChildren(karte);
  }

  /** Rohtext und Entwurf nebeneinander; nach dem Übernehmen bleibt der Rohtext zum Nachlesen. @param {string} original @param {string} text @param {string} schluessel @param {string[]} fehlt */
  function zeigeKurz(original, text, schluessel, fehlt) {
    const block = (/** @type {string} */ titel, /** @type {string} */ inhalt) => {
      const s = neu('div', '', 'min-width:0;');
      s.append(neu('strong', titel, 'display:block;font-size:12.5px;margin-bottom:4px;'), neu('div', inhalt, 'white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.55;'));
      return s;
    };
    const karte = neu('div', '', 'border:1px solid var(--border);border-radius:10px;padding:12px;background:var(--bg-card-solid);display:flex;flex-direction:column;gap:12px;');
    const raster = neu('div', '', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px;');
    raster.append(block('KI-Entwurf', text), block('Rohtext (Entwurf)', original));
    const leiste = neu('div', '', 'display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;');
    leiste.append(
      knopf('Verwerfen', 'btn-ghost btn-sm', () => { ergebnis.replaceChildren(); (kurz || start).focus(); }),
      knopf('Übernehmen', 'btn-primary btn-sm', () => {
        ergebnis.replaceChildren();
        if (feld.disabled || feld.value !== original || ziel() !== schluessel) { melde('Notiz oder Patient wurde inzwischen gewechselt. Der Vorschlag wurde verworfen.'); return; }
        setze(text);
        melde('Übernommen, aber noch nicht gespeichert.');
        const roh = neu('details', '', 'border:1px solid var(--border);border-radius:10px;padding:8px 12px;');
        roh.append(neu('summary', 'Rohtext (Entwurf), wird nicht gespeichert', 'cursor:pointer;font-size:13px;color:var(--text-muted);'), neu('div', original, 'white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.55;margin-top:6px;'));
        const zurueck = knopf('Rohtext zurückholen', 'btn-ghost btn-sm', () => {
          ergebnis.replaceChildren();
          if (feld.value !== text || ziel() !== schluessel) { melde('Der Text wurde danach geändert und bleibt deshalb stehen.'); return; }
          setze(original); melde('Ihr ursprünglicher Text ist wieder da.');
        });
        zurueck.style.alignSelf = 'flex-start';
        ergebnis.append(roh, zurueck); zurueck.focus();
      })
    );
    karte.append(neu('p', NOTIZ_KI_KUERZEN, 'margin:0;font-size:13px;line-height:1.45;'), raster);
    if (fehlt.length) {
      const weg = neu('div', '', 'min-width:0;');
      const ul = neu('ul', '', 'margin:4px 0 0;padding-left:18px;font-size:13px;line-height:1.5;overflow-wrap:anywhere;');
      for (const s of fehlt) ul.append(neu('li', s));
      weg.append(neu('strong', 'Nicht oder nur teilweise übernommen', 'font-size:12.5px;'), ul);
      karte.append(weg);
    }
    karte.append(leiste);
    ergebnis.replaceChildren(karte);
  }

  // Patientenwechsel leert das Feld ohne input-Ereignis: ein alter Vorschlag darf dann nicht stehen bleiben.
  const uhr = setInterval(() => {
    if (!wurzel.isConnected) { dispose(); return; }
    if (ziel() !== stand) { stand = ziel(); lauf++; start.disabled = false; if (kurz) kurz.disabled = false; ergebnis.replaceChildren(); melde(); }
  }, 400);
  let stand = ziel();
  function dispose() { clearInterval(uhr); lauf++; wurzel.remove(); if (feld._notizKi?.dispose === dispose) feld._notizKi = null; }
  feld._notizKi = { dispose, starte };
}
