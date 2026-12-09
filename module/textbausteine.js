/**
 * Textbausteine für Behandlungsnotizen (Phase F, 09.12.2026).
 *
 * Warum eine feste Liste im Code und keine Tabelle: die Sätze sind fachliche Vorlagen (podoloji-Agent),
 * keine Praxisdaten; die Praxis passt den eingefügten Text danach frei an. Eine eigene Tabelle käme erst,
 * wenn Praxen eigene Bausteine pflegen wollen (dann mit Register-Eintrag, nicht hier still nachrüsten).
 * `document_vorlagen` ist dafür nicht gedacht (CHECK nur Rechnungs-/Quittungstypen).
 *
 * Einsatz: Knopf „Textbaustein“ neben einem <textarea>; Tippen filtert, Klick fügt an der Cursorstelle ein.
 * Erst Podologie (Vertikal-Regel); Physio/Ergo/Logo bekommen eigene Listen, wenn ihre Doku dran ist.
 */

/** @typedef {{ gruppe: string, orte: string[], texte: string[] }} BausteinGruppe */

/**
 * Inhalt: podoloji-Agent 09.12.2026 auf Grundlage Anlage 1a/1b (Monofilament/Stimmgabel: NVL Fußkomplikationen).
 * VORLÄUFIG — noch nicht von einer Podologin geprüft (Melih-Liste: Beta-1 gegenlesen lassen).
 * Regeln (podoloji): Messergebnisse nie als Normalbefund vorgeben, Ergebnis immer „…“; kein Wagner-Grad/UI-Stadium/
 * Diagnose/ICD, kein „unverändert zum Vorbefund“, keine HPNR/Lokalisation (eigene Felder).
 * `orte`: behandlung = Notiz der Tagesbehandlung, befund = Bemerkungen im Fußbefund (keine Maßnahmen-Sätze).
 * @type {Record<string, BausteinGruppe[]>}
 */
export const TEXTBAUSTEINE = {
  podo: [
    { gruppe: "Befund / Hautzustand", orte: ["behandlung"], texte: [
      "Inspektion beider Füße inkl. Zehenzwischenräume durchgeführt.",
      "Beschwerden laut Patient: …",
      "Hautzustand: …",
      "Hyperkeratose/Clavus an …, Ausprägung: …",
      "Keine offenen Hautdefekte festgestellt.",
    ] },
    { gruppe: "Hornhautabtragung", orte: ["behandlung"], texte: [
      "Hyperkeratose an … unter Schonung der Keimschicht abgetragen.",
      "Clavus an … entfernt.",
      "Nagelfalzverhornung an … abgetragen.",
      "Haut mit … gepflegt.",
    ] },
    { gruppe: "Nagelbearbeitung", orte: ["behandlung"], texte: [
      "Nägel beider Füße gekürzt, Kanten geglättet.",
      "Verdickte Nagelplatte an … ausgedünnt.",
      "Vom Einwachsen bedrohten Nagelrand an … bearbeitet.",
      "Tamponade an … eingelegt.",
    ] },
    { gruppe: "Nagelspange", orte: ["behandlung"], texte: [
      "Nagelkorrekturspange (Typ: …) an … angepasst und aufgesetzt.",
      "Nagelspange an … nachreguliert.",
      "Sitz und Passgenauigkeit der Spange an … kontrolliert: …",
      "Nagelspange an … abgenommen.",
      "Fotodokumentation Nagel an … erstellt.",
    ] },
    { gruppe: "Sensibilität", orte: ["behandlung", "befund"], texte: [
      "Monofilament (10 g) re: … von …, li: … von … Messpunkten erkannt.",
      "Stimmgabel (128 Hz) re: …/8, li: …/8.",
    ] },
    { gruppe: "Durchblutung", orte: ["behandlung", "befund"], texte: [
      "Fußpulse (A. dorsalis pedis / A. tibialis post.) re: …, li: …",
      "Hautfarbe und -temperatur: …",
    ] },
    { gruppe: "Schutz / Verband", orte: ["behandlung"], texte: [
      "Druck- und Reibungsschutz an … angelegt (…).",
      "Bagatellverletzung an …: desinfiziert und steril abgedeckt.",
    ] },
    { gruppe: "Aufklärung / Schuhwerk", orte: ["behandlung", "befund"], texte: [
      "Schuhwerk kontrolliert: …",
      "Einlagen auf Verwendbarkeit geprüft: …",
      "Zu täglicher Fußinspektion und Hautpflege beraten.",
      "Hinweis: keine scharfen Instrumente, nicht barfuß laufen, Wassertemperatur prüfen.",
    ] },
    { gruppe: "Auffälligkeiten / Arzt", orte: ["behandlung", "befund"], texte: [
      "Auffälligkeit an …: … – Vorstellung beim Arzt empfohlen.",
      "Verordnenden Arzt am … über … informiert (Weg: …).",
      "Behandlung an … wegen … nicht/eingeschränkt durchgeführt.",
    ] },
    { gruppe: "Empfehlung", orte: ["befund"], texte: [
      "Therapieempfehlung: …",
      "Empfohlenes Intervall: … Wochen",
    ] },
  ],
};

