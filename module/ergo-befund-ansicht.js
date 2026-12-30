/**
 * ergo-befund-ansicht.js — Zeichnen des Ergo-Befunds (Formular, Lesemodus, Druckbogen).
 * Speichern, Liste, Fassungen und Ungespeichert-Wache bleiben in physio-befund.js.
 * Die *Html-Funktionen sind rein; jeder Wert aus Eingabe oder Datenbank geht durch esc().
 */

import { esc } from './start-aufgaben.js?v=20261225bt2';
import {
  NICHT_GEPRUEFT, SKALA4, TONUS, BEREICHE, HILFE, ZIEL_STAND, SOZIALFORM, DOMINANZ, BLOECKE,
  TEST_VORSCHLAEGE, MAX_ZEILEN, SCHIENE_CE, SCHIENE_EINORDNUNG,
} from './ergo-befund-katalog.js?v=20261230i1';
import {
  leeresProblem, leeresZiel, leererTest, leererGelenkwert, alleUnauffaellig,
} from './ergo-befund-logik.js?v=20261230of3';

const label = (liste, id) => liste.find((x) => x.id === id)?.label ?? String(id ?? '');
const datumDe = (w) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(w || '')); return m ? `${m[3]}.${m[2]}.${m[1]}` : String(w || ''); };
const zahlen = Array.from({ length: 11 }, (_, i) => i);

// ── Bausteine des Formulars ──────────────────────────────────────────────────

const karte = (id, titel, inhalt, hinweis = '') => `
  <section class="pd-befund-karte ergo-bf-karte" aria-labelledby="${id}">
    <h4 id="${id}">${titel}</h4>
    ${hinweis ? `<p class="ergo-bf-hinweis">${hinweis}</p>` : ''}
    ${inhalt}
  </section>`;

/** Textfeld, Datum oder mehrzeilig; `pfad` bindet an den Zustand. */
function feld({ id, titel, pfad, wert, typ = 'text', zeilen = 0, extra = '' }) {
  const attr = `id="${id}" class="form-input" data-pfad="${pfad}" ${extra}`;
  return `<div class="ergo-bf-feld"><label for="${id}">${titel}</label>${zeilen
    ? `<textarea ${attr} rows="${zeilen}">${esc(wert)}</textarea>`
    : `<input type="${typ}" ${attr} value="${esc(wert)}">`}</div>`;
}

/** Auswahl als Chips (Radiogruppe). `ohne` = Beschriftung für „nichts gewählt“. */
function wahl({ name, titel, pfad, liste, wert, ohne = null }) {
  const optionen = ohne ? [{ id: '', label: ohne }, ...liste] : liste;
  return `<fieldset class="ergo-bf-wahl"><legend>${titel}</legend><div class="ergo-bf-chips">${optionen.map((o) => `
    <label class="ergo-bf-chip"><input type="radio" id="${name}-${esc(o.id || 'leer')}" name="${name}" data-pfad="${pfad}" value="${esc(o.id)}" ${(wert ?? '') === o.id ? 'checked' : ''}><span>${esc(o.label)}</span></label>`).join('')}
  </div></fieldset>`;
}

/** 0–10 als Auswahlliste; leer = nicht angegeben. */
function zahlwahl({ id, titel, pfad, wert }) {
  return `<div class="ergo-bf-feld ergo-bf-kurz"><label for="${id}">${titel}</label>
    <select id="${id}" class="form-input" data-pfad="${pfad}" data-typ="zahl">
      <option value="">keine Angabe</option>
      ${zahlen.map((n) => `<option value="${n}" ${wert === n ? 'selected' : ''}>${n}</option>`).join('')}
    </select></div>`;
}

const marke = (ja) => (ja ? '<span class="ergo-bf-marke">übernommen</span>' : '');

const weiterKnopf = (id, liste, text) => (liste.length < MAX_ZEILEN
  ? `<button type="button" class="btn btn-secondary ergo-bf-knopf" id="${id}" data-neu="${id}">+ ${text}</button>` : '');

