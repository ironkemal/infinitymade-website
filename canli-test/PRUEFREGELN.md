# Ekran denetim kuralları

> Her ekran, sekme ve pencere için evet/hayır sorusu. Kaynak: 24–25.12.2026 karşılaştırması ve görsel turu.
> Orada bulunan kusurların hepsi bizim ekranlarımızda aylardır duruyordu; kimse şu soruları sormadığı için
> görülmedi. Yeni ekran bitti sayılmadan ve her büyük test turunda bu liste uygulanır.
> "Hayır" = bulgu. Uygulanamıyorsa nedeni yazılır.

## Neden kaçırmıştık

| Kaçan şey | Sorulmayan soru | Kural |
|---|---|---|
| Takvimde 18:00 ile 10:00 aynı görünüyordu | Kapalı ile boş ayrılıyor mu? | PR-01 |
| Yükleme hatasında "Noch keine Rechnungen", "Keine abrechnungsbereiten Verordnungen" | Yüklenemedi ile yok ayrılıyor mu? | PR-02 |
| Koyu temada etiket beyaz üstüne beyaz | İki temada da okunuyor mu? | PR-09 |
| Dik tablette hafta kesiliyordu | Ara genişliklerde bakıldı mı? | PR-10 |
| "Abwesend" yazısı randevunun adını örtüyordu | İki şey aynı anda varken ne oluyor? | PR-11 |
| Saat 7'deki randevu hafta görünümünün dışında | Sınırın dışındaki değer nerede? | PR-11 |
| Hasta adı iki kez, "Rezept scannen" iki kez | Aynı bilgi ya da düğme iki kez mi? | PR-05 |
| Terapist menüsünde 13 başlık | Bu rol bunu her gün kullanıyor mu? | PR-06 |
| Seans notu yazılıyor, geçmişte görünmüyor | Yazılan şey ihtiyaç duyulan yerde mi? | PR-07 |
| Desen ve simgenin açıklaması yok | Yazısı olmadan anlaşılıyor mu? | PR-08 |
| Yetkiler yüklenemeyince "Kaydet" yetkileri değiştiriyordu; ikinci hizmet siliniyordu | Eksik yüklenmiş veriyle kaydedince ne olur? | PR-02 |
| Yarım kalan not ya da Fußbefund, menüye basınca sormadan siliniyordu | Yazıp başka yere gidince yazı nerede? | PR-04 |
| "Termin öffnen" pencereyi arkada açıyordu | Açılan şey gerçekten önde mi? | PR-03 |

## Kurallar

### Doğruluk (önce bunlar)

**PR-01 Kapalı, dolu, boş ve bilinmiyor birbirinden ayrılıyor mu?**
- Bakılır: takvim, müsaitlik, oda, sayaçlar.
- Kodda: `?? 0`, `|| 0`, `|| []` ile bilinmeyenin sıfıra çevrildiği yer.
- Ekranda: çalışma saati girilmemiş kişi, izinli gün, tatil. Bilinmiyorsa "–" yazar, 0 yazmaz.

**PR-02 Yüklenemedi ile yok ayrılıyor mu? Tekrar deneme düğmesi var mı?**
- Kodda: `const { data } = await supabase…` (hata okunmuyor), boş `catch {}`, yalnız toast gösterip listeyi boş bırakan yer. Hazır parça: `fehlerHtml()` (`module/liste-werkzeug.js`).
- Ekranda otomatik: `node tools/browser-probe/fehler-statt-leer-probe.mjs`.
- Ham teknik hata metni ekrana çıkmaz; konsola yazılır.
- Kaydetme, yüklenemeyen ya da henüz yüklenmeyen verinin üstüne yazmaz: önce yükleme beklenir, hata varsa kayıt durur ve nedenini söyler. Kodda: "sil, sonra yeniden ekle" yapan her kayıt (yetkiler, randevu hizmetleri) ve hatası okunmayan ön kontroller (çift kayıt, kilit, kasa fişi).

