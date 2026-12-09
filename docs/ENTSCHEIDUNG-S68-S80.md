# Entscheidungsvorlage S-68 (Modulrechte) und S-80 (§302-Paketprüfung)

Stand 08.12.2026, vorbereitet für Melih. Nur Entwurf: nichts davon ist gebaut, committet oder live geändert.
Alle Zahlen sind Zählungen aus der Live-Datenbank (nur lesend, keine Personendaten). Belegt = gelesen/gemessen, vermutet = Schluss daraus.

## S-68: Modulrechte nur Anzeige oder auch in der Datenbank?

### Belegt
- Modulrechte (`get_my_permissions`, 15 Module) steuern die Oberfläche. Auf der Datenebene prüfen nur Rechnungen und Zahlungen (0121) ein Modulrecht.
- Alle anderen Tabellen (`leads`, `prescriptions`, `anamnese`, `patient_dokumente`, `bookings`, `abrechnung`) prüfen nur den Mandanten, nicht das Modulrecht.
- Wirkung: Ein Angestellter ohne z. B. `customers` sieht die Patientenliste nicht in der Oberfläche, kann sie mit eigenem Login per API aber lesen. Nur eigene Praxis, kein Fremdzugriff.
- Der Text im Dashboard sagt es schon: „Steuert, welche Bereiche Praxura anzeigt. Es ersetzt keine Zugriffsbeschränkung auf Datenebene“ (`dashboard.html:1048`).
- Live (20 Zuordnungen Mitarbeiter×Standort): 4 haben kein `customers`, `prescriptions`, `anamnese` und `notes` (vermutlich Gruppe „Sekreter“/Empfang), 0 ohne `abrechnung` (0121-Altbestand hat es allen gegeben).
- Die 4 Empfangskonten brauchen Patientennamen für Kalender und Kopfsuche. Eine harte Sperre von `leads` per `customers` würde sie dort brechen (belegt im Register, Live-Wirkung nicht ausprobiert).

### Optionen
- **A. Festschreiben: Modulrechte = Anzeige, Datenebene = Praxis.** Aufwand klein, nur Texte. Kein Datenbankeingriff, nichts bricht. Verkaufstexte dürfen keine Zugriffsbeschränkung versprechen. Die Beschäftigten fallen ohnehin unter § 203 Abs. 3 StGB (Register-Bewertung).
- **B. Datenebene erzwingen.** Policies auf `leads`, `prescriptions`, `anamnese`, `patient_dokumente`, `abrechnung` prüfen das Modulrecht. Aufwand groß: Empfang braucht dann eine eingeschränkte Sicht auf Patienten (nur Name/Telefon, per RPC oder Sicht), Kalender, Kopfsuche und Verordnung müssen umgebaut werden, alle Tests und Live-Proben neu. Konsey und `guvenlik`, `podoloji`, `physio` nötig. Box betroffen (gleiche Policies).
- **C. Nur `abrechnung` und `prescriptions` (schreibend) härten**, Lesen bleibt. Mittelweg, schützt die Integrität (§302-Läufe, Verordnungen), bricht den Empfang nicht.

### Empfehlung
A jetzt, C später als eigener Auftrag, B nur wenn ein Kunde Zugriffsbeschränkung verlangt.
Begründung: kein Mandantenübertritt, kein Veto, Text sagt es schon, Empfang bräuchte sonst einen Umbau.

### Wenn du A wählst, bereite ich vor
1. Register S-68 auf „akzeptiert“ (Melih, Datum), Begründung wie oben.
2. Textprüfung (nur lesen, Änderung nur mit deinem Okay): `dashboard.html:1043–1048`, `PLAN_FEATURES` „Mitarbeiter & Rollen“ (`dashboard.js:~388`), Pricing-/Marketingseiten, Chatbot-Daten in `index.html` auf Sätze wie „Rechte schützen Patientendaten“.
3. Ein Satz in `docs/EINSTELLUNGEN-LANDKARTE.md` und im Handbuch.

