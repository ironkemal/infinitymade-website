// Scheibe E3: Menü, Akte, Wortliste § 6, Online-Anfragen Dauer, Privat/Selbstzahler (G-42..G-44),
// KI-Fachbereiche. Physio, Podologie und Logopädie behalten jedes Wort.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { NAV_REGISTRY, SECTOR_ALIASES, resolveSector, menueFuerFachbereich } from '../nav-registry.js';
import { akteReiterPlan } from './akte-podo.js';
import { leistungInfo, leistungenGruppieren } from './leistung-info.js';
import { behandlungsartOptionsHtml } from './anfrage-behandlungsart.js';
import { DEFAULT_VORLAGE_SEEDS, fehlendeSeedZeilen } from './vorlagen-seed.js';
import { TASK_LABELS } from './ki-nutzung.js';
import { RECHTE_GRUPPEN, renderRbacModulZeilen } from './mitarbeiter-rechte.js';
import { editorLeistungsartVorschlag, leistungsartVorschlag } from './rechnung-steuer.js';
import { ladeAnfragenDaten } from './anfrage-bearbeiten.js';
import { wortFuer } from '../api-backend/lib/fachbereich-wort.js';
import { ALLOWED_SECTORS } from '../api-backend/ai/ki-schema.js';

const lies = (/** @type {string} */ pfad) => readFileSync(new URL(`../${pfad}`, import.meta.url), 'utf8');

// Dieselbe Adresse wie in der App (mit ?v), sonst gäbe es das Modul zweimal und der Fachbereich käme nirgends an.
const VERSION = lies('module/vorlagen-seed.js').match(/fachbereich-begriffe\.js(\?v=\w+)/)?.[1];
const {
  ERGO_TEXTE, M13_SECTOR_THERAPY, KOSTENINFO_HINWEIS_630C, fb, setzeFachbereich, wendeFachbereichAn,
  privatNameWarnung, zeigeKostenHinweis, setzeErgoGkvOptionen,
} = await import(`./fachbereich-begriffe.js${VERSION}`);

/** Wörter, die ein Ergotherapie-Konto nicht lesen soll. */
const FREMD = /Rezept(?!ion)|DMRZ|[Ss]itzung|Krankengymnastik|[Pp]hysiotherap|Manuelle Therapie|Lymphdrain|Anatomie|Messreihe|Fußpflege|Fußbefund|X1906|78530|WS2|\bKG\b/;

const ANDERE = ['physiotherapy', 'podologie', 'logopaedie', 'praxis'];

// ── Menü und Akte ───────────────────────────────────────────────────────────

test('Menü: Ergo ohne Anatomiekarten; andere Fachbereiche und die Schalter-Kennung unverändert', () => {
  const physio = NAV_REGISTRY.physiotherapy;
  assert.deepEqual(menueFuerFachbereich('ergotherapie', physio).map((e) => e.id),
    physio.filter((e) => e.id !== 'beispielmodus').map((e) => e.id));
  for (const s of ANDERE) assert.equal(menueFuerFachbereich(s, physio), physio, s);
  assert.equal(SECTOR_ALIASES.ergotherapie, 'physiotherapy', 'module_visibility bleibt unter physiotherapy');
  assert.equal(resolveSector('logopaedie'), 'physiotherapy');
});

test('Akte: Ergo ohne Messreihen; Physio, Logo und Podologie unverändert', () => {
  const ergo = akteReiterPlan({ isPhysio: true, isPodo: false, sector: 'ergotherapie' });
  assert.equal(ergo.sichtbar.messreihen, false);
  assert.equal(ergo.sichtbar.rezepte, true);
  assert.equal(ergo.sichtbar.dokumente, true);
  assert.equal(ergo.rezepteText, 'Verordnungen');
  for (const sector of ['physiotherapy', 'logopaedie', undefined]) {
    assert.deepEqual(akteReiterPlan({ isPhysio: true, isPodo: false, sector }), akteReiterPlan({ isPhysio: true, isPodo: false }), String(sector));
  }
  assert.equal(akteReiterPlan({ isPhysio: true, isPodo: true, sector: 'podologie' }).sichtbar.fussbefund, true);
});

