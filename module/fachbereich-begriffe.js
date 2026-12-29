/**
 * fachbereich-begriffe.js — Wortliste je Fachbereich (Scheibe E3, plan-ergo.md § 6).
 *
 * Ein Ergotherapie-Konto liest „Verordnung“ statt „Rezept“, „Behandlung/Termin/Einheit“ statt
 * „Sitzung“, „XML-Export“ statt „DMRZ“ und keine Physio-Beispiele. Alle anderen Fachbereiche
 * bekommen Wort für Wort den bisherigen Text.
 *
 * Funktionsweise: Der bisherige Text bleibt an seiner Stelle und ist zugleich der Schlüssel:
 * `fb('Keine Rezepte vorhanden.')`. Die Tabelle unten nennt je Text den ausgeschriebenen
 * Ergo-Satz. Keine Suchmuster, keine erzeugten Sätze, Nutzereingaben werden nie angefasst.
 * `T.de` und die festen Texte aus dashboard.html laufen über dieselbe Tabelle
 * (`wendeFachbereichAn`, nur beim Start).
 */

import { alsBerlinDatum } from './berlin-datum.js';
import { ERGO_GKV_KATALOG } from './ergo-logo-gkv-katalog.js?v=20261228m3';
import { positionText } from './heilmittel-anzeige.js?v=20261228m3';

/** Sektor → Muster-13-Therapiebereich (einzige Quelle). */
export const M13_SECTOR_THERAPY = Object.freeze({
  physiotherapy: 'physio',
  podologie: 'podo',
  logopaedie: 'stimme',
  ergotherapie: 'ergo',
});

/** Hinweis bei Privat- und Selbstzahler-Verordnungen (§ 630c Abs. 3 BGB, G-43). Keine Sperre. */
export const KOSTENINFO_HINWEIS_630C =
  'Kosteninformation: Vor Behandlungsbeginn in Textform über die voraussichtlichen Kosten informieren (§ 630c Abs. 3 BGB).';

/** Warnung bei Privatleistungen, die wie eine Kassenleistung heißen (G-42). Keine Sperre. */
export const PRIVATNAME_WARNUNG =
  'Dieser Name klingt wie eine Kassenleistung. Bitte geben Sie der Privatleistung einen eigenen Namen.';

/** @param {unknown} sector */
export function istErgoSektor(sector) {
  const s = String(sector ?? '').trim().toLowerCase();
  return s === 'ergotherapie' || s === 'ergo';
}

