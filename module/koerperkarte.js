/**
 * Körperkarte für den Physio-Befund (Phase G, 09.12.2026).
 *
 * Was: zwei schematische Ansichten (vorn/hinten) als SVG. Klickbar sind nur die Zonen der sechs Physio-Regionen aus
 * `physio-befund-katalog.js` (REGIONEN) — Karte und Chips sind zwei Wege zur selben Auswahl (`state.regionen`),
 * keine zweite Regionsliste. Mehr Regionen im Katalog würden auch die Anamnese ändern (gleiche Liste), deshalb nicht hier.
 * Schmerzstärke (NRS) bleibt in `messreihen` (Typ VAS); `physio_befunde.daten` bekommt dadurch nichts Neues.
 *
 * Herkunft der Geometrie: die nie aufgerufene `loadBeispielmodus_SVG` aus dashboard.js (eigene Zeichnung, keine
 * Fremdlizenz), dort entfernt. viewBox 0 0 160 395.
 * Seiten: Ansicht VORN → links im Bild = rechte Körperseite; Ansicht HINTEN → links im Bild = linke Körperseite.
 */

/** @typedef {{ form: 'circle'|'ellipse'|'rect', cx?: number, cy?: number, r?: number, rx?: number, ry?: number, x?: number, y?: number, w?: number, h?: number }} Form */
/** @typedef {Form & { region?: string, bild?: 'l'|'r' }} Zone */

const KREIS = (cx, cy, r) => ({ form: 'circle', cx, cy, r });
const OVAL = (cx, cy, rx, ry) => ({ form: 'ellipse', cx, cy, rx, ry });
const RECHTECK = (x, y, w, h) => ({ form: 'rect', x, y, w, h });

/** Körper ohne Bedeutung (Silhouette), in beiden Ansichten gleich. */
const SILHOUETTE = [
  KREIS(80, 26, 23), RECHTECK(57, 58, 46, 107), RECHTECK(28, 68, 20, 58), RECHTECK(112, 68, 20, 58),
  RECHTECK(24, 130, 18, 52), RECHTECK(118, 130, 18, 52), OVAL(33, 198, 15, 16), OVAL(127, 198, 15, 16),
  RECHTECK(57, 165, 46, 38), RECHTECK(57, 205, 22, 72), RECHTECK(81, 205, 22, 72),
  RECHTECK(57, 296, 20, 68), RECHTECK(83, 296, 20, 68),
];

/** @type {Record<'vorn'|'hinten', Zone[]>} */
export const ZONEN = {
  vorn: [
    { ...RECHTECK(71, 48, 18, 18), region: 'HWS' },
    { ...OVAL(46, 66, 22, 15), region: 'Schulter', bild: 'l' },
    { ...OVAL(114, 66, 22, 15), region: 'Schulter', bild: 'r' },
    { ...RECHTECK(57, 165, 23, 38), region: 'Hüfte', bild: 'l' },
    { ...RECHTECK(80, 165, 23, 38), region: 'Hüfte', bild: 'r' },
    { ...OVAL(68, 282, 16, 12), region: 'Knie', bild: 'l' },
    { ...OVAL(92, 282, 16, 12), region: 'Knie', bild: 'r' },
    { ...OVAL(67, 373, 21, 12), region: 'OSG', bild: 'l' },
    { ...OVAL(93, 373, 21, 12), region: 'OSG', bild: 'r' },
  ],
  hinten: [
    { ...RECHTECK(71, 48, 18, 18), region: 'HWS' },
    { ...OVAL(46, 66, 22, 15), region: 'Schulter', bild: 'l' },
    { ...OVAL(114, 66, 22, 15), region: 'Schulter', bild: 'r' },
    { ...RECHTECK(57, 113, 46, 52), region: 'LWS' },
    { ...RECHTECK(57, 165, 23, 38), region: 'Hüfte', bild: 'l' },
    { ...RECHTECK(80, 165, 23, 38), region: 'Hüfte', bild: 'r' },
    { ...OVAL(68, 282, 16, 12), region: 'Knie', bild: 'l' },
    { ...OVAL(92, 282, 16, 12), region: 'Knie', bild: 'r' },
    { ...OVAL(67, 373, 21, 12), region: 'OSG', bild: 'l' },
    { ...OVAL(93, 373, 21, 12), region: 'OSG', bild: 'r' },
  ],
};

/**
 * Körperseite einer Zone: vorn ist das Bild gespiegelt (Patient schaut uns an).
 * @param {'vorn'|'hinten'} ansicht
 * @param {'l'|'r'|undefined} bild
 * @returns {'links'|'rechts'|null}
 */
export function koerperSeite(ansicht, bild) {
  if (!bild) return null;
  if (ansicht === 'vorn') return bild === 'l' ? 'rechts' : 'links';
  return bild === 'l' ? 'links' : 'rechts';
}

/**
 * Ist diese Zone in der aktuellen Auswahl enthalten?
 * @param {Record<string, any>} regionen  state.regionen
 * @param {string} region
 * @param {'links'|'rechts'|null} seite
 */
export function zoneGewaehlt(regionen, region, seite) {
  const r = regionen?.[region];
  if (!r) return false;
  if (!seite) return true;
  return r.seite === seite || r.seite === 'beidseits';
}

