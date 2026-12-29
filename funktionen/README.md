# Funktionskarte — projedeki her fonksiyonun haritası

`db/` klasörünün koda uygulanmış hâli. `db/` "hangi tablo var"ı, burası **"hangi fonksiyon
var, nerede kullanılıyor, neyle besleniyor"**u tutar.

## Neden var

`dashboard.js` ~19.000 satır; projede 3400'ü aşkın fonksiyon var (güncel sayı: `node tools/funktionskarte.mjs --check`). "Böyle bir şey zaten var
mı" sorusu okuyarak cevaplanamaz — hiçbir model bu hacmi tek seferde kapsayamaz, okur ve
**makul ama eksik** bir cevap üretir. Bu klasör o soruyu okumaya değil **saymaya** çevirir.

Somut sebep: 12.08.2026 beta görüşmesinde aynı işin iki ayrı yerde ayrı kodla yapıldığı
görüldü (Fußbefund iki yerden kaydediliyor, Zuzahlungsbefreiung dört ayrı yoldan yazılıyor).
Bunlar tek tek bug değil, **bir kalıp**. Kalıbı görmek için envanter gerekiyordu.

## Dosyalar

| Dosya | İçerik |
|---|---|
| `INDEX.json` | Makine okuru. Her fonksiyon: dosya/satır, dokunduğu tablolar, yazma işlemleri, çağırdıkları, **onu çağıranlar**, hangi sidebar modülünden erişilebildiği, tıklama yolu. |
| `INDEX.md` | İnsan okuru. Kopya adayları, en çok yazılan tablolar, çift isimler. |
| `GKV-SORULAR-2026-08-12.md` | 12.08.2026 tarihli gkv-302 soru listesi (`db/REGISTER.md` ve `archive/rapor/ABRECHNUNG_BILDSCHIRM_PLAN.md` atıf veriyor). Üretilmez, elle. |
| `FAZ2-BEFUND.md` | 12.08.2026 tek seferlik eleme/karar kartı — **tarihsel**; içindeki `verordnungen` ayrımı 04.09.2026'da geçersiz oldu. Üretilmez, elle. |

İkisi de **üretilir, elle düzenlenmez.** Yanlış varsa düzeltilecek yer
`tools/funktionskarte.mjs`, çıktı değil.

## Tazeleme

```bash
node tools/funktionskarte.mjs
```

**Kural:** fonksiyon eklendiğinde, silindiğinde veya taşındığında harita aynı commit'te
tazelenir. Tetikleyici cümle: **"harita güncelle"**.

Eski harita hiç haritadan kötüdür — okuyan ona inanır. `db/README.md`'deki şema tazeleme
kuralıyla aynı gerekçe.

## Kopya adayları nasıl okunur

`INDEX.md`'deki her küme, **aynı tabloya yazan ama birbirini çağırmayan** kod yollarını
gösterir. Bu bir suçlama listesi değil, **inceleme kuyruğu.**

Bu projede bilinçli bir katmanlama var ve script onu ayırt edemez:

- ✅ **Doğru:** ortak taban + üstüne binen alan bloğu (podolojide ayak şeması), ya da tek
  uygulamanın parametreyle daraltılması (`attachDiagnoseSearch(..., { strict: true })`)
- ✅ **Doğru — çeviri katmanı (kopya değil):** `prescriptions`'a iki farklı kelime
  dağarcığıyla yazan yollar. Tek Verordnung havuzu `prescriptions`'tır (04.09.2026'dan beri;
  eski `verordnungen` tablosu silindi). Podolojinin kendi kelime dağarcığı (`lead_id`,
  `behandlungseinheiten`, `therapiefrequenz`, `dringend`, `icd10` dizisi, aktiv/abrechenbar/
  abgesetzt durum ekseni) arada **`module/verordnung-topf.js`** sınır modülüyle çevrilir
  (`ausTopf`/`inTopf`, `statusAusTopf`/`statusInTopf`, `fuehrtSitzungsbuch`).
  ⚠️ `api-backend/billing/utils/einreichbar.js` içindeki `statusAusAbrechnungStatus` /
  `abrechnungStatusAusStatus` bu modülün **bilinçli aynasıdır** (`SPIEGEL` yorumlu):
  Docker imajı `module/`'ü içermediği için paylaşılamıyor. Biri değişirse ikisi değişir.
- 🔴 **Kopya:** aynı iş için ikinci kez sıfırdan yazılmış kod
- 🔴 **Veri riski:** aynı tabloya farklı kurallarla yazan yollar (biri `onConflict` kullanıyor,
  diğeri kullanmıyor gibi)

Karar `fonksiyon-ustasi` ajanında; şüpheli olan kullanıcıya **tıklama yoluyla** sorulur,
sessizce birleştirilmez.

## Bilinen sınır

`uiPfad` alanı, `dashboard.js`'teki `if (id === '...')` modül yönlendiricisinden ileriye
doğru çağrı grafiğiyle hesaplanır. Olay dinleyicisiyle bağlanan fonksiyonlar bu zincirin
dışında kalıp "UI yolu çözülemedi" görünebilir; çok yerden çağrılan yardımcılar da
`gemeinsam: true` ile işaretlenir. Kullanıcıya verilecek ekran tarifi bu alandan körü körüne
kopyalanmaz, `canli-test` ile doğrulanır.

### ⚠️ `calledBy: []` "ölü kod" demek DEĞİLDİR (08.09.2026'da ölçüldü)

Express route gövdeleri `router.post('/x', async (req, res) => { … })` biçiminde **isimsiz**
argüman fonksiyonlarıdır; üretici onları hiç kayda almaz. Dolayısıyla **yalnızca bir
route'tan çağrılan backend fonksiyonu haritada `calledBy: []` görünür.**

Ölçülen örnek: `api-backend/billing/api/abrechnung.routes.js` — dosyada 30'dan fazla route
var, haritada 17 kayıt, hiçbiri route gövdesi değil. Bu yüzden `buildDtaFile` (gerçekte 2
çağrı yeri), `ladeAnnahmestelle` (4) ve `annahmestelleFehlt` (3) çağrılmıyor görünür.

**Backend fonksiyonu için "ölü kod / silinebilir" hükmü `calledBy`'a bakılarak verilmez** —
ham grep ile doğrulanır. Frontend tarafında bu sorun yok, import zinciri çözülüyor.

### `endpoints[]` yalnız `fetch()` içindeki düz metni görür

Adres bir değişkende duruyorsa (`const URL = '…'; fetch(URL, …)`) alan **boş** kalır.
Örnek: `module/podologie-dateieinheit.js` → `ladeDateieinheiten()` gerçekte
`POST /billing/abrechnung/annahmestellen` çağırır, haritada `endpoints: []`.

"Bu ekran hangi backend yolunu çağırıyor" sorusu bu alandan tek başına cevaplanmaz;
`grep "n8n.infinitymade.de"` ile tamamlanır.

### `kopieKandidaten` yalnız YAZAN yolları sayar — çizen kopyalar görünmez (18.09.2026'da ölçüldü)

Üretici, kopya adaylarını `writes[]` alanından (tablo başına bağımsız insert/update/upsert/
delete yolu) çıkarır. Bu yüzden **salt-okunur iki render yolu asla kuyruğa girmez**, aynı
DOM'u iki ayrı şablonla doldursalar bile.

Ölçülen olay — Ops #308, sağdaki Termin-Panel'i (`#bkActionModal`) iki giriş doldurur:
`openBookingActionModal` (`dashboard.js`) ve eskiden `zeigePatientOhneTermin`. İkisi de hiçbir
tabloya yazmaz; harita ikisini de "kopya adayı" saymadı, ikinci yol dokuz ay boyunca birinci
yolun bloklarının çoğunu hiç çizmeden yaşadı. Düzeltme sonrası tek kural `module/termin-panel.js`'te
(`PANEL_BLOECKE`); `zeigePatientOhneTermin` artık yalnız o dosyanın yorumunda anılır. Aynı denetimde
`bkVerordnungSection`'ın panelden değil `#bookingModal`'dan geldiği de yalnız DOM id'lerini elle
sayarak bulundu.

**Kural:** "aynı ekranı kaç yol çiziyor" sorusu `kopieKandidaten`'dan cevaplanmaz. Aynı
`getElementById('…')` kimliğine dokunan fonksiyonları say — bugün elle, `INDEX.json`'daki
`start`/`end` aralıklarını dosya gövdesinde tarayarak. Üreticiye bir `domIds[]` boyutu
eklenene kadar bu boşluk açık.

## Niyet kaydı — haritanın göremediği "niye"

Harita bir fonksiyonun *ne* olduğunu tutar, *niye* yazıldığını/değiştirildiğini tutmaz.
Builder/oturumlar yazdıktan sonra bildirir (CLAUDE.md → "sor **ve** bildir"); kısa kayıt buraya.
En yeni üstte. Satır numarası yazılmaz — harita onu tutar.

### 25.12.2026 · Zahlungsziel und Mahnung für Privatrechnungen (`1d21f410`)
- `api-backend/billing/mahnwesen/rechnung-forderung.js`: `mahnHindernis` (darf diese Rechnung gemahnt werden, sonst der Grund), `gezahltJeRechnung`, `rechnungsRest`, `istMinderjaehrig`.
  - Niye: eine Regel für Liste und Anlegen, sonst mahnt der Server etwas anderes, als die Liste zeigt.
  - Nerede: `api-backend/billing/api/mahnwesen.routes.js` (`faelligeRechnungen`, `POST /create`).
- `api-backend/lib/rechnung-pdf.js` `zahlungszielSatz`: Zahlungsziel im Mail-PDF. Gegenstück im Ausdruck: `module/rechnung-ansicht.js`; Wortlaut immer in beiden ändern.
- DB: `invoice_zahlungsziel()` setzt `invoices.faellig_am` (Migration 0194). Browser und Server schreiben das Feld nie.

### 25.12.2026 · Ein Eintrag „Abrechnung“, „+ Hinzufügen“ in der Akte, „Zurück zur Akte“ (Commits 47df727d, e3764d95, 363057a6, 54b59c88)

- Neu `module/abrechnung-reiter.js`: `planeAbrechnung`, `wege` (ikisi saf, testli), `buendleAbrechnung`. Niye: para bölümleri menüde dağınıktı; tek "Abrechnung" girişi, sekmeler ve "Wer zahlt die Behandlung?" sayfası. Sekmeler yalnız `renderSidebar`'ın görünür saydığı öğelerden gelir; sabit liste konmaz, çünkü `switchPanel` rol ve planı denetlemez. İlk kullanım: `dashboard.js` → `renderSidebar`.
- Neu `module/akte-rueckweg.js`: `erstelleAkteRueckweg` (`fuehreAus`, `zurueck`, `leere`). Niye: "Hinzufügen" hasta dosyasını kapatıyordu, hasta kayboluyordu. İlk kullanım: `dashboard.js` → `akteRueckweg`, `module/akte-podo.js` → `erstelleAkteOeffner`. Kopya sanma: `panel-verlauf.js` → `geheZurueck` önceki bölüme döner, bu ise belirli hastanın dosyasını yeniden açar.
- `module/akte-aktionen.js`: `akteEintraege`, `fuehreAkteAktionAus`; `montiereAkteAktionen` artık dağınık düğmeler yerine tek "+ Hinzufügen" menüsü kurar, iki tasarımda da (14.11.2026 V7.02p kaydının yerine geçer). Hak menü açılırken ve tıklamada denetlenir. İlk kullanım: `openPatientDetailModal`.
- Neu `rechnungFuerPatient(pid)` in `dashboard.js`. Niye: hasta seçili yeni fatura; önceden randevu para satırında satır içi yazılıydı, tek fonksiyona çıkarıldı. İlk kullanım: `rechnungsEditorFuerPatient` ve `akteOeffner`. Geri çağırma olarak verildiği için haritada `calledBy` boş görünür, ölü değildir.
- `module/kopf-neu.js` → `neuEintraege`: yeni öğe `'rechnung'`, `#invNewBtn`'e tıklar, yani aynı `openInvEditor`.
- Neu `verordnungsspalte` in `module/rechnung-ansicht.js` (intern). Niye: hiçbir faturada Verordnung yoksa sütun gizlenir. İlk kullanım: `renderInvList`, `renderInvListAlt`.
- Çift bakım: `UMZUG` (`abrechnung-reiter.js`) ile `ZIEL_GRUPPE` (`leiste-zuordnung.js`, yalnız yeni tasarım) `verordnungen` → patienten ve `services` → team eşlemesini ayrı ayrı tutar. Biri değişirse öteki de değişir.

### 25.12.2026 · Kontolöschung: Beilage behandelter Terminanfragen bleibt