**PR-03 Her düğme bir şey yapıyor ve sonucu görünüyor mu?**
- Otomatik: `node tools/browser-probe/knopf-inventur.mjs --lauf X` her düğmeye basar; `stumm`, `fehler`, `nicht-klickbar` satırları tek tek incelenir.
- Kaydetme başarısız olursa: `--schreiben fehler`. Pencere kapanmaz, girilen yazı kaybolmaz, hata yazar.
- Açılan pencere başka pencerenin altında kalmıyor mu? `window.X` ile çağrılan işlev gerçekten atanmış mı? "In Kürze" yazan düğme kalmaz.

**PR-04 İki kez basınca iki kayıt oluşuyor mu? Geri alma ya da vazgeçme yolu var mı?**
- Kodda: async işleyicide düğme kilidi (`disabled`) ve `finally` ile açılması.
- Ekranda: `doppelklick-probe.mjs`, `verwerfen-probe.mjs`. Silmede onay, form kapatırken uyarı, Escape ve geri düğmesi. Tek tık için hazır parça: `einKlick()` (`module/rechnung-speichern.js`).
- Yazılmış ama kaydedilmemiş bilgi hiçbir yoldan sormadan silinmez: Escape, X, menüde başka bölüm, listede başka kişi, başka randevu, sekmeyi kapatma. Hazır parça: bölüm için `schuetzeBereich()` (`module/bereich-verlassen.js`), pencere için `TIPPFENSTER` (`module/verwerfen-schutz.js`). Otomatik: `bereich-verlassen-probe.mjs`, `fussbefund-verwerfen-probe.mjs`.

### İş akışı

**PR-05 Aynı bilgi ya da düğme bir ekranda bir kez mi?** Ad, tarih, sayaç, ana düğme. Ekranda bir tek koyu ana düğme olur.

**PR-06 Rol yalnız kendi işini mi görüyor?** Inhaber, Empfang, Therapeut ayrı ayrı açılır (`--rolle employee`). Görünen ama yetkisiz düğme kalmaz; kapalı düğme nedenini söyler.

**PR-07 Ana iş kaç tık? Bilgi ihtiyaç duyulan yerde mi?** Günün en sık işi en çok 3 tık. Bir yerde yazılan bilgi (not, uyarı, reçete kalanı) sonraki adımda yeniden aranmaz.

**PR-08 Simge, renk ve desen yazısız da anlaşılıyor mu?** Simgenin yanında yazı ya da en az `aria-label` ve `title`. Renk tek başına anlam taşımaz. Desen varsa açıklaması ekrandadır.

### Cihaz ve görünüm

**PR-09 Açık ve koyu temada okunuyor mu?** Kodda sabit renk (`#fff`, `#dc2626`) aranır. Yazı kontrastı en az 4,5:1.

**PR-10 390, 430, 820, 1180, 1440 ve 1920 px'te taşma, kesilme, üst üste binme yok mu? Dokunma hedefi 44 px mi?** Otomatik: `tools/redesign-smoke.mjs`, `v805-fingerziele.mjs`; kaydırma kutusu içinde kesilen ve ortadan bölünen yazı için `abgeschnitten-probe.mjs` (sayfa taşması ölçümü bunu görmez). Ayrıca WebKit (Safari motoru).

**PR-11 Uç değerde ne oluyor?** Çok uzun ad, boş alan, 0/1/240 kayıt (`--szenario leer|gross`), tekil/çoğul ("1 Termine"), 07:00 ve 20:00 randevusu, iki işaretin aynı anda gelmesi.

**PR-12 Klavyeyle bitiyor mu?** Odak görünür, pencere açılınca içeri girer, Escape yalnız en üsttekini kapatır, odak geri döner. Her alanın `<label for>` adı vardır. Otomatik: `gebaute-dialoge-probe.mjs`, `verwerfen-probe.mjs`.

### Dil

**PR-13 Metin sade Almanca mı ve ne yapılacağını söylüyor mu?** Boş durum sonraki adımı söyler. İki tasarım (alt/neu) aynı şeyi söyler. Aynı şeyin tek adı vardır (Standort, Geschäft değil). Tarayıcının kendi `alert()`, `confirm()`, `prompt()` penceresi kullanılmaz (`module/bestaetigungs-dialog.js`).

## Sıra

Çalışmayan düğme ve veri kaybı → yanlış ya da yanıltıcı → cihazda bozuk → eksik kolaylık → cila.
