// Praxura Cockpit — Praxen: Plan, Grenzen, Einrichtungsstand und Standortverwaltung.
// Datenquelle: GET /api/cockpit/praxen und /praxen/:ownerId (Whitelist, keine Personen/Patienten).
import { $, esc, toast, openModal, myRole } from './app.js?v=20261224c';
import { t, onLangChange, extendDict } from './i18n.js?v=20261224c';
import { cockpitFetch } from './cockpit-api.js?v=20261224c';
import { ladeBoxPraxen, renderBoxPraxen, bindBoxPraxen } from './praxen-box.js?v=20261224c';

const DE = {
  'prx.saasTitle': 'SaaS-Praxen', 'prx.ex.plus': '+1 Mitarbeiter:in', 'prx.ex.plusUnl': 'Erhöht die Grenze um eine Person. Bei „unbegrenzt“ zuerst eine Zahl eintragen.', 'prx.title': 'Praxen', 'prx.subtitle': 'Paket, Nutzung und Einrichtung je Praxis. Detailabrufe werden protokolliert.',
  'prx.search': 'Praxis suchen …', 'prx.all': 'Alle', 'prx.f.fach': 'Fachbereich', 'prx.f.plan': 'Paket', 'prx.f.status': 'Status',
  'prx.col.name': 'Praxis', 'prx.col.fach': 'Fachbereich', 'prx.col.plan': 'Paket', 'prx.col.status': 'Status', 'prx.col.staff': 'Mitarbeitende', 'prx.col.sites': 'Standorte', 'prx.col.trial': 'Test bis',
  'prx.empty': 'Keine Praxis gefunden.', 'prx.truncated': 'Liste abgeschnitten (max. 1000).', 'prx.count': '{n} Praxen',
  'prx.detail.close': 'Schließen', 'prx.detail.loading': 'Lade Praxis …', 'prx.detail.err': 'Praxis konnte nicht geladen werden ({reason}).',
  'prx.sec.paket': 'Paket', 'prx.sec.grenzen': 'Grenzen & Nutzung', 'prx.sec.sites': 'Standorte', 'prx.sec.setup': 'Einrichtungsstand', 'prx.sec.konto': 'Konto',
  'prx.k.plan': 'Paket', 'prx.k.status': 'Status', 'prx.k.trial': 'Test bis', 'prx.k.interval': 'Abrechnung', 'prx.k.period': 'Periode bis', 'prx.k.stripe': 'Stripe-Abo',
  'prx.k.maxStaff': 'Mitarbeitende (Grenze)', 'prx.k.staffUsed': 'Mitarbeitende (aktiv)', 'prx.k.behandler': 'Behandler:innen (aktiv)', 'prx.k.sitesUsed': 'Standorte', 'prx.k.multi': 'Mehrere Standorte erlaubt',
  'prx.k.active': 'Konto aktiv', 'prx.k.created': 'Erstellt', 'prx.k.deletion': 'Löschung geplant', 'prx.k.main': 'Hauptstandort',
  'prx.unlimited': 'unbegrenzt', 'prx.yes': 'Ja', 'prx.no': 'Nein', 'prx.full': 'voll',
  'prx.s.ik_nummer': 'IK-Nummer', 'prx.s.briefkopf_logo': 'Briefkopf/Logo', 'prx.s.stempel': 'Stempel', 'prx.s.bankverbindung': 'Bankverbindung',
  'prx.s.steuernummer_oder_ust': 'Steuernummer/USt-ID', 'prx.s.kim': 'KIM-Adresse', 'prx.s.telematik_id': 'Telematik-ID',
  'prx.s.online_buchung_adresse': 'Online-Buchung: Adresse', 'prx.s.online_buchung_link_aktiv': 'Online-Buchung: Link aktiv', 'prx.s.auto_annahme': 'Auto-Annahme',
  'prx.s.ausfallhonorar': 'Ausfallhonorar', 'prx.s.kiosk_pin': 'Kiosk-PIN', 'prx.s.gps_pruefung': 'GPS-Prüfung', 'prx.s.datev': 'DATEV',
  'prx.s.dta_pro': 'DTA Pro', 'prx.s.avv_angenommen': 'AVV angenommen', 'prx.s.agb_angenommen': 'AGB angenommen',
  'prx.note': 'Bank, Steuer, KIM und Zugangsdaten werden nie als Wert angezeigt, nur ob sie gesetzt sind.',
  'prx.edit': 'Paket ändern', 'prx.edit.title': 'Paket ändern: {name}', 'prx.edit.plan': 'Paket', 'prx.edit.status': 'Status', 'prx.edit.trial': 'Test bis',
  'prx.edit.grund': 'Grund (Pflicht, wird protokolliert, keine Patientendaten)', 'prx.edit.stripe': 'Diese Praxis hat ein Stripe-Abo. Stripe kann die Änderung beim nächsten Ereignis überschreiben. Ich weiß das.',
  'prx.edit.ueber.keine': 'Mit diesem Paket liegt die Praxis in allen Grenzen.', 'prx.edit.ueber.mitarbeiter': 'Mitarbeiter:innen: {genutzt} genutzt, Grenze {grenze}.',
  'prx.edit.ueber.standorte': 'Aktive Standorte: {genutzt}, erlaubt {grenze}.', 'prx.edit.ueber.ok': 'Verstanden: Bestand bleibt, über der Grenze ist keine Neuanlage möglich (wird protokolliert).',
  'prx.edit.ueber.fehler': 'Vorschau nicht verfügbar.',
  'prx.edit.warn': 'Achtung: "canceled" stellt die Praxis auf Nur Lesen (Daten sehen und exportieren, nichts ändern); "past_due" kann den Zugang einschränken.', 'prx.edit.save': 'Speichern',
  'prx.edit.ok': 'Gespeichert: {plan} / {status}', 'prx.edit.err': 'Nicht gespeichert ({reason})', 'prx.edit.badReason': 'Gib einen Grund mit 5 bis 300 Zeichen ein.',
  'prx.ex': 'Ausnahme', 'prx.ex.title': 'Ausnahme: {name}', 'prx.ex.max': 'Mitarbeitergrenze (leer = Plan)', 'prx.ex.unl': 'Mitarbeiter unbegrenzt', 'prx.ex.sites': 'Mehrere Standorte im Tarif erlauben',
  'prx.ex.reset': 'Ausnahme entfernen (zurück zum Plan)', 'prx.ex.active': 'Ausnahme aktiv', 'prx.ex.none': 'keine', 'prx.ex.ok': 'Ausnahme gespeichert', 'prx.ex.removed': 'Ausnahme entfernt',
  'prx.site.add': 'Zusatzstandort anlegen', 'prx.site.addTitle': 'Zusatzstandort für {name} anlegen',
  'prx.site.name': 'Standortname', 'prx.site.reason': 'Grund (Pflicht, keine Patientendaten)',
  'prx.site.confirm': 'Der Standort gehört zur selben Rechtsperson wie die Praxis.',
  'prx.site.archived': 'Archiviert', 'prx.site.archive': 'Archivieren', 'prx.site.restore': 'Reaktivieren',
  'prx.site.archiveTitle': '{name} archivieren', 'prx.site.restoreTitle': '{name} reaktivieren',
  'prx.site.archiveHelp': 'Neue Buchungen werden gesperrt. Bestehende Belege und die Historie bleiben erhalten.',
  'prx.site.restoreHelp': 'Der Standort kann wieder für neue Termine verwendet werden. Den öffentlichen Buchungslink kann die Praxis neu einrichten.',
  'prx.site.addOk': 'Zusatzstandort angelegt.', 'prx.site.archiveOk': 'Standort archiviert.', 'prx.site.restoreOk': 'Standort reaktiviert.',
  'prx.site.working': 'Wird gespeichert …', 'prx.site.badName': 'Gib einen Standortnamen mit 2 bis 120 Zeichen ein.',
  'prx.site.badReason': 'Gib einen Grund mit 5 bis 300 Zeichen ein.',
  'prx.site.err.inactive': 'Die Standortverwaltung ist noch gesperrt.', 'prx.site.err.permission': 'Du hast keine Berechtigung für diese Aktion.',
  'prx.site.err.tenant': 'Die Praxis ist nicht mehr verfügbar.', 'prx.site.err.missing': 'Der Standort ist nicht mehr verfügbar.',
  'prx.site.err.limit': 'Der Tarif erlaubt gerade keinen weiteren aktiven Standort.', 'prx.site.err.main': 'Der Hauptstandort kann nicht archiviert werden.',
  'prx.site.err.future': 'Plane zukünftige Termine um und bearbeite offene Terminanfragen, bevor du den Standort archivierst.',
  'prx.site.err.conflict': 'Die Freigabe wurde bereits mit anderen Angaben verwendet. Prüfe die Standortliste.',
  'prx.site.err.first': 'Die Praxis muss zuerst ihren Hauptstandort in der Einrichtung anlegen.',
  'prx.site.err.invalid': 'Prüfe Standortname, Grund und Bestätigung.',
  'prx.site.err.unknown': 'Das Ergebnis ist noch unklar. Wiederhole die Aktion.',
  'prx.site.err.generic': 'Änderung fehlgeschlagen. Prüfe den Standort und versuche es erneut.',
  'prx.fach.physiotherapie': 'Physiotherapie', 'prx.fach.ergotherapie': 'Ergotherapie', 'prx.fach.logopaedie': 'Logopädie', 'prx.fach.podologie': 'Podologie',
  'prx.fach.interdisziplinaer': 'Interdisziplinär', 'prx.fach.unbekannt': 'Unbekannt',
};
const EN = {
  'prx.saasTitle': 'SaaS practices', 'prx.ex.plus': '+1 staff', 'prx.ex.plusUnl': 'Raises the limit by one person. If unlimited, enter a number first.', 'prx.title': 'Practices', 'prx.subtitle': 'Plan, usage and setup status by practice. Detail views are logged.',
  'prx.search': 'Search practice …', 'prx.all': 'All', 'prx.f.fach': 'Specialty', 'prx.f.plan': 'Plan', 'prx.f.status': 'Status',
  'prx.col.name': 'Practice', 'prx.col.fach': 'Specialty', 'prx.col.plan': 'Plan', 'prx.col.status': 'Status', 'prx.col.staff': 'Staff', 'prx.col.sites': 'Sites', 'prx.col.trial': 'Trial until',
  'prx.empty': 'No practice found.', 'prx.truncated': 'List truncated (max. 1000).', 'prx.count': '{n} practices',
  'prx.detail.close': 'Close', 'prx.detail.loading': 'Loading practice …', 'prx.detail.err': 'Could not load practice ({reason}).',
  'prx.sec.paket': 'Plan', 'prx.sec.grenzen': 'Limits & usage', 'prx.sec.sites': 'Sites', 'prx.sec.setup': 'Setup status', 'prx.sec.konto': 'Account',
  'prx.k.plan': 'Plan', 'prx.k.status': 'Status', 'prx.k.trial': 'Trial until', 'prx.k.interval': 'Billing', 'prx.k.period': 'Period until', 'prx.k.stripe': 'Stripe subscription',
  'prx.k.maxStaff': 'Staff (limit)', 'prx.k.staffUsed': 'Staff (active)', 'prx.k.behandler': 'Practitioners (active)', 'prx.k.sitesUsed': 'Sites', 'prx.k.multi': 'Multiple sites allowed',
  'prx.k.active': 'Account active', 'prx.k.created': 'Created', 'prx.k.deletion': 'Deletion scheduled', 'prx.k.main': 'Main site',
  'prx.unlimited': 'unlimited', 'prx.yes': 'Yes', 'prx.no': 'No', 'prx.full': 'full',
  'prx.note': 'Bank, tax, KIM and credentials are never shown as values, only whether they are set.',
};
Object.assign(EN, {
  'prx.ex': 'Exception', 'prx.ex.title': 'Exception: {name}', 'prx.ex.max': 'Staff limit (empty = plan)', 'prx.ex.unl': 'Unlimited staff', 'prx.ex.sites': 'Allow multiple sites in the plan',
  'prx.ex.reset': 'Remove exception (back to plan)', 'prx.ex.active': 'Exception active', 'prx.ex.none': 'none', 'prx.ex.ok': 'Exception saved', 'prx.ex.removed': 'Exception removed',
  'prx.edit': 'Change plan', 'prx.edit.title': 'Change plan: {name}', 'prx.edit.plan': 'Plan', 'prx.edit.status': 'Status', 'prx.edit.trial': 'Trial until',
  'prx.edit.grund': 'Reason (required, logged, no patient data)', 'prx.edit.stripe': 'This practice has a Stripe subscription. Stripe may overwrite the change on its next event. I understand.',
  'prx.edit.ueber.keine': 'With this plan the practice is within all limits.', 'prx.edit.ueber.mitarbeiter': 'Staff: {genutzt} in use, limit {grenze}.',
  'prx.edit.ueber.standorte': 'Active locations: {genutzt}, allowed {grenze}.', 'prx.edit.ueber.ok': 'Understood: existing data stays, nothing new can be added above the limit (logged).',
  'prx.edit.ueber.fehler': 'Preview unavailable.',
  'prx.edit.warn': 'Note: "canceled" makes the practice read-only (view and export data, no changes); "past_due" can restrict access.', 'prx.edit.save': 'Save',
  'prx.edit.ok': 'Saved: {plan} / {status}', 'prx.edit.err': 'Not saved ({reason})', 'prx.edit.badReason': 'Enter a reason of 5 to 300 characters.',
  'prx.site.add': 'Add a site', 'prx.site.addTitle': 'Add a site for {name}',
  'prx.site.name': 'Site name', 'prx.site.reason': 'Reason (required, no patient data)',
  'prx.site.confirm': 'The site belongs to the same legal entity as the practice.',
  'prx.site.archived': 'Archived', 'prx.site.archive': 'Archive', 'prx.site.restore': 'Reactivate',
  'prx.site.archiveTitle': 'Archive {name}', 'prx.site.restoreTitle': 'Reactivate {name}',
  'prx.site.archiveHelp': 'New bookings will be blocked. Existing records and history remain available.',
  'prx.site.restoreHelp': 'The site can accept new appointments. The practice can set up its public booking link again.',
  'prx.site.addOk': 'Site added.', 'prx.site.archiveOk': 'Site archived.', 'prx.site.restoreOk': 'Site reactivated.',
  'prx.site.working': 'Saving …', 'prx.site.badName': 'Enter a site name of 2 to 120 characters.',
  'prx.site.badReason': 'Enter a reason of 5 to 300 characters.',
  'prx.site.err.inactive': 'Site management is disabled.', 'prx.site.err.permission': 'You do not have permission for this action.',
  'prx.site.err.tenant': 'This practice is no longer available.', 'prx.site.err.missing': 'This site is no longer available.',
  'prx.site.err.limit': 'The plan does not currently allow another active site.', 'prx.site.err.main': 'The main site cannot be archived.',
  'prx.site.err.future': 'Reschedule future appointments and resolve open requests before archiving.',
  'prx.site.err.conflict': 'This approval was already used with different details. Check the site list.',
  'prx.site.err.first': 'The practice must add its main site during setup first.',
  'prx.site.err.invalid': 'Check the site name, reason and confirmation.',
  'prx.site.err.unknown': 'The result is unclear. Retry the action.',
  'prx.site.err.generic': 'The change failed. Check the site and try again.',
});
const TR = {
  ...EN, 'prx.saasTitle': 'SaaS muayenehaneleri', 'prx.ex.plus': '+1 çalışan', 'prx.ex.plusUnl': 'Sınırı bir kişi artırır. Sınırsızsa önce bir sayı gir.', 'prx.title': 'Muayenehaneler',
  'prx.search': 'Muayenehane ara …', 'prx.all': 'Hepsi', 'prx.f.fach': 'Alan', 'prx.f.plan': 'Paket', 'prx.f.status': 'Durum',
  'prx.col.name': 'Muayenehane', 'prx.col.fach': 'Alan', 'prx.col.plan': 'Paket', 'prx.col.status': 'Durum', 'prx.col.staff': 'Çalışan', 'prx.col.sites': 'Şube', 'prx.col.trial': 'Deneme sonu',
  'prx.truncated': 'Liste kısaltıldı (en çok 1000).', 'prx.count': '{n} muayenehane',
  'prx.detail.close': 'Kapat', 'prx.detail.loading': 'Muayenehane yükleniyor …', 'prx.detail.err': 'Muayenehane yüklenemedi ({reason}).',
  'prx.sec.paket': 'Paket', 'prx.sec.grenzen': 'Sınırlar ve kullanım', 'prx.sec.setup': 'Kurulum durumu', 'prx.sec.konto': 'Hesap',
  'prx.k.plan': 'Paket', 'prx.k.status': 'Durum', 'prx.k.trial': 'Deneme sonu', 'prx.k.interval': 'Ödeme sıklığı', 'prx.k.period': 'Dönem sonu', 'prx.k.stripe': 'Stripe aboneliği',
  'prx.k.maxStaff': 'Çalışan (sınır)', 'prx.k.staffUsed': 'Çalışan (etkin)', 'prx.k.behandler': 'Terapist (etkin)', 'prx.k.sitesUsed': 'Şubeler', 'prx.k.multi': 'Birden fazla şube açık',
  'prx.k.active': 'Hesap etkin', 'prx.k.created': 'Açılış', 'prx.k.deletion': 'Silinme tarihi', 'prx.unlimited': 'sınırsız', 'prx.full': 'dolu',
  'prx.note': 'Banka, vergi, KIM ve giriş bilgileri hiç gösterilmez, yalnız girilmiş mi diye yazar.',
  'prx.ex': 'İstisna', 'prx.ex.title': 'İstisna: {name}', 'prx.ex.max': 'Çalışan sınırı (boş = paketteki)', 'prx.ex.unl': 'Sınırsız çalışan',
  'prx.ex.reset': 'İstisnayı kaldır (pakete dön)', 'prx.ex.active': 'İstisna var', 'prx.ex.none': 'yok', 'prx.ex.ok': 'İstisna kaydedildi', 'prx.ex.removed': 'İstisna kaldırıldı',
  'prx.edit': 'Paketi değiştir', 'prx.edit.title': 'Paketi değiştir: {name}', 'prx.edit.plan': 'Paket', 'prx.edit.status': 'Durum', 'prx.edit.trial': 'Deneme sonu',
  'prx.edit.grund': 'Gerekçe (zorunlu, kaydedilir, hasta bilgisi yazma)', 'prx.edit.stripe': 'Bu muayenehanenin Stripe aboneliği var. Stripe sonraki işlemde değişikliği ezebilir. Anladım.',
  'prx.edit.ueber.keine': 'Bu paketle muayenehane bütün sınırların içinde.', 'prx.edit.ueber.mitarbeiter': 'Çalışan: {genutzt} kullanılıyor, sınır {grenze}.',
  'prx.edit.ueber.standorte': 'Etkin şube: {genutzt}, izin verilen {grenze}.', 'prx.edit.ueber.ok': 'Anladım: var olan veri kalır, sınırın üstüne yenisi eklenemez (kaydedilir).', 'prx.edit.ueber.fehler': 'Önizleme alınamadı.',
  'prx.edit.warn': 'Dikkat: „canceled“ muayenehaneyi salt okunur yapar (görür, dışa aktarır, değiştiremez); „past_due“ erişimi kısıtlayabilir.', 'prx.edit.save': 'Kaydet',
  'prx.edit.ok': 'Kaydedildi: {plan} / {status}', 'prx.edit.err': 'Kaydedilmedi ({reason})', 'prx.edit.badReason': '5 ile 300 karakter arasında bir gerekçe gir.',
  'prx.fach.physiotherapie': 'Fizyoterapi', 'prx.fach.ergotherapie': 'Ergoterapi', 'prx.fach.logopaedie': 'Logopedi', 'prx.fach.podologie': 'Podoloji', 'prx.fach.interdisziplinaer': 'Birden fazla alan', 'prx.fach.unbekannt': 'Bilinmiyor',
  'prx.subtitle': 'Muayenehaneye göre paket, kullanım ve kurulum durumu. Ayrıntı görüntülemeleri kaydedilir.',
  'prx.empty': 'Muayenehane bulunamadı.', 'prx.yes': 'Evet', 'prx.no': 'Hayır',
  'prx.sec.sites': 'Şubeler', 'prx.k.main': 'Ana şube', 'prx.ex.sites': 'Pakette birden fazla şubeye izin ver',
  'prx.site.add': 'Ek şube oluştur', 'prx.site.addTitle': '{name} için ek şube oluştur',
  'prx.site.name': 'Şube adı', 'prx.site.reason': 'Gerekçe (zorunlu, hasta bilgisi yazmayın)',
  'prx.site.confirm': 'Şube, muayenehane ile aynı tüzel kişiliğe bağlıdır.',
  'prx.site.archived': 'Arşivlendi', 'prx.site.archive': 'Arşivle', 'prx.site.restore': 'Yeniden etkinleştir',
  'prx.site.archiveTitle': '{name} şubesini arşivle', 'prx.site.restoreTitle': '{name} şubesini yeniden etkinleştir',
  'prx.site.archiveHelp': 'Yeni randevular engellenir. Mevcut belgeler ve geçmiş korunur.',
  'prx.site.restoreHelp': 'Şube yeni randevu alabilir. Muayenehane herkese açık randevu bağlantısını yeniden ayarlayabilir.',
  'prx.site.addOk': 'Ek şube oluşturuldu.', 'prx.site.archiveOk': 'Şube arşivlendi.', 'prx.site.restoreOk': 'Şube yeniden etkinleştirildi.',
  'prx.site.working': 'Kaydediliyor …', 'prx.site.badName': '2 ile 120 karakter arasında bir şube adı girin.',
  'prx.site.badReason': '5 ile 300 karakter arasında bir gerekçe girin.',
  'prx.site.err.inactive': 'Şube yönetimi kapalı.', 'prx.site.err.permission': 'Bu işlem için yetkiniz yok.',
  'prx.site.err.tenant': 'Muayenehaneye artık erişilemiyor.', 'prx.site.err.missing': 'Şubeye artık erişilemiyor.',
  'prx.site.err.limit': 'Paket şu anda yeni bir etkin şubeye izin vermiyor.', 'prx.site.err.main': 'Ana şube arşivlenemez.',
  'prx.site.err.future': 'Arşivlemeden önce gelecek randevuları yeniden planlayın ve açık talepleri sonuçlandırın.',
  'prx.site.err.conflict': 'Bu onay farklı bilgilerle kullanıldı. Şube listesini kontrol edin.',
  'prx.site.err.first': 'Muayenehane önce kurulum sırasında ana şubesini oluşturmalıdır.',
  'prx.site.err.invalid': 'Şube adını, gerekçeyi ve onayı kontrol edin.',
  'prx.site.err.unknown': 'İşlem sonucu belli değil. İşlemi yeniden deneyin.',
  'prx.site.err.generic': 'Değişiklik kaydedilemedi. Şubeyi kontrol edip tekrar deneyin.',
};
extendDict('de', DE); extendDict('en', EN); extendDict('tr', TR);