/** Bisheriger Text → Ergo-Text. */
export const ERGO_TEXTE = new Map(/** @type {[string, string][]} */ ([
  ['Anatomiekarten', 'Nachschlagen'],
  ['Anatomiekarten für Patientengespräche', 'Nachschlagen'],
  ['Rezeptart', 'Verordnungsart'],
  ['Sitzungen', 'Einheiten'],
  ['Noch keine Sitzungen erfasst.', 'Noch keine Behandlungen erfasst.'],
  ['Kein Zuzahlungsbetrag hinterlegt — bitte zuerst am Rezept eintragen.', 'Kein Zuzahlungsbetrag hinterlegt — bitte zuerst an der Verordnung eintragen.'],
  ['Für dieses Rezept gibt es keinen Beleg im Zahlungsjournal (vor August 2026 kassiert). Der Vermerk wird zurückgenommen, im Zahlungsjournal ändert sich nichts.', 'Für diese Verordnung gibt es keinen Beleg im Zahlungsjournal (vor August 2026 kassiert). Der Vermerk wird zurückgenommen, im Zahlungsjournal ändert sich nichts.'],
  ['Rezept scannen', 'Verordnung scannen'],
  ['Rezept-Fristen & Berichte', 'Verordnungs-Fristen & Berichte'],
  ['Rezeptdatum', 'Ausstellungsdatum'],
  ['Rezept-Nr', 'Verordnungs-Nr.'],
  ['z. B. Medizinische Fußpflege', 'z. B. Sensomotorisch-perzeptive Behandlung'],
  ['Hallo! Beschreiben Sie, was Sie tun möchten, z. B.: „Bitte Dr. Muster um eine Folgeverordnung KG für unsere gemeinsame Patientin und frage nach dem Befundbericht."', 'Hallo! Beschreiben Sie, was Sie tun möchten, z. B.: „Bitte Dr. Muster um eine Folgeverordnung für unsere gemeinsame Patientin und frage nach dem Befundbericht."'],
  ['DMRZ XML', 'XML-Export'],
  ['z. B. Rezeptgebühr, Verordnung…', 'z. B. Zuzahlung, Verordnung…'],
  ['Umsatz, Patienten und Sitzungsübersicht', 'Umsatz, Patienten und Behandlungsübersicht'],
  ['Nur abgeschlossene Sitzungen verknüpfter Verordnungen im laufenden Monat.', 'Nur abgeschlossene Behandlungen verknüpfter Verordnungen im laufenden Monat.'],
  ['Verordnungssitzungen (dieser Monat)', 'Behandlungen aus Verordnungen (dieser Monat)'],
  ['Beobachtungen während der Sitzung…', 'Beobachtungen während der Behandlung…'],
  ['Verordnende Ärzte für Rezepte, Fax und Berichte.', 'Verordnende Ärzte für Verordnungen, Fax und Berichte.'],
  ['Diese Software enthält Referenzdaten aus amtlichen und vertraglichen Quellen: ICD-10-GM (Bundesinstitut für Arzneimittel und Medizinprodukte, BfArM) · Kostenträgerdatei (GKV-Spitzenverband) · Vergütungssätze Physiotherapie (Anlage 2 zum Vertrag nach § 125 Abs. 1 SGB V) · Heilmittel-Richtlinie und Diagnosegruppen (Gemeinsamer Bundesausschuss, G-BA) · Heilmittel-Katalog Podologie (Anlage 2 zum Vertrag nach § 125 Abs. 1 SGB V Podologie). Maßgeblich ist stets die jeweils aktuelle, vom Herausgeber veröffentlichte Fassung, nicht der in dieser Software gespeicherte Datenbestand.', 'Diese Software enthält Referenzdaten aus amtlichen und vertraglichen Quellen: ICD-10-GM (Bundesinstitut für Arzneimittel und Medizinprodukte, BfArM) · Kostenträgerdatei (GKV-Spitzenverband) · Vergütungssätze Ergotherapie (Anlage 2 zum Vertrag nach § 125 Abs. 1 SGB V) · Heilmittel-Richtlinie und Diagnosegruppen (Gemeinsamer Bundesausschuss, G-BA). Maßgeblich ist stets die jeweils aktuelle, vom Herausgeber veröffentlichte Fassung, nicht der in dieser Software gespeicherte Datenbestand.'],
  ['min (Hin + Sitzung + Rück + 10 min Puffer)', 'min (Hin + Behandlung + Rück + 10 min Puffer)'],
  ['(nur falls auf dem Rezept)', '(nur falls auf der Verordnung)'],
  ['So sehen Sie sofort, welche Rezepte angenommen oder abgelehnt wurden, mit übersetzten Fehlertexten.', 'So sehen Sie sofort, welche Verordnungen angenommen oder abgelehnt wurden, mit übersetzten Fehlertexten.'],
  ['Sitzung abschließen', 'Behandlung abschließen'],
  ['Sitzung wieder öffnen, zum Beispiel nach einem Fehlklick', 'Behandlung wieder öffnen, zum Beispiel nach einem Fehlklick'],
  ['Rezeptinfo', 'Verordnungsinfo'],
  ['Bitte das Datum des Behandlungsabbruchs auf der Rückseite der Verordnung vermerken.', 'Bitte das Datum des Behandlungsabbruchs auf der Rückseite der Verordnung vermerken. Bricht die Praxis die Therapie ab, bitte auch die verordnende Arztpraxis informieren.'],
  ['Sitzungen & Einheiten', 'Behandlungen & Einheiten'],
  ['Rezeptvorderseite', 'Verordnungsvorderseite'],
  ['Arzt & Rezept', 'Arzt & Verordnung'],
  ['Rezept', 'Verordnung'],
  ['z. B. AOK, TK, Barmer — mit Rezept vom Arzt.', 'z. B. AOK, TK, Barmer — mit Verordnung vom Arzt.'],
  ['Ohne Rezept vom Arzt.', 'Ohne Verordnung vom Arzt.'],
  ['Steht auf dem Rezept, meist als Kürzel wie WS2 oder EX3.', 'Steht auf der Verordnung, meist als Kürzel wie SB1 oder EN1.'],
  ['Rezept-Workflow', 'Verordnungs-Workflow'],
  ['Keine Rezepte in dieser Kategorie.', 'Keine Verordnungen in dieser Kategorie.'],
  ['Sitzung #', 'Behandlung #'],
  ['Fehler beim Laden der Sitzung: ', 'Fehler beim Laden der Behandlung: '],
  ['Sitzung ', 'Behandlung '],
  ['Termin erfolgreich für Sitzung ', 'Termin erfolgreich für Behandlung '],
  ['Sitzung abgeschlossen.', 'Behandlung abgeschlossen.'],
  ['Sitzung abgeschlossen. Noch keine Dokumentation.', 'Behandlung abgeschlossen. Noch keine Dokumentation.'],
  ['Sitzung gespeichert. Die Patientenakte konnte nicht zugeordnet werden.', 'Behandlung gespeichert. Die Patientenakte konnte nicht zugeordnet werden.'],
  ['Erste Sitzung abgeschlossen. Die Anamnese für diesen Patienten wird geöffnet.', 'Erste Behandlung abgeschlossen. Die Anamnese für diesen Patienten wird geöffnet.'],
  ['Sitzung gespeichert. Bitte die Dokumentation in der Patientenakte öffnen.', 'Behandlung gespeichert. Bitte die Dokumentation in der Patientenakte öffnen.'],
  [' — Sitzung ', ' — Behandlung '],
  ['Keine Rezepte vorhanden.', 'Keine Verordnungen vorhanden.'],
  ['DMRZ ✓', 'XML ✓'],
  ['DMRZ offen', 'XML offen'],
  [' Sitzungen', ' Einheiten'],
  ['Dieses Rezept', 'Diese Verordnung'],
  ['Rezept Vorderseite', 'Verordnung Vorderseite'],
  ['Krankengymnastik 30 Min.', 'Motorisch-funktionelle Behandlung 45 Min.'],
  ['Manuelle Therapie 30 Min.', 'Sensomotorisch-perzeptive Behandlung 60 Min.'],
  ['Rechnung für Physiotherapie', 'Rechnung für Ergotherapie'],
  ['Privatrechnung Physiotherapie', 'Privatrechnung Ergotherapie'],
  ['Physiotherapie & Manuelle Therapie', 'Ergotherapie'],
  ['Verordnung gespeichert, aber Sitzungen konnten nicht angelegt werden. Bitte erneut öffnen und speichern.', 'Verordnung gespeichert, aber die Einheiten konnten nicht angelegt werden. Bitte erneut öffnen und speichern.'],
  ['Patientenliste, Notizen, Anamnese, Rezepte, Überweisungen, Warteliste', 'Patientenliste, Notizen, Anamnese, Verordnungen, Überweisungen, Warteliste'],
  ['Stornobuchung erzeugt, aber das Rezept steht noch auf "bezahlt": ', 'Stornobuchung erzeugt, aber die Verordnung steht noch auf "bezahlt": '],
  ['Fehlerhafte Rezepte', 'Fehlerhafte Verordnungen'],
  ['Keine Sitzung als „erbracht" dokumentiert — der Server lehnt eine Abrechnung ohne tatsächlich stattgefundene Behandlung ab. Bitte zuerst eine Sitzung als durchgeführt markieren.', 'Keine Behandlung als „erbracht" dokumentiert — der Server lehnt eine Abrechnung ohne tatsächlich stattgefundene Behandlung ab. Bitte zuerst einen Termin als durchgeführt markieren.'],
  ['\' für die Sitzung am ', '\' für die Behandlung am '],
  [' Rezepte', ' Verordnungen'],
  ['diesem Rezept', 'dieser Verordnung'],
  [' Rezepten', ' Verordnungen'],
  ['(X1906 / 78530) ', ''],
  ['Diagnose, Arzt und Rezept', 'Diagnose, Arzt und Verordnung'],
  ['Rezept-Sitzungen', 'Einheiten laut Verordnung'],
  ['Rezept-Sitzungen bitte als ganze Zahl von 0 bis ', 'Einheiten laut Verordnung bitte als ganze Zahl von 0 bis '],
  ['Bin mir unsicher / steht auf dem Rezept', 'Bin mir unsicher / steht auf der Verordnung'],
  ['Rezept mitbringen', 'Verordnung mitbringen'],
  ['Erinnere den Patienten freundlich daran, die gültige Heilmittelverordnung (Rezept) und die Versichertenkarte zum ersten Termin mitzubringen.', 'Erinnere den Patienten freundlich daran, die gültige Heilmittelverordnung und die Versichertenkarte zum ersten Termin mitzubringen.'],
  ['Verordnete Sitzungen', 'Verordnete Einheiten'],
  ['Anzahl der Sitzungen', 'Anzahl der Behandlungen'],
  ['Wie viele Sitzungen möchten Sie buchen?', 'Wie viele Termine möchten Sie buchen?'],
  ['Maximale Buchung: 20 Sitzungen.', 'Maximale Buchung: 20 Termine.'],
  ['Sitzungszahl muss zwischen 1 und 99 liegen.', 'Die Anzahl der Termine muss zwischen 1 und 99 liegen.'],
  ['Noch nichts dokumentiert. Einträge entstehen beim Abschließen einer Sitzung oder über „+ Eintrag“.', 'Noch nichts dokumentiert. Einträge entstehen beim Abschließen einer Behandlung oder über „+ Eintrag“.'],
  ['Sitzungsnotiz (früher erfasst, ohne Verfasser)', 'Behandlungsnotiz (früher erfasst, ohne Verfasser)'],
  ['Der Sitzungsabschluss konnte nicht bestätigt werden. Bitte erneut versuchen.', 'Der Behandlungsabschluss konnte nicht bestätigt werden. Bitte erneut versuchen.'],
  ['Der Sitzungsabschluss konnte nicht bestätigt werden. Ihr Text ist noch da, bitte erneut versuchen.', 'Der Behandlungsabschluss konnte nicht bestätigt werden. Ihr Text ist noch da, bitte erneut versuchen.'],
  [' Sitzung', ' Behandlung'],
  ['Sitzungen konnten nicht geprüft werden.', 'Behandlungen konnten nicht geprüft werden.'],
  ['Sitzungsverknüpfungen sind ungültig.', 'Verknüpfungen zur Behandlung sind ungültig.'],
  ['Sitzungsverknüpfung fehlt.', 'Verknüpfung zur Behandlung fehlt.'],
  ['Freigegebene Sitzungen konnten nicht geprüft werden.', 'Freigegebene Behandlungen konnten nicht geprüft werden.'],
  ['Rezept-Barcode-Scan', 'Verordnungs-Barcode-Scan'],
  ['Die regelbasierte Rezeptprüfung', 'Die regelbasierte Verordnungsprüfung'],
  ['Rezept-Erkennung', 'Verordnungs-Erkennung'],
  ['Rezept-Prüfung', 'Verordnungs-Prüfung'],
  ['Rezept-Aufbereitung', 'Verordnungs-Aufbereitung'],
  ['Rezepte erfassen und prüfen', 'Verordnungen erfassen und prüfen'],
  ['Kein verknüpftes Rezept', 'Keine verknüpfte Verordnung'],
  ['DMRZ exportiert am ', 'XML exportiert am '],
  ['DMRZ exportiert', 'XML exportiert'],
  ['Noch nicht an das DMRZ exportiert', 'Noch nicht als XML exportiert'],
  ['kein Rezept zugeordnet', 'keine Verordnung zugeordnet'],
  ['Mindestens eine aufgeführte Sitzung wurde zurückgenommen oder ist nicht mehr abgeschlossen.', 'Mindestens eine aufgeführte Behandlung wurde zurückgenommen oder ist nicht mehr abgeschlossen.'],
  ['Dieser ältere Entwurf enthält keine Sitzungsverknüpfung', 'Dieser ältere Entwurf enthält keine Verknüpfung zur Behandlung'],
  ['DMRZ-Export (interner Export) erstellen?', 'Internen XML-Export erstellen?'],
  ['DMRZ-Export nicht möglich: Diese Rechnung ist keinem Rezept zugeordnet', 'XML-Export nicht möglich: Diese Rechnung ist keiner Verordnung zugeordnet'],
  ['Ein Rezept wird nicht automatisch geraten.', 'Eine Verordnung wird nicht automatisch geraten.'],
  ['DMRZ-Export nicht möglich: Das verknüpfte Rezept wurde nicht gefunden.', 'XML-Export nicht möglich: Die verknüpfte Verordnung wurde nicht gefunden.'],
  ['DMRZ XML heruntergeladen ✓', 'XML-Export heruntergeladen ✓'],
  ['DMRZ XML nur für Rechnungen mit exportierbarer GKV-Verordnung.', 'XML-Export nur für Rechnungen mit exportierbarer GKV-Verordnung.'],
  ['DMRZ XML herunterladen', 'XML-Export herunterladen'],
  ['Bitte den Zahlungsstand am Rezept prüfen.', 'Bitte den Zahlungsstand an der Verordnung prüfen.'],
  ['Bitte den Betrag am Rezept prüfen.', 'Bitte den Betrag an der Verordnung prüfen.'],
  ['Diese Rechnung hängt an einem Rezept.', 'Diese Rechnung hängt an einer Verordnung.'],
  ['Zuzahlungsbelege werden über den Druck am Rezept ausgestellt und sind nicht bearbeitbar.', 'Zuzahlungsbelege werden über den Druck an der Verordnung ausgestellt und sind nicht bearbeitbar.'],
  ['Mehrere unterschiedliche Barcodes erkannt. Bitte nur ein Rezept auswählen.', 'Mehrere unterschiedliche Barcodes erkannt. Bitte nur eine Verordnung auswählen.'],
  ['Mehrere unterschiedliche Barcodes erkannt. Bitte nur ein Rezept fotografieren.', 'Mehrere unterschiedliche Barcodes erkannt. Bitte nur eine Verordnung fotografieren.'],
  ['Rezeptmaske nicht verfügbar.', 'Verordnungsmaske nicht verfügbar.'],
  ['Prüfen Sie das Rezept', 'Prüfen Sie die Verordnung'],
  ['Gescanntes Rezept', 'Gescannte Verordnung'],
  ['Bitte Angaben mit dem Papierrezept vergleichen und bestätigen.', 'Bitte Angaben mit der Papierverordnung vergleichen und bestätigen.'],
  ['Barcode gelesen — mit Papierrezept vergleichen', 'Barcode gelesen — mit der Papierverordnung vergleichen'],
  ['Bereits erbrachte Sitzungen können keinem neuen Termin zugeordnet werden.', 'Bereits erbrachte Behandlungen können keinem neuen Termin zugeordnet werden.'],
  ['Diese Sitzung ist bereits einem anderen Termin zugeordnet.', 'Diese Behandlung ist bereits einem anderen Termin zugeordnet.'],
  ['Die Sitzung vom ', 'Die Behandlung vom '],
  ['Die Sitzungsnotiz bleibt erhalten und bekommt einen Vermerk mit Datum und Uhrzeit.', 'Die Behandlungsnotiz bleibt erhalten und bekommt einen Vermerk mit Datum und Uhrzeit.'],
  ['Zu dieser Verordnung gibt es einen offenen Rechnungsentwurf. Bitte die Sitzung dort entfernen.', 'Zu dieser Verordnung gibt es einen offenen Rechnungsentwurf. Bitte die Behandlung dort entfernen.'],
  ['Alle Sitzungen bereits vergeben.', 'Alle Einheiten bereits vergeben.'],
  ['Sitzungen werden geladen …', 'Einheiten werden geladen …'],
  ['Nächste: Sitzung ', 'Nächste: Behandlung '],
  ['Die Sitzungsdaten fehlen. Bitte die Verordnung öffnen und erneut speichern.', 'Die Angaben zu den Einheiten fehlen. Bitte die Verordnung öffnen und erneut speichern.'],
  ['Sitzungen (abgeschlossen)', 'Behandlungen (abgeschlossen)'],
  ['Rezept-Fristen', 'Verordnungs-Fristen'],
  ['Zu planende Rezepte', 'Zu planende Verordnungen'],
  ['Zu planende Rezepte durchsuchen', 'Zu planende Verordnungen durchsuchen'],
  ['Rezept-Fristen konnten gerade nicht geladen werden.', 'Verordnungs-Fristen konnten gerade nicht geladen werden.'],
  ['Keine Rezept-Fristen passend zur Suche.', 'Keine Verordnungs-Fristen passend zur Suche.'],
  ['Rezept-Scan bestätigen', 'Verordnungs-Scan bestätigen'],
  ['Rezept voll', 'Verordnung voll'],
  ['Folgerezept', 'Folgeverordnung'],
  ['Abschluss / Folgerezept', 'Abschluss / Folgeverordnung'],
  ['Folgerezept beim Arzt anfordern', 'Folgeverordnung beim Arzt anfordern'],
  ['1 Sitzung', '1 Behandlung'],
  ['Noch keine erbrachte Sitzung.', 'Noch keine erbrachte Behandlung.'],
  ['. Sitzung', '. Behandlung'],
  ['Sitzung', 'Behandlung'],
  ['Entwurf. Erst nach Bestätigung werden die Sitzungen angelegt.', 'Entwurf. Erst nach Bestätigung werden die Einheiten angelegt.'],
  ['Keine Sitzungszeilen angelegt.', 'Keine Einheiten angelegt.'],
  ['Rezept-Typ', 'Verordnungstyp'],
  ['Erledigte Sitzungen je Heilmittel', 'Erledigte Behandlungen je Heilmittel'],
  ['Erledigte Sitzungen können nicht geändert werden.', 'Erledigte Behandlungen können nicht geändert werden.'],
  ['Keine offene Sitzung dieses Heilmittels zum Tauschen verfügbar. Bereits erbrachte Sitzungen können nicht geändert werden.', 'Keine offene Einheit dieses Heilmittels zum Tauschen verfügbar. Bereits erbrachte Behandlungen können nicht geändert werden.'],
  ['gegenüber dem Original-Rezept.', 'gegenüber der Original-Verordnung.'],
  ['Nicht auf dem Papier-Rezept:', 'Nicht auf der Papierverordnung:'],
  ['Die Krankenkasse lehnt das Rezept sonst ab. Die Praxis darf die Diagnosegruppe nicht selbst ändern — ', 'Die Krankenkasse lehnt die Verordnung sonst ab. Die Praxis darf die Diagnosegruppe nicht selbst ändern — '],
  ['bitte in der Arztpraxis mit Arztunterschrift und Datum ändern lassen oder ein neues Rezept anfordern.', 'bitte in der Arztpraxis mit Arztunterschrift und Datum ändern lassen oder eine neue Verordnung anfordern.'],
  ['Bitte die Diagnosegruppe auf dem Rezept prüfen', 'Bitte die Diagnosegruppe auf der Verordnung prüfen'],
  ['Rechnung für physiotherapeutische Leistungen', 'Rechnung für ergotherapeutische Leistungen'],
  ['Rezepte davor bleiben zuzahlungspflichtig.', 'Verordnungen davor bleiben zuzahlungspflichtig.'],
  ['Sitzungen erbracht', 'Behandlungen erbracht'],
  ['Vorbelegt mit den erbrachten Sitzungen.', 'Vorbelegt mit den erbrachten Behandlungen.'],
  [' Sitzungen (Doppelbehandlung).', ' Behandlungen (Doppelbehandlung).'],
  ['nicht an der Sitzung.', 'nicht an der Behandlung.'],
  ['z. B. Patient nach 3 Sitzungen abgebrochen', 'z. B. Patient nach 3 Behandlungen abgebrochen'],
  ['Dieser Termin liegt in der Zukunft. Die Sitzung kann erst ab Terminbeginn abgeschlossen werden.', 'Dieser Termin liegt in der Zukunft. Die Behandlung kann erst ab Terminbeginn abgeschlossen werden.'],
  ['Termin oder Sitzung können aufgrund des aktuellen Status nicht abgeschlossen werden.', 'Termin oder Behandlung können aufgrund des aktuellen Status nicht abgeschlossen werden.'],
  ['Bitte die Sitzung am Termin des jeweiligen Gruppenteilnehmers abschließen.', 'Bitte die Behandlung am Termin des jeweiligen Gruppenteilnehmers abschließen.'],
  ['Diesem Termin ist keine Sitzung zugeordnet. Bitte den Termin bearbeiten und eine offene Einheit der bestätigten Verordnung auswählen.', 'Diesem Termin ist keine Behandlung zugeordnet. Bitte den Termin bearbeiten und eine offene Einheit der bestätigten Verordnung auswählen.'],
  ['Ungültige Angaben zum Sitzungsabschluss.', 'Ungültige Angaben zum Behandlungsabschluss.'],
  ['Krankengymnastik', 'Übungen und Training'],
  ['Krankengymnastik nach dem Bobath-Konzept bei Einschränkungen durch Erkrankungen des Nervensystems.', 'Behandlung nach dem Bobath-Konzept bei Einschränkungen durch Erkrankungen des Nervensystems.'],
  ['Das Handtuch wird über die Haut gerollt und tupfend aufgelegt. Häufig folgt danach Krankengymnastik oder Massage.', 'Das Handtuch wird über die Haut gerollt und tupfend aufgelegt. Häufig folgt danach die weitere Behandlung.'],
  ['Die Packung wird auf die betroffene Stelle gelegt und wirkt eine Zeit lang ein. Häufig folgt danach eine Massage oder Krankengymnastik.', 'Die Packung wird auf die betroffene Stelle gelegt und wirkt eine Zeit lang ein. Häufig folgt danach die weitere Behandlung.'],
  ['Behandlung bei Schmerzen, die verschiedene physiotherapeutische Verfahren kombiniert.', 'Behandlung bei Schmerzen, die verschiedene Verfahren kombiniert.'],
  ['Zu diesem Patienten gibt es Behandlungsdokumentation oder Belege (z. B. Notizen, Fußbefund, Verordnung). Diese müssen aufbewahrt werden, deshalb kann der Patient nicht gelöscht werden.', 'Zu diesem Patienten gibt es Behandlungsdokumentation oder Belege (z. B. Notizen, Anamnese, Verordnung). Diese müssen aufbewahrt werden, deshalb kann der Patient nicht gelöscht werden.'],
  ['Rezeptprüfung (Barcode + Regelprüfung)', 'Verordnungsprüfung (Barcode + Regelprüfung)'],
  ['z.B. WS2', 'z.B. SB1'],
  ['z. B. Tagesform, Hinweise für die nächste Sitzung', 'z. B. Tagesform, Hinweise für die nächste Behandlung'],
  ['Der Patient konnte nicht eindeutig zugeordnet werden. Zusatzangaben wurden nicht gespeichert und die Sitzung wurde nicht abgeschlossen.', 'Der Patient konnte nicht eindeutig zugeordnet werden. Zusatzangaben wurden nicht gespeichert und die Behandlung wurde nicht abgeschlossen.'],
  ['Menge bestätigt, aber die Sitzungen fehlen noch. Bitte die Verordnung einmal öffnen und speichern.', 'Menge bestätigt, aber die Einheiten fehlen noch. Bitte die Verordnung einmal öffnen und speichern.'],
]));

