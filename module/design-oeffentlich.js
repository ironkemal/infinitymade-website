/**
 * design-oeffentlich.js — Neu-Design auf öffentlichen Seiten (Redesign Phase 8).
 *
 * Login, Onboarding, Buchung und Terminanfrage haben keine Anmeldung und damit keine Server-Entscheidung
 * (module/design-entscheidung.js). Neu ist hier seit 26.11.2026 Standard, SaaS und Box; `?design=alt` ist
 * der Rückfall je Aufruf (design-oeffentlich-logik.js).
 */
import { DESIGN_VORSCHAU } from '../supabase-config.js';
import { wendeAn } from './design-oeffentlich-logik.js';

/** @type {Storage | null} */
let speicher = null;
try { speicher = globalThis.localStorage; } catch { speicher = null; }
wendeAn({ vorschau: DESIGN_VORSCHAU, suche: globalThis.location?.search, speicher, wurzel: globalThis.document?.documentElement });