test('Muster 13: Therapiebereich hat eine Quelle', () => {
  assert.equal(M13_SECTOR_THERAPY.ergotherapie, 'ergo');
  assert.equal(M13_SECTOR_THERAPY.logopaedie, 'stimme');
  assert.doesNotMatch(lies('dashboard.js'), /SECTOR_THERAPY\s*=\s*\{/);
});

// ── Wortliste ───────────────────────────────────────────────────────────────

/** Zeichenketten eines Skripts (auch Template-Teile); Kommentare und Regex-Literale entfallen. */
function zeichenketten(/** @type {string} */ src) {
  /** @type {{ zeile: number, text: string, davor: string }[]} */
  const out = [];
  const stapel = [];
  let i = 0, zeile = 1, letzt = '';
  const merke = (/** @type {number} */ a, /** @type {string} */ text) => out.push({ zeile, text, davor: src.slice(Math.max(0, a - 4), a) });
  const zaehle = (/** @type {number} */ a, /** @type {number} */ b) => { for (let k = a; k < b; k++) if (src[k] === '\n') zeile++; };
  const template = (/** @type {number} */ start) => {
    let j = start, s = '';
    while (j < src.length) {
      if (src[j] === '\\') { s += src[j + 1]; j += 2; continue; }
      if (src[j] === '`') { merke(start - 1, s); zaehle(start, j); return { j: j + 1, auf: false }; }
      if (src[j] === '$' && src[j + 1] === '{') { merke(start - 1, s); zaehle(start, j); return { j: j + 2, auf: true }; }
      s += src[j++];
    }
    return { j, auf: false };
  };
  const nachTemplate = (/** @type {number} */ start) => {
    const t = template(start);
    if (t.auf) stapel.push(0);
    i = t.j; letzt = t.auf ? '(' : 'x';
  };
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === '\n') { zeile++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); zaehle(i, e); i = e + 2; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') { s += src[j + 1]; j += 2; } else s += src[j++]; }
      merke(i, s); i = j + 1; letzt = 'x'; continue;
    }
    if (c === '`') { nachTemplate(i + 1); continue; }
    if (c === '{') { if (stapel.length) stapel[stapel.length - 1]++; i++; letzt = c; continue; }
    if (c === '}') {
      if (stapel.length && stapel[stapel.length - 1] === 0) { stapel.pop(); nachTemplate(i + 1); continue; }
      if (stapel.length) stapel[stapel.length - 1]--;
      i++; letzt = c; continue;
    }
    if (c === '/' && (letzt === '' || '(,=:[!&|?{};+-*%<>~^'.includes(letzt))) {
      let j = i + 1, klasse = false;
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') klasse = true; else if (src[j] === ']') klasse = false; else if (src[j] === '/' && !klasse) break;
        j++;
      }
      i = j + 1; letzt = 'x'; continue;
    }
    const w = /^[A-Za-z_$À-ſ][\wÀ-ſ$]*/.exec(src.slice(i, i + 60));
    if (w) { letzt = ['return', 'typeof', 'case'].includes(w[0]) ? '(' : 'x'; i += w[0].length; continue; }
    letzt = /[\d)\]]/.test(c) ? 'x' : c; i++;
  }
  return out;
}

/** `T.de` aus dashboard.js als Objekt. */
function lieTde() {
  const src = lies('dashboard.js');
  const a = src.indexOf('const T = {');
  const b = src.indexOf('\n};', a);
  return /** @type {Record<string, string>} */ (new Function(`${src.slice(a, b + 3)} return T.de;`)());
}

/**
 * Bewusst stehen gelassen. Jede Zeile: Datei, Textanfang, Grund. „Sitzung“ im Sinne der Anmeldung
 * ist kein Fremdwort.
 */