## S-80: §302-Paket nur im Frontend

### Belegt
- `has302Access()` (`dashboard.js:552`) lässt `professional`, `klinik`, `enterprise` zu und blendet das Menü „Abrechnung“ sonst aus. Es prüft nur den Plannamen, nicht den Status (`canceled` zählt als Zugriff).
- `api-backend/lib/entitlements.js` kennt kein §302-Merkmal. `billing/api/abrechnung.routes.js` prüft kein Paket. Bearbeiten und Einreichen ist für Angestellte schon gesperrt (`nurInhaber`), das ist aber eine Rollenprüfung, keine Paketprüfung.
- Wirkung: Ein Starter-Inhaber kann die Abrechnungs-Routen mit eigenem Login direkt aufrufen, nur für die eigene Praxis. Ein Lizenz-/Erlösthema, kein Sicherheitsthema.
- Live: Starter-Praxen 3, alle Status `pending`, 0 mit Abrechnung. Praxen mit Abrechnung: klinik/active 2, professional/active 1. Eine Servergrenze würde heute **keine** bestehende Praxis sperren (belegt).
- Box: festes Paket, Lizenz noch nicht umgesetzt, die Grenze wäre dort wirkungslos oder müsste über die Lizenz laufen. SaaS wird laut K1 nicht verkauft.

### Optionen
- **A. Nichts tun, Entscheidung festhalten.** Solange keine Pakete und Preise feststehen, ist die Frontend-Sperre ausreichend (Beta, kein zahlender Kunde).
- **B. Servergate in der SaaS** (nach Paketentscheidung): neues Merkmal `abrechnung302` in `entitlementsFuer` (`professional/klinik/enterprise` und Status `trial/active/past_due`, Ausnahme per `praxis_ueberschreibung`), eine Middleware vor den `/abrechnung`-, `/prescription/:id/rechnung`-, `/belegliste`-Routen (403 `PAKET_302`), Frontend `has302Access()` aus `/api/entitlements` speisen statt Plan-Hardcode. Box: immer erlaubt, solange keine Lizenz.
- **C. Wie B, aber Daten nie sperren:** lesen/Export bleibt, nur Neu-Erstellen/Einreichen gesperrt (passt zur Regel „Daten werden nie gesperrt“ in `entitlements.js`).

### Empfehlung
A jetzt, C vorbereiten und erst nach der Paketentscheidung bauen. Wenn du die Pakete festlegst, ist es ein kleiner Auftrag (ca. 1 Modul, ein Test, ein Plan-Matrix-Eintrag).

### Wenn B/C gebaut wird, Reihenfolge
1. `entitlements.js`: Merkmal + Tests. 2. Middleware + Routentest (Starter/Professional/canceled/Ausnahme/Box). 3. `/api/entitlements` liefert `abrechnung302`. 4. `has302Access()` darauf umstellen (`dashboard.js` nicht größer machen). 5. `tools/plan-matrix.mjs`, `docs/PLAN-MATRIX.md`. 6. Ausnahme „§302 freigeben“ im Ops-Dialog (nur wenn gewünscht). 7. guvenlik/onprem/gkv-302 prüfen lassen.

## Entscheidung Melih 08.12.2026
- **S-68: Option A** (Modulrechte = Anzeige, Datenebene = Praxis). C (Härtung `abrechnung`/`prescriptions` beim Schreiben) später, eigener Auftrag.
- **S-80: Option C** nach der Paketentscheidung. Bis dahin nichts bauen.
- Übrige Fragen (Pakete, Status, Box, Ops-Ausnahme, Ops-Schreibtest, Textprüfung) zurückgestellt: „Rest später“.

