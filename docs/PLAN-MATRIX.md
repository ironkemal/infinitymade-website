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

## Hinweise

- Im SaaS erzwingt die Datenbank die Standort-Grenze zusätzlich für direkte Client-Zugriffe (Trigger `businesses_standort_saas`, Marker `praxura_betrieb`). Serverseitige Wege (Backend, Betreiber-Freigabe) sind davon ausgenommen.
- Die Karten auf der Paket-Seite (`PLAN_FEATURES` in `dashboard.js`) sind Werbetext, keine Berechtigung. Maßgeblich ist diese Matrix.