let ergo = false;

/** Fachbereich der angemeldeten Praxis (oder der gebuchten Praxis) festlegen. @param {unknown} sector */
export function setzeFachbereich(sector) { ergo = istErgoSektor(sector); }

/** Ist gerade Ergotherapie eingestellt? */
export function istErgo() { return ergo; }

/**
 * Text für den eingestellten Fachbereich. Außerhalb der Ergotherapie immer unverändert.
 * @param {string} text
 * @returns {string}
 */
export function fb(text) { return ergo ? (ERGO_TEXTE.get(text) ?? text) : text; }

const ATTRIBUTE = ['placeholder', 'title', 'aria-label', 'alt', 'data-hint'];

/** Festen Text eines Knotens ersetzen (ganzer, normalisierter Text muss in der Tabelle stehen). */
function ersetzt(/** @type {string} */ roh) {
  const kern = roh.replace(/\s+/g, ' ').trim();
  const neu = ERGO_TEXTE.get(kern);
  if (neu === undefined) return null;
  return (/^\s/.test(roh) ? ' ' : '') + neu + (/\s$/.test(roh) ? ' ' : '');
}

/**
 * Feste Texte aus dem HTML übersetzen. Nur vor dem Laden der Daten aufrufen.
 * @param {any} wurzel
 */