function problemeHtml(state) {
  return state.probleme.map((p, i) => `
    <div class="ergo-bf-zeile">
      <div class="ergo-bf-zeilenkopf"><strong>Betätigungsproblem ${i + 1}${i === 0 ? ' *' : ''}</strong>${marke(p.uebernommen)}</div>
      ${feld({ id: `ergoProblemText${i}`, titel: 'Betätigung', pfad: `probleme.${i}.betaetigung`, wert: p.betaetigung, extra: 'placeholder="z. B. Jacke anziehen"' })}
      ${wahl({ name: `ergoBereich${i}`, titel: 'Bereich', pfad: `probleme.${i}.bereich`, liste: BEREICHE, wert: p.bereich, ohne: 'keine Angabe' })}
      ${wahl({ name: `ergoHilfe${i}`, titel: 'Hilfe', pfad: `probleme.${i}.hilfe`, liste: HILFE, wert: p.hilfe, ohne: 'keine Angabe' })}
      ${zahlwahl({ id: `ergoProblemWert${i}`, titel: 'Selbsteinschätzung 0–10 (freiwillig)', pfad: `probleme.${i}.selbsteinschaetzung`, wert: p.selbsteinschaetzung })}
    </div>`).join('') + weiterKnopf('ergoProblemNeu', state.probleme, 'Weiteres Betätigungsproblem');
}

function zieleHtml(state) {
  const mitStand = state.befundart !== 'erst';
  return state.ziele.map((z, i) => `
    <div class="ergo-bf-zeile">
      <div class="ergo-bf-zeilenkopf"><strong>Ziel ${i + 1}${i === 0 ? ' *' : ''}</strong>${marke(z.uebernommen)}</div>
      ${feld({ id: `ergoZielText${i}`, titel: 'Ziel', pfad: `ziele.${i}.text`, wert: z.text, extra: 'placeholder="z. B. Jacke ohne Hilfe schließen"' })}
      <div class="ergo-bf-raster">
        ${feld({ id: `ergoZielBis${i}`, titel: 'bis', pfad: `ziele.${i}.bis`, wert: z.bis, typ: 'date' })}
      </div>
      ${mitStand ? wahl({ name: `ergoStand${i}`, titel: 'Stand', pfad: `ziele.${i}.stand`, liste: ZIEL_STAND, wert: z.stand, ohne: 'keine Angabe' }) : ''}
    </div>`).join('') + weiterKnopf('ergoZielNeu', state.ziele, 'Weiteres Ziel');
}

function planHtml(tp) {
  return `
    ${feld({ id: 'ergoPlanMassnahme', titel: 'Maßnahme (aus der Verordnung) *', pfad: 'therapieplan.massnahme', wert: tp.massnahme })}
    <div class="ergo-bf-raster">
      ${feld({ id: 'ergoPlanFrequenz', titel: 'Frequenz', pfad: 'therapieplan.frequenz', wert: tp.frequenz })}
      ${feld({ id: 'ergoPlanBesprochen', titel: 'mit Patient/Bezugsperson besprochen am', pfad: 'therapieplan.besprochen_am', wert: tp.besprochen_am, typ: 'date' })}
    </div>
    ${wahl({ name: 'ergoSozialform', titel: 'Einzel oder Gruppe', pfad: 'therapieplan.sozialform', liste: SOZIALFORM, wert: tp.sozialform, ohne: 'keine Angabe' })}`;
}

function blockHtml(block, state) {
  const w = state[block.id];
  const skala = block.skala.map((f) => wahl({ name: `ergo-${block.id}-${f.id}`, titel: f.label, pfad: `${block.id}.${f.id}`, liste: SKALA4, wert: w[f.id] })).join('');
  let davor = '';
  let danach = '';
  if (block.id === 'hand') {
    davor = `
      ${wahl({ name: 'ergoDominanz', titel: 'Dominante Hand', pfad: 'hand.dominanz', liste: DOMINANZ, wert: w.dominanz, ohne: 'keine Angabe' })}
      ${wahl({ name: 'ergoSeite', titel: 'Betroffene Seite', pfad: 'hand.seite', liste: DOMINANZ, wert: w.seite, ohne: 'keine Angabe' })}
      ${zahlwahl({ id: 'ergoHandSchmerz', titel: 'Schmerz 0–10', pfad: 'hand.schmerz', wert: w.schmerz })}`;
    danach = `
      <fieldset class="ergo-bf-wahl"><legend>Gelenkwerte</legend>
        ${w.gelenkwerte.map((g, i) => `<div class="ergo-bf-raster">
          ${feld({ id: `ergoGelenk${i}`, titel: `Gelenk und Bewegung ${i + 1}`, pfad: `hand.gelenkwerte.${i}.gelenk`, wert: g.gelenk })}
          ${feld({ id: `ergoGelenkWert${i}`, titel: `Wert ${i + 1}`, pfad: `hand.gelenkwerte.${i}.wert`, wert: g.wert })}
        </div>`).join('')}
        <button type="button" class="btn btn-secondary ergo-bf-knopf" id="ergoGelenkNeu" data-neu="ergoGelenkNeu">+ Weiterer Gelenkwert</button>
      </fieldset>`;
  }
  if (block.id === 'neuro') davor = wahl({ name: 'ergoTonus', titel: 'Tonus', pfad: 'neuro.tonus', liste: TONUS, wert: w.tonus, ohne: 'nicht geprüft' });
  if (block.id === 'psyche') danach = feld({ id: 'ergoPsycheText', titel: 'Beobachtung', pfad: 'psyche.text', wert: w.text, zeilen: 3 });
  return `
    <div class="ergo-bf-block">
      <div class="ergo-bf-zeilenkopf"><h5>${block.label}</h5>
        <button type="button" class="btn btn-secondary ergo-bf-knopf" id="ergoAlle-${block.id}" data-alle="${block.id}">Rest: alles unauffällig</button>
      </div>
      ${davor}${skala}${danach}
    </div>`;
}

