# Schlüsselverzeichnis (Nachweis Art. 32 DSGVO)

**Stand:** 08.12.2026 · **Quelle:** DSGVO-Gesamtaudit B-12 · **Öffentliches Repo:** hier stehen nur Namen, Zweck,
Ablageort-Klasse und Regel. **Nie** Werte, Hosts, Pfade, Konto-IDs, Zugriffspersonen oder Rotationsdaten — die
stehen im privaten Betriebsdokument (gitignored) bzw. im privaten Sicherheitsregister.

Namen aus dem Code abgelesen (`process.env.*`, `onprem/.env.template`, `.github/workflows`). Neue Geheimnisse
kommen im selben Commit hier dazu.

## SaaS (Praxura betreibt)

| Name | Zweck | Ablage | Schutzbedarf | Regel |
|---|---|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Server-Zugriff auf die Produktdatenbank (umgeht RLS) | Backend-Umgebung (VPS) | sehr hoch (Patientendaten) | nur Backend; nie im Browser, nie in Vercel-Funktionen ohne Not; Rotation bei Verdacht und bei Personalwechsel; daraus per HMAC abgeleitet (Label `praxura-anfrage-pow-v1`) das Geheimnis der Rechenaufgabe vor der Terminanfrage, solange `ANFRAGE_POW_SECRET` fehlt (Ops #394; Rotation des Service-Schlüssels macht offene Aufgaben ungültig, sonst folgenlos) |
| `ANFRAGE_POW_SECRET` (optional) | HMAC-Geheimnis der Rechenaufgabe vor der öffentlichen Terminanfrage (`lib/anfrage-pow.js`, Ops #394) | Backend-Umgebung | niedrig–mittel (Fälschen erspart nur die Rechenzeit) | mindestens 32 Zeichen, sonst bricht der Start ab; fehlt er, gilt die Ableitung aus dem Service-Schlüssel. Auf der Box nicht gesetzt (Compose reicht ihn nicht durch, onprem O-278) |
| `SUPABASE_ANON_KEY` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | öffentlicher Browser-Schlüssel | Frontend/Backend | niedrig (öffentlich, Schutz über RLS) | — |
| `OPS_SUPABASE_SERVICE_ROLE_KEY` | Server-Zugriff auf das Ops-Projekt (Support-Tickets, Kunden) | Backend-Umgebung | hoch (Kundendaten, keine Patientendaten) | wie oben |
| `DATA_ENCRYPTION_KEY` | AES-256-GCM-Verschlüsselung einzelner Gesundheitsfelder (`lib/phi-encrypt.js`), Ableitung des Mail-Protokoll-HMAC | Backend-Umgebung | sehr hoch | Verlust = Daten unlesbar → verschlüsselte Offline-Kopie Pflicht; Wechsel nur mit Umschlüsselung |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Zahlungen (LIVE) | Vercel-/Backend-Umgebung | hoch (Geld) | eingeschränkter Schlüssel wo möglich; Rotation bei Verdacht |
| `SMTP_PASS` | Mailversand | Backend-Umgebung | hoch | Rotation bei Verdacht |
| `GOOGLE_CLIENT_SECRET` | OAuth Google-Kalender/Gmail (opt-in) | Backend-Umgebung | hoch | — |
| `APIFY_TOKEN` | Lead-/Ärztesuche | Backend-Umgebung | mittel (Kosten) | siehe S-83 / B-15 |
| `ADMIN_RECOVERY_SECRET` | Nachverarbeitung hängender Stripe-Checkouts (`/api/admin/recover-checkout`) | Backend-Umgebung | mittel | ohne Wert ist die Route aus (500); nur bei Bedarf setzen und danach entfernen |
| `SETUP_SECRET` | einmalige Kalender-Einrichtung der Demo-Buchung (`api/demo-booking.js`) | Vercel-Umgebung | niedrig | nach Gebrauch entfernen |
| `SETUP_TOKEN` | Ersteinrichtung der Box (Inhaberkonto) | `.env` der Box | sehr hoch | ⛔ auf der SaaS-VPS **nie** setzen (O-66/O-67) |
| `AZURE_OPENAI_API_KEY` / Entra-Secret (`KI_ENTRA_CLIENT_SECRET`) | KI | Backend- bzw. Merkez-Umgebung | hoch | nie in einer Box (K5, O-169) |
| Merkez-Lizenzschlüssel (Ed25519, privat) | signiert Lizenzen | nur Merkez, Datei 0600 | sehr hoch | verschlüsselte Offline-Kopie (`LIZENZ-VERTRAG.md` §2) |
| Merkez-Admin-Brücke (`MERKEZ_ADMIN_PUBKEY`, privater Teil bei Ops) | Ops → Merkez | Ops-Umgebung | hoch | IP-Filter zusätzlich |
| `CF_API_TOKEN` | DNS der Box-Namen | nur Merkez | hoch | nur DNS:Edit, eine Zone, IP-Filter (O-161) |
| GitHub-Actions-Secrets (`CLAUDE_CODE_OAUTH_TOKEN`, `TELEGRAM_*`) | CI, Benachrichtigungen | GitHub | mittel | — |
| Supabase-Management-Token (`SUPABASE_ACCESS_TOKEN`) | Migrationen, Schema-Export | nur lokale Shell des Betreibers | sehr hoch | nie ins Repo, nie ausgeben |

## Box (die Praxis betreibt; Praxura kennt diese Werte nicht)

| Name | Zweck | Ablage | Regel |
|---|---|---|---|
| `POSTGRES_PASSWORD`, `PG_*_PASSWORD`, `JWT_SECRET`, `SERVICE_ROLE_KEY`, `ANON_KEY`, `SECRET_KEY_BASE`, `REALTIME_DB_ENC_KEY`, `S3_PROTOCOL_ACCESS_KEY_*` | Datenbank, Anmeldung, Dienste | `.env` der Box | bei der Installation zufällig erzeugt, je Box verschieden |
| `DATA_ENCRYPTION_KEY` | Feldverschlüsselung | `.env` der Box | Sicherung prüft den Fingerabdruck; falscher Schlüssel → Wiederherstellung stoppt (O-26) |
| Box-Identität (Ed25519, privat) | Anmeldung bei Merkez | eigene Datei 0600 im Volume, nie in `.env`, DB, Sicherung oder Diagnosepaket | Merkez kennt nur den öffentlichen Teil |
| Sicherungsschlüssel (`age`, Empfänger `BACKUP_EMPFAENGER`) | Verschlüsselung jeder Sicherung | privater Teil nur bei der Praxis | Verlust = Sicherung unbrauchbar → Hinweis in `onprem/KURULUM.md` |
| `AI_API_KEY`, `AI_TRANSCRIBE_API_KEY` | KI mit eigenem Zugang (Modus `direkt`) | `.env` der Box | Vertrag der Praxis |
| `SMTP_PASS` | Postfach der Praxis | `.env` bzw. Einstellungen | — |

## Offen
- Rotationsdaten und Zugriffspersonen je Schlüssel im privaten Betriebsdokument nachtragen (Melih).
