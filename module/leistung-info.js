/**
 * leistung-info.js — Kurzinfo, Details und Suche für die Leistungsauswahl der öffentlichen
 * Terminanfrage (booking-request.html, Schritt „Welche Leistung benötigen Sie?“).
 *
 * Melih 10.12.2026: Patient:innen verstehen Namen wie „KG-ZNS PNF Einzel“ nicht. Unter jedem
 * Namen steht deshalb ein Satz in Alltagssprache, ein Klick zeigt mehr. Die Praxis hat Vorrang:
 * Hat sie für die Leistung eine eigene Beschreibung (`services.description`), steht nur diese da.
 * Sonst greift ein allgemeiner Text aus der Tabelle unten (über den Namen erkannt). Für
 * Abrechnungspositionen (Zuschläge, Berichte) gibt es bewusst keinen Text. Unbekannte Namen
 * bekommen keinen Text statt eines geratenen.
 *
 * Texte beschreiben nur, was passiert, ohne Heilversprechen (HWG §3) und ohne Preis/Dauer
 * (Beta-Rückmeldung 31.08.2026: beides gehört nicht in die Patientenansicht).
 */

// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { normalisiere as normalisiereText } from './textbausteine.js?v=20261209f2';

/** Steht unter jedem allgemeinen Text (Wortlaut legal-de 10.12.2026). Die Seite gehört der Praxis,
 * Praxura liefert nur den Standardtext; die Praxis kann ihn mit einer eigenen Beschreibung ersetzen. */
export const ALLGEMEIN_HINWEIS = 'Allgemeine Beschreibung, keine medizinische Beratung. Ob und wie die Behandlung für Sie infrage kommt, bespricht die Praxis mit Ihnen.';

const KLEIDUNG = 'Bitte bringen Sie bequeme Kleidung und ein großes Handtuch mit.';
const HANDTUCH = 'Bitte bringen Sie ein großes Handtuch mit.';
const NAGELLACK = 'Bitte kommen Sie möglichst ohne Nagellack.';
const FUSS_DETAILS = ['Die Nägel werden gekürzt und bearbeitet, Hornhaut und Hühneraugen schonend entfernt.', NAGELLACK,
  'Wenn Sie Diabetes haben, bringen Sie bitte Ihren Diabetes-Pass mit, falls vorhanden.'];
const SPANGE = 'Eine Nagelspange ist eine dünne Spange aus Metall oder Kunststoff, die auf den Nagel geklebt oder eingehängt wird. Dafür sind meist mehrere Termine nötig. Ziel und Dauer bespricht die Praxis mit Ihnen.';

/**
 * Reihenfolge zählt: die erste passende Regel gewinnt (spezielle vor allgemeinen).
 * `such`: zusätzliche Wörter, unter denen Patient:innen die Leistung suchen.
 * @type {{ r: RegExp, kurz: string|null, details?: string[], such?: string }[]}
 */