function funktionHtml(state) {
  const schalter = `<fieldset class="ergo-bf-wahl"><legend>Blöcke</legend><div class="ergo-bf-chips">${BLOECKE.map((b) => `
    <label class="ergo-bf-chip"><input type="checkbox" id="ergoBlock-${b.id}" data-block="${b.id}" ${state.bloecke[b.id] ? 'checked' : ''}><span>${b.label}</span></label>`).join('')}
  </div></fieldset>`;
  const offen = BLOECKE.filter((b) => state.bloecke[b.id]);
  return schalter + (offen.length ? offen.map((b) => blockHtml(b, state)).join('')
    : '<p class="ergo-bf-hinweis">Kein Block zugeschaltet. Ohne Block wird kein Funktionsbefund gespeichert.</p>');
}

function testsHtml(state) {
  return state.tests.map((t, i) => `
    <div class="ergo-bf-zeile">
      ${feld({ id: `ergoTestVerfahren${i}`, titel: 'Verfahren', pfad: `tests.${i}.verfahren`, wert: t.verfahren })}
      <div class="ergo-bf-chips" role="group" aria-label="Vorschläge für Verfahren ${i + 1}">${TEST_VORSCHLAEGE.map((n, k) => `
        <button type="button" class="ergo-bf-vorschlag" id="ergoTestName${i}-${k}" data-test="${i}" data-name="${esc(n)}">${esc(n)}</button>`).join('')}
      </div>
      <div class="ergo-bf-raster">
        ${feld({ id: `ergoTestDatum${i}`, titel: 'Datum des Tests', pfad: `tests.${i}.datum`, wert: t.datum, typ: 'date' })}
        ${feld({ id: `ergoTestWert${i}`, titel: 'Wert', pfad: `tests.${i}.wert`, wert: t.wert })}
      </div>
      ${feld({ id: `ergoTestEinordnung${i}`, titel: 'Einordnung', pfad: `tests.${i}.einordnung`, wert: t.einordnung })}
    </div>`).join('') + weiterKnopf('ergoTestNeu', state.tests, 'Weiteres Testergebnis');
}

