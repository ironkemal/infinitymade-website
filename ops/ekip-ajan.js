// Praxura Cockpit — KI-Ekip: eigene Seite je Rolle (Postfach mit Lesebereich, Kennzahlen, Ergebnisse der Rolle).
// Liest ops_ekip_kayitlar: eine KOPIE für founder. Beleg ist immer Outlook. Text eingehender E-Mails kommt hier nie an.
// Alles Fremde läuft durch esc(); Adressen im Text werden nicht zu Links.
import { esc, fmtDate, fmtDateTime } from './app.js?v=20261224a';
import { t, extendDict } from './i18n.js?v=20261224a';

extendDict('de', {
  'ea.overview': 'Überblick', 'ea.nav': 'Rolle wählen', 'ea.search': 'Kunde, Adresse oder Betreff suchen', 'ea.back': 'Zur Liste', 'ea.pick': 'Links einen Eintrag wählen.', 'ea.none': 'Hier ist noch nichts.', 'ea.nohit': 'Nichts gefunden.', 'ea.err': 'Einträge konnten nicht geladen werden: {m}', 'ea.off': 'Texte und Empfänger sind noch abgeschaltet. Eingeschaltet wird das auf dem Server (KURULUM.md, „Ops paneli“).',
  'ea.t.gelen': 'Eingang', 'ea.t.bekleyen': 'Entwurf wartet', 'ea.t.giden': 'Gesendet', 'ea.t.cevapsiz': 'Ohne Antwort', 'ea.t.kullanilmayan': 'Nicht verwendet', 'ea.t.rapor': 'Berichte', 'ea.t.gorusme': 'Gespräche', 'ea.t.fatura': 'Belege', 'ea.t.hatirlatma': 'Erinnerung wartet',
  'ea.st.kondu': 'Entwurf wartet', 'ea.st.gonderildi': 'gesendet', 'ea.st.silindi': 'Entwurf gelöscht', 'ea.st.kendisi_yazdi': 'selbst geantwortet',
  'ea.to': 'An', 'ea.from': 'Von', 'ea.unknown': 'kein Kunde in Ops', 'ea.match': 'Zuordnung nur über die Adresse, Absender nicht geprüft', 'ea.other': 'Tatsächlich gesendet an', 'ea.created': 'Erstellt', 'ea.received': 'Eingang', 'ea.sent': 'Gesendet', 'ea.reply': 'Antwort erhalten', 'ea.noreply': 'noch keine Antwort', 'ea.warn': 'Vor dem Senden prüfen', 'ea.missing': 'Fehlt noch', 'ea.followup': 'Nachfass-Mail', 'ea.due': 'Frist',
  'ea.asked': 'Anliegen (Kurzfassung der KI, Angabe des Absenders)', 'ea.draft': 'Entwurf der KI', 'ea.final': 'So hast du es gesendet', 'ea.same': 'Unverändert gesendet.', 'ea.diff': 'Deine Änderungen: durchgestrichen = entfernt, unterstrichen = ergänzt', 'ea.nofinal': 'Die gesendete Fassung ließ sich nicht sicher vom Zitat trennen. Bitte in Outlook ansehen.', 'ea.gone': 'Text nicht mehr vorhanden (Löschfrist).', 'ea.hidden': 'Inhalt wird hier absichtlich nicht gezeigt: Patientendaten möglich, gesperrte Art, Bewerbung oder vergessene Person. Bitte in Outlook lesen.', 'ea.copy': 'Kopie zur Ansicht. Verbindlich ist Outlook.', 'ea.showreply': 'Antwort ansehen', 'ea.text': 'Text',
  'ea.forget': 'Person vergessen', 'ea.forget.q': 'Löscht alle Texte und die Adresse dieser Person beim Assistenten und hier. Schreibt sie wieder, wird keine KI mehr benutzt. Nicht umkehrbar. E-Mails in Outlook und der Kundeneintrag in Ops bleiben und müssen von Hand geprüft werden.',
  'ea.f.satici': 'Anbieter', 'ea.f.no': 'Rechnungsnummer', 'ea.f.tarih': 'Datum', 'ea.f.brut': 'Brutto', 'ea.f.kdv': 'USt',
  'ea.k.open': 'Wartet auf dich', 'ea.k.in7': 'Eingang, 7 Tage', 'ea.k.auto': 'Ohne dich erledigt', 'ea.k.quar': 'Quarantäne offen', 'ea.k.wait': 'Entwürfe warten', 'ea.k.sent30': 'Gesendet, 30 Tage', 'ea.k.same': 'Unverändert gesendet', 'ea.k.reply': 'Antwort erhalten', 'ea.k.next': 'Kommende Gespräche', 'ea.k.bug': 'Störungen offen', 'ea.k.posts': 'Blogartikel online', 'ea.k.lastpost': 'Letzter neuer Artikel', 'ea.k.read30': 'Belege gelesen, 30 Tage', 'ea.k.manual': 'Von Hand eintragen', 'ea.k.setup': 'In Einrichtung', 'ea.k.attention': 'Brauchen Aufmerksamkeit', 'ea.k.fine': 'Unauffällig', 'ea.k.breach': 'Grenzverletzungen', 'ea.k.thrown': 'Nicht verwendet', 'ea.k.parts': 'Gestörte Teile', 'ea.k.issues': 'Probleme heute früh', 'ea.k.day': 'KI-Kosten heute', 'ea.k.month': 'KI-Kosten im Monat', 'ea.k.in30': 'In 30 Tagen fällig', 'ea.k.over': 'Überschritten', 'ea.k.all': 'Eingetragen', 'ea.k.req': 'Offene Anfragen', 'ea.k.forgot': 'Vergessene Personen', 'ea.k.wiped': 'Texte zuletzt gelöscht', 'ea.k.cost': 'Kosten der Rolle, Monat', 'ea.k.of': '{a} von {b}',
  'ea.p.setup': 'Kunden in Einrichtung', 'ea.p.setup.next': 'Als Nächstes: {x}', 'ea.p.setup.missing': 'Fehlt vom Kunden: {x}', 'ea.p.setup.days': 'seit {n} Tagen', 'ea.p.signs': 'Kunden mit Hinweisen', 'ea.p.audit': 'Prüfung der Grenzen', 'ea.p.audit.none': 'Noch nicht geprüft.', 'ea.p.parts': 'Teile des Assistenten', 'ea.p.ok': 'läuft', 'ea.p.issues': 'Probleme der letzten Prüfung', 'ea.p.issues.none': 'Keine Probleme gefunden.', 'ea.p.costs': 'KI-Kosten je Rolle, dieser Monat', 'ea.p.calls': '{n} Anfragen', 'ea.p.sum': 'Morgenberichte', 'ea.p.linkedin': 'LinkedIn-Entwürfe', 'ea.p.news': 'Neue Blogartikel', 'ea.p.left': 'noch {n} Tage', 'ea.p.late': '{n} Tage überschritten', 'ea.p.reminded': 'zuletzt erinnert {d}', 'ea.p.asof': 'Stand {t}',
  'ea.d.mail': 'Sortiert jede eingehende E-Mail und gibt sie an die passende Rolle. Hier siehst du alles, was rein- und rausgeht.', 'ea.d.satis': 'Antwortet Interessenten und fasst nach fünf Werktagen genau einmal nach. Schreibt nie jemanden an, der uns nicht geschrieben hat.', 'ea.d.randevu': 'Schlägt freie Zeiten vor und bereitet jedes Gespräch einen Tag vorher vor. Bestätigt keinen Termin selbst.', 'ea.d.destek': 'Schreibt den ersten Antwortvorschlag und zieht Störungen vor. Hat keinen Zugriff auf Kundensysteme.', 'ea.d.partner': 'Antwortet Firmen und Kooperationen. Post von Kassen und Behörden beantwortest du selbst.', 'ea.d.pazarlama': 'Macht den Monatsplan, entwirft LinkedIn-Beiträge und achtet auf den Blog. Veröffentlicht nichts.', 'ea.d.muhasebe': 'Liest Eingangsrechnungen, bereitet Rechnungen vor und erinnert einmal an offene Beträge. Sieht kein Bankkonto.', 'ea.d.kurulum': 'Verfolgt die Schritte neuer Kunden und erinnert an fehlende Unterlagen.', 'ea.d.musteri-sagligi': 'Zeigt montags, welcher Kunde Aufmerksamkeit braucht und warum. Misst keine Nutzung.', 'ea.d.denetci': 'Prüft, ob die anderen ihre Grenzen einhalten, und wertet deine Korrekturen aus.', 'ea.d.sistem': 'Prüft Website, App, Server und Kosten.', 'ea.d.sure-evrak': 'Erinnert an Fristen: 60, 30, 14, 7 und 1 Tag vorher.', 'ea.d.veri-koruma': 'Setzt Fristen für Datenschutz-Anfragen und löscht alte Texte.', 'ea.d.sef': 'Schickt dir morgens den Überblick und die Karten in Telegram.',
});
extendDict('tr', {
  'ea.overview': 'Genel bakış', 'ea.nav': 'Ajan seç', 'ea.search': 'Müşteri, adres ya da konu ara', 'ea.back': 'Listeye dön', 'ea.pick': 'Soldan bir kayıt seç.', 'ea.none': 'Burada henüz bir şey yok.', 'ea.nohit': 'Bulunamadı.', 'ea.err': 'Kayıtlar okunamadı: {m}', 'ea.off': 'Metinler ve alıcılar henüz kapalı. Sunucuda açılır (KURULUM.md, "Ops paneli").',
  'ea.t.gelen': 'Gelen', 'ea.t.bekleyen': 'Taslak bekliyor', 'ea.t.giden': 'Giden', 'ea.t.cevapsiz': 'Cevap gelmeyen', 'ea.t.kullanilmayan': 'Kullanılmayan', 'ea.t.rapor': 'Raporlar', 'ea.t.gorusme': 'Görüşmeler', 'ea.t.fatura': 'Faturalar', 'ea.t.hatirlatma': 'Hatırlatma bekliyor',
  'ea.st.kondu': 'taslak bekliyor', 'ea.st.gonderildi': 'gönderildi', 'ea.st.silindi': 'taslak silindi', 'ea.st.kendisi_yazdi': 'kendin yazdın',
  'ea.to': 'Kime', 'ea.from': 'Kimden', 'ea.unknown': 'Ops\'ta müşteri kaydı yok', 'ea.match': 'yalnız adres eşleşti, gönderenin kimliği doğrulanmadı', 'ea.other': 'Gerçekte gönderilen', 'ea.created': 'Yazıldı', 'ea.received': 'Geldi', 'ea.sent': 'Gönderildi', 'ea.reply': 'Cevap geldi', 'ea.noreply': 'henüz cevap yok', 'ea.warn': 'Göndermeden önce bak', 'ea.missing': 'Eksik bilgi', 'ea.followup': 'Takip maili', 'ea.due': 'Son tarih',
  'ea.asked': 'Ne istemiş (yapay zekânın özeti, gönderenin iddiası)', 'ea.draft': 'Yapay zekânın taslağı', 'ea.final': 'Senin gönderdiğin hâl', 'ea.same': 'Hiç değiştirmeden gönderdin.', 'ea.diff': 'Değişikliklerin: üstü çizili = sildiğin, altı çizili = eklediğin', 'ea.nofinal': 'Gönderdiğin metin, alıntıdan kesin ayrılamadı. Outlook\'tan bak.', 'ea.gone': 'Metin artık yok (silme süresi doldu).', 'ea.hidden': 'Bu işin içeriği bilerek gösterilmez: hasta bilgisi olabilir, yasak konu, iş başvurusu ya da unutulan kişi. Outlook\'tan oku.', 'ea.copy': 'Bu bir kopyadır, asıl kayıt Outlook\'tadır.', 'ea.showreply': 'Cevabı gör', 'ea.text': 'Metin',
  'ea.forget': 'Bu kişiyi unut', 'ea.forget.q': 'Bu kişinin bütün metinleri ve adresi ekipten ve bu ekrandan silinir. Yeniden yazarsa yapay zekâ kullanılmaz. Geri alınamaz. Outlook\'taki mailler ve Ops\'taki müşteri kaydı durur; onlara elle bakman gerekir.',
  'ea.f.satici': 'Satıcı', 'ea.f.no': 'Fatura no', 'ea.f.tarih': 'Tarih', 'ea.f.brut': 'Toplam', 'ea.f.kdv': 'KDV',
  'ea.k.open': 'Seni bekleyen', 'ea.k.in7': 'Gelen, 7 gün', 'ea.k.auto': 'Sensiz biten', 'ea.k.quar': 'Karantinada', 'ea.k.wait': 'Bekleyen taslak', 'ea.k.sent30': 'Giden, 30 gün', 'ea.k.same': 'Aynen gönderilen', 'ea.k.reply': 'Cevap gelen', 'ea.k.next': 'Yaklaşan görüşme', 'ea.k.bug': 'Açık arıza', 'ea.k.posts': 'Yayındaki blog yazısı', 'ea.k.lastpost': 'Son yeni yazı', 'ea.k.read30': 'Okunan fatura, 30 gün', 'ea.k.manual': 'Elle girilecek', 'ea.k.setup': 'Kurulumdaki müşteri', 'ea.k.attention': 'Dikkat isteyen', 'ea.k.fine': 'Sorunsuz', 'ea.k.breach': 'Sınır ihlali', 'ea.k.thrown': 'Kullanılmayan', 'ea.k.parts': 'Arızalı parça', 'ea.k.issues': 'Bu sabahki sorun', 'ea.k.day': 'Bugünkü YZ masrafı', 'ea.k.month': 'Bu ayki YZ masrafı', 'ea.k.in30': '30 gün içinde', 'ea.k.over': 'Süresi geçen', 'ea.k.all': 'Kayıtlı süre', 'ea.k.req': 'Açık talep', 'ea.k.forgot': 'Unutulan kişi', 'ea.k.wiped': 'Son silinen metin', 'ea.k.cost': 'Bu rolün masrafı, bu ay', 'ea.k.of': '{a} / {b}',
  'ea.p.setup': 'Kurulumdaki müşteriler', 'ea.p.setup.next': 'Sırada: {x}', 'ea.p.setup.missing': 'Müşteriden eksik: {x}', 'ea.p.setup.days': '{n} gündür', 'ea.p.signs': 'Dikkat isteyen müşteriler', 'ea.p.audit': 'Sınır denetimi', 'ea.p.audit.none': 'Henüz denetim yapılmadı.', 'ea.p.parts': 'Ekibin parçaları', 'ea.p.ok': 'çalışıyor', 'ea.p.issues': 'Son denetimdeki sorunlar', 'ea.p.issues.none': 'Sorun bulunmadı.', 'ea.p.costs': 'Rol başına YZ masrafı, bu ay', 'ea.p.calls': '{n} istek', 'ea.p.sum': 'Sabah özetleri', 'ea.p.linkedin': 'LinkedIn taslakları', 'ea.p.news': 'Yeni blog yazıları', 'ea.p.left': '{n} gün kaldı', 'ea.p.late': '{n} gün geçti', 'ea.p.reminded': 'son hatırlatma {d}', 'ea.p.asof': '{t} itibarıyla',
  'ea.d.mail': 'Gelen her maili ayırır, doğru role verir. Giren çıkan her şeyi burada görürsün.', 'ea.d.satis': 'İlgilenenlere cevap yazar, beş iş günü cevap gelmezse bir kez hatırlatır. Bize yazmamış kimseye yazmaz.', 'ea.d.randevu': 'Boş saat önerir, her görüşmeyi bir gün önceden hazırlar. Randevuyu kendisi kesinleştirmez.', 'ea.d.destek': 'İlk cevap önerisini yazar, arızayı öne alır. Müşterinin sistemine erişimi yoktur.', 'ea.d.partner': 'Firmalara ve iş birliği isteklerine cevap yazar. Kasse ve kurum maillerini sen cevaplarsın.', 'ea.d.pazarlama': 'Ayın planını yapar, LinkedIn taslağı yazar, blogu izler. Hiçbir şeyi yayınlamaz.', 'ea.d.muhasebe': 'Gelen faturayı okur, kesilecek faturaları hazırlar, ödenmeyeni bir kez hatırlatır. Banka hesabını görmez.', 'ea.d.kurulum': 'Yeni müşterinin adımlarını izler, eksik belgeyi hatırlatır.', 'ea.d.musteri-sagligi': 'Her pazartesi hangi müşterinin neden ilgi istediğini gösterir. Kullanım ölçmez.', 'ea.d.denetci': 'Ötekiler sınırda kaldı mı diye bakar, düzeltmelerinden ders çıkarır.', 'ea.d.sistem': 'Siteyi, uygulamayı, sunucuyu ve masrafı denetler.', 'ea.d.sure-evrak': 'Süreleri 60, 30, 14, 7 ve 1 gün kala hatırlatır.', 'ea.d.veri-koruma': 'Veri taleplerine süre koyar, eski metinleri siler.', 'ea.d.sef': 'Sabah özetini ve iş kartlarını Telegram\'a gönderir.',
});
extendDict('en', {
  'ea.overview': 'Overview', 'ea.nav': 'Choose a role', 'ea.search': 'Search customer, address or subject', 'ea.back': 'Back to list', 'ea.pick': 'Pick an entry on the left.', 'ea.none': 'Nothing here yet.', 'ea.nohit': 'Nothing found.', 'ea.err': 'Could not load entries: {m}', 'ea.off': 'Texts and recipients are still switched off. They are switched on at the server (KURULUM.md, “Ops paneli”).',
  'ea.t.gelen': 'Received', 'ea.t.bekleyen': 'Draft waiting', 'ea.t.giden': 'Sent', 'ea.t.cevapsiz': 'No reply yet', 'ea.t.kullanilmayan': 'Not used', 'ea.t.rapor': 'Reports', 'ea.t.gorusme': 'Calls', 'ea.t.fatura': 'Invoices', 'ea.t.hatirlatma': 'Reminder waiting',
  'ea.st.kondu': 'draft waiting', 'ea.st.gonderildi': 'sent', 'ea.st.silindi': 'draft deleted', 'ea.st.kendisi_yazdi': 'you replied yourself',
  'ea.to': 'To', 'ea.from': 'From', 'ea.unknown': 'no customer in Ops', 'ea.match': 'matched by address only, sender not verified', 'ea.other': 'Actually sent to', 'ea.created': 'Written', 'ea.received': 'Received', 'ea.sent': 'Sent', 'ea.reply': 'Reply received', 'ea.noreply': 'no reply yet', 'ea.warn': 'Check before sending', 'ea.missing': 'Still missing', 'ea.followup': 'Follow-up email', 'ea.due': 'Due',
  'ea.asked': 'Request (AI summary, as claimed by the sender)', 'ea.draft': 'AI draft', 'ea.final': 'What you sent', 'ea.same': 'Sent unchanged.', 'ea.diff': 'Your changes: struck through = removed, underlined = added', 'ea.nofinal': 'The sent text could not be separated safely from the quote. Please check Outlook.', 'ea.gone': 'Text no longer available (retention period over).', 'ea.hidden': 'Content is hidden on purpose: possible patient data, restricted topic, job application or forgotten person. Please read it in Outlook.', 'ea.copy': 'This is a copy. Outlook is the record.', 'ea.showreply': 'Show reply', 'ea.text': 'Text',
  'ea.forget': 'Forget this person', 'ea.forget.q': 'Deletes all texts and the address of this person from the assistant and from here. If they write again, no AI is used. Cannot be undone. Emails in Outlook and the customer record in Ops stay and need a manual check.',
  'ea.f.satici': 'Vendor', 'ea.f.no': 'Invoice number', 'ea.f.tarih': 'Date', 'ea.f.brut': 'Gross', 'ea.f.kdv': 'VAT',
  'ea.k.open': 'Waiting for you', 'ea.k.in7': 'Received, 7 days', 'ea.k.auto': 'Finished without you', 'ea.k.quar': 'In quarantine', 'ea.k.wait': 'Drafts waiting', 'ea.k.sent30': 'Sent, 30 days', 'ea.k.same': 'Sent unchanged', 'ea.k.reply': 'Reply received', 'ea.k.next': 'Upcoming calls', 'ea.k.bug': 'Open faults', 'ea.k.posts': 'Blog posts online', 'ea.k.lastpost': 'Last new post', 'ea.k.read30': 'Invoices read, 30 days', 'ea.k.manual': 'Enter by hand', 'ea.k.setup': 'Customers onboarding', 'ea.k.attention': 'Need attention', 'ea.k.fine': 'All good', 'ea.k.breach': 'Limits broken', 'ea.k.thrown': 'Not used', 'ea.k.parts': 'Failing parts', 'ea.k.issues': 'Issues this morning', 'ea.k.day': 'AI cost today', 'ea.k.month': 'AI cost this month', 'ea.k.in30': 'Due in 30 days', 'ea.k.over': 'Overdue', 'ea.k.all': 'Recorded', 'ea.k.req': 'Open requests', 'ea.k.forgot': 'Forgotten people', 'ea.k.wiped': 'Texts last deleted', 'ea.k.cost': 'Cost of this role, month', 'ea.k.of': '{a} of {b}',
  'ea.p.setup': 'Customers onboarding', 'ea.p.setup.next': 'Next: {x}', 'ea.p.setup.missing': 'Missing from customer: {x}', 'ea.p.setup.days': 'for {n} days', 'ea.p.signs': 'Customers needing attention', 'ea.p.audit': 'Limit check', 'ea.p.audit.none': 'Not checked yet.', 'ea.p.parts': 'Parts of the assistant', 'ea.p.ok': 'running', 'ea.p.issues': 'Issues in the last check', 'ea.p.issues.none': 'No issues found.', 'ea.p.costs': 'AI cost per role, this month', 'ea.p.calls': '{n} requests', 'ea.p.sum': 'Morning summaries', 'ea.p.linkedin': 'LinkedIn drafts', 'ea.p.news': 'New blog posts', 'ea.p.left': '{n} days left', 'ea.p.late': '{n} days overdue', 'ea.p.reminded': 'last reminder {d}', 'ea.p.asof': 'as of {t}',
  'ea.d.mail': 'Sorts every incoming email and hands it to the right role. Everything in and out is here.', 'ea.d.satis': 'Replies to interested practices and follows up exactly once after five working days. Never writes to anyone who has not written to us.', 'ea.d.randevu': 'Suggests free slots and prepares every call one day ahead. Never confirms an appointment itself.', 'ea.d.destek': 'Writes the first suggested answer and puts faults first. Has no access to customer systems.', 'ea.d.partner': 'Replies to companies and partners. You answer insurers and authorities yourself.', 'ea.d.pazarlama': 'Writes the monthly plan and LinkedIn drafts and watches the blog. Publishes nothing.', 'ea.d.muhasebe': 'Reads incoming invoices, prepares outgoing ones and reminds once about open amounts. Does not see the bank account.', 'ea.d.kurulum': 'Tracks the steps of new customers and reminds about missing papers.', 'ea.d.musteri-sagligi': 'Shows every Monday which customer needs attention and why. Does not measure usage.', 'ea.d.denetci': 'Checks that the others stay within their limits and learns from your corrections.', 'ea.d.sistem': 'Checks website, app, server and cost.', 'ea.d.sure-evrak': 'Reminds about deadlines 60, 30, 14, 7 and 1 day ahead.', 'ea.d.veri-koruma': 'Sets deadlines for data requests and deletes old texts.', 'ea.d.sef': 'Sends the morning summary and the job cards to Telegram.',
});

