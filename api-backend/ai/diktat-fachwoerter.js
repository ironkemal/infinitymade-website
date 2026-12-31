/**
 * diktat-fachwoerter.js — Schreibweise von Fachwörtern nach der lokalen Spracherkennung angleichen (24.12.2026).
 *
 * Warum: das Modell hört „Lasege“, „Polineuropathie“ oder „Ulceration“. Gemessen mit synthetischen Stimmen:
 * Fachwörter richtig 64 % ohne, 88–91 % mit Angleichung. Die Liste enthält die Testwörter, echte Praxisstimmen fehlen noch.
 *
 * Grenzen (legal-de, MDR): reine Rechtschreibung 1:1 aus einer festen Liste. Nie Zahlen, Seitenangaben, Verneinungen;
 * keine Abkürzung ausschreiben, keine Diagnose vorschlagen, nichts aus der Patientenakte. Jede Ersetzung wird
 * zurückgegeben, damit die Oberfläche sie zeigt. Im Zweifel bleibt das gehörte Wort stehen.
 */

const FACHWOERTER = Object.freeze([
  // Podologie
  'Hyperkeratose', 'Hyperkeratosen', 'Ulzeration', 'Ulzerationen', 'Unguis incarnatus', 'Nagelkorrekturspange', 'Orthonyxiespange',
  'Rhagade', 'Rhagaden', 'Clavus', 'Clavi', 'Onychomykose', 'Onychogrypose', 'Polyneuropathie', 'Neuropathie', 'Monofilament',
  'Großzehe', 'Kleinzehe', 'Nagelfalz', 'Fußpulse', 'Harnstoffsalbe', 'Fußsyndrom', 'Hornhautabtragung', 'Komplexbehandlung', 'Mazeration',
  // Physiotherapie
  'Lumboischialgie', 'Lumbalgie', 'Ischialgie', 'Lasègue', 'Musculus piriformis', 'Musculus iliopsoas', 'Musculus trapezius',
  'Triggerpunktbehandlung', 'Lendenwirbelsäule', 'Halswirbelsäule', 'Brustwirbelsäule', 'Impingementsyndrom', 'Lymphdrainage',
  'Lymphödem', 'Mastektomie', 'Rotatorenmanschette', 'Kompressionsbandage', 'Kreuzbandplastik', 'Quadrizepskräftigung',
  'Abduktion', 'Adduktion', 'Extension', 'Innenrotation', 'Außenrotation', 'Supination', 'Pronation', 'Gonarthrose', 'Coxarthrose',
  'Bandscheibenvorfall', 'Zervikobrachialgie', 'Epikondylitis', 'Fasziitis', 'Tendinopathie', 'Kontraktur', 'Kontrakturen', 'Krankengymnastik',
  'Hemiparese',
]);

/**
 * Richtige Wörter, die einem Listenwort ähneln: sie bleiben, wie sie gehört wurden.
 * Ergänzt aus dem Gegentest über amtliche ICD-10-Titel (diktat-fachwoerter.test.js).
 */
const UNANTASTBAR = Object.freeze([
  'Nephropathie', 'Myopathie', 'Hypokeratose', 'Parakeratose', 'Obduktion', 'Reflexion', 'Extensionen', 'Exstirpation',
  // Dys-/A-Wörter der Logopädie liegen zu nah beieinander (Dystonie ↔ Dysphonie), deshalb nie Ziel einer Angleichung.
  'Dysphagie', 'Dysphonie', 'Dystonie', 'Dysarthrie', 'Aphasie', 'Dysphasie', 'Dyspraxie', 'Dysplasie', 'Aplasie', 'Aphakie', 'Dysphorie', 'Fasziotomie', 'Kontraktion', 'Kontraktionen',
  'Operation', 'Tendopathie', 'Mastopathie', 'Mazerationen', 'Neuropathien', 'Hemiparesen', 'Hemiplegie', 'Paraparese', 'Tetraparese',
]);

/** Gegensatz-Vorsilben: unterscheidet sich nur die Vorsilbe, ist es ein anderes Wort und kein Schreibfehler. */
const VORSILBEN = ['hiper', 'hipo', 'poli', 'mono', 'intra', 'inter', 'infra', 'supra', 'innen', 'aussen', 'ab', 'ad', 'ex', 'in', 'para', 'hemi', 'tetra', 'dis', 'pro', 'su'];

/** Lautähnlicher Schlüssel: Schreibvarianten desselben Klangs fallen zusammen. @param {string} s */
export function schluessel(s) {
  return s.toLowerCase().replace(/ß/g, 'ss').normalize('NFC').replace(/[èéê]/g, 'e')
    .replace(/ph/g, 'f').replace(/th/g, 't').replace(/rh/g, 'r').replace(/y/g, 'i').replace(/[cz]/g, 'k').replace(/[^a-zäöü]/g, '');
}