export function uebersetzeFest(wurzel) {
  if (!ergo || !wurzel) return;
  for (const kind of Array.from(wurzel.childNodes || [])) {
    const k = /** @type {any} */ (kind);
    if (k.nodeType === 3) {
      const neu = ersetzt(k.nodeValue || '');
      if (neu !== null) k.nodeValue = neu;
    } else if (k.nodeType === 1 && k.tagName !== 'SCRIPT' && k.tagName !== 'STYLE') {
      for (const a of ATTRIBUTE) {
        const wert = k.getAttribute(a);
        const neu = wert ? ersetzt(wert) : null;
        if (neu !== null) k.setAttribute(a, neu);
      }
      uebersetzeFest(k);
    }
  }
}

/**
 * GKV-Positionsauswahl der Leistungsmaske: nur Ergo-Positionen, Preis nur aus dem am Tag gültigen Stand.
 * @param {any} selectEl
 * @param {string} [stichtag]  JJJJ-MM-TT
 */
export function setzeErgoGkvOptionen(selectEl, stichtag = alsBerlinDatum(new Date())) {
  if (!selectEl) return;
  const doc = selectEl.ownerDocument;
  const option = (/** @type {string} */ wert, /** @type {string} */ text) => {
    const o = doc.createElement('option');
    o.value = wert;
    o.textContent = text;
    return o;
  };
  const gruppe = doc.createElement('optgroup');
  gruppe.label = 'Ergotherapie (§ 125 Abs. 1 SGB V)';
  for (const e of ERGO_GKV_KATALOG) {
    const ab = Object.keys(e.preise).filter((d) => d <= stichtag).sort().pop();
    const preis = ab ? ` · ${e.preise[ab].toFixed(2).replace('.', ',')} €` : '';
    gruppe.appendChild(option(e.code, `${positionText(e.code, 'ergo')} — ${e.title}${preis}`));
  }
  selectEl.replaceChildren(option('', '— Keine GKV-Position (Privat / Selbstzahler) —'), gruppe);
}

