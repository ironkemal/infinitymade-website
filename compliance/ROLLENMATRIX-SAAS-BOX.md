# Rollenmatrix SaaS / Box — Welche Rolle hat Praxura wo? (Entwurf)

**Stand:** 08.12.2026 · **Status:** Entwurf aus dem Code, **nicht** rechtlich geprüft · **Quelle:** DSGVO-Gesamtaudit
B-06 (`legal-reviews/2026-12-08-dsgvo-gesamt.md`). Verkaufssperre Box bis die offenen Punkte unten entschieden sind.

Maßgebliche Liste der Außenverbindungen der Box: `api-backend/lib/verbindungen.js` (wird der Praxis in der Box
angezeigt, „Mit wem spricht diese Box?“). Grundsätze: Patientendaten verlassen die Box nie (Lizenzvertrag §1, G4);
keine Fernwartung mit Datenzugriff (K10); zentrale Dienste ohne Patientendaten (K3).

## Matrix

| Funktion | SaaS (app.praxura.de) | Box („Praxura Lokal“) | Daten an Praxura | Beleg | Vertrag nötig / Stand |
|---|---|---|---|---|---|
| Betrieb der Anwendung und Datenbank | Auftragsverarbeiter (Art. 28) | **keine Rolle** — die Praxis betreibt die Box selbst | Box: keine | K1/K2/K12, `onprem/KURULUM.md` | SaaS: `AVV.md` (Entwurf, B-05). Box: Lizenzvertrag/AGB |
| Software-Aktualisierungen (`ghcr.io`, Docker Hub) | — (wir spielen ein) | Hersteller/Lieferant, nur Abruf | keine (nur Abruf) | `verbindungen.js:44-50`, `onprem/update.sh:285` | Lizenzvertrag/AGB |
| Namensdienst + Zertifikat (Merkez) | — | Verantwortlicher für B2B-Daten | Box-Kennung (signiert), interne IP, ACME-Konto | `verbindungen.js:59-61,81-84`, `merkez/README.md` | Information nach Art. 13 im Lizenzvertrag |
| Lizenzdienst (Merkez) | Plan in `profiles` | Verantwortlicher für B2B-Daten | Box-Kennung, Lizenznummer — keine Anzahl Mitarbeitender | `verbindungen.js:66-68`, `merkez-istemci/LIZENZ-VERTRAG.md` §1 | Lizenzvertrag (Entwurf, Abnahme Kemal + Melih offen) |
| Support-Tickets / Plan-Anfragen | Verantwortlicher (VVT 14) | Verantwortlicher; Box leitet signiert weiter (Relay) | Betreff, Text, technischer Kontext | `verbindungen.js:73-75`, `api-backend/routes/support.js:9-16` | **teilweise (09.12.2026, B-06/S-87, O-275):** Senden wird abgewiesen bei KVNR, markiertem Geburtsdatum sowie Vor-/Nachname bzw. Anrede+Nachname aus der eigenen Kartei (`api-backend/lib/support-phi-sperre.js`; Box gleicht lokal ab, Zentrale prüft Box-Eingang nur auf Muster). Schutz gegen Versehen, kein vollständiger Filter (Diagnosen, Adressen bleiben möglich) → Rest vertraglich; ob das für K10 reicht, klärt der Anwalt (Frage C7) |
| KI, Modus `aus` (Standard Box) | — | keine Rolle | keine | `verbindungen.js:98` | — |
| KI, Modus `jeton` (Praxura-KI-Zugang) | Auftragsverarbeiter (Azure als Unterauftragsverarbeiter) | Merkez gibt nur kurzlebigen Schlüssel aus; Inhalte gehen Box → **Azure-Ressource von Praxura** | an Merkez: Nutzungssummen; an Azure: pseudonymisierter Anfragetext | `verbindungen.js:102-108`, K4/K6, `merkez/README.md` (`KI_*`) | **offen:** Verarbeitung in Praxuras Azure-Vertrag spricht für Auftragsverarbeitung → AVV + Unterauftragsverarbeiter Microsoft nötig, sobald aktiviert (heute aus, O-169). Vgl. `LEGAL_DECISIONS.md` 30.10.2026 |
| KI, Modus `direkt` (eigener Zugang der Praxis) | — | keine Rolle (Praxis ↔ Anbieter) | keine | `verbindungen.js:100-101`, `LEGAL_DECISIONS.md` 24.11.2026 | Vertrag der Praxis mit dem Anbieter |
| E-Mail-Versand | Auftragsverarbeiter (Postfach der Praxis bzw. Praxura-Mailhosting) | keine Rolle (Postfach der Praxis) | keine | `verbindungen.js:90-96` | SaaS: Mailhosting-AVV offen (B-04) |
| Sicherung | Anbieter-Backups (Supabase, Hetzner) | keine Rolle — Ziel im Konto der Praxis, verschlüsselt, Schlüssel nur bei der Praxis | keine | `onprem/KURULUM.md` §2.4 und §5, `onprem/backup.sh` | — |
| Diagnosepaket | — | die Praxis lädt herunter und sendet es selbst | laut K10 ohne Patientendaten | K10 | **prüfen:** Inhalt des Pakets gegen „keine Patientendaten“ testen |
| Bildschirmfreigabe (Support) | — | ohne Datenzugriff, Praxis sitzt davor | keine (Ansicht nur bei Anwesenheit) | K10 | Hinweis in den Support-Bedingungen |
| Datenübernahme-Paket (gekauft) | — | **Auftragsverarbeiter** für eine Sitzung (TeamViewer) | Altdaten während der Übernahme | K10-Ausnahme 20.10.2026, VVT 7 | `AVV-DATENUEBERNAHME.md` (Entwurf, Freigabe Kemal offen) |

## Folgen für das Vertragsset der Box (vor erstem Verkauf)
1. Lizenzvertrag/AGB mit Art.-13-Information zu Namens- und Lizenzdienst (B2B-Daten).
2. Support-Bedingungen: keine Patientendaten; technische Sperre gegen Versehen seit 09.12.2026 (B-06, vorläufig, Melih/Kemal kann ändern).
3. AVV Datenübernahme (Entwurf vorhanden) — nur bei Kauf des Pakets.
4. AVV KI-Jeton — nur wenn der Modus `jeton` angeboten wird.
5. TOM Teil Box: in `TOM.md` mit **[Box]** markiert (v1.5); Betrieb und Plattenverschlüsselung liegen bei der Praxis.
6. Anwaltliche Prüfung des Sets (Ops #387).

## Offen (Entscheidung, nicht Technik)
- Support-Relay: Patientendaten technisch ausschließen oder AVV schließen? (Empfehlung: ausschließen)
- KI-Jeton: AVV-Weg klären, bevor der Modus aktiviert wird.
- Diagnosepaket: Inhaltsprüfung als Test festschreiben.
