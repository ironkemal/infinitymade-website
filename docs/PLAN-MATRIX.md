# Paket-Matrix (SaaS)

> Erzeugt mit `node tools/plan-matrix.mjs` aus `api-backend/lib/entitlements.js`. Nicht von Hand ändern.
> Gilt nur im SaaS. Die Box kennt keine Pläne: ohne Lizenz keine Grenze, mit Lizenz gelten `max_behandler` und `max_standorte` aus der Lizenz.
> Eine Betreiber-Ausnahme (`praxis_ueberschreibung`) überschreibt Mitarbeitergrenze und Standort-Freigabe je Praxis.

## Mitarbeitergrenze und Standorte je Plan

| Plan | Mitarbeiterkonten (ohne Inhaber:in) | Mehrere Standorte, wenn Status … |
|---|---|---|
| starter | 2 | nie (nur per Betreiber-Ausnahme) |
| professional | 8 | nie (nur per Betreiber-Ausnahme) |
| klinik | 15 | nie (nur per Betreiber-Ausnahme) |
| enterprise | unbegrenzt | trial, active, past_due |

## §302-Abrechnung neu erstellen/einreichen je Plan (Servergate, S-80)

| Plan | Erlaubt, wenn Status … |
|---|---|
| starter | nie |
| professional | trial, active, past_due, canceled, expired, pending |
| klinik | trial, active, past_due, canceled, expired, pending |
| enterprise | trial, active, past_due, canceled, expired, pending |

Lesen, Download und Export bestehender Abrechnungen sind nie gesperrt. Box: immer erlaubt.

## Box-Pakete (verkauft, Quelle `api-backend/lib/pakete.js`)

| Paket | Behandler:innen (inkl. Inhaber:in, falls sie behandelt) | Standorte |
|---|---|---|
| Solo | 1 | 1 |
| Praxis | 2–5 | 1 |
| Team | 6–10 | 1 |
| Individuell | ab 11 oder mehrere Standorte | nach Angebot |

Gilt nur in der Box. Die Lizenz (`max_behandler`, `max_standorte`) wird vom Merkez signiert; die Tabelle nennt die Standardwerte.

## Hinweise

- Im SaaS erzwingt die Datenbank die Standort-Grenze zusätzlich für direkte Client-Zugriffe (Trigger `businesses_standort_saas`, Marker `praxura_betrieb`). Serverseitige Wege (Backend, Betreiber-Freigabe) sind davon ausgenommen.
- Die Karten auf der Paket-Seite (`PLAN_FEATURES` in `dashboard.js`) sind Werbetext, keine Berechtigung. Maßgeblich ist diese Matrix.