function schieneHtml(state) {
  const sc = state.schiene || {};
  const schalter = `<div class="ergo-bf-chips"><label class="ergo-bf-chip"><input type="checkbox" id="ergoSchieneAktiv" data-schiene-aktiv ${state.schieneAktiv ? 'checked' : ''}><span>Produktangaben zur temporären Schiene erfassen</span></label></div>`;
  if (!state.schieneAktiv) return schalter;
  return schalter + `<div class="ergo-bf-zeile">
    ${feld({ id: 'ergoSchieneMerkmale', titel: 'Merkmale laut Verordnung', pfad: 'schiene.merkmale_verordnung', wert: sc.merkmale_verordnung })}
    ${feld({ id: 'ergoSchieneMaterial', titel: 'Material mit Hersteller und Charge', pfad: 'schiene.material_hersteller_charge', wert: sc.material_hersteller_charge })}
    ${wahl({ name: 'ergoSchieneCe', titel: 'CE-Kennzeichnung', pfad: 'schiene.ce_kennzeichnung', liste: SCHIENE_CE, wert: sc.ce_kennzeichnung, ohne: 'keine Angabe' })}
    <div class="ergo-bf-raster">
      ${feld({ id: 'ergoSchieneVon', titel: 'Hergestellt von', pfad: 'schiene.hergestellt_von', wert: sc.hergestellt_von })}
      ${feld({ id: 'ergoSchieneAm', titel: 'Hergestellt am', pfad: 'schiene.hergestellt_am', wert: sc.hergestellt_am, typ: 'date' })}
      ${feld({ id: 'ergoSchieneAbgabe', titel: 'Abgegeben am', pfad: 'schiene.abgegeben_am', wert: sc.abgegeben_am, typ: 'date' })}
    </div>
    <div class="ergo-bf-chips"><label class="ergo-bf-chip"><input type="checkbox" id="ergoSchieneTrage" data-pfad="schiene.trageanweisung_mitgegeben" data-typ="bool" ${sc.trageanweisung_mitgegeben ? 'checked' : ''}><span>Trageanweisung mitgegeben</span></label></div>
    ${feld({ id: 'ergoSchieneKontrolle', titel: 'Haut- und Sitzkontrolle', pfad: 'schiene.haut_sitz_kontrolle', wert: sc.haut_sitz_kontrolle })}
    ${feld({ id: 'ergoSchieneAenderungen', titel: 'Änderungen', pfad: 'schiene.aenderungen', wert: sc.aenderungen })}
    ${feld({ id: 'ergoSchieneVorkommnis', titel: 'Vorkommnis', pfad: 'schiene.vorkommnis', wert: sc.vorkommnis })}
    ${wahl({ name: 'ergoSchieneEinordnung', titel: 'Einordnung durch die Praxis', pfad: 'schiene.einordnung', liste: SCHIENE_EINORDNUNG, wert: sc.einordnung || 'offen' })}
  </div>`;
}

/** Alle Abschnitte 2–9; Abschnitt 1 (Basisdaten) gehört dem Rahmen. */
export function ergoFormularHtml(state) {
  return `<div class="ergo-bf">
    ${karte('ergoH2', '2. Anliegen', feld({ id: 'ergoAnliegen', titel: 'Anliegen von Patient oder Eltern *', pfad: 'anliegen', wert: state.anliegen, zeilen: 2 }))}
    ${karte('ergoH3', '3. Betätigungsprobleme', problemeHtml(state))}
    ${karte('ergoH4', '4. Ziele', zieleHtml(state))}
    ${karte('ergoH5', '5. Therapieplan', planHtml(state.therapieplan))}
    ${karte('ergoH6', '6. Umfeld', feld({ id: 'ergoUmfeld', titel: 'Was hilft, was hindert', pfad: 'umfeld', wert: state.umfeld, zeilen: 2 }))}
    ${karte('ergoH7', '7. Funktionsbefund', funktionHtml(state), 'Vorausgewählt nach der Diagnosegruppe der Verordnung.')}
    ${karte('ergoH8', '8. Testergebnis', testsHtml(state), 'Nur Name, Datum, Wert und eigene Einordnung.')}
    ${karte('ergoH9', '9. Temporäre Schiene (freiwillig)', schieneHtml(state), 'Freiwillige Produktangaben der Praxis; Einordnung und Nachweise bleiben Verantwortung der Praxis.')}
  </div>`;
}

/** Zustandspfad 'probleme.0.bereich' setzen. */
function setze(state, pfad, wert) {
  const teile = pfad.split('.');
  const letzter = teile.pop();
  teile.reduce((o, k) => o[k], state)[letzter] = wert;
}

const NEU = {
  ergoProblemNeu: (s) => { s.probleme.push(leeresProblem()); return `ergoProblemText${s.probleme.length - 1}`; },
  ergoZielNeu: (s) => { s.ziele.push(leeresZiel()); return `ergoZielText${s.ziele.length - 1}`; },
  ergoTestNeu: (s) => { s.tests.push(leererTest()); return `ergoTestVerfahren${s.tests.length - 1}`; },
  ergoGelenkNeu: (s) => { s.hand.gelenkwerte.push(leererGelenkwert()); return `ergoGelenk${s.hand.gelenkwerte.length - 1}`; },
};

/**
 * Formular in `host` zeichnen und Eingaben an `state` binden. Nach Zeilen-/Blockwechsel wird neu
 * gezeichnet; der Fokus bleibt auf demselben Feld.
 * @param {HTMLElement} host  @param {any} state
 * @returns {() => void}  neu zeichnen (z. B. nach Wechsel der Verordnung)
 */