const OFFEN = ['kemalde', 'karantina', 'taslakta', 'hata'];
const FARBE = { kondu: 'is-blue', gonderildi: 'is-green', silindi: '', kendisi_yazdi: 'is-violet', karantina: 'is-red', hata: 'is-red', kemalde: 'is-amber', taslakta: 'is-blue', bitti: 'is-green', kaydedildi: 'is-green' };
const istEntwurf = (k) => k.cesit === 'taslak' || k.cesit === 'takip';
const heute = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const tage = (d) => Math.round((Date.parse(String(d).slice(0, 10)) - Date.parse(heute())) / 86_400_000);
const seit = (k, n, feld = 'at') => k[feld] && Date.now() - new Date(k[feld]).getTime() < n * 86_400_000;
const euro = (n) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);

const FACH = {
  gelen: (k) => k.cesit === 'gelen' && k.yol !== 'fatura', alles: (k) => k.cesit === 'gelen', bekleyen: (k) => istEntwurf(k) && k.durum === 'kondu', giden: (k) => istEntwurf(k) && k.durum === 'gonderildi',
  cevapsiz: (k) => istEntwurf(k) && k.durum === 'gonderildi' && !k.cevap_at, kullanilmayan: (k) => istEntwurf(k) && (k.durum === 'silindi' || k.durum === 'kendisi_yazdi'),
  rapor: (k) => k.tur === 'ic_rapor', gorusme: (k) => k.tur === 'gorusme_notu', fatura: (k) => k.yol === 'fatura',
};
FACH.hatirlatma = FACH.bekleyen;
const FAECHER = {
  mail: ['gelen', 'bekleyen', 'giden', 'kullanilmayan'], satis: ['bekleyen', 'giden', 'cevapsiz', 'gelen'], randevu: ['gorusme', 'bekleyen', 'giden', 'gelen'], destek: ['gelen', 'bekleyen', 'giden'], partner: ['gelen', 'bekleyen', 'giden'],
  pazarlama: ['rapor', 'gelen', 'bekleyen', 'giden'], muhasebe: ['fatura', 'hatirlatma', 'giden', 'rapor', 'gelen'], kurulum: ['rapor', 'bekleyen', 'giden', 'gelen'], 'musteri-sagligi': ['rapor'], denetci: ['rapor'], sistem: ['gelen'], 'veri-koruma': ['gelen'],
};
export const ROLLEN_FOLGE = ['mail', 'satis', 'randevu', 'destek', 'partner', 'pazarlama', 'muhasebe', 'kurulum', 'musteri-sagligi', 'denetci', 'sure-evrak', 'veri-koruma', 'sistem', 'sef'];

