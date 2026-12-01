// update-alarm-mail.mjs — O-82 (onprem/REGISTER.md): update.sh'ın "ok" dışındaki
// her sonucunu (durak/konflikt/geri_alindi/bakim_modu/yedek_basarisiz) ve
// "ok"'a dönüşü owner'a tek satırlık bir e-postayla bildirir. Faz 2.4'ün tam
// panelinden önceki ucuz ara kanal — onprem'in Çözüm önerisi.
//
// Bilerek DB'ye bağlanmıyor: `bakim_modu` tam olarak "db dahil konteynerler
// sağlıksız" demek, o an bir Supabase sorgusu da başarısız olurdu. Owner
// e-postası update.sh tarafından bir önceki başarılı "ok" koşusunda psql ile
// okunup önbelleğe alınmış ve buraya argüman olarak geliyor (onprem-Review,
// 13.09.2026) — mail yolu, alarm vermesi gereken arızadan bağımsız kalsın diye.
//
// Kullanım: node setup/update-alarm-mail.mjs <sonuc> <email> [business_name]
//
// AUFTRAG-MAILVERSAND (09.11.2026): Postfach kommt jetzt bevorzugt aus Einstellungen → E-Mail-Versand
// (praxis_mailversand, lib/mail.js mailKanal). Dafür EIN kurzer DB-Versuch (5 s): klappt er nicht
// (z. B. bakim_modu, DB down), gilt wie bisher nur SMTP_* — der Alarm hängt nie an der DB. Bekannte
// Grenze: eine Box, deren Mail NUR in der Oberfläche eingerichtet ist, bekommt bei DB-Ausfall keinen Alarm.
import { createClient } from '@supabase/supabase-js';
import { mailKanal } from '../lib/mail.js';

const [, , sonuc, email, businessName] = process.argv;

async function ladePostfach() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  const versuch = (async () => {
    const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const { data: setup } = await supabase.from('praxura_setup').select('owner_user_id').eq('id', 1).maybeSingle();
    if (!setup?.owner_user_id) return null;
    const { data } = await supabase.from('praxis_mailversand').select('*').eq('owner_id', setup.owner_user_id).maybeSingle();
    return data || null;
  })().catch(() => null);
  return Promise.race([versuch, new Promise(r => setTimeout(() => r(null), 5000).unref())]);
}

const kanal = await mailKanal({ zweck: 'alarm', zeile: await ladePostfach() });

// Kein Postfach — install.sh SMTP'yi sormuyor (O-142), yani SMTP'siz kutu varsayılan.
// Çıkış 3 = "gönderilmedi, SMTP yok" (O-185): 0 dönseydi update.sh/backup.sh logda
// "gönderildi" yazıp 7 günlük sessizliği başlatırdı. Sözleşme: 0 gönderildi ·
// 3 SMTP yok (atlandı, epoch ilerlemez) · diğer = hata (yeniden dene).
if (kanal.weg !== 'smtp') process.exit(3);
if (!sonuc || !email) process.exit(0);

