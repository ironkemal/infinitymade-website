# Schreibanleitung für Blogartikel (tools/blog/artikel/<slug>.json)

Ein Artikel ist eine JSON-Datei. `node tools/blog/pruefen.mjs <slug>` muss „ok“ melden. Veröffentlicht wird automatisch am `datum`.

## Maßstab
Google nimmt von praxura.de derzeit fast nichts in den Index auf. Austauschbare Texte schaden. Jeder Artikel braucht deshalb
etwas, das andere Seiten nicht haben: eine Entscheidungstabelle aus dem Originaltext, ein durchgerechnetes Beispiel, einen
Vergleich zweier Fassungen, eine Prüfliste mit Fundstelle je Punkt. Lieber 1.000 dichte Wörter als 2.000 gedehnte.

## Inhalt
- Leser: Inhaberin oder Empfang einer Podologie-, Physio-, Ergo- oder Logopädiepraxis. Anrede „Sie“. Fachbegriffe ja, Behördendeutsch nein.
- Die Antwort auf die Suchphrase steht in den ersten zwei Sätzen von `lede`. Jeder Abschnitt beginnt mit seiner Kernaussage.
- Mindestens zwei Überschriften sind echte Fragen, wie man sie eintippt.
- Rechts-, Fristen-, Mengen- und Betragsangaben nur, wenn der Originaltext dir vorliegt. Mit Fundstelle im Satz (§, Absatz, Anlage).
  Erst `wissensbank/INDEX.md` lesen, dann gezielt mit Grep in den .txt-Fassungen. Bereits geprüfte Werte stehen in `daten/`.
  Steht etwas nicht im Original: weglassen oder offen sagen, dass es ungeklärt ist. Nie aus dem Gedächtnis ergänzen.
- Ab 01.01.2027 gilt die Zuzahlung 10 % plus 15 € je Verordnung (erster Behandlungstag entscheidet), siehe `blog/zuzahlung-heilmittel-2027-15-euro.html`.
- Der Artikel erscheint am `datum`. Alles muss an diesem Tag stimmen (Preise, Versionen, „ab“, „seit“).
- Beispiele klar als erfunden kennzeichnen. Keine erfundenen Studien, Zahlen, Zitate oder Kundenstimmen.
- Mitbewerber: nicht bewerten, keine Preise nennen.
- Medizin: keine Heilversprechen, keine Diagnoseempfehlung. Verordnung entscheidet die Ärztin oder der Arzt.

## Praxura im Text
- Nur Funktionen nennen, die auf `praxissoftware-podologie.html` oder `heilmittelabrechnung-software.html` stehen. Höchstens zwei kurze Erwähnungen im Text plus CTA.
- Praxura bereitet die Abrechnung vor, die Praxis reicht selbst ein. Kein Abrechnungsdienstleister. Keine Preise von Praxura.
- Betrieb heißt „Ihre eigene Praxis-Cloud“. Nie „Cloud-Praxissoftware“, „DSGVO-zertifiziert“, „rechtssicher“, „garantiert“.
- Offen sagen, was Praxura nicht macht, wenn es zur Frage gehört.

## Stil
Kurze Hauptsätze, konkrete Verben. Keine Gedankenstriche, keine Floskeln („in der heutigen Zeit“, „nahtlos“, „Fazit“), keine
rhetorischen Dreierreihen, keine Sätze der Form „nicht nur …, sondern auch“. Keine Wiederholung derselben Aussage in Abschnitt und FAQ.

## Aufbau der JSON-Datei
```json
{
  "slug": "…", "datum": "JJJJ-MM-TT", "stand": "Tag der letzten Quellenprüfung",
  "suchphrase": "…", "titel": "max. 70 Zeichen | Praxura", "ueberschrift": "…", "kurzname": "Brotkrumen-Name",
  "beschreibung": "90–170 Zeichen", "rubrik": "z. B. Podologie · Verordnung",
  "h1": "…", "h1_soft": "zweite, leisere Zeile", "lede": "…",
  "abschnitte": [
    { "nav": "kurz", "tag": "kurz", "titel": "…", "lede": "…",
      "tabelle": [["Kopf 1", "Kopf 2"], ["…", "…"]],
      "bloecke": [["Kurzlabel", "Text, HTML erlaubt: <strong>, <a href=\"/blog/…\">"]] }
  ],
  "merksatz": "ein Satz ohne Anführungszeichen", 
  "faq": [["Frage?", "Antwort"]],
  "quellen": [{ "titel": "…", "url": "https://…", "stelle": "§ …" }],
  "cta_titel": "…", "cta_text": "…", "cta_link": ["/praxissoftware-podologie.html", "Praxissoftware für Podologie"],
  "karte_titel": "Titel mit <em>Betonung</em>", "karte_text": "ein Satz für die Übersicht",
  "llms": "one English sentence describing the facts on the page"
}
```
4 bis 8 Abschnitte, `tabelle` je Abschnitt optional, 3 bis 6 FAQ. Mindestens 4 interne Links (Blog, `/daten/…`, Produktseite), nur auf
bestehende Seiten oder Artikel mit früherem Datum. Quellen verlinken auf die amtliche Seite (gesetze-im-internet.de, g-ba.de,
gkv-spitzenverband.de, gkv-datenaustausch.de, kbv.de, bundesfinanzministerium.de), Adresse vorher aufrufen.
