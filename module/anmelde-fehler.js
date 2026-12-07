// Anmeldefehler von Supabase Auth: gesperrte Konten (entfernte Mitarbeiter:innen) sehen
// für die Oberfläche exakt aus wie falsche Zugangsdaten. Sonst verriete die Meldung
// "User is banned", dass eine E-Mail-Adresse zu einer entfernten Person gehört (S-77).
// Netzwerk-, Limit- und Serverfehler gehören NICHT hierher, sie bleiben eigene Meldungen.
// Hinweis: schließt nur den Unterschied in der Oberfläche. Ein direkter Aufruf von
// /auth/v1/token liefert weiterhin den Supabase-Code (Restrisiko S-77).

const CODES = new Set(['invalid_credentials', 'user_banned']);
const TEXT = /invalid login credentials|invalid_credentials|user is banned|user_banned/i;

export function istZugangsfehler(error) {
  if (!error) return false;
  if (CODES.has(String(error.code || '').toLowerCase())) return true;
  return TEXT.test(String(error.message || ''));
}