const STATUS_SEV = { active: 'ok', trial: 'info', past_due: 'warn', pending: 'info', canceled: 'warn', expired: 'warn', deleted: 'critical' };

let state = { res: null, q: '', fach: '', plan: '', status: '', openId: null, detail: null, detailErr: null };
let unsubLang = null;
const offeneStandortAnlagen = new Map();

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('de-DE') : '—');
const jn = (b) => esc(t(b ? 'prx.yes' : 'prx.no'));
const fachName = (f) => t(`prx.fach.${f}`) === `prx.fach.${f}` ? f : t(`prx.fach.${f}`);
const badge = (s) => `<span class="ck-badge sev-${STATUS_SEV[s] || 'info'}">${esc(s || '—')}</span>`;

function filtered(praxen) {
  const q = state.q.trim().toLowerCase();
  return praxen.filter((p) =>
    (!q || String(p.name).toLowerCase().includes(q))
    && (!state.fach || p.fachbereich === state.fach)
    && (!state.plan || p.plan === state.plan)
    && (!state.status || p.plan_status === state.status));
}

function opts(values, current) {
  return `<option value="">${esc(t('prx.all'))}</option>${values.map((v) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(v)}</option>`).join('')}`;
}

function kv(rows) {
  return `<dl class="ck-kv" style="display:grid;grid-template-columns:minmax(160px,auto) 1fr;gap:6px 16px;margin:0">${rows.map(([k, v]) => `<dt class="hint">${esc(k)}</dt><dd style="margin:0">${v}</dd>`).join('')}</dl>`;
}

function kannStandorteVerwalten(praxis) {
  return praxis?.standortverwaltung === true && myRole() === 'founder';
}

function renderStandorte(praxis) {
  const verwalten = kannStandorteVerwalten(praxis);
  const standorte = praxis.standorte || [];
  return `
    <div class="ck-head-actions">
      <h4>${esc(t('prx.sec.sites'))}</h4>
      ${verwalten ? `<button type="button" class="btn" id="prxSiteAdd">${esc(t('prx.site.add'))}</button>` : ''}
    </div>
    ${standorte.length ? `<ul>${standorte.map((standort) => {
      const archiviert = Boolean(standort.archiviert_am);
      const aktion = archiviert ? 'restore' : 'archive';
      return `<li><div class="ck-head-actions">
        <span style="min-width:0;overflow-wrap:anywhere">${esc(standort.name)} · ${esc(fachName(standort.fachbereich))}${standort.hauptstandort ? ` · ${esc(t('prx.k.main'))}` : ''}</span>
        ${archiviert ? `<span class="ck-badge sev-info">${esc(t('prx.site.archived'))}</span>` : ''}
        ${verwalten && standort.id && !standort.hauptstandort
          ? `<button type="button" class="btn btn-ghost" data-prx-standort="${esc(standort.id)}" aria-label="${esc(t(`prx.site.${aktion}Title`, { name: standort.name }))}">${esc(t(`prx.site.${aktion}`))}</button>` : ''}
      </div></li>`;
    }).join('')}</ul>` : '<p class="hint">—</p>'}`;
}

function renderDetail() {
  if (!state.openId) return '';
  if (state.detailErr) return `<section class="ck-panel"><div class="ck-banner ck-banner-warn">${esc(t('prx.detail.err', { reason: state.detailErr }))}</div></section>`;
  const d = state.detail;
  if (!d) return `<section class="ck-panel"><p class="empty">${esc(t('prx.detail.loading'))}</p></section>`;
  const g = d.grenzen || {};
  const setup = Object.entries(d.einrichtung || {}).map(([k, v]) => [t(`prx.s.${k}`), `<span class="ck-badge sev-${v ? 'ok' : 'info'}">${jn(v)}</span>`]);
  return `
    <section class="ck-panel" id="prxDetail">
      <div class="ck-panel-head" style="flex-wrap:wrap">
        <h3 style="min-width:0;overflow-wrap:anywhere">${esc(d.name)} · ${esc(fachName(d.fachbereich))}${d.ort ? ` · ${esc(d.ort)}` : ''}</h3>
        <div class="ck-head-actions">
          ${myRole() === 'founder' ? `<button class="btn" id="prxEx">${esc(t('prx.ex'))}</button><button class="btn" id="prxEdit">${esc(t('prx.edit'))}</button>` : ''}
          <button class="btn btn-ghost" id="prxClose">${esc(t('prx.detail.close'))}</button>
        </div>
      </div>
      <div class="ck-two-col">
        <div>
          <h4>${esc(t('prx.sec.paket'))}</h4>
          ${kv([
            [t('prx.k.plan'), esc(d.paket.plan)], [t('prx.k.status'), badge(d.paket.plan_status)], [t('prx.k.trial'), esc(fmtDate(d.paket.trial_ends_at))],
            [t('prx.k.interval'), esc(d.paket.abrechnung_intervall || '—')], [t('prx.k.period'), esc(fmtDate(d.paket.periode_ende))], [t('prx.k.stripe'), jn(d.paket.stripe_abo)],
          ])}
          <h4>${esc(t('prx.sec.grenzen'))}</h4>
          ${kv([
            [t('prx.k.maxStaff'), g.max_mitarbeiter == null ? esc(t('prx.unlimited')) : esc(g.max_mitarbeiter)],
            [t('prx.k.staffUsed'), `${esc(g.mitarbeiter_genutzt)}${g.mitarbeiter_voll ? ` <span class="ck-badge sev-warn">${esc(t('prx.full'))}</span>` : ''}`],
            [t('prx.ex.active'), g.ausnahme ? `<span class="ck-badge sev-warn">${esc(t('prx.yes'))}</span>` : esc(t('prx.ex.none'))],
            [t('prx.k.behandler'), esc(g.behandler_genutzt)], [t('prx.k.sitesUsed'), esc(g.standorte_genutzt)], [t('prx.k.multi'), jn(g.mehrere_standorte_erlaubt)],
          ])}
          <h4>${esc(t('prx.sec.konto'))}</h4>
          ${kv([[t('prx.k.active'), jn(d.konto.aktiv)], [t('prx.k.created'), esc(fmtDate(d.konto.erstellt_am))], [t('prx.k.deletion'), esc(fmtDate(d.konto.loeschung_geplant))]])}
        </div>
        <div>
          <h4>${esc(t('prx.sec.setup'))}</h4>
          ${kv(setup)}
          <p class="hint">${esc(t('prx.note'))}</p>
          ${renderStandorte(d)}
        </div>
      </div>
    </section>`;
}

function render() {
  const root = $('#view-praxen');
  if (!root || !state.res) return;
  const res = state.res;
  if (!res.ok) {
    const msg = res.reason === 'NOT_CONFIGURED' ? t('common.apiNotConfigured') : t('common.apiOffline', { reason: res.reason || 'offline' });
    root.innerHTML = `<div class="ck-head"><div><h2 class="ck-title">${esc(t('prx.title'))}</h2></div></div><div class="ck-banner ck-banner-info">${esc(msg)}</div>`;
    return;
  }
  const all = res.data?.praxen || [];
  const rows = filtered(all);
  const uniq = (k) => [...new Set(all.map((p) => p[k]).filter(Boolean))].sort();
  root.innerHTML = `
    <div class="ck-head"><div><h2 class="ck-title">${esc(t('prx.title'))}</h2><p class="ck-sub">${esc(t('prx.subtitle'))}</p></div>
      <div class="ck-head-actions"><span class="ck-badge">${esc(t('prx.count', { n: rows.length }))}</span>
        <button class="btn btn-ghost" id="prxRefresh">${esc(t('common.refresh'))}</button></div></div>
    ${res.data?.abgeschnitten ? `<div class="ck-banner ck-banner-warn">${esc(t('prx.truncated'))}</div>` : ''}
    <div class="ck-head-actions" style="margin:12px 0;gap:8px;flex-wrap:wrap">
      <input type="search" id="prxQ" placeholder="${esc(t('prx.search'))}" value="${esc(state.q)}">
      <label>${esc(t('prx.f.fach'))} <select id="prxFach">${opts(uniq('fachbereich'), state.fach)}</select></label>
      <label>${esc(t('prx.f.plan'))} <select id="prxPlan">${opts(uniq('plan'), state.plan)}</select></label>
      <label>${esc(t('prx.f.status'))} <select id="prxStatus">${opts(uniq('plan_status'), state.status)}</select></label>
    </div>
    ${renderBoxPraxen(state.q)}
    <section class="ck-panel"><div class="ck-panel-head"><h3>${esc(t('prx.saasTitle'))}</h3></div><div class="ck-table-wrap" style="overflow:auto"><table class="ck-table"><thead><tr>
      <th>${esc(t('prx.col.name'))}</th><th>${esc(t('prx.col.fach'))}</th><th>${esc(t('prx.col.plan'))}</th><th>${esc(t('prx.col.status'))}</th>
      <th>${esc(t('prx.col.staff'))}</th><th>${esc(t('prx.col.sites'))}</th><th>${esc(t('prx.col.trial'))}</th></tr></thead><tbody>
      ${rows.length ? rows.map((p) => `<tr data-id="${esc(p.id)}" tabindex="0" style="cursor:pointer"${p.id === state.openId ? ' class="is-active"' : ''}>
        <td>${esc(p.name)}${p.aktiv ? '' : ' <span class="ck-badge sev-warn">inaktiv</span>'}</td><td>${esc(fachName(p.fachbereich))}</td><td>${esc(p.plan)}</td><td>${badge(p.plan_status)}</td>
        <td>${esc(p.mitarbeiter)} / ${p.max_mitarbeiter == null ? '∞' : esc(p.max_mitarbeiter)}</td><td>${esc(p.standorte)}</td><td>${esc(fmtDate(p.trial_ends_at))}</td></tr>`).join('')
        : `<tr><td colspan="7" class="empty">${esc(t('prx.empty'))}</td></tr>`}
    </tbody></table></div></section>
    ${renderDetail()}`;

  $('#prxRefresh', root)?.addEventListener('click', () => mountPraxen());
  const bind = (id, key) => $(id, root)?.addEventListener('change', (e) => { state[key] = e.target.value; render(); });
  bind('#prxFach', 'fach'); bind('#prxPlan', 'plan'); bind('#prxStatus', 'status');
  const q = $('#prxQ', root);
  q?.addEventListener('input', (e) => { state.q = e.target.value; const pos = e.target.selectionStart; render(); const n = $('#prxQ'); n?.focus(); n?.setSelectionRange(pos, pos); });
  root.querySelectorAll('tbody tr[data-id]').forEach((tr) => {
    const open = () => openDetail(tr.getAttribute('data-id'));
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  });
  bindBoxPraxen(root, render);
  $('#prxEdit', root)?.addEventListener('click', () => openEdit());
  $('#prxEx', root)?.addEventListener('click', () => openAusnahme());
  $('#prxSiteAdd', root)?.addEventListener('click', () => openStandortAnlage());
  root.querySelectorAll('button[data-prx-standort]').forEach((button) => {
    button.addEventListener('click', () => openStandortStatus(button.dataset.prxStandort));
  });
  $('#prxClose', root)?.addEventListener('click', () => { state.openId = null; state.detail = null; render(); });
}

const STANDORT_FEHLER = {
  STANDORT_OPS_INAKTIV: 'inactive', TENANT_NOT_FOUND: 'tenant', STANDORT_NICHT_GEFUNDEN: 'missing',
  STANDORT_LIMIT: 'limit', STANDORT_HAUPTSTANDORT: 'main', STANDORT_ZUKUNFTSTERMIN: 'future',
  STANDORT_FREIGABE_KONFLIKT: 'conflict', STANDORT_ERSTANLAGE_NOETIG: 'first', STANDORT_UNGUELTIG: 'invalid',
  INVALID_GRUND: 'invalid',
};

function openStandortAktion({ ownerId, pfad, titel, beschriftung, erfolg, felder, grundVorbelegt = '', payload, ergebnis }) {
  let form;
  let schreibt = false;
  const zeigeFehler = (key) => {
    const hinweis = form.querySelector('[data-site-error]');
    hinweis.textContent = t(key);
    hinweis.hidden = false;
    return false;
  };
  openModal({
    title: titel,
    canClose: () => !schreibt,
    bodyHTML: `<form style="display:grid;gap:12px">
      ${felder}
      <label class="fld">${esc(t('prx.site.reason'))}<textarea name="grund" required minlength="5" maxlength="300" rows="3">${esc(grundVorbelegt)}</textarea></label>
      <p class="ck-banner ck-banner-warn" role="alert" data-site-error hidden></p>
      <p class="hint" role="status" data-site-progress hidden>${esc(t('prx.site.working'))}</p>
    </form>`,
    actions: [
      { label: t('common.cancel'), onClick: () => !schreibt },
      { label: beschriftung, kind: 'primary', onClick: async () => {
        if (schreibt || !form?.reportValidity()) return false;
        if (myRole() !== 'founder') return zeigeFehler('prx.site.err.permission');
        const eingabe = new FormData(form);
        const grund = String(eingabe.get('grund')).trim();
        if (grund.length < 5 || grund.length > 300) return zeigeFehler('prx.site.badReason');
        const body = payload(eingabe, grund);
        if (!body) return zeigeFehler('prx.site.badName');
        form.querySelector('[data-site-error]').hidden = true;
        const fortschritt = form.querySelector('[data-site-progress]');
        schreibt = true;
        fortschritt.hidden = false;
        for (const feld of form.elements) feld.disabled = true;
        try {
          const res = await cockpitFetch(`/api/cockpit/praxen/${encodeURIComponent(ownerId)}/standorte${pfad}`, { method: 'POST', body });
          ergebnis?.(res, body);
          if (!res.ok) {
            const code = Object.hasOwn(STANDORT_FEHLER, res.reason) ? STANDORT_FEHLER[res.reason] : null;
            const grundCode = code || (res.status === 401 || res.status === 403 ? 'permission' : res.offline ? 'unknown' : 'generic');
            return zeigeFehler(`prx.site.err.${grundCode}`);
          }
          toast(erfolg);
          await mountPraxen();
          if (state.openId === ownerId) await openDetail(ownerId);
          return true;
        } finally {
          schreibt = false;
          fortschritt.hidden = true;
          for (const feld of form.elements) feld.disabled = false;
        }
      } },
    ],
    onOpen: (body) => {
      form = body.querySelector('form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        $('#modalFoot .btn-primary')?.click();
      });
    },
  });
}

function openStandortAnlage() {
  const praxis = state.detail;
  if (!kannStandorteVerwalten(praxis) || praxis.id !== state.openId) return;
  const ownerId = praxis.id;
  const offen = offeneStandortAnlagen.get(ownerId);
  const freigabeId = offen?.freigabe_id || crypto.randomUUID();
  openStandortAktion({
    ownerId,
    pfad: '',
    titel: t('prx.site.addTitle', { name: praxis.name }),
    beschriftung: t('prx.site.add'),
    erfolg: t('prx.site.addOk'),
    felder: `<label class="fld">${esc(t('prx.site.name'))}<input name="name" required minlength="2" maxlength="120" value="${esc(offen?.name || '')}"></label>
      <label><input type="checkbox" name="rechtsperson" required${offen ? ' checked' : ''}> ${esc(t('prx.site.confirm'))}</label>`,
    grundVorbelegt: offen?.grund,
    payload: (eingabe, grund) => {
      const name = String(eingabe.get('name')).trim();
      if (name.length < 2 || name.length > 120) return null;
      return { freigabe_id: freigabeId, name, grund, rechtsperson_bestaetigt: eingabe.has('rechtsperson') };
    },
    ergebnis: (res, body) => {
      if (!res.ok && res.offline) offeneStandortAnlagen.set(ownerId, body);
      else offeneStandortAnlagen.delete(ownerId);
    },
  });
}

function openStandortStatus(standortId) {
  const praxis = state.detail;
  if (!kannStandorteVerwalten(praxis) || praxis.id !== state.openId) return;
  const standort = praxis.standorte?.find((eintrag) => eintrag.id === standortId);
  if (!standort || standort.hauptstandort) return;
  const archivieren = !standort.archiviert_am;
  const aktion = archivieren ? 'archive' : 'restore';
  openStandortAktion({
    ownerId: praxis.id,
    pfad: `/${encodeURIComponent(standort.id)}/status`,
    titel: `${t(`prx.site.${aktion}Title`, { name: standort.name })} · ${praxis.name}`,
    beschriftung: t(`prx.site.${aktion}`),
    erfolg: t(`prx.site.${aktion}Ok`),
    felder: `<p class="hint">${esc(t(`prx.site.${aktion}Help`))}</p>`,
    payload: (_eingabe, grund) => ({ archivieren, grund }),
  });
}

const PLAENE = ['starter', 'professional', 'klinik', 'enterprise'];
const STATI = ['trial', 'active', 'past_due', 'canceled'];
const sel = (id, vals, cur) => `<select id="${id}">${vals.map((v) => `<option value="${v}"${v === cur ? ' selected' : ''}>${v}</option>`).join('')}</select>`;

function openEdit() {
  const d = state.detail;
  if (!d || myRole() !== 'founder') return;
  const plan = d.paket.plan;
  const status = STATI.includes(d.paket.plan_status) ? d.paket.plan_status : 'trial';
  const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  openModal({
    title: t('prx.edit.title', { name: d.name }),
    bodyHTML: `<div style="display:grid;gap:10px">
      <label>${esc(t('prx.edit.plan'))} ${sel('prxEPlan', PLAENE, plan)}</label>
      <label>${esc(t('prx.edit.status'))} ${sel('prxEStatus', STATI, status)}</label>
      <label id="prxETrialWrap">${esc(t('prx.edit.trial'))} <input type="date" id="prxETrial" min="${inDays(0)}" max="${inDays(90)}" value="${inDays(14)}"></label>
      <label>${esc(t('prx.edit.grund'))} <textarea id="prxEGrund" rows="3" maxlength="300"></textarea></label>
      ${d.paket.stripe_abo ? `<label><input type="checkbox" id="prxEStripe"> ${esc(t('prx.edit.stripe'))}</label>` : ''}
      <p class="hint" id="prxEVorschau" aria-live="polite"></p>
      <label id="prxEUeberWrap" hidden><input type="checkbox" id="prxEUeber"> ${esc(t('prx.edit.ueber.ok'))}</label>
      <p class="hint">${esc(t('prx.edit.warn'))}</p></div>`,
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      { label: t('prx.edit.save'), kind: 'primary', onClick: async () => {
        // Grund vorab prüfen: sonst geht ein Request raus, den der Server mit 400 INVALID_GRUND ablehnt (Konsolenmeldung 09.12.2026).
        const grundText = $('#prxEGrund').value.trim();
        if (grundText.length < 5 || grundText.length > 300) { toast(t('prx.edit.badReason'), true); return false; }
        const status = $('#prxEStatus').value;
        const body = {
          plan: $('#prxEPlan').value, plan_status: status, grund: $('#prxEGrund').value.trim(),
          ...(status === 'trial' ? { trial_ends_at: $('#prxETrial').value } : {}),
          ...(d.paket.stripe_abo ? { stripe_bestaetigt: $('#prxEStripe')?.checked === true } : {}),
          ueberschreitung_bestaetigt: $('#prxEUeber')?.checked === true,
        };
        const res = await cockpitFetch(`/api/cockpit/praxen/${encodeURIComponent(state.openId)}/plan`, { method: 'POST', body });
        if (!res.ok) { toast(t('prx.edit.err', { reason: res.data?.hinweis || res.reason || 'error' }), true); return false; }
        toast(t('prx.edit.ok', { plan: res.data.nach.plan, status: res.data.nach.plan_status }));
        await mountPraxen();
        await openDetail(state.openId);
        return true;
      } },
    ],
    onOpen: (body) => {
      const wrap = body.querySelector('#prxETrialWrap');
      const st = body.querySelector('#prxEStatus');
      const upd = () => { wrap.hidden = st.value !== 'trial'; };
      st.addEventListener('change', upd); upd();
      // Downgrade-Vorschau (A5): zeigt, was über der Grenze läge; Bestätigung nur dann nötig.
      const planSel = body.querySelector('#prxEPlan');
      const vorschauEl = body.querySelector('#prxEVorschau');
      const ueberWrap = body.querySelector('#prxEUeberWrap');
      let lauf = 0;
      const vorschau = async () => {
        const nr = ++lauf;
        const r = await cockpitFetch(`/api/cockpit/praxen/${encodeURIComponent(d.id)}/plan-vorschau`, { query: { plan: planSel.value, plan_status: st.value } });
        if (nr !== lauf) return;
        if (!r.ok) { vorschauEl.textContent = t('prx.edit.ueber.fehler'); ueberWrap.hidden = true; return; }
        const punkte = Array.isArray(r.data?.punkte) ? r.data.punkte : [];
        vorschauEl.textContent = punkte.length
          ? punkte.map((p) => t(`prx.edit.ueber.${p.art === 'standorte' ? 'standorte' : 'mitarbeiter'}`, { genutzt: p.genutzt, grenze: p.grenze })).join(' ')
          : t('prx.edit.ueber.keine');
        ueberWrap.hidden = punkte.length === 0;
        if (!punkte.length) body.querySelector('#prxEUeber').checked = false;
      };
      planSel.addEventListener('change', vorschau);
      st.addEventListener('change', vorschau);
      vorschau();
    },
  });
}

function openAusnahme() {
  const d = state.detail;
  if (!d || myRole() !== 'founder') return;
  const a = d.ausnahme || {};
  openModal({
    title: t('prx.ex.title', { name: d.name }),
    bodyHTML: `<div style="display:grid;gap:10px">
      <div><label for="prxXMax">${esc(t('prx.ex.max'))}</label>
        <div style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="number" id="prxXMax" min="0" max="1000" value="${a.max_mitarbeiter ?? ''}">
        <button type="button" class="btn" id="prxXPlus" title="${esc(t('prx.ex.plusUnl'))}">${esc(t('prx.ex.plus'))}</button></div></div>
      <label><input type="checkbox" id="prxXUnl"${a.mitarbeiter_unbegrenzt ? ' checked' : ''}> ${esc(t('prx.ex.unl'))}</label>
      <label><input type="checkbox" id="prxXSites"${a.mehrere_standorte ? ' checked' : ''}> ${esc(t('prx.ex.sites'))}</label>
      <label>${esc(t('prx.edit.grund'))} <textarea id="prxXGrund" rows="3" maxlength="300"></textarea></label>
      ${d.ausnahme ? `<label><input type="checkbox" id="prxXReset"> ${esc(t('prx.ex.reset'))}</label>` : ''}</div>`,
    onOpen: (body) => {
      // +1 ausgehend von der Zahl im Feld, sonst von der heute geltenden Grenze — mindestens von der Nutzung,
      // damit wirklich eine Person mehr dazukommen kann. Unbegrenzt und Feld leer: Knopf gesperrt, sonst würde
      // aus „unbegrenzt“ still eine Grenze von 1.
      const feld = $('#prxXMax', body);
      const plus = $('#prxXPlus', body);
      const grenze = Number.isFinite(d.grenzen?.max_mitarbeiter) ? d.grenzen.max_mitarbeiter : null;
      const genutzt = Number.isFinite(d.grenzen?.mitarbeiter_genutzt) ? d.grenzen.mitarbeiter_genutzt : 0;
      const sperren = () => { plus.disabled = grenze == null && feld.value.trim() === ''; };
      sperren();
      feld.addEventListener('input', sperren);
      plus.addEventListener('click', () => {
        const jetzt = Number.parseInt(feld.value, 10);
        if (!Number.isFinite(jetzt) && grenze == null) return;
        const basis = Number.isFinite(jetzt) ? jetzt : Math.max(grenze, genutzt);
        feld.value = String(Math.min(1000, basis + 1));
        $('#prxXUnl', body).checked = false;
      });
    },
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      { label: t('prx.edit.save'), kind: 'primary', onClick: async () => {
        const grundText = $('#prxXGrund').value.trim();
        if (grundText.length < 5 || grundText.length > 300) { toast(t('prx.edit.badReason'), true); return false; }
        const reset = $('#prxXReset')?.checked === true;
        const maxRaw = $('#prxXMax').value.trim();
        const body = reset
          ? { zuruecksetzen: true, grund: $('#prxXGrund').value.trim() }
          : { max_mitarbeiter: maxRaw === '' ? null : Number(maxRaw), mitarbeiter_unbegrenzt: $('#prxXUnl').checked, mehrere_standorte: $('#prxXSites').checked, grund: $('#prxXGrund').value.trim() };
        const res = await cockpitFetch(`/api/cockpit/praxen/${encodeURIComponent(state.openId)}/ausnahme`, { method: 'PUT', body });
        if (!res.ok) { toast(t('prx.edit.err', { reason: res.reason || 'error' }), true); return false; }
        toast(t(reset ? 'prx.ex.removed' : 'prx.ex.ok'));
        await mountPraxen();
        await openDetail(state.openId);
        return true;
      } },
    ],
  });
}

async function openDetail(id) {
  state.openId = id; state.detail = null; state.detailErr = null; render();
  const res = await cockpitFetch(`/api/cockpit/praxen/${encodeURIComponent(id)}`);
  if (state.openId !== id) return;
  if (res.ok) state.detail = res.data; else state.detailErr = res.reason || 'error';
  render();
  $('#prxDetail')?.scrollIntoView?.({ block: 'nearest' });
}

export async function mountPraxen() {
  if (!unsubLang) {
    unsubLang = onLangChange(() => { const el = $('#view-praxen'); if (el && !el.hidden) render(); });
  }
  const root = $('#view-praxen');
  if (root && !state.res) root.innerHTML = `<p class="empty">${esc(t('auth.loading'))}</p>`;
  const [res] = await Promise.all([cockpitFetch('/api/cockpit/praxen'), ladeBoxPraxen()]);
  state.res = res;
  render();
}