## Nachtrag 08.12.2026: Plan-Status bei `has302Access()` (Prüfung, nichts geändert)
- Inhaber mit Status `canceled`/`expired` sehen die gesamte App nicht, sondern die Reaktivierungswand (`dashboard.js:15888`). Für Inhaber ist die Menüfrage damit erledigt.
- Lücke nur für Mitarbeitende: Die Wand prüft den **eigenen** `plan_status` (`currentProfile`), `has302Access()` den Plan des Inhabers ohne Status. Mitarbeitende einer gekündigten Praxis hätten Plan `mitarbeiter`/Status `active` und würden weder gesperrt noch aus dem Abrechnungsmenü genommen.
- Live heute: 0 Mitarbeitende hängen an einer gekündigten Praxis (aggregiert gezählt). Die Lücke ist theoretisch, kein bestehender Fall.
- Folgerung: nicht im Frontend flicken. Gehört zu S-80 Option C: Der Server entscheidet anhand von Plan **und** Status des Inhabers; das Frontend liest dann `/api/entitlements`. Bis dahin keine Änderung.

## Entscheidung S-80 (Agenten gkv-302 + guvenlik, 08.12.2026, Melih: "entscheide selbst")
Stand: nur Entscheidung, nichts gebaut. Quelle fachlich: Podologie-Rahmenvertrag § 18 Abs. 5/11/12 (9 Monate ab Monatsende); für Physio/Ergo/Logo nicht belegt.
- **Pakete:** `professional`, `klinik`, `enterprise` bekommen §302 (Produktentscheidung, Preise bleiben offen).
- **Status:** `trial`, `active`, `past_due` erlauben alles. `canceled`, `expired`, `pending`: keine Abrechnung **neuer** Leistungen.
- **Sperre nach Leistungsdatum, nicht pauschal:** Erstrechnung, Korrektur/Nachforderung und Widerspruch für Leistungen bis Planende bleiben 9 Monate ab Monatsende möglich. Reines "Lesen ja, Einreichen nein" (Option C) reicht deshalb nicht. Voraussetzung: Planende-/Kündigungsdatum im Server (Quelle offen: Stripe-Ereignis oder Ops; `legal-de` klären).
- **Box ohne Lizenz:** immer erlaubt (`istKutu` vor jedem DB-Zugriff). Verhalten bei Lizenz `nur_lesen`: Lizenzvertrag entscheidet.
- **Gate (fail-closed, Plan/Status nur aus `pruefeKontoZugang().tenantId`, nie aus Body/Header):** `POST /abrechnung/create`, `/create-podologie`, `/korrektur`, `/:id/upload-signed`, `/upload-zaa`, `/mark-sent`, `/belegliste`; offen: `zuzahlungsforderung`. Alle GETs, `preflight`, `annahme-bestaetigen`, `zahlung`, `absetzung`, `vkz01-ausnahme`, `ausmustern-wiederholen` bleiben offen. `nurInhaber` ergänzen, nicht ersetzen (sonst Veto).
- **Befund guvenlik:** Gate schützt das Paket (Erlös), nicht die Sicherheit: `abrechnung_owner_all` + INSERT für `authenticated` auf `abrechnung`, `abrechnung_zeile`, `belegliste` erlauben Anlegen per PostgREST. Prüfpunkte: INSERT für `anon` auf `abrechnung_zeile`; direkter Storage-Upload.
- **Bestehende Lücke:** Reaktivierungswand (`dashboard.js:15888`) sperrt gekündigte Inhaber auch von Restforderungen.
- **Ops-Ausnahme "§302 freigeben":** über `praxis_ueberschreibung`, nur `founder`.
## Umsetzung S-80, 08.12.2026 (Melih: GO), nach der Entscheidung gkv-302 + guvenlik oben
- Gebaut: `entitlements.abrechnung302` (SaaS: nur der Plan professional/klinik/enterprise; Box immer), Gate `api-backend/lib/paket302.js` vor den POST-Routen `create`, `create-podologie`, `korrektur`, `upload-signed`, `upload-zaa`, `mark-sent`, `belegliste`, `zuzahlungsforderung` (403 `PAKET_302`), `has302Access()` liest den Server-Wert (Rückfall: alte Planregel). Gate ergänzt `nurInhaber`, ersetzt es nicht.
- Fail-closed bei Lesefehler (503 `PAKET_302_PRUEFUNG`). Ohne/ungültiges Token geht die Anfrage zur Route, die selbst 401/403 antwortet.
- **Bewusst noch nicht umgesetzt:** Sperre gekündigter Praxen (`canceled`/`expired`/`pending`) nach Leistungsdatum. Ohne Planende-Datum im Server wäre sie ein Verstoß gegen die 9-Monats-Frist, deshalb sperrt der Status heute nicht. Ops-Ausnahme „§302 freigeben“ offen (nur auf Wunsch).
- Live-Zählung vor dem Bau (aggregiert): alle Praxen mit Abrechnung sind klinik/professional + active, das Gate sperrt heute niemanden mit Bestand.

