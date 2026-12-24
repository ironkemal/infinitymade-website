// Praxura Cockpit — Ansicht „Ekip“: was der interne Assistent tut, und Eingriff von Hand (nur founder).
// Seite je Rolle: ekip-ajan.js. Liest ops_ekip_durum / ops_ekip_kayitlar / ops_ekip_komutlar, schreibt ausschließlich über die RPC ops_ekip_komut_ver (ops/schema-ekip.sql).
// Der Assistent holt Befehle alle 10 Sekunden ab. „Angefordert“ und „ausgeführt“ sind deshalb zwei Zustände.
// Die Sätze zu einem Vorgang (neden, uyarilar) schickt der Assistent fertig auf Türkisch, wie in Telegram.
import { sb, $, esc, toast, fmtDate, fmtDateTime, memberById, confirmDialog } from './app.js?v=20261224c';
import { t, extendDict, onLangChange } from './i18n.js?v=20261224c';
import { ajanSeite, offenerEintrag, ROLLEN_FOLGE } from './ekip-ajan.js?v=20261224c';

extendDict('de', {
  'ek.title': 'KI-Ekip', 'ek.sub': 'Was das KI-Ekip gerade tut. Es schreibt Entwürfe, senden kannst nur du.', 'ek.refresh': 'Aktualisieren',
  'ek.stop': 'Alles anhalten', 'ek.start': 'Weiterlaufen lassen', 'ek.running': 'Läuft', 'ek.stopped': 'Angehalten', 'ek.silent': 'Keine Verbindung',
  'ek.n.title': 'Noch nicht gestartet', 'ek.n.what': 'Das KI-Ekip hat sich noch nie vom Server gemeldet. Hier ist nichts kaputt: Es liest keine E-Mail und kostet nichts, solange es nicht eingerichtet ist.', 'ek.n.start': 'Zum Starten in Claude schreiben: „KI-Ekip auf dem Server einrichten“. Von dir braucht es dabei den Telegram-Bot, den Zugriff auf das Postfach und den KI-Schlüssel.', 'ek.n.then': 'Danach siehst du hier, was auf dich wartet, fertige Entwürfe und die KI-Kosten.', 'ek.n.roles': 'Das übernimmt es dann', 'ek.b.setup': 'Die Tabellen für diese Ansicht fehlen noch (schema-ekip.sql im SQL Editor ausführen).', 'ek.b.load': 'Stand konnte nicht geladen werden: {m}',
  'ek.b.silent': 'Seit {n} Minuten kein Lebenszeichen. Knöpfe wirken erst, wenn er wieder da ist, und verfallen nach 15 Minuten. Notbremse: /kapat in Telegram.', 'ek.b.stopped': 'Angehalten. E-Mails warten, nichts geht an die KI.', 'ek.b.stoppedTg': 'In Telegram angehalten. Weiter geht es nur dort mit /ac.', 'ek.b.part': 'Gestört: {p}',
  'ek.k.open': 'Wartet auf dich', 'ek.k.openSub': '{n} in der Schlange', 'ek.k.mail': 'E-Mails in 24 Stunden', 'ek.k.mailSub': 'Postfach gelesen {t}', 'ek.k.never': 'noch nie', 'ek.k.draft': 'Entwürfe heute', 'ek.k.draftSub': 'Grenze {n} am Tag', 'ek.k.cost': 'KI-Kosten heute', 'ek.k.costSub': 'Grenze {l} · Monat {m}',
  'ek.jobs': 'Vorgänge', 'ek.f.open': 'Wartet auf dich', 'ek.f.queue': 'In Arbeit', 'ek.f.done': 'Erledigt', 'ek.f.allRoles': 'Alle Rollen', 'ek.empty.open': 'Nichts wartet auf dich.', 'ek.empty.queue': 'Die Schlange ist leer.', 'ek.empty.done': 'In den letzten 14 Tagen nichts.',
  'ek.c.job': 'Vorgang', 'ek.c.role': 'Rolle', 'ek.c.due': 'Frist', 'ek.c.time': 'Eingang', 'ek.steps': 'Verlauf', 'ek.steps.empty': 'Noch kein Schritt.', 'ek.c.state': 'Stand', 'ek.a.outlook': 'In Outlook öffnen', 'ek.a.done': 'Erledigt', 'ek.a.retry': 'Neu versuchen', 'ek.urgent': 'Eilig', 'ek.planned': 'geplant {t}',
  'ek.st.kemalde': 'bei dir', 'ek.st.karantina': 'Quarantäne', 'ek.st.taslakta': 'Entwurf bereit', 'ek.st.hata': 'Fehler', 'ek.st.yeni': 'wartet', 'ek.st.calisiyor': 'läuft', 'ek.st.atlandi': 'übersprungen', 'ek.st.kaydedildi': 'erfasst', 'ek.st.bitti': 'erledigt',
  'ek.r.pause': 'Anhalten', 'ek.r.resume': 'Weiter', 'ek.r.paused': 'angehalten', 'ek.r.always': 'immer an',
  'ek.plan': 'Regelmäßige Arbeiten', 'ek.p.gun': 'täglich', 'ek.p.hafta': 'wöchentlich', 'ek.p.ay': 'monatlich', 'ek.p.last': 'zuletzt für {d}', 'ek.p.never': 'noch nicht gelaufen', 'ek.p.fail': 'heute {n}× fehlgeschlagen', 'ek.p.run': 'Jetzt ausführen',
  'ek.quality': 'Entwürfe der letzten 30 Tage', 'ek.q.same': 'unverändert gesendet', 'ek.q.thrown': 'verworfen', 'ek.q.n': 'Entwürfe', 'ek.q.empty': 'Noch keine gesendeten Entwürfe.', 'ek.dates': 'Fristen', 'ek.dates.empty': 'Keine Fristen eingetragen.',
  'ek.log': 'Eingriffe', 'ek.log.empty': 'Noch kein Knopf gedrückt.', 'ek.sent': 'Angefordert, wartet auf den Assistenten …', 'ek.late': 'Noch nicht abgeholt. Das Ergebnis erscheint unter „Eingriffe“.',
  'ek.cmd.kapat': 'Alles angehalten', 'ek.cmd.ac': 'Weiterlaufen lassen', 'ek.cmd.rol_dur': 'Rolle angehalten', 'ek.cmd.rol_ac': 'Rolle fortgesetzt', 'ek.cmd.halloldu': 'Vorgang erledigt', 'ek.cmd.yeniden_dene': 'Neu versucht', 'ek.cmd.unut': 'Person vergessen', 'ek.res.adres_yok': 'keine Adresse vorhanden', 'ek.st.taslak_gonderildi': 'gesendet', 'ek.st.taslak_silindi': 'Entwurf gelöscht', 'ek.st.taslak_kendisi_yazdi': 'selbst geantwortet', 'ek.st.takip_taslagi': 'Nachfass-Entwurf', 'ek.st.halloldu': 'von dir geschlossen', 'ek.st.kemal_cevapladi': 'selbst geantwortet', 'ek.st.unutuldu': 'Person vergessen', 'ek.st.panel_halloldu': 'Knopf „Erledigt“', 'ek.st.panel_yeniden_dene': 'Knopf „Neu versuchen“', 'ek.st.panel_unut': 'Knopf „Vergessen“', 'ek.cmd.simdi_yap': 'Sofort ausgeführt',
  'ek.res.offen': 'angefordert', 'ek.res.laeuft': 'wird ausgeführt', 'ek.res.tamam': 'ausgeführt', 'ek.res.hata': 'fehlgeschlagen', 'ek.res.gecersiz': 'nicht erlaubt', 'ek.res.olmaz': 'hier nicht möglich', 'ek.res.mail_yok': 'E-Mail nicht mehr da', 'ek.res.zaten_kapali': 'war schon erledigt', 'ek.res.zaten_yapildi': 'für diesen Zeitraum schon erledigt',
  'ek.res.calisiyor': 'läuft bereits', 'ek.res.motor_kapali': 'Assistent ist angehalten', 'ek.res.rol_durdu': 'Rolle ist angehalten', 'ek.res.suresi_doldu': 'verfallen, nicht ausgeführt', 'ek.res.telegramdan_ac': 'nur in Telegram mit /ac',
  'ek.role.satis': 'Vertrieb', 'ek.role.randevu': 'Termine', 'ek.role.destek': 'Support', 'ek.role.partner': 'Partner', 'ek.role.pazarlama': 'Marketing', 'ek.role.muhasebe': 'Buchhaltung', 'ek.role.kurulum': 'Einrichtung', 'ek.role.musteri-sagligi': 'Kundenpflege', 'ek.role.denetci': 'Prüfer', 'ek.role.mail': 'Posteingang', 'ek.role.sef': 'Leitung', 'ek.role.sistem': 'System', 'ek.role.sure-evrak': 'Fristen & Unterlagen', 'ek.role.veri-koruma': 'Datenschutz',
});
extendDict('tr', {
  'ek.title': 'YZ Ekibi', 'ek.sub': 'Ekip şu an ne yapıyor. Taslağı o yazar, göndermeyi yalnız sen yaparsın.', 'ek.refresh': 'Yenile',
  'ek.stop': 'Hepsini durdur', 'ek.start': 'Yeniden başlat', 'ek.running': 'Çalışıyor', 'ek.stopped': 'Durduruldu', 'ek.silent': 'Ses yok',
  'ek.n.title': 'Henüz başlatılmadı', 'ek.n.what': 'YZ Ekibi sunucudan hiç haber vermedi. Bozuk bir şey yok: kurulana kadar hiçbir mail okumaz, masraf yapmaz.', 'ek.n.start': 'Başlatmak için Claude\'a yaz: „YZ Ekibini sunucuya kur“. O sırada senden Telegram botu, posta kutusu izni ve YZ anahtarı istenecek.', 'ek.n.then': 'Sonra burada seni bekleyen işleri, hazır taslakları ve YZ masrafını görürsün.', 'ek.n.roles': 'O zaman şunları üstlenir', 'ek.b.setup': 'Bu ekranın tabloları henüz yok (schema-ekip.sql, SQL Editor\'de çalıştırılacak).', 'ek.b.load': 'Durum okunamadı: {m}',
  'ek.b.silent': '{n} dakikadır ses yok. Düğmeler ancak geri gelince işler, 15 dakikada düşer. Acil fren: Telegram\'da /kapat.', 'ek.b.stopped': 'Durduruldu. Mailler sırada bekliyor, hiçbiri yapay zekâya gitmiyor.', 'ek.b.stoppedTg': 'Telegram\'dan durduruldu. Yalnız oradan /ac ile açılır.', 'ek.b.part': 'Arızalı: {p}',
  'ek.k.open': 'Seni bekleyen', 'ek.k.openSub': '{n} iş sırada', 'ek.k.mail': 'Son 24 saatte mail', 'ek.k.mailSub': 'Kutu okundu: {t}', 'ek.k.never': 'henüz hiç', 'ek.k.draft': 'Bugünkü taslak', 'ek.k.draftSub': 'Günlük sınır {n}', 'ek.k.cost': 'Bugünkü YZ masrafı', 'ek.k.costSub': 'Sınır {l} · Bu ay {m}',
  'ek.jobs': 'İşler', 'ek.f.open': 'Seni bekleyen', 'ek.f.queue': 'Yapılıyor', 'ek.f.done': 'Biten', 'ek.f.allRoles': 'Bütün roller', 'ek.empty.open': 'Seni bekleyen iş yok.', 'ek.empty.queue': 'Sırada iş yok.', 'ek.empty.done': 'Son 14 günde biten iş yok.',
  'ek.c.job': 'İş', 'ek.c.role': 'Rol', 'ek.c.due': 'Son tarih', 'ek.c.time': 'Geliş', 'ek.steps': 'Adımlar', 'ek.steps.empty': 'Henüz adım yok.', 'ek.c.state': 'Durum', 'ek.a.outlook': 'Outlook\'ta aç', 'ek.a.done': 'Halloldu', 'ek.a.retry': 'Yeniden dene', 'ek.urgent': 'Acil', 'ek.planned': 'planlı: {t}',
  'ek.st.kemalde': 'sende', 'ek.st.karantina': 'karantina', 'ek.st.taslakta': 'taslak hazır', 'ek.st.hata': 'hata', 'ek.st.yeni': 'sırada', 'ek.st.calisiyor': 'yapılıyor', 'ek.st.atlandi': 'atlandı', 'ek.st.kaydedildi': 'kaydedildi', 'ek.st.bitti': 'bitti',
  'ek.r.pause': 'Durdur', 'ek.r.resume': 'Başlat', 'ek.r.paused': 'durduruldu', 'ek.r.always': 'hep açık',
  'ek.plan': 'Düzenli işler', 'ek.p.gun': 'her gün', 'ek.p.hafta': 'her hafta', 'ek.p.ay': 'her ay', 'ek.p.last': 'son: {d}', 'ek.p.never': 'henüz yapılmadı', 'ek.p.fail': 'bugün {n} kez olmadı', 'ek.p.run': 'Şimdi yap',
  'ek.quality': 'Son 30 günün taslakları', 'ek.q.same': 'aynen gönderildi', 'ek.q.thrown': 'atıldı', 'ek.q.n': 'taslak', 'ek.q.empty': 'Henüz gönderilen taslak yok.', 'ek.dates': 'Süreler', 'ek.dates.empty': 'Kayıtlı süre yok.',
  'ek.log': 'Müdahaleler', 'ek.log.empty': 'Henüz düğmeye basılmadı.', 'ek.sent': 'İstendi, ekip alınca uygulanır …', 'ek.late': 'Ekip henüz almadı. Sonuç "Müdahaleler" bölümünde görünür.',
  'ek.cmd.kapat': 'Hepsi durduruldu', 'ek.cmd.ac': 'Yeniden başlatıldı', 'ek.cmd.rol_dur': 'Rol durduruldu', 'ek.cmd.rol_ac': 'Rol başlatıldı', 'ek.cmd.halloldu': 'İş kapatıldı', 'ek.cmd.yeniden_dene': 'Yeniden denendi', 'ek.cmd.unut': 'Kişi unutuldu', 'ek.res.adres_yok': 'adres kaydı yok', 'ek.st.taslak_gonderildi': 'gönderildi', 'ek.st.taslak_silindi': 'taslak silindi', 'ek.st.taslak_kendisi_yazdi': 'kendin yazdın', 'ek.st.takip_taslagi': 'takip taslağı', 'ek.st.halloldu': 'sen kapattın', 'ek.st.kemal_cevapladi': 'kendin cevapladın', 'ek.st.unutuldu': 'kişi unutuldu', 'ek.st.panel_halloldu': '"Halloldu" düğmesi', 'ek.st.panel_yeniden_dene': '"Yeniden dene" düğmesi', 'ek.st.panel_unut': '"Unut" düğmesi', 'ek.cmd.simdi_yap': 'Hemen yaptırıldı',
  'ek.res.offen': 'istendi', 'ek.res.laeuft': 'uygulanıyor', 'ek.res.tamam': 'uygulandı', 'ek.res.hata': 'olmadı', 'ek.res.gecersiz': 'izin yok', 'ek.res.olmaz': 'bu işte olmaz', 'ek.res.mail_yok': 'mail artık yok', 'ek.res.zaten_kapali': 'zaten kapalıydı', 'ek.res.zaten_yapildi': 'bu dönem zaten yapıldı',
  'ek.res.calisiyor': 'zaten yapılıyor', 'ek.res.motor_kapali': 'ekip durdurulmuş', 'ek.res.rol_durdu': 'rol durdurulmuş', 'ek.res.suresi_doldu': 'süresi doldu, uygulanmadı', 'ek.res.telegramdan_ac': 'yalnız Telegram\'da /ac ile',
  'ek.role.satis': 'Satış', 'ek.role.randevu': 'Randevu', 'ek.role.destek': 'Destek', 'ek.role.partner': 'Partner', 'ek.role.pazarlama': 'Pazarlama', 'ek.role.muhasebe': 'Muhasebe', 'ek.role.kurulum': 'Müşteri kurulumu', 'ek.role.musteri-sagligi': 'Müşteri sağlığı', 'ek.role.denetci': 'Denetçi', 'ek.role.mail': 'Gelen kutusu', 'ek.role.sef': 'Şef', 'ek.role.sistem': 'Sistem', 'ek.role.sure-evrak': 'Süre ve evrak', 'ek.role.veri-koruma': 'Veri koruma',
});
extendDict('en', {
  'ek.title': 'AI crew', 'ek.sub': 'What the assistant is doing. It writes drafts; only you can send.', 'ek.refresh': 'Refresh',
  'ek.stop': 'Stop everything', 'ek.start': 'Resume', 'ek.running': 'Running', 'ek.stopped': 'Stopped', 'ek.silent': 'No signal',
  'ek.n.title': 'Not started yet', 'ek.n.what': 'The AI crew has never reported in from the server. Nothing is broken: it reads no email and costs nothing until it is set up.', 'ek.n.start': 'To start it, write to Claude: “Set up the AI crew on the server”. You will be asked for the Telegram bot, mailbox access and the AI key.', 'ek.n.then': 'After that you will see here what is waiting for you, finished drafts and the AI cost.', 'ek.n.roles': 'What it will take over', 'ek.b.setup': 'The tables for this view are missing (run schema-ekip.sql in the SQL editor).', 'ek.b.load': 'Could not load the state: {m}',
  'ek.b.silent': 'No signal for {n} minutes. Buttons take effect only when it is back and expire after 15 minutes. Emergency stop: /kapat in Telegram.', 'ek.b.stopped': 'Stopped. Emails wait, nothing goes to the AI.', 'ek.b.stoppedTg': 'Stopped from Telegram. Resume there with /ac.', 'ek.b.part': 'Failing: {p}',
  'ek.k.open': 'Waiting for you', 'ek.k.openSub': '{n} queued', 'ek.k.mail': 'Emails in 24 hours', 'ek.k.mailSub': 'Mailbox read {t}', 'ek.k.never': 'never', 'ek.k.draft': 'Drafts today', 'ek.k.draftSub': 'Limit {n} per day', 'ek.k.cost': 'AI cost today', 'ek.k.costSub': 'Limit {l} · Month {m}',
  'ek.jobs': 'Jobs', 'ek.f.open': 'Waiting for you', 'ek.f.queue': 'In progress', 'ek.f.done': 'Finished', 'ek.f.allRoles': 'All roles', 'ek.empty.open': 'Nothing is waiting for you.', 'ek.empty.queue': 'The queue is empty.', 'ek.empty.done': 'Nothing in the last 14 days.',
  'ek.c.job': 'Job', 'ek.c.role': 'Role', 'ek.c.due': 'Due', 'ek.c.time': 'Received', 'ek.steps': 'Steps', 'ek.steps.empty': 'No step yet.', 'ek.c.state': 'State', 'ek.a.outlook': 'Open in Outlook', 'ek.a.done': 'Done', 'ek.a.retry': 'Try again', 'ek.urgent': 'Urgent', 'ek.planned': 'planned {t}',
  'ek.st.kemalde': 'with you', 'ek.st.karantina': 'quarantine', 'ek.st.taslakta': 'draft ready', 'ek.st.hata': 'error', 'ek.st.yeni': 'queued', 'ek.st.calisiyor': 'running', 'ek.st.atlandi': 'skipped', 'ek.st.kaydedildi': 'recorded', 'ek.st.bitti': 'done',
  'ek.r.pause': 'Pause', 'ek.r.resume': 'Resume', 'ek.r.paused': 'paused', 'ek.r.always': 'always on',
  'ek.plan': 'Regular work', 'ek.p.gun': 'daily', 'ek.p.hafta': 'weekly', 'ek.p.ay': 'monthly', 'ek.p.last': 'last for {d}', 'ek.p.never': 'not run yet', 'ek.p.fail': 'failed {n}× today', 'ek.p.run': 'Run now',
  'ek.quality': 'Drafts of the last 30 days', 'ek.q.same': 'sent unchanged', 'ek.q.thrown': 'discarded', 'ek.q.n': 'drafts', 'ek.q.empty': 'No sent drafts yet.', 'ek.dates': 'Deadlines', 'ek.dates.empty': 'No deadlines recorded.',
  'ek.log': 'Interventions', 'ek.log.empty': 'No button pressed yet.', 'ek.sent': 'Requested, waiting for the assistant …', 'ek.late': 'Not picked up yet. The result appears under “Interventions”.',
  'ek.cmd.kapat': 'Stopped everything', 'ek.cmd.ac': 'Resumed', 'ek.cmd.rol_dur': 'Role paused', 'ek.cmd.rol_ac': 'Role resumed', 'ek.cmd.halloldu': 'Job closed', 'ek.cmd.yeniden_dene': 'Tried again', 'ek.cmd.unut': 'Person forgotten', 'ek.res.adres_yok': 'no address on record', 'ek.st.taslak_gonderildi': 'sent', 'ek.st.taslak_silindi': 'draft deleted', 'ek.st.taslak_kendisi_yazdi': 'you replied yourself', 'ek.st.takip_taslagi': 'follow-up draft', 'ek.st.halloldu': 'closed by you', 'ek.st.kemal_cevapladi': 'you replied yourself', 'ek.st.unutuldu': 'person forgotten', 'ek.st.panel_halloldu': '“Done” button', 'ek.st.panel_yeniden_dene': '“Try again” button', 'ek.st.panel_unut': '“Forget” button', 'ek.cmd.simdi_yap': 'Run immediately',
  'ek.res.offen': 'requested', 'ek.res.laeuft': 'in progress', 'ek.res.tamam': 'applied', 'ek.res.hata': 'failed', 'ek.res.gecersiz': 'not allowed', 'ek.res.olmaz': 'not possible here', 'ek.res.mail_yok': 'email is gone', 'ek.res.zaten_kapali': 'already closed', 'ek.res.zaten_yapildi': 'already done for this period',
  'ek.res.calisiyor': 'already running', 'ek.res.motor_kapali': 'assistant is stopped', 'ek.res.rol_durdu': 'role is paused', 'ek.res.suresi_doldu': 'expired, not applied', 'ek.res.telegramdan_ac': 'only in Telegram with /ac',
  'ek.role.satis': 'Sales', 'ek.role.randevu': 'Appointments', 'ek.role.destek': 'Support', 'ek.role.partner': 'Partners', 'ek.role.pazarlama': 'Marketing', 'ek.role.muhasebe': 'Accounting', 'ek.role.kurulum': 'Onboarding', 'ek.role.musteri-sagligi': 'Customer care', 'ek.role.denetci': 'Reviewer', 'ek.role.mail': 'Inbox', 'ek.role.sef': 'Lead', 'ek.role.sistem': 'System', 'ek.role.sure-evrak': 'Deadlines & papers', 'ek.role.veri-koruma': 'Data protection',
});

