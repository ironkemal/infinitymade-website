# Konsey Kararı — Kutu satışı: müşteri kaydı, lisans + Behandler sınırı, portal, sunucu yerleşimi
Tarih: 2026-12-05 · Oturan üyeler: onprem, guvenlik, legal-de, db-ustasi, muhalif, deger-mi
(fonksiyon-ustasi yerine aynı gün üç Explore saha taraması olgu getirdi.)

ON-PREM ETKİSİ (onprem): hasta verisi geçmiyor. Lisans çağrısı yalnız lisans-ID, sürüm, imza taşır; Behandler sayısı merkeze gitmez (G4), sınırı kutu yerelde uygular.

Yeniden açma gerekçesi (2026-10-12 kararı): yeni olgu — o tarihten sonra Ops'ta `ops_customers` / `ops_customer_billing` / `ops_customer_quotes` + teklif→Stripe-link + merkez admin köprüsü kuruldu; SaaS kapanmıyor (demo + test kalıyor); Kemal yeni sunucu yerleşimi önerdi.

## KARAR
**Her bilginin tek sahibi var:** para/abonelik = **Stripe** · müşteri, sözleşme, teklif = **Ops** (var olan tablolar, bağ `ops_customers.box_id = boxes.box_id`, `box_name` ile değil) · lisans (paket, `max_behandler`, `gueltig_bis`, durum) = **merkez `boxes`** (tek otorite; merkez imzalar, kutu yalnız merkeze bağlanır) · hasta = **kutu**. Ops lisansı merkez admin köprüsünden okur/yazar, kendi kopyasını otorite saymaz.
**Lisans v1:** merkez Ed25519 ile imzalı JSON (`box_id`, `paket`, `max_behandler`, `gueltig_bis`); yeni uç `/v1/lizenz/erneuern` (kutunun imzalı isteği, merkez-istemci deseni); geçerlilik 30 gün + 14 gün tolerans. Kutu sınırı yerelde uygular: **yalnız yeni Behandler eklemeyi** engeller, var olan çalışma ve verilere dokunmaz. Ödeme gecikmesinde (Mahnung + süre sonrası) yalnız güncellemeler ve yeni Behandler durur; okuma + dışa aktarma her zaman açık; tam salt-okunur yalnız sözleşme bitince, export yine açık. Kill-switch Mahnung e-postası ve AGB maddesi olmadan canlıya alınmaz.
**İlk ~10 müşteri:** Stripe webhook senkronu YOK. Ödeme gelince lisans Ops kutu sekmesinden (merkez köprüsü) elle verilir, Ops faturalama elle güncellenir. Webhook (doğrudan merkeze, imza doğrulaması zorunlu) tetik: 10'dan fazla aktif kutu ya da elle takipte ilk kaçan yenileme.
**Portal v1 = Stripe müşteri portalı** (no-code giriş linki; fatura, ödeme yöntemi, paket değişimi, iptal). Kutuda "Paket & Abo": paket, Behandler x/y, geçerlilik + Stripe portal linki. praxura.de giriş sayfası iki seçenek: "Demo ansehen" ve "Kundenbereich" (Stripe portalı). Kendi portal yazılmaz.
**Kutu için Stripe ürünü/aboneliği ve ücretli müşteri sözleşmesi UG kurulmadan kurulmaz**; şimdi yalnız Stripe test modunda hazırlanır, canlı ürünler UG'nin kendi Stripe hesabında açılır.
**Sunucular:** eski SaaS VPS satışa (01.03.2027) kadar dokunulmadan kalır (demo, kokpit backend, n8n). Kobi Praxura işi almaz (müşteri DB'si, imza anahtarı, Stripe sırrı, n8n sırları asla). Kobi'nin kendi sertleştirmesi bu karardan bağımsız ve acildir. Vercel'den çıkış (Hobby ticari değil) satış başlamadan yapılır: hedef, Praxura'ya ait ayrı küçük sunucu (merkez gibi ayrı Hetzner projesi, UG'ye devredilecek); karar Ocak.
**Ön şart:** Behandler sınırı O-33'ü (13.09.2026, "çalışan sayısı sayılmaz, plan farkı yalnız modülle") tersine çevirir → **Kemal açıkça yeniden açmadan sayaç yazılmaz.** Behandler tanımı (resepsiyon sayılır mı, owner sayılır mı) Kemal'den.

## Gerekçe
Lisansın otoritesi merkezde olmalı çünkü imzayı merkez atıyor ve kutu gece yenilemesini bulut Ops'a bağlamamalı (onprem, guvenlik, muhalif). Müşteri kaydı için ikinci tablo açmak çift kayıt üretir; Ops tabloları zaten var (db-ustasi, deger-mi). Coolify yolu sır taşıyan bir şeyi sertleştirilmemiş, başka işlerle paylaşılan bir panele koyar (guvenlik vetosu) ve UG'ye devirde karışıklık yaratır (legal-de). İlk müşterilerde otomasyon yerine elle lisans, 3–5 günlük iş kazandırır (deger-mi).

## Ödün verilenler
- Ödeme→lisans ilk aylarda elle (müşteri başına ~10 dk); unutulma riski Ops hatırlatıcısıyla azaltılır.
- Kendi portal yok: görünüm Stripe'ınki.
- Eski VPS'in maliyeti ve Vercel Hobby durumu Ocak'a kadar sürer.

## Uzlaşma
Kayıt Coolify'a gitmez (6/6). Portal v1 = Stripe (5/5 görüş bildiren). Lisans imzalı + offline toleranslı, veri asla kilitlenmez (onprem, legal-de, muhalif, deger-mi). Eski VPS satışa kadar kalır (muhalif, deger-mi, onprem). Kobi sertleştirmesi hemen (hepsi).

## Anlaşmazlık
- Lisans otoritesi: db-ustasi "Ops asıl, merkez türetilmiş kopya" · onprem/guvenlik/muhalif "merkez asıl, Ops okur". Chairman: merkez — imza + offline yenileme bulut bağımlılığı taşıyamaz. Müşteri/sözleşme kaydı Ops'ta kalır, iki tablo farklı şeyleri tutar.
- Webhook yeri: onprem "doğrudan merkez" · guvenlik "api-backend veya merkez". Chairman: merkez (eski VPS kapanınca zincir kopmasın); zaten ilk 10 müşteride yok.
- Kobi'ye pazarlama sitesi: onprem "olabilir" · legal-de "Praxura için kobi kullanılmaz". Chairman: legal-de (UG devri + TOM).

## Kör noktalar
- O-33 çelişkisi (onprem yakaladı): sitede Behandler paketleri satılıyor, kayıtlı karar sayımı yasaklıyor.
- Ürün DB'sinde Behandler bayrağı yok; kod bugün tüm çalışan hesaplarını sayıyor (db-ustasi).
- Playbook Faz 3'teki yenileme adresi `api.praxura.de/license/renew` eskimiş; doğrusu merkez (onprem).
- Kod plan adları (starter/professional/klinik/enterprise) satılan paketlerle (Solo/Praxis/Team) uyuşmuyor.

## Uygulama — builder'a
- [ ] Lisans JSON sözleşmesi (alanlar, imza, süreler) tek sayfa — Melih + Kemal ortak arayüz — K2
- [ ] merkez: `boxes`'a `paket`, `max_behandler`, `gueltig_bis`, `lizenz_stand`; `/v1/lizenz/erneuern`; admin komutu + köprü ucu `lizenz-setzen` — K3
- [ ] Ops: kutu sekmesinde lisans göster/ver; `ops_customer_billing`'e `stripe_subscription_id`, `paket` (CHECK solo/praxis/team), `seats` — K2
- [ ] Kutu (Melih): lisans doğrulayıcı + gece yenileme + tolerans; Behandler bayrağı + sayaç; tek `entitlements` helper (`dagitim.js` KUTU_OWNER_PLAN buna bağlanır); "Paket & Abo" görünümü — K3
- [ ] AGB maddesi (legal-de metni) + VVT "Kunden- und Lizenzverwaltung" + Datenschutzerklärung alıcıları — K1
- [ ] Stripe test modunda 3 ürün + portal ayarı (paket değişimi, iptal, fatura) + no-code giriş linki — K1
- [ ] praxura.de giriş sayfası: Demo / Kundenbereich — K1
- [ ] Playbook Faz 3 yenileme adresi düzeltmesi + onprem sicili (O-33 yeniden açılırsa) — K0

## Backlog (karara dahil DEĞİL)
- Stripe webhook → merkez (tetik: >10 kutu / ilk kaçan yenileme)
- Kendi müşteri portalı (tetik: Stripe portalının karşılamadığı somut talep)
- n8n taşıma + eski VPS kapatma (satıştan sonra; hardcoded adres listesi saha raporunda)
- SaaS dönemi hasta verili n8n akışlarının kapatılması + çalıştırma geçmişi temizliği (guvenlik'e ayrı iş)

## Sert veto varsa
guvenlik: lisans imza anahtarı ve müşteri/fatura kaydı Coolify'a konamaz → etrafından: anahtar merkezde (0600, şifreli offline yedek), kayıt Ops'ta.

## Nachtrag (Kemal, 05.12.2026 öğleden sonra) — ödeme yolu: SEPA-Lastschrift, kutu için Stripe yok
Almanya'da praxisler yazılımı faturayla ve SEPA-Lastschrift ile öder; satış birebir görüşmeyle yapılır. Kutu aboneliği **Stripe ile değil**, sipariş formundaki SEPA-Lastschriftmandat (Basislastschrift) + aylık fatura ile tahsil edilir. Sonuçlar:
- "Para = Stripe" yerine **para = banka + muhasebe aracı** (fatura, SEPA dosyası). Gläubiger-ID, banka tahsilat anlaşması ve araç seçimi UG ile, Steuerberater'e sorulur (Şubat).
- Portal v1 (Stripe portalı) düşer: faturalar e-postayla gider; paket değişimi telefon/e-posta → Ops'ta yeni lisans. Kutuda "Paket & Abo" + iletişim yeterli. Kendi portal yine backlog'da.
- Ops'ta `stripe_subscription_id` gerekmez; `ops_customer_billing` SEPA mandat referansı ile çalışır. IBAN Ops'a yazılmaz (banka/muhasebe aracında kalır).
- Lisans zinciri değişmez (merkez imzalar, Ops'tan elle verilir).
- "Stripe ürünleri test modunda" adımı iptal; yerine sipariş formuna SEPA-Mandat bölümü + fatura şablonu (legal-de).