- Neu in `api-backend/dsgvo/loeschen.js`: `anfragenMitBehandlung` (intern). Niye: ekli online talep yalnız tedavi görmüş hastada saklanır (§ 630f BGB), karar silmeden önce verilir. İlk kullanım: `kontoLoeschenIntern` Schritt 2b. Yardımcıları `loescheAusser` (bir kısım satırı kalan tablolar) ve `paketeAus` (100'lük ID paketleri), ikisi de orada.
- `alleNachId` artık dışa açık; ikinci kullanım: `dsgvo/fristen.js` (`patients` ← `booking_requests`).
- `starteFristen` yeni seçenek `melde`: üst üste üçüncü hatalı turda bir kez haber verir; ilk kullanım `server.js`.

### 25.12.2026 · Löschen über 1000 Zeilen, Beilagen abgelaufener Terminanfragen

- Neu `alleNachId` in `api-backend/dsgvo/loeschen.js` (intern). Niye: silme/saklama kararını veren listeler eksiksiz okunur, `id` üzerinden ilerler; silme sırasında ekip yazabildiği için offset'li `alleSeiten` satır atlayabilirdi. İlk kullanım: `kontoLoeschenIntern`, `bereinigeStorage`. Kopya sanma: silme yoksa `lib/praxis-nutzung.js` → `alleSeiten`.
- Neu `loescheMitDatei` in `api-backend/dsgvo/fristen.js` (intern). Niye: süresi dolan satırın dosyası satırdan önce silinir. İlk kullanım: `loescheEintrag`, ayar `loeschfrist.datei` (`dsgvo/klassifikation.js`, bugün yalnız `booking_requests`).

### 25.12.2026 · Abgleich Barcode gegen gedruckten Text

- Neu `module/rezept-abgleich.js`: `vergleicheVerordnung` (saf karşılaştırma), `zeichneAbgleich`, `starteAbgleich`. Niye: karekod ile taranan sayfadaki basılı yazı arasındaki farkı gösterir, hiçbir değeri kendisi yazmaz. İlk kullanım: `module/rezept-in-maske.js` → `uebernehmeRezeptInMaske`.
- `module/rezept-barcode-bestaetigung.js`: neu `beiEntfernen` (blok kalkınca temizlik), `nimmBestaetigungZurueck` (onayı geri alır, "korrigiert" saymaz). İlk kullanım: `starteAbgleich`.
- Kopya sanma: normalleştirme `icd-dg-match.js`'ten gelir (`normalizeIcd`, `normDgCode`); burada yalnız karekoda özgü ekler (G/V/Z/A, R/L/B) atılır.

### 25.12.2026 · Scan der Verordnung in der Patientenakte (Migration 0193)

- Neu `module/rezept-beleg.js`: `merkeBeleg`/`verwerfeBeleg`/`belegVorgemerkt`, `belegAusLeinwand`, `speichereBeleg`, `haengeBelegAn`. Niye: taranan sayfayı onaya kadar yalnız bellekte tutar, reçete kaydedildikten sonra yükler. İlk kullanım: `dashboard.js` → `saveRezept`. Modülün durumu var: her yerde aynı `?v=` ile import edilir.
- Neu `module/verordnung-belege.js`: `zeigeBelegeInMaske`, `zeigeBelegeInAkte`, `ladeBelege`, `entferneScan`. Niye: `prescription_documents` kayıtlarını gösterir, açar, sonradan tarama ekler. İlk kullanım: `maskeEinbetten` ve `patient-dokumente.js` (`zusatz` kancası). Arama hep `prescription_id` üzerinden, `patient_id` kolonu bayatlayabilir.
- `module/rezept-barcode-scan.js`: neu `seiteAlsLeinwand` (dosyayı okumadan çizer, PDF tek sayfa), intern `oeffnePdf`, `bildAlsLeinwand`; seçenek `mitBeleg`. İlk kullanım: "Scan hinzufügen".
- Neu `api-backend/routes/verordnung-scan.js`: `POST /api/verordnung-scan/:id/entfernen`. Niye: yanlış hastaya giden taramayı gerekçe ve kayıtla siler; tarayıcı hesabının silme hakkı yoktur.
- Kopya sanma: `ladeLhbNachweisHoch` seçilen dosyayı olduğu gibi yükler, `haengeBelegAn` yeniden çizilmiş JPEG'i; ikisi aynı tabloya, farklı `art` ile yazar.

### 24.12.2026 · Lokales Sprachdiktat der Box (Commit `757cfff6`, yalnız kutu, varsayılan kapalı)

- Neu `api-backend/ai/diktat-lokal.js`: `lokalesDiktatAktiv`, `wavSekunden`, `sendeImKutuNetz`, `transkribiereLokal`. Niye: sesi yalnız kutudaki `diktat` konteynerine gönderir; Azure'a kaçış yok. İlk kullanım: `api-backend/ai/router.js` → `lokalTranskribieren` (`POST /transkribieren`). `sendeImKutuNetz` haritada `calledBy: []` görünür ama ölü değildir: `transkribiereLokal`'in `fetchImpl` varsayılanıdır.
- Neu `api-backend/ai/diktat-fachwoerter.js`: `gleicheFachwoerterAn`. Niye: yanlış duyulan tıbbi terimi listedeki yazıma çeker, her değişikliği `korrekturen` ile bildirir. İlk kullanım: `transkribiereLokal`.
- Neu `module/diktat-wav.js`: `wandleInWav`, `kodiereWav`, `mischeMono`. Niye: tarayıcı kaydını 16 kHz mono PCM16 WAV yapar, sunucuda medya çözücü gerekmez. İlk kullanım: `module/diktat.js` → `startRecording`.
- `module/diktat.js` içine `setzeDiktatLokal`, `verdrahteNotizDiktat`. Niye: not alanlarında mikrofon yalnız yerel modda. Nerede: `module/ki-client.js` (`notesTherapist`), `module/fussbefund.js` (`fbpNotiz`), `module/podologie-abrechnung.js` (`podBehNotizen`). Yeni not alanı = yeni kod değil, bu fonksiyona bir çağrı.
- `onprem/lib-health.sh` içine `diktat_gewuenscht`, `diktat_zustand`, `diktat_abgleichen`. Niye: isteğe bağlı konteyneri `DIKTAT_LOKAL` anahtarına uydurur, güncellemeyi asla düşürmez. Nerede: `onprem/update.sh`, `onprem/diktat.sh`.
- Kopya sanma: bulut yolu (`azureClient.js` `transcribe`) ile yerel yol bilerek ayrıdır · `abstand` (genel mesafe, sınırlı) ile `pii-mask.js` `levenshteinDist` (yalnız ≤1) farklı işler · `wavSekunden` (kaba süre) ile `onprem/diktat/wav.mjs` `leseWav` (tam biçim denetimi) ayrı image'lardadır; 185 sn sınırı ve 16 kHz iki tarafta ayrı yazılıdır, birlikte değiştirilir.

### 22.12.2026 · KI-Vorschau lesbar, Sende-Animation
- Neu `module/sende-animation.js`: `sendeStil`, `sendeBuehneHtml`, `kiArbeitetText`. Niye: Aussehen des Vorschau-Dialogs und Animation während der KI-Übertragung (Brief, Umschlag, Stift, Häkchen); Knopf-Animation beim echten Mailversand. Nerede: `module/ki-vorschau-dialog.js`, `module/mail-ki.js`, `module/mail-entwurf.js`.
- `module/ki-vorschau-dialog.js`: neu `leseVorschauFelder` (nur `mail-assist`, bei Unbekanntem `null` → ungekürzte Anzeige), `leseTerminFelder` (dasselbe für `appointment-confirm-draft`), `formatiereVorschauTextLesbar` („Name 1“ statt Rohplatzhalter), `zeigeKiVorschauErfolg`. Nutzt `fokusHinein` aus `fokus-falle.js`, damit Tab nicht „Senden“ der E-Mail dahinter erreicht. `schliesseKiVorschauDialog` gilt in der offenen Vorschau jetzt als Abbruch; vorher blieben Versprechen und Escape-Fänger hängen.
- `module/ki-vorschau-dialog.js` (27.12.2026): neu `leseEntwurfFelder` und `entwurfHtml`. Grund: Mail-Entwürfe (`b2c-draft`, `b2b-draft`) zeigten in der Pflichtvorschau den ganzen Auftragstext. Zuerst genutzt im Mail-Assistenten (`runMailDraftInUi`) und im Nachrücker-Fenster (`erstelleAnfrageKiEntwurf`). Streng: Weicht der Servertext ab, bleibt der Rohtext; `api-backend/ai/ki-vorschau-lesbar.test.js` meldet das.
- `module/ki-client.js` (`requestKiTask`): optionaler Rückruf `onKiGesendet` nach der Bestätigung; `fokusZurueck` reicht den Auslöser an den Dialog durch.

### 13.12.2026 · Mail-KI `mail-assist`, Pflichtvorschau-Modal, KI-Leiste & Diktat-Ausnahme (Teil B3, `O-284`)
- Neu `api-backend/ai/tasks/mail-assist.js`: `run`, `extrahiereUrls`, `keineNeuenKontakteOderLinks`, `validateMailAssistOutput`. Niye: organisatorischer E-Mail-Assistent (`schreiben | verbessern | kuerzen | zusammenfassen`) ohne Kontakte/Empfänger im Payload, mit OWASP-LLM01-Datenisolation, MDR-Grenze, Pflichtvorschau und Output-Diff gegen neu eingeführte URLs/E-Mails/Telefonnummern. Nerede: `ai/router.js` (`TASKS`), `ai/ki-schema.js` (`validateSlotLabels`, `validateMailAssistPayload`), `merkez-istemci/ki-bericht-schema.js` (`KI_TASKS`), `ai/ki-privacy.js`, `ai/ki-aufgaben-sperre.js`.
- Neu `module/ki-vorschau-dialog.js`: `zeigeKiVorschauDialog`, `schliesseKiVorschauDialog`, `formatiereVorschauTextHtml`, `pruefeNachschwaerzung`. Niye: eigenes Pflichtvorschau-Modal (`#kiVorschauModal`, z-index 1200) oberhalb von Compose- und Anfrage-Modals mit bis zu 30 Nachschwärzungen und Server-Re-Preview. Nerede: `module/ki-client.js` (`requestKiTask`, `validateKiVorschau`).
- Neu `module/mail-ki.js`: `mountMailKi`, `mountComposeMailKi`, `MAIL_KI_ENTWURF_HINWEIS`. Niye: einheitliche, immer sichtbare Mail-KI-Leiste ohne Diktat mit explizitem „Übernehmen“, 1-Schritt-„Rückgängig“ (feuert `input`-Event für Compose-Idempotenz), lesendem „Zusammenfassen“ und Stale-Discard bei Kontext-/Modalwechsel. Nerede: `dashboard.js` (`#emailComposeModal`, −3 Zeilen in `dashboard.js`), `module/anfrage-nachricht.js`, `module/anfrage-bearbeiten.js` (`verbessern`, `kuerzen`).
- Geändert `module/diktat.js`, `module/ki-einstellungen.js`, `module/ki-nutzung.js`, `api-backend/ai/ki-einwilligung.js`, `compliance/TOM.md|VVT.md|DSFA.md`: Diktat-Ausnahme dauerhaft & nicht per `localStorage` unterdrückbar gekennzeichnet, Einwilligungsversion synchron auf `2026-12-13-v2` + `neuzustimmungErforderlich`-Hinweis, Compliance-Entwürfe (`AI_MAIL_READY=0`) ergänzt.
- Status: lokal umgesetzt, mit Playwright-Browser-Probe (`tools/browser-probe/mail-ki-b3-probe.mjs`) und allen Testsuiten geprüft im Worktree `mail-ki-b`, noch nicht gepusht.

### 13.12.2026 · Bessere PII-Erkennung & `patients`-Wörterbuch (Teil B2, `api-backend/ai/`)
- Erweitert `api-backend/ai/ki-woerterbuch.js`: `loadTenantDictionary` lädt zusätzlich `patients(vorname, nachname)` (streng `owner_id`, `.order('id')`, `maxRows = 20_000`, fail-closed `503`, nur RAM).
- Erweitert `api-backend/ai/pii-mask.js` + `ki-gateway.js`: O(1)-Namensindex (`buildNameIndex`, am Kontext gecacht) und mathematisch exakter Prefix/Suffix-2-Index in `scanneReste` für 20.000+ Namen; FP-Fixes für `"Falls Sie"` (`GENITIV_KEIN_NAME`) und `"Kunde/Kunden"` (`ALLTAGSWORT_KEIN_FUZZY_REST` nur bei `dist === 1`, exakter Patient `"Kunde"` bleibt geschützt); ReDoS-freie Begrüßungs-, Selbstvorstellungs- und Signatur-Muster (`istGueltigerPersonenname`, schützt `"Ihr Praxisteam"`); Option `maskDiagnoseUndKasse` (bei Mail-KI aktiv) für ICD-10-Codes und GKV/PKV-Krankenkassen.
- Status: lokal umgesetzt und mit Korpus-, Held-out-, 100-Mail-Fehlalarm- und 20.000-Namen-Benchmark geprüft im Worktree `mail-ki-b`, noch nicht gepusht.

### 13.12.2026 · Mail-KI Pflichtvorschau vor Jeton/Transport (Teil B1, `api-backend/ai/`, `api-backend/lib/`)
- Neu `api-backend/lib/phi-encrypt.js`: `deriveSubkey(domain, dek)`. Niye: einheitliche, fail-closed HMAC-Subkey-Ableitung aus streng 64-Hex `DATA_ENCRYPTION_KEY` (503 statt Zufalls-Fallback). Nerede: `lib/mail-protokoll.js` (`mailProtokollSubkey`) und `ai/ki-vorschau.js`.
- Neu `api-backend/ai/ki-vorschau.js`: `createVorschauService`, `validateSchwaerzungen`, `baueVorschauAnbieterInfo` (+ Hinweiskonstanten). Niye: serverseitige, 2-Worker-/Neustart-sichere Freigabekennung (HMAC-SHA256 + `timingSafeEqual` + atomarer `O_EXCL`-Einmalmarker `.vorschau-<sig>.consumed` in `ki_freigaben`) für die Mail-KI-Pflichtvorschau inkl. manueller Nachschwärzungen (max. 30). Nerede: `ai/ki-gateway.js`.
- Geändert `api-backend/ai/ki-gateway.js`, `ki-schema.js`, `ki-rueckfrage.js`, `ki-privacy.js`, `audit.js`, `pii-mask.js`, `tasks/b2c-draft.js`, `tasks/b2b-draft.js`, `router.js`: Mail-Aufgaben (`b2c-draft`, `b2b-draft`, `appointment-confirm-draft`) erzwingen `409 KI_VORSCHAU_ERFORDERLICH` (`Cache-Control: no-store`, `status: 'vorschau'`) vor Jeton und Transport, lehnen `ki_confirmation` hart ab, blockieren `QUASI_REIDENTIFIKATION` und `finalScan`-Treffer mit `403 KI_REST_BLOCKIERT`, kürzen `contacts[].notes` vor der Maskierung, ergänzen `owner_info.behandler`, vereinheitlichen `/_healthstate` & `/_config` inkl. `aufgabenStore` und begrenzen `POST /:task` über `taskLimiter` (45/min je Mandant+Nutzer). Diktat (`transkribieren`) bleibt ausdrückliche Ausnahme ohne Vorschau.
- Status: lokal umgesetzt und getestet im Worktree `mail-ki-b` (`AI_MAIL_READY=0` Standard), noch nicht gepusht.

### 06.12.2026 · Ergotherapie-Positionsnummern: Preisdatei als Datenseiten-Quelle (`api-backend/billing/codes/ergo_positions.js`, Commit `2a76cdc6`)
- Niye: GEO-Datenseiten `praxura.de/daten/ergotherapie/positionsnummer-*` (38 Seiten). Zweites Bein: `preise_pruefen.mjs` gegen die GKV-Heilmittelpreisstammdatei (XML Stand 01-07-26: 38/38 gleich).
- Neu: `ERGO_PREISSTAND`, `ERGO_PREISFENSTER` (Anlage 2, Schiedsstelle 1 HE 12-26, ab 01.07.2026), `ERGO_POSITIONS`, `ERGO_POSITION_COUNT`; 40 ZL-Positionen, davon Schienen X4405/X4406 ohne Festpreis (`preis: null`, keine Datenseite). Gleiche Form wie `logo_positions.js`.
- Nerede: `tools/daten-seiten/quellen.mjs` (Familie `hpnr_ergo`) und `api-backend/preise_pruefen.mjs`.
- Noch NICHT verdrahtet: Faturaya bağlı değil. Ergo faturası kurulurken ikinci bir Ergo-Preisdatei yazılmasın — bu dosya kullanılacak. § 125a-Positionen (Blanko, z. B. 54142, 54503) hier bewusst nicht enthalten.

### 04.12.2026 · Logopädie-Positionsnummern: Preisdatei als Datenseiten-Quelle (`api-backend/billing/codes/logo_positions.js`, Commit `28598ccf`)
- Niye: GEO-Datenseiten `praxura.de/daten/logopaedie/positionsnummer-*` brauchen eine Preisquelle; `preise_pruefen.mjs` prüft sie als zweites, unabhängiges Bein gegen die GKV-Heilmittelpreisstammdatei (XML Stand 01-07-26: 19/19 gleich).
- Neu: `LOGO_PREISSTAND`, `LOGO_PREISFENSTER` (Anlage 2 ab 01.07.2026), `LOGO_POSITIONS`, `LOGO_POSITION_COUNT`; 19 ZL-Logopädie-Positionen. Gleiche Form wie `physio_positions.js`.
- Nerede: `tools/daten-seiten/quellen.mjs` (Familie `hpnr_logo`) und `api-backend/preise_pruefen.mjs`.
- Noch NICHT verdrahtet: Faturaya (`resolvePreis`, §302) bağlı değil. Melih Ergo/Logo faturasını kurarken ikinci bir Logo-Preisdatei yazmasın — bu dosya kullanılacak. Kanıt: `sync_heilmittel_katalog.js` bu dosyayı okumuyor (SKIP_SEED_GATE), yani seed etkilenmez.

### 06.12.2026 · Einheitlicher Sendeweg `POST /api/mail/senden` & Versandprotokoll (`api-backend/routes/mail-senden.js`, `lib/mail-protokoll.js`, `module/mail-entwurf.js`, A4)
- Neu `api-backend/lib/mail-protokoll.js`: `mailProtokollSubkey`, `baueMailPruefwerte`, `bereinigeFehlerCode`, `reserviereMailVersand`, `schliesseMailVersandAb`. Niye: Versandprotokoll ohne Klartext-Adresse/Betreff/Text auf `mail_versandprotokoll` (Entwurf `db/entwuerfe/mail_versandprotokoll.sql`), atomare Idempotenz (`in_arbeit -> angenommen | abgelehnt | unklar`) mit `timingSafeEqual` gegen Doppelklick und 2-Worker-Rennen. Nerede: `routes/mail-senden.js` (und A5 Systemmails).
- Neu `api-backend/routes/mail-senden.js`: `pruefeMailSendenEingabe`, `createMailSendenRouter` (`POST /api/mail/senden`, gemountet in `server.js`). Niye: ein gemeinsamer Sendeweg für SaaS & Box über `mailKanal({ zweck: 'dokument' })`, `requireTLS`, fail-closed DNS-Pinning im SaaS, Adressen als Objekte, Praxis-SMTP owner-only; `/api/gmail/send` bleibt 1 Version für alte Tabs.
- Geändert `api-backend/lib/mail-vorlage.js`: `absenderDomain` unterstützt jetzt auch Adressobjekte `{ name, address }` für saubere Message-IDs.
- Erweitert `module/mail-entwurf.js`: `neuerMailSchluessel`, `composeMailEinbinden` (übernimmt `#composeSendBtn` aus `dashboard.js`, −48 Zeilen in `dashboard.js`, schreibt keine Texte mehr in `email_logs`, erzwingt neuen Schlüssel nach `unklar`). `tools/box-abnahme-mail/abnahme.mjs` um `/api/mail/senden` und `/booking-request/decline` erweitert.
- Status: lokal vorbereitet (Worktree `mail-a1`, SQL-Entwurf unnummeriert, kein Live-Apply/Push).

### 06.12.2026 · Atomarer Storno-Link & Serienauswahl (`api-backend/booking/cancel-request.js`, `server.js`, `booking-request.js`, A3)
- Geändert `api-backend/booking/cancel-request.js`: `cancelRequestBookings` auf die atomare RPC `cancel_booking_request_atomic` (unnummerierter Entwurf `db/entwuerfe/cancel_booking_request_atomic.sql`) umgestellt inkl. 3× Retry bei `PHYSIO_SOURCE_OWNER_BUSY`/`40001`; neu `anfrageBookingIds` und `ladeStornoVorschau` (rein lesend gegen Mailscanner, identische 8 Absagbarkeits-Blocker wie der RPC, PHI-frei, nutzt `berlinLocal` aus `booking/status.js`).
- Neu in `api-backend/server.js`: `POST /api/booking-request/cancel-preview` (in `OEFFENTLICHE_PATIENTEN_PFADE`, `Cache-Control: no-store`, Token-Check vor Status gegen S-75#2-Orakel) und erweitertes `POST /api/booking-request/cancel` (`booking_ids[]` optional).
- Geändert `booking-request.html` + `booking-request.js`: `<meta name="referrer" content="no-referrer">`, sofortiges `history.replaceState` zum Entfernen des Tokens aus der URL, `handleCancelFlow` mit rein lesender Vorschau, `404`-Fallback und expliziter Serienauswahl (nichts vorausgewählt).
- Status: lokal vorbereitet (Worktree `mail-a1`, SQL-Entwurf unnummeriert, kein Live-Apply/Push).

### 03.12.2026 · Ehrlicher Mail-Versandstatus (`api-backend/lib/mail.js`, `server.js`, `routes/dokument-mail.js`, `module/`, A2)
- Neu in `api-backend/lib/mail.js`: `mitTimeout`, `normalisiereMailFehlerCode`, `istUnklarerMailFehler`, `sendeMailEhrlich`. Niye: Fire-and-Forget bei `/approve`, `/decline`, `/offer` durch zeitbegrenzten Versand mit ehrlichem Status (`angenommen`, `nicht_gesendet`, `unklar`, `nicht_eingerichtet`, `keine_adresse`), Kopiertext (`mailEntwurf`) und `transport.close()` in `finally` (`O-83`) ersetzen; `createSMTPTransport` reicht Timeouts auch im Env-SMTP-Zweig durch. Nerede: `server.js` (`/booking-request/approve`, `/decline`, `/offer`, `/message`), `routes/dokument-mail.js` (`/dokument/therapiebericht`, `/dokument/rechnung`).
- Geändert `api-backend/routes/dokument-mail.js`: `/dokument/therapiebericht` schreibt ohne echten Versand bei Mail/Fax keine unveränderliche Zeile in `therapieberichte` und setzt `bericht_status` nicht auf `erledigt`; erst `manuell_vermerken: true` legt den Aktenvermerk an (`verschluesselt: true` bei Mail bleibt erhalten).
- Neu in `module/mail-entwurf.js`: `mailStatusText`. `mailEntwurfOeffnen` kennt Kontext `unklar`/`nicht_gesendet`/`nicht_eingerichtet` und hängt jetzt auch im SaaS an `globalThis` (nur `composeMailVorbereiten` bleibt Box-exklusiv).
- Verschoben aus `dashboard.js` nach `module/anfrage-bearbeiten.js`: `sucheAlternativTermine`, `oeffneAnfrageAblehnen` (plus intern `meldeMailNachAktion`). Niye: ehrliche Status-Toasts + Kopierdialog ohne Wachstum von `dashboard.js` (−110 Zeilen).
- Status: lokal vorbereitet (Worktree `mail-a1`, nicht gepusht).

### 01.12.2026 · Terminanfragen: gemeinsame Annahme und Angebotsregel (`api-backend/booking/`, A1)
- Neu: `anfrageCommit` (`anfrage-commit.js`). Niye: Termine anlegen und Anfrage abschließen in einer Transaktion, ein Weg für beide Annahmen. Nerede: `approve`, `accept-offer`.
- Neu: `angebotToken`, `angebotOffen` (`status.js`). Niye: Angebotslink und Regel „Angebot offen“ (pending + Zeitpunkt + 14 Tage) an einer Stelle; nicht noch einmal schreiben. Nerede: `offer`, `accept-offer`, `/list`, `toPublicStatus`.
- Neu: `vorhandeneAkte`, `akteNachAnnahme` (`lead-aus-anfrage.js`). Niye: erst nur suchen, eine neue Akte erst nach erfolgreicher Annahme anlegen. Nerede: `approve`, `accept-offer`. Die Auto-Annahme in `/create` nutzt weiter `leadAusAnfrage`.
- Neu: `sitzungszahlGueltig` (`public-guards.js`). Niye: gemeinsame Regel für die Sitzungszahl (1–99, Text nur 1–2 Ziffern). Nerede: `/create`, `from-request.js`. `/update` behält die eigene Prüfung (Kopie-Kandidat, nicht entschieden).
- Status: lokal committet und auf der Karte, nicht gepusht (Stand 01.12.2026).

### 01.12.2026 · Befund-Auftrag A1–C4 (Worktree `befunde-a1-d`, noch nicht committet)
- `module/patient-termine.js` `ladeTermineJePatient` — Niye (A1): Termine je Patient per POST-RPC `termine_je_patient` (Entwurf `db/entwuerfe/0139_termine_je_patient.sql`, SECURITY INVOKER), keine Telefonnummern mehr in der GET-URL. Nerede: `dashboard.js` `loadLeads` (Patientenliste + Verlauf im Patientenformular). Nachbarn `ladePatientTermine` (gleiche Datei), `ladeNaechsteTermineJePatient`, `ladeKommendeTermineDesPatienten` lesen `bookings` direkt für andere Zwecke — Familie, keine Kopie; bei weiterer Patienten-Terminliste zuerst diese prüfen.
- `sentry-init.js` `ohneQuery` + `crumbOhneQuery` — Niye (A1-Zusatz): Query aus fetch/xhr-Breadcrumbs entfernen. Nerede: Sentry-Init.
- `module/verordnung-fristen-laden.js` `ladeErsteErbrachteEinheiten` — Niye (A2): erste erbrachte Einheit je VO ohne `behandlungsbeginn` (liest `prescription_sessions` + `podologie_behandlungen`), nur Anzeige. Nerede: `ladeUeberblickAnsicht`, `loadPhysioRezKpis`.
- Geändert `module/sitzungsfortschritt.js` `pruefeVerordnungsfortschritt` (A2): schreibt `prescriptions.behandlungsbeginn` nach (nur wenn leer oder später). Gegenstück Podologie: `leiteBehandlungsbeginnAb` (`module/behandlungsbeginn.js`) — getrennte Sitzungsmodelle, Katmanlama. Achtung Regelunterschied auf demselben Feld: Podologie überschreibt auch mit einem späteren Datum (z. B. nach Storno der ersten Behandlung), Physio nur mit früherem. Offen für Rückfrage, nicht entschieden.
- `module/ueberblick-listen.js` `anfrageLeistungText` — Niye (A3): eine Leistungsbeschriftung für Überblick und Panel Termin-Anfragen (ersetzt zwei Stellen).
- `api-backend/booking/lead-aus-anfrage.js` `leadAlsGebuchtMarkieren` — Niye (A3): Akte erst nach angelegtem Termin auf `booked` (`leads:update`). Nerede: `server.js` Auto-Annahme, approve, accept-offer.
- `module/anfragen-auto-annahme.js` `mountAutoAnnahme`, `autoAnnahmeAnzeige` — Niye (A4): Schalter „Automatisch akzeptieren“ aus `dashboard.js` gezogen, Zustand eindeutig (`profiles:update`). Nerede: Panel Termin-Anfragen.
- `module/termin-konflikte.js` `konfliktAnzeige` — Niye (B4): Konflikttext der Terminmaske mit Bezug „Gewählte Zeit“. Geändert `module/termin-fehler.js` `zeigeTerminFehler(text, pruefe)` — Pflichtfeld-Fehler verschwindet nach Korrektur; `module/tageszentrale-logik.js` `terminStartFuerTag(lueckenBekannt)`. Nerede: `dashboard.js` Terminmaske.
- Geändert `module/widget-guards.js` `pruefeOeffentlichePatientAngaben` (C4): prüft Geburtsdatum.
- Karte: erzeugt 01.12.2026 (6265 Einträge), alle neuen Namen drauf. Status: geschrieben, nicht committet.

### 25.11.2026 · Bekçi-Ajan: Quellen-Faz 3 + Kostenträger-Kutu-Zwilling (`tools/bekci-ajan/`, `tools/kostentraeger-*`)
- Niye: Kaynak bekçisi (`bekci-quellen.yml`) yeni resmî belgeyi indirip ajan kararını sıkı şemayla değerlendirsin; aynı konu ikinci vaka açmasın. Kostenträger seed'i kutu için deterministik üretilsin, Kemal'e yalnız eşik aşılınca vaka gitsin.
- Neu: `belge-indir.mjs` (`indir`, `htmlToText`, `tespitEtTur`, `normalizeLink`) · `quellen-bewerten.mjs` (`bewerte`, `kararGecerliMi`, `quellenBefundIz`) · `iz.mjs` (`iz`, `kararlıStringify` — ortak parmak izi, preise/quellen/kostentraeger-bewerten üçü kullanıyor) · `kostentraeger-bewerten.mjs` (`bewerte`, gkv-302 eşikleri) · `tools/kostentraeger-kutu-seed.mjs`.
- Geändert: `tools/quellen-waechter.mjs` → `lauf().befunde`, `--json`, `uebernehme()` (Kemal ✅ → yalnız vakadaki linkler "bekannt"). `tools/kostentraeger-annahmestellen-laden.mjs` → `synchronisiere()`, `sqlClient()`, `ladeAusgaben()` + `tools/kostentraeger-ausgaben.json`; yükleyici her Postgres'e (kutu ikizi) karşı koşar, ilk kullanıcı `kostentraeger-kutu-seed.mjs`. `tools/check-onprem.sh` Kostenträger-Seed kapısı (O-118).
- Nerede: `bekci-quellen.yml`, `bekci-kostentraeger.yml` (prova modu dahil).
- Küçük ikizler (kopya değil, karar gerektirmez): `gecerliTarihMi` preise-/quellen-bewerten'de birebir aynı 5 satır; `sha256` üç dosyada (dogrula, kostentraeger-bewerten, onprem-manifest); `envLesen` empfaenger-zertifikat-laden ile ikiz. `kararGecerliMi` iki dosyada aynı adla ama şemaları farklı — katman, kopya değil. Bir dahaki dokunuşta `gecerliTarihMi` `iz.mjs`'e taşınabilir.

### 24.11.2026 · Analysegespräch: Verfügbarkeit serverseitig (`api/demo-booking.js`)
- Niye: Terminbuchung auf praxura.de wieder aktiv. Kemals Regel (Di geschlossen, Fr 13–16 geschlossen, keine Abendtermine) stand nur im Client (`demo-booking.html` `CONFIG.availableDays/timeSlots/blockedRanges`); ein direkter API-Aufruf hätte einen Dienstagstermin anlegen können.
- Neu: `isBookableSlot(date, time)` + Konstante `SLOT_TIMES`. Nerede: Anfang von `handleCreate` und `handleReschedule`, 400 bei unzulässigem Slot.
- Bewusste Zwillinge (Client/Server, wie `imZeitfenster` 04.11.): nicht zusammenlegen, gemeinsam ändern — beide Dateien tragen einen Hinweiskommentar.
- `demo-booking.html` init: wählt den ersten freien Tag automatisch; nutzt vorhandene `isAvailableDate` + `selectDate`, keine neue Funktion.

### 07.11.2026 · Physio-Abrechnung: Paket-Hash und Readback-Bindung (`api-backend/billing/api/artefakt-registry.js`, Commit `1f2508d2`)
- Niye: Die Readback-Quittung soll an den Paket-Hash gebunden sein. Der Hash kommt aus PostgreSQL (`physio_v1_hash`), weil `JSON.stringify` nicht die jsonb-Kanonisierung ist. Ein JS-Nachbau des Hashs wäre ein zweiter, abweichender Vertrag, deshalb keinen schreiben.
- Neu: `berechnePhysioPaketHash({db, paket})`. Geändert: `reserviereUndLadeHoch(…, physio)` nimmt optional `{generation, packageSha256}`. Die Quittung kommt erst nach Upload, Readback und Fachprüfung (`pruefeReadback` ist dann Pflicht).
- Nerede: bisher nur in `physio-publikation-rpc.test.js`, und dort nur der `physio`-Parameter. `berechnePhysioPaketHash` hat zum Zeitpunkt der Notiz keinen Aufrufer, auch keinen Test. Die Physio-Publikation ist gesperrt und nicht aktiviert.
- Grenze der Karte: RPCs, die über den Wrapper `physioRpc` laufen, erscheinen nicht in `rpcs[]`. Wer `physio_v1_hash` sucht, sollte zusätzlich roh greppen.

### 05.11.2026 · Physio-Pilot M6: Sondertag-Sperre vor den Rückfragen (`module/raum-auswahl.js`)
- Niye (canli-test 05.11., Melih GO): Erst wurde „kein Arbeitstag“ bestätigt, danach kam die Sondertag-Sperre. Die Sperre läuft jetzt VOR den „Trotzdem eintragen?“-Rückfragen (Vergangenheit, Arbeitszeit).
- Neu: `sondertagGesperrt(startIso, id=null)`, aus `terminWarnungen()` herausgelöst, Export über `module/planung-bruecke.js`. Regel wie Migration 0106: Ein Bestandstermin mit unveränderter Startzeit bleibt frei. Nerede: `dashboard.js` Termin speichern (vor der Vergangenheitsprüfung) und `terminWarnungen()` selbst.
- Geändert: `ABSAGE_GRUENDE` (`module/absagegrund-modal.js`) hat den neuen Eintrag „Praxis geschlossen (Sondertag)“.

### 04.11.2026 · Physio-Pilot M4: Zeitfenster am Standort (Migration 0109)
- Niye (Melih 04.11.): „Mo 8–12 A, 14–18 B“, der Standortplan galt bisher nur tageweise.
- Neu: `imZeitfenster()` + `zeitInMinuten()` (interner Helfer `geltendeZeilen()`), absichtlich identische Kopien in `module/standort-plan-regel.js` und `api-backend/lib/standort-plan.js` (Frontend/Backend; nicht zusammenlegen, gemeinsam ändern, Vektoren `module/standort-plan-vektoren.json`). `planErlaubt(…, zeit)` (`api-backend/lib/standort-plan-laden.js`) nimmt optional `{start|vonMin, dauerMin}`. Nerede: `server.js` getAvailableSlots · batch-create · batch-create-explicit · KI-Serie.
- `module/standort-plan.js`: `fensterAusZeilen`, `fensterFehler`, `fensterListeHtml`. `planAenderung` liefert zusätzlich `aendern`, d. h. UPDATE statt Insert, wenn sich nur die Zeit ändert.
- Doppel: `minutenVon()` in `standort-plan-laden.js` macht dasselbe wie `zeitInMinuten` aus `./standort-plan.js` (schon importiert), ist aber lockerer (einstellige Stunde, keine Bereichsprüfung) → ersetzen. Ältere Zeit→Minuten-Helfer (`timeToMins`/`timeToMinsLocal` in `server.js`, `min` in `dashboard.js`) sind älter und ohne Prüfung; nicht Teil dieser Änderung.

### 04.11.2026 · Physio-Pilot M6: Termine am Sondertag (`module/sondertag.js`)
- Niye (Kemal): bestehende Termine am ganztägig geschlossenen Sondertag rot zeigen, neue sperren.
- Neu: `terminAmSondertag(termin, tage)` (gilt, wenn nicht cancelled/no_show) · `markiereSondertagTermine({wurzel, tage})` (färbt `.dv-booking-block`/`.month-event-pill` über `_termin`). Nerede: zuerst `module/planung-bruecke.js` → `mountSondertagAnzeige`.
- ~~`berlinTag(zeitpunkt)`~~: Doppel zu `alsBerlinDatum` (`module/berlin-datum.js`) → am 04.11.2026 vor dem Commit durch Import ersetzt, nicht eingeführt.
- Geändert: `terminWarnungen()` (`module/raum-auswahl.js`) sperrt am Sondertag (Toast) statt Rückfrage; `raumBuchungsFehler()` (`api-backend/lib/raum-automatik.js`) übersetzt den DB-Fehler „Praxis geschlossen (Sondertag)“ (Migration 0106).

### 03.11.2026 · Raumdetails und ausstattungsbasierte Raumzuordnung
- `module/raum-details.js`, `module/leistungs-raum.js`, Raumverwaltung/-auswahl und `api-backend/lib/raum-automatik.js`: Beschreibung und vorhandene Ausstattung je Raum erfassen, benötigte Ausstattung in beiden Leistungseditoren pflegen, manuelle Vorschläge und Vorabprüfung sämtlicher Leistungs-IDs bereitstellen. Erste Nutzung: Verfügbarkeit → Räume, Leistungen und Terminplanung. Die zentrale DB-Automatik in Migration0104 weist neue Buchungen standort-/mandantgerecht zu; lokale Migrationen sind keine Live-Freigabe. Bestehende manuelle Auswahl bleibt möglich.

### 01.11.2026 · K10 Standort + Spalten-Kapi
- `standortAuswahl`, `fremderStandortName` (`module/start-aufgaben.js`). Niye: Aufgaben waren standortuebergreifend gemischt; Kemal: standortgebunden, bei Mehrstandort zuweisbar. Nerede: Aufgaben auf der Übersicht. Kein gemeinsamer Standort-Picker vorhanden (fonksiyon-ustasi), Kandidat fuer spaeter neben den Dropdowns in `dashboard.js`.
- `tools/check-select-spalten.mjs` + `.sh`. Niye: K10-Abfrage auf nicht vorhandene Spalte blieb unbemerkt. Nerede: `.githooks/pre-commit`; `--alle` prueft das ganze Repo.

### 01.11.2026 · K8 Vorauswahl der Verordnung (`module/physio-befund-logik.js`)
- Neu: `standardVerordnungId(verordnungen)`. Niye: suchte den Status `active`, den es in `prescriptions` nicht gibt, `in_therapy` fehlte; laufende VO wurde übergangen, auch stornierte konnte vorausgewählt werden. Nerede: Physio-Befund, Formular öffnen.

### 01.11.2026 · K10 Patientensuche repariert (`module/start-aufgaben.js`)
- Neu: `patientenSucheOptionen(ctx)`. Niye: die eigene Abfrage verlangte `leads.birth_date` (gibt es nicht), der Fehler wurde verschluckt, die Suche fand nie jemanden; ausserdem ohne bizScope und mit eigenem Matcher.
  Nerede: Aufgaben auf der Übersicht. Abfrage, Treffer und Anzeige kommen jetzt aus `dashboard.js` (`bizScope`, `patientMatchesQuery`, `displayNameWithBirth`).

### 31.10.2026 · Physio-Pilot P1: Zusagen aus dem Gespräch (9d04c428..fa10c72d)
- Niye (alle): im Gespräch dem P1 zugesagt (`Physio/PILOT-PLAN.md`).
- K9 `module/rechnung-mail.js` + `api-backend/lib/rechnung-pdf.js` + `lib/gmail-senden.js`. Nerede: Rechnung-Ansicht, passwortgeschütztes PDF.
  `/api/gmail/send` läuft jetzt auch über `gmail-senden`.
- K7 `module/patient-dokumente.js`. Nerede: Patientenkarte, Reiter „Dokumente".
- `module/fax-einstellungen.js` + `lib/fax-adresse.js`. Nerede: Einstellungen, Fax-to-Mail, nur Box.
- K6 `module/formular-editor.js` + `module/formular-unterschreiben.js` + `routes/formular-signieren.js`.
  Nerede: Einstellungen „Eigene Formulare", Unterschrift am Patienten und im Kiosk.
- K8 `module/physio-befund.js` + `module/physio-befund-katalog.js`. Nerede: Akte; ROM/MFT/NRS nur in `messreihen`, kein zweiter Messwert-Ort.
  Therapiebericht bekam dafür einen Physio-Zweig.
- K10 `module/start-aufgaben.js`. Nerede: Übersicht.

### 31.10.2026 · K3: ICD↔DG-Prüfung (`module/verordnung-regeln.js`, 4077644b)
- Neu: `icdInBereichen(code, ranges)` — liegt ein ICD in `diagnosegruppen.icd_ranges` ("M40-M54", "M95", "F45.4")?
  Niye: ICD↔DG-Abgleich in Physio. Nur Warnung (gkv-302): `icd_ranges` ist keine amtliche Quelle.
  Nerede: `module/verordnung-pruefung.js` Abschnitt 3b, Code `ICD_DG_UNTYPISCH`; Regelsatz trägt dafür `icd_ranges`
  (`verordnung-regelsatz-cache.js`). Erster JS-Bereichsabgleich, vorher nur SQL-RPC — ein zweiter wird nicht geschrieben.

### 30.10.2026 · K11: Physio-Katalogergänzung (`module/physio-katalog-migration.js`)
- Neu: Konstante `PHYSIO_KATALOG_ERGAENZUNG` (8 Positionen: X0205 X0204 X1501 X1517 X1530 X1531 X1534 X1302),
  in `dashboard.js` per `.physiotherapy.push(...)` an `GKV_LEISTUNGSKATALOG` gehängt → `autoSeedGkvServices()` sät sie.
  Niye: Physio-Seed hatte kein MLD30, keine Kompressionsbandagierung, kein Wärme/Kälte/Elektro — jede Praxis legte sie
  von Hand an (`Physio/PILOT-PLAN.md` K11). Auswahl `physio`-Ajan; Gruppenpositionen bewusst draußen (kein Gruppentermin).
  Kein neuer Mechanismus: vorhandener Katalog + vorhandener Seed. Test prüft Preis/Code gegen `physio_positions.js`.
  Nerede: Physio/praxis-Sektor beim Laden, `loadServices` → `autoSeedGkvServices`.
  Offen (fortschritte/2026-10-30.md): Seed sät gelöschte GKV-Leistungen neu; Preise in drei Kopien
  (`GKV_PRICES`, `GKV_LEISTUNGSKATALOG`, `physio_positions.js`).

### 30.10.2026 · K4: KI-Freitext im Jeton-Modus, Mail-Assistent in der Box (`api-backend/ai/`, `module/lead-suche.js`)
- Keine neue Funktion, geändertes Verhalten. Test: `api-backend/ai/k4-jeton-freitext.test.js`.
- `ki-schema`: Freitext-Tor ist nur noch `allowFreeText` (Jeton eingeschlossen). Niye: Gründerentscheidung, Mail-Assistent soll in der Box laufen.
- `ki-gateway`: Rückfrage-Prüfung läuft jetzt in jedem Modus. Niye: die Sicherheit des Jeton-Freitexts hängt daran.
- `getKiConfig`/`requestKiTask`: Modus-Bedingung entfernt.
- `initLeadSuche`: Box-Zweig löscht die B2B-Karte nicht mehr, blendet nur die Gmail-Felder aus. Nerede: Box-Dashboard.
- `checkB2bSetup`/`checkB2cSetup`: überspringen bei `IST_KUTU` das Einrichtungs-Tor.

### 30.10.2026 · KG-ZNS-Zertifikate + Deckung Kinder → Erwachsene (`module/physio-katalog-migration.js`, a5c181f6)
- Neu: `zertifikateMitDeckung(zertifikate)`. Niye: die Zertifikatsprüfung ist ein reiner Gleichheitsvergleich; das Kinder-KG-ZNS-Zertifikat
  deckt dieselbe Methode bei Erwachsenen mit ab (Anlage 7 Nr. 3/4), umgekehrt nicht. Damit die Prüfung unverändert bleibt, wird das
  gedeckte Zertifikat als zweite Zeile mitgespeichert. Nerede: `dashboard.js` `loadEmpCertificates`, Speichern-Button.
- Erweitert: `ZERTIFIKAT_PFLICHT` um die KG-ZNS-Werte je Methode (Migration 0090) — schließt den unten genannten offenen Punkt.

### 30.10.2026 · Physio-Zertifikatspflicht an Leistungen (`module/physio-katalog-migration.js`, be6c9ad6)
- Neu: Konstante `ZERTIFIKAT_PFLICHT` (Position → Zertifikat, MT/MLD/KGG) + `zertifikatPatches(services)`; `migrierePhysioAltlast()`
  wendet sie mit an, `autoSeedGkvServices()` (`dashboard.js`) schreibt `required_certificate` schon beim Seed.
  Niye: die vorhandene Zertifikatsprüfung (`dashboard.js` Buchungswarnung + `module/abrechnung-auswahl.js` Stop) griff nie,
  weil `services.required_certificate` bei den vorgefertigten Physio-Leistungen leer war → MT/MLD/KGG ohne Zertifikat still
  gebucht, Absetzungsrisiko. Kein neuer Prüfweg — nur die Daten, die der bestehende Prüfweg erwartet.
  Nerede: Physio-Sektor beim Laden, `loadServices` → `migrierePhysioAltlast`.
  Offen: KG-ZNS-Werte fehlen im CHECK `services_required_certificate_check` — eigene Aufgabe (`Physio/PILOT-PLAN.md` K2).

### 27.10.2026 · Ergänzend mitbuchen + Doppelbehandlung-Terminziel (967758a5, 9669380b)
- Neu: `module/ergaenzend-mitbuchen.js` → `ergaenzendMitbuchen({rx, bereitsErbracht})` + `bucheErgaenzendMit(supabase, rxId, bookingId)`.
  Niye: nach 0089 wird das ergänzende Heilmittel je Sitzung über `ergaenzend_erbracht` abgerechnet; ohne Extra-Klick
  bis zur verordneten Menge automatisch markieren. Nerede: `dashboard.js` `markPrescriptionSession`, bei Status
  'done' vor `pruefeVerordnungsfortschritt`.
- Neu: `module/sitzung-abgleich.js` → `terminZiel(anzahlEinheiten, doppelbehandlung)`. Niye: Doppelbehandlung
  1 Termin = 2 Einheiten (HeilM-RL §12 Abs. 8 S. 6); Sitzungszeilen und „fertig"-Entscheidung halbieren sich.
  Nerede: `gleicheSitzungenAb` (3 Aufrufer reichen `doppelbehandlung` durch) und `sitzungsfortschritt.js`
  `pruefeVerordnungsfortschritt`.

### 27.10.2026 · Physio-Leistungszeilen (`api-backend/billing/codes/physio-leistungszeilen.js`, 1f204f82)
- Neu: `physioLeistungszeilen(rx, sessions)` + Konstante `HAUSBESUCH_POSITION`. Niye: Physio-§302 schrieb je Sitzung
  nur `heilmittel_position`; ergänzendes Heilmittel, Hausbesuch-Pauschale (X9950/X9951/X9922) und Doppelbehandlung
  (Anzahl 2) wurden nicht abgerechnet. Eine Quelle, damit DTA und ZU-Beleg aus denselben Zeilen rechnen.
- Verwendung: `abrechnung.routes.js` `mapPrescriptionToDtaShape` (sessions) und `billing/zuzahlung/erbrachte-sitzungen.js`
  `ladeErbrachteSitzungen` (Physio-Zweig; Anzahl 2 → zwei Zeilen). Podologie-Gegenstück: `hausbesuch-regeln.js` +
  `flacheBehandlungen` — eigenes Sitzungsmodell, bewusste Parallele, keine Kopie zum Zusammenlegen.

### 26.10.2026 · Unterbrechungsgrenze nach Fachbereich (`module/frequenz-pruefung.js`, 05188181)
- Neu: `unterbrechungsGrenze(istPodo, soll)` + Konstante `UNTERBRECHUNG_TAGE_HEILM_RL = 14`. Niye: Physio/Ergo/Logo
  liefen mit unbelegten 84 Tagen; HeilM-RL §16 Abs. 4 S. 1 = 14 Kalendertage. Podologie bleibt bei 84 (Vertrag §7 Abs. 7).
  Erster Schritt der Physio-Feinabstimmung.
- Verwendung: in `pruefeFrequenz()` → an `bewerteAbstand(…, grenze)` und `baueMeldung` übergeben. `bewerteAbstand`
  hat neuen 5. Parameter `grenzeTage` (Default 84, rückwärtskompatibel). Karte: bereits in 4c644a6f erfasst.

### 11.10.2026 · Einbettbares Termin-Anfrage-Widget (`widget/`) + `/api/booking-request/status|praxis` (noch nicht committet)
- `widget/` (booking-widget.js/.logic.js/.mock.js, embed.js) — Termin-Anfrage als Script-Tag auf der Website der
  Praxis, ohne Login, **ohne Supabase-Client im Browser**. Niye: `booking-request.html` hängt an `supabase-config`
  und ist nicht einbettbar. Zuerst gedacht für Beta-Praxen (Podologie zuerst); SaaS über `praxura.de/widget/embed.js`,
  Box über eigene Adresse. ⚠️ **`widget/` steht nicht in `SCAN_ROOTS` von `tools/funktionskarte.mjs` — die Karte
  sieht diese Dateien heute nicht** (nur die Backend-Hälfte ist erfasst).
- Bewusst **nicht** wiederverwendet: `calendar-widget.js` (Dark-Theme, Fremdseite braucht Eigenständigkeit),
  `booking-request.js` (Supabase-Importe). Wiederverwendet: `module/einwilligung-texte.js` `renderTerminDatenschutz`.
- `api-backend/booking/status.js` `requestToken` / `tokenMatches` — **derselbe HMAC wie Storno-Link und
  cancel-Prüfung** (ein Mechanismus Anfrage↔Patient). `toPublicStatus` — bewusst knappe Antwort (legal-de 11.10.,
  Art. 5(1)(c)). `berlinLocal` — UTC → Berliner „YYYY-MM-DDTHH:mm".
- `api-backend/booking/html-escape.js` `escHtml` / `mailBetreff` — guvenlik S-53: Patientenangaben aus öffentlichen
  Formularen nie roh in Mail-HTML/Betreff. Erste Nutzung: Auto-Approve- und Praxis-Benachrichtigungsmail in
  `/booking-request/create`.
- `/booking-request/create` mit `source: 'widget'`: nie Auto-Approve (S-54), Tagesdeckel 100/Praxis (S-55),
  Antwort trägt jetzt `token` (für beide Quellen).
- **Offene Dubletten-Fragen (fonksiyon-ustasi 11.10.2026, Entscheidung beim Nutzer):** (1) `requestToken` neben drei
  Inline-HMAC-Kopien in server.js, Vergleich einmal `timingSafeEqual`, einmal `!==`; (2) `/praxis`-Abbildung ist
  eine Inline-Kopie von `module/termin-rechtstexte.js` `praxisAngabenAus` (inkl. „vollständig"-Regel), mit
  schwächerer https-Prüfung als `httpsUrl`; (3) Eingabe-Regeln nur clientseitig und zwischen Widget und
  `booking-request.js` verschieden; (4) Kleinkram: `NICHT_EINGERICHTET` wortgleich kopiert, `berlinLocal` gehört
  neben `lib/berlin-tag.js`, `UUID_RE` (10. Kopie, nicht lohnend).
- **Nachtrag 12.10.2026 · Widget-Erweiterung (noch nicht committet).** Niye: Inhaber wollte Anliegen-Auswahl,
  Wochentage + Tageszeit statt Datum, freiwillige Texte; **die Praxis legt den Termin erst beim Bestätigen fest.**
  `widget/booking-widget.logic.js` (Schritte, `pruefeSchritt1-3`, `buildPayload`, `validateName`/`validateContact`),
  `api-backend/booking/widget-guards.js` (`pruefeWidgetAnfrage`, `baueWidgetNotiz`, `bereinigeFreitext` — Server baut
  die Notiz nur aus festen Optionen), `module/anfrage-anliegen.js` vierte Karte `unsicher`. `server.js`:
  `/create` speichert bei `source: 'widget'` `preferred_date/_time = null`; `/approve` lehnt ohne Datum+Uhrzeit mit
  400 ab (sonst legte `createBookingsFromRequest` den Termin auf „jetzt"); `/praxis` neu. Erste Nutzung: Widget.
  **Dubletten (Entscheidung beim Nutzer):** `ANLIEGEN`/`TAGE`/`TAGESZEITEN` doppelt in `widget-guards.js` (Server,
  Objekte) vs. `module/anfrage-anliegen.js` + `logic.js` (Arrays) — Parität nur per
  `widget/widget-listen-parity.test.js`; `validateName`/`validateContact`/E-Mail-Regex in `logic.js` und
  `widget-guards.js` (gleiche Regex) und abweichend in `booking-request.js` (schwächere Regex, ohne `<>`).
### 11.10.2026 · PE-007 Nachtrag — geschlossene VO im Termin-Fenster (dd6b208e)
- `setzeSitzungenKopf(geschlossen)` (`module/termin-panel.js`). Niye: başlık „Aktive Verordnung" abgerechnet/storniert
  VO'da rozetle çelişiyordu; kilit cümlesi hiç gösterilmeyen bir listede duruyordu (podoloji PE-007 Nachtrag).
  Nerede: `zeichnePodoEinheiten` (`module/podo-einheiten.js`) `rxGeschlossen(vord)` ile çağırır; `zeigeSitzungenArbeit` /
  `zeichneSitzungenLeer` sıfırlar.
- Değişti: `frageFolgetermin({alleVerbraucht, abrechnungStatus})` (`podo-tag-zusatz.js`) — yalnız laufende VO'da sorar.
  Einheitenblock'taki Leistungen düğmesi `aufBehandlungen(patientId, {vordId, datum})` — bağlı VO'yu açar (yalnız patientId değil).

### 10.10.2026 · KHS 10. tur a–d — Zähler = dokumentierte Einheit, Kasse/VersNr nur auf Kassenbelegen, RX_FELDER überall, Speichern-Text (c6afd9ae)
- `module/verordnung-termine.js` `podoBelegung(verordnet, termine, behandlungen, alsTag)` + `ladeVerordnungsBehandlungen`.
  Niye: gkv-302 hükmü — **verbraucht = dokümante Einheit, termin değil** (T33: kart 0/2, Akte 1/2 gösteriyordu).
  Kullanım: `module/termin-verordnung.js` `rendereVeroKarten` rozeti + `waehleVerordnung` „Noch X offen";
  `module/podo-einheiten.js` `einheitenPlan(vordId)` (→ `zeichnePodoEinheiten`).
  `terminZaehler` yalnız `module/verordnung-detail.js`'te kaldı — orada „belegt = vergebene Termine", **ayrı kavram,
  kopya değil.** Sayım için üçüncü bir sayaç yazılmaz; bu ikisinden biri çağrılır.
- `istBehandlungseinheit` + `POD_BEHANDLUNGSPOSITIONEN` `module/verordnung-uebersicht.js`'ten `module/verordnung-termine.js`'e
  taşındı (hafif modül, döngü yok); `verordnung-uebersicht.js` geriye dönük **re-export** ediyor.
- `module/bg-angaben.js` `mitKassenfeldern(invoiceType)`. Niye: legal-de — Kasse/VersNr yalnız `gkv`/`zuzahlung`
  belgesinde. Kullanım: `empfaengerSnapshot` + `module/rechnung-ansicht.js` snapshot'sız eski yol.
  **Sunucu aynası:** `api-backend/lib/rechnung-snapshot.js` (satır içi koşul, „Spiegel von" yorumu) — biri
  değişirse diğeri de.
- `module/rechnung-speichern.js` `setzeSpeichernText(btn, vorhanden)`. Niye: mevcut fatura açılınca `invSaveBtn`
  hâlâ „Rechnung erstellen" diyordu → mevcutta „Änderungen speichern". Kullanım: dashboard.js `resetInvEditor` /
  `openInvEditor` / `saveInvoice`. Düğme metnini yazan tek yer budur.
- **Yeni fonksiyon değil (c):** `module/termin-verordnung.js`, `module/termin-folge.js` ve dashboard.js aktif-Verordnung
  sorgusu artık `${RX_FELDER},prescription_sessions(...)` — elle yazılmış üç kolon listesi kalktı (`rezeptart`
  eksikti). Koruyucu test: `module/termin-laden.test.js`. Termine bağlı yeni bir Verordnung sorgusu `RX_FELDER`
  kullanır, kendi listesini yazmaz.

### 10.10.2026 · Selbstzahler/Privat/BG: Behandlung ohne Arzt-Riegel und ohne Positionsnummer (efbb2dd0)
- **Yeni fonksiyon yok — davranış değişti.** Niye: canli-test T33 P1 + podoloji hükmü 10.10.2026 — kilit bir GKV
  sözleşme kuralıdır; Selbstzahler'de hekim ve HPNR yoktur, o yüzden kilit orada anlamsızdı.
- `module/podo-arztangaben.js` `behandlungGesperrt` + `module/arztangaben-banner.js` `sperreBannerText` (yeni
  parametre `rezeptart`) + `module/verordnung-detail.js` „Unterschrift fehlt" rozeti: **yalnız Kasse**. İkisi de
  hâlâ aynı metin kaynağını çağırır (`sperreTextAusLage`) — ikinci bir kilit metni yazılmadı.
- `module/podologie-abrechnung.js` kaydet yolu: Kasse değil + Diagnosegruppe yoksa kodsuz Behandlung serbest;
  `diagnosegruppe` boşsa boş dizgi değil **NULL** yazılır.
- **Sunucu aynası DEĞİŞMEDİ:** `api-backend/billing/utils/arztangaben.js` `fehlendeArztangaben` yalnız
  „Bereit"/§302 yolunda çalışır. Ayna notu artık „Kasse için aynı" anlamındadır — ön yüz Selbstzahler'de
  serbest bırakıyor, sunucu Kasse yolunda eskisi gibi kilitliyor. Bu bir sapma değil, bilinçli ayrım; aynayı
  „eşitlemek" için sunucuya `rezeptart` istisnası eklenmez.

### 10.10.2026 · Geldzeile zeigt den Betrag der vorhandenen Rechnung — `ladeRechnungZurVerordnung` (67402613)
- `module/rechnung-zur-verordnung.js` `ladeRechnungZurVerordnung(supabase, rxId)` — bir Verordnung'un en yeni,
  iptal edilmemiş, ZU olmayan faturasını id + numara + tutarla döndürür (okur: `invoices`). Niye: canli-test T33
  P2 — fatura kaydedilince Behandlung'lar „offen" olmaktan çıkıyor, Termin-Aktionen Geldzeile tekrar „—"
  gösteriyordu. Kullanım: `module/rezeptinfo-geld.js` `verdrahteGeldzeile` (podoloji) → `euroZustand`
  `stand.rechnung` dalı.
- `sucheRechnungZurVerordnung` artık bunun **ince sarmalayıcısı** (tek sorgu, iki çağıran). „Bu Verordnung'un
  faturası hangisi" sorusunu soran üçüncü bir sorgu yazılmaz — bu çağrılır.
- dashboard.js `updateInvForInsuranceType`: editör rozeti Selbstzahler'de „Selbstzahler-Rechnung" (satır sayısı
  aynı).

### 10.10.2026 · Verordnungsspalten am Termin aus einer Konstante — `RX_FELDER` / `RX_JOIN` (011deb4a)
- **Niye:** termine bağlı Verordnung kolonları beş yerde elle yazılıydı; `rezeptart` beşinde de eksikti ve
  Geldzeile Privat/BG reçetede GKV-Zuzahlung teklif ediyordu (canli-test P1, 4eb00e47). Kemal 10.10.2026 kararı:
  tek sabit, **yalnız Verordnung kolonları** — termin kolonlarına dokunulmaz.
- `module/termin-laden.js` `RX_FELDER` (39 kolon, birleşim kümesi; önce `termin-aktionen.js` içinde yerel `const`
  idi, oradan taşındı ve silindi) + `RX_JOIN` (`prescription_sessions(id,session_number,prescriptions(…))`).
  `TERMIN_SELECT` `RX_JOIN`'i gömer. Kullanım: dashboard.js `loadScheduleBookings` (takvim gün görünümü) ·
  dashboard.js `on('verordnungen:changed')` (yan panel yenileme) · `verdrahteAktionsPatientensuche` (panel hasta
  araması) · `ladeTerminVollstaendig` (termin tam yükleme) · `waehleVerordnungFuerPanel` (Verordnung sayfa
  çevirme / übernehmen). **Yeni bir termin→Verordnung okuması `RX_JOIN`'i import eder, dizgi yazmaz.**
- Niye birleşim, ortak küme değil: ortak küme `gueltig_bis`/`hinweise`'yi panelden düşürür ve „übernehmen"i
  bozardı. Ölçüldü (10.10.2026): 39 kolonun hepsi `prescriptions`'ta var, tabloda kolon bazlı GRANT yok, anon
  sayfaların hiçbiri bu tabloyu okumuyor. Bilinen bedel: gün görünümü termin başına 16 kolon fazla çeker
  (`heilmittel_items` jsonb dahil).
- Davranış farkı: panelde `gueltig_bis` ve `hinweise` artık ilk açılışta da dolu (önce yalnız sayfa çevirince).
- Koruma: `module/termin-laden.test.js` — içerik kilidi · kolonlar `db/SCHEMA.sql`'de var mı · elle yazılmış
  join yasak.
- Bilerek dışarıda (dar join, sabite bağlanmaz): dashboard.js Fahrtenbuch ve fatura listesi join'leri (2–5 kolon).
- **Açık aday — karar verilmedi:** `module/termin-verordnung.js` `zeigeVerordnungenFuerTermin` (termin maskesindeki
  Verordnung kartları) kendi 11 kolonluk listesini elle yazıyor ve **`rezeptart` yok**. Şekli farklı (doğrudan
  `prescriptions`, ters yönde `prescription_sessions`), bu yüzden bu turun kapsamına alınmadı. Kırık olduğu
  gösterilmedi; P1 ile aynı sınıftan. Kartlar ödeme türüne göre bir şey gösterecekse önce buraya bakılır.

### 10.10.2026 · Akte: Drucken-Menü an der Verordnungskarte, Verordnung-Häkchen im vorbefüllten Entwurf (cd4219f7)
- `module/rechnung-zur-verordnung.js` `druckenMenueHtml` + `verdrahteDruckenMenue` — „Drucken ▾" menüsünün **tek
  kaynağı** (HTML + aç/kapa/dış tıklama/öğe tıklaması). Önce `loadPatientDetailRezepte` içinde inline idi; o liste
  podolojide `display:none !important` ile gizli olduğundan menü podolojide ekranda yoktu. İkinci kopya yerine
  çıkarıldı. Kullanım: dashboard.js Rezeptliste + `module/verordnung-uebersicht.js` `karteHtml` (yalnız
  `deps.onBeleg` verilince). **Üçüncü bir Drucken menüsü yazılmaz** — bu ikisi çağrılır.
- dashboard.js `belegOeffnen(rxId, typ, leadId)` — menü öğesinin `oeffneRechnungZurVerordnung` / `oeffneBelegDruck`
  dağıtımı; deps dashboard.js değişkenlerine bağlı olduğu için orada. Çağıranlar: Rezeptliste +
  `renderPatientenkarte` deps `onBeleg`.
- `module/podologie-abrechnung.js` `ladePodVerordnung(sb, id)` + `_podState.nachgeladen` (Map), `findVord` üçüncü
  kaynak. Niye: `_podState` yalnız Podologie-Abrechnung paneli açılınca doluyordu; Akte'den „Rechnung" boş editöre
  düşüyordu. İlk kullanım: `oeffneRechnungZurVerordnung` opsiyonel dep, `podVerordnungVorhanden`'dan önce.
  ✅ (aynı gün, sonraki commit) Geldzeile yolu: `rechnungAusVerordnung` artık `await ladePodVerordnung` kullanıyor. Eski not: Geldzeile yolu nachladen yapmıyordu; panel hiç
  açılmadıysa `starteRechnungAusVerordnung` `if (!verordnung) return` ile **sessizce** döner. Tek yerde kapanır:
  dashboard.js `rechnungAusVerordnung` içinde `getPodVerordnung` yerine `await ladePodVerordnung(supabase, …)`.
  **Açık (küçük):** `nachgeladen` oturum boyu geçersizlenmez — Verordnung sonradan değişirse (rezeptart → BG) bayat
  kopya zahlertyp/BG kontrolüne girer.
- `module/rechnung-verordnung.js` `verordnungVormerken(vordId, behandlungIds)` — `verordnungAuswahlLeeren`'in
  karşılığı: `onAuswahl` tetiklemeden kutucuk durumunu kurar (canli-test P3: ön doldurulan taslakta Verordnung
  işaretsizdi). Tek çağıran: dashboard.js `rechnungAusVerordnung` → `setzeEntwurf`.
- `verordnungAuswahl()` artık `podoBehandlungIds` döndürür; dashboard.js `onAuswahl`: `invVerordnungId` doluysa
  `invBehandlungIds` kutucuk seçimini izler (faturada olmayan Behandlung abgerechnet bağlanmasın). Elle yolda
  değişmedi. ✅ (1) kapandı: dönüş artık `podoBehandlungIdsJe` (Verordnung başına), `onAuswahl` yalnız `invVerordnungId`'ninkini alır. Eski not: `podoBehandlungIds` **tüm** işaretli podo Verordnung'ları toplar, `invVerordnungId`'ye
  süzülmez — ikinci Verordnung işaretlenirse `invoices.verordnung_id` A, bağlanan Behandlung'lar A+B. (2) Satır
  tablodan elle silinirse `invBehandlungIds` izlemez. (3) Elle yolda podo Behandlung hiç bağlanmaz (eski davranış).
- `ladeAktiveVerordnungen` dönen nesnelere `rezeptart` eklendi (eklemeli; `druckenMenueHtml` için).

### 09.10.2026 · 3b.4 Merkez KI jeton ucu (`POST /v1/ki/jeton`)
- `api-backend/merkez-istemci/ki-bericht-schema.js` (yeni): `pruefeKiBericht`, `kiBerichtHash`, `KI_TASKS`,
  `RE_REPORT_ID`, `RE_UTC_DAY` — kutu↔merkez KI kullanım raporu sözleşmesinin (M4-VERTRAG §2.2) **TEK şeması**,
  bilerek import'suz (VPS sparse-checkout'a tek dosya ekler). İlk kullanım: `merkez/server.js` `/v1/ki/jeton`.
  **Açık (karar Melih/kullanıcı):** `ai/ki-jeton.js` `validateReportSnapshot` bu şemaya geçmeli (KHS M4
  "Hat K → Hat M notları"); bilinen task listesinin üç kopyası (`ai/ki-jeton.js` `ALLOWED_TASKS`,
  `ai/ki-privacy.js` `KNOWN_AI_TASKS`, `ai/router.js` `TASKS` anahtarları) burada birleşebilir. Yeni bir
  task listesi açılmaz.
- `merkez/ki-jeton.js` (yeni): `kiConfigAusEnv`, `erstelleKiEntra`, `monatsSchluessel`,
  `naechsterMonatsanfangBerlin`, `tokenFingerabdruck` — merkezin Entra client_credentials istemcisi (repodaki
  ilk ve tek), KI env config'i, Berlin ayı/kota sıfırlama. Yalnız `merkez/server.js` + `merkez/admin.js` kullanır.
  Berlin hesabı `api-backend/lib/berlin-tag.js` `berlinHeute` üzerinden — ikinci bir `Intl` kopyası yazılmaz.
- `merkez/db.js` `ki*` metotları + `merkez/admin.js` komutları `ki-an` / `ki-aus` / `ki-limit` / `ki-global` /
  `ki-stand` (hepsi adminlog'a).
- **Kural:** kutu↔merkez sözleşmesine dokunan her değişiklikte `merkez/test/ki-jeton-vertrag.test.js` koşulur
  (gerçek `createJetonClient` ile uçtan uca).

### 08.10.2026 · O-178 / K2b.16 „Über diese Software" (Lizenzen, Verbindungen, Rechtslinks in der Box)
- `api-backend/tools/lizenzen-erzeugen.mjs` (yeni): `bewerteLizenz`, `sammlePakete`, `pruefe`, `erzeugeBericht` —
  imajdaki `node_modules`'un lisans kapısı + THIRD-PARTY-NOTICES üretimi; boş/UNKNOWN/yasak lisansta build kırılır.
  İlk kullanım: `api-backend/Dockerfile` RUN. **O-42 izinli/yasak lisans listesinin TEK yeri burası** — başka
  bir yerde ikinci liste açılmaz. `tools/vendor-lizenzen.mjs` aynı fonksiyonları import ederek `vendor/` + fonts
  için `vendor/LICENSES.txt` üretiyor (kopya değil, yeniden kullanım — doğrulandı).
- `api-backend/lib/verbindungen.js` (yeni): `verbindungenListe` — kutunun dış bağlantı listesi env'den
  (MERKEZ_URL, CADDY_TLS_MODUS, AI_MODE, SMTP_HOST). **Yeni bir dış bağlantı eklenen her iş buraya da yazar**,
  yoksa sayfa eksik beyan eder (G1). `AI_MODE`'u okuyan İLK kod — M4.1/M4.11 aynı değer adlarını
  (`aus`/`direkt`/`jeton`) kullanmalı. Kutu tespiti `lib/dagitim.js` `istKutu()` üzerinden, ikinci tespit yok.
  İlk kullanım: `routes/ueber.js`.
- `api-backend/routes/ueber.js` (yeni): `/api/ueber` (sürüm), `/ueber/verbindungen`, `/ueber/lizenzen` — yalnız
  kutu + `requireAuth` (ai/auth.js) + rate limit. Sürüm `IMAGE_VERSION || 'dev'` (`/health` ile aynı ifade).
- `module/ueber.js` (yeni): `ueberSeiteStarten` (`ueber.html`) · `rechtslinksFuerKutu(istKutu)` — kutuda
  `data-rechtslinks` işaretli Impressum/Datenschutz bloğunu „Über diese Software" linkine çevirir. Kullanım:
  `login.js` (eski `#saasFooter` `.remove()` satırının YERİNE geçti, iki mekanizma yok), `confirm.html`,
  `employee-signup.html`. Yeni bir public sayfada aynı alt satır varsa `data-rechtslinks` + bu çağrı — ikinci
  bir kutu-link mantığı yazılmaz. `RECHTEVERMERK = null` bilinçli yer tutucu (KHS §5b T21).

### 06.10.2026 · K2b.11 Kurulum jetonu URL-Fragment'te (commit 85d463e7)
- `module/setup-fragment.js` (yeni): `jetonAusHash(hash)` — saf; URL hash'inden hex kurulum jetonu (16–128 karakter)
  çıkarır, uymazsa boş. Ayrıca modül yüklenirken **yan etkili** `export const fragmentJeton`: `location.hash`'i okur,
  `history.replaceState` ile adresten siler. Niye: jeton praksise gösterilmesin (K-19 h). **`setup.js`'in İLK
  import'u olmak zorunda** — `supabase-config.js` yüklenirken fetch atıyor, jeton ondan önce adresten silinmeli
  (guvenlik S-48). Import sırasını değiştiren, bu modülü başka bir import'un arkasına alan bu korumayı kırar.
  Nerede: yalnız `setup.js` (kutuya özel sayfa).
- `setup.js` `pruefeJeton(token)` (yeni): eski submit handler'ın gövdesi çıkarıldı; link (fragment) ve form aynı
  yoldan doğrular. Jeton doğrulaması için ikinci yol yazılmasın.
- Kopya kontrolü: hash'ten jeton/parametre okuyan ortak bir yardımcı haritada yok — kopya değil.

### 06.10.2026 · K2b.6 Kutu IP eşitlemesi (ad ≤15 dk içinde yeni iç IP'ye)
- `api-backend/merkez-istemci/ip-abgleich.js` (yeni): `starteIpAbgleich()`, `ipAbgleichSchritt()`, `istGueltigesIpv4`,
  `istRfc1918`, `erzeugeZustand`. Niye: kutunun iç IP'si değişince adın A kaydı ≤15 dk içinde yeniden doğru yeri
  göstersin (K2b.6). Nerede: `server.js` açılışında `starteIpAbgleich()` (`scheduleAttendanceAutoClose` kalıbı);
  yalnız kutuda iş yapar — `MERKEZ_URL` yoksa (SaaS) hiçbir şey yapmaz. `ipAbgleichSchritt` testlerin sürdüğü tek
  tick. Taşıyıcı var olan `merkezFetch` — merkeze ikinci bir fetch yolu yazılmadı.
- `onprem/lib-ip.sh` (yeni): `lan_ip_ermitteln`, `ist_rfc1918` `install.sh`'tan buraya taşındı (K2b.5b kaydındaki
  "ikinci IP tespiti yazma" notunun karşılığı). Kullananlar: `install.sh` (`source`) + `onprem/ip-melden.sh` (host
  zamanlayıcısı, yeni). Kutu tarafında IP tespiti için **tek yer budur.**
- `ip_timer_einrichten` (`onprem/install.sh`, yeni). Niye: host zamanlayıcısını kurar. Nerede: `install.sh`; ileride
  `update.sh`'tan da çağrılacak — orada yeniden yazılmasın, bu fonksiyon `lib-ip.sh`'a ya da ortak bir dosyaya
  taşınarak paylaşılsın.
- 🟡 **Kopya adayı — bilinçli ayrı, birleştirilmedi (karar sonra):** IPv4 doğrulama/RFC1918 kuralı **üç yerde**:
  `merkez/ip.js` `parseIpv4`/`klassifiziereIpv4` (merkez dağıtımı) · `ip-abgleich.js` `istGueltigesIpv4`/`istRfc1918`
  (kutu imajı) · `lib-ip.sh` `ist_rfc1918` (host bash). Gerekçe: kutu imajı `merkez/`'i içermez, bash JS'i çağıramaz.
  06.10'da karşılaştırıldı, kurallar şu an **aynı** (öndeki sıfır reddi, 10/8 · 172.16/12 · 192.168/16). Kural
  değişirse (ör. CGNAT kabulü) üçü birden güncellenir. Küçük fark: JS `istRfc1918` ve bash `ist_rfc1918` biçim
  doğrulamaz — JS'te `istGueltigesIpv4` önce çağrıldığı için sorun değil; bash'te girdi `ip` komutundan geliyor,
  merkez L1 kuralıyla zaten reddeder.
- ⚠️ Kör nokta (K2b.5b'deki gibi): `*.sh` ve `merkez/` haritada taranmaz — `lib-ip.sh`, `ip-melden.sh`,
  `ip_timer_einrichten` ve `merkez/ip.js` INDEX.json'da yok, tek kayıt burası. `starteIpAbgleich`'in `calledBy`'ı
  haritada boş görünür; çağrı `server.js`'te üst düzey (fonksiyon dışı) — ölü kod değil.

### 06.10.2026 · K2b.5b Kayıt durumu, volume sahiplik mesajı, yerel sahte merkez, LAN-IP yardımcıları
- `durum({kimlikDir})` (`api-backend/merkez-istemci/kayit.js`). Niye: `install.sh` yeniden çalıştığında (`--neu` vb.)
  kurulum kodunu ikinci kez harcamasın — ağsız/kodsuz `{registriert, ad, fqdn}` döner, anahtar dönmez. Nerede:
  `kayit.js --durum --json` ← `install.sh` adım 4 + 13.
- `wrapFsFehler(dir, fn)` (`kimlik.js`, iç yardımcı). Niye: EACCES/EPERM'i "Volumes vorbereiten: install.sh erneut
  ausführen" mesajına çevirir (K13 sahiplik tuzağı). Kimlik dizinine yazan dört yol (`erzeugeKimlik`, `schreibeNeu`,
  `speichereAd`, `uebernehmeNeueKimlik`) bunun üzerinden geçer — yeni yazan yol eklenirse **bunu kullan**.
  `speichereAd` artık `fqdn` da yazıyor (`durum` onu okuyor).
- `starteDevServer()`, `erstelleProtokollierendesCloudflare()` (`merkez/test/dev-server.js`, yeni). Niye: yalnız yerel
  test için sahte merkez (`MERKEZ_DEV=1`, 127.0.0.1). `merkez/test/helper.js`'teki `fakeAcmeDns` yeniden kullanıldı.
  🟡 **Kopya adayı (birleştirilmedi, karar sonra):** `erstelleProtokollierendesCloudflare` ↔ `helper.js` `fakeCloudflare`
  — aynı sahte, biri log basıyor. Olası tek yol: `fakeCloudflare({ log })` parametresi. Yalnız test kodu, veri riski yok.
- `lan_ip_ermitteln`, `ist_rfc1918` (`onprem/install.sh`, bash). Niye: adım 17'deki IP tespiti tek yere çekildi;
  K2b.6 zamanlayıcısı da bunu kullanacak — **ikinci IP tespiti yazma.**
- ⚠️ Kör nokta: `merkez/` haritanın `SCAN_ROOTS`'unda yok (06.10'da INDEX.json'da 0 kayıt), `*.sh` hiç taranmaz. Bu
  yüzden dev-server, helper ve install.sh yardımcıları INDEX.json'da görünmez — tek kayıt burası. `merkez` kapsama
  alınacaksa düzeltme `tools/funktionskarte.mjs`'te yapılır.
### 06.10.2026 · KHS M2 (M2.1–M2.8) — Rezeptart-Umschalter, BG, Branding/Stempel, Einrichtungsring (8967ecc d2da247 6757809 09266f3 e14697a 9726ebc 329fc99 bfae06f)
- **`module/rezeptart.js`** (M2.1) — Werteliste `kassen|privat|selbstzahler|bg`, `gkv`/NULL→`kassen`, Vorauswahl, Sperrmeldung.
  Niye: tek yazım değeri. **`module/rezeptart-umschalter.js`** — Muster-13 maskesinde "Abrechnung über" segment çubuğu
  (`data-rezeptart`). Backend aynası: `api-backend/lib/rezept-felder.js` `artFelderAusRezept`/`rezeptartWechselPruefen`
  (ARTEN listesi ön yüz REZEPTARTEN'in aynası — bilinçli çift). İlk kullanım: `dashboard.js` `fillRzPatientFromLead`/
  `saveRezept`, `verordnung-maske.js`. ⚠️ Okuyucular toleranslı bırakıldı → **ayna adayları** (`|| 'kassen'` kopyaları):
  `verordnung-podo.js`, `podologie-abrechnung.js`, `rechnung-bruecke.js` `istPrivatRezeptart`, `abrechnung-auswahl.js` (2×),
  `verordnung-uebersicht.js`. `rezeptinfo-geld.js` `zahlerTyp` bg→'privat' daraltır (gkv/privat ekseni, katman — kopya değil).
- **`module/bg-angaben.js`** (M2.2) — `BG_FELDER`, `bgAusWerte`, `bgFehltFuerRechnung`, `bgHinweiseBeimSpeichern`,
  `bgEmpfaengerBlock`, `bgAusZeile`, `bgAusMaske`, `bgInMaske`. Niye: BG-Verordnung yalnız dolu alanlarla (PE-006 B),
  Pflicht "Träger + Unfalltag" Rechnung başlatırken. Backend aynası: `rezept-felder.js` `bgFelderAusRezept`/
  `bgAenderungGesperrt`/`bgFehltFuerRechnung` (bilinçli ayna, iki BG_FELDER listesi). İlk kullanım: `verordnung-maske.js`
  `nutzlastAusMaske`, `rechnung-bruecke.js` `starteRechnungAusVerordnung`, `rechnung-ansicht.js` `openInvView` +
  `billing/pdf/rechnung.template.js` (alıcı = UV-Träger). `booking_requests.bg_name/bg_aktenzeichen` ayrı tablo — birleştirme.
- **`module/rechnung-bruecke.js`** — `zahlertypAusRezeptart` (bg artık 'bg', `invoices_invoice_type_check` zaten izinli),
  `PRIVAT_ANZEIGE` (78010/78020 düz metni, yalnız fatura satırı; öncelik `services.title` > PRIVAT_ANZEIGE > katalog —
  `GKV_LEISTUNGSKATALOG`/`heilmittel_katalog` başlıklarının yerine geçmez, katman), `behandlungenVerknuepfen` isabet sayar
  (RLS 0-satır tuzağı, M2.3).
- **`module/branding.js`** (M2.4) — `brandingAus`, `brandingLuecken`, `terminzettelPraxis`, `BRANDING_SPALTEN`,
  `STEMPEL_PFAD_RE`. Niye: belge başlığının TEK kaynağı (logo yalnız https, S-49; plz||zip). `dashboard.js`
  `terminzettelPraxis` artık ince sarmalayıcı (owner||current). **Kalan ayna adayları:** `beleg-druck.js`
  `ladePraxisAbrechnungsProfil` (+ `fehlend` §14 UStG listesi ↔ `brandingLuecken` ↔ backend `fehlendePflichtangaben`),
  backend `abrechnung.routes.js` `PRAXIS_DRUCK_FELDER` + praxis nesnesi, `ausfall.routes.js` select + praxis nesnesi.
- **`module/stempel.js`** — `stempelHochladen`/`stempelEntfernen` (owner satırı, `praxis_stempel_path`, private bucket),
  `ladeStempelDataUrl` (belgeye data-URL), `kodiereAlsPng`, `zielGroesse`. **`module/branding-ui.js`** `mountBrandingExtras`
  (Stempel, Inhaber `praxis_inhaber`, "Was fehlt noch"). Görüntü yeniden kodlamanın üçüncü yolu: logo kaydı
  (`dashboard.js` `initBrandingLogoUpload`, cropper→PNG, `avatars`) ve avatar (`dashboard.js` cropper→JPEG 400) dokunulmadı.
- **`module/einrichtung-fortschritt.js`** `einrichtungFortschritt`, `ringStrich` + **`module/einrichtung-ring.js`**
  `mountEinrichtungRing` (M2.6) — kopf çubuğunda kurulum halkası. Uygulamadaki ilk halka bileşeni (öncesi yalnız
  çubuklar: `zeichneRezeptFortschritt`, `booking-request.js` `buildProgressBar`). Halka/ilerleme lazımsa **bunu kullan**.
- **`api-backend/setup/branding-felder.js`** `brandingFelderPruefen` + `POST /setup/branding` (M2.5) — kurulum asistanının
  atlanabilir Branding adımı, 11 kolon beyaz liste + biçim kuralı.
- **`module/einwilligung-texte.js`** (M2.8) — `softwareSatz`, absatz filtresi `nur:'ki'`, `OPTIONALE_PLATZHALTER`.
  Datenschutztext v3 (legal-de).
- **fonksiyon-ustasi bulguları (06.10.2026, karar kullanıcıda, dokunulmadı):**
  1. 🔴 Aynı profil kolonları **farklı kurallarla** yazılıyor: `POST /setup/branding` IBAN/BIC/PLZ/IK/USt-IdNr biçimini
     doğruluyor; Einstellungen `profileSaveBtn`/`billingSaveBtn` (`dashboard.js`) aynı kolonları doğrulamasız `|| null`
     yazıyor ve `currentSession.user.id` satırına (owner değil). IK için üçüncü yol `abrechnung-einstellungen.js` `ikSaveBtn`
     (9 hane kontrolü var).
  2. 🟠 `brandingAus`'u atlayan okuyucular (https filtresi + owner fallback devre dışı): `dashboard.js` Terminzettel/
     Behandlungsbestätigung çağrılarında `logoUrl: currentProfile?.praxis_logo_url` (3 yer), `getVorlagenSampleHtml`;
     `rechnung-ansicht.js` başlık meta (street/plz/phone/ik) ve alt bilgi (bank/iban/steuer) hâlâ `currentProfile`'dan.
  3. 🟡 Cropper iki kopya (`dashboard.js` avatar ↔ logo) + `stempel.js` `kodiereAlsPng` = canvas→blob üç yerde.
- Harita bfae06f'de üretildi (3016 kayıt). ⚠️ Kısa yardımcı adlarda (`t`, `esc`, `zeile`) `calledBy` ad çakışmasıyla şişik.

### 06.10.2026 · K2b.5a Kutu kaydı: kod env'den, kayıt sonrası IP, kimlik volume testi
- `codeAufloesen(o, env)` (`api-backend/merkez-istemci/kayit.js`, yeni export). Niye: kurulum kodu argv yerine
  `KAYIT_CODE` env'den gelebilsin — `ps`/log'a düşmesin. Nerede: ilk `kayit.js` `main()`; ileride `install.sh`
  `docker compose run -e KAYIT_CODE kayit`.
- `args()` aynı dosyada export edildi (yalnız test için). `kayitAusfuehren` yeni `ip` parametresi: kayıttan hemen sonra
  tek imzalı `/v1/ip` (merkez register A kaydı yazmıyor; ad ancak bununla çözülür). Taşıyıcı mevcut `merkezFetch` —
  ikinci imza/taşıyıcı yazılmadı (05.10 K2b.17 sözleşmesi korunuyor).
- `dienstBlock(text, name)` (`tools/onprem-kimlik-yedek.test.js`, export). Niye: compose servis bloğunu YAML bağımlılığı
  olmadan girintiyle okur; kimlik/acmedns volume'larının yedeğe ve yanlış konteynere girmediğini sabitler (O-161).
  Başka compose metin testi gerekirse **bunu kullan**, ikinci parser yazma. ⚠️ `tools/` haritanın kapsamı dışında —
  bu yüzden INDEX.json'da görünmez; tek kayıt burası. Haritada karşılığı yok (grep 06.10: başka compose-blok okuyucu yok).

### 05.10.2026 · K2b.17 Kutu-Identität (Ed25519) + K2b.2 Merkez-Namensdienst (07fab61)
- `api-backend/merkez-istemci/` — `signatur.js` (`signiereAnfrage`, `pruefeSignatur`, `boxIdAusPublicKey`), `kimlik.js`
  (`erzeugeKimlik`, `ladeKimlik`, `speichereAd`), `merkez-fetch.js` (`merkezFetch`), `kayit.js` (CLI). Niye: her kutu→merkez
  çağrısı için TEK kutu kimliği (Ed25519) — K-18 isim servisi, sonra Y3 3b.1 ve KI-token 3b.4/M4.11. Sözleşme KHS M4.11'de:
  **yeniden uygulanmaz**, kutu→merkez imzası hep buradan. Nerede: ilk `kayit.js` (kutu kurulumu; `install.sh` bağlantısı K2b.5),
  `merkez/` doğrulama için `signatur.js`'i import ediyor (iki tarafta ikinci imza kodu yok).
- `merkez/` — `server.js`, `db.js`, `namen.js` (`zufallsName`, `nameErlaubt`), `cloudflare.js`, `acmedns.js`, `ip.js`, `admin.js`.
  Niye: K2b.2 merkezî isim servisi (kod → okunur rastgele ad, Cloudflare A/CNAME/CAA, IP güncelleme) + acme-dns istemcisi.
  **Yalnız merkezde koşar, kutuya girmez.** Nerede: henüz deploy edilmedi (VPS kararı K3 öncesi). `calledBy: []` ölü kod değil.
- `mitarbeiter-zugang-code.js`: ikinci biçim `FORMAT_KUTU` (Crockford + kontrol karakteri, `istKutuCodeGueltig`) — ikinci
  hash/verify yazılmadı, mevcut modül genişletildi (fonksiyon-ustasi 05.10 tavsiyesi). Kopya değil, parametreli katman.

### 05.10.2026 · Kutu-Uyum K2b.15 (b54cb42)
- `schliesse(filter, label)` + `tick()` — `api-backend/server.js` `scheduleAttendanceAutoClose` iç fonksiyonları.
  `schliesse`: attendance present→incomplete, filtre parametreli; `tick`: dakikada bir, gün değişince önceki günleri,
  23:55'te bugünü kapatır. Niye: kutu PC'si gece kapalıysa 23:55 işi kaçıyordu + PM2 `-i 2` işi iki kez koşuyordu
  (artık yalnız `NODE_APP_INSTANCE` 0). Nerede: yalnız bu zamanlanmış iş.
- `kalender.js` `initCalendar`: FullCalendar resources/`resourceTimeGridDay` kaldırıldı (Premium lisans yok → MIT Standard).
  Olaylardaki `resourceId` zararsız extendedProps olarak kaldı — kopya/ölü alan sayma.

### 02.10.2026 · KHS K2 — kutu adresi/plan tek kaynak, owner şifre sıfırlama, kutuda olmayan düğmeler gizlendi
- `appBaseUrl()` (`api-backend/lib/dagitim.js`). Niye: kutuda sunucunun ürettiği linkler (mail, OAuth redirect)
  app.praxura.de'ye gitmesin (O-150/Y4); `SITE_URL → APP_BASE_URL → SaaS` sırası, **istek başlığından kurulmaz**
  (host-header injection). Nerede: `server.js` OAuth redirect'leri, `verified=1` redirectTo, Termin-Anfrage mail linkleri;
  `routes/mitarbeiter-zugang.js` (yerel `APP_BASE_URL` kopyası buna bağlandı). Backend'de başka kopya kalmadı (grep doğrulandı).
  ⚠️ Haritada `calledBy: []` — çağrılar anonim route handler'larında; ölü kod değil.
- `KUTU_OWNER_PLAN` (sabit, aynı dosya). Niye: kutu owner'ı professional/active doğsun (K-2, O-147); lisansa
  bağlanınca değişecek tek yer. Nerede: `setup/router.js` `/owner`.
- `api-backend/setup/owner-passwort-reset.mjs` (CLI; `stdinZeile`, `ende`). Niye: kutu mailsiz, owner şifresini root
  host'tan sıfırlar (O-107). Yalnız `onprem/reset-owner-passwort.sh` çağırır. `createClient` kalıbı `setup/router.js`'ten
  bilerek kopyalandı (iki kullanım, fabrika açılmadı).
- `hausbesuchRouteAusblenden()` (`module/hausbesuch-route.js`). Niye: kutuda Edge Function yok, "Entfernung berechnen"
  düğmesi kaldırılır (K-5, O-11). Yan etkili import (`IST_KUTU`'yu kendisi okur) — `dashboard.js`'te tek import satırı,
  bu yüzden haritada `calledBy: []`.
- Yeni fonksiyon olmayan kutu dalları: `module/lead-suche.js` B2B "KI Mail-Assistent" kartı `.remove()` (O-09b);
  `login.js` forgotLink metni `IST_KUTU` dalı.
- `tools/onprem-manifest.mjs --check` (O-149). Niye: paket listesi 4 yerde elle (BUNDLE_DATEILER, Dockerfile COPY,
  workflow paths, smoke test BUNDLE_DATEIEN) — kapı bağlar. Nerede: `tools/check-onprem.sh`.
  ⚠️ `tools/` haritanın kapsamı dışında.
- `onprem/windows/praxura-installieren.ps1` iç yardımcıları (Log/Ok/Warn/Fehler/Frage/InWsl/BoxEnv/DistroVorhanden):
  yalnız o betikte yaşar; harita `.ps1` taramıyor.

### 02.10.2026 · KHS K1 — Mitarbeiter entfernen backend'e, query-token daraltıldı, DB koruma trigger'ları, sır kapısı
- `mitarbeiterEntfernen(id, options)` (`module/mitarbeiter-zugang.js`). Niye: "Mitarbeiter entfernen" düğmesi tarayıcıdan
  başka kullanıcının `profiles` satırını yazıyordu — RLS yüzünden hiç çalışmadı, 0053'ten beri zaten yasak. Nerede:
  `dashboard.js` `empRemoveBtn` onclick (`openEmpDetail`) → backend `POST /team/mitarbeiter/:id/entfernen`
  (`api-backend/routes/mitarbeiter-zugang.js`, `is_active=false`; commit fdf25dd). Çalışan kaldırmanın tek yazma yolu bu —
  ikinci yol haritada yok (grep `is_active: false` / `owner_id: null`: yalnız bu route + Stripe webhook'un ayrı işi).
  ⚠️ Harita `endpoints[]` bu çağrıyı yakalamıyor (şablon yol), `calledBy`'daki `fmt` gürültü.
- `queryTokenErlaubt(req)` (`api-backend/ai/auth.js`). Niye: `requireAuth` `?token=`'ı her route'ta kabul ediyordu — token
  URL'de log/Referer'a düşer (guvenlik S-38). Nerede: yalnız `requireAuth` içinde; izinli iki yol `GET /api/gmail/connect`,
  `GET /api/calendar/google-auth` (tarayıcı yönlendirmesi, header taşıyamaz).
- DB fonksiyonları (harita kapsamı dışı, `SCHEMA-RLS.sql`'de): RPC `auth_sitzungen_beenden`, `mitarbeiter_zuordnen` (0055);
  trigger fonksiyonları `profiles_privilegierte_spalten_schuetzen` (0053 — rol/owner_id/plan kolonlarını istemciden korur),
  `prescriptions_mandant_pruefen` (0054 — mandant sınırı).
- `tools/check-secrets.mjs` (`pruefeText`, `ladeAllowlist`, `pruefeDatei`, `scanneStaged`, `scanneAlle`, CLI): pre-commit
  sır tarama kapısı (S-05). `tools/check-definer-referenz.test.js`: SECURITY DEFINER referans testi (S-04b).
  ⚠️ `tools/` haritanın `SCAN_ROOTS`'unda değil — bu dosyalar `INDEX.json`'da görünmez (bilinen kapsam sınırı, diğer kapılar gibi).
- Silinen: `confirm.html` `applyPendingEmployeeData` (inline), `employee-signup.js` → `archive/kod/`,
  `api/admin/data.js` `type=bookings` dalı. Haritada artık yoklar (doğrulandı).
- **Açık not (bilinçli bırakıldı, karar bekliyor):** pasif çalışanları (`is_active=false`) süzmeyen okuyucular —
  `module/anfrage-bearbeiten.js` (çalışan seçimi), `dashboard.js` Fahrtenbuch çalışan listesi, `dashboard.js` Urlaub
  çalışan listesi. Fahrtenbuch'ta geçmiş kayıtların sahibi görünsün diye doğru olabilir; Anfrage/Urlaub'da pasif çalışana
  atama yapılabiliyor olması muhtemelen değil. Aynı kural ("aktif çalışanlar") üç yerde ayrı sorgu — kural farkı adayı.

### 01.10.2026 · Oturum B — Fahrtenbuch Änderungsprotokoll (0052), Berlin-Tag Backend-Kopien kapandı
- DB fonksiyonu `fahrten_aenderung_protokollieren()` (migration 0052, trigger `trg_fahrten_aenderung_protokollieren`
  AFTER UPDATE OR DELETE on `fahrten`). Niye: BMF 18.11.2009 — elektronik Fahrtenbuch'ta sonradan değişiklik/silme görünür
  kaydedilmeli (legal-de); tamamlanmış yolculukta Finanzamt alanı değişince veya silinince eski/yeni değer append-only
  `fahrten_aenderungen`'e. Nerede: yalnız DB; okuyan frontend henüz yok (Oturum A: CSV "geändert" sütunu + Änderungsprotokoll export).
  Harita kapsamı dışı (DB fonksiyonu, `SCHEMA-RLS.sql`'de).
- Refactor: `stichtag-pruefung.js` `berlinTagVon` ve `tools/kostentraeger-check.mjs` artık `api-backend/lib/berlin-tag.js`
  `berlinHeute()` kullanıyor — aşağıdaki Berlin-günü kopya listesinden iki backend kopyası (🟡 `berlinTagVon`, 🟡 `kostentraeger-check`)
  kapandı. Frontend kopyaları duruyor (Oturum A bölgesi).

### 01.10.2026 · Oturum B — ICD DTA-Reinform, Stichtag-Prüfung Empfänger (Çeyrek geçişi)
- `icdFuerDta(code)` (`api-backend/billing/utils/icd-code.js`). Niye: §302 DIA segmentine yalnız saf ICD-10-GM kodu
  (`^[A-Z]\d{2}(\.\d{1,2})?$`) gitsin; `-`, `†*!`, G/V/Z/A, L/R/B ekleri soyulur (gkv-302 01.10.2026, Anlage 1 TP5 V21
  §5.5.3.3, ICD-10-GM Feld 7). Nerede: `dta/builder.js` icdListe, `dta/preflight.js` (endständig + ICD↔DG), `api/abrechnung.routes.js`
  (terminal lookup, podo UI1/UI2 L60.0 kilidi). `isValidIcd10` aynı zerlegung ile toleranslı (B ve †*! kabul). Frontend'de
  `ICD_SHAPE` ayrı katman (ayna, `icdOhneStrich` ↔ `normalizeIcd` ailesi).
- Yeni `api-backend/billing/kostentraeger/stichtag-pruefung.js`: `bewerteEmpfaengerWechsel` (saf), `pruefeEmpfaenger` (DB),
  `quartalVon`, `berlinTagVon`, `anschriftGleich`. Niye: çeyrek geçişinde (30.09 üretilip 02.10 gönderilen dosya) DTA alıcısı /
  Papierannahmestelle değiştiyse engel, çeyrek farkında uyarı; Stichtag = Übermittlungstag (gkv-302). Nerede: `abrechnung.routes.js`
  `dta-bytes` (409 / uyarı header'ı), `upload-signed` (409 / `stichtagWarnung`), `mark-sent` (yalnız `stichtagWarnung`), yeni
  `GET /abrechnung/:id/empfaenger-pruefung`. Routes'ta yeni `bereichFuerAbrechnung(supabase, abrechnung, {tenantId})` (Podologie:
  abrechnung_zeile/`prescriptions.therapie_bereich='podo'`, yoksa owner `profiles.sector`).
- **Kopya adayı (listelendi, birleştirilmedi — karar Kemal'in):** 🟡 `berlinTagVon` ↔ `api-backend/lib/berlin-tag.js` `berlinHeute`
  (aynı aile; yukarıdaki 01.10 "Berlin günü tek kaynak" kaydındaki kopya listesine eklenir).

### 01.10.2026 · Oturum B — Berlin günü tek kaynak (O-139, Annahmestelle Stichtag)
- `berlinHeute(jetzt?)`, `istStichtag(s)` (neu `api-backend/lib/berlin-tag.js` + test). Niye: Stichtag = Rechnungsdatum =
  Übermittlungstag; UTC `current_date` / `toISOString().slice(0,10)` 00:00–02:00 Berlin arası bir gün geride kalıyordu →
  çeyrek geçişinde (01.10) dosya eski Annahmestelle'ye gidebilirdi. Nerede: `billing/kostentraeger/annahmestelle.js`
  (valid_from/valid_to filtresi), `lib/rezept-felder.js`, `tools/kostentraeger-annahmestellen-laden.mjs`.
  `tools/seed-generieren.mjs` aynı kuralı SQL'de uyguluyor (`zukunftSperreSql`: `(now() AT TIME ZONE 'Europe/Berlin')::date`,
  Adım-2 kilidi: gelecek tarihli valid_from reddi) — JS yardımcısını import etmiyor, bilinçli.
- **Kopya kontrolü (fonksiyon-ustasi 01.10, birleştirilmedi — karar kullanıcının):**
  - 🟡 `tools/kostentraeger-check.mjs` stichtag varsayılanı `Intl.DateTimeFormat('en-CA', Europe/Berlin)` inline —
    `berlinHeute()`'nin birebir kopyası, aynı Kostenträger alanında. En ucuz birleştirme adayı.
  - 🟡 Frontend (backend modülünü import edemez, ayrı katman): `heilmittel-fristen.js` `berlinTag(datum)`;
    inline `toLocaleDateString('sv-SE', Europe/Berlin)` → `podo-behandlungen-oeffnen.js` (2×), `podo-einheiten.js` `heute`,
    `podo-geplant.js` `tag`, `termin-heute.js`. Aynı iş, beş yer; ortak yeri `module/datum.js` olurdu.
  - 🔴 **Kural farkı:** `verordnung-pruefung.js` `heuteIso()` ve `module/datum.js` `alsISODatum()` Berlin değil
    **tarayıcı yerel saati** kullanıyor. Almanya'daki cihazda aynı sonuç; farklı saat dilimli cihazda ayrışır.
  - Kopya değil: `server.js` `berlinOffsetMin()` gün değil dakika-ofseti döndürür (slot hesabı);
    `belegliste/helper.js`, `warteliste.routes.js` tarih+saat/hafta günü biçimliyor, başka iş.

### 30.09.2026 · Migration 0047 canlı (a990014), ön yüz push 30.09 akşam — Anamnese je Fachbereich, append-only, Risiko-Rozets
Kemal kararı: Anamnese Fachbereich'e özgü (podo 20 alan — podoloji kararı; physio mevcut; ergo/logo taslak).
Commit edilmedi; B'nin anamnese migration'ı (`ist_aktuell`, `fachbereich`, `version`, `felder` …) bekleniyor,
commit'te harita tazelenecek.
- `module/anamnese-formulare.js` (neu, saf): `FORMULARE` + `validiere`, `antwortAusForm`, `spaltenAusFelder`,
  `anzeigeZeilen`, `baueInsert`, `bestaetigungsKopie`, `rozetsAusFelder`, `begrenzeRozets`, `konsistenzHinweis`,
  `risikoKopie`, `vorschlaegeAusRisiken`, `kioskHinweis`, `risikoZeilen`, `befundRisikoHinweis`. Niye: dört form tek
  tanım dosyasında; DOM/DB'siz test edilebilir. `spaltenAusFelder` sabit kolonları (Terminkarte, Druck) `felder`'den
  besler — Terminkarte kendi renderer'ını (`termin-panel.js` `zeichneAnamnese`) bilerek korur.
- `module/anamnese-daten.js` (neu): anamnese'ye TEK frontend erişimi — append-only INSERT (`speichereNeu`, `bestaetige`),
  tek UPDATE `markiereGeprueft`, okuyucular `ist_aktuell`+`fachbereich` (`ladeAktuelle`, `ladeAlleAktuellen`,
  `ladeVersionen`, `hatAktuelle`), `ladeAltrisiken` (eski `befund.risiken` → öneri).
- `module/anamnese-rozet.js` (neu): `rozetHtml`. Niye: risk rozetleri yalnız Akte başlığı + Tagesbehandlung
  (legal-de: Kalender/E-Mail/PDF/Abrechnung'da yok).
- `module/anamnese.js` (kuşatma, dashboard.js −489): `loadAnamnese`, `fillAnamneseForm`, `saveAnamnese`,
  `printAnamneseInline`, `bindAnamneseEvents`, `loadAnamneseRxContext`, `loadPatientDetailAnamnese` taşındı;
  legacy `printAnamnese` silindi; yeni `initAnamnese`, `oeffneAnamneseFuer`.
- Değişen: `kiosk.js` `handleKioskStart(modus)` („Nur Einwilligung" — aynı kiosk kabuğu, ikinci kabuk yok);
  `patienten-einwilligung.js` `onClose` + z-index 99999; `fussbefund.js` risk bloğu salt-okunur (Anamnese lider kaynak,
  `befund.risiken` = `risikoKopie` + `anamnese_id`); `podo-tag-zusatz.js` `hatAnamnese` → `ist_aktuell`+`fachbereich='podo'`.
- **Kopya kontrolü (fonksiyon-ustasi 30.09, birleştirilmedi, karar Kemal'de):**
  - **VERİ RİSKİ — `api-backend/server.js` `POST /api/rezept/save`**: anamnese'ye hâlâ eski kuralla yazıyor: `ist_aktuell`/`fachbereich`
    filtresiz `.maybeSingle()` okuma, sonra **UPDATE** (mevcut satırı değiştirir) ya da `fachbereich`/`version`'sız INSERT.
    Append-only kuralıyla çelişen ikinci yazma yolu. Frontend'de çağıranı bulunamadı (grep + harita `endpoints[]` boş) —
    ölü olabilir; migration'dan önce karar: kaldır / `anamnese-daten` kuralına çek.
  - `podo-tag-zusatz.js` `hatAnamnese` ↔ `anamnese-daten.js` `hatAktuelle(sb, leadId, 'podo')` — aynı sorgu, aynı `null`
    anlamı. Küçük kopya; import edilebilir.
  - `dashboard.js` Terminpanel doğrudan `from('anamnese')` okuyor (anamnese-daten dışı ikinci okuyucu, filtreler doğru).
  - Kopya değil: `risikoZeilen` ↔ `fussbefund-archiv.js` `risiken` (biri Anamnese `felder`, öbürü Befund anlık kopyası
    — iki farklı kaynak, kasıtlı). Ama eski 4 anahtarın etiketi üç yerde ayrı: `befundRisikoHinweis`
    („Infektionskrankheiten"), `fussbefund-archiv.js` `RISIKO_LABEL` („Infektion"), `fussbefund.js` `kurzBefund`
    („Allergie", infektion yok). Görsel drift, veri riski değil.
  - `anzeigeZeilen` ↔ `patientenkarte.js`: patientenkarte anamnese satırı çizmiyor — aday düştü. Tek diğer çizici
    `termin-panel.js` `zeichneAnamnese` (sabit kolonlar, yukarıda).
  - Einwilligung: kiosk kabuğu tek (`kiosk.js` `enterKioskMode(modus)`), `openEinwilligungFlow` onun üstüne biniyor — kopya yok.

### 30.09.2026 · 047baab — Podoloji (a)/(b)/(c) + canli-test P3 (Sperrtext, ICD im Speichern-Dialog)
- `sperreTextAusLage(lage)` (`podo-arztangaben.js`). Niye: LANR/Unterschrift-Sperre hatte drei Wortlaute
  (Banner, Speichern-Dialog, Tagesbehandlung); jetzt ein Satz, der das Fehlende nennt (canli-test P3).
  Nerede: `podoArztHinweise().satz` (saveRezept), `behandlungGesperrt().text` (Tagesbehandlung),
  `arztangaben-banner.js` `sperreBannerText`. `SPEICHERN_HINWEIS` / `BEHANDLUNG_GESPERRT_TEXT` entfernt.
- `icdSpeicherHinweise`, `icdHinweiseZusammen` (neu `module/verordnung-speichern-hinweise.js`). Niye: saveRezept-Bestätigung
  soll nicht endständige ICD (z. B. E11.7) nennen, ohne dass `dashboard.js` wächst. Nerede: `dashboard.js` `saveRezept`
  (formatErrors-Zeile). Kein zweiter Wortlaut: nutzt `gespeicherterKodeHinweis` (katalog-suche.js → `nichtEndstaendigHinweis`) + `pruefeVerordnung`.
- `heilmittelGegenLeitsymptomatik` (`verordnung-pruefung.js`). Niye: 78010↔Leitsymptomatik wurde per Freitextvergleich
  geprüft; jetzt positionsbasierte Regel (podoloji (a), Wortlaut gkv-302). Nerede: `pruefeVerordnung`.
- `module/podo-heilmittel-katalog.js` (neu) — `POD_HEILMITTEL_KATALOG` / `POD_HEILMITTEL_DGS` aus `podologie-abrechnung.js`
  hierher, weil jenes Modul im Rumpf einen DOM-Listener hat und nicht importierbar war. Eine Tabelle; Import in
  `podologie-abrechnung.js` + `verordnung-pruefung.js`. Nicht verwechseln mit `POD_KATALOG` (verordnung-regeln.js).
  - **Offener Rest:** `podo-behandlungsposition-regel.js` `DGS_MIT_BEHANDLUNG = ['DF','NF','QF']` ist laut eigenem
    Kommentar ein Spiegel von `POD_HEILMITTEL_DGS` „ohne Import-Kette" — seit dieser Auslagerung wäre der Import
    möglich. Klein, nicht gemeldet als Kopie-Karte; beim nächsten Anfassen importieren statt spiegeln.
- `ohneBehandlungsposition`, `leitsymptomatikNotiz`, `OHNE_BEHANDLUNG_FRAGE`, `LS_FEHLT_NOTIZ`
  (`podo-behandlungsposition-regel.js`). Niye: DF/NF/QF-Tagesbehandlung ohne 78010/78020 rutschte still durch
  (podoloji (b)); jetzt Rückfrage beim Speichern + Notiz bei fehlender Leitsymptomatik. Nerede:
  `podologie-abrechnung.js` Kaydet-Handler + Tagesbehandlung-Kopf. `behandlungspositionVorschlag(massnahme, roh, dg)`
  — 3. Parameter DG → 78010-Vorbelegung bei DF/NF/QF.
- `statusDialogVorgabe` (`abrechnungsstatus.js`). Niye: aktive podo-Verordnung mit 0 Behandlungen → „Bereit" disabled und
  nicht vorgewählt, damit der Server-422 vorher sichtbar ist (podoloji (c)). Nerede: `oeffneStatusDialog` / `oeffneStatusDialogFuer`.

### 01.10.2026 · S3-Reste — ICD nicht endständig, Karten-IK-Prüfung, Sperre-Banner, Fahrt-lead_id
- `passendeUnterkodes(code, rule)` (`icd-dg-match.js`). Niye: „E11.7 passt nicht zur Diagnosegruppe DF" war mechanisch wahr,
  aber irreführend (E11.74/E11.75 passen). Kinder eines nicht endständigen Kodes, die die DG-Regel annimmt → gelbe Warnung
  `ICD_NICHT_ENDSTAENDIG` (gkv-302: V:01016, kein Blocker) statt rotem Mismatch. Nerede: `verordnung-pruefung.js` (Liste/Knopf) +
  `icd-dg-verdrahtung.js` (Formular-Warnzeile). `dgSperrenFuerIcd` unverändert.
- `leadKartenIkFehler(wert)` / `pruefeLeadKartenIk(kasseEl)` (`lead-karten-ik.js`). Niye: ungültige Karten-IK wurde im Patientenformular
  still zu null und überschrieb eine gültige. Nerede: Speichern-Handler `leadSaveBtn` in `dashboard.js` (Inline-Fehler + Abbruch).
- `kasseZuKartenIk({...})` (`krankenkasse-suche.js`). Niye: Kassenname passte nicht zur Karten-IK (DAK-IK bei „AOK…"), kein Hinweis.
  Amber-Warnung `#<ik-id>Abweichung`, kein Blocker; nutzt den vorhandenen Resolver `kartenIkStatus` (kein zweiter). Nerede: Patientenformular + Muster-13-Maske.
- `sperreBannerText` / `aktualisiereArztSperreBanner` / `installiereArztSperreBanner` (neu `module/arztangaben-banner.js`). Niye: die
  Behandlungssperre (LANR/Unterschrift, S3.7) erschien nur im Speichern-Dialog. Live-Banner `#rzSperreBanner` in der Maske (podo),
  Speichern blockiert weiterhin nicht. Nerede: `dashboard.js` (Maske öffnen/Arzt-Vorbelegung), `verordnung-maske.js` `fuelleMuster13`; `arzt-register.js` sendet nach LANR-Übernahme `input`.
- `leadIdFuerFahrt(sb, b)` (`fahrt-beenden.js`). Niye: erste `fahrten`-Zeile hatte `lead_id` nur über Telefon → leer bis „Beenden".
  `bookings.lead_id` zuerst, dann Telefon. Nerede: Fahrtstart in `dashboard.js`.
- Neue Verordnung → `emit('verordnungen:changed')` (statt nur bei `activePanel==='verordnungen'`): Liste/Akte zogen nicht nach.

### 30.09.2026 · gkv-302 Auflagen zu B1 — Rückschreiben, valid_from, Preflight je Zeile
- `kostentraegerIkZurueckschreiben(supabase, zeilen, warnungen, ownerId)` (`kostentraeger-frisch.js`). Niye: Arbeitsliste
  (`abrechnung-auswahl.js`) gruppiert nach gespeicherter IK; ohne Rückschreiben hing eine Verordnung mit geändertem
  Kostenträger für immer im 409 `KOSTENTRAEGER_GEAENDERT`. Schreibt nur `abrechnung_status='bereit'` + `belegnummer IS NULL`
  (GoBD-Tor `prescriptions_festschreibung`), Bedingung zusätzlich im WHERE, best effort. Nerede: `/abrechnung/create` und
  `/abrechnung/create-podologie`, direkt nach `kostentraegerFrischAbleiten`. ⚠ 8. `prescriptions`-Schreibweg (nur diese eine Spalte).
- `kostentraegerGeaendertAntwort(id, alt, neu, zurueckgeschrieben)` — 409-Text; „Liste neu laden" nur wenn wirklich gespeichert.
- `kostentraegerFrischAbleiten(..., {preflight:true})` liefert zusätzlich `fehler` (je Zeile, kein Abbruch) + `aufgeloest`;
  `/abrechnung/preflight` richtet die Kasse/DAS-Auflösung an der ersten aufgelösten Zeile aus. `kostentraegerAbfrage` filtert jetzt auch `valid_from`.

### 30.09.2026 · gkv-302 B1 — Kostenträger-IK DTA anında taze; kayıtlı ICD'de S3.6 uyarısı
- 79e1556 — yeni `api-backend/billing/utils/kostentraeger-frisch.js` → `kostentraegerFrischAbleiten(supabase, zeilen, {aufloeser})`.
  Niye: §302 dosyası üretilirken `prescriptions.kostentraeger_ik`'deki saklı değere güvenilmiyor; Karten-IK'dan
  o anki Kostenträgerdatei'ye göre yeniden türetiliyor (birleşme / yeni `abrechnender_kt_ik` sonrası dosya eski
  IK'ya gitmesin). Çözülemezse 422 `KOSTENTRAEGER_NICHT_AUFLOESBAR`, değiştiyse uyarı `KOSTENTRAEGER_IK_NEU`.
  **Yeni çözümleyici değil** — S3.8a'nın tek kaynağı `kostentraegerIkAufloesen`'i sarar; isim geri düşüşü bilerek
  kapalı (yalnız `krankenkasse_ik` geçer). Nerede: `abrechnung.routes.js` → `/abrechnung/create`,
  `/abrechnung/preflight`, `/abrechnung/create-podologie`. Haritada `calledBy` boş görünür (route gövdeleri
  anonim) — kullanım bu üç route'tur.
  - **Açık not:** `/abrechnung/korrektur` bu yardımcıya bağlı **değil**; IK'yı orijinal dosyanın
    `abrechnung.kostentraeger_ik`'sinden alıyor. Korrektur'un orijinal alıcıya gitmesi bilinçli olabilir — karar
    gkv-302'nin. Taze türetme oraya da gerekirse ikinci kural yazılmaz, bu fonksiyon bağlanır.
- 30.09 (canli-test P3) — `katalog-suche.js` → `gespeicherterKodeHinweis(sb, feldwert, bereich)`.
  Niye: kayıtlı, endständig olmayan ICD reçete yeniden açıldığında da S3.6 uyarısını göstersin. Metni kendisi
  üretmez, `nichtEndstaendigHinweis`'i yeniden kullanır; katalog araması `searchDiagnosen` üzerinden.
  Nerede: `attachDiagnoseSearch` içindeki `katalog:gespeichert` dinleyicisi; olayı `module/verordnung-maske.js`
  `rzIcd`/`rzIcd2` doldurulunca atar. `attachDiagnoseSearch`'in tek bağlandığı yer `DIAGNOSE_FIELDS`
  (`rzIcd`, `rzIcd2`, `rzDg`) — başka ICD giriş yolu yok, kapsama tam.
- 30.09 (canli-test P1/P3) — ICD sondaki "-" kodun parçası değil (gkv-302). Yeni: `api-backend/billing/utils/icd-code.js`
  → `icdOhneStrich` (tek ortak backend normalizer; frontend karşılığı `icd-dg-match.js` `normalizeIcd`), `icdAbfrageKodes`
  (icd10_titles için k ve k- birlikte), `icdTerminalMap` (tiresiz anahtarlı harita, terminal=false kazanır). Nerede: preflight
  `isValidIcd10`/V:01016, `builder.js` DIA listesi, `abrechnung.routes.js` mapper + terminal sorgusu. Ayrıca `katalog-suche.js`
  → `setzeNichtEndstaendigHinweis` (hint DOM, eskiden `attachDiagnoseSearch` içinde kapalıydı) + `hinweisFuerGespeichertenKode`
  (dinleyici bağlı olmasa da çalışır; `verordnung-maske.js` `fuelleMuster13` doğrudan çağırır — taze yüklemede focusin yoktu).

### 30.09.2026 · Reform S3.8a — Karten-IK ≠ Kostenträger-IK; yerel "bugün"
- e665aca — Reform S3.8a (gkv-302, Anlage 1 TP5 V21 §5.5.2 / §5.5.3.1). Niye: Karten-IK (kartta
  basılı) `prescriptions.krankenkasse_ik`'ye yazılır; Kostenträger-IK **her zaman ondan türetilir**,
  DTA'daki sessiz geri düşüş kaldırıldı. Yeni:
  - `kartenIkNormalisieren` — **bilinçli ayna**: `module/krankenkasse-suche.js` ↔
    `api-backend/lib/rezept-felder.js`. Sunucu karar verir, ikisi birlikte değişir.
  - `kartenIkHinweise`, `kartenIkStatus`, `kasseAbrechnungsbereit` (`krankenkasse-suche.js`).
  - `kostentraegerAbfrage` (`rezept-felder.js`) — `kostentraeger_auswahl` view'ının filtre aynası
    (echt/active/gkv/valid_to). View'ın filtresi değişirse bu da değişir.
  - `kartenIkPflicht` (`dta/builder.js`), yeni `api-backend/billing/utils/karten-ik.js` →
    `kartenIkFehler`, `istKartenIk`; preflight kuralı `V:01017`.
  - Nerede: Muster-13 maskesi, OCR, `/rezept/confirm`, DTA mapper'ları, §302 liste "bereit" rozeti
    (`dashboard.js` + `abrechnung-auswahl.js`).
  - ⛔ **İkinci IK çözümleyici yazılmaz.** Tek kaynak: `kostentraegerIkAufloesen` (sunucu, karar) /
    `aufgeloesteIk` (istemci, yalnız gösterim).
- d92e422 — `dashboard.js`'te 7 "bugün" varsayılanı `toISODate` (= `alsISODatum`) ile yerel güne.
  Kural: "bugün" için `toISOString().slice(0,10)` yazılmaz (akşam saatinde ertesi güne kayar).
  - **Kalan örnekler (30.09 sayımı, dokunulmadı — karar sahibi builder/Kemal):** `dashboard.js`
    3 yer (biri dosya adı, zararsız); `module/` altında `abrechnung-detail`, `behandlungsbestaetigung`,
    `rechnung-zahlungseingang`, `termin-leistungen`, `zuzahlung-befreiung`; ve **S3.8a'nın kendi
    `kostentraegerAbfrage` varsayılan parametresi** (sunucu, UTC konteynerde gece 00–02 arası
    `valid_to` filtresi bir gün geride kalır — küçük ama aynı kural).

### 30.09.2026 · Podoloji reform sprinti — tarih biçimleyici birleşimi, S2.3b onay geçerliliği
- f30f407 — `module/datum.js` yeni `datumDe(wert, leer='')`. Niye: `eingangsbefundung-regel.js` ve
  `fussbefund-archiv.js`'teki iki farklı davranışlı kopya tek yere indi (Kemal onayı). Saf
  YYYY-MM-DD regex'le (saat dilimi kayması yok), zaman damgası `alsISODatum` ile yerel güne.
  Nerede: `befundungFuerLeistung` (regel dosyası `datumDe`'yi re-export ediyor, eski importlar
  kırılmıyor) ve `renderFussbefundArchiv` (`leer='—'`). 29.09 kaydındaki regel-içi `datumDe` artık
  buraya taşındı.
  - **Bilinçli dokunulmayan kopya adayları** (karar Kemal'in, INDEX'te aday olarak kalır):
    `verordnung-aus-ocr` → `alsDeutschesDatum`, `verordnung-pruefung` / `heilmittel-fristen` →
    `deDatum` ve benzerleri. Yeni tarih biçimleyici yazılmaz — `datumDe` kullanılır.
- f8ea2aa — Reform S2.3b: `bestaetigungNochGueltig` + `gueltigBestaetigteIds`, ayna çifti
  `api-backend/billing/utils/offene-einheiten.js` ↔ `module/offene-einheiten.js` (S2.3'ün devamı).
  Niye: Bereit'te açık birimle onaylanan reçete Erstellen'de ikinci kez sorulmasın; offen sayısı
  değiştiyse veya ileri tarihli Termin varsa onay düşer, yeniden sorulur. Nerede: sunucu kapısı
  `abrechnung.routes.js` → `create-podologie`; istemci `module/abrechnung-auswahl.js` (ön seçim +
  onay diyaloğundan hariç tutma). ⚠️ `prescription_validations`'ı **okuyan ilk yer** (önceden
  yalnız yazılıyordu) — tablonun kolon/anlam değişikliği artık bu iki kapıyı da etkiler.
  Ayna kuralı S2.3 ile aynı: sunucu otorite, ikisi birlikte değişir.

### 29.09.2026 · Podoloji reform sprinti S1.12 + S2 + S3 — Befundpauschale önerisi, Test dosyası, Abrechnung/Termin/Fahrtenbuch
- S2.1 (13d4351) — `api-backend/billing/api/betriebsart.js` yeni `verordnungFestschreiben(betriebsart)`.
  Niye: §302 Test dosyası (Anhang 2 Kap. 9 §5, keine Zahlung) reçeteye `belegnummer` yazıp GoBD
  kilidini tetikliyordu, reçete bir daha faturalanamıyordu. Nerede: `abrechnung.routes.js` →
  `create-podologie` — test'te `prescriptions` güncellemesi ve belegnummer döngüsü atlanır.
  ⚠️ Physio `/abrechnung/create` ve Korrektur yolunda aynı hata **bilerek bırakıldı** (fizyo
  ertelendi) — o yollara dokunulduğunda bu yardımcı oraya da bağlanmalı, ikinci kural yazılmamalı.
- S1.12 (ee51827) — `module/termin-leistungen.js`: `mitBefundungsvorschlag()` artık satır eklemiyor,
  `vorschlag` döndürüyor; yeni `vorschlagText()`, `zeilenFuerTermin()`, `raeumeAngenommenenVorschlag()`,
  iç `zeichneVorschlag()`/`serieAktiv()`. Niye: 05.09 kararı ("Befundpauschale önerilir, işaretsiz")
  arayüzde uygulanmamıştı; öneri otomatik satır olarak kaydediliyor, S1.10'dan beri her seri
  randevusuna 78030 (yeni hastada 78040) kopyalanıyordu. Nerede: Terminmaske (tekli + seri,
  "Serie verteilen" dahil), `speichereLeistungen`. `module/eingangsbefundung-regel.js` yeni
  `datumDe()` (ISO→TT.MM.JJJJ), ipucu metni "eingeplant/dokumentiert".
  `api-backend/billing/dta/befundpauschale-regeln.js` (d)+(e) iki sert kural; frontend aynası
  `module/abrechnung-auswahl.js` → `podoBefundOhneBehandlung()`. Kural iki yerde bilinçli (sunucu
  otorite, istemci ön uyarı) — ayna değişirse ikisi birlikte değişir.
  - **Kopya adayı notu:** `eingangsbefundung-regel.js` artık iki farklı `?v=` ile import ediliyor
    (`termin-leistungen` → 20260929, diğerleri → 20260920s). Tarayıcı iki ayrı modül örneği yükler.
    Saf modül olduğu için bugün zararsız; modüle durum (state) eklenirse iki kopya ayrışır.
    Bir sonraki dokunuşta `?v` birleştirilmeli.
- S2.2 (36fb9ff) — `module/abrechnung-detail.js` yeni `etikettFuer()`, `istTestDatei()`. Niye: dosya
  detayında karışık dil + test dosyası gerçek dosyadan ayırt edilmiyordu. Nerede: Abrechnung → dosya detayı.
- S2.3 (2c3fc45) — `api-backend/billing/utils/offene-einheiten.js` + ayna `module/offene-einheiten.js`.
  Niye: açık birim = `anzahl_einheiten` − iptal edilmemiş `podologie_behandlungen`; açık birimle
  faturalamada 428 `OFFENE_EINHEITEN`, bilinçli onay `prescription_validations`'a yazılır. Kural iki
  yerde bilinçli (sunucu kural sahibi). ⚠️ Ham satırda `anzahl_einheiten`, `verordnung-topf`'ta
  `behandlungseinheiten` — ayna değişirse ad çevirisine dikkat.
- S2.4 (9a71119) — `module/abrechnung-auswahl.js` yeni `ansichtNachErstellung()`: Erstellen sonrası
  "Bisherige"ye geçiş kararı; boş durumda protokol çizimi. Nerede: Abrechnung → Erstellen.
- S2.6 (8486dee) — `api-backend/billing/dta/hausbesuch-regeln.js` `hausbesuchRegeln()` + ayna
  `podoHausbesuchSperren()` (`abrechnung-auswahl.js`) + yeni `module/podo-hausbesuch.js`
  (Tagesbehandlung). Niye: 79933/79934 yalnız Hausbesuch=Ja iken faturalanabilir (Podo Anlage 3 c)).
- S2.7 (e2144ac) — `api-backend/billing/utils/ik-fehlt.js` `ikFehltAntwort()` + ön yüz `zeigeIkKnopf()`
  (`abrechnung-auswahl.js`). Niye: IK yoksa anlaşılır metin + Einstellungen'e düğme.
  - **Kopya notu (bilinçli bırakıldı):** IK çözümlemesi 3 yerde (physio upsert, podo, korrektur) —
    birleştirilmedi; fizyo ertelendiği için. O yollara dokunulduğunda tek yardımcıya indirilmeli.
- S3.1 (1fb3a7e) — yeni `module/lead-felder.js`: `leadGeburtsdatum`, `leadHausbesuch`,
  `leadMetadataZusammenfuehren`. Niye: `leads` sütunu kaynak, metadata üzerine yazılmaz birleştirilir.
- S3.2 (f117668) — yeni `module/vorlagen-seed.js` (`DEFAULT_VORLAGE_SEEDS`, `fehlendeSeedZeilen`,
  `seedeVorlagen`): tek toplu insert yerine satır satır fallback; migration 0043. `seedMissingVorlagen`
  `dashboard.js`'te ince sarmalayıcı olarak duruyor, gövdesi bu modüle indi.
- S3.3/S3.4 (cc6f346) — Fahrtenbuch: `window.__fb`, `saveQuickVehicleHandler`, `openQuickVehicleModal`
  **SİLİNDİ** (araç hızlı-ekleme ikinci yolu). Yerine `openVehicleEditModal(v, { zurueckZuFahrtStart })`;
  `saveVehicleEdit` → çekirdek `saveVehicleEditCore`. Kopya kapandı: araç kaydı tek yoldan.
- S3.5 (a541ae3) — yeni `module/termin-fehler.js`: Terminmaske hata kutusu (Speichern düğmesi yanında),
  `confirm()` yerine kendi dialog.
- S3.6 (5e764a8) — `katalog-suche.js` yeni `nichtEndstaendigHinweis()`; preflight `icdTerminal` → V:01016
  uyarısı. Nerede: ICD seçimi + Podologie-Preflight.
- S3.7 (22480aa) — yeni `module/podo-arztangaben.js`, `module/lanr-pruefung.js` (preflight `isValidLanr`
  aynası), `api-backend/billing/utils/arztangaben.js` `fehlendeArztangaben()`. Niye: Arzt-Nr./imza
  yoksa ne Behandlung ne "Bereit". LANR kuralı iki yerde bilinçli (sunucu otorite).
- S3.9 (0418566) — `katalog-suche.js` closeDropdown/Escape: liste güvenilir kapanır, Escape yalnız listeyi kapatır.
- S3.10 (410cc6f) — `customer_name` yalnız ad; okuyucular eski veriyi `parseNameMitGeburt` ile tolere eder.
- S3.11 (7331d46) — `termin-leistungen.js` yeni `zeilenMinuten()` (süresiz Befundpauschale = 0 dk);
  `schlageBefundungVor` export edildi (Folgetermin yolu kullanıyor).
- S3.13 (46faff6) — yeni `module/fahrt-beenden.js`: Tagesbehandlung'dan "Fahrt beenden";
  `openFahrtEndModal` opsiyonel bağlam alır (ikinci modal yazılmadı).

### 28-29.09.2026 · Podoloji reform sprinti S1 — Termin ↔ Verordnung, Tagesbehandlung
- S1.11 (24d751b) — yeni `module/termin-mail-angebot.js`: `mailAngebotZustand` (saf),
  `istPodoOhneRechnung`, `oeffneMailAngebotModal`. `openMailOfferModal` `dashboard.js`'ten buraya
  **taşındı** (kuşatma, -52 satır). `meldePodoSerienBindung` artık `_physioFlow.podo = true` koyuyor;
  `proceedToRechnungForPhysio` podo'da erken çıkıyor. Niye: podo serisinden sonra, henüz tek seans
  yokken fatura adımı açılıyordu (podoloji kararı). Nerede: `maybeOfferAppointmentConfirmEmail`.
  Ayrıca `zeigeVerordnungenFuerTermin` artık `sb/ownerId/leadId`'yi `rendereVeroKarten`'a geçiyor —
  maskedeki Verordnung sayacı podo'da 0/3 gösteriyordu (S1.3 podo dalı maskeye de bağlandı).
- S1.10 (32f1a4d) — `module/termin-leistungen.js`: `speichereLeistungen` artık tek id YA DA dizi
  alıyor; yeni `speichereLeistungenFuerErstellte(created, {showToast})`. Niye: seri randevuları
  (`batch-create`, `batch-create-explicit`) `booking_leistungen` yazmıyordu, KI yolu süreyi
  katalogdan alıyordu (canli-test P1: 65 dk yerine 35 dk). Nerede: `bkSaveBtn` manuel seri dalı,
  `aiSuggestConfirm`; `aiPrefSubmit` ve onay payload'ı `duration: leseDauer()`. Backend
  `ai-suggest-series` isteğe bağlı `duration` (1-480) alıyor, yeni route yok. Tekil ve seri
  kayıt aynı yazıcıdan geçiyor — `booking_leistungen` için ikinci yazan yol açılmadı.
- S1.9 (dbd79f0) — `module/heilmittel-fristen.js` yeni `pruefeBehandlungsbeginn` (saf; 28/14 gün,
  Berlin günü). `module/frequenz-pruefung.js` yeni `pruefeErsttermin` (yalnız podo, yalnız ilk
  randevu → BLOK); `bewerteAbstand` 4. parametre `pruefeUnterbrechung`; `pruefeFrequenz` podo'da
  `ladePodoTermine`'den okuyor, kesinti kuralı yok, UI1/UI2 muaf. Niye: `gkv-302`, HeilM-RL §16
  Abs. 4 S. 5 ve §15 — eski kod FAK Nr. 11'i ters okuyordu (podolojiye 12-hafta kesinti kuralı
  uyguluyordu); podo frekans kontrolü `prescription_sessions` üzerinden sayıldığı için fiilen
  ölüydü. Nerede: `bkSaveBtn`, `aiSuggestConfirm` (KI seri yolu, `batch-create-explicit` öncesi).
  **Tek kaynağa inen hesaplar:** `podologie-abrechnung.js` `vordAlerts` / `podSaveBehBtn` ve
  `dashboard.js` `computeRxDeadlineAlerts` / `loadUeberblickDeadlines` artık ortak
  `behandlungsbeginnFrist` kullanıyor (dringlich önceden atlanıyordu). 14/28 hesabının ön yüzde
  ikinci bir kopyası kalmadı. Bilinçli ayna: `api-backend/ai/validators/standardRules.js`
  (`DEFAULT_/DRINGEND_GUELTIG_TAGE`) — ayrı deploy yüzeyi, kopya adayı sayılmaz; kural değişirse ikisi.
- S1.8 (72e56cb) — `module/podo-einheiten.js`: yeni `bindePodoSerie`, `bindePodoSerieVonRezept`,
  `meldePodoSerienBindung`; `zeichnePodoEinheiten` yeni `aufSerie` enjeksiyonu; `ladeVerordnung`
  select'ine `frequenz`, `hausbesuch`. Niye: podolojide seri düğmesi gizliydi; KI seri yolu podo
  reçetesinde `prescription_sessions` üretiyordu (tuzak — podolojide seans tablosu yok). Nerede:
  `linkBookingsToPrescriptionSessions` başı (karar `rx.therapie_bereich`'e göre) + manuel
  `batch-create` yolu. Aşımda bağlama yapılmaz, fazla randevular bağsız kalır (`podoloji` +
  `gkv-302`, Anlage 3 lit. f).
  `module/termin-aktionen.js`: yeni `frequenzErkannt`, `normalisierePodoFrequenz`;
  `uebernimmSerienfrequenzAusRx` + `setFreqValue` `dashboard.js`'ten buraya **taşındı** (kuşatma).
  Niye: boş/tanınmayan podo frekansı sessizce haftalığa düşüyordu; "alle N Wochen"da eski hafta
  günü kutuları işaretli kalıp batch-create'te fazla randevu üretiyordu (**Physio'yu da
  etkileyen** hata). Nerede: `verteileOffeneSitzungen` (yalnız podo dalı), `openBookingFromRxPreset`.
- S1.4 (45d91c3) — yeni `module/podo-behandlungen-oeffnen.js`: `oeffnePodoBehandlungen`
  `dashboard.js`'ten buraya **taşındı** (kuşatma; `dashboard.js`'te ince sarmalayıcı +
  `podoBehandlungenDeps()` enjeksiyonu). İkinci parametre `{ vordId, datum, mehrdeutigFragen }`
  — niye: tarihsiz `setPodVorwahl` çağrısı Tagesbehandlung ön seçimini eziyordu; eski
  çağıranlar yalnız `leadId` ile çağırıyor, davranışları değişmedi. Yeni yardımcılar
  `terminIstPodo`, `terminDatum`, `terminInZukunft`, `terminStartenPodo`. Nerede:
  `handleTerminStarten` (normal + Hausbesuch dalı) — podoloji randevusu artık Physio'nun
  `markPrescriptionSession` yolunu değil Tagesbehandlung'u açar (reçete + randevu günü).
  Gelecek tarihli randevuda onay sorulur; bağsız randevu + 2 laufend reçetede ön seçim
  yapılmaz (`podoloji` ajanı önerisi). Bu, `podBehandlungsdatumVorschlag`/`setPodVorwahl
  { datum }` için beklenen ilk çağıranı bağladı (aşağıdaki 2d8aea5 maddesi).
- S1.3 (2a596dc) — `TERMIN_SELECT` ve `loadScheduleBookings` select'ine `verordnung_id`;
  `openBookingActionModal` `wunschRx` zincirine `booking.verordnung_id`;
  `module/termin-verordnung.js` `rendereVeroKarten` opsiyonel `sb/ownerId/leadId` + podo dalı
  (`ladePodoTermine` + `terminZaehler`, sayaç `[data-vero-zaehler]` asenkron dolar). Niye:
  panel podolojide aynı anda "0/3" ve "keine aktive Verordnung" gösteriyordu (podolojide
  `prescription_sessions` yok, sayım `bookings.verordnung_id` üzerinden). Nerede:
  Termin-Aktionen paneli.
- `module/termin-verordnung.js` `waehleVerordnung` podo dalı (b41d31d) — niye: kartla
  kaydedilen podoloji randevusu `bookings.verordnung_id` almıyordu. Nerede: Terminmodal kart
  seçimi (`dashboard.js` `selectVerordnung`).
- `module/termin-verordnung.js` `zeigeVerordnungenFuerTermin`, `resetVerordnungFelder`,
  `verdrahteAbwahl`, `aktualisiereBindungBeimSpeichern` (2db4146) — niye: düzenleme penceresi
  Verordnung kartlarını gizliyordu, UPDATE kolu bağlamıyor/çözmüyordu; `loadBkVerordnungen` ile
  `openBookingModal`'ın **ortak** kart-yükleme yolu (ikinci bir yükleyici yazılmasın diye).
  Nerede: `openBookingModal`, `loadBkVerordnungen`, `bkSaveBtn` UPDATE kolu.
- Yeni `module/podo-behandlungsposition-regel.js` `behandlungspositionVorschlag` +
  `podologie-abrechnung.js` `podVordBehandlungsposition`; `erstePositionAusItems` artık
  `verordnung-pruefung.js`'ten export (65a1b9e) — niye: Tagesbehandlung reçetedeki tedaviyi
  önseçmiyordu (a/b → 78010, c → 78010 öneri); export, 3. kopya yazılmasın diye. Nerede:
  `loadPodologieBilling` Leistung kutuları.
- Yeni `api-backend/billing/dta/befundpauschale-regeln.js` `befundpauschaleRegeln` + ön yüz
  aynası `module/abrechnung-auswahl.js` `podoBefundOhneBehandlung` (0520c3f) — niye: 78030 aynı
  gün tedavisiz = sert blok, 78040 reçetede hiç tedavi yoksa = atlanabilir blok (`gkv-302`).
  Nerede: `create-podologie` sperren döngüsü; Neue Abrechnung listesi.
  **BİLİNÇLİ AYNA** (backend/frontend ayrı deploy yüzeyi) — kopya adayı sayılmaz; biri
  değişirse ikisi.
- Yeni `module/podo-behandlungsdatum-vorwahl.js` `podBehandlungsdatumVorschlag`,
  `setPodVorwahl(id, { datum })` genişledi (2d8aea5 + hotfix 94c753c) — niye: Tagesbehandlung
  tarihi hep "heute" idi. Nerede: **henüz çağıran yok**; S1.4 "Termin Starten"
  `setPodVorwahl(vordId, { datum: randevu günü })` ile bağlayacak.
- `tools/check-syntax.sh` (pre-commit, 90c5652) — niye: 2d8aea5'teki template-literal backtick
  hatası canlı dashboard'u boşalttı; `npm test` o modülü yükleyemiyor.
### 26.09.2026 · QA-Fix `2007c8e` — datetime-local yerel, arama seçimden sonra susar
- **Yeni export `module/datum.js` `alsDatetimeLocal(d)`** — Zeitpunkt'u yerel okuyup
  `<input type="datetime-local">` için `YYYY-MM-DDTHH:MM` yazar; `new Date(feld.value)` ile
  kaydetmenin tersi. Niye: `openBookingModal` `start_time.substring(0,16)` ile UTC metni forma
  yazıyordu → 2 saat kayma, değiştirmeden kaydetmek termini kaydırıyordu. İlk kullanım:
  `dashboard.js` `openBookingModal` (`bkStart`). **Aynı işi elle yapan ikizler (henüz göçmedi):**
  `dashboard.js` Fahrtenbuch-Edit `toLocal = iso => iso.slice(0,16)` (`fbEditStartedAt/EndedAt`,
  timestamptz → aynı UTC kayması şüphesi, canlıda doğrulanmadı) · getTimezoneOffset hilesiyle
  inline yerel metin: `loadSlots`, `openManualBooking` (`bkStart.min`), `messDatum` varsayılanı.
- **Kapalı yardımcı `katalog-suche.js` `attachAutocomplete` → `verwirfSuche()`** (export değil) —
  seçim/blur sonrası bekleyen debounce'u ve yoldaki RPC cevabını geçersiz kılar (dropdown dolu
  alanın üstünde yeniden açılıyordu). Kullanım: `selectItem` + blur zamanlayıcısı. İkizi yok.
- Harita bu commit'te tazelenmedi (paylaşılan dizinde Ops #304 oturumunun commit'siz haritası);
  o oturumun commit'iyle birlikte üretilecek.

### 26.09.2026 · Ops #304 Nachtrag — iki ICD alanı, DG'ye tek yazan
- **Yeni modül `module/icd-dg-verdrahtung.js`** (`verdrahteIcdDg`, `icdAufZweiFelder`,
  `icdKodesAusFeld`) — `dashboard.js` `_wireDgIcdPair` buraya taşındı (kuşatma). Niye: test
  edilebilsin (`module/icd-dg-verdrahtung.test.js` 19 test + `tools/browser-probe/icd-dg-probe`
  gerçek maskede klavye/Tab ile 15 kontrol) ve kurallar: (1) `rzIcd` **ve** `rzIcd2` birlikte
  sayılır; (2) ilk alanda iki kod + ikinci boş → çıkışta ikinci kod `rzIcd2`'ye (`icd10` tek kod:
  `preflight.js` V:01002); ≥3 kod → taşınmaz, ipucu + kaydederken `formatErrors` (sperre yok —
  `gkv-302`: 3+ kodlu Verordnung geçerli); (3) Fachbereich **maskeninki** (`rzTherapieBereich`),
  yoksa mandantınki — `praxis` mandantında kural yoktu, otomatik susuyordu; (4) DG elle
  boşaltılınca hemen yeni öneri; (5) "passt nicht" ipucu uygun grupları da söyler.
  Fachlich: `podoloji` + `gkv-302` 26.09.2026. İlk kullanım: Muster 13.
- **Kopya kararı verildi (26.09.2026, kullanıcı devretti):** `rzDg`'ye otomatik yazan artık
  yalnız `verdrahteIcdDg`. `module/verordnung-podo.js` `dgAuswahlEingrenzen` yalnız seçim
  listesini daraltır (`data-pod-erlaubt`), DG yazmaz, "passt nicht / zulässig" satırlarını da
  basmaz. Niye: iki yazan + iki kriter = ağ yarışı; işaretsiz DF hiç geri alınmıyordu (d/d2
  canlıda bu yüzden kaldı) ve aynı ipucu iki yerde çıkıyordu.
- `api-backend/billing/dta/preflight.js` — `icd10` boş + `icd10_2` dolu: V:01002 boş alanda
  yanlış alarm veriyordu ve tek kod hiç denetlenmiyordu (`gkv-302` buldu). `preflight.test.js` +1.
- `module/icd-dg-verdrahtung.js` `icdMehrAlsEinKodeJeFeld` (26.09.2026 akşam) — `saveRezept`'teki
  „Trotzdem speichern?" kuralı modüle alındı. Niye: canlı turda yerel `confirm()` otomasyonla
  doğrulanamadı; kural artık testli. Tek kullanım: `dashboard.js` `saveRezept`.
- `dashboard.js` `podoCtx()` — ölü `_wireDgIcdPair` aktarımı silindi. `wireM13Toggles` —
  Fachbereich değişince ICD yeniden değerlendirilir.
- i18n `pod_icd_nach_feld2`, `pod_icd_je_feld` (de/en/tr) · cache `dashboard.js` ve
  `verordnung-podo.js` `?v=20260926a` · `modul-probe.html` listesi · `npm run probe` +`icd-dg-probe`.

### 25.09.2026 · Ops #304 — DG-Automatik nimmt nur Eindeutiges, Papierwert gewinnt
Yeni fonksiyon yok, silinen yok; davranış değişikliği.
- `icd-dg-match.js` `dgVorschlag()` — `auto` artık yalnız başka hiçbir grup `icd_accept` ile
  eşleşmiyorsa döner (`kandidaten.every(k => k === auto)`). Niye: E11.74 + L60.0 `auto:'DF'`
  veriyordu, oysa DF/UI1/UI2 hepsi mümkün; DG kâğıttan gelmeli (Podologie-Vertrag Anlage 3
  Ziffer 5 j). **`autoSelectDg` bilinçli olarak değişmedi** — `api-backend/ai/validators/icdDgRules.js`
  ile parite (ayna çifti, biri değişirse ikisi). Tek tüketici: `dashboard.js` `_wireDgIcdPair`.
- `dashboard.js` `_wireDgIcdPair` — `dataset.manualOverride` kalktı, yerine `dataset.dgAuto`
  (otomatiğin kendi koyduğu değer). `_setDgProgrammatically` yalnız boş alanı ya da kendi
  değerini değiştirir; `''` kendi önerisini geri alır (ICD alanından çıkışta: belirsiz ya da ICD
  silindi). `markManual` yalnız `change`'i dinler, `dgAuto`'yu siler → focusin/`input` dürtüsü
  ve `verordnung-podo.js:schreibe()` otomatiği artık kapatmaz. >1 aday → aday ipucu her zaman.
- `dashboard.js` köprü `ensureDgIcdWiring` (tek çağıran `module/verordnung-maske.js`
  `fuelleMuster13`) — yüklemeden önce `dgAuto` silinir: tarama/düzenleme/Folgeverordnung ile
  gelen DG kâğıt değeridir, üzerine yazılmaz.
- i18n `pod_icd_mismatch` (de/en/tr) yeniden yazıldı · cache `?v=20260925a` · `module/icd-dg-vorschlag.test.js` +2 test.
- İlk kullanım: Rezept-Maske Muster 13 (`rzIcd` → `rzDg`), podoloji.
- **Açık kalan:** DG alanına ikinci yazan yol `module/verordnung-podo.js` `dgAuswahlEingrenzen` /
  `podRegelnLaden` — kopya kartı Melih'te, karar bekliyor. Bu değişiklik onu çözmedi, yalnız
  `schreibe()`'nin otomatiği kapatmasını engelledi.

### 01.10.2026 · Reform 3.12 — PHI-Schattenspalten aus, Fahrtenbuch ohne Patientendaten
- `module/fahrtenbuch-regeln.js` (neu): `fahrtReferenz` (P-XXXXXXXX aus `booking_id`, keine neue Spalte),
  `fahrtZweckUndZiel`, `fahrtAnzeigeText` (maskiert lead_id-Zeilen + Altzeilen „Hausbesuch <Name>"),
  `fahrtenbuchCsv` (11 Spalten, kein Name/Anschrift), `patientenverzeichnisCsv` (getrennter Export,
  nur auf Anforderung des Finanzamts), `csvHerunterladen`. Niye: S-35, legal-de/OFD Frankfurt 19.01.2011.
  Nerede: `dashboard.js` `saveFahrtEndHandler` (Upsert), `loadFbFahrten`, `openFbFahrtEditModal`,
  `exportFbFahrtenCsv` + neuer `exportFbPatientenverzeichnisCsv` (Knopf `fbFahrtenExportVerz`).
- Backend: `/rezept/confirm` + `PATCH /rezept/:id` schreiben `ocr_raw_response`/`ocr_raw_enc`/`icd10_enc`/
  `phi_encrypted` nicht mehr; `encryptPHI`-Import + Start-Warnung aus `server.js` entfernt
  (`lib/phi-encrypt.js` + Schlüssel-Selbsttest bleiben). Wächter: `api-backend/lib/phi-nicht-schreiben.test.js`.
- `select('*')` auf `prescriptions` im Browser verengt: `rechnung-dmrz.js`, `dashboard.js` `handleSessionDrop`.

### 30.09.2026 · Podologie-Reform S4-1 (commit 8716a3d) — Aktionsleiste, Folgetermin, Vorbelegungsgrund, Behandlungstag
- `module/termin-aktionsleiste.js` (neu): `verdrahteAktionsleiste`, `verordnungsZiel`, `SICHTBARE_AKTIONEN`,
  `MENUE_AKTIONEN`. Niye: Konsey S0 (30.09) — rechtes Terminpanel (`#bkActionModal`) höchstens 6 sichtbare
  Knöpfe, Rest im Menü „Weitere Aktionen". Nerede: Verdrahtungsaufruf in `dashboard.js`.
- `module/termin-folge.js` (neu): `folgeterminStart`, `folgeLeistungen`, `oeffneFolgetermin`, `alsLokalesDatetime`.
  Niye: Folgetermin aus dem rechten Panel — füllt die bestehende Neuer-Termin-Maske (`prefillBookingModal`)
  mit demselben Patienten/Hausbesuch/Verordnung/Leistungen, Datum aus der Verordnungsfrequenz
  (`sollAbstand`). Keine zweite Maske.
- `module/podo-vorbelegung-grund.js` (neu): `tagesVorbelegungGrund`, `befundGrundText`, `verordnetZeile`.
  Niye: Konsey S0 Beschluss 2b — Grundtext zur Vor-/Vorschlagsbelegung + Zeile „Verordnet: 78xxx".
  Keine neue Regel, nur Texte. Nerede: `podologie-abrechnung.js`, `termin-leistungen.js`.
- `module/podo-behandlungstag-regel.js` (neu): `abrechenbareBehandlungstage`, `bestehenderBehandlungstag`,
  `zweiterBehandlungstagFrage`, `datumTTMMJJJJ`, `ABRECHENBARE_BEHANDLUNG`. Niye: gkv-302 30.09
  (HeilM-RL § 12 Abs. 8) — Rückfrage beim zweiten Eintrag am selben Tag (`podologie-abrechnung.js`
  `loadPodologieBilling`) und „Bereit" nur mit ≥1 abrechenbarem Behandlungstag (`abrechnungsstatus.js`
  `oeffneStatusDialogFuer`).
- Signaturänderungen: `setzeAktionsSichtbarkeit(hatTermin, podologie)` (termin-panel.js),
  `vorschlagText(code, {…, grund})` (termin-leistungen.js).
- **Kopya adayları (fonksiyon-ustasi 30.09, karar Kemal'de, birleştirilmedi):**
  `alsLokalesDatetime` ↔ `module/datum.js` `alsDatetimeLocal` (aynı çıktı);
  `datumTTMMJJJJ` + `podo-vorbelegung-grund.js` yerel `datumDe` ↔ `module/datum.js` `datumDe`;
  `abrechenbareBehandlungstage` ↔ `verordnung-uebersicht.js` `istBehandlungseinheit` — iki ayrı soru
  (kasıtlı), ama **78620** iki yerde zıt sınıflanıyor (burada Behandlung, orada Zuschlag) → gkv-302 sorusu.

### 30.09.2026 · Podologie-Reform S4-2 (commit f14b2d8) — Fußbefund in der Tagesbehandlung, Folgetermin-Frage, Patientenpost-Status
- `module/podo-tag-zusatz.js` (neu): `fussbefundKopf`, `fussbefundBoxHtml`, `ladeLetzterBefund`. Niye: Konsey S0
  Beschluss 1a — aufklappbarer Fußbefund-Abschnitt in der Tagesbehandlung; zu nur „zuletzt am …", auf wird die
  vorhandene Karte (`mountFussbefund`) eingesetzt, die selbst nach `pat_fussbefund` schreibt — kein zweiter
  Schreibweg. Nerede: `podologie-abrechnung.js` `loadPodologieBilling`.
- Ebenda `folgeAusgangstermin`, `ladeTagesTermin`, `frageFolgetermin`, `FOLGE_FRAGE` (+ `podologie-abrechnung.js`
  `fragFolgetermin`, Verdrahtung). Niye: S0 Beschluss 1b — nach dem Speichern „Folgetermin jetzt anlegen?", legt
  nichts an, öffnet die vorhandene Maske über `termin-folge.js` `oeffneFolgetermin`. Hausbesuch: erst Fahrt
  beenden, dann fragen (`fahrtBeendenKlick` → `onFertig`).
- `module/lead-status.js` (neu): `LEAD_STATUS_DE`, `leadStatusLabel`. Niye: canli-test 30.09 P3 — Patientenpost-Badge
  zeigte Rohwert (`new`, `contacted`). Nerede: `dashboard.js` `renderB2C`. Unbekannte Werte bleiben roh.
- Signaturänderungen: `mountFussbefund(deps, preset, { wurzel })` (eingebettete Wurzel; Karte bleibt ein Exemplar),
  `oeffneFolgetermin` nimmt Ausgangstermin ohne `id` (dann keine Leistungen gelesen), `zeigeFahrtHinweis` → boolean.
- **Kopya kontrolü (fonksiyon-ustasi 30.09, birleştirilmedi):** `ladeLetzterBefund` — kopya değil; diğer
  `pat_fussbefund` okuyucuları (`fussbefund.js` `ladePatientenkontext`, `fussbefund-archiv.js`
  `renderFussbefundArchiv`, `patientenkarte.js` `ladeVerlauf`) tam liste/zaman çizelgesi çekiyor, aynı
  `ist_aktuell` kuralıyla; tek-tarih okuyucusu başka yok. `leadStatusLabel` — kopya değil, lead status için başka
  etiket haritası yok (`b2bStatusBadge` ayrı tablo, `abrechnungsstatus.js` ayrı eksen). `ladeTagesTermin` ↔
  `termin-laden.js` `ladeTerminVollstaendig` kopya değil (o id ile okur); ama **yakın aday:**
  `podologie-abrechnung.js` `podGeplanteHpnr` aynı soruyu (Verordnung'un o günkü termini) soruyor ve günü
  Berlin'e göre (`alsISODatum`) kesiyor, `ladeTagesTermin` tarayıcı yerel gece yarısıyla — iki gün sınırı kuralı.

### 30.09.2026 · Öffentliche Seiten + Anwesenheit (O-140) + S6 temizliği — builder bildirimi

- `module/public-owner.js` (neu): `slugAusKennung`, `kennungAusSuche`, `ladeOwnerId`. Niye: booking.html `?u=` ve
  booking-request.html `?business=` iki link şemasını tek yerde çözmek (Reform S4). Nerede: `booking-request.js` +
  `booking-request.html` inline modül.
- `module/anfrage-anliegen.js` (neu): `ANLIEGEN`, `zahlungsartenFuer`, `hausbesuchFrageNoetig`, `anliegenNotiz`,
  `anliegenFuerBereich`, `findAnliegen`, `heilmittelFrage`, `behandlungsartFuer` + metin sabitleri. Niye: podoloji
  Online-Anfrage kararları (Rezept / Nagelspange / ohne Rezept). Nerede: `booking-request.js`
  (`aktualisiereHausbesuch`, `setzeHausbesuch`, `behandlungsartAktuell`, `zeigeHeilmittelFrage`). `adressePflicht` silindi.
- `module/public-supabase.js` (neu): `getPublicClient`. Niye: canli-test P3 — iki `createClient` → „Multiple
  GoTrueClient instances". Nerede: booking-request.js + inline modül.
- `module/praxis-standort.js` (neu): `standortStatusText`, `mountPraxisStandort`. Niye: onprem O-140 — Nominatim
  CSP'ye takılıyordu, `clinic_lat` boş kalıyordu; konum owner cihazından `businesses.clinic_lat/lng`'e. Nerede:
  dashboard.js Anwesenheit yüklemesi. `ensureBusinessCoords` silindi.
- Silinen: `reportSidebarVisibility` (visibility_reports, 14.07'den beri 403 — db-ustasi W-07); login/kalender/setup
  EN/TR sözlükleri. Düzeltilen: `patient-termine.js` `ladePatientTermine` → lead_id; `akte-podo.js` fizyo Rezept
  listesini podolojide gizler.
- **Kopya kontrolü (fonksiyon-ustasi 30.09, birleştirilmedi — karar kullanıcının):**
  - 🔴 **Aday:** `booking.js:8-100` kendi owner çözümlemesini taşıyor (slug/URL kırpma, UUID, `INF-` RPC,
    `booking_slug` or-filtresi, businesses fallback) — `ladeOwnerId`'nin ikinci uygulaması. Kural farkı:
    `booking.js` `?business=` değerini slug olarak da kabul ediyor, `kennungAusSuche` UUID değilse reddediyor;
    `booking.js`'te PostgREST filtresine giden slug için `^[\w.-]+$` koruması yok. Fark: booking.js owner id'yi
    değil tam profil + business bağlamını istiyor → birleşirse `ladeOwnerId` sonrası profil ayrıca okunur.
  - 🟡 `booking.js:4` hâlâ kendi `createClient`'ını açıyor — tek istemci olduğu için uyarı üretmez, kopya değil.
  - 🟡 **Yakın aday (farklı tablo):** `dashboard.js` `ensureClinicLocation` praxis konumunu `profiles.clinic_lat/lng`'e
    (Fahrtenbuch geocode, adres üzerinden) yazıyor; `mountPraxisStandort` `businesses.clinic_lat/lng`'e (cihaz GPS).
    Aynı kavram iki tabloda — db-ustasi'ye sorulmalı; tek-praxis owner'da `businesses` kaydı olmayabilir.
  - `anfrage-anliegen.js` — kopya değil; Nagelspange kuralları dashboard/abrechnung'da HPNR/Befundpauschale düzeyinde,
    hasta tarafı Anliegen sorusu başka yerde yok.


### 07.10.2026 · M3 — lokale PDF417-Erfassung — Intentmeldung

- `module/rezept-barcode.js`, `rezept-barcode-scan.js`, `rezept-barcode-dialog.js`,
  `rezept-barcode-bestaetigung.js`: lokale Bild/PDF/Kamera-Erkennung und KBV-BFB-Muster-13-Parser.
  Zweck: Barcodewerte in bestehende `rezept-in-maske.js` / `verordnung-maske.js` übernehmen;
  Papiervergleich vor bestehendem Confirm/PATCH erzwingen. Kein zweiter Formular- oder Speicherweg,
  kein automatischer Cloud-Upload bei erfolglosem Scan. Erste Integration: Rezept anlegen im Dashboard.
- `module/podologie-heilmittel-position.js` (`podologiePositionFuerText`): kanonische deterministische
  HPNR-Zuordnung. `api-backend/lib/podologie-heilmittel-position.js` ist byteidentische generierte
  Spiegelung für Docker-Laufzeitgrenze; Sync-Test verhindert unabhängige Regelpflege. Bewusste Spiegelung,
  kein eigenständiger zweiter Mappingweg.
- `api-backend/lib/rezept-erfassung.js` (`validiereBarcodeErfassung`, `computedMitErfassung`):
  whitelisted Barcode-Provenienz in bestehendem `computed` für POST/PATCH; keine Barcode-Rohdaten.
- Kartenprüfung: erzeugt 07.10.2026, 3076 Funktionen / 373 Dateien. Gezielte Integrationsprüfung
  bestätigt bestehende Masken- und Speichernaht; kein konkreter Doppelweg gefunden.
- Vom Builder gemeldete Prüfung: 2864 Tests grün, Typecheck grün, Browserprobe 21/21.
  Echte Box, Telefonkamera und Live-Speichern bleiben offen; hier nicht erneut ausgeführt.


### 07.10.2026 · M3 Teamreview — Speicherlauf und Dialogabschluss — Intentmeldung

- `module/rezept-speicher-riegel.js` (`beginRezeptSpeicherlauf`): verhindert geänderte
  Formularwerte während asynchronem Speichern. Erster Einsatz: `dashboard.js` `saveRezept`;
  Eintrittssnapshot, disabled/inert, Prüfung vor Writes, Freigabe in finally. Bestehender
  Speicherweg bleibt erhalten.
- `module/bestaetigungs-dialog.js` (`zeigeBestaetigungsDialog`): bestehender Confirm-Dialog
  löst auch bei generischem Schließen/Escape mit false auf. Erster Einsatz: `dashboard.js`
  `showConfirmModal`-Wrapper. Zweck: hängende Speicherläufe und dauerhaft gesperrte Maske vermeiden.
- Vom Builder gemeldet: gezielte Tests 13/13 und Browserprobe 29/29; hier nicht erneut ausgeführt.
  Funktionskarte wird durch Builder aktualisiert.

### M3-Nachmeldung: Modal-Escape und gespeicherte Barcode-Verordnungen (07.10.2026)

`module/modal-escape.js` übernimmt bisherigen Dashboard-Escape-Handler, damit
Produkt und Browserprobe dieselbe Modalpriorität prüfen. Erster Einsatz:
`dashboard.js`; zusätzlich `tools/browser-probe/rezept-barcode-probe.html`.
Bestehendes `maskeEinbetten` montiert nach vollständiger Befüllung erneut
`mountBarcodeBestaetigung`: alte gespeicherte Bestätigung darf aktuelle Änderungen
nicht freigeben. `schreibeVerordnung` trägt frische Metadaten im PATCH; Backend
verlangt sie für gespeicherte Barcodequelle. Echte lokale UI/DB-Abnahme war Auslöser.

### 08.10.2026 · M4 — KI-Gateway und Freigaben — Intentmeldung

- `api-backend/ai/ki-gateway.js` (`executeKiTask`): gemeinsame Eintrittsstelle für bestehende
  KI-Tasks. Zweck: geschlossene Eingabeschemas, tenantbezogenes Wörterbuch, Maskierung,
  Restprüfung und gebundene Rückfragen vor dem Azure-Transport durchsetzen. Erste Integration:
  bestehende Backend-Task-Handler über `run`; Kategorie C und OCR bleiben früh gesperrt.
  `ki-schema.js`, `ki-woerterbuch.js` und serverseitiges `ki-rueckfrage.js` sind bewusste
  Schichten dieses Ablaufs, keine unabhängigen zweiten Task-Wege.
- `api-backend/ai/ki-einwilligung.js` (`createOwnerDecisionStore`): versionierte Owner-Entscheidung
  für Tenant und Box in separatem privatem Volume. Zweck: individuelle Freigabe zusätzlich
  zu Betreiber-, Mail- und Freitextschaltern prüfen; Standard bleibt ausgeschaltet.
  `ki-jeton.js` (`createJetonClient`) hält Transportberechtigung im RAM. Gateway-Callback
  `beforeSend` soll aktuelle Freigabe und Konfiguration unmittelbar vor jedem Send prüfen.
  Auditdaten dienen aggregierter Nutzungserfassung, nicht als Freigabe- oder Produktionsnachweis.
- `module/ki-client.js` (`requestKiTask`, `runMailDraftInUi`), `module/ki-rueckfrage.js`
  (`zeigeKiRueckfrageDialog`) und `module/ki-einstellungen.js` (`mountKiEinstellungen`):
  gemeinsamer Browservertrag für Task-Aufruf, abbrechbare Rückfrage und Owner-Einstellungen.
  Erster Einsatz: Dashboard-Mailentwürfe, Terminbestätigung und Einstellungen. Bestehende
  Termin- und Leistungswerte werden lokal wieder eingesetzt; B2B-Kontakte folgen Backend-Feld
  `company`. Browser-Spracherkennung bleibt ohne freigegebenen Audio-Endpunkt gesperrt.
- Funktionenkarte bei dieser Nachmeldung: erzeugt 08.10.2026, 3192 Einträge. Gezielte
  Karten- und Quellenprüfung bestätigt genannte Integrationsstellen. Diese Intentmeldung
  bestätigt weder abgeschlossene QA noch externe Provider-, Rechts- oder Produktionsfreigabe.

### Intentmeldung 14.10.2026 — Dashboard-QA-Fixes

- `booking/auth-guards.js`: bestehende Termin-Schreibwege prüfen Mitarbeiter und Leistungen vor Inserts gegen Praxiszugehörigkeit; historische inaktive Mitarbeiter bleiben für Statusänderungen zulässig.
- `booking/series.js` und `module/serien-termine.js`: gleiche Serienregeln im Backend und Vorschau; kein Termin vor Startdatum.
- `module/rechnung-zahlungseingang.js`: Eingaben vor Auth-Aufruf einfrieren, laufende Buchung sperren, unklaren Ausgang über Neuladen behalten. Browsersperre ersetzt keine serverseitige Idempotenz.
- `openInvEditor`/`loadInvPatients`: Zustand vor asynchronem Laden zurücksetzen, Editor erst nach vollständiger Initialisierung öffnen; verhindert private Rechnungen mit GKV-Summe.

### Intentmeldung 14.10.2026 — Kundenstartschutz

- `module/app-start.js`: gemeinsamer begrenzter Configloader und sichtbarer Startfehler mit Reload; erster Einsatz in `supabase-config.js` und Dashboard-Boot. Verhindert Clientinitialisierung mit leerer Config, künstliche Ownerrolle und Login-Schleifen.
- `loadModulePermissions`/`hasModuleAccess`: Inhaber benötigen keine Businesszeile; Mitarbeiter brauchen bestätigten Standort und gespeicherte Rechte. Fehlender Kontext bleibt gesperrt, keine erfundene Legacyfreigabe.
- `tools/test-browser-config.mjs`: ausschließlich Node-Frontendtests beantworten `/api/config` synthetisch; Produktcode behält strikte Prüfung.
- Backend-CORS normalisiert `SITE_URL` zum HTTP(S)-Origin; keine Änderung realer Umgebungswerte.

### Intentmeldung 15.10.2026 — Notizen, Warteliste, Mahnungen und Fahrtenreferenzen

- `module/patient-notizen.js`: bearbeitbare Felder gehören stets zum erfolgreich geladenen Patienten und Inhaber. Generationen verwerfen verspätete Antworten; Speichern nutzt festen Snapshot und Einzelsperre. Erster Einsatz: Dashboard-Notizen einschließlich Entwurf, Vorschau und Navigation.
- `module/warteliste-zeitfenster.js` und Backend-Spiegel `booking/warteliste-zeitfenster.js`: optionale Zeitgrenzen streng prüfen; bei zwei Grenzen muss Beginn vor Ende liegen. Erster Einsatz: Dashboard-Neuanlage/Bearbeitung und API-Neuanlage. Lokale Pickerbindung löscht veraltete Patienten-ID auch beim ersten Bearbeiten und bei Ladefehlern.
- `fahrtZeilenReferenz`: neue Fahrten erhalten volle UUID-Referenz; gespeicherte historische Referenzen bleiben in Tabelle, Zieltext und Export konsistent. Mehrdeutige alte Referenzen sperren CSV-Export. Gelöschte Fahrten werden im Änderungsprotokoll aus Audit-Snapshots zugeordnet; Abschluss prüft vorhandene Referenz vor Schreibbeginn.
- Mahn-POST nutzt bestehende `istZuzahlungBezahlt`-/`saldoJeRezept`-Regeln unmittelbar vor Insert und fordert nur offenen Rest. Keine atomare DB-Sperre gegenüber gleichzeitig eintreffenden Zahlungen; diese Grenze bleibt offen.

### Intentmeldung 16.10.2026 — sechs weitere Fehlerkorrekturen

- `module/zahlungsjournal-laden.js` / `erstelleZahlungsjournalLader`: bisheriger Dashboard-Loader als enges Modul; nur neueste Filtergeneration darf Zeilen, Leerzustand und Fehlermeldung setzen. Erster Einsatz `dashboard.js` → `loadBelegliste`.
- `pruefeAbrechnungssperre` erweitert: aktuellen Termin, alle verbundenen Sitzungen und alle Snapshot-Sitzungen frisch prüfen; bei unbekanntem Status, fehlender zugeordneter Verordnung oder Lesefehler keine Korrektur. `korrigiereNoShow` verwendet geprüften Terminstand.
- `createBookingsFromRequestFactory` behält bestehende Aufrufer und bietet optionalen atomaren Commit für manuelle Anfragebestätigung. Migration `0080` verknüpft Terminanlage und Anfrageabschluss mit Zeilensperre; fehlende RPC erzeugt 503 ohne nichtatomaren Fallback.
- `ausfall_status_buchen` (Migration `0079`): AF-Status und Journalbuchung in gemeinsamer DB-Transaktion, damit Journalfehler keinen bezahlten Halbzustand hinterlassen. API verwendet ausschließlich RPC für Statuswechsel.
- `billing/ausfall/faelligkeit.js`: gemeinsamer Resolver für eingefrorenes `faellig_am` in Ausstellung, Nachdruck und Mahnung. Altbelege ohne belegte Frist werden nicht automatisch gemahnt; Druckersatzwert ausdrücklich als unbestätigt ausgewiesen.
- Status dieser Meldung: lokal geschrieben/getestet, Migrationen noch nicht in SaaS angewandt; keine Livefreigabe. Bestehende mehrstufige No-show-Schreibkette bleibt außerhalb atomarer RPCs.

### Intentmeldung 18.10.2026 — gebundene Verordnung trotz Vorschlagsgrenze

- `module/termin-verordnung.js` / `ladeAktiveVerordnungenFuerTermin`: bestehende aktive Terminbindung bleibt sichtbar, auch wenn sie außerhalb der fünf neuesten Vorschläge liegt. Gemeinsamer patientengefilterter Direktnachschlag; abgeschlossene, abgerechnete und stornierte Verordnungen bleiben ausgeschlossen. Erster Einsatz: `zeigeVerordnungenFuerTermin` und Dashboard `openBookingActionModal`. Keine Änderung der Bindung durch den Loader.

### Intentmeldung 21.10.2026 — begrenzte Ops-Stabilisierung

- `module/blanko-hinweis.js` / `renderBlankoHinweis`: ersetzt unbestätigte Vergütungsampel in `loadPatientDetailRezepte`; Datum, Fristsignal und dokumentierte Sitzungen bleiben, keine Behauptung über Vergütungszone oder Budgetverbrauch.
- `cookie-consent.js` / `praxuraUmamiVorSenden`: flüchtige Versandfreigabe beendet nach Widerruf auch bereits geladene Messung; Reload nur nach gespeichertem Widerruf. Alter Opt-in wird bei nicht schreibbarem Speicher nicht aktiviert. Erster Einsatz: vorhandene Umami-Einbindung auf Marketingseiten.
- `api/_lib/mail-rate-limit.js`: zusätzliche kurze, größenbegrenzte Instanzbremse vor Kontaktmail und Demo-Buchung/-Verschiebung; flüchtige HMAC-Schlüssel. Keine globale WAF-Zusage. `mail-html.js` dupliziert bewusst nur den kleinen Backend-Escapevertrag, weil Vercel und Backend getrennte Deploymentgrenzen besitzen; Paritätstest vorhanden.
- `api/_lib/telemetry.js`: optionale technische Ereignisse für elf bestehende Vercel-Handler, ohne neue Funktion. Feste Route/Code/Status; endgültiges Envelope erneut bereinigt, keine fremden Anhänge/Kontexte. Ohne explizite Konfiguration keine Initialisierung. SDK-/Transportfehler dürfen Geschäftsantwort nicht beschädigen.
- `tools/diskcheck.mjs`: eigenständige lesende Block-/Inodeprüfung für spätere Betreiberüberwachung. UNKNOWN ist eigener Fehlerstatus. Keine Alarmzustellung, Installation oder Bereinigung; WSL-Grenze ausdrücklich dokumentiert.

Kartenumfang: `tools/` ist kein JavaScript-Scanroot des bestehenden Generators.
Die drei exportierten Diskcheck-Funktionen sind daher hier absichtlich dokumentiert,
aber nicht als generierte App-Funktionen ausgewiesen. Keine manuelle Indexergänzung.
### 13.10.2026 · Windows-Einrichtungsfenster (install.ps1, Stufe 1) — Intentmeldung

- `installieren/install.ps1`, Commit 1bee7189: `U` (Umlaut in ASCII-Datei), `UiStarten` + Skriptblock
  `$UiSkript` (WinForms-Fenster im STA-Runspace; darin `Rgb`/`Pt`/`Gr` — die Karte führt sie als
  Top-Level, sie leben im Skriptblock), `UiSchritt`, `UiMeldung` (TopMost-MessageBox), `UiAbschluss`,
  `UiZu` (schließt das Fenster vor jedem Skriptende — sonst PipelineStoppedException aus dem
  Zeitgeber), `KonsoleZeigen`. Niye: Konsey 2026-10-13 Windows-Kurulum-Sihirbazı Stufe 1 — Kemal
  wollte auf dem Test-PC ohne Kommandoeingabe einrichten. Nerede: nur `install.ps1`; `Log`/`Warn`/
  `Fehler`/`Frage` rufen sie auf, Schritt 6 startet `install.sh` in eigenem Konsolenfenster
  (Geheimnisse gehen nicht durch das Fenster). `-Text` = alter Textweg. Karte im selben Commit
  aufgefrischt (`--check`: taze, 3500 Einträge). Tutanak: `konsey/tutanak/2026-10-13-windows-kurulum-sihirbazi.md`.

### 16.10.2026 — geprüfte Dashboard-Korrekturen

- Notizencontroller bindet bearbeitbaren Inhalt an erfolgreich geladene Patienten-/Inhaberidentität; verspätete Antworten und Schreibfehler erzeugen keine falsche Zuordnung/Erfolgsmeldung.
- Zahlungsjournal rendert nur aktuelle Filtergeneration. Wartelisten-Auswahl verwirft alte ID nach Texteingabe und prüft Zeitfenster bei Neu/Bearbeitung.
- Rechnungseingaben werden vor asynchroner Verarbeitung eingefroren; Rechnungseditor wird erst nach vollständigem Laden geöffnet.
- No-show-Sperre prüft aktuelle Termin-/Sitzungs-/Snapshot-Verknüpfungen. Fahrtenreferenzen sind für neue Fahrten vollständig, historische Referenzen bleiben konsistent in Anzeige und CSV.
- Startkonfiguration/Profil/Rechte müssen bestätigt geladen sein; Fehler bleiben sichtbar statt erfundener Ownerfreigabe oder Login-Schleife.
- Diese Änderung benötigt keine neue Backend-RPC. Serienparität sowie atomare Backend-/Schema-Korrekturen werden separat erst nach bestätigter Migration ausgeliefert.

### 16.10.2026 — vorbereitete Backend-/Installationskorrekturen

- Bestehende authentifizierte Terminpfade prüfen Praxiszugehörigkeit von Mitarbeiter/Leistung; Serienberechnung teilt dieselben Regeln wie Vorschau und erzeugt keine Termine vor Startdatum. SITE_URL wird zum HTTP(S)-Origin normalisiert.
- Wartelisten-API prüft optionales Zeitfenster, Mahnungen verwenden vorhandene Ledger-/Legacylogik für tatsächlichen Restbetrag.
- Migration0081 führt eingefrorene AF-Fälligkeit und atomare AF-Status-/Journalbuchung ein. Migration0082 bestätigt Anfrage und legt Kalendertermine in gemeinsamer Transaktion an. Beide RPCs SECURITY INVOKER, ausschließlich service_role. Keine nichtatomaren Fallbacks.
- Upstream-Migrationen0079/0080 bleiben unverändert. Aktuelle volle Kette bis0082 physisch lokal geprüft; kein Live-Nachweis bei verweigertem Supabase-Zugriff.
- Installer prüft alle TLS-Modi mit tatsächlicher Zertifikatsvalidierung und begrenzten HTTP-Fristen. Neuere Upstream-Readiness-/Reload-Logik bleibt erhalten.

### 17.10.2026 — Patienten-/Maskenkontext bei verzögerten Antworten

- `module/rezept-patientenkopf.js` übernimmt bisherigen Rezept-Prefill aus Dashboard: Patient, Inhaber und Maskengeneration bleiben verbunden, Speichern wartet auf vollständige Stammdaten. Arztname/LANR/BSNR werden als Gruppe behandelt; manuelle Angaben bleiben erhalten.
- `module/patient-ueberweisung-upload.js` bindet Dateiauswahl an ursprünglichen Patienten/Inhaber und verwirft Dateilesen/Rückmeldungen nach Aktenwechsel. Erste Verwendung: Dashboard-Überweisungsupload.
- Bestehender Fußbefund bleibt einziger Editor; Ladegeneration und Schreibsnapshot verhindern gemischte Patienten-/Versionsketten. Patiententermine verwenden Telefonnummer nur bei unzugeordneten Altterminen.
- Absicht und erste Verwendung an `fonksiyon-ustasi` vor und nach Änderung mitgeteilt; Funktionskarte erneuert. Nur lokale Nachweise, kein Live-Release.

### 26.10.2026 · Physio-Altlast „Massage Einzel“ X0102 → X0106 (commit aee3148a)
- `module/physio-katalog-migration.js` — `physioAltlastPatches(services, kmt)` (reine Patch-Berechnung) +
  `migrierePhysioAltlast({supabase, services, katalog})`. Niye: `GKV_LEISTUNGSKATALOG.physiotherapy` hatte
  „Massage Einzel“ an X0102 (Unterwasserdruckstrahlmassage, 33,75 €) gebunden, richtig ist X0106 KMT 21,63 €;
  `autoSeedGkvServices` hat die falsche Karte in jede Physio-Praxis geschrieben — einmalige Korrektur.
- Nerede: `dashboard.js` `loadServices()` direkt nach `migratePodologieLegacyServices()`, vor autoSeed, nur Sektor
  physiotherapy/praxis. Physio-Zwilling von `migratePodologieLegacyServices` (gleiches Muster: existiert Ziel schon,
  verliert die Altkarte nur die GKV-Bindung) — bewusste Parallele je Fachbereich, keine Kopie zum Zusammenlegen;
  bei einem dritten Fall gemeinsamen Kern erwägen.

### 06.11.2026 · O-206 Phase A — Terminerinnerung am Vortag (commits 1ed44c4a + c2f084a0)
- `api-backend/lib/terminerinnerung.js` — reine Logik: `fensterOffen`, `morgenBerlin`, `zuErinnern`,
  `protokollZustandErinnerung`, `erinnerungsText`. Niye: Berliner-Tag-/Fensterlogik und Wiederholungsregel
  getrennt vom Versand testbar. Nerede: nur `terminerinnerung-job.js`.
- `api-backend/lib/terminerinnerung-job.js` — `erinnerungsLauf`, `mandantLauf`, `starteTerminerinnerung`.
  Niye: Zeitjob am Vorabend. Ruft die vorhandene `sendeLauf()` (`routes/sondertag-mitteilung.js`, dafür
  parametrisiert mit `anlass`/`textFn`/`deckel`/`tag`) — keine zweite Versandschleife. Nerede: `server.js`
  neben `starteFristen`.
- `lib/sondertag-mitteilung.js`: `datumUhrDe()` aus `mitteilungsText` herausgezogen (gemeinsam genutzt),
  `clean()` exportiert. Katmanlama, keine Kopie.
- Bewusst unangetastet: Token-HMAC-Duplikate in `server.js` (~4386/4611/4684) — bekannter Kopie-Kandidat, nicht
  Teil dieses Schritts. Status: lokal committet, nicht gepusht; Karte taze (4389 Funktionen).

### 12.11.2026 · KI-Maskierung: unsichtbare Zeichen + Geburtsdaten (`api-backend/ai/pii-mask.js`)
- `bereinigeUnsichtbares(text)` (exportiert, :51) — entfernt Zero-Width, Soft Hyphen, Bidi-Steuerzeichen, BOM.
  Niye: „Yil<U+200B>maz“ umging jede Namensregel der Maskierung. Nerede: `scanneReste`, `buildNameVariants`, Tests.
- `erkennungsSicht(text)` (intern, :58) — bereinigte Erkennungskopie + Rückabbildung der Fundstellen aufs Original.
  Niye: Korpus-Wächter verlangt exakten Rückweg (unmask == Eingabe), daher Ersetzung im Original, nicht in der Kopie.
  Nerede: nur `maskiereText`.
- `maskiereText(text, {...})` (intern, :73) — gemeinsamer Maskierungsdurchlauf; vorher derselbe Block doppelt in
  `maskPII` und `maskMessages`. Niye: Doppelung beseitigt, Unsichtbar-Behandlung an einer Stelle. Nerede: `maskPII`
  und `maskMessages` (dort über die innere `maskOneText`). Selbst gemeldete Kopie-Auflösung, kein offener Kandidat.
- `vergangenesDatum(tag, monat, jahr, currentYear, kontext)` (intern, :94) — DOB / DATE / nicht maskieren für ein
  volles Datum. Niye: Geburtsdaten in anderen Schreibweisen und von Kindern unter 10 gingen im Freitext unmaskiert
  an Azure; vergangene Termindaten bleiben laut Korpus lesbar → Kontext-Regel `GEBURTS_KONTEXT_RE`.
  Nerede: `findPiiSpans` Regel 9.
- Keine neue Funktion: `readAll` in `api-backend/ai/ki-woerterbuch.js` sortiert nach `id` (stabile Seiten).
- Karte taze (erzeugt 12.11.2026), calledBy-Angaben mit Karte abgeglichen. Code-Commit: `364506b0`.

### 13.11.2026 · V2.05 Leisten-Zuordnung im neuen Design (`module/leiste-zuordnung.js`)
- `ZIEL_GRUPPE` (:5), `zielGruppe(panelId)` (:11), `ankerNach(panelId)` (:12), `planeUmzug(eintraege)` (:15) — rein,
  DOM-frei; Test `module/leiste-zuordnung.test.js`.
  Niye: PLAN-V2 §3.2 gruppiert anders als `nav-registry.js` (Behandlungen → Heute; Verordnungen → Patienten;
  Leistungen, Fahrtenbuch, Zuweiser, Ärzte, Patientenpost → Praxis). Melih 12.11.2026: nur im neuen Design
  (`data-design="neu"`), altes Design und `nav-registry.js` bleiben unverändert → fachbereichsunabhängige Map statt
  Registry-Änderung. Katmanlama, keine Kopie.
  Nerede: einziger Aufrufer `umzug(an)` in `module/shell-ansicht.js` (in `montiereShellansicht` → `aktualisieren()`):
  hängt `.sidebar-item` um, zieht `.has-active`/`.open` nach, stellt bei Design=alt exakt zurück.
  Browserprobe: `tools/browser-probe/v205-leiste.mjs`.
- Pflege: Wer Gruppen in `nav-registry.js` ändert, prüft diese Map mit. `praxis`/`default` laufen über dieselbe Map
  (wirkt nur, wenn Eintrag und Zielgruppe im DOM stehen; `renderSidebar` rendert leere Gruppen nicht).
- Status: geschrieben im Worktree `redesign-delta-20261112`, Commit und Kartentazeleme durch den Lead.

### 13.11.2026 · V6.F02 Startseiten-Karte „Verordnungen – Handlungsbedarf“ (neues Design, nur Inhaberin)
- Portiert aus `rettung/design-wip-20261031`, Rechner unverändert; je Datei ein Test, Probe
  `tools/browser-probe/v602-handlungsbedarf.mjs`.
  - `berechneHandlungsbedarf(input)` — `module/startseite-handlungsbedarf.js:70` (rein; fünf Kategorien:
    Beginn verpasst · Beginn ≤ 7 Tage ohne Termin · Podo-Pause droht · Podo-Pause überschritten · ohne Folgetermin).
  - `ladeHandlungsbedarfInput({...})` — `module/startseite-handlungsbedarf-laden.js:115` (liest `prescriptions`,
    `prescription_sessions`, `podologie_behandlungen`, `bookings`).
  - `ladeHandlungsbedarfScope` (:13), `createHandlungsbedarfKarte` (:38), `handlungsbedarfHtml` (:81) —
    `module/startseite-handlungsbedarf-karte.js`.
- Niye: PLAN-V2 §3.3 Karte 4 ersetzt im neuen Design die drei Altkacheln aus `loadPhysioRezKpis`
  (`dashboard.js:1655`, zählt nur `gueltig_bis`; gkv-302 13.11.: `gueltig_bis` nicht belastbar). Regeln kommen
  aus den vorhandenen Modulen (`heilmittel-fristen`, `podo-unterbrechung`, `verordnung-termine`,
  `termin-verordnung`), keine neuen Regeln. Auflagen: gkv-302 (5 Kacheln inkl. Pause überschritten), guvenlik (nur
  Inhaberin, Abbruch bei Design-/Scope-Wechsel, keine Rohzeilen im Log), podoloji (Reihenfolge, 0 grau,
  „Alles im Plan“).
- Nerede: einziger Aufrufer `montiereStartansicht` in `module/startseite-ansicht.js` (Insel `bedarf`, nur für
  Inhaberin; sonst Altknoten `#physioRezKpi` wie bisher). `dashboard.js` übergibt zeilenneutral
  `hb: { supabase, ownerId, businessId, patientsGemeinsam }`.
- Bewusste Spiegelung, keine Kopie: `ladeHandlungsbedarfScope` bildet die Patientenmenge nach der Regel von
  `bizScope` (`dashboard.js:14109`, nicht exportiert) — wer `bizScope` ändert, prüft diesen Lader mit.
  V2.09b (Dokumentsuche) soll später denselben Scope-Lader nutzen, nicht einen zweiten.
- Bekannte Grenze: bewertet nur `rezept_typ = 'standard'` und Kassen-VO, der Rest erscheint als „ungeklärt“.
- Status: geschrieben im Worktree `redesign-delta-20261112`, Commit und Kartentazeleme durch den Lead.

### 13.11.2026 · V6.F03 Startkarte „Freie Zeit“: nur nutzbare Lücken von heute (neues Design)
- `nutzbareLuecken(luecken, { jetztMin, minDauer = 30 })` — `module/startseite-darstellung.js:76` (rein, Test in
  `module/startseite-darstellung.test.js`; liefert `{ liste, summeMin }`). `freiHtml()` — `module/startseite-ansicht.js:113`
  (nicht exportiert).
- Niye: podoloji 13.11.: auf dem Start nur nutzbare freie Zeit von heute (vergangene weg, laufende ab jetzt, mindestens
  30 Min). Feste 30 Min, weil `servicesCache` (`dashboard.js:7940`) beim Start nicht geladen ist. `findGaps` (:1129) und
  `renderGapsForDate` (:1149) bleiben unverändert (Alt). Katmanlama, keine Kopie: es wird nicht neu gerechnet, sondern
  das gerenderte Ergebnis nachgefiltert.
- Nerede: `freiHtml` liest die schon gerenderten `.gap-card-time` aus `#gapsList` und ruft `nutzbareLuecken`; Insel `frei`
  der Startkarte „Freie Zeit“, nur neues Design. Der Originalknoten bleibt unsichtbar im Slot, damit sein Lader weiter
  hineinschreibt.
- Kopplung: Wer das Markup von `renderGapsForDate` ändert (`.gap-card-time` „HH:MM - HH:MM“, `.gap-empty`, `.gaps-loading`,
  `#gapsDateLabel` „Freie Zeiten“), prüft `freiHtml` mit.
- Status: geschrieben im Worktree `redesign-delta-20261112`, Commit und Kartentazeleme durch den Lead.

### 13.11.2026 · V2.12b Patientensuche unter 900 px über Lupen-Knopf (commit 7c2f1f0f, neues Design)
- Innere Funktion `oeffne(an, fokusZurueck)` und Lupen-Knopf `.px-suche-knopf` in `montierePatientensuche`
  (`module/kopf-suche-ansicht.js`), nicht exportiert.
- Niye: Melih 13.11. „mach“. Unter 900 px blendet `design/shell.css` die Suche der Kopfleiste aus, Handy-Nutzer kamen nur
  über Schublade → Patienten zur Suche.
- Nerede: nur die Kopfleiste im neuen Design. Öffnet dasselbe `#pxSuche` mit demselben `attachPatientSearch`-Picker und
  derselben Quelle `ensureLeadsCache`, keine neue Abfrage. Ablauf (Schließen, Fokus zurück, Escape, Klick/Fokus außerhalb)
  wie in `kopfMenue` (`module/kopf-menue.js:46–51/81/90–91`). Bewusst nicht über `kopfMenue`: dort gilt role="menu".
  `schublade-neu.js` KOPF_BEREICHE kennt jetzt auch `.topbar .px-suche-knopf`, damit der Knopf hinter der offenen
  Schublade inert ist.

### 14.11.2026 · V2.09b Dokumentsuche der Inhaberin in der Kopfleiste (commit a60fc1e4, neues Design)
- Neu `module/kopf-dokumente.js`: `createDokumentSuche`, `dokumenteErlaubt`, `dokumentScopeKey`, `dokumentLabel`,
  `dokumentHinweis`, `mitFehlerMelder`.
  - Niye: Melih 28.10. „zunächst nur Inhaber“ und 13.11. „ja“. Die Inhaberin sucht Verordnungen und Rechnungen in der
    Kopfleiste. Vorher gab es keine Suche nach Nummer und Name und kein Label „Belegnummer · Patient“ (Vorab-Prüfung 13.11.).
  - Nerede: nur `kopf-suche-ansicht.js` (gleicher `attachPatientSearch`-Picker, typisierte IDs `vo:`/`rg:`). Quellen:
    `ladeAktiveVerordnungen` + `ladeHandlungsbedarfScope` (Standortfilter) sowie `loadRechnungen`. Keine eigene Abfrage.
  - `mitFehlerMelder`: Proxy um den Client, weil `ladeAktiveVerordnungen` Fehler still zu `[]` macht (guvenlik). Das
    gemeinsame Modul wurde bewusst nicht geändert (modulweiter Zustand, `?v`-Kaskade). Wer es später ändert, prüft den
    Proxy mit.
- `module/verordnung-liste.js`: Export `oeffneVerordnungAusSuche`, eine Hülle um das private `oeffne`. Sie verwirft keine
  ungespeicherte Maske. Niye und Nerede: Sprung aus der Dokumentsuche, aufgerufen über den dashboard.js-Kontext
  (`oeffneVerordnung`). Kein zweiter Weg: Die Patientenakte nutzt weiter `zeigeVerordnungDetail` direkt.
- `dashboard.js` `loadRechnungen`: gibt jetzt die Liste zurück, bei Fehler `null` (vorher `undefined`). Die bisherigen
  Aufrufer (switchPanel, openInvEditor, saveInvoice, saveDataSharing, neuLaden) nutzen den Rückgabewert nicht.
- `tools/redesign-harness.mjs`: Option `fixtureAnpassen`. Probe v209b setzt damit die Fixture-IDs auf UUID.

### 14.11.2026 · V6.B03 Abrechnungskarte der neuen Startseite (nur Inhaberin, neues Design)
- Neu `module/startseite-geld.js`: `geldAuswerten`, `ladeGeld`, `geldHtml`, `monatText`.
  - Niye: Die Karte „Abrechnung“ zeigte nur „Finanzübersicht ist hier noch nicht verfügbar“. Sie soll gefüllt werden,
    ohne die Forderungsregeln ein drittes Mal nachzurechnen. Der Rettungs-Branch `rettung/design-wip-20261031` hatte
    `api-backend/lib/offene-forderungen.js` mit eigenem Saldo. Es wurde bewusst nicht portiert (Vorab-Prüfung 14.11.).
  - Nerede: einziger Aufrufer `module/startseite-ansicht.js` (geldLaden/redraw). Liest nur
    `GET /api/billing/statistik?monate=1`. Die Regeln bleiben in `billing/zuzahlung/bezahlt.js` und
    `billing/api/statistik.routes.js`. Betrag über `fmtEur` aus `module/geld.js`. Kein eigener Euro-Formatierer.
- `api-backend/lib/berlin-tag.js` `berlinMonatsgrenzen` (Port aus 758df107): noch ohne Aufrufer. Gedacht für das
  spätere V6.B-Restpaket. Monatsgrenzen in Europe/Berlin kommen von hier, nicht aus einer zweiten Hilfsfunktion.
- Wer später Mahnstufen oder „bereit zur Abrechnung“ auf den Start holt, nutzt `billing/mahnwesen/stufe.js` und
  `billing/utils/behandlungstage.js` bzw. `offene-einheiten.js`, nicht die Branch-Dateien `lib/startseite/*`.
- Status: geschrieben im Worktree `redesign-delta-20261112`, Commit und Kartentazeleme durch den Lead.

### 14.11.2026 · V3.03 Keine führenden Emojis im neuen Design (`module/ohne-emoji.js`, commit a27b2048)
- `emojisAus()` (:140), `emojisZurueck()` (:165); rein und getestet: `zerlege(text)` (:67), `nurText(text)` (:95). Test
  `module/ohne-emoji.test.js`.
  - Niye: Melih 26.10. „keine Emojis in der Oberfläche des neuen Designs“. Führende Emojis in sichtbaren Textknoten
    werden zu monochromem SVG (`.px-sym`, Strich 1.7, CSS `design/shell.css:647`) oder fallen weg; ein MutationObserver
    erfasst später gerenderte Knoten. Port aus `rettung/design-wip-20261031` (0d24bd9f). Neu dazu: `emojisZurueck()`
    stellt beim Wechsel auf Alt alles wieder her (Muster `originale` aus `shell-ansicht.js`).
  - Nerede: einziger Aufrufer `module/shell-ansicht.js` → `aktualisieren()` (an/aus), nicht `dashboard.js`.
  - Ausnahmen: Fußbefund (`#panel-fussstatus`, `#pdPanelFussbefund`, `fbp-*`; die Marker in `module/fussbefund.js:108`
    sind fachlich), `[data-px-emoji-roh]` und Eingaben.
- Eigene SVG-Map (:26). Gemeinsames Icon-Modul gibt es keins, gleiche Strichsprache wie `kopf-neu.js`/`startseite-ansicht.js`.
- Temporär: Die Bereichspakete ersetzen die Zeichen später direkt im Quelltext. Danach wird dieses Modul überflüssig.
- Status: geschrieben im Worktree `redesign-delta-20261112`, Commit und Kartentazeleme durch den Lead.

### 14.11.2026 · V4.02p Gemeinsame Abschnittsnavigation im neuen Design (`module/formular-abschnitte.js`, commit 0fa4c535)
- `navEintraege(zeilen)` (:8, rein, Port aus `rettung/design-wip-20261031` e611a15e `module/einstellungen-nav.js`) und
  `montiereFormularAbschnitte({ uid, scope, panelId, art, selektor, titelVon, ariaLabel })` (:19). Test
  `module/formular-abschnitte.test.js`.
  - Niye: eine Abschnittsnavigation für alle Formulare im neuen Design (CSS `design/seiten.css:202ff`/`:255ff` hatte kein
    Markup). Ersetzt den Anamnese-Sonderweg. Die Rettungs-Datei wurde bewusst nicht portiert, weil sie Alt nicht
    wiederherstellt. `art: 'formular'` verschiebt Kinder mit Kommentar-Ankern und stellt bei Design=alt exakt zurück.
    `art: 'einstellungen'` verschiebt nichts, weil `gehZuEinstellung` (`dashboard.js:757`) per Section-ID in denselben
    Scrollcontainer springt.
  - Nerede: `module/anamnese-abschnitte.js` ist jetzt ein dünner Aufruf (art 'formular'). Der Export
    `montiereAnamneseAbschnitte` bleibt für `dashboard.js:14173` und die Quellwache `design-entscheidung.test.js:59`.
    Dazu kommt `module/shell-ansicht.js:83` für `#panel-settings`, services und hours.
- Kopplung: Einstellungen-Abschnitte, die später gerendert werden (`abschnittBauen` in fax/formular-editor/
  mitarbeiter-app/praxis-rechtslinks, `mailversand.js`, `datev-einstellungen.js`), muss die Nav nachziehen. Wer
  Section-IDs umbenennt, prüft `gehZuEinstellung` mit.
- Status: geschrieben im Worktree `redesign-delta-20261112`, Commit und Kartentazeleme durch den Lead.

### 14.11.2026 · V7.02p Doku-Aktionen in der Patientenakte (`module/akte-aktionen.js`, commit f0c0a002, neues Design)
- `montiereAkteAktionen({ kontext, darfPanel, oeffnen, fehler }, doc)` (:40). Test `module/akte-aktionen.test.js`.
  Port aus `rettung/design-wip-20261031` (4024addc) mit den guvenlik-Auflagen.
  - Niye: Im neuen Design geht es aus der Patientenakte direkt ins vorhandene Doku-Formular: Anamnese, Notiz (nur
    Inhaber) und Fußbefund (nur Podologie). Kein neues Formular. Ersetzt später die Menüzeilen (E7). Die Rechte kommen
    wie bei `switchPanel` aus `SIDEBAR_TO_MODULE`/`hasModuleAccess`. Das Modul macht keine Abfragen. Eine Designwache
    entfernt die Knöpfe beim Wechsel auf Alt.
  - Nerede: einziger Aufrufer `dashboard.js:6844`, angehängt an `setzeAkteReiter`.
- Kopplung: Wer die Rechteprüfung in `switchPanel` ändert, prüft `darfPanel` mit.
- Status: geschrieben im Worktree `redesign-delta-20261112`, Commit und Kartentazeleme durch den Lead.

### 15.11.2026 · V7.03p Zuzahlung kassieren in der Folgetermin-Frage (Podologie, Melih-GO 15.11.2026)
- `module/rezeptinfo-geld.js`: `bildeGeldstand` (:541), `ladeGeldDaten` (:568, `nurGkv`), `ladeZahlerLead` (:594),
  `ladeKassierstand` (:613), intern `tagesweiseGeteilt` (:523). Test `module/kassierstand-v703.test.js`.
  - Niye: Der Stand der Geldzeile wird an EINER Stelle gebildet. So nutzt die Folgetermin-Frage denselben
    Euro-Zustand (`euroZustand`) und rechnet nicht neu. Es gibt keinen neuen Schreibweg.
  - Nerede: `verdrahteGeldzeile` (:444, umgebaut, keine Kopie) und `podologie-abrechnung.js` `kassierAngebotFuer` (:1343).
- `module/podo-tag-zusatz.js` `kassierAngebot` (:51): reine Entscheidung (Recht + `euroZustand` „kassieren“ +
  belastbarer Stand), ob der dritte Knopf „Zuzahlung kassieren (x €)“ erscheint. Nerede: `fragFolgetermin`
  (`podologie-abrechnung.js:1302`).
- `module/bestaetigungs-dialog.js` `zeigeBestaetigungsDialog`: optionales `extraText` zeigt den dritten Knopf
  `#confirmModalExtra` (`dashboard.html`) und gibt `'extra'` zurück. Ohne `extraText` gibt er wie bisher true/false
  zurück. Erster Nutzer: Folgetermin-Frage Podologie.
- Verdrahtung: `podoCtx()` erhält `kassieren: kassiereZuzahlung`, `darfAbrechnung` (`hasModuleAccess('abrechnung')`,
  Inhaber immer) und `ladePodoPositionen`. Angestellte mit dem Recht `abrechnung` sehen den Knopf ebenfalls.
- Kopplung: Wer die Standbildung der Geldzeile oder `euroZustand` ändert, ändert damit auch die Folgetermin-Frage.
  Weitere Aufrufer von `showConfirmModal` sind nicht betroffen, solange sie kein `extraText` übergeben.
- Status: geschrieben im Worktree `redesign-delta-20261112`, Commit und Kartentazeleme durch den Lead.

### 23.11.2026 · Standorte je Mitarbeiter, Verspätung nach Dienstplan, KI-Bericht ohne IDs (commit e5c9552d)
- `module/standort-zuordnung.js`: `sichtbareStandorte` (:18), `standorteFuerNutzer` (:34).
  - Niye: `attendance.js` zeigte Mitarbeitern alle Standorte; eine Regel statt einer dritten Kopie.
  - Nerede: `attendance.js` `fetchBusinesses` + `dashboard.js` `bootBusinessSwitcher` (Inline-Zuordnungsfilter dort entfernt, Kopie-Kandidat erledigt).
- `api-backend/lib/standort-zuordnung.js` `mitarbeiterDarfStandort` (:14): Server-Gegenstück. Nerede: `/api/attendance/check-in`, nicht zugeordneter Standort → 403.
- `api-backend/lib/anwesenheit-status.js` `anwesenheitStatus` (:18): ersetzt festes „late ab 09:00“ durch eigenen `working_hours`-Beginn; nutzt `arbeitsfenster` (termin-pruefung.js) und `berlinLocal` (booking/status.js) wieder, kein Neubau. Nerede: Check-in-Route.
- `api-backend/ai/tasks/series-scheduler.js` `berichtOhneIds` (:40): KI-Serienbericht zeigte rohe Mitarbeiter-UUID (Live-Test 23.11.); Namen aus `payload.employees`.
- `oeffneKalenderTag` (dashboard.js:13942, :16780): Objekt-Callback, daher nicht als eigener Kartennode; jetzt async + `await switchPanel` (Tag-Sprung-Regression).
- Status: committet und auf der Karte (erzeugt 23.11.2026).

### 23.11.2026 · Einstellungen nach Bereichen, ein Navigationsmodul (commits 0b1f4b00, 75c28550, 2740d67e)
- `module/einstellungen-nav.js`: aus `redesign/praxura-v9-abnahme` unverändert übernommen (`einstellungenNavAufbauen` :49, `navEintraege` für `shell-neu.js`) und erweitert um `einstellungenKategorienAufbauen` (:143), `einstellungenZeigeAbschnitt` (:248), Hilfen `bereicheAus` (:114), `bereichWaehlen` (:119), `trifftSuche` (:124), `bereichAusHash` (:131), Konstante `NACHGELADEN`. Test `module/einstellungen-nav.test.js`.
  - Niye: Pflichtpunkt 8 — Bereiche links, Suche, `#settings/<bereich>`, am Handy Auswahlliste. Hauptsession-Vorgabe „kein zweites Modul“.
  - Nerede: `dashboard.js` `loadSettings` + `gehZuEinstellung`.
- `module/einstellungen-navigation.js` (0b1f4b00) gelöscht — Kopie vermieden, keine Reste auf der Karte.
- `module/panel-verlauf.js`: `panelAusHash` (:23) nimmt den Teil vor „/“, `merkePanel` (:66) behält `#<panel>/<unterpfad>`. Kopplung: jeder Hash mit Unterpfad landet jetzt im richtigen Panel.
- Merge-Hinweis Redesign: `dashboard.js` importiert `einstellungen-nav.js?v=20261123en2`, `shell-neu.js` im Branch `?v=20261027s222` → beim Merge auf eine URL angleichen (Modulgraph-Test).
- Status: committet und auf der Karte (erzeugt 23.11.2026), nicht gepusht.

### 23.11.2026 · Einstellungen Phase 7b — Obergruppen, Verweise, ein Speicherweg (commits 47009e59, d0c05bb9, a66097ec, 57edbb68)
- `module/einstellungen-nav.js`: `ALT_BEREICH` (:111) + `bereichNormal` (:114) — alte Bereichsnamen → neue, damit gespeicherte `#settings/<alt>`-Links weiter landen. `VERWEISE` (:122) — Kästen „Auch hier einstellen“ in hours/anfragen/services/vorlagen/team/b2c; ersetzt den TeamLink-Einzelkasten (ein Helfer statt Kopien, Empfehlung umgesetzt). `nachOber` (:153) — Obergruppen-Überschriften in Navigation + optgroups; `bereicheAus` (:148) liefert jetzt `ober`.
  - Niye: neue Ordnung (16 Bereiche / 5 Obergruppen), Konzept `wissensbank/sitzungen/2026-11-23_einstellungen-informationsarchitektur.md`, Melih frei.
  - Nerede: `loadSettings` → `einstellungenKategorienAufbauen`.
- `api-backend/ai/router.js` `anbieterAnzeige(cfg)` (:38): `GET /api/ai/_config` gibt Anbieter + Region nur lesend aus, ohne Host/Deployment. Nerede: `module/ki-client.js` → `module/ki-einstellungen.js` Zeile „Anbieter & Region“.
- `module/abrechnung-einstellungen.js` `wireAbrechnungSettings` (:271): optionales dep `cacheLeeren` (= `abrechnungsprofilCacheLeeren`, `beleg-druck.js:81`) nach „IK speichern“.
- `module/systemstatus.js` `mountSystemstatus` (:68): dep `istKutu`. `module/fax-einstellungen.js` `renderFaxSettings` (:97): im SaaS ausgeblendet.
- `dashboard.js` profileSaveBtn/billingSaveBtn schreiben kein `ik_number`/KIM/Telematik mehr — ein Wert = ein Speicherweg (vorher zwei Schreibwege auf dieselben `profiles`-Felder; Kopie-Risiko erledigt).
- Status: committet und auf der Karte (erzeugt 23.11.2026), nicht gepusht.

### 25.11.2026 · Demo-Tour erweitert + Hero-Clip aus der Demo (commit 2e62809c)
- `demo-dashboard.html` (Marketing-Demo, kein Produktcode), Inline-Skript: `mailText` (:1176), `openMail` (:1184) — KI-Mailentwurf zeigen; `toggleLoc` (:1216), `selectLoc` (:1220) — Standort-Umschalter; Handler „Route berechnen“/Fahrtenbuch; `film` (:1500) — `?film=1` spielt die Tour selbst (Untertitel, Schein-Cursor).
  - Niye: Kemal wollte einen bewegten Produktclip im Hero und Multi-Standort, Fahrtenbuch, automatische Mail als Demo-Schritte.
  - Nerede: nur `demo-dashboard.html`; `film()` ist die Quelle des `index.html`-Hero-Clips.
  - Hinweis: Inline-Funktionen in HTML stehen nicht auf der Karte (Scanner liest JS-Dateien) — diese Zeilen sind der einzige Nachweis.
- `tools/hero-clip/aufnehmen.mjs` (`npm run hero-clip`): nimmt `demo-dashboard.html?film=1` per Playwright + CDP-Screencast auf, ffmpeg → `assets/video/praxura-hero.{webm,mp4}` + Poster.
  - Niye: Clip mit einem Befehl erneuerbar, wenn die Demo sich ändert — veraltet nicht.
  - Nerede: erste Verwendung `index.html` Hero.
- Status: committet, Karte erneuert (erzeugt 25.11.2026).

## 06.12.2026 — Befund B1: Patientensuche per Telefon (Server)
- `api-backend/lib/patient-per-telefon.js` (`findePatientPerTelefon`): findet den Patienten einer Praxis über `phone_normalized`/`handy_normalized` mit `normalisiereTelefon`.
  - Niye: `/api/prescription/lookup-by-phone` lud nur 50 Patienten und verglich die letzten 9 Ziffern; ab dem 51. Patienten kein Treffer, Verwechslungsgefahr. Bei gleicher Nummer mehrerer Patienten bewusst kein Treffer.
  - Nerede: erste Verwendung `api-backend/server.js` (`/api/prescription/lookup-by-phone`).

### 07.12.2026 · Schritt A5 — Feste Systemmails mit Missbrauchsschutz (`mail-a1`)
- `api-backend/lib/mail.js`: `istInterneAdresse` + `baueSichereSmtpOptionen` als einzige gemeinsame fail-closed SSRF-/DNS-Pinning- und `requireTLS`-Basis gehoben (`routes/mailversand.js` re-exportiert, lokale Zweitkopie in `routes/mail-senden.js` entfernt).
- `api-backend/lib/mail-vorlage.js`: `renderePraxuraMail` um `werbefreierFuss` (§ 7 UWG) und `baueMailOptionen` um `autoSubmitted: 'auto-replied' | 'auto-generated' | boolean` + `X-Auto-Response-Suppress: All` erweitert.
- `api-backend/lib/mail-protokoll.js`: `reserviereEingangsbestaetigung` für die atomare 24h-Cap-RPC `public.reserviere_eingangsbestaetigung`.
- `api-backend/lib/system-mails.js`: `sendePraxisHinweis` (streng patientenfrei für `create`/`cancel`/`accept-offer`), `sendePatientTerminBestaetigung` (neutrale Anrede, O-155 Box-Schutz, `accept-offer` & `auto-approve`), `sendeEingangsbestaetigung` (Default AUS, Kill-Switch, `leads.email`-Bestandsabgleich mit `created_at < requestCreatedAt`, atomare 24h-Limits, Self-Loop-Guard), `stornoSchluesselZusatz`, `bereinigeAbsenderName`, `istGueltigeEinzelEmail`, `datumDe`.
  - Nerede: `api-backend/server.js` (`/booking-request/create`, `/booking-request/cancel`, `/booking-request/accept-offer`), nach `res.json(...)` entkoppelt.

### 26.12.2026 · Phase 1 (Quick Wins): Mo–Fr-Wochenansicht & zuletzt geöffnete Patienten
- `module/patient-zuletzt.js` (`speicherSchluessel`, `ladeZuletztPatienten`, `merkeZuletztPatient`, `loescheZuletztPatienten`, `loeseZuletztAuf`, `bindeAbmeldeLoeschung`): merkt max. 5 zuletzt geöffnete Patienten-UUIDs je `ownerId` lokal in `localStorage` (keine PHI, Löschen bei `SIGNED_OUT`).
  - Nerede: erste Verwendung `module/patientenkarte.js` (Merken beim Öffnen einer Akte) und `module/patientenliste.js` (Anzeige/Auswahl als `#patZuletzt`-Streifen).
- `module/kalender-woche.js`: `leseWochenUmfang`, `speichereWochenUmfang`, `zaehleWochenendTermine`, `zeigeUmfangUmschalter`, optionales `anzahlTage` in `wochenTage` und `renderWoche`.
  - Nerede: `#wvUmfangToggle` (`Mo–Fr | Mo–So`) in der Kalender-Werkzeugleiste (mit Zähler für verborgene Wochenendtermine) und Wechsel im mobilen Ansichtsblatt in `module/kalender-mobil.js`.

### 28.12.2026 · Phase 2.2: Kalendereinträge ohne Patient (Branch `melih061/kalender-blocker`)
- `module/kalender-blocker-regel.js` (`BLOCKER_TYPEN`, `blockerTyp`, `istInternerBlocker`, `blockerTitel`, `blockerKlasse`): die eine Regel, was ein interner Eintrag ist (Code `INTERN_MEETING`/`INTERN_FAHRT`/`INTERN_VERWALTUNG`, ohne `lead_id` und `verordnung_id`). Serverseitig `api-backend/lib/kalender-blocker.js`; ein Test hält die Codes gleich.
- `module/kalender-blocker.js` (`montiereKalenderBlocker`, `oeffneAlsBlocker`, `stelleBlockerLeistungenSicher`, `blockerLeistungsId`, `pruefeBlocker`, `blockerFelder`, `blockerFehlerText`): Knopf `#calBlockerBtn`, Maske zum Anlegen, Ändern und Entfernen, Anlage der drei Leistungen je Standort bei Bedarf.
  - Niye: Teamsitzung, Fahrt und Büro ließen sich nur als erfundener Patiententermin sperren. `is_internal` allein genügt nicht, das tragen auch `BLANKO_PD`/`BLANKO_MA`. `is_online_meeting: true` nimmt die Leistungen vom Raumzwang aus (Trigger `booking_raum_automatisch`).
  - Nerede: `dashboard.js` (Montage nach `verdrahteKontextmenue`; Abzweig in `openBookingActionModal` und `openBookingModal`), `kalender-block/-woche/-monat/-kontextmenue/-mobil.js`; Ausschluss in `tageszentrale-logik`, `ueberblick-ansicht`, `abwesenheit-termine`, `sondertag`, `rechnung-editor`, `anfrage-bearbeiten` sowie serverseitig Ausfallrechnung, Sondertag-Mitteilung, Ausfall-Anrufliste.

### 27.12.2026 · Phase 2.1: Zu planende Rezepte neben dem Kalender (Branch `feat/kalender-rezepte`)
- `module/kalender-rezepte.js` (`bereitePlanungsListeAuf`, `verplantText`, `fristHinweis`, `montiereKalenderRezepte`): einklappbares Panel `#calRezeptePanel` und Zähler-Knopf `#calRezepteBtn` in `.cal-view-toolbar` (nur mit Recht `prescriptions`, standardmäßig eingeklappt, keine Patientennamen vor Klick).
  - Wiederverwendung: `ladeAktiveVerordnungen`, `zuschnittAufbereitet`, `offeneBeginnFrist`, `planeOffeneTermine`, `fehlerHtml`, `on('verordnungen:changed' | 'bookings:changed')`.
  - Nerede: `dashboard.js` (`switchPanel('calendar')`), mobiler Einstieg in `module/kalender-mobil.js` (Ansichtsblatt → Mehr).

### 28.12.2026 · Lokales Diktat an der Behandlungsdokumentation
- `verdrahteNotizDiktat` (`module/diktat.js`, unverändert) hängt jetzt zusätzlich an `dokuEintragText` und `dokuAbschlussText` in `module/behandlungsdoku.js` (`oeffneEintrag`, `schliesseSitzungAb`). Mikrofon nur bei `diktat_lokal === true`.
- Neu in `module/behandlungsdoku.js`: `diktatLaeuft` (Aufnahme oder Umschrift läuft) und `loeseDiktat` (Abbau beim Schließen).
  - Niye: Speichern oder Schließen während eines Diktats hätte das Gesprochene still verloren.
  - Nerede: `baueFenster` und die Speichern-Knöpfe beider Fenster.

### 27.12.2026 · Therapiebericht: Behandlungsdokumentation daneben, Zeitraum Von/Bis
- `module/behandlungsdoku-daten.js`: `ladeBerichtDoku` (ersetzt `berichtTextFuer`) lädt die Einträge einer Verordnung samt Lesefehler; `darfInBericht` ist die eine Regel, was an die Arztpraxis darf; `filtere` kennt zusätzlich `von`/`bis`; `altEintrag` macht aus einer alten Sitzungsnotiz einen Eintrag (vorher in `gruppiere`).
- `module/therapiebericht.js`: `verdrahteDokuSpalte` (Spalte, Zeitraum, Zustände) und `haengeDokuAn` (anhängen ohne Doppel, ohne Abschneiden). `notizenText` entfällt, alte Notizen laufen jetzt durch `berichtText`.
  - Niye: Beim Schreiben des Berichts fehlte der Blick in die Dokumentation; „Dokumentation einfügen“ nahm immer alles und schnitt bei 4000 Zeichen ab.
  - Nerede: Dialog „Therapiebericht“ an der Verordnung (`module/verordnung-detail.js` → `mountTherapiebericht`), aus der Verordnungsliste und aus „Verordnungen als Tabelle“ bei den Patienten.

### 28.12.2026 · Phase 2.3a: Ein-Tipp-Terminstatus im Kalender (Branch `feat/kalender-rezepte`)
- `module/kalender-block.js` (`statusTriggerHtml`) und `module/kalender-kontextmenue.js` (`AUSLOESER_SELEKTOR`, `oeffneAmAusloeser`): direkter Aktionsknopf (`⋮`, `[data-cal-status-btn]`) auf normalen, nicht abgesagten Tages- und Wochenblöcken.
  - Niye: Statusaktionen waren bisher nur über Rechtsklick oder langen Druck erreichbar. §302-Regel bleibt unverändert (ausschließlich bestehende Handler, niemals direkt `bookings.status = 'completed'`).
  - Nerede: `module/kalender-block.js` (`.kb-rechts-leiste` bei `kalender: true`), `module/kalender-woche.js`, Capture-Listener in `module/kalender-kontextmenue.js`. Äußere Blöcke nutzen `div[role="button"]` statt verschachteltem `<button>`.

### 28.12.2026 · Phase 3d: Neuigkeiten & On-Prem-sichere Fernhilfe (Branch `melih061/neuigkeiten-fernhilfe`)
- `module/neuigkeiten.js` (`NEUIGKEITEN`, `zaehleUngelesene`, `filtereNeuigkeiten`, `neuigkeitenHtml`, `montiereNeuigkeiten`): lokale, offlinefähige Release-Übersicht mit Kategorie-Filter und Lesestand (nur Release-ID in `localStorage`).
- `module/fernhilfe.js` (`erstelleDiagnoseKurzinfo`, `fernhilfeTicketVorlage`, `fernhilfeMailtoLink`, `fernhilfeHtml`, `montiereFernhilfe`): On-Prem G8-konforme Fernhilfe-Vorbereitung (Datenschutz-Checkliste, 3 Schritte, garantiert PHI-freie Diagnose-Kurzinfo, Kopierknopf, 1-Klick-Sprung ins Support-Formular, `mailto:`-Rückfall).
  - Niye: Praxen sehen Neuerungen gebündelt und können Fernhilfe ohne Drittanbieter-Fernwartungsskript sicher anfragen.
  - Nerede: 3-Reiter-Leiste und Schnellknopf in `module/support-kontakt.js` (`#panel-feedback`).

### 28.12.2026 · Phase 3c: Geräteplan aus der Raumausstattung (Branch `feat/kalender-rezepte`)
- `module/geraete-plan.js` (`geraeteListe`, `geraeteDesStandorts`, `hatGeraet`, `raeumeMitGeraet`, `geraeteKurz`, `raumFenster`, `geraetBelegung`, `geraetHinweis`, `GERAETE_VORSCHLAEGE`): Geräte aus `rooms.ausstattung` sammeln, Räume danach filtern, freie und belegte Zeiten rechnen. Belegungsregel kommt aus `raum-plan.js`.
  - Niye: Ausstattung war je Raum erfasst, aber „wo und wann ist das Ultraschallgerät frei“ ließ sich nicht ablesen. Keine eigene Gerätetabelle, keine Migration.
  - Nerede: Gerätechips in `module/raum-tagesansicht.js` (`modellMitGeraet`, `freiZeitraum`), Gerätefilter `#bkRaumGeraet` in `module/raum-auswahl.js`, Vorschlagschips in `module/raum-verwaltung.js`.
- Geändert: `raumFelder()` schickt bei aktivem Gerätefilter den angezeigten Raum fest mit. Die automatische Zuweisung in der Datenbank kennt den Filter nicht und hätte einen Raum ohne das Gerät nehmen können.

### 28.12.2026 · Phase 2.3b: Reservierte Termine, Vorbereitung (Branch `melih061/kalender-blocker`)
- `module/termin-patient-bezug.js` (`RESERVIERT_TEXT`, `vorbehaltText`): der eine Wortlaut „reserviert, noch nicht verbindlich“.
  - Nerede: Terminzettel (`dashboard.js` → `druckeTerminzettel`, neues Feld `vorbehalt` je Termin) und `module/patientenliste.js`.
- `module/patientenliste.js` (`nurReserviert`): ist der nächste Termin nur reserviert? `ladeNaechsteTermineJePatient` liefert dafür zusätzlich `reserviert`.
- `pending` in `STATUS_KANTE`/`STATUS_NAME` (`module/kalender-farben.js`) und `LEGENDE_STATUS` (`module/kalender-status.js`).
  - Niye: Ein gehaltener Platz sah wie ein zugesagter Termin aus. Serverseitig gilt `pending` als belegt, bekommt aber keine Erinnerung und keine Ausfallrechnung.
