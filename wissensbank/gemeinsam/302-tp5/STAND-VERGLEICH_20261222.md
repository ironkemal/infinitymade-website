# §302 TP5 — eski ↔ yeni Stand karşılaştırması (22.12.2026)

> Kendi ürettiğimiz çalışma notu, resmî belge değil. Kaynak: gkv-datenaustausch.de, indirme ve üretim 22.12.2026.
> Türev otorite değildir; fatura iddiası orijinal PDF + bölüm + Stand'a dayanır. Kart: `wissensbank/REGISTER.md` W-45…W-48.

## Özet

1. **Anlage 1 V21 ve V22'nin yeni Stand'ı 18.12.2026.** Tek içerik değişikliği Heilmittel'de (§ 5.5.3.3, BES + GZF): „10,00 Euro" yerine „gemäß § 61 Satz 3 SGB V". Yeni alan yok, tutar rakamı artık belgede yazmıyor.
2. **V22 geçiş tarihleri değişmedi:** ab 01.02.2027, V21 30.04.2027'de düşer. 21.05.2026 ve 18.12.2026 Stand'larının kapağı bu iki tarihte aynı.
3. **V22'nin Heilmittel'e etkisi hâlâ yalnız UNH sürüm numarası** (`:21:0:0` → `:22:0:0`, SLGA ve SLLA). § 5.5.2, § 5.5.3.1, § 5.5.3.3 ve Kap. 7 iki yeni Stand arasında kelimesi kelimesine aynı.
4. **Anlage 3 V22 (23.09.2026):** kod `67` „nicht besetzt" oldu, § 8.1.16 Geburtsdatum anahtarı yenilendi (Hebammen). Heilmittel kodları 21–26 ve 71 aynı.
5. **Anhang 3 V09 ve V10 (07.10.2026):** tek değişiklik § 7.2 VKG „Unterverfahren" — „Bedingtes Mussfeld" yerine „Kann" (HKP/HHH). Heilmittel'i ilgilendirmiyor.

## Yöntem

- Eski ve yeni PDF aynı araçla (xpdf `pdftotext` 4.06) çevrildi. Arşiv `.txt`'leri `-enc UTF-8 -layout`; kelime diff'i `-raw` çıktısı üzerinde (okuma sırası sabit, gürültü az). Sayfa başlığı, sayfa no, Stand damgası elendi.
- İkinci bacak: PyMuPDF ile kelime sayımı (eski ↔ yeni). İki araç aynı içerik farklarını verdi. Belgelerin kendi `Historie` tabloları da aynı farkları sayıyor.
- V22 kapağı ve § 5.5.3.3 BES sayfası (s. 73) ayrıca görüntü olarak okundu.
- Satır numaraları bu klasördeki `.txt` dosyalarına aittir. Eski `.txt`'ler önceki bir araç sürümüyle üretilmiş, satırları yenileriyle **kaymış durumda** (ör. V21 GZF `:3649` → `:3589`). `SPEC-RULES.md`'deki `Anlage_1_TP5_V21_20260115.txt:NNNN` atıfları yalnız o eski dosyada geçerlidir.
- `-layout` geniş tablolarda sütunları kaydırıyor; alan ↔ açıklama eşlemesi gerekirse PDF sayfasına bakılır.

## 1. Anlage 1 V21 — 15.01.2026 → 18.12.2026

Eski `Anlage_1_TP5_V21_20260115.txt` · Yeni `Anlage_1_TP5_V21_20261218.txt`

