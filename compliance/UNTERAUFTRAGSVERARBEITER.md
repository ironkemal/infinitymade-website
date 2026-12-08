# Unterauftragsverarbeiter — AVV-Stand (Nachweis)

**Stand:** 08.12.2026 · **Quelle:** DSGVO-Gesamtaudit B-12 (Art. 28 Abs. 2 und 4, Art. 5 Abs. 2 DSGVO).
Die Liste der Dienste selbst steht in `AVV.md` §6 (gegen den Code abgeglichen). Diese Seite hält nur fest, ob der
Vertrag mit dem jeweiligen Anbieter **nachweisbar abgelegt** ist. Verträge selbst liegen im privaten Drive,
nicht im Repo.

Spalte „abgelegt“: ✅ = Dokument (PDF/Bestätigung mit Datum) liegt vor · ⚠️ = nicht geprüft · ❌ = fehlt (nach Prüfung).
Nichts wird auf ✅ gesetzt, ohne dass jemand das Dokument gesehen hat.

| Anbieter | Rolle | Patientendaten? | AVV/DPA abgelegt | Drittlandgrundlage belegt | Geprüft am / von |
|---|---|---|---|---|---|
| Supabase | Datenbank, Anmeldung, Dateien (SaaS) | ja | ⚠️ | — (EU) | — |
| Hetzner Online | VPS Backend (SaaS) | ja | ⚠️ | — (DE) | — |
| Microsoft (Azure OpenAI) | KI, Namen maskiert | pseudonymisiert | ⚠️ | ⚠️ DPF/SCC | — |
| Stripe | Zahlungen | nein | ⚠️ | ⚠️ SCC/DPF | — |
| Vercel | Frontend-Hosting | nein (je Funktion prüfen) | ⚠️ | ⚠️ DPF | — |
| Google (opt-in) | Kalender, Gmail, Anmeldung | ja, wenn Praxis verbindet | ⚠️ | ⚠️ DPF | — |
| GoDaddy (Mailhosting) | System- und Terminmails | ja (Terminmails) | ⚠️ (Audit B-04) | ⚠️ DPF | — |
| Sentry | Fehlerüberwachung | nein (bereinigt) | ⚠️ | ⚠️ DPF | — |

## Nächster Schritt (Melih, ohne Kosten)
Je Anbieter im Kundenkonto den Vertrag bzw. die DPA-Bestätigung herunterladen, im privaten Drive ablegen, hier
Datum und Kürzel eintragen. Reihenfolge nach Risiko: GoDaddy → Supabase → Hetzner → Microsoft → Google → Rest.
Die vier Fakten aus `legal-reviews/2026-12-08-dse-b04.md` gehören dazu.