/** Wortweiser Vergleich (LCS). Zu lange Texte werden nicht verglichen. */
export function vergleich(alt, neu) {
  const a = alt.split(/(\s+)/); const b = neu.split(/(\s+)/);
  if (a.length * b.length > 4_000_000) return null;
  const l = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) l[i][j] = a[i] === b[j] ? l[i + 1][j + 1] + 1 : Math.max(l[i + 1][j], l[i][j + 1]);
  const teile = []; const dazu = (art, x) => { if (teile.at(-1)?.[0] === art) teile.at(-1)[1] += x; else teile.push([art, x]); };
  let i = 0; let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { dazu('', a[i]); i += 1; j += 1; } else if (j >= b.length || (i < a.length && l[i + 1][j] >= l[i][j + 1])) { dazu('del', a[i]); i += 1; } else { dazu('ins', b[j]); j += 1; }
  }
  // Einzelne Zwischenräume und Kurzwörter zwischen zwei Änderungen gehören zur Änderung, sonst wird der Text unlesbar.
  const klar = []; let weg = ''; let neuT = '';
  const leeren = () => { if (weg) klar.push(['del', weg]); if (neuT) klar.push(['ins', neuT]); weg = ''; neuT = ''; };
  teile.forEach(([art, x], n) => {
    if (art === 'del') weg += x; else if (art === 'ins') neuT += x;
    else if (n && n < teile.length - 1 && !x.includes('\n') && x.trim().length <= 4) { weg += x; neuT += x; } else { leeren(); klar.push([art, x]); }
  });
  leeren();
  return klar;
}
const ohneSignatur = (s) => s.split('\nYavuz Kemal Demir')[0].trim();