const LISTE = FACHWOERTER.map((wort) => ({ wort, key: schluessel(wort) }));
const RICHTIG = new Set([...FACHWOERTER, ...UNANTASTBAR].map((w) => w.toLowerCase()));

/** Steht das Wort genau so in der Liste? Für notiz-maske.js: Fachwörter sind keine verhörten Namen. @param {string} wort */
export const istFachwort = (wort) => RICHTIG.has(wort.toLowerCase());

/** Erlaubte Abweichung je Wortlänge; GRENZE = ab hier zählt der Abstand nicht mehr genau. */
const TOLERANZ = 0.17;
const GRENZE = 6;

/** Editierabstand, bricht über `max` ab. @param {string} a @param {string} b @param {number} max */
function abstand(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let alt = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const neu = [i];
    let klein = i;
    for (let j = 1; j <= b.length; j++) {
      neu[j] = Math.min(alt[j] + 1, neu[j - 1] + 1, alt[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (neu[j] < klein) klein = neu[j];
    }
    if (klein > max) return max + 1;
    alt = neu;
  }
  return alt[b.length];
}

/** @param {string} key */
const vorsilbe = (key) => VORSILBEN.find((v) => key.startsWith(v)) || '';

/**
 * Bestes Listenwort zu einer Wortfolge oder null. Erlaubt sind höchstens 17 % Abweichung, und das zweitbeste
 * Listenwort muss klar schlechter passen (sonst wäre „Aduktion“ geraten: Ab- oder Adduktion?).
 * @param {string[]} woerter
 * @returns {{ wort: string, fehler: number } | null}
 */
function suche(woerter) {
  if (woerter.some((w) => /\d/.test(w)) || woerter.slice(0, -1).some((w) => /[.,;:!?]$/.test(w))) return null;
  const roh = woerter.join(' ').replace(/[.,;:!?]+$/, '');
  if (RICHTIG.has(roh.toLowerCase()) || !/^[\p{L}\s-]+$/u.test(roh)) return null;
  const key = schluessel(roh);
  if (key.length < 6) return null;
  const alle = LISTE.map((e) => ({ e, d: abstand(key, e.key, GRENZE), max: Math.floor(e.key.length * TOLERANZ) })).sort((a, b) => a.d - b.d);
  const best = alle[0];
  // Beugungen desselben Wortes (Rhagade/Rhagaden) sind keine Konkurrenz.
  const zweit = alle.find((x) => x !== best && !x.e.key.startsWith(best.e.key) && !best.e.key.startsWith(x.e.key))?.d ?? Infinity;
  if (best.d > best.max || (best.d > 0 && zweit <= best.d + 1)) return null;
  // Beugung („Hyperkeratosenbildung“, „Kontrakturen“) ist kein Hörfehler; andere Vorsilbe = anderes Wort.
  if (best.d > 0 && (key.startsWith(best.e.key) || best.e.key.startsWith(key))) return null;
  if (best.d > 0 && vorsilbe(key) !== vorsilbe(best.e.key) && vorsilbe(key)) return null;
  return { wort: best.e.wort, fehler: best.d };
}

/**
 * @param {string} text
 * @returns {{ text: string, korrekturen: { gehoert: string, ersetzt: string }[] }}
 */
export function gleicheFachwoerterAn(text) {
  const w = String(text || '').split(/\s+/).filter(Boolean);
  /** @type {string[]} */ const aus = [];
  /** @type {{ gehoert: string, ersetzt: string }[]} */ const korrekturen = [];
  for (let i = 0; i < w.length;) {
    let n = 0; /** @type {{ wort: string, fehler: number } | null} */ let treffer = null;
    for (const laenge of [2, 1]) {
      if (i + laenge > w.length) continue;
      const t = suche(w.slice(i, i + laenge));
      if (!t) continue;
      // Zwei Wörter nur zusammenziehen, wenn keines davon für sich schon passt — sonst ginge das Nachbarwort verloren.
      if (laenge === 2 && [w[i], w[i + 1]].some((x) => suche([x]) || RICHTIG.has(x.replace(/[.,;:!?]+$/, '').toLowerCase()))) continue;
      treffer = t; n = laenge; break;
    }
    if (!treffer) { aus.push(w[i++]); continue; }
    const roh = w.slice(i, i + n).join(' ');
    const ende = /[.,;:!?]*$/.exec(roh)?.[0] || '';
    const gehoert = roh.slice(0, roh.length - ende.length);
    if (gehoert !== treffer.wort) korrekturen.push({ gehoert, ersetzt: treffer.wort });
    aus.push(treffer.wort + ende);
    i += n;
  }
  return { text: aus.join(' '), korrekturen };
}