export function zeichneErgoFormular(host, state) {
  const zeichne = (fokus) => {
    const id = fokus || host.ownerDocument.activeElement?.id;
    host.innerHTML = ergoFormularHtml(state);
    if (id) /** @type {HTMLElement|null} */ (host.querySelector(`#${id}`))?.focus({ preventScroll: !fokus });
  };
  const eingabe = (e) => {
    const el = /** @type {HTMLInputElement} */ (e.target);
    const pfad = el.dataset?.pfad;
    if (!pfad) return;
    const leer = el.value === '' && (el.type === 'radio' || el.dataset.typ === 'zahl');
    const wert = el.dataset.typ === 'bool' ? el.checked : (leer ? null : el.dataset.typ === 'zahl' ? Number(el.value) : el.value);
    setze(state, pfad, wert);
    if (pfad.startsWith('therapieplan.') && pfad !== 'therapieplan.besprochen_am') state.angefasst.therapieplan = true;
  };
  host.addEventListener('input', eingabe);
  host.addEventListener('change', (e) => {
    const el = /** @type {HTMLInputElement} */ (e.target);
    if (el.dataset?.block) {
      state.bloecke[el.dataset.block] = el.checked;
      state.angefasst.bloecke = true;
      zeichne(el.id);
    } else if (el.dataset?.schieneAktiv !== undefined) {
      state.schieneAktiv = el.checked;
      zeichne(el.id);
    } else eingabe(e);
  });
  host.addEventListener('click', (e) => {
    const knopf = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
    if (!knopf) return;
    const { neu, alle, test, name } = knopf.dataset;
    if (neu) zeichne(NEU[neu](state));
    else if (alle) { alleUnauffaellig(state, alle); zeichne(knopf.id); }
    else if (test != null) { state.tests[Number(test)].verfahren = name; zeichne(`ergoTestVerfahren${test}`); }
  });
  zeichne();
  return () => zeichne();
}

// ── Lesemodus und Druck ──────────────────────────────────────────────────────

const abschnitt = (titel, inhalt) => `<section class="ergo-bf-lese"><h5>${titel}</h5>${inhalt}</section>`;
const absatz = (w) => `<p class="ergo-bf-absatz">${esc(w)}</p>`;
/** Zeilen „Name: Wert“; leere Werte fallen weg. */
const werte = (paare) => {
  const da = paare.filter(([, w]) => w !== null && w !== undefined && w !== '');
  return da.length ? `<dl>${da.map(([k, w]) => `<div><dt>${esc(k)}</dt><dd>${esc(w)}</dd></div>`).join('')}</dl>` : '';
};

function leseBlock(block, w) {
  const paare = [];
  if (block.id === 'hand') {
    paare.push(['Dominante Hand', w.dominanz && label(DOMINANZ, w.dominanz)], ['Betroffene Seite', w.seite && label(DOMINANZ, w.seite)], ['Schmerz 0–10', w.schmerz]);
  }
  if (block.id === 'neuro') paare.push(['Tonus', w.tonus ? label(TONUS, w.tonus) : 'nicht geprüft']);
  for (const f of block.skala) paare.push([f.label, label(SKALA4, w[f.id] || NICHT_GEPRUEFT)]);
  for (const g of w.gelenkwerte || []) paare.push([g.gelenk || 'Gelenk', g.wert || '—']);
  if (block.id === 'psyche') paare.push(['Beobachtung', w.text]);
  return abschnitt(block.label, werte(paare));
}