| # | Bölüm | Eski | Yeni | Satır eski → yeni | Heilmittel |
|---|---|---|---|---|---|
| 1 | Deckblatt | Stand 15.01.2026 | Stand 18.12.2026; „Anzuwenden ab 01.10.2025*" ve „Version 20 verliert Gültigkeit 31.12.2025" aynı | — → 15–19 | evet (kimlik) |
| 2 | 0 Historie | — | „5.5.3.3 … ‚10,00 Euro' durch generischen Verweis ersetzt" | — → 33–36 | evet |
| 3 | 5.5.3.3 SLLA B, **BES** „pauschaler Zuzahlungsbetrag" (s. 73) | „(Verordnungsblatt): 10,00 Euro, jedoch höchstens die Differenz …" | „(Verordnungsblatt) gemäß § 61 Satz 3 SGB V, jedoch höchstens die Differenz …" | 3593–3594 → 3534–3536 | **evet** |
| 4 | 5.5.3.3 SLLA B, **GZF** „Forderung pauschaler Zuzahlungsbetrag" (s. 74) | „(Verordnungsblatt): 10,00 Euro, …" | „(Verordnungsblatt) gemäß § 61 Satz 3 SGB V, …" | 3648–3649 → 3587–3589 | **evet** |

Başka fark yok: SLGA, SLLA-B'nin kalan segmentleri (ZHE, EHE, DIA, SKZ …), UNH ve Kap. 7 değişmedi. Alan uzunluğu, tipi ve `K` işareti aynı; tavan kuralı (Brutto eksi yüzde payı) aynı. PDF 178 → 177 sayfa (boş bir Hilfsmittel sayfası gitti).

Belgenin söylemediği: hangi verordnung'da 10 €, hangisinde 15 €. Belge yalnız kanuna atıf yapıyor. Tutar ve kesim günü W-43 (§ 61 S. 3 yeni) ile Physio Anlage 2 (W-39/W-40) üzerinden okunur; yorum `gkv-302`'nin.

## 2. Anlage 1 V22 — 21.05.2026 → 18.12.2026

Eski `Anlage_1_TP5_V22_20260521.txt` · Yeni `Anlage_1_TP5_V22_20261218.txt`

| # | Bölüm | Eski | Yeni | Satır eski → yeni | Heilmittel |
|---|---|---|---|---|---|
| 1 | Deckblatt | Stand 21.05.2026 | Stand 18.12.2026; **01.02.2027 / 30.04.2027 aynı** | 29–30 → 16–19 | evet (kimlik) |
| 2 | 0 Historie | — | „Untenstehende Aktualisierung aus Version 21 eingefügt" + V21'in 18.12.2026 satırı | — → 29–31, 46–49 | evet |
| 3 | 5.5.3.3 **BES** (s. 73) | „…: 10,00 Euro, …" | „… gemäß § 61 Satz 3 SGB V, …" | 3496–3497 → 3572–3574 | **evet** |
| 4 | 5.5.3.3 **GZF** (s. 74) | „…: 10,00 Euro, …" | „… gemäß § 61 Satz 3 SGB V, …" | 3551–3552 → 3625–3627 | **evet** |

Yani V22, V21'deki aynı düzeltmeyi aldı; başka içerik farkı yok. Sayfa altındaki „von 186" yazım hatası gibi duruyor: PDF 178 sayfa.

## 3. Anlage 1 V21 (18.12.2026) ↔ V22 (18.12.2026) — kritik soru

