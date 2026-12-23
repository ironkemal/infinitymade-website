# 2026-12-23 — Kundenbereich auf praxura.de

**Auftrag:** Kemal, 23.12.2026: Praxen sollen Vertrag, Rechnungen, Dokumente, Support und Kündigung selbst erledigen können, direkt live.
**Neue Tatsache gegenüber 05.12.2026:** Das Stripe-Portal ist entfallen (Zahlung per SEPA-Lastschrift + Rechnung).

| Sitz | Urteil | Kern |
|---|---|---|
| guvenlik | geht, 12 Auflagen (S-90) | `__Host-`-Cookie, Herkunftsprüfung, eigene Parser-Grenze, atomare Sperre, Einmal-Links, PHI-Sperre, nur Ops-Client |
| db-ustasi | geht | 7 Tabellen `ops_kunden_*`, Rechte per GRANT (Rechnung und Kündigung nicht änder- oder löschbar), RESTRICT zum Kunden |
| onprem | geht (O-291) | nur Zentrale, Ordner umziehbar, `COPY` im Dockerfile, nie auf die Box |
| legal-de | geht, mit Bedingung | Texte, Fristen (AGB §4/§6), Aufbewahrung; vor erster echter Einladung Vercel-Vertrag (AVV) klären |

**Bewusst nicht gebaut:** Dateianhänge an Anfragen, SEPA-Mandat als Download (volle IBAN), automatische Abschaltung bei Kündigung, Zurückziehen einer Kündigung per Klick.
**Login auf der Startseite:** „Login“ führt weiter zur Praxissoftware; „Kundenbereich“ steht daneben. So ändert sich für heutige Nutzer nichts.
**Wieder öffnen, wenn:** SaaS-VPS abgeschaltet wird (Umzug auf den Büro-Server) oder mehr als 25.000 € Umsatz (E-Rechnung).