const ANMELDUNG = /Sitzung konnte nicht bestätigt werden|Keine (gültige|aktive) Sitzung|Sitzung abgelaufen|Ihre Sitzung bleibt|stattdessen wird die Sitzung|Stattdessen wird die Sitzung|Kein Sitzungstoken|Sitzung konnte vor der Buchung|\[(zahlungseingang|sitzung-abgleich|saveRezept|schreibeVerordnung)/;
/** @type {Record<string, RegExp>} */
const ERLAUBT = {
  // Nur Physiotherapie: Katalog, Befund, amtliche Listen, Formulare, Kürzel-Daten.
  'dashboard.js': /^(Krankengymnastik Einzel|Manuelle (Therapie|Lymphdrainage( \d+ min)?)$|KG[- ]|KG$)|zygote-fallback|^Physiotherapie$/,
  'module/physio-befund.js': /Physiotherapeutische Befunde/,            // E4b ersetzt den Befund
  'module/physio-befund-katalog.js': /Manuelle Therapie/,
  'module/physio-katalog-migration.js': /Lymphdrainage/,
  'module/heilmittel-kuerzel.js': /^KG$/,
  'module/lhb-bvb-liste.js': /Entstauungstherapie/,                     // amtlicher Wortlaut
  'module/verordnung-pruefung.js': /Anlage 3a § 125 Abs\. 1 SGB V Physiotherapie/,   // Quellenangabe
  'module/verordnung-regeln.js': /^Physiotherapie$/,
  'module/verordnung-import.js': /^Physiotherapie$/,
  'module/patienten-import.js': /^Physiotherapie$/,
  'module/abrechnungsstatus.js': /Physiotherapie · Ergotherapie · Logopädie/,
  'module/heilmittel-zeilen.js': /Physiotherapie und Ergotherapie/,
  'module/verordnung-einheiten.js': /Physiotherapie und Ergotherapie/,
  'module/rezept-text-scan.js': /^(Krankengymnastik( am Gerät)?|Manuelle (Therapie|Lymphdrainage))$/,   // Vergleichsliste für gelesene Namen, nicht sichtbar
  'module/rezept-vordruck.js': /^Physiotherapie$/,   // Aufdruck auf dem Papier, dient der Ausrichtung, nicht sichtbar
  'module/rezept-barcode.js': /Nur Physiotherapie \(1\), Podologie \(2\) und Ergotherapie/,
  'module/anamnese-formulare.js': /^(Physiotherapie|Rezept-Sitzungen|Anamnese Physiotherapie)$/,   // nur Physio-Bogen
  'module/anfrage-behandlungsart.js': /^(Physiotherapie|Krankengymnastik.*|Manuelle Therapie \(MT\)|Lymphdrainage \(MLD\)|Bin mir unsicher \/ steht auf dem Rezept)$/,
  'module/anfrage-anliegen.js': /./,                                     // nur Podologie
  'module/leistung-info.js': /Krankengymnastik|physiotherap|Lymphdrain|Manuelle Therapie/,   // Kurztexte durch fb(), Gruppen/Regeln nur bei Physio-Namen
  'module/anamnese.js': /Vorschlag aus dem Fußbefund/,                   // nur Podologie
  'module/patientenkarte.js': /^Fußbefund erhoben$/,                     // nur Podologie
  'module/physio-gkv-preise.js': /^X1906$/,
  'module/rechnung-dmrz.js': /DMRZExport|infinitymade\.de\/dmrz|^DMRZ-$/,   // Dateiformat
  'module/kalender-blocker-regel.js': /^Teamsitzung( \/ Meeting)?$/,   // Besprechung im Team, keine Behandlung
  'module/kalender-mobil.js': /^Teamsitzung, Fahrtzeit, Verwaltung$/,   // ebenso
  'module/fernhilfe.js': /^Ich bitte um eine kurze Fernhilfe-Sitzung\.$/,   // Support-Sitzung, keine Behandlung
  'module/neuigkeiten.js': /^(Teamsitzung, Fahrtzeit und Verwaltung|Wenn das lokale Praxura-Diktat|In Physiotherapie, Ergotherapie und Logopädie steht oben|Zu planende Rezepte direkt im Kalender)/,   // Release-Notizen für alle Fachbereiche
  'module/rechnungsempfaenger.js': /^Physiotherapeutische Behandlung$|„Physiotherapeutische Behandlung“/,   // je Fachbereich eigener Name; Beispiel im festen Einwilligungstext
  'module/zurueck-navigation.js': /^Anatomiekarten$/,                    // Seite für Ergo nicht erreichbar
};
/** Reine Kennungen (Selektoren, IDs, Schlüssel) sind kein Text. */
const KENNUNG = /^[a-z0-9_.#\-/[\]="': ,>()]*$|^[a-z]+[A-Z]\w*$|^[#.]/;

test('Wortliste: jeder sichtbare Skripttext läuft durch die Tabelle oder ist begründet ausgenommen', () => {
  const dateien = ['dashboard.js', 'booking-request.js', ...readdirSync(new URL('.', import.meta.url))
    .filter((f) => f.endsWith('.js') && !f.endsWith('.test.js') && f !== 'fachbereich-begriffe.js').map((f) => `module/${f}`)];
  const tdeWerte = new Set(Object.values(lieTde()));
  const offen = [];
  for (const datei of dateien) {
    for (const { zeile, text, davor } of zeichenketten(lies(datei))) {
      const ohneKennungen = text.replace(/\b[a-z]+[A-Z_]\w*/g, '');   // IDs wie anfSitzungen sind kein Text
      if (!FREMD.test(ohneKennungen) || KENNUNG.test(text) || davor.endsWith('fb(') || ERGO_TEXTE.has(text)) continue;
      if (/^module\/(fussbefund|fussbefund-archiv|podo[\w-]*)\.js$/.test(datei)) continue;   // nur Podologie
      if (tdeWerte.has(text) || ANMELDUNG.test(text) || ERLAUBT[datei]?.test(text)) continue;
      offen.push(`${datei}:${zeile}: ${text.replace(/\s+/g, ' ').slice(0, 140)}`);
    }
  }
  assert.deepEqual(offen, []);
});

test('Wortliste: alle T.de-Texte sind für Ergo frei von Fremdwörtern, für andere unverändert', () => {
  for (const sector of ANDERE) {
    const tde = lieTde();
    wendeFachbereichAn(tde, sector, null);
    assert.deepEqual(tde, lieTde(), sector);
  }
  const tde = lieTde();
  wendeFachbereichAn(tde, 'ergotherapie', null);
  // Podologie- und Anmeldetexte, die ein Ergo-Konto nie sieht bzw. die die Anmeldung meinen.
  const nie = /^(nav_fussstatus|fussstatus_sub|fuss_|pod_|podo|sitz_leer_podo|kiosk_forgot_confirm)/;
  const offen = Object.entries(tde).filter(([k, v]) => !nie.test(k) && FREMD.test(v));
  assert.deepEqual(offen, []);
  setzeFachbereich(null);
});

test('Wortliste: feste Texte in dashboard.html und booking-request.html stehen in der Tabelle', () => {
  // Abschnitte, die ein Ergo-Konto nie sieht (nur Physio, nur Podologie, Anatomiekarten).
  const nie = /^(Fußbefund|🦶 Fußbefund|Messreihen|Anatomiekarten|Anatomiekarten für Patientengespräche|3D-Anatomie — Zygote Body|Externe Anatomie-Anwendung\..*|Legen Sie die Bedeutung der Zeichen im Fußbefund fest\..*|Rezept-Sitzungen|Physiotherapie|Ist auf dem Rezept „Hausbesuch: Ja“ angekreuzt\?|Was steht auf Ihrem Rezept unter „Heilmittel“\?)$/;
  // Die GKV-Positionsliste und die Zertifikate werden für Ergo ersetzt bzw. ausgeblendet.
  const ersetzt = /^(X\d{4} |— (Manuelle|Krankengymnastik)|KG-ZNS )|^X1906$/;
  const offen = [];
  for (const datei of ['dashboard.html', 'booking-request.html']) {
    const html = lies(datei).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
    const texte = [...html.matchAll(/>([^<>]+)</g)].map((m) => m[1]);
    texte.push(...[...html.matchAll(/\b(?:placeholder|title|aria-label|alt|data-hint)="([^"]*)"/g)].map((m) => m[1]));
    for (const roh of texte) {
      const text = roh.replace(/&amp;/g, '&').replace(/&shy;|&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
      if (FREMD.test(text) && !ERGO_TEXTE.has(text) && !nie.test(text) && !ersetzt.test(text)) offen.push(`${datei}: ${text.slice(0, 160)}`);
    }
  }
  assert.deepEqual(offen, []);
});

test('Wortliste: die Ergo-Sätze sind ausgeschrieben, ohne Fremdwörter, jeder Schlüssel wird gebraucht', () => {
  const quelle = ['dashboard.js', 'dashboard.html', 'booking-request.html', 'booking-request.js', 'onboarding.html', 'api-backend/booking/sitzung-abschliessen.js',
    ...readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js') && f !== 'fachbereich-begriffe.js').map((f) => `module/${f}`)]
    .map(lies).join('\n').replace(/\\(['"])/g, '$1').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  for (const [alt, neu] of ERGO_TEXTE) {
    assert.doesNotMatch(neu, FREMD, `${alt} → ${neu}`);
    assert.ok(quelle.includes(alt.replace(/\s+/g, ' ')), `Schlüssel ohne Fundstelle: ${alt}`);
  }
});

test('Wortliste: außerhalb der Ergotherapie gibt fb() jeden Text unverändert zurück', () => {
  for (const sector of [...ANDERE, null, 'default']) {
    setzeFachbereich(sector);
    for (const alt of ERGO_TEXTE.keys()) assert.equal(fb(alt), alt);
  }
  setzeFachbereich(null);
});

test('Vorlagen, KI-Nutzung, Rechte, Anfrage-Auswahl und Leistungstexte folgen dem Fachbereich', () => {
  // `such` sind Suchwörter, die niemand liest.
  const sichtbar = (/** @type {string} */ name) => JSON.stringify({ ...leistungInfo({ name }), such: '' });
  const lesen = () => ({
    seeds: JSON.stringify(fehlendeSeedZeilen(DEFAULT_VORLAGE_SEEDS.map((s) => s.vorlage_type), 'o1')),
    ki: JSON.stringify(TASK_LABELS),
    rechte: JSON.stringify(RECHTE_GRUPPEN),
    auswahl: behandlungsartOptionsHtml('ergotherapie', '', 'Bitte wählen…'),
    bobath: sichtbar('Behandlung nach Bobath'),
    fango: sichtbar('Wärmepackung Fango'),
  });
  setzeFachbereich('physiotherapy');
  const physio = lesen();
  assert.match(physio.seeds, /Rezeptvorderseite/);
  assert.match(physio.seeds, /physiotherapeutische/);
  assert.match(physio.ki, /Rezept-Erkennung/);
  assert.match(physio.bobath, /Krankengymnastik/);
  setzeFachbereich('ergotherapie');
  const ergo = lesen();
  assert.match(ergo.seeds, /Verordnungsvorderseite/);
  assert.match(ergo.seeds, /ergotherapeutische/);
  for (const k of ['seeds', 'ki', 'bobath', 'fango']) assert.doesNotMatch(ergo[/** @type {'ki'} */ (k)].replace(/"vorlage_type":"\w+"|rezept-\w+/g, ''), FREMD, k);
  // Der gesendete Wert bleibt, nur die Anzeige ändert sich.
  assert.match(ergo.auswahl, /value="Bin mir unsicher \/ steht auf dem Rezept">Bin mir unsicher \/ steht auf der Verordnung</);
  assert.match(renderRbacModulZeilen(), /style="display:none">\s*<input type="checkbox" data-perm="anatomiekarten"/);
  const gruppen = leistungenGruppieren(Array.from({ length: 10 }, (_, i) => ({ name: i < 5 ? `Wärmepackung ${i}` : `Behandlung nach Bobath ${i}` })));
  assert.equal(gruppen?.some((g) => g.titel === 'Krankengymnastik'), false);
  setzeFachbereich(null);
  assert.doesNotMatch(renderRbacModulZeilen(), /style="display:none"/);
});

// ── Privat, Selbstzahler, Umsatzsteuer ──────────────────────────────────────

test('G-42: Privatleistung mit Kassennamen warnt nur bei Ergo und nur ohne GKV-Position', () => {
  setzeFachbereich('ergotherapie');
  assert.ok(privatNameWarnung({ title: '54102' }));
  assert.ok(privatNameWarnung({ title: 'Motorisch-funktionelle Behandlung (privat)' }));
  assert.equal(privatNameWarnung({ title: 'Alltagsbegleitung zu Hause' }), null);
  assert.equal(privatNameWarnung({ title: '54102', gkv_position_nr: 'X4102' }), null);
  setzeFachbereich('physiotherapy');
  assert.equal(privatNameWarnung({ title: '54102' }), null);
});

test('G-43: Kostenhinweis bei Privat und Selbstzahler, keine Sperre, keine Erstattungsaussage', () => {
  /** @type {any} */
  let el = null;
  const anker = { after: (/** @type {any} */ e) => { el = e; } };
  const doc = {
    getElementById: (/** @type {string} */ id) => (id === 'rzArtLeiste' ? anker : el),
    createElement: () => ({ hidden: false, setAttribute() {} }),
  };
  setzeFachbereich('physiotherapy');
  zeigeKostenHinweis(doc, 'privat');
  assert.equal(el, null);
  setzeFachbereich('ergotherapie');
  zeigeKostenHinweis(doc, 'privat');
  assert.equal(el.textContent, KOSTENINFO_HINWEIS_630C);
  assert.equal(el.hidden, false);
  zeigeKostenHinweis(doc, 'kassen');
  assert.equal(el.hidden, true);
  zeigeKostenHinweis(doc, 'selbstzahler');
  assert.equal(el.hidden, false);
  assert.match(KOSTENINFO_HINWEIS_630C, /Textform.*§ 630c Abs\. 3 BGB/);
  assert.doesNotMatch(KOSTENINFO_HINWEIS_630C, /[Ee]rstatt/);
  setzeFachbereich(null);
});

test('G-44: Kurse und Prävention ohne Verordnung werden nie steuerfrei vorgeschlagen', () => {
  for (const leistung of ['Präventionskurs Entspannung', 'Elternberatung', 'Lerntraining']) {
    assert.equal(editorLeistungsartVorschlag({ hatVerordnung: false, zeilen: [{ description: leistung }] }), 'offen', leistung);
    assert.notEqual(leistungsartVorschlag({}), 'medizinisch', leistung);
  }
});

test('GKV-Positionsauswahl: nur Ergo, Preis nur aus dem gültigen Stand', () => {
  const doc = { createElement: (/** @type {string} */ tag) => ({ tag, value: '', textContent: '', label: '', kinder: /** @type {any[]} */ ([]), appendChild(/** @type {any} */ k) { this.kinder.push(k); } }) };
  const bauen = (/** @type {string} */ tag) => {
    /** @type {any[]} */
    let kinder = [];
    setzeErgoGkvOptionen({ ownerDocument: doc, replaceChildren: (/** @type {any[]} */ ...k) => { kinder = k; } }, tag);
    return kinder[1].kinder;
  };
  const gueltig = bauen('2026-12-26');
  assert.ok(gueltig.every((/** @type {any} */ o) => /^X4/.test(o.value) && /€$/.test(o.textContent)));
  assert.ok(bauen('2026-01-01').every((/** @type {any} */ o) => !/€/.test(o.textContent)));
});

test('Positionsauswahl: Ohne Stichtag gilt der Berliner Kalendertag, nicht der UTC-Tag', (t) => {
  // 30.06.2026 22:30 UTC ist in Berlin schon der 01.07.2026: Ab dann gelten die Ergo-Preise.
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 5, 30, 22, 30) });
  const doc = { createElement: () => ({ kinder: [], appendChild(/** @type {any} */ k) { this.kinder.push(k); } }) };
  /** @type {any[]} */
  let kinder = [];
  setzeErgoGkvOptionen({ ownerDocument: doc, replaceChildren: (/** @type {any[]} */ ...k) => { kinder = k; } });
  assert.ok(kinder[1].kinder.every((/** @type {any} */ o) => /€$/.test(o.textContent)));
});

test('Einrichtung: Ergo-Vorlagen haben eigene Namen, keinen Preisvorschlag und kein Physio-Beispiel', () => {
  const src = lies('onboarding.js');
  const block = src.slice(src.indexOf('  ergotherapie: ['), src.indexOf('  podologie: ['));
  const namen = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(namen.length >= 1);
  assert.doesNotMatch(block, /price: \d/);
  setzeFachbereich('ergotherapie');
  for (const title of namen) assert.equal(privatNameWarnung({ title }), null, title);
  setzeFachbereich(null);
  assert.match(src, /ergo \? 'z\.B\. Ergotherapie Müller'/);
});

// ── Online-Anfragen, KI, Servertexte ────────────────────────────────────────

test('Online-Anfragen: bei Ergo gilt die Regelzeit der Position, sonst die Leistungsdauer', async () => {
  const dienste = [{ id: 's1', duration_minutes: 30, gkv_position_nr: 'X4103' }];
  /** @type {any} */
  const kette = new Proxy({}, { get: (_z, name) => (name === 'then'
    ? (/** @type {any} */ f) => f({ data: dienste, error: null })
    : () => kette) });
  const supabase = { from: () => kette };
  const laden = () => ladeAnfragenDaten({
    auth: /** @type {any} */ ({ getSession: async () => ({ data: { session: { access_token: 't' } } }) }),
    api: '', ownerId: 'o1', status: 'pending', supabase,
    fetchFn: /** @type {any} */ (async () => ({ ok: true, status: 200, json: async () => ({ requests: [{ id: 'r1', service_id: 's1', services: { duration_minutes: 30 } }] }) })),
  });
  setzeFachbereich('ergotherapie');
  assert.equal((await laden())[0].services.duration_minutes, 60);
  setzeFachbereich('physiotherapy');
  assert.equal((await laden())[0].services.duration_minutes, 30);
  setzeFachbereich(null);
});

test('KI: alle gespeicherten Fachbereich-Schreibweisen sind erlaubt, alte bleiben', () => {
  for (const s of ['physiotherapy', 'podologie', 'ergotherapie', 'logopaedie', 'podology', 'ergotherapy', 'physiotherapie']) {
    assert.ok(ALLOWED_SECTORS.has(s), s);
  }
});

test('Servertexte: nur Ergo liest „Verordnung“', () => {
  for (const b of ['ergo', 'ergotherapie']) assert.equal(wortFuer(b, 'Rezept', 'Verordnung'), 'Verordnung');
  for (const b of ['physio', 'physiotherapy', 'podo', 'logopaedie', null]) assert.equal(wortFuer(b, 'Rezept', 'Verordnung'), 'Rezept');
});