/** Gruppen eines Fachbereichs für einen Ort. */
export function bausteineFuer(fachbereich, ort) {
  return (TEXTBAUSTEINE[fachbereich] || []).filter((g) => !ort || g.orte.includes(ort));
}

/** Steht noch ein „…“-Platzhalter im Text? (Hinweis beim Speichern, keine Sperre.) */
export function hatOffenePlatzhalter(text) {
  return String(text || '').includes('…');
}

export const PLATZHALTER_HINWEIS = 'Hinweis: In der Notiz steht noch ein „…“ aus einem Textbaustein — bitte ergänzen.';

/** Kleinbuchstaben, Umlaute/ß aufgelöst — „fuss“ findet „Fuß“. */
export function normalisiere(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Flache Trefferliste; jedes Suchwort muss im Text oder im Gruppennamen vorkommen.
 * @param {BausteinGruppe[]} gruppen
 * @param {string} suche
 * @param {number} [max]
 * @returns {{ gruppe: string, text: string }[]}
 */
export function sucheBausteine(gruppen, suche, max = 40) {
  const woerter = normalisiere(suche).split(/\s+/).filter(Boolean);
  const treffer = [];
  for (const g of gruppen || []) {
    for (const text of g.texte || []) {
      const heuhaufen = normalisiere(`${g.gruppe} ${text}`);
      if (woerter.every((w) => heuhaufen.includes(w))) treffer.push({ gruppe: g.gruppe, text });
      if (treffer.length >= max) return treffer;
    }
  }
  return treffer;
}

/**
 * Fügt `baustein` an der Cursorstelle ein, mit Leerzeichen/Zeilenumbruch als Trenner, und setzt den Cursor
 * dahinter. Reine Textlogik, damit testbar.
 * @param {string} wert
 * @param {number} start
 * @param {number} ende
 * @param {string} baustein
 * @returns {{ wert: string, cursor: number }}
 */
export function fuegeEin(wert, start, ende, baustein) {
  const vorher = String(wert || '').slice(0, start);
  const nachher = String(wert || '').slice(ende);
  const trennerVor = vorher && !/\s$/.test(vorher) ? ' ' : '';
  const trennerNach = nachher && !/^\s/.test(nachher) ? ' ' : '';
  const neu = vorher + trennerVor + baustein + trennerNach + nachher;
  return { wert: neu, cursor: (vorher + trennerVor + baustein).length };
}

function esc(t) {
  return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Knopf neben einem Notizfeld.
 * @param {string} zielId  id des <textarea>
 * @param {string} [fachbereich]
 * @param {string} [ort]  behandlung | befund
 */
export function bausteinKnopfHtml(zielId, fachbereich = 'podo', ort = 'behandlung') {
  if (!bausteineFuer(fachbereich, ort).length) return '';
  return `<button type="button" class="btn-ghost btn-sm tb-knopf" data-tb-ziel="${esc(zielId)}" data-tb-fach="${esc(fachbereich)}" data-tb-ort="${esc(ort)}"
    title="Textbaustein suchen und an der Cursorstelle einfügen" style="padding:2px 8px;font-size:12px;">Textbaustein</button>`;
}

let offen = null;   // { box, schliessen }

function schliesse() {
  if (!offen) return;
  offen.schliessen();
  offen = null;
}

/**
 * Öffnet die Suchliste unter dem Knopf. Ein offenes Fenster wird vorher geschlossen.
 * @param {HTMLButtonElement} knopf
 */
function oeffne(knopf) {
  schliesse();
  const ziel = /** @type {HTMLTextAreaElement|null} */ (document.getElementById(knopf.dataset.tbZiel || ''));
  const gruppen = bausteineFuer(knopf.dataset.tbFach || 'podo', knopf.dataset.tbOrt || 'behandlung');
  if (!ziel || !gruppen.length) return;
  const auswahl = { start: ziel.selectionStart ?? ziel.value.length, ende: ziel.selectionEnd ?? ziel.value.length };

  const box = document.createElement('div');
  box.className = 'tb-box';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Textbausteine');
  box.style.cssText = 'position:absolute;z-index:3000;width:min(420px,90vw);max-height:320px;display:flex;flex-direction:column;'
    + 'background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:8px;'
    + 'box-shadow:0 8px 24px rgba(0,0,0,.25);padding:8px;gap:6px;';
  box.innerHTML = `<input type="search" class="tb-suche" placeholder="Suchen, z. B. Hornhaut" autocomplete="off"
      style="padding:6px 8px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid);color:var(--text-main);font-size:13px;">
    <div class="tb-liste" role="listbox" style="overflow:auto;display:flex;flex-direction:column;gap:2px;"></div>`;
  const r = knopf.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + window.innerWidth - 440))}px`;
  box.style.top = `${window.scrollY + r.bottom + 4}px`;
  document.body.appendChild(box);

  const suche = /** @type {HTMLInputElement} */ (box.querySelector('.tb-suche'));
  const liste = /** @type {HTMLElement} */ (box.querySelector('.tb-liste'));
  const zeichne = () => {
    const treffer = sucheBausteine(gruppen, suche.value);
    liste.innerHTML = treffer.length
      ? treffer.map((t, i) => `<button type="button" class="tb-eintrag" role="option" data-i="${i}"
          style="text-align:left;padding:6px 8px;border:none;border-radius:6px;background:none;color:var(--text-main);font-size:13px;cursor:pointer;">
          <span style="display:block;font-size:11px;color:var(--text-muted);">${esc(t.gruppe)}</span>${esc(t.text)}</button>`).join('')
      : '<div style="padding:6px 8px;font-size:12px;color:var(--text-muted);">Kein Baustein passt.</div>';
    liste.querySelectorAll('.tb-eintrag').forEach((b) => {
      b.addEventListener('mouseenter', () => { /** @type {HTMLElement} */ (b).style.background = 'var(--bg-hover)'; });
      b.addEventListener('mouseleave', () => { /** @type {HTMLElement} */ (b).style.background = 'none'; });
      b.addEventListener('click', () => {
        const t = treffer[Number(/** @type {HTMLElement} */ (b).dataset.i)];
        if (!t) return;
        const neu = fuegeEin(ziel.value, auswahl.start, auswahl.ende, t.text);
        ziel.value = neu.wert;
        ziel.dispatchEvent(new Event('input', { bubbles: true }));
        schliesse();
        ziel.focus();
        ziel.setSelectionRange(neu.cursor, neu.cursor);
      });
    });
  };
  suche.addEventListener('input', zeichne);

  const draussen = (/** @type {MouseEvent} */ e) => {
    if (!box.contains(/** @type {Node} */ (e.target)) && e.target !== knopf) schliesse();
  };
  const taste = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape') { schliesse(); knopf.focus(); } };
  setTimeout(() => document.addEventListener('mousedown', draussen), 0);
  document.addEventListener('keydown', taste);
  offen = {
    box,
    schliessen: () => {
      document.removeEventListener('mousedown', draussen);
      document.removeEventListener('keydown', taste);
      box.remove();
    },
  };
  zeichne();
  suche.focus();
}

/**
 * Verdrahtet alle Baustein-Knöpfe unterhalb von `wurzel` (mehrfacher Aufruf schadet nicht).
 * @param {ParentNode} [wurzel]
 */
export function verdrahteTextbausteine(wurzel = document) {
  wurzel.querySelectorAll('.tb-knopf').forEach((node) => {
    const knopf = /** @type {HTMLButtonElement} */ (node);
    if (knopf.dataset.tbVerdrahtet) return;
    knopf.dataset.tbVerdrahtet = '1';
    knopf.addEventListener('click', (e) => { e.preventDefault(); oeffne(knopf); });
  });
}