## Nachtrag 09.12.2026: Fristen in allen vier Heilmittelverträgen (gkv-302, aus `wissensbank/`)
Belegt (Vertragstext § 18 der Verträge nach § 125 Abs. 1 SGB V): **9 Kalendermonate** Ausschlussfrist für Forderungen der Praxis (Abs. 5, ab Ende des Leistungsmonats, maßgeblich Rechnungseingang) und **9 Monate** Beanstandung durch die Kasse sowie **9 Monate** Widerspruch der Praxis.

| Bereich | Beanstandung/Widerspruch | Fundstelle | Aktualität |
|---|---|---|---|
| Physio | 9 + 9 Monate | § 18 Abs. 5, 10 (Lesefassung 04.04.2022) | keine neuere Lesefassung gefunden; Anlagen 2/7 geändert; Herausgeberseite nicht abrufbar |
| Ergo | 9 + 9 Monate | § 18 Abs. 5, 10 (Ergänzungsvereinbarung 16.03.2026) | aktuell |
| Logo (SSSST) | 9 + 9 Monate | § 18 Abs. 5, 10, 11 (bis 02.03.2026) | aktuell |
| Podo | 9 + 9 Monate | § 18 Abs. 5, 11, 12 (bis 16.06.2025) | am 21.10.2026 geprüft |

Ausnahme in allen vier: unerlaubte Handlung → § 45 SGB I (Logo/Podo zusätzlich öffentlich-rechtliche Erstattung, § 197a SGB V; gesetzliche Verjährung). Vermutet, nicht geprüft: § 45 SGB I = 4 Jahre; ob das GKV-Beitragssatzstabilisierungsgesetz (BGBl. 2026 I Nr. 228) den Physio-Text ändert.
Aufbewahrung der Verlaufsdokumentation (nicht der Abrechnung): Physio 5 J. (§ 7 Abs. 13), Ergo 4 J. (Abs. 11), Logo 3 J. (Abs. 13), Podo Verweis auf § 630f BGB.

**Folgerung:** Die 8-Jahres-Sperre (§ 147 AO) deckt alle Vertragsfristen ab; eine kürzere Sperre lässt sich nicht ableiten. Längste realistische Kette: 9 Monate Beanstandung + 9 Monate Widerspruch ≈ 18 Monate ab Rechnungseingang; der Widerspruch braucht die „vollständigen rechnungsbegründenden Unterlagen" (Physio, Logo, Podo). Eine gekündigte Praxis braucht in diesem Zeitraum Zugriff auf ihre Abrechnungsdateien. Falls später eine Sperre gekündigter Praxen „nach Leistungsdatum" gebaut wird (Option C, braucht Planende-Datum), sollte sie an das **Datum des Rechnungseingangs** knüpfen, nicht an das Leistungsdatum. Ob Export vor der Löschung genügt, bewertet `legal-de` (Export als ZIP ist seit 09.12.2026 live).