let angewendet = false;

/**
 * Beim Start: Fachbereich merken, `T.de` und die festen HTML-Texte für Ergotherapie setzen.
 * Außerhalb der Ergotherapie ohne Wirkung. Die HTML-Texte nur einmal, weil danach Daten im DOM stehen.
 * @param {Record<string, string>} tde  `T.de` aus dashboard.js
 * @param {unknown} sector
 * @param {any} [doc]
 */
export function wendeFachbereichAn(tde, sector, doc = globalThis.document) {
  setzeFachbereich(sector);
  if (!ergo) return;
  for (const [schluessel, wert] of Object.entries(tde)) tde[schluessel] = fb(wert);
  if (angewendet || !doc?.body) return;
  angewendet = true;
  uebersetzeFest(doc.body);
  setzeErgoGkvOptionen(doc.getElementById('srvGkvPosition'));
  // Zertifikate (MT, MLD, KGG, KG-ZNS) sind Physiotherapie. Nur ausblenden, gespeicherte bleiben.
  const reiter = doc.querySelector('.tab-btn[data-tab="certificates"]');
  if (reiter) reiter.hidden = true;
}

/** @param {unknown} s */
function normTitel(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * G-42: Heißt eine Privatleistung wie eine Ergo-Kassenleistung (Titel, Kurztitel oder Positionsnummer)?
 * @param {unknown} titel
 */
export function privatNameKollidiertMitGkv(titel) {
  const n = normTitel(titel);
  if (n.length < 3) return false;
  return ERGO_GKV_KATALOG.some((e) => {
    const kurz = normTitel(e.title.split(':')[0]);
    return n === normTitel(positionText(e.code, 'ergo')) || n === normTitel(e.code)
      || n === normTitel(e.title) || (kurz.length >= 10 && n.includes(kurz));
  });
}

/**
 * Beim Speichern einer Leistung: Warntext für eine Ergo-Privatleistung mit Kassennamen, sonst null.
 * @param {{ title?: unknown, gkv_position_nr?: unknown }} leistung
 */
export function privatNameWarnung(leistung) {
  if (!ergo || leistung?.gkv_position_nr) return null;
  return privatNameKollidiertMitGkv(leistung?.title) ? PRIVATNAME_WARNUNG : null;
}

/**
 * G-43: Kostenhinweis in der Verordnungsmaske bei Privat und Selbstzahler (nur Ergotherapie).
 * @param {any} doc
 * @param {string} art  Verordnungsart der Maske
 */
export function zeigeKostenHinweis(doc, art) {
  const anker = doc?.getElementById?.('rzArtLeiste');
  if (!anker) return;
  let el = doc.getElementById('rzKostenHinweis');
  const zeigen = ergo && (art === 'privat' || art === 'selbstzahler');
  if (!el) {
    if (!zeigen) return;
    el = doc.createElement('p');
    el.id = 'rzKostenHinweis';
    el.className = 'form-hint';
    el.setAttribute('role', 'note');
    el.textContent = KOSTENINFO_HINWEIS_630C;
    anker.after(el);
  }
  el.hidden = !zeigen;
}
