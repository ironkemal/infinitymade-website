/**
 * ergo-befund-logik.js — reine Logik des Ergo-Befunds (kein DOM, kein Netz).
 * Zustand anlegen, Vorgaben aus der Verordnung, Übernahme, Pflichtfelder, jsonb für `physio_befunde.daten`.
 */

import { BEFUNDARTEN } from './physio-befund-katalog.js';
import { BLOECKE, NICHT_GEPRUEFT } from './ergo-befund-katalog.js?v=20261230f3';

const text = (w) => String(w ?? '').trim();

export const leeresProblem = () => ({ betaetigung: '', bereich: null, hilfe: null, selbsteinschaetzung: null, uebernommen: false });
export const leeresZiel = () => ({ text: '', bis: '', stand: null, uebernommen: false });
export const leererTest = () => ({ verfahren: '', datum: '', wert: '', einordnung: '' });
export const leererGelenkwert = () => ({ gelenk: '', wert: '' });
export const leereBefundSchiene = () => ({
  merkmale_verordnung: '',
  material_hersteller_charge: '',
  ce_kennzeichnung: '',
  hergestellt_von: '',
  hergestellt_am: '',
  abgegeben_am: '',
  trageanweisung_mitgegeben: false,
  haut_sitz_kontrolle: '',
  aenderungen: '',
  vorkommnis: '',
  einordnung: 'offen',
});

/** Vorauswahl der Blöcke nach Diagnosegruppe: SB → Hand, EN → Neuro, PS → Psyche. */
export function blockWahl(diagnosegruppe) {
  const dg = text(diagnosegruppe).toUpperCase();
  return Object.fromEntries(BLOECKE.map((b) => [b.id, dg.startsWith(b.diagnosegruppe)]));
}

/** Therapieplan-Vorschlag aus der Verordnung. */
export function verordnungsVorgaben(rx) {
  const massnahme = text(rx?.heilmittel);
  const sozialform = /gruppe/i.test(massnahme) ? 'gruppe' : /einzel/i.test(massnahme) ? 'einzel' : null;
  return { massnahme, frequenz: text(rx?.frequenz), sozialform };
}

/**
 * Verordnung gewählt oder gewechselt: Plan und Blöcke neu vorschlagen, eigene Eingaben bleiben.
 * @param {any} state  @param {any} rx
 */
export function wendeVerordnungAn(state, rx) {
  if (!state.angefasst.therapieplan) Object.assign(state.therapieplan, verordnungsVorgaben(rx));
  if (!state.angefasst.bloecke) {
    const wahl = blockWahl(rx?.diagnosegruppe);
    for (const b of BLOECKE) state.bloecke[b.id] = wahl[b.id] || !!state.bloeckeVorher[b.id];
  }
  return state;
}

export function neuerErgoZustand({ befundart = 'erst', datum = null, therapeutId = null, verordnung = null } = {}) {
  const skala = (id) => Object.fromEntries(BLOECKE.find((b) => b.id === id).skala.map((f) => [f.id, NICHT_GEPRUEFT]));
  const state = {
    befundart,
    datum: datum ?? '',
    therapeutId: therapeutId || null,
    anliegen: '',
    probleme: [leeresProblem()],
    ziele: [leeresZiel()],
    therapieplan: { massnahme: '', frequenz: '', sozialform: null, besprochen_am: '' },
    umfeld: '',
    bloecke: { hand: false, neuro: false, psyche: false },
    bloeckeVorher: {},
    hand: { dominanz: null, seite: null, schmerz: null, ...skala('hand'), gelenkwerte: [leererGelenkwert()] },
    neuro: { tonus: null, ...skala('neuro') },
    psyche: { ...skala('psyche'), text: '' },
    tests: [leererTest()],
    schieneAktiv: false,
    schiene: leereBefundSchiene(),
    angefasst: { therapieplan: false, bloecke: false },
  };
  return wendeVerordnungAn(state, verordnung);
}

/**
 * Zwischen-/Abschlussbefund: Ziele und Betätigungsprobleme kommen mit Kennzeichnung mit,
 * Wertungen (Hilfebedarf, Selbsteinschätzung, Zielstand, Skalen, Tests) nicht.
 */
export function uebernehmeVonErgoVorbefund({ befundart = 'zwischen', datum = null, therapeutId = null, verordnung = null, vorDaten = {} } = {}) {
  const state = neuerErgoZustand({ befundart, datum, therapeutId });
  const probleme = (vorDaten?.probleme || []).filter((p) => text(p?.betaetigung));
  if (probleme.length) {
    state.probleme = probleme.map((p) => ({ ...leeresProblem(), betaetigung: text(p.betaetigung), bereich: p.bereich ?? null, uebernommen: true }));
  }
  const ziele = (vorDaten?.ziele || []).filter((z) => text(z?.text));
  if (ziele.length) {
    state.ziele = ziele.map((z) => ({ ...leeresZiel(), text: text(z.text), bis: z.bis || '', uebernommen: true }));
  }
  state.bloeckeVorher = Object.fromEntries((vorDaten?.bloecke || []).map((id) => [id, true]));
  return wendeVerordnungAn(state, verordnung);
}