/** @type {Record<string, string>} */
const METINLER = {
  ok: 'Automatisches Update erfolgreich abgeschlossen — Entwarnung, das vorherige Problem ist behoben.',
  durak: 'Automatisches Update angehalten: dieser Schritt erfordert eine manuelle Aktion.',
  konflikt: 'Automatisches Update angehalten: eigene Änderungen an Systemdateien gefunden.',
  geri_alindi: 'Update fehlgeschlagen und automatisch zurückgerollt — die Box läuft wieder auf dem vorherigen Stand.',
  bakim_modu: 'Update fehlgeschlagen, Rückrollen ebenfalls nicht erfolgreich — die Box benötigt manuelle Hilfe.',
  // O-193 (0.6.0): Container laufen, aber die Datenbank-Migration ist gescheitert — kein Rückrollen möglich.
  schema_fehler: 'Update eingespielt, aber die Datenbank-Aktualisierung ist fehlgeschlagen — die Box ist im Wartungsmodus und braucht Support.',
  yedek_basarisiz: 'Update NICHT durchgeführt: die Sicherung vor dem Update ist fehlgeschlagen.',
  // O-175 (07.10.2026) — von backup.sh (nächtliche Sicherung), nicht von update.sh.
  // guvenlik: nur fester Text, kein Log-Auszug, kein Pfad, kein Schlüssel.
  sicherung_fehlgeschlagen: 'Die nächtliche Sicherung ist fehlgeschlagen — es gibt keine neue Sicherung.',
  sicherungsschluessel_fehlt: 'Die nächtliche Sicherung wurde NICHT erstellt: es ist kein Sicherungsschlüssel eingerichtet. Einmal ausführen: sudo bash install.sh --sicherungsschluessel',
  // O-172 / S-47 Bed. 5 (08.10.2026) — von update.sh, eigener Zustand, nicht son-bildirim.json.
  // K2b.19 (S-53 Nr. 5): die lokale CA der Box ("eigene Adresse") erneuert sich nicht selbst.
  lokale_ca_laeuft_ab: 'Die Zertifizierungsstelle der Box läuft in weniger als 90 Tagen ab und erneuert sich nicht von selbst. Bitte den Support kontaktieren: Die Box braucht ein neues Zertifikat, das danach auf jedem Praxisgerät einmal neu importiert wird.',
  zertifikat_laeuft_ab: 'Das Sicherheitszertifikat der Box läuft in weniger als 21 Tagen ab und wurde noch nicht automatisch erneuert. Bitte prüfen, ob die Box Internetzugang hat; besteht das Problem weiter, den Support kontaktieren.',
  // O-213 (c)/(e) (23.11.2026 + 01.12.2026) — von update.sh am Disk-Tor (< 8 % oder < 6 GB frei); fester Text, nie Log-Auszug oder Pfad.
  speicher_voll: 'Automatisches Update angehalten: auf dem Server ist zu wenig freier Speicherplatz (unter 8 % oder unter 6 GB). Bitte alte Sicherungen prüfen oder ungenutzte Docker-Images bereinigen.',
  // O-222 (01.12.2026) — von update.sh bei abweichenden API-/Frontend-Revisionen; fester Text, nie Pfade/Logs.
  revision_abweichung: 'Automatisches Update angehalten: API- und Frontend-Paket haben unterschiedliche Stände. Die Box läuft unverändert weiter und prüft beim nächsten Lauf erneut.',
};

const SICHERUNG = new Set(['sicherung_fehlgeschlagen', 'sicherungsschluessel_fehlt']);
const betreff = sonuc === 'ok'
  ? 'Praxura — Entwarnung: automatisches Update wieder ok'
  : SICHERUNG.has(sonuc)
    ? 'Praxura — nächtliche Sicherung braucht Aufmerksamkeit'
    : (sonuc === 'zertifikat_laeuft_ab' || sonuc === 'lokale_ca_laeuft_ab')
      ? 'Praxura — Zertifikat der Box läuft bald ab'
      : sonuc === 'speicher_voll'
        ? 'Praxura — Speicherplatz auf der Box knapp'
        : 'Praxura — automatisches Update braucht Aufmerksamkeit';
const zeile = METINLER[sonuc] || `Automatisches Update: unbekannter Status "${sonuc}".`;

const transport = kanal.transport();
try {
  await transport.verify();
  await transport.sendMail({
    from: kanal.from(businessName),
    to: email,
    subject: betreff,
    html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px">
      <h2>${betreff}</h2>
      <p>${zeile}</p>
      <p style="color:#666;font-size:13px">Status: <code>${sonuc}</code> · ${new Date().toISOString()}</p>
      <p style="color:#666;font-size:13px">Details: ${SICHERUNG.has(sonuc) ? 'backup.log' : 'update.log'} auf dem Server.</p>
    </div>`,
  });
} catch (err) {
  // Mail-Fehler dürfen den Exit-Code des Update-Laufs nie beeinflussen — das
  // ist bereits vor diesem Aufruf entschieden. update.sh liest nur diesen
  // Exit-Code (0/1), keine Ursache; die Diagnose steht in update.log.
  // Nur der Code: nodemailer-Meldungen können Adressen enthalten.
  const code = err && typeof err === 'object' && 'code' in err ? err.code : undefined;
  console.error('[update-alarm-mail]', code || 'FEHLER');
  process.exit(1);
}