/** z: { s, kunden(id), rolle, knopf, panel, reihe, leer, takvim, protokoll, guete } aus ekip.js */
export function ajanSeite(z, rol) {
  const { s, rolle, knopf, panel, reihe, leer } = z; const v = s.stand.veri; const son = v.sonuc || {};
  const alle = s.kayitlar || []; const meine = rol === 'mail' ? alle : alle.filter((k) => k.rol === rol); const F = rol === 'mail' ? { ...FACH, gelen: FACH.alles } : FACH;
  const info = (v.roller || []).find((r) => r.rol === rol) || {};
  const gider = (v.gider || []).find((g) => g.rol === rol);
  const zahl = (f, m = meine) => m.filter(f).length;
  const status = (k) => { const e = istEntwurf(k) ? `ea.st.${k.durum}` : `ek.st.${k.durum}`; const x = t(e); return `<span class="ck-badge ${FARBE[k.durum] || ''}">${esc(x === e ? k.durum : x)}</span>`; };
  const wer = (k) => z.kunden(k.kunde) || k.alan?.satici || k.adres || '';

  const kopf = `<div class="ea-kopf"><div><h3>${esc(rolle(rol))}${info.duruyor ? ` <span class="ck-badge is-amber">${esc(t('ek.r.paused'))}</span>` : ''}</h3><p class="ck-sub">${esc(t(`ea.d.${rol}`))}</p></div>
    <div class="ek-akt">${info.durur ? (info.duruyor ? knopf('rol_ac', rol, t('ek.r.resume'), 'btn-primary') : knopf('rol_dur', rol, t('ek.r.pause'))) : `<span class="hint">${esc(t('ek.r.always'))}</span>`}</div></div>`;

  // ── Kennzahlen: jede Rolle zeigt, woran man sie misst.
  const gesendet = meine.filter((k) => FACH.giden(k) && seit(k, 30, 'gonderildi_at')); const gleich = gesendet.filter((k) => k.benzerlik >= 0.95).length;
  const von = (a, b) => (b ? t('ea.k.of', { a, b }) : '–');
  const wartet = ['wait', zahl(FACH.bekleyen)]; const raus = ['sent30', gesendet.length]; const gleiche = ['same', von(gleich, gesendet.length)]; const kosten = ['cost', euro(gider?.eur)];
  const sz = v.sayi || {};
  const fristen = v.sureler || []; const signale = son.musteri?.liste || [];
  const kz = {
    mail: () => [['in7', zahl((k) => FACH.alles(k) && seit(k, 7))], ['auto', zahl((k) => FACH.alles(k) && seit(k, 7) && ['kaydedildi', 'atlandi'].includes(k.durum))], wartet, raus, ['quar', zahl((k) => k.durum === 'karantina')]],
    satis: () => [wartet, raus, ['reply', von(gesendet.filter((k) => k.cevap_at).length, gesendet.length)], gleiche],
    randevu: () => [['next', zahl((k) => FACH.gorusme(k) && k.son_tarih >= heute() && k.durum !== 'atlandi')], wartet, raus, gleiche],
    destek: () => [['open', info.acik], ['bug', zahl((k) => k.cesit === 'gelen' && OFFEN.includes(k.durum) && k.tur === 'ariza')], wartet, raus],
    partner: () => [['open', info.acik], wartet, raus, gleiche],
    pazarlama: () => [['posts', son.blog?.sayi ?? '–'], ['lastpost', son.blog ? fmtDate(new Date(son.blog.son)) : '–'], wartet, kosten],
    muhasebe: () => [['read30', zahl((k) => FACH.fatura(k) && k.durum === 'kaydedildi' && seit(k, 30))], ['manual', zahl((k) => FACH.fatura(k) && OFFEN.includes(k.durum))], wartet, raus],
    kurulum: () => [['setup', son.kurulum?.liste.length ?? '–'], ['open', info.acik], wartet, raus],
    'musteri-sagligi': () => [['attention', signale.filter((m) => m.isaret.length).length], ['fine', signale.filter((m) => !m.isaret.length).length]],
    denetci: () => { const q = v.kalite || []; const n = q.reduce((x, k) => x + k.n, 0); return [['breach', (son.denetim?.satirlar || []).filter((x) => x.startsWith('❗')).length], ['same', von(q.reduce((x, k) => x + k.aynen, 0), n)], ['thrown', von(q.reduce((x, k) => x + k.atilan, 0), n)], kosten]; },
    sistem: () => [['parts', Object.values(v.parcalar || {}).filter(Boolean).length], ['issues', son.sistem?.sorunlar.length ?? '–'], ['day', euro(sz.eur_gun)], ['month', euro(sz.eur_ay)]],
    'sure-evrak': () => [['in30', fristen.filter((x) => tage(x.tarih) >= 0 && tage(x.tarih) <= 30).length], ['over', fristen.filter((x) => tage(x.tarih) < 0).length], ['all', fristen.length]],
    'veri-koruma': () => [['req', info.acik], ['quar', zahl((k) => k.durum === 'karantina', alle)], ['forgot', son.unutulan ?? 0], ['wiped', son.silme?.metin ?? '–']],
    sef: () => [['open', sz.acik ?? 0]],
  }[rol]?.() || [];
  const kennzahlen = `<div class="ck-kpi-grid ea-kz">${kz.map(([k, w]) => `<div class="ck-kpi"><div class="ck-kpi-label">${esc(t(`ea.k.${k}`))}</div><div class="ck-kpi-val">${esc(w)}</div></div>`).join('')}</div>`;

  // ── Postfach
  const faecher = FAECHER[rol];
  const postfach = () => {
    const fach = faecher.includes(s.fach[rol]) ? s.fach[rol] : faecher.find((f) => zahl(F[f])) || faecher[0];
    const q = s.suche.trim().toLowerCase();
    const liste = meine.filter(F[fach]).filter((k) => !q || [wer(k), k.adres, k.konu, k.ozet, k.ad, `#${k.olay}`].some((x) => String(x || '').toLowerCase().includes(q)));
    if (fach === 'giden') liste.sort((a, b) => String(b.gonderildi_at).localeCompare(String(a.gonderildi_at)));
    if (fach === 'gorusme') liste.sort((a, b) => String(b.son_tarih).localeCompare(String(a.son_tarih)));
    let gew = alle.find((k) => k.ref === s.wahl[rol]); if (!gew && !s.schmal) gew = liste[0];
    const zeile = (k) => `<button type="button" class="ea-zeile ${gew?.ref === k.ref ? 'is-on' : ''}" data-kayit="${esc(k.ref)}" aria-pressed="${gew?.ref === k.ref}">
      <span class="ea-z1"><strong>${esc(wer(k) || k.ad)}</strong><span class="num">${esc(k.son_tarih && fach === 'gorusme' ? fmtDate(k.son_tarih) : fmtDateTime(k.gonderildi_at || k.at))}</span></span>
      <span class="ea-z2">${esc(k.konu || k.ozet || (k.alan ? [k.alan.no, euro(k.alan.brut)].join(' · ') : '') || k.neden || k.ad)}</span>
      <span class="ea-z3">${status(k)}<span class="hint">${esc([`#${k.olay} ${k.cesit === 'takip' ? t('ea.followup') : k.ad}`, rol === 'mail' && k.rol && k.rol !== 'mail' ? rolle(k.rol) : ''].filter(Boolean).join(' · '))}</span></span></button>`;
    return `<section class="ck-panel ea-post ${gew ? 'hat-wahl' : ''}"><div class="view-bar ek-filter"><div class="seg">${faecher.map((f) => `<button type="button" class="seg-btn ${f === fach ? 'is-on' : ''}" data-fach="${f}" aria-pressed="${f === fach}">${esc(t(`ea.t.${f}`))} <span class="seg-n">${zahl(F[f])}</span></button>`).join('')}</div>
        <input type="search" class="search" id="eaSuche" value="${esc(s.suche)}" placeholder="${esc(t('ea.search'))}" aria-label="${esc(t('ea.search'))}"></div>
      <div class="ea-teile"><div class="ea-liste">${liste.map(zeile).join('') || leer(q ? 'ea.nohit' : 'ea.none')}</div><div class="ea-lese" id="eaLese">${gew ? lesen(gew) : leer('ea.pick')}</div></div></section>`;
  };

  function lesen(k) {
    const text = s.texte.get(k.ref) || {}; const o = istEntwurf(k) ? alle.find((x) => x.ref === `o${k.olay}`) : k; const antwort = istEntwurf(k) ? null : alle.find((x) => istEntwurf(x) && x.olay === k.olay);
    const vorgang = (v.isler || []).find((x) => x.id === k.olay); const kunde = z.kunden(k.kunde); const zeit = (l, w) => (w ? `<div><dt>${esc(t(l))}</dt><dd>${w}</dd></div>` : '');
    const block = (titel, inhalt, art = '') => `<h4>${esc(titel)}</h4><div class="ea-text ${art}">${inhalt}</div>`;
    const person = !k.adres ? '' : `${kunde ? `<button type="button" class="ea-kunde" data-kunde="${esc(k.kunde)}">${esc(kunde)}</button> ` : ''}<span class="ea-adr">${esc(k.adres)}</span><div class="hint">${esc(t(kunde ? 'ea.match' : 'ea.unknown'))}</div>`;
    let inhalt = '';
    if (k.gizli) inhalt = `<p class="ea-hinweis">${esc(t('ea.hidden'))}</p>`;
    else {
      if (o?.ozet) inhalt += block(t('ea.asked'), esc(o.ozet), 'is-zitat');
      if (k.alan) inhalt += `<dl class="ea-daten">${['satici', 'no', 'tarih', 'brut', 'kdv'].filter((f) => k.alan[f] !== undefined).map((f) => zeit(`ea.f.${f}`, esc(f === 'tarih' ? fmtDate(k.alan[f]) : ['brut', 'kdv'].includes(f) ? euro(k.alan[f]) : k.alan[f]))).join('')}</dl>`;
      if (istEntwurf(k)) {
        const roh = text.metin; const fertig = text.gonderilen;
        if (k.durum === 'gonderildi' && k.benzerlik >= 1) inhalt += `<p class="ea-hinweis is-ok">${esc(t('ea.same'))}</p>`;
        else if (k.durum === 'gonderildi' && fertig) {
          const teile = roh ? vergleich(ohneSignatur(roh), ohneSignatur(fertig)) : null;
          inhalt += block(t('ea.final'), teile ? teile.map(([a, x]) => (a ? `<${a}>${esc(x)}</${a}>` : esc(x))).join('') : esc(fertig)) + (teile ? `<p class="hint">${esc(t('ea.diff'))}</p>` : '');
        } else if (k.durum === 'gonderildi' && roh) inhalt += `<p class="ea-hinweis">${esc(t('ea.nofinal'))}</p>`;
        if (roh) inhalt += k.durum === 'gonderildi' && fertig && k.benzerlik < 1 ? `<details><summary>${esc(t('ea.draft'))}</summary><div class="ea-text">${esc(roh)}</div></details>` : block(t('ea.draft'), esc(roh));
        else if (text.ref && v.icerik) inhalt += `<p class="hint">${esc(t('ea.gone'))}</p>`;
      } else if (text.metin) inhalt += block(t('ea.text'), esc(text.metin));
      if (text.eksik?.length) inhalt += block(t('ea.missing'), `<ul>${text.eksik.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`);
      if (!v.icerik) inhalt += `<p class="ea-hinweis">${esc(t('ea.off'))}</p>`;
    }
    const url = z.outlook(k.baglanti); const schritte = vorgang?.adimlar || [];
    return `<button type="button" class="btn btn-ghost btn-sm ea-zurueck" data-zurueck="1">${esc(t('ea.back'))}</button>
      <div class="ea-titel"><h3>${esc(k.konu || `${k.cesit === 'takip' ? t('ea.followup') : k.ad} #${k.olay}`)}</h3>${status(k)}</div>
      ${k.neden && !istEntwurf(k) ? `<p class="ck-sub">${esc(k.neden)}</p>` : ''}
      <dl class="ea-daten">${zeit(istEntwurf(k) ? 'ea.to' : 'ea.from', person)}${zeit('ea.other', k.baska_alici ? `<strong class="ek-warn">${esc(k.baska_alici)}</strong>` : '')}${zeit(istEntwurf(k) || k.cesit === 'ic' ? 'ea.created' : 'ea.received', esc(fmtDateTime(k.at)))}${zeit('ea.sent', k.gonderildi_at ? esc(fmtDateTime(k.gonderildi_at)) : '')}${zeit('ea.reply', k.gonderildi_at ? esc(k.cevap_at ? fmtDateTime(k.cevap_at) : t('ea.noreply')) : '')}${zeit('ea.due', k.son_tarih ? esc(fmtDate(k.son_tarih)) : '')}${zeit('ea.warn', k.durum === 'kondu' && k.uyarilar?.length ? `<span class="ek-warn">${esc(k.uyarilar.join(' · '))}</span>` : '')}</dl>
      <div class="ek-akt ea-tasten">${url ? `<a class="btn btn-sm btn-primary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(t('ek.a.outlook'))}</a>` : ''}${antwort ? `<button type="button" class="btn btn-sm" data-kayit="${esc(antwort.ref)}">${esc(t('ea.showreply'))}</button>` : ''}${vorgang?.yeniden ? knopf('yeniden_dene', k.olay, t('ek.a.retry')) : ''}${vorgang && OFFEN.includes(vorgang.durum) ? knopf('halloldu', k.olay, t('ek.a.done')) : ''}</div>
      ${inhalt}
      ${schritte.length ? `<details class="ek-verlauf"><summary>${esc(t('ek.steps'))}</summary><ol>${schritte.map((a) => { const e = `ek.st.${a.ne}`; const x = t(e); return `<li><span class="num">${esc(fmtDateTime(a.at))}</span> ${esc(x === e ? String(a.ne).replace(/_/g, ' ') : x)}</li>`; }).join('')}</ol></details>` : ''}
      <div class="ea-fuss"><span class="hint">${esc(t('ea.copy'))}</span>${(k.adres && k.adres !== 'silindi') || k.tur === 'veri_talebi' ? knopf('unut', k.olay, t('ea.forget'), 'btn-ghost') : ''}</div>`;
  }

  // ── Eigene Tafeln der Rolle
  const stand = (x) => (x?.at ? `<span class="hint">${esc(t('ea.p.asof', { t: fmtDateTime(x.at) }))}</span>` : '');
  const kundenLink = (id) => (z.kunden(id) ? `<button type="button" class="ea-kunde" data-kunde="${esc(id)}">${esc(z.kunden(id))}</button>` : '–');
  const liste = (x) => `<div class="ek-liste">${x.join('')}</div>`;
  const saetze = (x) => liste(x.map((m) => reihe(esc(m), '', '')));
  const jobs = (v.takvim || []).some((x) => x.rol === rol) ? z.takvim(v, rol) : '';
  const tafeln = {
    kurulum: () => panel(t('ea.p.setup'), son.kurulum?.liste.length ? liste(son.kurulum.liste.map((k) => reihe(kundenLink(k.kunde), esc([k.sirada ? t('ea.p.setup.next', { x: k.sirada }) : '', k.gun != null ? t('ea.p.setup.days', { n: k.gun }) : '', k.eksik.length ? t('ea.p.setup.missing', { x: k.eksik.join(', ') }) : ''].filter(Boolean).join(' · ')), `<progress max="${esc(k.toplam)}" value="${esc(k.bitti)}"></progress> <span class="num">${esc(k.bitti)}/${esc(k.toplam)}</span>`))) : leer('ea.none'), stand(son.kurulum)),
    'musteri-sagligi': () => panel(t('ea.p.signs'), signale.some((m) => m.isaret.length) ? liste(signale.filter((m) => m.isaret.length).sort((a, b) => b.isaret.length - a.isaret.length).map((m) => reihe(kundenLink(m.kunde), m.isaret.map(esc).join('<br>'), ''))) : leer('ea.none'), stand(son.musteri)),
    denetci: () => panel(t('ea.p.audit'), son.denetim ? saetze(son.denetim.satirlar.length ? son.denetim.satirlar : [t('ea.p.issues.none')]) : leer('ea.p.audit.none'), stand(son.denetim)) + z.guete(v),
    sistem: () => panel(t('ea.p.parts'), liste(Object.entries(v.parcalar || {}).map(([n, f]) => reihe(esc(n), '', `<span class="ck-badge ${f ? 'is-red' : 'is-green'}">${esc(f || t('ea.p.ok'))}</span>`))))
      + panel(t('ea.p.issues'), son.sistem?.sorunlar.length ? saetze(son.sistem.sorunlar) : leer(son.sistem ? 'ea.p.issues.none' : 'ea.p.audit.none'), stand(son.sistem))
      + panel(t('ea.p.costs'), (v.gider || []).length ? liste([...v.gider].sort((a, b) => b.eur - a.eur).map((g) => reihe(esc(rolle(g.rol)), esc(t('ea.p.calls', { n: g.n })), `<span class="num">${esc(euro(g.eur))}</span>`))) : leer('ea.none')),
    'sure-evrak': () => panel(t('ek.dates'), fristen.length ? liste(fristen.map((x) => { const n = tage(x.tarih); return reihe(esc(x.baslik), esc([fmtDate(x.tarih), x.hatirlatildi ? t('ea.p.reminded', { d: fmtDate(x.hatirlatildi) }) : ''].filter(Boolean).join(' · ')), `<span class="ck-badge ${n < 0 ? 'is-red' : n <= 30 ? 'is-amber' : ''}">${esc(n < 0 ? t('ea.p.late', { n: -n }) : t('ea.p.left', { n }))}</span>`); })) : leer('ek.dates.empty')),
    sef: () => panel(t('ea.p.sum'), (son.ozetler || []).length ? son.ozetler.map((x, i) => `<details class="ea-ozet" ${i ? '' : 'open'}><summary>${esc(fmtDateTime(x.at))}</summary><div class="ea-text">${esc(x.metin)}</div></details>`).join('') : leer('ea.none')) + z.protokoll(),
    pazarlama: () => panel(t('ea.p.linkedin'), (s.linkedin || []).length ? s.linkedin.map((x) => `<details class="ea-ozet"><summary>${esc(x.title)} <span class="hint">${esc(fmtDate(x.created_at))}</span></summary><div class="ea-text">${esc(x.notes || '')}</div></details>`).join('') : leer('ea.none')) + panel(t('ea.p.news'), son.blog?.yeniler?.length ? saetze(son.blog.yeniler) : leer('ea.none')),
  }[rol]?.() || '';
  const eigene = `${tafeln}${jobs}`;
  const zuerst = ['kurulum', 'musteri-sagligi', 'denetci', 'sistem'].includes(rol);
  const post = faecher ? (s.kayitFehler ? `<p class="empty">${esc(t('ea.err', { m: s.kayitFehler }))}</p>` : postfach()) : '';
  const breit = eigene ? `<div class="ek-stapel ea-tafeln">${eigene}</div>` : '';
  return `${kopf}${kennzahlen}${zuerst ? breit + post : post + breit}`;
}

/** Welcher Eintrag ist gerade offen? Nur für ihn werden Texte geladen. */
export function offenerEintrag(s, rol) {
  if (!FAECHER[rol]) return null;
  return document.querySelector('.ea-zeile.is-on')?.dataset.kayit || s.wahl[rol] || null;
}