/** Gespeicherten Ergo-Befund (`daten`) vollständig anzeigen. */
export function ergoLeseHtml(daten) {
  const d = daten || {};
  const tp = d.therapieplan || {};
  const uebernommen = (x) => (x.uebernommen ? ' <span class="ergo-bf-marke">übernommen</span>' : '');
  return `<div class="ergo-bf">
    ${abschnitt('Anliegen', absatz(d.anliegen))}
    ${abschnitt('Betätigungsprobleme', (d.probleme || []).map((p) => `
      <div class="ergo-bf-eintrag"><strong>${esc(p.betaetigung)}</strong>${uebernommen(p)}${werte([
        ['Bereich', p.bereich && label(BEREICHE, p.bereich)], ['Hilfe', p.hilfe && label(HILFE, p.hilfe)],
        ['Selbsteinschätzung', p.selbsteinschaetzung != null ? `${p.selbsteinschaetzung} von 10` : ''],
      ])}</div>`).join(''))}
    ${abschnitt('Ziele', (d.ziele || []).map((z) => `
      <div class="ergo-bf-eintrag"><strong>${esc(z.text)}</strong>${uebernommen(z)}${werte([['bis', datumDe(z.bis)], ['Stand', z.stand && label(ZIEL_STAND, z.stand)]])}</div>`).join(''))}
    ${abschnitt('Therapieplan', werte([
      ['Maßnahme', tp.massnahme], ['Frequenz', tp.frequenz], ['Einzel oder Gruppe', tp.sozialform && label(SOZIALFORM, tp.sozialform)],
      ['Besprochen am', datumDe(tp.besprochen_am)],
    ]))}
    ${d.umfeld ? abschnitt('Umfeld', absatz(d.umfeld)) : ''}
    ${BLOECKE.filter((b) => d[b.id]).map((b) => leseBlock(b, d[b.id])).join('')}
    ${(d.tests || []).length ? abschnitt('Testergebnis', d.tests.map((t) => `
      <div class="ergo-bf-eintrag"><strong>${esc(t.verfahren)}</strong>${werte([['Datum', datumDe(t.datum)], ['Wert', t.wert], ['Einordnung', t.einordnung]])}</div>`).join('')) : ''}
    ${d.schiene ? abschnitt('Temporäre Schiene', werte([
      ['Merkmale laut Verordnung', d.schiene.merkmale_verordnung],
      ['Material / Hersteller / Charge', d.schiene.material_hersteller_charge],
      ['CE-Kennzeichnung', d.schiene.ce_kennzeichnung && label(SCHIENE_CE, d.schiene.ce_kennzeichnung)],
      ['Hergestellt von', d.schiene.hergestellt_von],
      ['Hergestellt am', datumDe(d.schiene.hergestellt_am)],
      ['Abgegeben am', datumDe(d.schiene.abgegeben_am)],
      ['Trageanweisung mitgegeben', d.schiene.trageanweisung_mitgegeben ? 'ja' : 'nein'],
      ['Haut- und Sitzkontrolle', d.schiene.haut_sitz_kontrolle],
      ['Änderungen', d.schiene.aenderungen],
      ['Vorkommnis', d.schiene.vorkommnis],
      ['Einordnung durch die Praxis', d.schiene.einordnung && label(SCHIENE_EINORDNUNG, d.schiene.einordnung)],
    ])) : ''}
  </div>`;
}

export { ergoLeseHtml as ergoLesenHtml };

/** Eigenständiger Druckbogen (neues Fenster, ohne App-Stile). */
export function ergoDruckHtml({ daten, eintrag = null, titel = 'Ergotherapeutischer Befund', patient = '', kopf = [], praxis = {}, befundDatum = '', behandler = '', gedrucktAm = '' }) {
  const inhaltDaten = daten || eintrag?.daten || {};
  const patientName = typeof patient === 'object' && patient !== null ? (patient.name || '') : String(patient || '');
  const datumWert = befundDatum || eintrag?.created_at || '';
  const absender = [
    praxis.name ? `<strong>${esc(praxis.name)}</strong>` : '',
    esc([praxis.strasse, praxis.ort].filter(Boolean).join(', ')),
  ].filter(Boolean).join('<br>');
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${esc(titel)}</title><style>
    @page{margin:16mm 14mm 18mm;@bottom-right{content:"Seite " counter(page) " von " counter(pages);font:10px system-ui,sans-serif;color:#444}}
    body{font:13px/1.45 system-ui,sans-serif;color:#000;margin:0}@media screen{body{margin:24px}}
    header{border-bottom:1px solid #999;padding-bottom:6px;margin-bottom:12px}
    h1{font-size:18px;margin:0 0 2px}h5{font-size:13px;margin:14px 0 4px;border-bottom:1px solid #999}
    p{margin:0 0 4px}dl{margin:0}dl div{display:flex;gap:8px}dt{min-width:190px;color:#444}dd{margin:0}
    .ergo-bf-absatz{white-space:pre-wrap}.ergo-bf-eintrag{margin-bottom:6px;break-inside:avoid}.ergo-bf-marke{font-size:11px;color:#444}
  </style></head><body>
    ${absender ? `<header>${absender}</header>` : ''}
    <h1>${esc(titel)}</h1>
    <p><strong>${esc(patientName)}</strong></p>
    ${kopf.filter(Boolean).map((z) => `<p>${esc(z)}</p>`).join('')}
    ${werte([['Befunddatum', datumDe(datumWert)], ['Behandelt von', behandler], ['Gedruckt am', datumDe(gedrucktAm)]])}
    ${ergoLeseHtml(inhaltDaten)}
  </body></html>`;
}