const OFFEN = ['kemalde', 'karantina', 'taslakta', 'hata'];
const ARBEIT = ['yeni', 'calisiyor'];
const FARBE = { karantina: 'is-red', hata: 'is-red', kemalde: 'is-amber', taslakta: 'is-blue', calisiyor: 'is-violet', bitti: 'is-green', kaydedildi: 'is-green' };
const TAKT = 15_000;
const STILL_MIN = 5;
const s = { stand: undefined, fehler: null, komutlar: [], filter: 'open', rolle: '', offen: new Set(), laeuft: new Set(), timer: null, bereit: false,
  seite: '', kayitlar: null, kayitFehler: null, texte: new Map(), kundenNamen: new Map(), fach: {}, wahl: {}, suche: '', schmal: false, linkedin: null };

const text = (k, roh) => { const x = t(k); return x === k ? String(roh) : x; };
const rolle = (r) => (r ? text(`ek.role.${r}`, r) : '');
const euro = (n) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);
const gruppe = (j) => (OFFEN.includes(j.durum) ? 'open' : ARBEIT.includes(j.durum) ? 'queue' : 'done');
const minuten = () => (s.stand ? Math.floor((Date.now() - new Date(s.stand.nabiz).getTime()) / 60_000) : 0);
// Zweite Prüfung neben der Datenbank: nur echte Outlook-Adressen werden zum Link.
const outlook = (u) => (/^https:\/\/outlook\.(office365|office|live)\.com\//.test(u || '') && !/compose|deeplink|[?&](to|cc|bcc|subject|body|path)=/i.test(u) ? u : null);
const knopf = (komut, hedef, label, kind = '') => {
  const k = `${komut}:${hedef}`;
  return `<button type="button" class="btn btn-sm ${kind}" data-ek="${esc(komut)}" data-hedef="${esc(hedef)}" ${s.laeuft.has(k) ? 'disabled' : ''}>${esc(label)}</button>`;
};
const panel = (titel, inhalt, extra = '') => `<section class="ck-panel"><div class="ck-panel-head"><h3>${esc(titel)}</h3>${extra}</div>${inhalt}</section>`;
const leer = (k) => `<p class="empty">${esc(t(k))}</p>`;

/** Noch nie ein Lebenszeichen: sagen, was fehlt und was es später tut. Keine Zähler, keine Beispieldaten. */
function nochNicht() {
  const satz = (r) => t(`ea.d.${r}`).split(/(?<=\.) /)[0];
  return `<section class="ck-panel"><div class="ck-panel-head"><h3>${esc(t('ek.n.title'))}</h3></div><div class="ek-neu"><p>${esc(t('ek.n.what'))}</p><p>${esc(t('ek.n.start'))}</p><p>${esc(t('ek.n.then'))}</p>
    <h4>${esc(t('ek.n.roles'))}</h4><dl>${ROLLEN_FOLGE.map((r) => `<div><dt>${esc(rolle(r))}</dt><dd>${esc(satz(r))}</dd></div>`).join('')}</dl></div></section>`;
}

function banner() {
  const b = (art, m) => `<div class="ck-banner ck-banner-${art}" role="status">${esc(m)}</div>`;
  if (s.fehler) return b('warn', s.fehler);
  if (!s.stand) return nochNicht();
  const v = s.stand.veri; const teile = Object.entries(v.parcalar || {}).filter(([, k]) => k).map(([n, k]) => `${n} (${k})`);
  return (minuten() >= STILL_MIN ? b('warn', t('ek.b.silent', { n: minuten() })) : '')
    + (v.kapali ? b('warn', t(v.kapatan === 'telegram' ? 'ek.b.stoppedTg' : 'ek.b.stopped')) : '')
    + (teile.length ? b('warn', t('ek.b.part', { p: teile.join(', ') })) : '')
    + (v.icerik === false ? b('info', t('ea.off')) : '');
}

function kopf() {
  const v = s.stand?.veri; const still = minuten() >= STILL_MIN;
  const [art, label] = still ? ['is-red', 'ek.silent'] : v?.kapali ? ['is-amber', 'ek.stopped'] : ['is-green', 'ek.running'];
  return `<div class="ck-head"><div><h2 class="ck-title">${esc(t('ek.title'))}</h2><p class="ck-sub">${esc(t('ek.sub'))}</p></div>
    <div class="ck-head-actions">${v ? `<span class="ck-badge ${art}">${esc(t(label))}</span>` : ''}
      <button type="button" class="btn btn-ghost btn-sm" id="ekNeu">${esc(t('ek.refresh'))}</button>
      ${!v ? '' : v.kapali ? (v.kapatan === 'telegram' ? '' : knopf('ac', '', t('ek.start'), 'btn-primary')) : knopf('kapat', '', t('ek.stop'), 'btn-danger')}</div></div>`;
}

function kennzahlen(v) {
  const z = v.sayi || {};
  const k = (label, wert, sub, art = '') => `<div class="ck-kpi ${art}"><div class="ck-kpi-label">${esc(label)}</div><div class="ck-kpi-val">${esc(wert)}</div><div class="ck-kpi-sub">${esc(sub)}</div></div>`;
  return `<div class="ck-kpi-grid">${k(t('ek.k.open'), z.acik ?? 0, t('ek.k.openSub', { n: z.sirada ?? 0 }))}${k(t('ek.k.mail'), z.mail_gun ?? 0, t('ek.k.mailSub', { t: s.stand.son_posta ? fmtDateTime(s.stand.son_posta) : t('ek.k.never') }))}
    ${k(t('ek.k.draft'), z.taslak_gun ?? 0, t('ek.k.draftSub', { n: z.taslak_sinir ?? 0 }), z.taslak_gun >= z.taslak_sinir ? 'is-warn' : '')}${k(t('ek.k.cost'), euro(z.eur_gun), t('ek.k.costSub', { l: euro(z.eur_sinir), m: euro(z.eur_ay) }), z.eur_gun >= z.eur_sinir ? 'is-warn' : '')}</div>`;
}

function vorgaenge(v) {
  const alle = v.isler || [];
  const zahl = (g) => alle.filter((j) => gruppe(j) === g).length;
  const liste = alle.filter((j) => gruppe(j) === s.filter && (!s.rolle || j.rol === s.rolle));
  const filter = `<div class="view-bar ek-filter"><div class="seg">${['open', 'queue', 'done'].map((g) => `<button type="button" class="seg-btn ${s.filter === g ? 'is-on' : ''}" data-filter="${g}" aria-pressed="${s.filter === g}">${esc(t(`ek.f.${g}`))} <span class="seg-n">${zahl(g)}</span></button>`).join('')}</div>
    <select class="search" id="ekRolle" aria-label="${esc(t('ek.c.role'))}"><option value="">${esc(t('ek.f.allRoles'))}</option>${[...new Set(alle.map((j) => j.rol).filter(Boolean))].sort().map((r) => `<option value="${esc(r)}" ${s.rolle === r ? 'selected' : ''}>${esc(rolle(r))}</option>`).join('')}</select></div>`;
  const zeile = (j) => {
    const auf = s.offen.has(j.id); const url = outlook(j.baglanti);
    return `<tr><td class="ek-job"><button type="button" class="ek-auf" data-auf="${esc(j.id)}" aria-expanded="${auf}"><svg class="i i-sm"><use href="#i-chev"/></svg><span class="ck-cell-main">#${esc(j.id)} ${esc(j.ad)}</span></button>
        <div class="ck-cell-sub">${esc(j.neden)}${j.sonraki && new Date(j.sonraki) > new Date() ? ` · ${esc(t('ek.planned', { t: fmtDateTime(j.sonraki) }))}` : ''}</div>${(j.uyarilar || []).length ? `<div class="ck-cell-sub ek-warn">${esc(j.uyarilar.join(' · '))}</div>` : ''}</td>
      <td><span class="ck-badge ${FARBE[j.durum] || ''}">${esc(text(`ek.st.${j.durum}`, j.durum))}</span>${j.acil && gruppe(j) === 'open' ? ` <span class="ck-badge is-red">${esc(t('ek.urgent'))}</span>` : ''}</td>
      <td>${esc(rolle(j.rol))}</td><td class="num">${j.son_tarih ? esc(fmtDate(j.son_tarih)) : ''}</td><td class="num">${esc(fmtDateTime(j.at))}</td>
      <td class="ek-akt">${url ? `<a class="btn btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(t('ek.a.outlook'))}</a>` : ''}${j.yeniden ? knopf('yeniden_dene', j.id, t('ek.a.retry')) : ''}${gruppe(j) === 'open' ? knopf('halloldu', j.id, t('ek.a.done')) : ''}</td></tr>
      ${auf ? `<tr class="ek-verlauf"><td colspan="6"><strong>${esc(t('ek.steps'))}</strong>${(j.adimlar || []).length ? `<ol>${j.adimlar.map((a) => `<li><span class="num">${esc(fmtDateTime(a.at))}</span> ${esc(text(`ek.st.${a.ne}`, String(a.ne).replace(/_/g, ' ')))}</li>`).join('')}</ol>` : ` ${esc(t('ek.steps.empty'))}`}</td></tr>` : ''}`;
  };
  return panel(t('ek.jobs'), `${filter}${liste.length ? `<div class="ck-table-wrap"><table class="ck-table ek-tab"><thead><tr><th>${esc(t('ek.c.job'))}</th><th>${esc(t('ek.c.state'))}</th><th>${esc(t('ek.c.role'))}</th><th>${esc(t('ek.c.due'))}</th><th>${esc(t('ek.c.time'))}</th><th></th></tr></thead><tbody>${liste.map(zeile).join('')}</tbody></table></div>` : leer(`ek.empty.${s.filter}`)}`);
}

const reihe = (haupt, neben, rechts) => `<div class="ek-reihe"><div><div class="ck-cell-main">${haupt}</div><div class="ck-cell-sub">${neben}</div></div><div class="ek-akt">${rechts}</div></div>`;
function takvim(v, rol = null) {
  return panel(t('ek.plan'), `<div class="ek-liste">${(v.takvim || []).filter((x) => !rol || x.rol === rol).map((x) => reihe(esc(x.baslik), esc([t(`ek.p.${x.sik}`), rolle(x.rol), x.son ? t('ek.p.last', { d: x.son.split('-').reverse().join('.') }) : t('ek.p.never'), x.hata ? t('ek.p.fail', { n: x.hata }) : ''].filter(Boolean).join(' · ')), knopf('simdi_yap', x.ad, t('ek.p.run')))).join('')}</div>`);
}
function guete(v) {
  const q = v.kalite || [];
  return panel(t('ek.quality'), q.length ? `<div class="ek-liste">${q.map((x) => reihe(esc(x.ad), esc(`${x.n} ${t('ek.q.n')} · ${x.atilan} ${t('ek.q.thrown')}`), `<span class="num">${esc(Math.round((100 * x.aynen) / x.n))} %</span> <span class="hint">${esc(t('ek.q.same'))}</span>`)).join('')}</div>` : leer('ek.q.empty'));
}
const fristen = (v) => panel(t('ek.dates'), (v.sureler || []).length ? `<div class="ek-liste">${v.sureler.map((x) => reihe(esc(x.baslik), '', `<span class="num">${esc(fmtDate(x.tarih))}</span>`)).join('')}</div>` : leer('ek.dates.empty'));
const ergebnis = (k) => t(`ek.res.${k.bitti_at ? k.sonuc : k.alindi_at ? 'laeuft' : 'offen'}`);
function protokoll() {
  const ziel = (k) => (/^rol_/.test(k.komut) ? rolle(k.hedef) : k.komut === 'simdi_yap' ? (s.stand?.veri.takvim || []).find((x) => x.ad === k.hedef)?.baslik || k.hedef : k.hedef ? `#${k.hedef}` : '');
  return panel(t('ek.log'), s.komutlar.length ? `<div class="ek-liste">${s.komutlar.map((k) => reihe(esc([t(`ek.cmd.${k.komut}`), ziel(k)].filter(Boolean).join(': ')), esc([fmtDateTime(k.verildi_at), memberById(k.veren)?.display_name].filter(Boolean).join(' · ')),
    `<span class="ck-badge ${k.sonuc === 'tamam' ? 'is-green' : k.bitti_at ? 'is-amber' : ''}">${esc(ergebnis(k))}</span>`)).join('')}</div>` : leer('ek.log.empty'));
}

function navigation(v) {
  const da = new Map((v.roller || []).map((r) => [r.rol, r])); const folge = [...ROLLEN_FOLGE.filter((r) => da.has(r)), ...[...da.keys()].filter((r) => !ROLLEN_FOLGE.includes(r))];
  const punkt = (r) => { const x = da.get(r); return x.duruyor ? 'is-aus' : x.acik ? 'is-offen' : ''; };
  return `<nav class="ea-nav" aria-label="${esc(t('ea.nav'))}"><button type="button" data-seite="" class="${s.seite ? '' : 'is-on'}" ${s.seite ? '' : 'aria-current="page"'}>${esc(t('ea.overview'))}</button>
      ${folge.map((r) => `<button type="button" data-seite="${esc(r)}" class="${s.seite === r ? 'is-on' : ''}" ${s.seite === r ? 'aria-current="page"' : ''}><i class="ea-punkt ${punkt(r)}"></i>${esc(rolle(r))}${da.get(r).acik ? `<span class="seg-n">${esc(da.get(r).acik)}</span>` : ''}</button>`).join('')}</nav>
    <select class="search ea-wahl" id="eaSeite" aria-label="${esc(t('ea.nav'))}"><option value="">${esc(t('ea.overview'))}</option>${folge.map((r) => `<option value="${esc(r)}" ${s.seite === r ? 'selected' : ''}>${esc(rolle(r))}${da.get(r).acik ? ` (${esc(da.get(r).acik)})` : ''}</option>`).join('')}</select>`;
}
const HELFER = { s, rolle, knopf, panel, reihe, leer, takvim, protokoll, guete, outlook, kunden: (id) => (id ? s.kundenNamen.get(id) || '' : '') };

function render() {
  const el = $('#view-ekip'); if (!el) return;
  const fokus = document.activeElement?.closest?.('#view-ekip') ? document.activeElement : null;
  const merk = fokus && (fokus.id ? `#${fokus.id}` : ['auf', 'filter', 'ek', 'seite', 'fach', 'kayit'].filter((k) => fokus.dataset[k]).map((k) => `[data-${k}="${CSS.escape(fokus.dataset[k])}"]${k === 'ek' ? `[data-hedef="${CSS.escape(fokus.dataset.hedef)}"]` : ''}`)[0]);
  if (s.stand === undefined && !s.fehler) { el.innerHTML = `<p class="empty">${esc(t('auth.loading'))}</p>`; return; }
  const v = s.stand?.veri;
  s.schmal = matchMedia('(max-width: 900px)').matches;
  const rolle_ = (v?.roller || []).some((r) => r.rol === s.seite) ? s.seite : '';
  const cursor = fokus?.id === 'eaSuche' ? fokus.selectionStart : null; const rollt = $('.ea-liste', el)?.scrollTop || 0;
  el.innerHTML = `${kopf()}${banner()}${v ? `<div class="ea-raum">${navigation(v)}<div class="ea-seite">${rolle_ ? ajanSeite(HELFER, rolle_)
    : `${kennzahlen(v)}${vorgaenge(v)}<div class="ek-spalten"><div class="ek-stapel">${takvim(v)}</div><div class="ek-stapel">${protokoll()}${guete(v)}${fristen(v)}</div></div>`}</div></div>` : ''}`;
  if ($('.ea-liste', el)) $('.ea-liste', el).scrollTop = rollt;
  if (merk) { const f = $(merk, el); f?.focus({ preventScroll: true }); if (cursor !== null) f?.setSelectionRange(cursor, cursor); }
}

async function laden() {
  const [a, b] = await Promise.all([sb.from('ops_ekip_durum').select('kurulum, nabiz, son_posta, veri').maybeSingle(), sb.from('ops_ekip_komutlar').select('id, komut, hedef, veren, verildi_at, alindi_at, bitti_at, sonuc').order('id', { ascending: false }).limit(12)]);
  const fehler = a.error || b.error;
  // Alter Stand bleibt sichtbar; ob er veraltet ist, sagt das Lebenszeichen.
  s.fehler = fehler ? (['42P01', 'PGRST205'].includes(fehler.code) ? t('ek.b.setup') : t('ek.b.load', { m: fehler.message || '' })) : null;
  if (!fehler) { s.stand = a.data || null; s.komutlar = b.data || []; }
  if (s.seite && s.stand) await kayitlarLaden();
}

const SPALTEN = 'ref, olay, cesit, kaynak, yol, rol, tur, ad, durum, neden, gizli, at, son_tarih, gonderildi_at, cevap_at, benzerlik, baglanti, uyarilar, kunde, adres, baska_alici, ozet, konu, alan';
async function kayitlarLaden() {
  const { data, error } = await sb.from('ops_ekip_kayitlar').select(SPALTEN).order('at', { ascending: false }).limit(800);
  s.kayitFehler = error ? error.message || '?' : null;
  if (error) return;
  s.kayitlar = data || [];
  const v = s.stand.veri; const ids = [...new Set([...s.kayitlar.map((k) => k.kunde), ...(v.sonuc?.kurulum?.liste || []).map((k) => k.kunde), ...(v.sonuc?.musteri?.liste || []).map((k) => k.kunde)].filter((x) => x && !s.kundenNamen.has(x)))];
  if (ids.length) for (const c of (await sb.from('ops_customers').select('id, display_name').in('id', ids)).data || []) s.kundenNamen.set(c.id, c.display_name);
  if (s.seite === 'pazarlama') s.linkedin = (await sb.from('ops_content').select('title, notes, created_at').like('extern_ref', 'icerik:%').order('created_at', { ascending: false }).limit(8)).data || [];
}
/** Texte nur für den geöffneten Eintrag. Danach neu zeichnen, falls er noch offen ist. */
async function textLaden() {
  const ref = s.seite && offenerEintrag(s, s.seite); if (!ref) return;
  const { data } = await sb.from('ops_ekip_kayitlar').select('ref, metin, gonderilen, eksik').eq('ref', ref).maybeSingle();
  s.texte.clear(); if (data) s.texte.set(ref, data);
  render();
}
async function seiteOeffnen(rol) {
  s.seite = rol; s.suche = ''; render();
  if (rol) { await kayitlarLaden(); render(); await textLaden(); }
}

async function befehl(komut, hedef) {
  const k = `${komut}:${hedef}`; if (s.laeuft.has(k)) return;
  s.laeuft.add(k); render();
  try {
    const { data: id, error } = await sb.rpc('ops_ekip_komut_ver', { p_komut: komut, p_hedef: hedef || null });
    if (error) { toast(t('ek.b.load', { m: error.message || '' }), true); return; }
    toast(t('ek.sent'));
    for (let i = 0; i < 15; i += 1) {
      await new Promise((r) => { setTimeout(r, 2000); });
      await laden();
      const e = s.komutlar.find((x) => x.id === id);
      if (e?.bitti_at) { toast(`${t(`ek.cmd.${komut}`)}: ${ergebnis(e)}`, e.sonuc !== 'tamam'); return; }
      render();
    }
    toast(t('ek.late'), true);
  } finally { s.laeuft.delete(k); render(); }
}

function binden(el) {
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const { seite, fach, kayit, zurueck, kunde } = b.dataset;
    if (b.id === 'ekNeu') { await laden(); render(); await textLaden(); return; }
    if (seite !== undefined) { await seiteOeffnen(seite); return; }
    if (fach) { s.fach[s.seite] = fach; s.wahl[s.seite] = null; render(); await textLaden(); return; }
    if (kayit) { s.wahl[s.seite] = kayit; render(); if (s.schmal) $('#eaLese')?.scrollIntoView({ block: 'start' }); await textLaden(); return; }
    if (zurueck) { s.wahl[s.seite] = null; render(); return; }
    if (kunde) { (await import('./customers.js?v=20261224c')).openCustomerById(kunde); return; }
    if (b.dataset.ek === 'unut') { confirmDialog(t('ea.forget'), t('ea.forget.q'), () => { befehl('unut', b.dataset.hedef); }); return; }
    if (b.dataset.filter) { s.filter = b.dataset.filter; render(); return; }
    if (b.dataset.auf) { const id = Number(b.dataset.auf); if (!s.offen.delete(id)) s.offen.add(id); render(); return; }
    if (b.dataset.ek) befehl(b.dataset.ek, b.dataset.hedef);
  });
  el.addEventListener('change', (e) => { if (e.target.id === 'ekRolle') { s.rolle = e.target.value; render(); } if (e.target.id === 'eaSeite') seiteOeffnen(e.target.value); });
  el.addEventListener('input', (e) => { if (e.target.id === 'eaSuche') { s.suche = e.target.value; render(); textLaden(); } });
}

export async function mountEkip() {
  const el = $('#view-ekip');
  if (!s.bereit) {
    s.bereit = true; binden(el); onLangChange(render);
    s.timer = setInterval(async () => {
      if (el.hidden || document.visibilityState !== 'visible' || $('#app').hidden || ['ekRolle', 'eaSeite', 'eaSuche'].includes(document.activeElement?.id) || getSelection()?.toString()) return;
      await laden(); render(); await textLaden();
    }, TAKT);
  }
  render(); await laden(); render(); await textLaden();
}