/**
 * Was ein Klick auf eine Zone mit der Auswahl macht. Reine Funktion (ändert `regionen` in place, wie die Chips).
 * - nicht gewählt → neu anlegen (mit der geklickten Seite)
 * - gewählt, ohne Seite (HWS/LWS) → abwählen
 * - gewählt, gleiche Seite → abwählen; beidseits → bleibt die andere Seite
 * - gewählt, andere Seite → beidseits
 * @param {Record<string, any>} regionen
 * @param {{ id: string, seitig: boolean }} reg
 * @param {'links'|'rechts'|null} seite
 * @param {(reg: any, seite: string|null) => any} neu  Fabrik aus physio-befund.js (gleiche Form wie beim Chip)
 * @returns {'neu'|'ab'|'seite'}
 */
export function zoneUmschalten(regionen, reg, seite, neu) {
  const r = regionen[reg.id];
  if (!r) { regionen[reg.id] = neu(reg, reg.seitig ? (seite || 'rechts') : null); return 'neu'; }
  if (!reg.seitig || !seite) { delete regionen[reg.id]; return 'ab'; }
  if (r.seite === 'beidseits') { r.seite = seite === 'links' ? 'rechts' : 'links'; return 'seite'; }
  if (r.seite === seite) { delete regionen[reg.id]; return 'ab'; }
  r.seite = 'beidseits';
  return 'seite';
}

function esc(t) {
  return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formSvg(z, stil) {
  if (z.form === 'circle') return `<circle cx="${z.cx}" cy="${z.cy}" r="${z.r}" style="${stil}"/>`;
  if (z.form === 'ellipse') return `<ellipse cx="${z.cx}" cy="${z.cy}" rx="${z.rx}" ry="${z.ry}" style="${stil}"/>`;
  return `<rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="5" style="${stil}"/>`;
}

/**
 * SVG einer Ansicht. Klickbare Zonen tragen data-region/data-seite.
 * @param {'vorn'|'hinten'} ansicht
 * @param {Record<string, any>} regionen
 * @param {{ id: string, label: string }[]} regionsListe  REGIONEN aus dem Katalog (für Beschriftung)
 */
export function ansichtSvg(ansicht, regionen, regionsListe) {
  const label = (id) => regionsListe.find((r) => r.id === id)?.label || id;
  const koerper = SILHOUETTE.map((z) => formSvg(z, 'fill:var(--bg-hover);stroke:var(--border);stroke-width:1;')).join('');
  const zonen = ZONEN[ansicht].map((z) => {
    const seite = koerperSeite(ansicht, z.bild);
    const an = zoneGewaehlt(regionen, z.region || '', seite);
    const name = `${label(z.region)}${seite ? ` ${seite}` : ''}`;
    const stil = an
      ? 'fill:var(--primary);fill-opacity:.6;stroke:var(--primary);stroke-width:1.5;cursor:pointer;'
      : 'fill:var(--bg-card-solid);fill-opacity:.35;stroke:var(--text-muted);stroke-width:1;stroke-dasharray:3 2;cursor:pointer;';
    return `<g class="kk-zone" role="button" tabindex="0" aria-pressed="${an}" aria-label="${esc(name)}"
      data-region="${esc(z.region)}" data-seite="${seite || ''}"><title>${esc(name)}</title>${formSvg(z, stil)}</g>`;
  }).join('');
  const links = ansicht === 'vorn' ? 'R' : 'L';
  const rechts = ansicht === 'vorn' ? 'L' : 'R';
  return `<figure style="margin:0;display:flex;flex-direction:column;align-items:center;gap:4px;">
    <svg viewBox="0 0 160 395" width="120" height="296" role="group" aria-label="Körper ${ansicht}" style="overflow:visible;">
      ${koerper}${zonen}
      <text x="6" y="390" style="font-size:11px;fill:var(--text-muted);">${links}</text>
      <text x="146" y="390" style="font-size:11px;fill:var(--text-muted);">${rechts}</text>
    </svg>
    <figcaption style="font-size:12px;color:var(--text-muted);">${ansicht === 'vorn' ? 'Ansicht vorn' : 'Ansicht hinten'}</figcaption>
  </figure>`;
}

/**
 * Karte in `host` zeichnen und verdrahten. `beiAenderung` zeichnet den Regionenbereich neu (Chips + Detailkarten).
 * @param {HTMLElement} host
 * @param {{ regionen: Record<string, any> }} state
 * @param {{ id: string, label: string, seitig: boolean }[]} regionsListe
 * @param {(reg: any, seite: string|null) => any} neu
 * @param {() => void} beiAenderung
 */
export function zeichneKoerperkarte(host, state, regionsListe, neu, beiAenderung) {
  if (!host) return;
  state.regionen = state.regionen || {};
  host.innerHTML = `<div style="display:flex;gap:18px;justify-content:center;flex-wrap:wrap;">
      ${ansichtSvg('vorn', state.regionen, regionsListe)}${ansichtSvg('hinten', state.regionen, regionsListe)}
    </div>
    <div style="font-size:12px;color:var(--text-muted);text-align:center;margin-top:4px;">
      Region antippen = auswählen, nochmal = abwählen; andere Seite dazu = beidseits. Schmerz (NRS) in der Regionskarte darunter.
    </div>`;
  host.querySelectorAll('.kk-zone').forEach((node) => {
    const zone = /** @type {SVGElement} */ (node);
    const umschalten = () => {
      const reg = regionsListe.find((r) => r.id === zone.dataset.region);
      if (!reg) return;
      zoneUmschalten(state.regionen, reg, /** @type {any} */ (zone.dataset.seite || null), neu);
      beiAenderung();
    };
    zone.addEventListener('click', umschalten);
    zone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); umschalten(); }
    });
  });
}