/** „alles unauffällig“: nur die noch nicht geprüften Felder des Blocks. Zahlen werden nie gesetzt. */
export function alleUnauffaellig(state, blockId) {
  const block = BLOECKE.find((b) => b.id === blockId);
  if (!block) return state;
  for (const f of block.skala) if (state[blockId][f.id] === NICHT_GEPRUEFT) state[blockId][f.id] = 'unauffaellig';
  if (blockId === 'neuro' && !state.neuro.tonus) state.neuro.tonus = 'normal';
  return state;
}

const gefuellt = {
  problem: (p) => !!(text(p.betaetigung) || p.bereich || p.hilfe || p.selbsteinschaetzung != null),
  ziel: (z) => !!(text(z.text) || z.bis || z.stand),
  test: (t) => !!(text(t.verfahren) || t.datum || text(t.wert) || text(t.einordnung)),
  gelenk: (g) => !!(text(g.gelenk) || text(g.wert)),
};

/**
 * Pflicht: Datum, Art, Anliegen, ein Betätigungsproblem, ein Ziel, Therapieplan (Maßnahme).
 * @returns {{ ok: boolean, fehler: string[], ziel: string|null }}  `ziel` = Selektor des ersten Felds
 */
export function validiereErgo(state) {
  /** @type {Array<[string, string]>} */
  const f = [];
  if (!BEFUNDARTEN.some((b) => b.id === state.befundart)) f.push(['Befundart fehlt.', '#pdInpDatum']);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(state.datum || '')) f.push(['Datum fehlt.', '#pdInpDatum']);
  if (!text(state.anliegen)) f.push(['Anliegen fehlt.', '#ergoAnliegen']);

  if (!state.probleme.some((p) => text(p.betaetigung))) f.push(['Mindestens ein Betätigungsproblem fehlt.', '#ergoProblemText0']);
  else state.probleme.forEach((p, i) => {
    if (gefuellt.problem(p) && !text(p.betaetigung)) f.push([`Betätigungsproblem ${i + 1}: Die Betätigung fehlt.`, `#ergoProblemText${i}`]);
  });

  if (!state.ziele.some((z) => text(z.text))) f.push(['Mindestens ein Ziel fehlt.', '#ergoZielText0']);
  else state.ziele.forEach((z, i) => {
    if (gefuellt.ziel(z) && !text(z.text)) f.push([`Ziel ${i + 1}: Der Text fehlt.`, `#ergoZielText${i}`]);
  });

  if (!text(state.therapieplan.massnahme)) f.push(['Therapieplan: Die Maßnahme fehlt.', '#ergoPlanMassnahme']);

  state.tests.forEach((t, i) => {
    if (gefuellt.test(t) && !text(t.verfahren)) f.push([`Testergebnis ${i + 1}: Das Verfahren fehlt.`, `#ergoTestVerfahren${i}`]);
  });

  return { ok: !f.length, fehler: f.map((x) => x[0]), ziel: f.length ? f[0][1] : null };
}

/** jsonb für `physio_befunde.daten`. `bericht` ist der Auszug für den Therapiebericht. */
export function baueErgoDaten(state) {
  const probleme = state.probleme.filter((p) => text(p.betaetigung)).map((p) => ({ ...p, betaetigung: text(p.betaetigung) }));
  const ziele = state.ziele.filter((z) => text(z.text)).map((z) => ({ ...z, text: text(z.text) }));
  const tp = state.therapieplan;
  const therapieplan = { massnahme: text(tp.massnahme), frequenz: text(tp.frequenz), sozialform: tp.sozialform, besprochen_am: tp.besprochen_am || '' };
  const daten = {
    anliegen: text(state.anliegen),
    probleme,
    ziele,
    therapieplan,
    umfeld: text(state.umfeld),
    bloecke: BLOECKE.filter((b) => state.bloecke[b.id]).map((b) => b.id),
    tests: state.tests.filter(gefuellt.test).map((t) => ({ ...t })),
    bericht: {
      betaetigungsprobleme: probleme.map((p) => p.betaetigung),
      ziele: ziele.map((z) => ({ text: z.text, erreicht: z.stand })),
      massnahmen: [therapieplan.massnahme],
    },
  };
  for (const id of daten.bloecke) daten[id] = { ...state[id] };
  if (daten.hand) daten.hand.gelenkwerte = state.hand.gelenkwerte.filter(gefuellt.gelenk).map((g) => ({ ...g }));
  if (state.schieneAktiv) {
    const sc = state.schiene || leereBefundSchiene();
    daten.schiene = {
      merkmale_verordnung: text(sc.merkmale_verordnung),
      material_hersteller_charge: text(sc.material_hersteller_charge),
      ce_kennzeichnung: sc.ce_kennzeichnung === 'ja' || sc.ce_kennzeichnung === 'nein' ? sc.ce_kennzeichnung : '',
      hergestellt_von: text(sc.hergestellt_von),
      hergestellt_am: text(sc.hergestellt_am),
      abgegeben_am: text(sc.abgegeben_am),
      trageanweisung_mitgegeben: Boolean(sc.trageanweisung_mitgegeben),
      haut_sitz_kontrolle: text(sc.haut_sitz_kontrolle),
      aenderungen: text(sc.aenderungen),
      vorkommnis: text(sc.vorkommnis),
      einordnung: ['offen', 'angepasst', 'sonderanfertigung'].includes(sc.einordnung) ? sc.einordnung : 'offen',
    };
  }
  return daten;
}