| # | Bölüm | V21 | V22 | Satır V21 → V22 | Heilmittel |
|---|---|---|---|---|---|
| 1 | Deckblatt | ab 01.10.2025; V20 düşer 31.12.2025; Fußnote „TA Version 13 …" | ab 01.02.2027; V21 düşer 30.04.2027; Fußnote yok | 15–23 → 16–19 | geçiş tarihi |
| 2 | 5.4 **UNH** S009 (s. 22) | `SLGA:21:0:0` / `SLLA:21:0:0`, „d.h. Version 21" | `SLGA:22:0:0` / `SLLA:22:0:0`, „d.h. Version 22" | 942, 944, 953 → 975, 977, 986 | **evet — tek teknik fark** |
| 3 | 5.5.1 Nachrichtentypen tablosu (s. 29) | V21 bitişi boş | V21 „01.10.2025–30.04.2027", V22 „ab 01.02.2027" | 1311–1327 → 1344–1364 (sütunlar kaymış, PDF'e bak) | geçiş tarihi |
| 4 | 5.5.3.7 HEL (s. 103) | tek „Datum der Leistungserbringung" | „(Beginn)" + yeni „(Ende)" | 5117 → 5157–5160 | hayır (Hebammen) |
| 5 | 5.5.3.7 EHB „Uhrzeit" / „Uhrzeit bis" (s. 105) | „Beginns der Behandlung oder der Fahrt" | „Beginns / Endes der Leistungserbringung" | 5204–5206 → 5241–5252 | hayır |
| 6 | 5.5.3.7 EHB (s. 106) | — | yeni „Begründung Wegstrecke", „Anzahl betreute Versicherte" | 5257 → 5300–5316 | hayır |
| 7 | 5.5.3.7 ZHB (s. 108) | „Schlüssel Geburtsdatum", „Datum", „Uhrzeit Geburt" zorunlu (M) | koşullu (K); yeni „Errechnetes mutmaßliches Entbindungsdatum" (M) | 5347–5350, 5389 → 5396–5419 | hayır |

**Cevap:** evet, V22'nin Heilmittel dosyasına etkisi hâlâ yalnız UNH sürüm numarası. § 5.5.2 (SLGA), § 5.5.3.1, § 5.5.3.3 (SLLA B: ZHE/EHE/BES/GZF …) ve Kap. 7 (Korrekturverfahren) metinleri karakter karşılaştırmasında eşit çıktı. 01.02.2027–30.04.2027 arasında iki sürüm de kabul edilir.

## 4. Anlage 3 V22 — 18.02.2026 → 21.05.2026 → 23.09.2026

Eski `Anlage_3_TP5_V22_20260218.txt` · Ara Stand 21.05.2026 (yalnız karşılaştırmada, arşive alınmadı) · Yeni `Anlage_3_TP5_V22_20260923.txt`

| # | Bölüm | Eski | Yeni | Stand | Satır eski → yeni | Heilmittel |
|---|---|---|---|---|---|---|
| 1 | Deckblatt | Stand 18.02.2026 | Stand 23.09.2026; ab 01.02.2027 aynı | — | 11–13 → 11–13 | kimlik |
| 2 | 8.1.16 Geburtsdatum | 1 = tatsächliches, 2 = errechnetes | 1 = Tatsächliches (Lebendgeburt), 2 = Nicht besetzt, 3 Fehlgeburt, 4 Totgeburt, 5 Plazentageburt | 21.05.2026 | 1276–1277 → 1168–1172 | hayır (Hebammen) |
| 3 | 8.1.5.1 Abrechnungscode `67` | „Mobile Rehabilitationseinrichtung" | „- nicht besetzt -" | 23.09.2026 | 552 → 518 | hayır |
| 4 | 8.1.14 Sammelgruppe `67` | „Mobile Rehabilitationseinrichtung" | „- nicht besetzt -" | 23.09.2026 | 1203 → 1101 | hayır |
| 5 | Historie | 2019 satırları (V13/V14) duruyor | yeni dosyada yok | — | — → 20–27 | hayır |

### Anlage 3 V21 (19.09.2025) ↔ V22 (23.09.2026)

Yukarıdaki 2–4 artı: § 8.1.5.1'de Haushaltshilfe HKP başlığından ayrıldı (`Anlage_3_TP5_V21_20250919.txt:485` → V22 `:453`) ve kendi kodlarını aldı, `C1`–`C4` (V22 `:565–570`). Heilmittel tarafı aynı: Abrechnungscode 21–26, 71 (V21 `:462–469`, `:559` → V22 `:433–440`, `:526`), Sammelgruppe B (V21 `:1127–1137` → V22 `:1035–1045`).
„Tek fark Haushaltshilfe" cümlesi artık **eksik**: `67` ve § 8.1.16 da değişti. Heilmittel sonucu değişmiyor.

## 5. Anhang 3 Kostenträgerdatei V09 ve V10 — 14.04.2026 → 07.10.2026

| # | Bölüm | Eski | Yeni | Satır eski → yeni | Heilmittel |
|---|---|---|---|---|---|
| 1 | Deckblatt | Stand 14.04.2026 | Stand 07.10.2026; V09 ab 01.06.2026, V10 ab 01.02.2027 aynı | V09 ve V10 14–16 → 14–16 | kimlik |
| 2 | 7.2 VKG „Unterverfahren" | „Bedingtes Mussfeld: Wenn ‚Art der Datenlieferung' = 30 und Leistungsbereich HKP oder Haushaltshilfe, dann zwingend …" | „Kann gefüllt werden, wenn Abrechnungscode = ‚30' und für HKP und HHH jeweils unterschiedliche Adressierungen …" | V09 810–811 → 812–818 · V10 814–815 → 814–820 | hayır |

V09 ↔ V10 (ikisi de 07.10.2026): tek içerik farkı hâlâ § 8.14 Haushaltshilfe `C0`–`C4` (V10 `:1424–1436`).
Kod: `api-backend/` ve `tools/` içinde „Unterverfahren" araması boş; alan okunmuyor.

## 6. Yayıncıda değişmeyenler (bizdeki kopya SHA-256 ile aynı)

Anlage 3 V21 (19.09.2025) · Anhang 1 (31.08.2017) · Anhang 2 (`ANHANG2_TAV5.pdf`) · Anhang 4c Teil 1 + 2 (24.09.2025) · Anlage 4 (01.11.2006) · Umsetzungsempfehlungen Korrekturverfahren Heilmittel (13.02.2025) · Empfehlungen Beschäftigtennummer · Infoschreiben BAHN-BKK.

Sayfada olup bizde olmayanlar (yeni Stand değil, hiç alınmamış): Anlage 5 „Inhalte der Urbelege" V4.0 (27.09.2018; eski Muster 13/14/18) · Anhang 4a Imageverfahren (14.07.2022, isteğe bağlı) · Anhang 6 „Elektronische Leistungsbestätigung" V001 (Stand 08.10.2025, isteğe bağlı ab 01.10.2026) · **Infoschreiben IKK gesund plus „Heilmittel - Hebammen"** (tarihsiz, `pdftotext` metni boş; görüntüden okundu): eski IKK Brandenburg und Berlin için 01.01.2027'den itibaren Papierbelege ve Korrekturverfahren Abrechnungszentrum Emmendingen'e gider. Heilmittel'i ilgilendiriyor → REGISTER W-A20.

## 7. Kod uyumu (`gkv-302` denetimi + ana oturumda yeniden çalıştırma, 22.12.2026)

**Uyumlu, testle gösterildi** — `api-backend/billing/dta/blattgebuehr-edifact.test.js` (11 senaryo, EDIFACT metni):
ilk tedavi günü ≤ 31.12.2026 → BES/GZF Pauschale 10,00; ≥ 01.01.2027 → 15,00; tavan Brutto − %10; dosya tarihi < 01.02.2027 → UNH 21, ≥ 01.02.2027 → UNH 22.
Stichtag dayanağı: Physio Anlage 2 ab 2027 (W-39) açıkça yazıyor; Podo/Ergo/SSSST § 8 „erster Behandlungstag" diyor, 10→15 geçişine uygulanması yorum. TA'nın kendisi Stichtag söylemiyor.

**Eksikti, 22.12.2026'da düzeltildi (Kemal onayı: „Üçünü de düzelt"):** kanıt sütunu düzeltmeden önceki durumu gösterir.

| # | Eksik | Kanıt (gerçek mapper, saat 20.01.2027) | Yer |
|---|---|---|---|
| H1 | Muafiyet (Befreiung) reçetenin **yazıldığı** güne göre tek bayrak; yıl dönümünde değişirse dosya yanlış. Mapper yalnız KZ 1 veya 3 üretir, KZ 4/5 yok | Podo, 2026 befreit / 2027 değil, 28.12. + 2 Ocak günü → KZ 1, Zuzahlung 0 (olması gereken 7,22). Tersi → 20,83 (olması gereken 13,61). Podo'da 18 yaş geçişi de engelsiz; Physio ikisini kısmen 422 ile durdurur | `abrechnung.routes.js:755, 4487` · `fn_prescriptions_set_befreit` · `physio-verfahren.js:118-124` |
| H2 | Eski programda 2026'da başlamış reçete, eski günler girilmediyse 15 € alır. Podo'da yalnız ekran uyarısı; `behandlungsbeginn` okunur ama kullanılmaz | Physio, `behandlungsbeginn` 20.12.2026, seanslar yalnız Ocak → 15,00 (olması gereken 10,00) | `builder.js:401` · `abrechnung.routes.js:1130, 4198` |
| H3 | V21 taslağı 01.05.2027'den sonra gönderilirse durduran yok; sürüm yalnız üretimde denetlenir | kod okuması (gönderim yolunda `tp5VersionZulaessig` çağrısı yok) | `kostentraeger/stichtag-pruefung.js` |

**Düzeltme:**
- **H1:** `api-backend/billing/zuzahlung/tagesstatus.js` muafiyeti ve yaşı tedavi gününe göre belirler; iki mapper, tahsil edilecek tutar, fiş, açık alacaklar, ihtar ve düzeltme önizlemesi oradan okur. KZ, [reçete günü, tedavi günleri] dizisindeki değişim sayısından çıkar: 0 → 1/3, 1 → 4/5. Tarayıcı aynası `module/zuzahlung-rechnen.js` (`befreitAm`), eşlik testi `module/zuzahlung-tage.test.js`.
- **H1, dosya durur (422):** birden fazla değişim (`ZUZAHLUNG_STATUS_MEHRFACH`) · yalnız bayrak var, belge yok ve seri yıl aşıyor (`BEFREIUNGSNACHWEIS_FEHLT`) · geçersiz belge tarihi (`BEFREIUNGSNACHWEIS_UNGUELTIG`) · Physio/Ergo/Logo'da seri içinde 18 yaş (`…ALTERSWECHSEL_OFFEN`).
- **H2:** Podo aktarımı ilk tedavi gününü artık kaydeder, düzenleme ve yeni tedavi onu silmez; ekrandaki tutar 10 € olur. Kasa dosyası eski günler girilene kadar durur (`BEHANDLUNGSTAGE_FEHLEN`), çünkü eksik günlerle kısmi fatura kesilemez. Physio/Ergo aktarımı başlamış reçeteyi zaten reddeder.
- **H3:** `stichtag-pruefung.js` dosyanın sürümünü gönderim gününe karşı denetler (`TP5_VERSION_GEAENDERT`, 409, „neu erzeugen").

**Yorum, gerçek kullanımdan önce bir kasayla teyit edilecek (gkv-302):** reçete günü karşılaştırma tabanı sayılır; bu yüzden muafken yazılıp ilk günü pflichtig olan reçete KZ 5, tersi KZ 4 alır. Podo'da seri içindeki 18 yaş geçişi de KZ 5.

**Açık, düzeltilmedi:**
- **H4 (yeni bulgu):** Anlage 1 V21 Pauschale tavanını fallın **toplam** Brutto'su eksi yüzde payı olarak yazar; kod yalnız zuzahlungspflichtig Brutto'yu alır (`calculator.js`, `builder.js`, `preflight.js`, `zuzahlung-rechnen.js`). Yalnız pflichtig Brutto yaklaşık 11 € (2027: 17 €) altındaysa fark eder, hasta lehine az ister.
- **Ergo/Logo:** `resolvePositionsnummer` Abrechnungscode 23/26'yı tanımaz, bu alanlarda kasa dosyası bugün hiç üretilemiyor; kural ortak fonksiyonda test edildi.
- **SQL `rechnung_zahlung_buchen`:** bayrak doluysa `zuzahlung_kassiert_am` notunu atlar (şema değişikliği ister). Bakiye kasa defterinden okunduğu için tutar doğru kalır.
