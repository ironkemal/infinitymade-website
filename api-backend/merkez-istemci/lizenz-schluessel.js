// Eingebaute Konstanten des Lizenzprüfers (O-33). Absichtlich Code und KEINE Umgebungsvariablen:
// was die Praxis per .env/Compose ändern kann, schützt keine Lizenz (onprem 06.12.2026).
// Änderung nur per Commit/Image-Update.

/**
 * Öffentliche Ed25519-Schlüssel des Merkez-Lizenzdienstes, kommagetrennt, je Eintrag `kid=base64url(SPKI-DER)`.
 * Mehrere Einträge erlauben Schlüsselwechsel ohne Ausfall (LIZENZ-VERTRAG.md §2).
 * Leerer Wert = Prüfer inaktiv. Solange für die Box keine Lizenz gesetzt ist, gilt keine Grenze.
 * Eingetragen 09.12.2026: Schlüssel von Merkez (Kemals Mail 09.12.2026); der private Teil liegt nur dort.
 */
export const LIZENZ_SCHLUESSEL = 'lYSLJirOFfyv=MCowBQYDK2VwAyEAMPWCnuCDjBLSf3jTo7ftLfmtpVGem5JkxMq3LW-7GU0';

/**
 * Sperrmodi 'ohne_neue' und 'nur_lesen' wirklich in box_lizenz_status schreiben?
 * Erst true, wenn Mahn-Mail und AGB-Klausel stehen (Konsey 05.12.2026). Bis dahin: nur Hinweis, Modus bleibt 'voll'.
 * Daten, Lesen und Export bleiben in jedem Fall offen.
 */
export const SPERREN_SCHARF = false;