const REGELN = [
  // Abrechnungspositionen: keine Patienteninfo
  { r: /zuschlag|aufschlag|therapiebericht|wegegeld \(pos/, kurz: null },

  // Podologie
  { r: /nagelspange.*(erstbefund)|erstbefundung.*nagelspange|(erstbefundung (gross|klein)) \(nagelspange\)/, kurz: 'Erste Untersuchung des eingewachsenen oder eingerollten Nagels vor einer Nagelspange.', details: [SPANGE], such: 'eingewachsener nagel spange' },
  { r: /sitz- und passgenauigkeit|kontrolle.*spange/, kurz: 'Kontrolle, ob die Nagelspange richtig sitzt.', details: [SPANGE], such: 'nagelspange spange kontrolle' },
  { r: /entfernung der spange|behandlungsabschluss/, kurz: 'Abnahme der Nagelspange zum Ende der Behandlung.', details: [SPANGE], such: 'nagelspange spange' },
  { r: /nagelspange.*folgetermin/, kurz: 'Nachregulieren oder Wechseln der Nagelspange.', details: [SPANGE], such: 'eingewachsener nagel spange' },
  { r: /nagelspange.*erstanlage/, kurz: 'Anpassen und Aufsetzen einer Nagelspange.', details: [SPANGE], such: 'eingewachsener nagel spange' },
  { r: /nagelspange/, kurz: 'Behandlung eines eingewachsenen oder eingerollten Nagels mit einer Nagelspange.', details: [SPANGE], such: 'eingewachsener nagel spange' },
  { r: /eingangsbefund|podologische befundung/, kurz: 'Untersuchung Ihrer Füße vor der ersten Behandlung.', details: ['Haut, Nägel, Durchblutung und Empfindlichkeit der Füße werden geprüft und festgehalten. Danach wird die weitere Behandlung geplant.'], such: 'fuss fusspflege podologie untersuchung' },
  { r: /komplexbehandlung|beide fuesse/, kurz: 'Podologische Behandlung beider Füße: Nägel, Hornhaut und Haut.', details: FUSS_DETAILS, such: 'fusspflege medizinische fusspflege podologie' },
  { r: /p[a-z]{1,3}ologische (behandlung|erstbehandlung)|ein fuss/, kurz: 'Podologische Fußbehandlung: Bearbeitung von Nägeln und Hornhaut.', details: FUSS_DETAILS, such: 'fusspflege medizinische fusspflege podologie' },
  { r: /hornhaut/, kurz: 'Schonendes Abtragen von verdickter Hornhaut.', details: [NAGELLACK], such: 'fusspflege podologie' },
  { r: /huehnerauge/, kurz: 'Schonende Entfernung von Hühneraugen.', details: [NAGELLACK], such: 'fusspflege podologie' },
  { r: /nagelbearbeitung/, kurz: 'Kürzen, Formen und Ausdünnen der Fußnägel.', details: [NAGELLACK], such: 'fusspflege podologie' },

  // Physiotherapie, spezielle Verfahren zuerst
  { r: /bobath/, kurz: 'Krankengymnastik nach dem Bobath-Konzept bei Einschränkungen durch Erkrankungen des Nervensystems.', details: ['Gemeinsam werden alltägliche Bewegungen geübt, zum Beispiel Aufstehen, Gehen oder Greifen.', KLEIDUNG], such: 'neurologie schlaganfall krankengymnastik physiotherapie' },
  { r: /vojta/, kurz: 'Krankengymnastik nach Vojta: Druck an bestimmten Körperstellen regt natürliche Bewegungsmuster an.', details: ['Sie liegen dabei meist auf der Liege. Die Behandlung kann anstrengend sein. Sagen Sie Bescheid, wenn Sie eine Pause brauchen.', KLEIDUNG], such: 'neurologie krankengymnastik physiotherapie' },
  { r: /\bpnf\b/, kurz: 'Krankengymnastik nach PNF: Bewegungen werden in fließenden, diagonalen Mustern geübt.', details: ['Die Bewegung wird mit den Händen geführt, unterstützt oder mit leichtem Widerstand begleitet.', KLEIDUNG], such: 'neurologie krankengymnastik physiotherapie' },
  { r: /atemtherapie/, kurz: 'Krankengymnastik mit Schwerpunkt Atmung.', details: ['Geübt werden Atemtechniken, Körperhaltungen und Hilfen zum Abhusten, die Sie auch zu Hause anwenden können.', KLEIDUNG], such: 'atmung lunge krankengymnastik physiotherapie' },
  { r: /kg-geraet|geraetegestuetzt|\bktg\b|kg geraet/, kurz: 'Training an Geräten unter physiotherapeutischer Anleitung.', details: ['Sie trainieren an Kraft- und Ausdauergeräten nach einem Plan, der auf Sie abgestimmt ist. Mehrere Personen trainieren gleichzeitig.', 'Bitte bringen Sie Sportkleidung, saubere Hallenschuhe und ein Handtuch mit.'], such: 'training geraete fitness krankengymnastik' },
  { r: /kompressionsbandag/, kurz: 'Anlegen eines Kompressionsverbands, meist im Anschluss an die Lymphdrainage.', details: ['Der Verband bleibt nach der Behandlung eine Zeit lang angelegt. Wie lange, bespricht die Praxis mit Ihnen.'], such: 'lymphe schwellung verband' },
  { r: /lymphdrainage/, kurz: 'Sanfte Massagetechnik mit leichten, kreisenden Griffen.', details: ['Dabei wird die Haut behutsam verschoben. Die Behandlung wird meist als angenehm empfunden.', 'Bei Bedarf wird danach ein Kompressionsverband angelegt.'], such: 'lymphe mld schwellung oedem massage' },
  { r: /manuelle therapie/, kurz: 'Gezielte Handgriffe an Gelenken und Muskeln.', details: ['Nach einer Untersuchung der Beweglichkeit werden Gelenke mit sanften Griffen bewegt. Häufig gehören auch Übungen für zu Hause dazu.', KLEIDUNG], such: 'mt gelenke ruecken nacken physiotherapie' },
  { r: /rueckenschule/, kurz: 'Kurs in der Gruppe rund um rückengerechte Haltung und Bewegung.', details: ['In kleinen Gruppen werden Übungen und Tipps für den Alltag vermittelt.', KLEIDUNG], such: 'ruecken kurs gruppe praevention' },
  { r: /kraeftigung/, kurz: 'Übungsprogramm zum gezielten Muskelaufbau.', details: ['Unter Anleitung trainieren Sie mit Übungen, die an Ihre Belastbarkeit angepasst sind.', 'Bitte bringen Sie Sportkleidung und ein Handtuch mit.'], such: 'training muskeln kraft' },
  { r: /krankengymnastik|^kg\b|physiotherapie/, kurz: 'Bewegungstherapie mit Übungen, die auf Ihre Beschwerden abgestimmt sind.', details: ['Sie üben gemeinsam mit der Therapeutin oder dem Therapeuten für Beweglichkeit, Kraft und Koordination. Häufig gehören auch Übungen für zu Hause dazu.', KLEIDUNG], such: 'kg physiotherapie gymnastik bewegung ruecken' },

  // Massage
  { r: /klassische massage|massagetherapie|\bkmt\b|massage einzel|^massage/, kurz: 'Massage von Muskulatur und Bindegewebe mit verschiedenen Grifftechniken.', details: ['Massiert werden die betroffenen Körperbereiche, zum Beispiel Rücken oder Nacken.', HANDTUCH], such: 'massage ruecken nacken verspannung' },
  { r: /sportmassage/, kurz: 'Kräftige Massage für Sportlerinnen und Sportler, vor oder nach der Belastung.', details: ['Massiert werden vor allem die beim Sport beanspruchten Muskeln.', HANDTUCH], such: 'massage sport muskeln' },

  // Physikalische Therapie
  { r: /elektrotherapie|reizstrom|\btens\b/, kurz: 'Behandlung mit schwachem Strom über Elektroden auf der Haut.', details: ['Sie spüren meist ein Kribbeln. Die Stärke wird so eingestellt, dass es angenehm bleibt.', 'Bitte informieren Sie die Praxis vorher über Herzschrittmacher, Implantate, eine Schwangerschaft oder bekannte Erkrankungen.'], such: 'strom elektro' },
  { r: /ultraschall/, kurz: 'Behandlung mit Ultraschallwellen, die über einen Schallkopf auf die Haut übertragen werden.', details: ['Der Schallkopf wird mit Gel langsam über die Haut bewegt. Dabei kann eine leichte Wärme entstehen.'], such: 'schall waerme' },
  { r: /heisse rolle/, kurz: 'Wärmeanwendung mit einem in heißem Wasser getränkten, gerollten Handtuch.', details: ['Das Handtuch wird über die Haut gerollt und tupfend aufgelegt. Häufig folgt danach Krankengymnastik oder Massage.'], such: 'waerme heiss' },
  { r: /fango|warmpackung|moor/, kurz: 'Wärmepackung, zum Beispiel aus Fango, die auf den Körper gelegt wird.', details: ['Die Packung wird auf die betroffene Stelle gelegt und wirkt eine Zeit lang ein. Häufig folgt danach eine Massage oder Krankengymnastik.', HANDTUCH], such: 'waerme fango moor packung' },
  { r: /heissluft|rotlicht/, kurz: 'Wärmebehandlung mit einer Wärmelampe.', details: ['Die Lampe wird mit etwas Abstand auf die Haut gerichtet. Sie spüren eine gleichmäßige Wärme.'], such: 'waerme lampe rotlicht' },
  { r: /waermetherapie|waermeanwendung|^waerme\b/, kurz: 'Wärmeanwendung an der betroffenen Körperstelle.', details: ['Welche Form der Wärme eingesetzt wird, entscheidet die Praxis.'], such: 'waerme' },
  { r: /kaelte|kryo|\beis\b/, kurz: 'Anwendung von Kälte, zum Beispiel mit Eis oder Kältepackungen.', details: ['Die Kälte wird kurz auf die betroffene Stelle aufgebracht.'], such: 'kaelte eis kuehlung' },
  { r: /traktion|extension/, kurz: 'Die Wirbelsäule oder ein Gelenk wird sanft auseinandergezogen.', details: ['Das geschieht von Hand oder mit einem Gerät, meist im Liegen.'], such: 'ruecken wirbelsaeule zug' },

  // Allgemein
  { r: /schmerztherapie/, kurz: 'Behandlung bei Schmerzen, die verschiedene physiotherapeutische Verfahren kombiniert.', details: ['Welche Verfahren eingesetzt werden, legt die Praxis nach einem ersten Gespräch mit Ihnen fest.', KLEIDUNG], such: 'schmerzen ruecken physiotherapie' },
  { r: /erstberatung|erstgespraech|^beratung\b/, kurz: 'Erstes Gespräch über Ihre Beschwerden und Ziele.', details: ['Gemeinsam wird geklärt, welche Behandlung zu Ihnen passt.', 'Bringen Sie bitte, falls vorhanden, Arztbriefe, Befunde und Ihre Verordnung mit.'], such: 'beratung gespraech erstes mal' },
  { r: /hausbesuch/, kurz: 'Die Behandlung findet bei Ihnen zu Hause oder in Ihrer Einrichtung statt.', details: ['Ob ein Hausbesuch möglich ist, klärt die Praxis mit Ihnen. Bei einer Behandlung über die Krankenkasse muss der Hausbesuch auf der Verordnung stehen.'], such: 'zuhause heim pflegeheim' },
];

/** Logopädie: Die Texte und Gruppen unten sind Physio und Podologie. Nur die fachneutralen gelten, erfunden wird nichts. */
const NEUTRAL = /erstberatung|hausbesuch|zuschlag/;
let logopaedie = false;
/** Fachbereich der Praxis (Anfrageseite und Leistungsformular). @param {string | null | undefined} bereich */
export function setzeLeistungsFachbereich(bereich) {
  logopaedie = /^logo|^stimme/i.test(String(bereich || ''));
}

/**
 * Wie `normalisiere` aus textbausteine.js (Umlaute/ß ausgeschrieben, ohne Akzente),
 * zusätzlich Leerraum zusammengefasst.
 * @param {unknown} text
 */
export function normalisiere(text) {
  return normalisiereText(String(text ?? '')).replace(/\s+/g, ' ').trim();
}

/**
 * Kürzt auf höchstens `max` Zeichen an einer Wortgrenze.
 * @param {string} text
 * @param {number} max
 */
function kuerze(text, max) {
  if (text.length <= max) return text;
  const schnitt = text.slice(0, max);
  const leer = schnitt.lastIndexOf(' ');
  return `${(leer > max * 0.6 ? schnitt.slice(0, leer) : schnitt).replace(/[\s,.;:–-]+$/, '')} …`;
}

/**
 * Kurzinfo und Details für eine Leistung.
 * @param {{ name?: string|null, description?: string|null }} leistung
 * @returns {{ kurz: string, details: string[], hinweis: string|null, such: string } | null}
 */
export function leistungInfo(leistung) {
  const eigene = String(leistung?.description ?? '').trim();
  if (eigene) {
    const kurz = kuerze(eigene, 110);
    return { kurz, details: kurz === eigene ? [] : [eigene], hinweis: null, such: '' };
  }
  const name = normalisiere(leistung?.name);
  if (!name) return null;
  const regel = REGELN.find((x) => x.r.test(name) && (!logopaedie || NEUTRAL.test(x.r.source)));
  if (!regel || !regel.kurz) return null;
  return { kurz: regel.kurz, details: regel.details ?? [], hinweis: ALLGEMEIN_HINWEIS, such: regel.such ?? '' };
}

/**
 * Filtert die Leistungen nach einer Suche. Alle Wörter müssen in Name, Kurzinfo, Details oder
 * den Suchwörtern vorkommen (Umlaute und Groß-/Kleinschreibung egal). Leere Suche = alle.
 * @template {{ name?: string|null, description?: string|null }} T
 * @param {T[]} leistungen
 * @param {string} suche
 * @returns {T[]}
 */
export function leistungenFiltern(leistungen, suche) {
  const woerter = normalisiere(suche).split(' ').filter(Boolean);
  if (!woerter.length) return leistungen;
  return leistungen.filter((l) => {
    const info = leistungInfo(l);
    const heu = normalisiere([l.name, info?.kurz, ...(info?.details ?? []), info?.such].filter(Boolean).join(' '));
    return woerter.every((w) => heu.includes(w));
  });
}

/** Ab so vielen Leistungen erscheint das Suchfeld. */
export const SUCHE_AB = 6;

/** Ab so vielen Leistungen gruppiert die Auswahl mit Zwischenüberschriften (Melih 11.12.2026, Vorschlag 3). */
export const GRUPPEN_AB = 10;

/**
 * Gruppen in Anzeigereihenfolge; die erste passende gewinnt (Ausnahme: Massage, siehe leistungGruppe). Was nirgends passt, landet unter
 * „Weitere Leistungen“ (am Ende). Nur Namen, keine Abrechnungslogik.
 */
const GRUPPEN = [
  { titel: 'Fußbehandlung', r: /p[a-z]{1,3}ologisch|nagel|spange|passgenauigkeit|hornhaut|huehnerauge|fue?ss|eingangsbefund/ },
  { titel: 'Krankengymnastik', r: /krankengymnastik|^kg\b|\bkg\b|physiotherapie|bobath|vojta|\bpnf\b|atemtherapie|geraet|\bktg\b|rueckenschule|kraeftigung|\bzns\b|bewegungstherapie|uebungsbehandlung/ },
  { titel: 'Manuelle Therapie', r: /manuelle therapie|^mt\b/ },
  { titel: 'Massage und Lymphdrainage', r: /massage|lymph|\bmld\b|kompressionsbandag|bindegewebs|\bkmt\b/ },
  { titel: 'Wärme und Kälte', r: /waerme|fango|warmpackung|moor|heisse rolle|heissluft|rotlicht|kaelte|kryo|\beis\b/ },
  { titel: 'Strom, Ultraschall und Geräte', r: /elektro|reizstrom|\btens\b|ultraschall|traktion|extension|stosswelle|ionto/ },
];
const WEITERE = 'Weitere Leistungen';

/**
 * Gruppenname einer Leistung.
 * @param {{ name?: string|null }} leistung
 */
export function leistungGruppe(leistung) {
  if (logopaedie) return WEITERE;
  const n = normalisiere(leistung?.name);
  // Massage zuerst prüfen, sonst landet „Fußreflexzonenmassage“ bei der Fußbehandlung.
  const massage = GRUPPEN.find((g) => g.titel === 'Massage und Lymphdrainage');
  if (massage?.r.test(n)) return massage.titel;
  return GRUPPEN.find((g) => g.r.test(n))?.titel || WEITERE;
}

/**
 * Leistungen in Gruppen (Reihenfolge wie GRUPPEN, „Weitere Leistungen“ zuletzt, innerhalb einer
 * Gruppe unverändert). null, wenn sich Gruppen nicht lohnen: unter GRUPPEN_AB Leistungen oder
 * alles in einer Gruppe.
 * @template {{ name?: string|null }} T
 * @param {T[]} leistungen
 * @returns {{ titel: string, leistungen: T[] }[] | null}
 */
export function leistungenGruppieren(leistungen) {
  if (!Array.isArray(leistungen) || leistungen.length < GRUPPEN_AB) return null;
  /** @type {Map<string, T[]>} */
  const nachGruppe = new Map([...GRUPPEN.map((g) => g.titel), WEITERE].map((t) => [t, []]));
  for (const l of leistungen) /** @type {T[]} */ (nachGruppe.get(leistungGruppe(l))).push(l);
  const gruppen = [...nachGruppe].filter(([, l]) => l.length).map(([titel, l]) => ({ titel, leistungen: l }));
  return gruppen.length >= 2 ? gruppen : null;
}
