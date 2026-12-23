# Belge Arşivi Haritası (INDEX)

> **Bu dosya arşivin tek giriş kapısıdır.** `wissensbank/` altındaki tüm GKV/§302/Heilmittel
> belgelerinin ne olduğunu, hangi sürümde olduğunu ve ne zaman lazım olacağını listeler.
>
> Son güncelleme: 2026-12-23, 3. tur (Ergo-Freigabe: +Anlagen 3-7, FAK, Muster-13-Erläuterungen, Preisstammdatei, SGB-V-/TI-Auszug — REGISTER W-70…W-86; Zeilen zu W-32…W-38 neu gesetzt) · davor 2026-12-23, 2. tur (HeilM-RL + KBV Diagnoseliste + GGT Anlage 4 ab 01.01.2027, Physio Änderungsvereinbarung, BGBl. 2026 I Nr. 383, Infoschreiben IKK gesund plus: REGISTER W-57…W-62; Kostenträger Q1/2027 #18-#20) · davor 2026-12-23 (TI / eVO: `gesetze/SGB_5_Auszug_360.txt` + depo dışı gematik belgeleri ve GeDIG tasarısı, REGISTER W-50…W-56) · davor 2026-12-22 (§302 TP5 yeni Stand'lar: Anlage 1 V21 + V22 (18.12.2026), Anlage 3 V22 (23.09.2026), Anhang 3 V09 + V10 (07.10.2026); REGISTER W-45…W-49, fark listesi `gemeinsam/302-tp5/STAND-VERGLEICH_20261222.md`) · davor 2026-12-09 (+1 Gesetz: BGBl. 2026 I Nr. 228 GKV-Beitragssatzstabilisierungsgesetz, Auszug § 61 neu / § 125a Abs. 2 / Art. 8 (W-43)) · davor 2026-12-09 (+4 Physio-Belege: §125 Anlage 2 ab 01.01.2027 (W-39), §125a Anlage 2 ab 01.01.2027 (W-40), PDF der §125 Anlage 2 2026 (W-41), Anhang 1 zur Anlage 2 (W-42)). Önceki: 2026-12-04 (+7 Ergo-Belge W-32…W-38, ergotherapie/). Önceki: 2026-11-07 (+4 belge: Ergo §125 Hauptvertrag, SSSST §125 Hauptvertrag, SGB V §§ 32/61/62 Auszug, BGB §§ 187/188 Auszug — yeni klasör `gemeinsam/gesetze/`; REGISTER W-27…W-30) · önceki 2026-10-11 (temizlik turu: Kostenträgerdatei durumu 01.10 sonrasına çekildi, Anhang 01'deki GGT atfı, HPNR halef notu, `sitzungen/` notu) · önceki 2026-10-10 · **44 belge kayıtlı** (39 mevcut arşiv kaydı — +Podologie-Vertrag § 125 Lesefassung 21.10.2026 + W-06 depo dışı + W-07 yalnız yerel + W-08/W-09/W-10 DGUV yalnız yerel; yerel olanların ham PDF/TXT'si commit içinde değildir)
> (10.10.2026: **DGUV / gesetzliche Unfallversicherung** — Handlungsanleitung Heilmittel (Januar 2026) +
>  Gebührenverzeichnis Physiotherapie (ab 01.01.2026) + Ergotherapie (ab 01.09.2026). Yeni klasör
>  `gemeinsam/unfallversicherung-dguv/`. BG fatura dalının (PE-006 B) kaynağı; Podologie üçünde de **geçmiyor**.)
> (28.09.2026: **Microsoft C5 raporu (Azure, 01.04.2025–31.03.2026)** — ilk depo-dışı kayıt.
>  Dağıtım kısıtlı olduğu için PDF de `.txt` de depoya girmez; aşağıda en sondaki
>  „Depo dışı belgeler“ bölümünde yalnız bölüm haritası var. Sicil: REGISTER W-06.)
> (21.09.2026: **GGT Anlage 16 „Security Schnittstelle (SECON)"** eklendi — §302 dosyasının
>  şifrelenmesinin (CMS/PKCS#7 EnvelopedData) bağlayıcı profili, `ABRECHNUNG_ECHTBETRIEB_PLAN.md`
>  Adım 1.3 bu belge olmadan başlamıyordu. **Aynı turda GGT ana belgesinin sürüm düşümü
>  yakalandı:** arşivdeki Fassung `ab 01.01.2026` idi, yayıncıda **01.09.2026**'dan beri yeni
>  Fassung var — eskisi `_archiv/`'e alındı, yenisi indirildi.)
> (10.09.2026: Anhang 1 Kap. 4 „Datenübermittlung" + Anhang 2 Kap. 9 „Prüfverfahren" eklendi
>  — `gkv-302` canlı-gönderim hazırlık denetiminde arşivde eksik oldukları anlaşıldı.
>  17.09.2026: GGT Anlage 2 „Auftragsdatei" + GGT Anlage 4 „Verfahrenskennungen" eklendi —
>  konsey kararı 2026-09-17 sonrası Auftragsdatei üretimi için gerekliydi, REGISTER.md'nin
>  „eksik belgeler" listesinde duruyordu.)
>
> ⚠️ **05.09.2026 — bu dosya artık tek başına değil.** Burası bir belgenin *içinde ne
> olduğuna* bakar. Belgenin **nereden geldiği**, hangi sürüm olduğu, ne zaman düşeceği ve
> **hangi kod satırını beslediği** artık `wissensbank/REGISTER.md`'de tutulur (sahibi:
> `wissensbank` ajanı). Yeni bir belge geldiğinde **her ikisine de** kayıt açılır — biri
> diğerinin yerine geçmez.

---

## 🔁 PROTOKOL — her belge okumasında uygulanır

Bu üç kural istisnasız işler. Bir dosyayı okumak istediğinde, kim istemiş olursa olsun:

**1. ÖNCE BURAYA BAK.**
Okumak istediğin dosyanın bu haritada kaydı var mı? Varsa çoğu zaman kaydı okumak yeterlidir —
dosyanın tamamını açma. Aradığın şey kayıtta yoksa devam et.

**2. HEDEFLİ OKU, TAMAMINI OKUMA.**
Kayıttaki "Anahtar bölümler" listesinden hangi bölümün lazım olduğunu belirle, `Grep` ile o
bölümü bul, sadece o aralığı oku. Bir belgenin tamamını okumak neredeyse her zaman hatadır
(bkz. aşağıdaki maliyet tablosu).

**3. SONRA BURAYA KAYDET.**
Haritada kaydı olmayan bir dosyayı okuduysan, okuma bitince aşağıdaki formatta kaydını
**bu dosyaya eklemek zorundasın.** Yeni bir belge arşive girdiğinde de aynısı geçerli.
Böylece arşiv her okumada kendini zenginleştirir ve aynı belge iki kez baştan okunmaz.

Kayıt formatı:
```
### <dosya yolu>
- **Ne:** <1-2 cümle, belgenin kendi başlığından>
- **Kapsam:** <içerdiği konular>
- **Sürüm:** <belgede yazan; yoksa "belirtilmemiş">
- **Anzuwenden ab:** <geçerlilik tarihi; yoksa "belirtilmemiş">
- **Ne zaman lazım:** <somut kullanım durumu>
- **Anahtar bölümler:** <bölüm no + başlık>
```

Bilinmeyen bir alana **"belirtilmemiş" yaz, tahmin etme.**

---

## 💸 Neden bu protokol var — maliyet tablosu

| Yöntem | Yaklaşık maliyet |
|---|---|
| `icd10gm2026syst_kodes.txt` (4.2 MB) tamamını okumak | **~1.000.000+ token** — imkânsız |
| `Anlage_1_TP5_V21` (507 KB) tamamını okumak | **~130.000 token** |
| `HeilM-RL` (221 KB) tamamını okumak | **~60.000 token** |
| Bu haritayı okumak | **~8.000 token** |
| Haritadan bölüm bulup `Grep` ile o kısmı okumak | **~1.000–3.000 token** |

---

## ✅ Hangi sürüm geçerli (kapak sayfalarından; TP5 Anlage 1/3 + Anhang 3 satırları 2026-12-22, diğerleri 2026-08-04)

| Belge | Sürüm | Anzuwenden ab | Durum |
|---|---|---|---|
| **Anlage 1 TP5** — ana teknik spesifikasyon | **V21** · Stand 18.12.2026 | 01.10.2025 | ✅ **GEÇERLİ** (V20 31.12.2025'te düştü; V21 geçiş süresi **30.04.2027**'ye kadar) |
| Anlage 1 TP5 — ana teknik spesifikasyon | V22 · Stand 18.12.2026 | **01.02.2027** | ⏳ Gelecek (Heilmittel `5.5.3.3` ve `SLGA` V21'in 18.12.2026 Stand'ıyla aynı, yalnız `UNH` `SLGA:22:0:0`/`SLLA:22:0:0`; `tp5-version.js` tarih kapısı hazır) |
| **Anlage 3 TP5** — Schlüsselverzeichnisse | **V21** · Stand 19.09.2025 | 01.10.2025 | ✅ **GEÇERLİ** (30.04.2027'ye kadar) |
| Anlage 3 TP5 | V22 · Stand 23.09.2026 | **01.02.2027** | ⏳ Gelecek — henüz uygulama |
| Anhang 03 Anlage 1 TP5 — Kostenträgerdatei | **V09** · Stand 07.10.2026 | 01.06.2026 | ✅ **GEÇERLİ** (V10 01.02.2027'de devralır) |
| Anhang 03 Anlage 1 TP5 — Kostenträgerdatei | V10 · Stand 07.10.2026 | **01.02.2027** | ⏳ Gelecek |
| Anhang 01 Anlage 1 TP5 — Kap. 4 Datenübermittlung | — (Stand 31.08.2017) | 01.09.2017 | ✅ **GEÇERLİ** — halefi yok |
| Anhang 02 Anlage 1 TP5 — Kap. 9 Prüfverfahren | — (Stand 10.11.2003) | belirtilmemiş | ✅ **GEÇERLİ** — halefi yok |
| Anhang 05 Anlage 1 TP5 — Digitales Rettungsprotokoll | 1.0 | 01.04.2026 | ✅ Geçerli — **ama bizi ilgilendirmiyor** (Rettungsdienst, Heilmittel değil) |
| **HeilM-RL** | 15.05.2025 değişikliği | 05.08.2025 | ✅ **GEÇERLİ** (31.12.2026'ya kadar) |
| HeilM-RL | 20.08.2026 değişikliği | **01.01.2027** | ⏳ Gelecek (tek fark: LHB listesine G23.2 + G23.3) |
| Korrekturverfahren Umsetzungsempfehlungen | — | 01.10.2025 | ✅ Geçerli |

**Kural:** kod yazarken/doğrularken **V21 esas alınır.** V22'ye geçiş 01.02.2027 öncesinde
yapılmaz; ancak o tarihe hazırlık için farkları önceden çıkarmak serbesttir.

---

## 📂 Arşiv düzeni

Tüm arşiv **05.09.2026'dan beri `wissensbank/` altında.** Bölme ölçütü: kaç Fachbereich'ı
ilgilendiriyor? Klasör kuralının tamamı `wissensbank/README.md`'de.

```
gemeinsam/302-tp5/                §302 teknik anlagen, Anhänge, XSD, değişiklik belgeleri
gemeinsam/kostentraeger/          Kostenträgerdatei (EDIFACT KOTR) — IK numaraları
gemeinsam/heilmittel-richtlinie/  HeilM-RL, KBV Diagnoseliste, praxiswissen
gemeinsam/positionsnummern/       Heilmittelpositionsnummernverzeichnis (tüm bereich'lar)
gemeinsam/icd-10-gm/              BfArM ICD-10-GM veri paketi
gemeinsam/unfallversicherung-dguv/ DGUV (BG/Unfallkasse): Handlungsanleitung, Gebührenverzeichnisse — yalnız yerel
gemeinsam/preisstammdatei/        GKV-Heilmittelpreisstammdatei XML (01.07.2026, 01.01.2027) — yalnız yerel
gemeinsam/telematik/              TI-Finanzierungsvereinbarung Heilmittel — yalnız yerel
podologie/                        Podologie Leistungsbeschreibungen 1a–3, FAK, HPNR (filtre)
physiotherapie/                   Vertrag §125 Anlage 2, Blanko-Leitfaden
ergotherapie/ · logopaedie/       ilgili Anlage 2 Vergütungsvereinbarungen
_archiv/                          düşmüş · kapsam dışı · mükerrer kopyalar
sitzungen/                        ⚠️ belge DEĞİL — kendi oturum notlarımız; burada kayıt açılmaz (README, sitzungen/SITZUNGEN.md)
```

⚠️ **`Podoloji/` ile karıştırma.** O klasör hâlâ duruyor ama artık belge tutmuyor —
içinde yalnız **kendi ürettiğimiz** iş var (prototip, ürün kararı, loop promptu,
`podologie-hpnr-reference.js`). Resmî belge arıyorsan burası değil, `wissensbank/`.

**PDF'ler `.gitignore`'da** (`*.pdf`). Yani arşiv sürüm kontrolünde değil ve yedeklenmiyor —
ama `.txt` karşılıkları ve bu harita git'te izleniyor.

Her PDF'in yanında UTF-8 `.txt` karşılığı var (`pdftotext -enc UTF-8 -layout` ile üretildi).
**Arama ve okuma her zaman `.txt` üzerinden yapılır**, PDF açılmaz.

Kapsam dışı bırakılanlar: `wissensbank/_archiv/Zusatzdateien/` altındaki klinik ölçek
PDF'leri (Barthel-Index, MMSE, FIM, FRB, Adipositas) — kodumuz bunlara dokunmuyor.

---

# Belge kayıtları

## §302 TP5 — Çekirdek teknik anlagen

### wissensbank/gemeinsam/302-tp5/Anlage_1_TP5_V21_20261218.txt
- **Ne:** Anlage 1 TP5 V21, **bugün geçerli Stand 18.12.2026**. Kapsam ve bölüm yapısı aşağıdaki 20260115 kaydıyla aynı.
- **Sürüm:** 21 · **Anzuwenden ab:** 01.10.2025* (V21 30.04.2027'de düşer)
- **Fark:** yalnız § 5.5.3.3 — BES (Z.3534-3536) ve GZF (Z.3587-3589) „10,00 Euro" → „gemäß § 61 Satz 3 SGB V".
- **Anahtar yerler:** Historie 30 · UNH 942-953 · § 5.5.3.3 GZF 3533-3594 · § 5.5.3.7 Hebammen 5007
- **Satır no:** 20260115 dosyasıyla aynı **değil**; eski atıf yeni dosyada aranmaz.

### wissensbank/gemeinsam/302-tp5/STAND-VERGLEICH_20261222.md
- **Ne:** Kendi notumuz, resmî belge değil: Anlage 1 V21/V22, Anlage 3 V22, Anhang 3 V09/V10 eski ↔ yeni Stand farkları, satır atıflı; V21 ↔ V22 Heilmittel etkisi.
- **Ne zaman lazım:** „yeni Stand'da ne değişti" sorusu ve 01.02.2027 V22 geçişi.

### wissensbank/gemeinsam/302-tp5/Anlage_1_TP5_V21_20260115.txt
- ⚠️ **Eski Stand (15.01.2026)** — yerini `Anlage_1_TP5_V21_20261218` aldı. SPEC-RULES ve kod satır atıfları bu dosyaya ait olduğu için yerinde duruyor.
- **Ne:** § 302 Abs. 2 SGB V uyarınca „Sonstigen Leistungserbringern“ ile Hebammen ve Entbindungspflegern (§ 301a SGB V) faturalandırma usulünün form ve içeriğine ilişkin rehberlerin, düzeltme usulündeki faturalar dahil makineyle/elektronik veri aktarımı için hazırlanan Technische Anlage 1 belgesidir.
- **Kapsam:** Allgemeines, Teilnahmeverfahren / Voraussetzungen, Abwicklung des Datenaustausches, Datenübermittlung, Aufbau und Struktur der Nutzdaten (SLGA ve SLLA mesaj tipleri ve alt segmentleri), Fehlerverfahren (Prüfstufen 1-4), Rechnungen im Korrekturverfahren (Nachforderung, Zuzahlungsforderung, Korrekturrechnung), Datenannahmestellen, Schlüsselverzeichnisse, Testverfahren, Kostenträgerdatei.
- **Sürüm:** 21
- **Anzuwenden ab:** 01.10.2025*
- **Ne zaman lazım:** Diğer hizmet sunucuları ve ebelerin GKV kapsamında elektronik ortamda faturalandırma verisi ve düzeltme verisi oluşturması, yapılandırması ve iletmesi gerektiğinde lazımdır.
- **Anahtar bölümler:**
  - 5 AUFBAU UND STRUKTUR DER NUTZDATEN
  - 5.5 Nachrichtenaufbau und -inhalte
  - #290-0, gezielt 21.10.2026 gelesen: SLLA B/Heilmittel ZHE7/8/9 TXT:3352–3383;
    SKZ TXT:3506–3539 (Seiten 72–73). TXT:2876 ist Hilfsmittel, kein Heilmittelbeleg.
  - 6 FEHLERVERFAHREN
  - 7 RECHNUNGEN IM KORREKTURVERFAHREN
  - 9 SCHLÜSSELVERZEICHNISSE

### wissensbank/gemeinsam/302-tp5/Anlage_1_TP5_V22_20261218.txt
- **Ne:** Anlage 1 TP5 V22, **güncel Stand 18.12.2026** (GELECEK).
- **Sürüm:** 22 · **Anzuwenden ab:** 01.02.2027 (kapakta „Version 21 verliert Gültigkeit: 30.04.2027")
- **Kapsam:** V21'in § 61 atfı buraya da alındı (BES Z.3572-3574, GZF Z.3625-3627). V21'e göre Heilmittel farkı yalnız UNH `SLGA:22:0:0` / `SLLA:22:0:0` (Z.975-986). Hebammen § 5.5.3.7: 5043-5536.
- **Ne zaman lazım:** 01.02.2027 geçişi, `tp5-version.js`.

### wissensbank/gemeinsam/302-tp5/Anlage_1_TP5_V22_20260521.txt
- ⚠️ **Eski Stand (21.05.2026)** — yerini `Anlage_1_TP5_V22_20261218` aldı; `tp5-version.js` atıfı için duruyor.
- **Ne:** Anlage 1 TP5 Version 22 (Stand 21.05.2026, GKV-SV) — halef teknik spesifikasyon (`Anzuwenden ab: 01.02.2027`, `Version 21 verliert Gültigkeit: 30.04.2027`).
- **Kapsam:** V21 ile aynı yapı. `0 Historie` (s. 2) ve `5.5.3.3` / `5.5.2` karşılaştırması (24.11.2026): V22'deki tüm içerik değişiklikleri yalnızca `5.5.3.7` (Hebammen, § 301a SGB V) bölümündedir. Heilmittel (`SLLA: B`, `5.5.3.3`) ve `SLGA` (`5.5.2`) alanları değişmemiştir; tek fark `5.4` `UNH S009` sürüm numarası (`SLGA:22:0:0` / `SLLA:22:0:0`, satır 975–987).
- **Sürüm:** 22
- **Anzuwenden ab:** 01.02.2027 (Übergangsfrist V21 bis 30.04.2027)
- **Ne zaman lazım:** 01.02.2027 itibarıyla §302 DTA sürüm geçişi ve `api-backend/billing/dta/tp5-version.js` doğrulaması için.

### wissensbank/gemeinsam/302-tp5/Anlage_3_TP5_V22_20260923.txt
- **Ne:** Anlage 3 TP5 V22, **güncel Stand 23.09.2026** (GELECEK). Bölüm yapısı aşağıdaki 20260218 kaydıyla aynı.
- **Sürüm:** 22 · **Anzuwenden ab:** 01.02.2027
- **Fark (V21'e göre):** Haushaltshilfe C1–C4 (565-570) · kod 67 „nicht besetzt" (518, 1101) · § 8.1.16 Geburtsdatum (1160-1172). Heilmittel kodları aynı (433-440, 526, 1035-1045).

### wissensbank/gemeinsam/302-tp5/Anlage_3_TP5_V22_20260218.txt
- ⚠️ **Eski Stand (18.02.2026)** — yerini `Anlage_3_TP5_V22_20260923` aldı; kod atıfı için duruyor.
- **Ne:** § 302 Abs. 2 SGB V uyarınca „Sonstigen Leistungserbringern“ ile Hebammen ve Entbindungspflegern (§ 301a SGB V) faturalandırma usulünün form ve içeriğine ilişkin rehberlerin anahtar dizinlerini (Schlüsselverzeichnisse) içeren Anlage 3 belgesidir.
- **Kapsam:** Kleine Schlüsselsysteme (Unfall/Sonstiges, BVG/SER, Zuzahlung, Rechnungsart, Leistungserbringergruppe, Abrechnungscode, Tarifkennzeichen, Summenstatus, Verarbeitungskennzeichen, Kennzeichen Mehrwertsteuer, Prüfvermerk, Hilfsmittel, Verordnungsbesonderheiten vb.), Abrechnungspositionsnummern (Heilmittel, Hilfsmittel, Krankentransport, Hebammenhilfe vb.), Positionsnummer für Produktbesonderheiten von Hilfsmitteln, Abrechnungspositionsnummernverzeichnisse, Länderkennzeichen, Schlüssel Mengeneinheiten.
- **Sürüm:** 22
- **Anzuwenden ab:** 01.02.2027
- **Ne zaman lazım:** Faturalandırma verilerinin hazırlanmasında, doğrulanmasında ve işlenmesinde kullanılan kod ve veri anahtar değerlerinin (Schlüsselwerte) girilmesi ve kontrol edilmesi gerektiğinde lazımdır.
- **Anahtar bölümler:**
  - 8.1 Kleine Schlüsselsysteme
  - 8.2 Abrechnungspositionsnummern
  - 8.3 Positionsnummer für Produktbesonderheiten von Hilfsmitteln
  - 8.5 Länderkennzeichen
  - 8.6 Schlüssel Mengeneinheiten

### wissensbank/gemeinsam/302-tp5/Anlage_3_TP5_V21_20250919.txt
- **Ne:** § 302 Abs. 2 SGB V uyarınca „Sonstigen Leistungserbringern“ ile Hebammen ve Entbindungspflegern (§ 301a SGB V) faturalandırma usulünün form ve içeriğine ilişkin rehberlerin anahtar dizinlerini (Schlüsselverzeichnisse) içeren Anlage 3 belgesidir.
- **Kapsam:** Kleine Schlüsselsysteme (Unfall/Sonstiges, BVG/SER, Zuzahlung, Rechnungsart, Leistungserbringergruppe, Abrechnungscode, Tarifkennzeichen, Summenstatus, Verarbeitungskennzeichen, Mehrwertsteuer vb.), Abrechnungspositionsnummern (Heilmittel, Hilfsmittel, Krankentransport, Hebammenhilfe vb.), Positionsnummer für Produktbesonderheiten von Hilfsmitteln, Abrechnungspositionsnummernverzeichnisse, Länderkennzeichen, Schlüssel Mengeneinheiten.
- **Sürüm:** 21
- **Anzuwenden ab:** 01.10.2025
- **Ne zaman lazım:** Podoloji ve diğer hizmet sunucularının 01.10.2025 tarihinden itibaren geçerli faturalandırma veri anahtarlarını ve pozisyon numaralarını referans alması gerektiğinde lazımdır.
- **Anahtar bölümler:**
  - 8.1 Kleine Schlüsselsysteme
  - 8.2 Abrechnungspositionsnummern
  - 8.3 Positionsnummer für Produktbesonderheiten von Hilfsmitteln
  - 8.5 Länderkennzeichen
  - 8.6 Schlüssel Mengeneinheiten

### wissensbank/gemeinsam/302-tp5/Anhang_03_Anlage_1_TP5_V09_20261007.txt
- **Ne:** Kostenträgerdatei spec'i, **bugün GEÇERLİ** (V09, Stand 07.10.2026, Anzuwenden ab 01.06.2026). Bölüm haritası V10 kaydıyla aynı. 14.04.2026'ya göre tek fark § 7.2 VKG „Unterverfahren" (Z.812-818): koşullu zorunlu → „Kann".

### wissensbank/gemeinsam/302-tp5/Anhang_03_Anlage_1_TP5_V10_20261007.txt
- **Ne:** Aynı belge V10, **güncel Stand 07.10.2026** (GELECEK, ab 01.02.2027). Aynı § 7.2 değişikliği (Z.814-820); V09'a göre tek fark § 8.14 Haushaltshilfe C0–C4 (Z.1424-1436).

### wissensbank/gemeinsam/302-tp5/Anhang_03_Anlage_1_TP5_V09_20260414.txt
- **Ne:** ⚠️ **Eski Stand**, yerini `…V09_20261007` aldı. V10 ile aynı belge, V09 (Stand 14.04.2026, Version 09, Anzuwenden ab 01.06.2026). Bölüm haritası V10 ile aynı (1535 satır; V10 1547). Tek içerik farkı §8.14 (V10'da Haushaltshilfe `C0`). Kayıt: REGISTER.md W-01 #3.

### wissensbank/gemeinsam/302-tp5/Anhang_03_Anlage_1_TP5_V10_20260414.txt
- ⚠️ **Eski Stand (14.04.2026)** — yerini `Anhang_03_Anlage_1_TP5_V10_20261007` aldı; SPEC-RULES atıfı için duruyor.
- **Ne:** § 302 Abs. 2 SGB V uyarınca „Sonstigen Leistungserbringern“ ile Hebammen ve Entbindungspflegern (§ 301a SGB V) faturalandırma usulünün form ve içeriğine ilişkin rehberlerin Technische Anlage 1, Kapitel 10 "Kostenträgerdatei" düzenlemesini içeren Anhang 3 belgesidir.
- **Kapsam:** Verwendungszweck, Veröffentlichung, Allgemeine Systematik der Kostenträgerdatei, Logisches Datenmodell, Verknüpfungsregeln (Kostenträger, Datenannahmestellen, Papierannahmestellen), Dateiname, Dateistruktur (Servicesegmente, Nutzsegmente), Schlüsselverzeichnis (Art der Anschrift, Art der Datenlieferung, DFÜ-Protokoll, Komprimierungsart, Abrechnungscode, Tarifkennzeichen vb.).
- **Sürüm:** 10
- **Anzuwenden ab:** 01.02.2027
- **Ne zaman lazım:** Ödeme kurumlarının kurum kimlik kodları (IK), adres/yönlendirme bilgileri ve şifreleme sertifikalarının EDIFACT yapısında tanımlanması ve eşleştirilmesi gerektiğinde lazımdır.
- **Anahtar bölümler:**
  - 1. VERWENDUNGSZWECK
  - 3. ALLGEMEINE SYSTEMATIK DER KOSTENTRÄGERDATEI
  - 5. VERKNÜPFUNGSREGELN
  - 7. DATEISTRUKTUR
  - 8. SCHLÜSSELVERZEICHNIS

### wissensbank/gemeinsam/302-tp5/Anhang_01_Anlage_1_TP5_Kapitel_4_Datenuebermittlung_20170831.txt
- **Ne:** § 302 Abs. 2 SGB V uyarınca „Sonstigen Leistungserbringern" ile Hebammen ve Entbindungspflegern (§ 301a SGB V) faturalandırma usulüne ilişkin rehberlerin Technische Anlage 1, **Kapitel 4 „Datenübermittlung"** düzenlemesini içeren Anhang 1 belgesidir. 8 sayfa.
- **Kapsam:** Allgemeines (aktarım ortamları ve şifreleme için Anlage A–F: GGT, SECON/GGT Anlage 16, FTAM, X.400, E-Mail, http/https; DFÜ esastır, masraf göndericiye aittir), **logischer Dateiname** (11 hane, UNB Anwendungsreferenz + Auftragsdatei), **physikalischer Dateiname** (8 hane, `E`/`T` Test-Echt ayrımı), Datenfernübertragung, **Dokumentation** (asgari 2 yıl saklama + 9 zorunlu içerik), Datenträger (Transportsicherung, DIN 31632 Begleitzettel).
- **Sürüm:** belirtilmemiş (kapak yalnız `Stand des Anhangs 1: 31.08.2017` diyor, sürüm numarası yok)
- **Anzuwenden ab:** 01.09.2017
- **Ne zaman lazım:** DTA dosyasının **adının** nasıl kurulacağı, Auftragsdatei'nin niye gerektiği ve veri aktarımı hakkında hangi kaydın ne kadar tutulacağı sorulduğunda lazımdır.
- **Anahtar bölümler:**
  - 4.1 Allgemeines (Anlage A–F, hangi aktarım yolu neye dayanıyor)
  - **4.2 Logischer Dateiname** (`SL` + IK 3–8 + `S`/`A` + ay)
  - **4.3 Physikalischer Dateiname** (`E`/`T` + `SOL` + `0` + Transfernummer)
  - 4.5 Dokumentation (2 yıl, 9 asgari içerik)
  - 4.6 Datenträger (Transportsicherung, Begleitzettel içeriği)
- ⚠️ **Eski ama düşmemiş.** 2017 tarihli olması geçersiz olduğu anlamına gelmez — kapakta `Anzuwenden ab: 01.09.2017`, sonraki bir sürüm yayımlanmamış. Ancak Kap. 4.1'deki FTAM-over-ISDN (31.12.2017) ve X.400 (31.12.2017) sonu notları **geçmişte kaldı**; bugün DFÜ yolu için GGT'nin güncel Fassung'una (**01.09.2026** — REGISTER W-05; 11.10.2026'da „01.01.2026"dan düzeltildi) bakılır.

### wissensbank/gemeinsam/302-tp5/Anhang_02_Anlage_1_TP5_Kapitel_9_Pruefverfahren_20031110.txt
- **Ne:** Aynı rehberlerin Technische Anlage 1, **Kapitel 9 „Prüfverfahren"** düzenlemesini içeren Anhang 2 belgesidir. 5 sayfa.
- **Kapsam:** Testverfahren'in amacı ve tarafları (kendi yazılımını geliştiren Leistungserbringer, Softwarehersteller, Abrechnungszentren), denetlenen ölçütler (zugelassene Medien, Lieferumfang, Dateiaufbau, Schlüsselverwendung, Plausibilitäten), **Prüfstufen 1–4**, Prüfverfahren sonucu, Datenannahmestelle'lerde SLGA/SLLA testi ve dosyaların nasıl işaretleneceği, **Erprobungsverfahren** ve Echtverfahren'e geçiş.
- **Sürüm:** belirtilmemiş (kapakta `Stand der Technischen Anlage: 10.11.2003` · `Stand des Anhang 2: 10.11.2003`)
- **Anzuwenden ab:** belirtilmemiş — kapakta „anzuwenden ab" satırı yok, yalnız Stand var
- **Ne zaman lazım:** „Canlı göndermeye ne zaman ve nasıl geçeriz", „Testdatei ödeme tetikler mi", „kasa dosyayı hangi aşamalarda reddeder" sorularında lazımdır.
- **Anahtar bölümler:**
  - **3.1 Prüfstufe 1** — fiziksel okunabilirlik, dosyaların **çift** gelmesi (Auftragsdatei + Nutzdatei), Kommunikationspartner kaydı
  - 3.2 Prüfstufe 2 — segment sırası, Feldart/Feldtyp/Feldlänge
  - 3.3 Prüfstufe 3 — Schlüsselausprägung (Anlage 3) + alanlar arası kombinasyon kontrolü
  - 3.3 Prüfstufe 4 — kasanın Fachverfahren'inde vertrags-/versicherungs-/leistungsrechtlich denetim (bu belgenin konusu değil)
  - 4. Ergebnis — Prüfstufe **1–3 hatasız** geçilirse test başarılı sayılır
  - **5.** Testkennzeichnung: UNB Testindikator `0` + physikalischer Dateiname `TSOL` → *„löst keine Zahlungen aus"*
  - **6. Erprobungsverfahren** — UNB Testindikator `1`; faz ancak kasa „zum Echtverfahren zugelassen" dediğinde biter
- ⚠️ Belgenin kendi numaralandırmasında **iki kez „3.3"** var (Prüfstufe 3 ve Prüfstufe 4) — orijinaldeki dizgi hatası, dönüşüm hatası değil. Atıf verirken „§ 3.3 Prüfstufe 4" diye yazmak gerekir.
- ⚠️ 2003 tarihli ve o günden beri güncellenmemiş; §5 metni „Wechsel auf die Version 04 der Nachrichtentypen SLGA/SLLA" bağlamında yazılmış, bugün SLGA/SLLA **21**. Prüfstufe mantığı ve Test/Erprobung işaretlemesi geçerli, sürüm numarası örneği değil.

### wissensbank/_archiv/Anhang_05_Anlage_1_TP5_20260401.txt
- **Ne:** § 302 Abs. 2 SGB V uyarınca „Sonstigen Leistungserbringern“ ile Hebammen ve Entbindungspflegern (§ 301a SGB V) faturalandırma usulünün form ve içeriğine ilişkin rehberlerin Technische Anlage 1 düzenlemesine ek Schnittstellenbeschreibung Digitales Rettungsprotokoll belgesidir.
- **Kapsam:** Datenübermittlung (physikalischer und logischer Dateiname), Aufbau und Struktur der Daten (EDIFACT-Struktur, Servicesegmente UNA, UNB, UNZ, UNH, UNT; Nachrichtentyp RETP ve Segmentzusammenstellung), Schlüsselverzeichnis (Fahrzeugtyp, Einsatzart, Geschlecht, Art der Erkrankung, Schwere der Verletzung, Art des Zugangs, NACA-Score).
- **Sürüm:** 1.0
- **Anzuwenden ab:** 01.04.2026
- **Ne zaman lazım:** Acil kurtarma hizmetlerinde acil durum verilerinin "Digitales Rettungsprotokoll" (RETP EDIFACT mesajı) olarak dijital ortamda iletilmesi ve faturalandırılması gerektiğinde lazımdır.
- **Anahtar bölümler:**
  - 1 Änderungshistorie
  - 2 Allgemeines
  - 3 Aufbau und Struktur der Daten
  - 3.5 Nachrichtentyp RETP
  - 4 Schlüsselverzeichnis

## §302 TP5 — Kostenträgerdatei (VERİ, spec değil)

### wissensbank/gemeinsam/kostentraeger/ — 20 dosya (Kostenträgerdatei; ab 01.12.2026 6 gültig, 3 kommend ab 01.01.2027)
- **Ne:** Kasa birliklerinin yayımladığı **gerçek Kostenträgerdatei verisi** — kurum kimlik
  kodları (IK), adresler, Datenannahmestelle bağlantıları (VKG) ve DFÜ parametreleri.
  Bir spec değil, spec'in (Anhang 03) tarif ettiği **veri dosyasının kendisi**.
  Uzantı `.txt` ama içerik düzyazı değil, ham EDIFACT (`KOTR:02:001:KV`).
- **Kapsam:** 20 resmî dosya, **her biri ayrı dosya**. 05.09 partisi (7): 22.436 satır · 1.329 KOTR
  kaydı · 1.043 tekil IK · 12.133 VKG. 01.10.2026'dan geçerli küme (6): 1.067 kayıt · 1.042 tekil IK ·
  11.411 VKG (REGISTER W-01); 18.11/03.12 Q4-Nachlieferungen (#12–#15) inkl. `AO05Q426_KE3` + `EK05Q426_KE3`; 07./08.12 Q1/2027-Vorlauf (#16 `AO05Q127_KE0`, #17 `AO05Q127_KE1`, gültig ab 01.01.2027); 23.12 #18 `AO05Q127_KE2` · #19 `BK05Q127_KE0` · #20 `IK05Q127_KE0` (gültig ab 01.01.2027). Segmentler: `IDK` (IK + kasa adı) · `VDT` (geçerlilik) ·
  `FKT` · `VKG` (hangi IK hangi DAS'a bağlı) · `NAM` · `ANS` (adres) · `ASP` · `UEM` · `DFU`.
- **Sürüm:** dosya başına ayrı — tek bir sürümü yok
- **Anzuwenden ab:** 01.04.2026 – 01.10.2026 arası, dosya başına
- **⚠️ Kodlama:** 05.09 partisi (7 dosya) UTF-8/LF kopyala-yapıştır; 30.09 partisi (4 dosya, Q4/2026)
  yayıncının orijinali **ISO-8859-1/CRLF**, byte-exact. `Grep` ASCII IK aramasında fark etmez; metin
  okurken/yüklerken `latin1` gerekir (REGISTER W-01 madde 9).
- **Ne zaman lazım:** Bir Krankenkasse'nin IK numarası, hangi Datenannahmestelle'ye §302
  dosyası gönderileceği veya kasa adresi gerektiğinde lazımdır.
- **⚠️ Okuma kuralı:** Bu dosyalar **okunmaz, sorgulanır.** Yedisi birden ~200k token.
  Aranan tek bir IK ise `Grep` ile `^IDK+<ik>` aranır; toplu iş gerekiyorsa
  `api-backend/billing/kostentraeger/parser.js` üzerinden DB'ye alınır
  (`tools/kostentraeger-annahmestellen-laden.mjs`). **Cevap zaten DB'de olabilir:**
  `kostentraeger` ve `kostentraeger_annahmestellen` (01.10.2026 Q4 yüklemesi, 11.411 satır) dolu —
  güncel sayı `db/REGISTER.md`'de (11.10.2026: burada 06.09 sayıları 1.052 / 11.409 duruyordu).
- **Hangi dosyada ne var:**

  | Dosya | Kasa birliği | Kayıt | VKG | gültig ab |
  |---|---|---|---|---|
  | `AO05Q326_KE3.txt` | AOK-Bundesverband | 187 | 764 | 27.07.2026 — ⛔ DÜŞMÜŞ (son gün 30.09.2026) |
  | `BK05Q326_KE1.txt` | Betriebskrankenkassen | 365 | 3.234 | 01.07.2026 — ⛔ DÜŞMÜŞ (son gün 30.09.2026) |
  | `IK05Q326_KE1.txt` | Innungskrankenkassen | 207 | 475 | 01.07.2026 — ⛔ DÜŞMÜŞ (son gün 30.09.2026) |
  | `BN050526_KE0.txt` | Knappschaft-Bahn-See | 37 | 6.183 | 01.05.2026 ✅ (aylık) |
  | `LK05Q226_KE0.txt` | SVLFG / Landwirtschaftliche KK | 11 | 27 | 01.04.2026 ✅ |
  | `EK05Q226_KE0.txt` | vdek / Ersatzkassen | 261 | 724 | 01.04.2026 — ⛔ DÜŞMÜŞ (son gün 30.09.2026) |
  | `EK05Q426_KE0.txt` | vdek / Ersatzkassen | 261 | 726 | ⛔ DÜŞMÜŞ — yürürlüğe girmeden KE1 ile değişti |
  | `AO05Q426_KE0.txt` | AOK-Bundesverband | 186 | 764 | 01.10.2026 (ersetzt durch `AO05Q426_KE2` / `KE3`) |
  | `AO05Q426_KE2.txt` | AOK-Bundesverband | 187 | 758 | 01.11.2026 (ersetzt durch `AO05Q426_KE3`) |
  | `AO05Q426_KE3.txt` | AOK-Bundesverband | 187 | 762 | **01.11.2026** ✅ GEÇERLİ (+4 VKG `09` `661400222` bei `108018007` AOK BW für Podologie `71` + `72`/`73`/`74`; Box-Seed `0151`) |
  | `AO05Q127_KE0.txt` | AOK-Bundesverband | 187 | 711 | 01.01.2027 (ersetzt durch `AO05Q127_KE1`) |
  | `AO05Q127_KE1.txt` | AOK-Bundesverband | 187 | 711 | 01.01.2027 (ersetzt durch `AO05Q127_KE2`) |
  | `AO05Q127_KE2.txt` | AOK-Bundesverband | 187 | 762 | **01.01.2027** ⏳ KOMMEND (kubus IT DAV `106198626` endet 31.12.2026, Nachfolger je Bundesland) |
  | `BK05Q127_KE0.txt` | Betriebskrankenkassen | 365 | 3.143 | **01.01.2027** ⏳ KOMMEND (BKK Pfalz → BKK mkk, BKK Rieker → BKK firmus) |
  | `IK05Q127_KE0.txt` | Innungskrankenkassen | 207 | 393 | **01.01.2027** ⏳ KOMMEND (IKK Brandenburg u. Berlin → IKK gesund plus; 52 IK enden 31.12.2026) |
  | `BK05Q426_KE0.txt` | Betriebskrankenkassen | 365 | 3.234 | **01.10.2026** ✅ GEÇERLİ (öncülle içerik aynı) |
  | `IK05Q426_KE0.txt` | Innungskrankenkassen | 207 | 477 | **01.10.2026** ✅ GEÇERLİ |
  | `EK05Q426_KE1.txt` | vdek / Ersatzkassen | 261 | 726 | 01.10.2026 (ersetzt durch `EK05Q426_KE2`) |
  | `EK05Q426_KE2.txt` | vdek / Ersatzkassen | 261 | 715 | 01.10.2026 (ab 01.12.2026 ersetzt durch `EK05Q426_KE3`) |
  | `EK05Q426_KE3.txt` | vdek / Ersatzkassen | 261 | 717 | **01.12.2026** ✅ GEÇERLİ (TK Code `75`/`76`, `661430035` `edi302@iqvia-hss.de`; Heilmittel unverändert) |

  `AO05Q326_KE3` · `BK05Q326_KE1` · `IK05Q326_KE1` · `EK05Q226_KE0` → son geçerli gün **30.09.2026**.
  Farklar ve sha256: REGISTER W-01 „30.09 partisi".

- **⛔ `EK05Q426_KE0.txt` 01.10.2026'ya kadar koda/DB'ye girmemeliydi** — Q2 ile IK kümesi
  aynı (261 = 261) ama içerik farklı; erken yükleme o tarihe kadar **yanlış
  Datenannahmestelle'ye yönlendirme** demektir.
  ⚠️ **Ama 06.09.2026'da tam da bu yapıldı:** `kostentraeger_annahmestellen`'de bugün
  Q4 yüklü, bugün geçerli Q2 yüklü değil. Bugünkü zarar ölçüldü ve **yok** (fark iki
  satır, ikisi de Abrechnungscode 30 altında; bizim 20/71/72 kodlarımız aynı), ama
  ~~madde açık~~ ✅ **kapandı** (20.09.2026 Q2 yüklendi, 01.10.2026 Q4 `EK05Q426_KE1` tarih güdümlü girdi —
  REGISTER W-01 madde 6, 11.10.2026 işlendi). Tarihsel gerekçe ve ölçüm: REGISTER W-01 açık madde 6.
- **Geçmiş:** 06.09.2026'ya kadar yedisi tek dosyadaydı
  (`Krankenkassen IK nummern .md`, 22.441 satır). Bölündü, ham dosya 07.09.2026'da silindi
  (bölme byte-exact doğrulandı — kanıt REGISTER W-01). **Eski satır aralığı atıfları
  geçersizdir**; artık dosya adıyla aranır.
- **Sicil kaydı:** `wissensbank/REGISTER.md` → **W-01** (Herkunft, tazelik yordamı, format kararı,
  bütünlük + bölme doğrulaması). Format spec'i: `Anhang_03_Anlage_1_TP5_V10_20260414.txt`.

## §302 TP5 — Yan belgeler, düzeltme usulü, değişiklik geçmişi

### wissensbank/gemeinsam/302-tp5/Gemeinsame_Umsetzungsempfehlungen_zum_Korrekturverfahren_Heilmittel_20250213.txt
- **Ne:** Gemeinsame Umsetzungsempfehlungen zum Korrekturverfahren im Heilmittelbereich. § 302 Abs. 2 SGB V kapsamındaki "Sonstige Leistungserbringer" ile Hebammen und Entbindungspflegern (§ 301a SGB V) maschinelle Abrechnung düzeltme süreçlerine ilişkin uygulama tavsiyelerini içerir.
- **Kapsam:** Heilmittelbereich maschinelle Abrechnung Korrekturverfahren, Verarbeitungskennzeichen (VKZ 01 Erstrechnung, VKZ 02 Nachforderung, VKZ 03 Zuzahlungsnachforderung, VKZ 04 Korrekturrechnung, VKZ 10 Wiederaufnahme Blankoverordnung), Zuzahlung, soru ve uygulama önerileri.
- **Sürüm:** belirtilmemiş
- **Anzuwenden ab:** 01.10.2025
- **Ne zaman lazım:** Heilmittelbereich faturalandırmalarında düzeltme faturaları (Korrekturrechnung), ek talepler (Nachforderung) veya Blankoverordnung tekrar açılışlarında doğru Verarbeitungskennzeichen ve DTA kurallarını uygulamak gerektiğinde.
- **Anahtar bölümler:** yok

### wissensbank/gemeinsam/302-tp5/Anhang_04c_Anlage_1_TP5_20250924_Verfahrensdokumentation-Erlaeuterungen_zum_Formular.txt
- **Ne:** Anhang 4c: Verfahrensdokumentation zur Digitalisierung und elektronischen Aufbewahrung von Belegen/Abrechnungsbelegen sowie deren Vernichtung zur Anlage 1 zu den Richtlinien nach § 302 Abs. 2 SGB V (§ 301a SGB V).
- **Kapsam:** Abrechnungsbeleg'lerin dijitalleştirilmesi (ersetzendes Scannen), TR-RESISCAN standartlarına uygun elektronik saklama, eIDAS-VO kapsamında nitelikli elektronik imza/mühür (Integritätssicherung), süreç adımları (Dokumentenvorbereitung, Scannen, Nachverarbeitung, Integritätssicherung, Übermittlung der Images), Kurzzeitarchiv ve kağıt belgelerin imhası (DIN 66399 P-4), dijital arşiv silme kuralları ve kontrol hakkı (Kontrollrecht).
- **Sürüm:** belirtilmemiş
- **Anzuwenden ab:** 24.09.2025
- **Ne zaman lazım:** Hizmet sunucularının veya fatura hizmet sağlayıcılarının fiziki fatura belgelerini dijitalleştirerek (Imageverfahren) saklaması, imha etmesi ve elektronik ortamda kasalara iletmesi süreçlerini yapılandırırken.
- **Anahtar bölümler:**
  - 1. Allgemeines/Vorbemerkungen zur Verfahrensdokumentation
  - 2. Anwendungsbereich und rechtliche Rahmenbedingungen
  - 4. Prozessschritte
  - 5. Kurzzeitarchiv und ggf. Vernichtung der Papierbelege

### wissensbank/gemeinsam/302-tp5/Anhang_04c_Anlage_1_TP5_20250924_Formular_Verfahrensbeschreibung_Image-Link-Verfahren (1).txt
- **Ne:** Formular Verfahrensbeschreibung Imageverfahren (Anlage zur Verfahrensbeschreibung).
- **Kapsam:** Şirket bilgileri (Angaben zum Unternehmen), sorumlular (Angaben zu verantwortlichen Personen: IT, QM, Datenschutz vb.), teknik/süreç ayrıntıları (Belegaufbereitung, Scannen, Dateiformat PDF/A, eIDAS-VO uyumu, Siegel-/Signaturserver, Kartenleser), elektronik ve kağıt belgelerin saklama/imha süreç beyanı.
- **Sürüm:** belirtilmemiş
- **Anzuwenden ab:** belirtilmemiş
- **Ne zaman lazım:** Imageverfahren (dijital belge/görüntü ile faturalandırma) yöntemini uygulayan işletmelerin şirket içi sorumluluklarını, tarama ve imza/mühür donanım-yazılım standartlarını yazılı olarak beyan etmesi ve belgelemesi gerektiğinde.
- **Anahtar bölümler:** yok

### wissensbank/gemeinsam/302-tp5/Anlage_4_061101.txt
- **Ne:** Anlage 4 Begleitzettel für Urbelege zu den Richtlinien der Spitzenverbände der Krankenkassen nach § 302 Abs. 2 SGB V (§ 301a SGB V).
- **Kapsam:** EDV ile fatura düzenleyen "Sonstige Leistungserbringer" ve Abrechnungsstelle'lerin DTA faturalandırması sonrası kasalara fiziksel olarak göndereceği orijinal belgeler (Urbelege: Verordnungsblätter, Kostenvoranschläge vb.) için Begleitzettel doldurma zorunluluğu ve belgede bulunması gereken zorunlu veriler.
- **Sürüm:** 2.0
- **Anzuwenden ab:** 01.12.2006
- **Ne zaman lazım:** Elektronik fatura (DTA) ile birlikte orijinal kağıt belgeleri (Urbelege) sağlık kasalarına veya ilgili kurumlara fiziksel teslim ederken refakat formu (Begleitzettel) düzenlemek gerektiğinde.
- **Anahtar bölümler:** yok

### wissensbank/gemeinsam/302-tp5/Aenderungshistorie.txt
- **Ne:** Änderungshistorie. Önceki sürümlere göre yapılan değişiklikleri ve eski sürümlerden kalan açık değişiklikleri tanımlar.
- **Kapsam:** Anlage 4 (DMP Adipositas, MDQ, PQV, AOP, MAA, MAS vb. yeni/güncellenen Verfahrenskennung'lar) ve Anlage 16 Security Schnittstelle SECON (sertifika geçerlilik süresinin 3 yıldan 1 yıla indirilmesi, DSRV tanımının kaldırılması, PCA şirket adı güncellemesi, dijital Zertifikatsanforderung vb.) değişiklik detayları.
- **Sürüm:** belirtilmemiş
- **Anzuwenden ab:** belirtilmemiş
- **Ne zaman lazım:** Faturalandırma ve veri transfer sistemlerinde Anlage 4 işlem kodları (Verfahrenskennungen) ile Anlage 16 güvenlik/sertifika (SECON) standartlarındaki en son değişiklikleri incelemek gerektiğinde.
- **Anahtar bölümler:** yok

### wissensbank/gemeinsam/302-tp5/0_Änderungen.txt
- **Ne:** Stand 29.04.2026. XML şemalarında yapılan sürüm yükseltmeleri ve teknik değişiklik listesini içerir.
- **Kapsam:** SLP_BAS (1.1.0 -> 1.2.0), TP6 / PFL Schemas (PFL_DAT, PFL_BAS, PFL_ARN, PFL_ARF, PFL_LNW, PFL_FEH_TECH, PFL_FEH_FACH) ve HKP Schemas (HKP_DAT, HKP_BAS, HKP_ARN, HKP_ARF, HKP_LNW, HKP_FEH_TECH, HKP_FEH_FACH) veri tipleri, pattern/enumeration kısıtlamaları, yeni eklenen hata kodları (Fehlercode_Stp) ve şema import değişiklikleri.
- **Sürüm:** belirtilmemiş
- **Anzuwenden ab:** belirtilmemiş
- **Ne zaman lazım:** TP6 (Pflege) ve HKP (Häusliche Krankenpflege) faturalandırma sistemlerinde kullanılan XML şemalarının, veri alanı doğrulama kurallarının ve hata kodu listelerinin teknik güncellemelerini yaparken.
- **Anahtar bölümler:** yok

### wissensbank/physiotherapie/anlage2.txt
- **Ne:** Anlage 2: Vergütungsvereinbarung zum Vertrag nach § 125 Absatz 1 SGB V für Physiotherapie (Lesefassung gültig ab 01.01.2026).
- **Kapsam:** § 125 SGB V kapsamındaki fizyoterapi hizmetleri için Vergütungsliste (fiyat ve Zuzahlung/katkı payı listesi), Leistungserbringergruppe kodları (LEGS: 2100501, 2200501 vb.), Heilmittelpositionsnummern (X0102 - X2001 vb.), uygulama ve faturalandırma şartları, Hausbesuch paşalları, yürürlük/fesih kuralları ve Hebammenhilfevertrag bağlamındaki özel pozisyonlar (21901, 21904).
- **Sürüm:** belirtilmemiş
- **Anzuwenden ab:** 01.01.2026
- **Ne zaman lazım:** 01.01.2026 tarihinden itibaren sağlanan fizyoterapi hizmetlerinin fiyatlandırmasını, hasta katkı paylarını ve ilgili pozisyon numaralarını faturalara doğru şekilde uygulamak için.
- **Anahtar bölümler:** yok

### wissensbank/gemeinsam/302-tp5/Richtlinien-Text_061120.txt
- **Ne:** Richtlinien der Spitzenverbände der Krankenkassen nach § 302 Abs. 2 SGB V über Form und Inhalt des Abrechnungsverfahrens mit „Sonstigen Leistungserbringer“ sowie mit Hebammen und Entbindungspflegern (§ 301a SGB V) vom 9. Mai 1996 in der geänderten Fassung vom 20. November 2006.
- **Kapsam:** § 302 ve § 301a SGB V kapsamındaki hizmet sunucularının tanımı (§ 1), faturanın bileşenleri (§ 2), faturalandırma usulü (§ 7), teknik ve organizasyonel veri aktarımı ve ekler (§ 8), yürürlük ve katılım şartları (§ 9).
- **Sürüm:** belirtilmemiş
- **Anzuwenden ab:** 01.06.1996
- **Ne zaman lazım:** Diğer hizmet sunucuları (Sonstige Leistungserbringer) ve ebelerin SGK (GKV) ile yürüttüğü elektronik faturalandırma sürecinin yasal çerçevesini, tarafların sorumluluklarını ve temel fatura bileşenlerini öğrenmek veya uygulamak gerektiğinde.
- **Anahtar bölümler:**
  - § 1 Definition der Beteiligten
  - § 2 Bestandteile der Abrechnung
  - § 7 Abrechnungsverfahren
  - § 8 Technische und organisatorische Form der Datenübermittlung

### wissensbank/gemeinsam/302-tp5/TP5_Infoschreiben_BAHN-BKK_wegen_Dienstleisterwechsel_zum_01.01.2026.txt
- **Ne:** Wechsel des Dienstleisters für die Abrechnungsprüfung gemäß § 301a, 302 SGB V (Infoschreiben BAHN-BKK wegen Dienstleisterwechsel zum 01.01.2026).
- **Kapsam:** BAHN-BKK bünyesinde § 301a ve § 302 SGB V fatura inceleme hizmet sağlayıcısının 01.01.2026 itibarıyla DAVASO GmbH'ye devredilmesi, yeni teslimat/posta adresleri, portal kullanımı, eski hizmet sağlayıcı (AZE) ile geçiş dönemi sorumluluk ve son teslim tarihleri ile istisna kapsamlardaki (§ 37c, § 39c SGB V) süreçler.
- **Sürüm:** belirtilmemiş
- **Anzuwenden ab:** 01.01.2026
- **Ne zaman lazım:** BAHN-BKK sigortalılarına verilen hizmetlerin 01.01.2026 sonrasındaki fatura ve fiziksel belge gönderim adreslerini belirlemek ve geçiş dönemi taleplerini yönetmek gerektiğinde.
- **Anahtar bölümler:** yok

### wissensbank/gemeinsam/302-tp5/gkv-datenaustausch.de_media_dokumente_leistungserbringer_1_sonstige_leistungserbringer_technische_anlagen_aktuell_4_Anhang_04b_Anlage_1_TP5_20220519.xsd.txt
- **Ne:** Schemaentwurf für eAkte - Schnittstelle zur Metadatenübernahme (Anhang 04b Anlage 1 TP5 XML Schema).
- **Kapsam:** eAkte veri seti (t_eAkte_Dokumentdatensatz), metadatanın iletilmesine ilişkin XSD veri yapısı ve tipleri (Dokumentklasse, Eingangskanal, Erstellungszeitpunkt, Zugriffsschutz, KassenInstitutionskennzeichen, Ordnungsbegriffe, VariableNutzdaten).
- **Sürüm:** belirtilmemiş
- **Anzuwenden ab:** belirtilmemiş
- **Ne zaman lazım:** eAkte sistemi üzerinden fatura ve belge metadatasının aktarılması için XML şema doğrulama kurallarını ve veri tiplerini sisteme entegre ederken.
- **Anahtar bölümler:** yok

### wissensbank/gemeinsam/302-tp5/2024_09_01_Empfehlungen_zur_Umsetzung_der_Beschaeftigtennummer.txt
- **Ne:** Empfehlungen des GKV-Spitzenverbandes des Verbände der Pflege- und Krankenkassen auf Bundesebene und der Verbände der Pflegedienste auf Bundesebene - Angabe der Beschäftigtennummer in den Abrechnungsunterlagen im Rahmen der Umsetzung des § 105 Abs. 1 Satz 1 Nr. 2 SGB XI und § 302 Abs. 1 Satz 2 SGB V.
- **Kapsam:** Bakım ve evde sağlık/yoğun bakım faturalarında çalışan numarası (Beschäftigtennummer - BfArM tarafından verilen) bildirim yükümlülüğü, elektronik veri setlerinde (Anlage 1 ve Anlage 3) yer alan veri alanları, yedek çalışan numarası (Ersatz-Beschäftigtennummer 999999997) kullanımı, elektronik ve kağıt bazlı hizmet belgeleri (Leistungsnachweise), 01.05.2025-31.08.2025 tarihleri arasındaki deneme süreci (Erprobungsphase).
- **Sürüm:** belirtilmemiş
- **Anzuwenden ab:** 01.09.2024
- **Ne zaman lazım:** Bakım ve sağlık hizmeti sunucularının fatura ve hizmet belgelerinde çalışan numarası (Beschäftigtennummer) veya yedek numara bildirim kurallarını uygularken.
- **Anahtar bölümler:** yok

## §125 SGB V sözleşmeleri, ücret anlaşmaları ve Podologie

### wissensbank/physiotherapie/20251201_Physiotherapie_Vertrag_125_Anlage_2_barrierefrei.txt
- **Ne:** Anlage 2: Vergütungsvereinbarung zum Vertrag nach § 125 Absatz 1 SGB V für Physiotherapie über die Versorgung mit Leistungen der Physiotherapie und deren Vergütung.
- **Kapsam:** Leistungserbringergruppen, Heilmittelpositionsnummern, Vergütungsliste (Preise und Zuzahlungen für Physiotherapie-Leistungen sowie Geburtsvorbereitung/Rückbildungsgymnastik), Abrechnung der Leistungen und Laufzeit der Vereinbarung.
- **Sürüm:** Lesefassung
- **Geçerlilik:** 01.01.2026
- **Ne zaman lazım:** Physiotherapie (fizyoterapi) hizmetlerinin ve ev ziyaretlerinin faturalandırılması ile ücret listesinin ve pozisyon numaralarının kontrol edilmesi gerektiğinde.
- **İçerdiği fiyat/pozisyon numarası var mı:** evet, X0102 (33,75 Euro), X0201 (21,63 Euro)
- **Anahtar bölümler** (26.10.2026, gkv-302; ⚠️ `-layout` sütunları kaymış, fiyat için `pdftotext -raw`):
  - Z.1-3 başlık (Lesefassung gültig ab 01.01.2026) · Z.17-35 LEGS + X-Präfix (1/2/6/8)
  - Z.299-347 X2001 · X9701 Übermittlungsgebühr · X9950/X9951 Hausbesuch (X9933→X9950, X9934→X9951 umbenannt zum 01.01.2026; Begriff soziale Einrichtung)
  - Z.356-374 X9922 HB Kurzzeit-/Verhinderungs-/Tagespflege + betreutes Wohnen · X1906 Bericht auf schriftliche Anforderung („Kreuz nicht ausreichend")
  - Z.387-435 Teil B: (1) nur verordnete Leistungen · (3) keine Zuzahlung X9701/X1906/21901/21904 · (4) HB-Pauschalen · (5) HB nicht kombinierbar, 1×/Tag, Praxissitz=Ort ausgeschlossen, Bestätigung auf VO
  - Ergänzt07.11.2026: Physio-Rahmenvertrag §125 + Anlage3a/3b lokal vorhanden, siehe W-17..W-19 und Einträge unten.
  - **09.12.2026:** PDF-Original daneben (`.pdf`, nur lokal, REGISTER **W-41**). ⚠️ Spalten dieser TXT verschoben (z. B. Z.359 `X1906` neben Hausbesuch-Preis) → Preise nur aus PDF/`pdftotext -raw`. **Gilt nur für Behandlungen bis 31.12.2026** — ab 01.01.2027 → nächster Eintrag.

### wissensbank/physiotherapie/20261125_Physiotherapie_Vertrag_125_Anlage_2.txt (+ `.raw.txt`)
- **Ne:** Anlage 2 Vergütungsvereinbarung zum Vertrag nach § 125 Abs. 1 SGB V Physiotherapie (REGISTER **W-39**). ⚠️ PDF + beide TXT nur lokal. Zeilennummern inkl. 3-zeiligem Quellenkopf (`.txt` = `-layout`).
- **Sürüm:** Lesefassung gültig ab 01.01.2027 · **Geçerlilik:** Behandlungen ab 01.01.2027 → bis dahin GELECEK.
- **İçerdiği fiyat/pozisyon numarası var mı:** evet — ausgeschriebene Nummern 1xxxx/2xxxx/6xxxx/8xxxx (kein X mehr) + 21901/21904. Preise nur deterministisch übernehmen (K-A1).
- **Ne zaman lazım:** Physio-Preisfenster 2027, Verordnungsblattgebühr ab 2027, Hausbesuch-/Bericht-Regeln 2027.
- **Anahtar bölümler:** Kopf Z.4-6 · LEGS Z.22 (ohne 2900511) · LE-Gruppen Z.32-47 · Nummernlogik 1/2/6/8 Z.50-57 · **Zuzahlung 15 €/VO + 10 %, Stichtag erstmalige Inanspruchnahme Z.62-66** · Vergütungsliste Z.69-458 · 21901/21904 Z.467-478 · Teil B Z.482: (3) zuzahlungsfrei Z.505-508 · (6) Geltung Z.535 · (7) Laufzeit/Kündigung frühestens 31.12.2027 Z.539 · (10) Hebammen-Koppelung Z.550-571.

### wissensbank/physiotherapie/20261125_Physiotherapie_Vertrag_125a_Anlage_2.txt (+ `.raw.txt`)
- **Ne:** Anlage 2 Vergütungsvereinbarung zum Vertrag nach § 125a SGB V Physiotherapie (Blanko) (REGISTER **W-40**). ⚠️ Nur lokal. Zeilennummern inkl. Quellenkopf.
- **Sürüm:** Lesefassung gültig ab 01.01.2027 (Vertrag i. d. F. 01.11.2024) · **Geçerlilik:** ab 01.01.2027 → GELECEK.
- **İçerdiği fiyat/pozisyon numarası var mı:** evet — 20522–20557, **ohne 20524** (entfällt ggü. 2026).
- **Anahtar bölümler:** Kopf Z.4-6 · LEGS 2200502 · Zuzahlung 15 €/VO Z.39-43 · Vergütungsliste Z.45-204 · Teil B Z.207 (3. zuzahlungsfrei Z.231; 7. Kopplung an § 125-Preise).

### wissensbank/physiotherapie/20261125_Physiotherapie_Vertraege_125_125a_Aenderungsvereinbarung.txt
- **Ne:** 07.12.2026 tarihli Änderungsvereinbarung; iki Anlage 2'yi (W-39, W-40) yürürlüğe koyar (REGISTER **W-57**). ⚠️ Yalnız yerel.
- **Geçerlilik:** 01.01.2027 (S. 2 Nr. 4) · **Fiyat var mı:** hayır.
- ⚠️ 23.12.2026'da yeniden üretilen yerel W-39/W-40 TXT'lerinde satırlar farklı: 15 € cümlesi § 125'te Z.50, § 125a'da Z.32. Yukarıdaki Z. numaraları 09.12. kopyasına ait.

### wissensbank/physiotherapie/20251211_Physiotherapie_Vertrag_125_Anhang_1_zur_Anlage_2_barrierefrei.txt
- **Ne:** Muster Versichertenbestätigung für 21901/21904 (REGISTER **W-42**), Pflichtbeilage laut Anlage 2 B (10). ⚠️ Nur lokal. 1 Seite.
- **İçerdiği fiyat/pozisyon numarası var mı:** nur Positionsnummern 21901/21904, keine Preise.

### wissensbank/physiotherapie/20260320_Physiotherapie_Vertrag_125_Anlage_7.txt
- **Ne:** Physio Vertrag § 125 Anlage 7 Weiterbildung, Fassung 13.04.2026 (kart W-14). ⚠️ Yalnız yerel. Satır no başlıkla birlikte.
- **Sürüm:** in Kraft 01.06.2026, verbindlich ab 01.06.2027 · yalnız KG-Gerät, KPE/MLD, MT. KG-ZNS 21.07.2021 Fassung'da kalır.
- **Ne zaman lazım:** „bu Weiterbildung hâlâ tanınıyor mu", geçiş kuralları, müfredat saatleri.
- **Anahtar bölümler:** Präambel Z.55-68 · Allgemeine Vorgaben Z.71 (AB tanıma, dijital format) · KG-Gerät Z.152 (40 UE Z.174) · KPE Z.401 (140 UE Z.449) · MT Z.730 (260 UE Z.747) · Prüfungsordnung Z.1094 · **Inkrafttreten + Übergang Z.1350** (Abs. 3 = 31.05.2031, Abs. 4-5 = eski sertifika korunur)

### wissensbank/physiotherapie/20210721_Physiotherapie_Anlage_7_Weiterbildung_bf.txt
- **Ne:** Physio Vertrag § 125 Anlage 7 Weiterbildung, Fassung 21.07.2021 (kart W-15). ⚠️ Yalnız yerel. Satır no başlıkla birlikte.
- **Sürüm:** KG-ZNS için geçerli (W-14 Präambel); MLD/MT/KG-Gerät için en geç 01.06.2027'ye kadar.
- **Ne zaman lazım:** KG-ZNS Zertifikat sorusu; eski sertifikanın dayanağı.
- **Anahtar bölümler:** İçindekiler Z.100-115 · Nr. 3 Bobath Kinder Z.1377 + Anmerkung Z.1384 · Nr. 4 Vojta Kinder Z.1457 + Anmerkung Z.1464 · Nr. 5 Bobath Z.1527 · Nr. 6 Vojta Z.1592 · Nr. 7 PNF Z.1649 · MLD 170 UE Z.253 · MT 260 UE Z.690

### wissensbank/physiotherapie/20241202_Lesefassung_Anlage_1_gueltig_ab_01.12.2024_Leistungsbeschreibung_Physio.txt
- **Ne:** Physio Vertrag § 125 Anlage 1 Leistungsbeschreibung, Lesefassung gültig ab 01.12.2024 (kart W-16). ⚠️ Yalnız yerel. Satır no başlıkla birlikte.
- **İçerdiği fiyat/pozisyon numarası var mı:** pozisyon evet (X-Präfix), fiyat yok (fiyat Anlage 2'de).
- **Ne zaman lazım:** bir pozisyonun tanımı, süresi, Zertifikat şartı.
- **Anahtar bölümler:** Grundsätze Z.35 · Regelbehandlungszeit Z.98 · Maßnahmen Z.126 · MLD Weiterbildungsnachweis Z.404 (170 Std. Z.408), X0205/01/02/04 Z.424-573 · X0306 Z.728 + Voraussetzung Z.777 · X0805 Z.963 + Voraussetzung Z.1033 · X0702 Z.1096 · X0507 KG-Gerät Z.1166 + 40 Std. Z.1250 · X0708/09 Z.1262 + 300 Std. Z.1338 · X0710/11/12 Z.1351 + 120 Std. Z.1440 · X1201 Z.1451 + 260 Std. Z.1518
- **Dikkat:** MLD saatleri W-14 ile hizalı değil, bkz. REGISTER W-A15.

### wissensbank/logopaedie/20260212_Vertrag_125_sssst_Anlage_2_Verguetungsvereinbarung.txt
- **Ne:** Anlage 2: Vergütungsvereinbarung i. d. F. vom 12.02.2026 zum Vertrag nach § 125 Absatz 1 SGB V für Stimm-, Sprech-, Sprach- und Schlucktherapie über die Versorgung mit Leistungen der Stimm-, Sprech-, Sprach- und Schlucktherapie und deren Vergütung.
- **Kapsam:** Inkrafttreten, Beendigung, Vergütung der Leistungen, Leistungserbringergruppen, Heilmittel-Positions-Nummern ve 01.07.2026 tarihinden itibaren geçerli Vergütungsliste (Erstdiagnostik, Einzel- und Gruppentherapie, Hausbesuch, Berichte).
- **Sürüm:** i. d. F. vom 12.02.2026
- **Geçerlilik:** in Kraft 01.01.2026 — gilt für Leistungen **ab 01.07.2026** (txt satır 44-45; 11.10.2026 netleştirildi)
- **Ne zaman lazım:** Stimm-, Sprech-, Sprach- und Schlucktherapie (ses, konuşma, dil ve yutma terapisi) hizmetlerinin 01.07.2026 tarihinden itibaren faturalandırılması ve ücret/pozisyon numarası kontrolü gerektiğinde.
- **İçerdiği fiyat/pozisyon numarası var mı:** evet, 33010 (120,86 Euro), 33102 (57,06 Euro)

### wissensbank/ergotherapie/20240531_Ergo_Anlage_2_Vertrag_nach_125_SGB_V_Verguetungsvereinbarung_BF.txt
- **Ne:** Anlage 2: Vergütungsvereinbarung zum Vertrag nach § 125 Absatz 1 SGB V für Ergotherapie über die Versorgung mit Leistungen der Ergotherapie und deren Vergütung.
- **Kapsam:** Vergütungsliste nach § 125 Absatz 1 SGB V (Preise, Zuzahlungen und Positionsnummern für Motorisch-funktionelle Behandlung, Sensomotorisch-perzeptive Behandlung, Hirnleistungstraining, Psychisch-funktionelle Behandlung, Schienen, Hausbesuche), Leistungserbringergruppen, Abrechnung der Leistungen und Laufzeit der Vereinbarung.
- **Sürüm:** Lesefassung Stand vom 01.06.2024
- **Geçerlilik:** 01.06.2024
- **Ne zaman lazım:** Ergotherapie (ergoterapi) hizmetlerinin, geçici atellerin ve ev ziyaretlerinin faturalandırılması ile ücret listesinin kontrol edilmesi gerektiğinde.
- **İçerdiği fiyat/pozisyon numarası var mı:** evet, X4002 (38,43 Euro), X4102 (52,77 Euro)
- **⚠️ DÜŞMÜŞ (REGISTER 07.11.2026, yayıncı „Ältere Dokumente“; halef arşivde yok → W-A16) · ESKİMİŞ (gkv-302, 26.10.2026):** üç kez değişti — Fassung 25.07.2025 (pencereler 01.08.2025 / 01.10.2025) ve **Lesefassung Stand 01.07.2026** (Schiedsstelle 1 HE 12-26) geçerli; arşivde yok, `wissensbank` girişi bekliyor. Ayrıca bu `.txt` (-layout) sütun kaymalı — tablo `-raw` ile okunmalı. Ayrıntı: `sitzungen/2026-10-26_katalog-physio-ergo-logo.md`

### wissensbank/ergotherapie/20260316_Ergotherapie_125_Absatz_1_SGB_V_Vertrag_final.txt
- **Ne:** Ergotherapie Vertrag § 125 Abs. 1 SGB V (Hauptvertrag), Lesefassung nach Ergänzungsvereinbarung 16.03.2026 (REGISTER **W-27**). ⚠️ TXT yalnız yerel. Satır no 3 satırlık Quellenkopf dahil.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır (fiyat Anlage 2'de).
- **Ne zaman lazım:** Ergo Zuzahlung, Behandlungsbeginn/-unterbrechung, Abrechnungsregeln.
- **Anahtar bölümler** (TXT 16.12.2026 yeniden üretildi, satır no yeni TXT’ye göre): § 5 Bestätigung Z.339 · § 6 Beginn Z.375 · § 7 Durchführung Z.417 (Unterbrechung T/K/F/U, 70 KT Z.434-453) · **§ 8 Zuzahlung Z.570-629** (18. Lj./Befreiung/Jahreswechsel Z.578-588 · Fälligkeit am 1. Behandlungstag + Erstattung Z.589-598) · § 16 Vergütung Z.1008 · § 18 Abrechnung Z.1094 · § 21 Inkrafttreten Z.1334
- **Zuzahlung:** kural yorumu yok, yalnız Fundstelle — zincir REGISTER **Z-21**, açık sorular **W-A16**.

### wissensbank/logopaedie/20260501_SSSST_Vertrag_nach_125_Absatz_1_SGB_V.txt
- **Ne:** SSSST (Stimm-, Sprech-, Sprach-, Schlucktherapie) Vertrag § 125 Abs. 1 SGB V, inkl. Änderungsvereinbarungen bis 02.03.2026 (REGISTER **W-28**). ⚠️ TXT yalnız yerel. Satır no Quellenkopf dahil.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır.
- **Ne zaman lazım:** Logo Zuzahlung, Altersgrenzen (7./14. Lj.) bei Bestätigung/Leistung, Abrechnungsregeln.
- **Anahtar bölümler** (TXT 16.12.2026 yeniden üretildi, satır no yeni TXT’ye göre): § 5 Bestätigung Z.452 (ab 18. Lj. Z.472) · § 6 Beginn Z.503 · § 7 Durchführung Z.529 (7/9 Monate + FKT Z.563-576) · **§ 8 Zuzahlung Z.718-762** (18. Lj. Z.724 · Verzicht/Befreiung + Jahreswechsel Z.732-735 · Erstattung Z.739) · § 16 Vergütung Z.1040 · § 18 Abrechnung Z.1107 · § 21 Inkrafttreten Z.1356
- **Dikkat:** Ergo § 8 Abs. 3'teki „gesamte Zuzahlung am Tag der ersten Behandlung fällig" + 14-KT-Erinnerung burada **yok** (W-A16).

### wissensbank/logopaedie/20260701_SSSST_Vertrag_125_Anlage_1_Leistungsbeschreibung.txt
- **Ne:** SSSST Anlage 1 Leistungsbeschreibung zum Vertrag § 125 Abs. 1 SGB V, i. d. F. 12.02.2026 und 02.03.2026, gültig ab 01.07.2026 (REGISTER **W-44**). ⚠️ TXT yalnız yerel. Satır no Quellenkopf dahil.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır (yalnız Regelbehandlungszeiten in Minuten).
- **Ne zaman lazım:** Logo-Leistungsinhalte, Zeiten Einzel/Gruppe, Diagnostik, Bericht, Beratung; GEO-Familie `leistungsbeschreibung`.
- **Anahtar bölümler:** Inhaltsverzeichnis Z.15-60; Teil 2 Einzelleistungen ab Erstdiagnostik (Regelbehandlungszeit Z.217), Zeitentabelle Einzel/Gruppe Z.355-380.

### wissensbank/gemeinsam/gesetze/SGB_5_Auszug_32_61_62.txt
- **Ne:** SGB V §§ 32, 61, 62 — deterministik Auszug aus der Gesamtausgabe gesetze-im-internet.de (REGISTER **W-29**). Depoda.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır (yalnız gesetzliche Beträge: 10 %, 10 € je Verordnung, 2 %/1 % Belastungsgrenze).
- **Anahtar bölümler:** § 32 Abs. 2 (ab vollendetem 18. Lj.) Z.27-32 · § 61 S. 3 Heilmittel 10 % + 10 € je Verordnung Z.59-61 · § 62 Abs. 1 Belastungsgrenze + Bescheinigung „für den Rest des Kalenderjahres" Z.69-72 · § 62 Abs. 3 Befreiungsbescheinigung Z.131-133

### wissensbank/gemeinsam/gesetze/SGB_5_Auszug_360.txt
- **Ne:** § 360 SGB V tam metin — elektronik Verordnung (REGISTER **W-55**). Depoda.
- **Sürüm:** Abruf 23.12.2026; sayfada Stand yok.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır.
- **Ne zaman lazım:** eVO ya da TI bağlanma tarihi sorulduğunda.
- **Anahtar bölümler:** Abs. 7 eVO Heilmittel 01.01.2027 + „im Einzelfall" istisnası Z.13 · Abs. 8 TI-Anschluss 01.10.2027 Z.14 · Abs. 9 Patientenausdruck Z.15 · Abs. 11 100 gün silme Z.17 · Abs. 15 BMG süre uzatabilir Z.25
- **Dikkat:** GeDIG tasarısı (W-53) eVO için 01.06.2029 diyor, kanun değil.

### wissensbank/gemeinsam/gesetze/BGB_Auszug_187_188.txt
- **Ne:** BGB §§ 187, 188 — Fristbeginn/-ende, Lebensalter-Berechnung (REGISTER **W-30**). Depoda.
- **Anahtar bölümler:** § 187 Abs. 2 S. 2 „Tag der Geburt … mitgerechnet" Z.11-13 · § 188 Abs. 2 Fristende Z.23-27

### wissensbank/gemeinsam/gesetze/BGBl_2026_I_228_Auszug_Art1_Nr23_44_45_Art8.txt
- **Ne:** GKV-Beitragssatzstabilisierungsgesetz v. 24.07.2026, BGBl. 2026 I Nr. 228 — deterministischer Auszug (REGISTER **W-43**). Depoda; PDF (94 S.) nur lokal.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır (nur gesetzliche Beträge: 10 % + 15 € je Verordnung; 7,50/15 € Arzneimittel; 15 €/Tag stationär).
- **Ne zaman lazım:** Verordnungsblattgebühr ab 01.01.2027 (alle vier Fachbereiche), Ops #415; Blanko-Pauschale § 125a (20524).
- **Anahtar bölümler:** Art. 1 Nr. 23 § 61 neu Z.7-26 (**S. 3 Heilmittel 10 % + 15 € je Verordnung Z.17-19**) · Art. 1 Nr. 44 § 125 Abs. 3 S. 3 Z.29-30 · Art. 1 Nr. 45 § 125a Abs. 2 Z.31-56 (Pauschalenverbot + Altfälle vor 30.07.2026 Z.51-56) · Art. 8 Inkrafttreten Z.59-70 (Abs. 2: Nr. 20-23 ab 01.01.2027)
- **Dikkat:** keine Übergangsregel für § 61 — Stichtag „erstmalige Inanspruchnahme“ nur in Physio-Anlage 2 (W-39/W-40).

### wissensbank/_archiv/20220421_Lesefassung_Anlage_3_Ernaehrungstherapie.txt
- **Ne:** Anlage 3: notwendige Angaben auf der Heilmittelverordnung und einheitliche Regelungen zur Abrechnung zum Vertrag nach § 125 Absatz 1 SGB V für Ernährungstherapie über die Versorgung mit Leistungen der Ernährungstherapie und deren Vergütung.
- **Kapsam:** Verordnungsdaten (Personalienfeld, Hausbesuch, Dringlicher Behandlungsbedarf, Behandlungseinheiten, Heilmittel, Diagnosegruppe, ICD-10 Code, Leitsymptomatik), Korrekturmöglichkeiten, Form und Zeitpunkt von Korrekturen sowie einheitliche Regelungen zur Abrechnung von Ernährungstherapie.
- **Sürüm:** Lesefassung nach der Ergänzungsvereinbarung vom 25.04.2022
- **Geçerlilik:** belirtilmemiş
- **Ne zaman lazım:** Ernährungstherapie (beslenme terapisi) reçetelerinin eksiksizliğini kontrol etme, hataları düzeltme ve faturalandırma kurallarını uygulama durumlarında.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır

### wissensbank/gemeinsam/302-tp5/GGT.txt
- **Ne:** Gemeinsame Grundsätze Technik für die elektronische Datenübermittlung gemäß § 95 SGB IV in der **vom 01.09.2026 an geltenden Fassung** (Stand 29.06.2026, 16 sayfa).
- **Kapsam:** Datenaustauschverfahren (KKS, eXTra), Parameter für den Datenaustausch (Verfahrenskennung, Verfahrensteilnehmer), Datenaustauscharten (DFÜ, E-Mail, HTTP/HTTPS, FTP/SFTP, FTAM over IP, XML-Richtlinie, Kommunikationsserver) und Sicherheitsverfahren (Verschlüsselung, Signatur, IT-Sicherheit).
- **Sürüm:** in der vom 01.09.2026 an geltenden Fassung (kapak tarihi 29.06.2026, onay 03.08.2026)
- **Geçerlilik:** 01.09.2026 — ✅ bugün yürürlükte
- **Ne zaman lazım:** Sosyal sigorta kurumları ve hizmet sunucuları arasında elektronik veri iletimi (Datenübermittlung) için teknik ve güvenlik standartlarının uygulanması gerektiğinde.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:**
  - 2.3 KKS → Anlage 1 (KKS) + **Anlage 2 (Auftragsdatei)**
  - **4.2.5.1 Nutzung von XML in den Datenaustauschverfahren** — ⚠️ **21.09.2026'da YENİ geldi.**
    XML standart format; 01.01.2027 öncesi uygulanmış verfahren'ler, *esaslı bir fachlich/teknik
    revizyon* olduğunda ve ekonomik olduğunda XML'e çevrilecek. EDIFACT'i bugün kaldırmıyor,
    ama §302 zincirinin uzun vadeli yönünü işaretliyor → `gkv-302` değerlendirmeli
  - **5.1 Verschlüsselung und Signatur** — sıra: önce imzala (kendi özel anahtarın), sonra
    **alıcının açık anahtarıyla** şifrele. Metin 01.01.2026 Fassung'undan **değişmedi**
  - 5.2 Gültigkeitsprüfung der Zertifikate → **Anlage 16 (SECON)**
  - 5.3 IT-Sicherheit — BSI TR-02102-1/-2/-4, eIDAS 910/2014 bağlayıcı
- ⚠️ **Sürüm düşümü 21.09.2026'da yakalandı.** Bir önceki Fassung (Stand 06.11.2025,
  ab 01.01.2026) `wissensbank/_archiv/GGT_Fassung_ab_01.01.2026_Stand_06.11.2025.txt`
  altında duruyor — Absetzung itirazında eski sürüme başvurulabilir diye silinmedi.
  İki Fassung arasındaki **tek esaslı fark** § 4.2.5.1'dir (yukarıda); § 5.1 aynen aynı.
- **Sicil kaydı:** `wissensbank/REGISTER.md` → **W-05**.

### wissensbank/gemeinsam/302-tp5/GGT_Anlage_02_Auftragsdatei.txt
- **Ne:** Anlage 2 zu den Gemeinsamen Grundsätzen Technik (GGT) — Auftragsdatei (Auftragssatz)
  formatının tam, byte-pozisyonlu alan tanımı.
- **Kapsam:** Auftragssatz Version 1.0 — sabit uzunluklu (348 byte, ISO 8859-1) tek satırlık
  kayıt. 1. Teil „Allgemeine Beschreibung der Krankenkassen-Kommunikation" (IDENTIFIKATOR,
  VERSION, VERFAHREN_KENNUNG, TRANSFER_NUMMER, ABSENDER_EIGNER/PHYSIKALISCH,
  EMPFÄNGER_NUTZER/PHYSIKALISCH, DATEINAME, Erstellungs-/Übertragungsdaten,
  Verschlüsselungsart/Elektronische Unterschrift), 2. Teil „Bandverarbeitung", 3. Teil
  „Spezifische Informationen für das KKS-Verfahren", 4. Teil „Verarbeitung innerhalb eines RZ",
  Dateinamen-Konventionen (§3.1).
- **Sürüm:** Auftragssatz Version 1.0 (Stand des Anhangs: 10.10.2024)
- **Anzuwenden ab:** 01.01.2025
- **Ne zaman lazım:** Nutzdatei (SLGA/SLLA) ile birlikte gönderilmesi ZORUNLU olan Auftragsdatei'nin
  (Anhang 2 zur Anlage 1 TP5, Kap. 9, §3.1 — dosyalar „paarweise" gitmeli) alan yapısını
  oluştururken/doğrularken. Kodda: `api-backend/billing/dta/auftragsdatei.js`
  (`buildAuftragsdatei()`, 17.09.2026, konsey/tutanak/2026-09-17-itsg-datenannahmestelle-test-yolu.md).
- **Anahtar bölümler:**
  - 1.1 Format der Auftragsdatei (Nutzungstyp/Feldtyp/Feldart-Legende)
  - 2.1 1. Teil „Allgemeine Beschreibung der Krankenkassen-Kommunikation" (Stellen 1–210)
  - 2.2–2.4 2.–4. Teil (Stellen 211–348)
  - 3.1 Dateinamen

### wissensbank/gemeinsam/302-tp5/GGT_Anlage_04_Verfahrenskennungen_ab_2027-01-01.txt
- **Ne:** Aşağıdaki belgenin 01.01.2027'den geçerli sürümü (Stand 25.09.2026, REGISTER **W-60**). `SOL` (§1.3, S. 8) aynı; yeni kodlar Heilmittel dışı.

### wissensbank/gemeinsam/302-tp5/Infoschreiben_IKK_gesund_plus_Heilmittel_Hebammen_ab_2027-01-01.pdf
- **Ne:** Eski IKK Brandenburg und Berlin için kâğıt belge adresi ve geçiş tarihleri (REGISTER **W-62**). ⚠️ Yalnız yerel, taranmış; özet kartta.

### wissensbank/gemeinsam/302-tp5/GGT_Anlage_04_Verfahrenskennungen.txt
- **Ne:** Anlage 4 zu den Gemeinsamen Grundsätzen Technik (GGT) — VERFAHREN_KENNUNG (Dateityp,
  Auftragssatz Stelle 20-24) alanının tüm GKV-Datenaustauschverfahren için gültige Wertelistesi.
- **Kapsam:** 58 farklı veri değişim sürecinin (Arbeitgeber, Rentenversicherung, § 294 ff./
  § 295 Abs. 1b/§ 301/§ 302 SGB V, Pflegekassen, ITSG, DMP, eGK, vb.) VERFAHREN_KENNUNG kodları.
  Bizim için kritik olan §1.3 „Datenaustausch zwischen Leistungserbringern und Krankenkassen
  nach § 294 ff. SGB V": Stelle 21–23 = `'SOL'` (Sonstige Leistungserbringer, Richtung LE → GKV).
  §1.18'de ayrıca `HEI` = „Lieferung von Heilmitteldaten nach § 302 SGB V" (KK → ITSG yönünde,
  farklı bir bağlam — bizim akışımız değil, karıştırma).
- **Sürüm:** Beschreibung des Feldes Version 1.1 (Stand: 06.11.2025)
- **Anzuwenden ab:** 01.01.2026
- **Ne zaman lazım:** Auftragsdatei'nin VERFAHREN_KENNUNG alanına (Stelle 20-24) hangi 3 harfli
  kodun yazılacağını doğrularken — Heilmittelerbringer (Praxura) için her zaman `'SOL'`.
  Kodda: `api-backend/billing/dta/auftragsdatei.js`.
- **Anahtar bölümler:**
  - 1.3 Datenaustausch zwischen Leistungserbringern und Krankenkassen nach § 294 ff. SGB V
  - 1.18 Datenaustausch der Sozialversicherung mit der ITSG (HEG/HEI — nicht unser Pfad)
  - 2 Beschreibung des Feldes ‚VERFAHREN_KENNUNG_SPEZIFIKATION'

### wissensbank/gemeinsam/302-tp5/GGT_Anlage_16_Security_Schnittstelle_SECON.txt
- **Ne:** Anlage 16 zu den Gemeinsamen Grundsätzen Technik (GGT) — **Security Schnittstelle
  (SECON)**. Sosyal sigorta veri aktarımında imzalama ve **şifrelemenin** bağlayıcı tam profili:
  algoritmalar, OID'ler, PKCS#7/CMS veri yapıları, sertifika profili ve PKI süreci. 94 sayfa.
- **Kapsam:** Krypto-Algorithmen (hash, imza RSASSA-PSS, içerik şifrelemesi AES-256-CBC,
  anahtar şifrelemesi RSAES-OAEP, RSA 4096), Datenformate (Session-Key, Interchange-Key,
  X.509v3 sertifika, PKCS#7), **Nachrichtenaustausch** (SignedData + EnvelopedData yapısı,
  alan alan profilleme, şifreli dosyanın transport formatı, TLS), **Schlüsselmanagement**
  (sertifika alanları, IK/BN adlandırma, geçerlilik süresi, ITSG/DKTIG **Schlüssellisten** ve
  LDAP dizini), PKI-Verfahrensbeschreibung (PCA/CA/RA/Teilnehmer, PKCS#10 Zertifizierungs-
  anfrage, PKCS#7 Zertifizierungsantwort, Sperrlisten), Anhang (ASN.1 + **çalışan örnekler**).
- **Sürüm:** sürüm numarası yok — kapak/altbilgi `Stand: 02.09.2025`
- **Anzuwenden ab:** 01.01.2026 (altbilgi `Gültig ab:01.01.2026`, 94 sayfanın hepsinde)
- **Ne zaman lazım:** §302 DTA dosyasının **şifrelenmesi** yazılırken — hangi algoritma, hangi
  anahtar uzunluğu, EnvelopedData'nın hangi alanı nasıl doldurulur, alıcı sertifikası nasıl
  tanımlanır, açık anahtar nereden alınır. Ayrıca sertifika geçerlilik/yenileme kuralı için.
- **Anahtar bölümler:**
  - **2.1.3** Content Encryption Algorithmus — `id-aes256-CBC`, OID `2.16.840.1.101.3.4.1.42`
  - **2.1.4** Key Encryption Algorithmus — RSAES-OAEP, OID `1.2.840.113549.1.1.7`,
    açık üs e = 65537, RSA **4096 Bit**; 2.1.4.1 OAEP parametreleri (SHA-256, MGF1)
  - 2.1.2 Signaturalgorithmus — **RSASSA-PSS** · 2.2.3 Hash = **SHA-256** · 2.3 Zufallszahlen
    (asgari 120 Bit entropi)
  - **2.2.7** Zertifikate — X.509v3, **DER** kodlama, zorunlu Extensions (KeyUsage,
    BasicConstraints, SubjectKeyIdentifier, AuthorityKeyIdentifier, CRLDistributionPoints …)
  - **3.1 / 3.2** Sıra kesin: önce `SignedData`, sonra `EnvelopedData` (SignedData objesi
    şifrelemenin girdisidir)
  - **3.2.2** EnvelopedData alan alan — `version` = 0, `originatorInfo` **entfällt**,
    `unprotectedAttrs` **entfällt**, yalnız `KeyTransRecipientInfo`, `rid` için **yalnız**
    `issuerAndSerialNumber`, `contentType` = `id-data` (`1.2.840.113549.1.7.1`)
  - **3.2.3.1** Transportformat — şifreli dosya **uzantısızdır** („keine Dateiendung"), binary
  - 3.3 TLS — opsiyonel ek katman, asgari TLS 1.2; Nutzdaten şifrelemesinin **yerine geçmez**
  - **4.4.5** Name von Zertifikatsinhabern (IK / Betriebsnummer sertifikada nerede durur)
  - **4.5** Gültigkeitszeitraum — Teilnehmer-Zertifikat **azami 1 yıl**, CA 5 yıl, PCA 7 yıl
  - **4.6.1** Schlüssellisten — `annahme-rsa4096.key` (Datenannahmestelle açık anahtarları),
    `gesamt-pkcs.key`, `sperrliste-le-rsa4096.crl`; ITSG indirmeye sunar, **iş günleri güncel**
  - 4.6.2 LDAP-Verzeichnis (ikinci dağıtım yolu)
  - 5.8 / 5.9 PKCS#10 Zertifizierungsanfrage · PKCS#7 Zertifizierungsantwort
  - **6.4.3** PKCS#7 ile şifrelenmiş örnek mesaj (çözümlenmiş ASN.1) — testte referans
- ⚠️ **Belgede sürüm numarası alanı yok.** Atıf biçimi: „Anlage 16 GGT, Stand 02.09.2025, § x.y".
- ⚠️ Altbilgi `Gültig ab: 01.01.2026` diyor; **ana belge GGT** ise 01.09.2026'dan beri yeni
  Fassung'da. Yayıncı sayfası Anlagen için ayrı tarih vermiyor — bu yüzden buradaki tarih
  belgenin **kendi** altbilgisinden alınmıştır, GGT ana belgesinden türetilmemiştir.
- **Sicil kaydı:** `wissensbank/REGISTER.md` → **W-04** (Herkunft, tazelik yordamı, zincir Z-12).

### wissensbank/podologie/20230524_Podologie_FAK_bf.txt
- **Ne:** Fragen-Antworten-Katalog Podologie.
- **Kapsam:** Podoloji uygulamalarına ilişkin sorular ve yanıtlar (Diagnosestellung, Bestätigung der Leistung, Maßnahmen, Befundpauschale, Behandlungsbeginn, Frequenzabweichung, Empfangsbestätigung, Nagelspangenbehandlung, Nr. 30 Blankoverordnung — § 125a SGB V için podolojide henüz sözleşme yok, dolayısıyla Blanko şu an faturalanamaz vb.).
- **Sürüm:** Stand: 24.05.2023
- **Geçerlilik:** belirtilmemiş
- **Ne zaman lazım:** Podoloji uygulamaları, reçete kontrolleri, Nagelspangenbehandlung ve faturalandırma süreçlerindeki pratik soruların yanıtlanması gerektiğinde.
- **İçerdiği fiyat/pozisyon numarası var mı:** evet, 78030, 78010

### wissensbank/podologie/20240725_Anlage_1a_Leistungsbeschreibung_lesefassung_b.txt
- **Ne:** Anlage 1a: Leistungsbeschreibung i. d. F. vom 17.06.2024 zum Vertrag nach § 125 Absatz 1 SGB V für Podologie i. d. F. vom 30.11.2020 über die Versorgung mit Leistungen der Podologie und deren Vergütung.
- **Kapsam:** Allgemeines zur Leistungsbeschreibung der Podologischen Therapie (Grundsätze, Befunderhebung, Vor- und Nachbereitung), Maßnahmen der Podologischen Therapie (Hornhautabtragung, Nagelbearbeitung, Podologische Komplexbehandlung, Podologische Eingangsbefundung, Podologische Befundung).
- **Sürüm:** i. d. F. vom 17.06.2024
- **Geçerlilik:** belirtilmemiş
- **Ne zaman lazım:** Podoloji terapi hizmetlerinin detaylı tanımlarını, uygulama içeriklerini, sürelerini ve ilgili pozisyon numaralarını incelemek gerektiğinde.
- **İçerdiği fiyat/pozisyon numarası var mı:** evet, 78010, 78020

### wissensbank/podologie/20240725_Anlage_1b_Leistungsbeschreibung_Lesefassung_b.txt
- **Ne:** Anlage 1b: Leistungsbeschreibung (Nagelspangenbehandlung) i. d. F. vom 17.06.2024 zum Vertrag nach § 125 Absatz 1 SGB V für Podologie i. d. F. vom 30.11.2020 über die Versorgung mit Leistungen der Podologie und deren Vergütung.
- **Kapsam:** Allgemeines zur Behandlung von eingewachsenen Nägeln (Unguis incarnatus) mittels Nagelkorrekturspangen (Grundsätze, Befunderhebung, Erstbefundung, Kontrollen, Behandlungsabschluss) ve farklı tırnak teli sistemlerinin (Ross Fraser, mehrteilige bilaterale, einteilige Kunststoff- oder Metall-Spange) uygulanması.
- **Sürüm:** i. d. F. vom 17.06.2024
- **Geçerlilik:** belirtilmemiş
- **Ne zaman lazım:** Batık tırnak (Unguis incarnatus) tedavisinde tırnak teli (Nagelkorrekturspange) uygulamalarının içeriklerini, işlem adımlarını ve sürelerini belirlemek gerektiğinde.
- **İçerdiği fiyat/pozisyon numarası var mı:** evet, X8100, X8110

### wissensbank/podologie/20250617_Podologie_Anlage_1c_Leistungsbeschreibung.txt
- **Ne:** Anlage 1c: Leistungsbeschreibung (Nagelspangenbehandlung) i. d. F. vom 01.07.2025 zum Vertrag nach § 125 Absatz 1 SGB V für Podologie i. d. F. vom 30.11.2020 über die Versorgung mit Leistungen der Podologie und deren Vergütung.
- **Kapsam:** Allgemeines zur Behandlung von eingewachsenen Nägeln (Unguis incarnatus) mittels Nagelkorrekturspangen (Grundsätze, Befunderhebung, Therapieziele, Vor-/Nachbereitung, übergreifende Leistungen), Anwendung der Spangensysteme ile Aufschlag für besonderen Aufwand.
- **Sürüm:** i. d. F. vom 01.07.2025
- **Geçerlilik:** 01.07.2025
- **Ne zaman lazım:** 01.07.2025 tarihinden itibaren batık tırnak tedavisinde tırnak teli (Nagelkorrekturspange) hizmetlerinin güncel standartlarını ve ek ücret kurallarını uygulamak gerektiğinde.
- **İçerdiği fiyat/pozisyon numarası var mı:** evet, X8100, X8620

### wissensbank/podologie/20250617_Podologie_Anlage_2.txt
- **Ne:** Anlage 2: Vergütung i. d. F. vom 01.07.2025 zum Vertrag nach § 125 Absatz 1 SGB V für Podologie i. d. F. vom 30.11.2020 über die Versorgung mit Leistungen der Podologie und deren Vergütung.
- **Kapsam:** Leistungserbringergruppen, Heilmittelpositionsnummern, Preisvereinbarungen ab 01.07.2025 und ab 01.07.2026 (für DF/NF/QF, UI1/UI2 Nagelspangenbehandlung, Befundung, Hausbesuche) ile Inkrafttreten und Laufzeit.
- **Sürüm:** i. d. F. vom 01.07.2025
- **Geçerlilik:** 01.07.2025
- **Ne zaman lazım:** Podoloji alanında 01.07.2025 ve 01.07.2026 tarihlerinden itibaren geçerli hizmet fiyatlarını, Zuzahlung tutarlarını ve pozisyon numaralarını kontrol edip faturalandırmak gerektiğinde.
- **İçerdiği fiyat/pozisyon numarası var mı:** evet, 78010 (35,16 €), 78020 (50,55 €)

### wissensbank/podologie/20250617_Podologie_Anlage_3_Lesefassung.txt
- **Ne:** Anlage 3: (notwendige Angaben auf der Heilmittelverordnung und einheitliche Regelungen zur Abrechnung „Ärzte“) i. d. F. vom 16.06.2025 zum Vertrag nach § 125 Absatz 1 SGB V für Podologie i. d. F. vom 30.11.2020 über die Versorgung mit Leistungen der Podologie und deren Vergütung.
- **Kapsam:** Ziel der Anlage, Formerfordernisse (Muster 13 / Muster 13E), Korrekturmöglichkeiten (-form und -zeitpunkt), Verordnungsdaten (Personalienfeld, Hausbesuch, Dringlicher Behandlungsbedarf, Behandlungseinheiten, Heilmittel, Frequenz, Diagnosegruppe, ICD-10 Code, Leitsymptomatik, Begründung bei UI1/UI2).
- **Sürüm:** i. d. F. vom 16.06.2025
- **Geçerlilik:** belirtilmemiş
- **Ne zaman lazım:** Podoloji reçetelerinin geçerliliğini ve eksiksizliğini denetleme, düzeltme prosedürlerini yürütme ve fatura kesintilerini (Nullretaxation) önleme durumlarında.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır

### wissensbank/podologie/20231030_Podologie_Aenderungsvereinbarung.txt (yerel; W-11)
- **Ne:** Änderungsvereinbarung vom 20.10.2023; kaynak edinimi Ops #243, 18.10.2026 tamamlandı. Tarihsel metin, güncel fiyat kaynağı değil.
- **Orijinal / kaynak:** aynı adlı PDF; resmi URL ve SHA256 REGISTER W-11. TXT `pdftotext -enc UTF-8 -layout` ile 18.10.2026 üretildi; 5 satırlık metadata içerir, PDF otoritedir.
- **Anahtar bölümler:** Artikel 1 / Anlage 1a (TXT:62), Teil 2 Nr.4.1 Eingangsbefundung (TXT:132–176); Artikel 2 / Anlage 1b (TXT:208); Artikel 3 / Anlage 2 (TXT:280–342); Artikel 4 yürürlük (TXT:346–348).
- **Sürüm:** kapak 20.10.2023 · **Anzuwenden ab:** 01.11.2023 (Artikel 4).
- **İçerdiği fiyat/pozisyon numarası var mı:** evet. Sayılar dönüştürülmedi/doğrulanmadı; bu TXT'den fiyat aktarılmaz. Güncel Anlage 1a/2 ayrıca okunur.

### wissensbank/podologie/20250617_vertrag_125_podologie_vertrag_lesefassung.txt (yerel; W-12)
- **Ne:** §125 Podologie ana sözleşmesi vom 30.11.2020, tüm değişiklikler 16.06.2025'e kadar konsolide; Z-17 eksik ana metin artık mevcut.
- **Orijinal / kaynak:** aynı adlı PDF; resmi URL ve SHA256 REGISTER W-12. TXT 18.10.2026 `pdftotext -enc UTF-8 -layout` + 5 metadata satırı; PDF otoritedir.
- **Anahtar bölümler:** §3a Nagelspange (TXT:350), §3b geçiş ve yeni kurallar (TXT:453), §7 Durchführung/Beendigung (TXT:598), §18 Abrechnung (TXT:1052), §21 Inkrafttreten/Kündigung (TXT:1324).
- **Sürüm:** kapak einschließlich Änderungen bis 16.06.2025. Temel yürürlük 01.01.2021 (§21); §3b reçete tarihi eşiği ayrıca 01.10.2025. Tek bir yeni genel yürürlük günü kapakta belirtilmemiş.
- **Ne zaman lazım:** tarihsel 2023 değişikliği ile güncel ana sözleşmeyi ayırmak; fatura/tedavi kuralını orijinal bölümle doğrulamak. 78040 girişi §3a değildir, W-11 Artikel 1'e bakılır.
### wissensbank/podologie/20250617_Podologie_Vertrag-Lesefassung.txt
- **Ne:** Vertrag nach § 125 Absatz 1 SGB V über die Versorgung mit Leistungen der Podologie und deren Vergütung — ana sözleşme metni (Lesefassung), GKV-SV ↔ VDP · ZFD · Bundesverband für Podologie. Anlagen 1a-3 bu sözleşmenin ekleridir.
- **Kapsam:** Begriffsbestimmungen · § 1 Geltungsbereich · § 3/§ 3a/§ 3b Grundsätze (Nagelspange) · § 4 Hausbesuche · § 5 Bestätigung · § 6 Beginn · § 7 Durchführung/Beendigung · **§ 8 Gesetzliche Zuzahlung** · § 11 Zulassung · § 12 Praxisanforderungen · § 14 QS · § 16 Vergütung · § 17 IK · § 18 Abrechnungsregelungen · § 19 Vertragsverstöße · § 21 Inkrafttreten.
- **Anahtar bölümler (txt satırı):** § 3a Z.335 · § 3b Z.438 · § 4 Z.477 · § 6 Z.540 · § 7 Z.575 (Abs. 7: 12 Wochen Unterbrechung Z.628-630) · **§ 8 Z.632-670 — Abs. 1 Z.634 (höchstens Kosten der *erbrachten* Therapie, § 43c nur in dieser Höhe) · Abs. 2 Z.639 (ab 18; Zeitpunkt der Leistungserbringung; VO-Gebühr erster Behandlungstag; Einzug durch Kasse nach schriftl. Aufforderung) · Abs. 3 Z.648 (Verzicht nur mit Befreiungsbescheinigung, Jahreswechsel neu prüfen) · Abs. 4 Z.653 (zu viel einbehalten → erstatten, Quittung ändern)** · Abs. 5/6 Z.663-670 · § 17 IK Z.964 · § 18 Abrechnung Z.999-1182 · § 21 Z.1250.
- **Sürüm:** i. d. F. vom 30.11.2020 einschließlich aller Änderungen bis zum 16.06.2025
- **Geçerlilik:** Vertrag seit 01.01.2021; Stand 16.06.2025 in Kraft 01.07.2025 (Änderungsvereinbarung Art. 5); unbefristet
- **Ne zaman lazım:** Zuzahlung (wann, wie viel, Erstattung, Befreiung), Behandlungsbeginn/-abbruch, Hausbesuch, Nagelspange-Grundsätze und vertragliche Abrechnungsregeln der Podologie. Sicil: REGISTER W-11.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır (Preise → Anlage 2)

### wissensbank/podologie/20250617_Podologie_Aenderungsvereinbarung.txt
- **Ne:** Änderungsvereinbarung zum Vertrag nach § 125 Abs. 1 SGB V über die Versorgung mit Leistungen der Podologie und deren Vergütung vom 30.11.2020.
- **Kapsam:** Änderungen des Vertragstextes (Rubrum, § 1, § 3, § 3a, neuer § 3b Grundsätze der Leistungserbringung bei der Nagelspangenbehandlung, § 5, § 7), Ergänzung der neuen Anlage 1c und Anlage 2, Änderung von Anlage 3 sowie Inkrafttreten.
- **Sürüm:** vom 16.06.2025
- **Geçerlilik:** 01.07.2025
- **Ne zaman lazım:** Podoloji çerçeve sözleşmesindeki değişiklikleri, yeni § 3b kurallarını ve yeni eklerin yürürlük şartlarını incelemek gerektiğinde.
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır

### wissensbank/gemeinsam/positionsnummern/Positionsnummernverzeichnis_2026_Full.csv · wissensbank/podologie/Podologie_Positionsnummern_2026_Filtered.csv
- **Ne:** GKV-SV Heilmittelpositionsnummernverzeichnis, CSV'ye çevrilmiş hâli (kaynak: `20251215_Heilmittelpositionsnummernverzeichnis_gueltig_ab_01.01.2026.xlsx`). `Full` = tüm Heilmittelbereich'ler (2023 satır), `Filtered` = yalnız Podologie (68 satır).
- **Kapsam:** 10 sütun — HPNR · Leistungstyp · Heilmittelbereich · Leistungserbringer · Grundlage · Leistungsart · Leistung · gültig ab · gültig bis · Eigentümer.
- **Prefix kuralı:** `68xxx` = Krankenhaus · `78xxx` = Podologe (ambulant, bizim scope) · `88xxx` = Kurort.
- **⚠ Verzeichnis'te olmak abrechenbar olmak DEĞİLDİR.** `Grundlage` ve `Eigentümer` sütunları BOŞ olan satırların §125-Vertrag Anlage 2'de fiyatı yoktur → SLLA'ya konursa Absetzung. Örnek: 78001–78006 (Maßnahmen-Ebene).
- **Sürüm / Stand:** gültig ab 01.01.2026, Stand 15.12.2025 · **halefi:** 2027 sürümü 01.01.2027'de beklenir, henüz indirilmedi (REGISTER §1 takvimi, Z-05)
- **Ne zaman lazım:** Bir HPNR'nin var olup olmadığını, tam Leistungsbezeichnung'unu ve geçerlilik tarihlerini doğrularken. Faturalanabilirlik için **ayrıca** `wissensbank/podologie/20250617_Podologie_Anlage_2.txt` kontrol edilir.
- **İçerdiği fiyat/pozisyon numarası var mı:** pozisyon numarası **evet** · fiyat **hayır** (fiyatlar Anlage 2'de)

## Heilmittel-Richtlinie, Diagnoseliste, ICD-10-GM

### wissensbank/gemeinsam/heilmittel-richtlinie/HeilM-RL_2026-08-20_iK-2027-01-01.txt (+ `.raw.txt`)
- **Ne:** HeilM-RL, 01.01.2027'den geçerli sürüm (REGISTER **W-58**). 2025 sürümünden tek farkı Anlage 2'deki G23.2 ve G23.3.
- **Anahtar bölümler (`.raw.txt`):** § 7 Z.359 · § 12 Z.502 · § 15 Z.629 · § 16 Z.635 · Anlage 2 (LHB) Z.1729 · G23.2/G23.3 Z.1749-1750.
- **⚠️ Okuma:** Anlage 2 yalnız `.raw.txt` ya da PDF'ten; `.txt`'te sütunlar kayık.

### wissensbank/gemeinsam/heilmittel-richtlinie/HeilM-RL_2025-05-15_iK-2025-08-05.txt
- **Ne:** Richtlinie des Gemeinsamen Bundesausschusses über die Verordnung von Heilmitteln in der vertragsärztlichen Versorgung (Heilmittel-Richtlinie/HeilM-RL). Yasal sağlık sigortası (GKV) kapsamında sözleşmeli hekimler ve yetkili psikoterapistler tarafından yasal sigortalı hastalara Heilmittel reçete edilmesini düzenleyen resmi yönetmeliktir.
- **Kapsam:** Allgemeine Grundsätze, Grundsätze der Heilmittelverordnung, Zusammenarbeit zwischen Verordnerinnen/Verordnern und Heilmittelerbringerinnen/Heilmittelerbringern, Maßnahmen der Physiotherapie, Podologischen Therapie, Stimm-, Sprech-, Sprach- und Schlucktherapie, Ergotherapie, Ernährungstherapie sowie Heilmittelkatalog (Zuordnung der Heilmittel zu Indikationen).
- **Sürüm / Stand:** Fassung vom 19. Mai 2011, zuletzt geändert am 15. Mai 2025 (veröffentlicht im Bundesanzeiger BAnz AT 04.08.2025 B3)
- **Geçerlilik (in Kraft):** 5. August 2025 (Ursprünglich in Kraft getreten am 1. Juli 2011)
- **Ne zaman lazım:** Sözleşmeli hekimler veya yetkili psikoterapistler hastalarına fizyoterapi, podoloji, ergoterapi, konuşma terapisi veya beslenme terapisi reçete ederken mevzuata uygunluk sağlamak amacıyla bu yönetmeliğe başvururlar.
- **Anahtar bölümler:**
  - § 3 Voraussetzungen der Verordnung
  - § 4 Heilmittelkatalog
  - § 7 Verordnungsfall, orientierende Behandlungsmenge, Höchstmenge je Verordnung
  - § 8 Langfristiger Heilmittelbedarf
  - § 13a Verordnung mit erweiterter Versorgungsverantwortung von Heilmittelerbringern („Blankoverordnung“)
  - Zweiter Teil: Zuordnung der Heilmittel zu Indikationen (Heilmittelkatalog)
- **Kaynak niteliği:** resmi mevzuat

### wissensbank/gemeinsam/heilmittel-richtlinie/heilmittel-diagnoseliste_Stand_2027-01-01.txt
- **Ne:** KBV Diagnoseliste, Stand 01.01.2027 (REGISTER **W-59**). ⚠️ Yalnız yerel. Yenilik: G23.2 Z.251, G23.3 Z.254; Dokumentenhistorie Z.60.

### wissensbank/gemeinsam/heilmittel-richtlinie/heilmittel-diagnoseliste.txt
- **Ne:** Kassenärztliche Bundesvereinigung (KBV) tarafından hazırlanan "Diagnoseliste Langfristiger Heilmittelbedarf / Besonderer Verordnungsbedarf / Blankoverordnung" başlıklı servis belgesidir.
- **Kapsam:** Langfristiger Heilmittelbedarf (§ 32 Abs. 1a SGB V), Besonderer Verordnungsbedarf (§ 106b Abs. 2 SGB V) ve Blankoverordnung kütük ve tanı listeleri, ICD-10 kodları, Diagnosegruppe eşleşmeleri ve özel açıklama/spezifikation hükümlerini içerir.
- **Sürüm / Stand:** Stand 1. Januar 2026
- **Geçerlilik (in Kraft):** belgede bulunamadı
- **Ne zaman lazım:** Hekimler ve psikoterapistler, reçete ettikleri Heilmittel'lerin bütçe denetiminden muaf tutulması (uzun süreli/özel ihtiyaç) veya Blankoverordnung kapsamında değerlendirilmesi durumlarını kontrol etmek istediklerinde lazım olur.
- **Anahtar bölümler:**
  - ALLGEMEINE HINWEISE
  - 1. LANGFRISTIGER HEILMITTELBEDARF UND BESONDERER VERORDNUNGSBEDARF
  - 2. BLANKOVERORDNUNG
- **Kaynak niteliği:** sektor rehberi

#### Ek Bilgi (heilmittel-diagnoseliste.txt yapısı):
- **Sütunlar ve Alan Yapısı:** Belge iki ana bölümden oluşur. 
  - Bölüm 1 (Langfristiger/Besonderer Bedarf): `DIAGNOSEGRUPPE`, `1. ICD-10`, `2. ICD-10`, `DIAGNOSE`, `PHYSIOTHERAPIE`, `ERGOTHERAPIE`, `STIMM-, SPRECH-, SPRACH-, SCHLUCKTHERAPIE`, `HINWEIS/ SPEZIFIKATION` sütunlarını içerir.
  - Bölüm 2 (Blankoverordnung): `1. ICD-10`, `2. ICD-10`, `DIAGNOSEGRUPPE`, `DIAGNOSE` sütunlarını içerir.
- **Kayıt Sayısı:** Belgede toplam kayıt sayısı sayısal olarak açıkça belirtilmemiştir; dosya 1645 satırlık metin ve tablo verisinden oluşmaktadır.
- **Diagnosegruppe Kod Formatı ve 3 Örnek Kod:** Heilmittelkatalog kapsamındaki tedavi alanlarına karşılık gelen 2-3 harfli kısaltma kodları formatındadır.
  - Örnek 3 kod: `ZN` (Zentrales Nervensystem), `EN1` (Ergotherapie / CNS), `EX` (Extremitäten / Schulter - Blankoverordnung).

### wissensbank/gemeinsam/heilmittel-richtlinie/praxiswissen-heilmittel.txt
- **Ne:** Kassenärztliche Bundesvereinigung (KBV) tarafından yayımlanan "HEILMITTEL - Alles Wichtige zur Verordnung und Beispiele aus der Praxis" isimli bilgilendirme broşürüdür.
- **Kapsam:** Heilmittel reçeteleme kuralları, Muster 13 formunun kullanımı, Blankoverordnung uygulaması, video üzerinden tedavi imkanları, Physiotherapie, Podologische Therapie, Ergotherapie, Stimm-, Sprech-, Sprach-, Schlucktherapie ve Ernährungstherapie branşlarına ait pratik vakalar ile CME online eğitim bilgilerini kapsar.
- **Sürüm / Stand:** Aktualisierte Ausgabe 2026
- **Geçerlilik (in Kraft):** belgede bulunamadı
- **Ne zaman lazım:** Sağlık çalışanları ve muayenehane personeli Heilmittel reçeteleme kurallarını, form doldurma detaylarını ve pratik vaka örneklerini öğrenmek veya hatırlamak istediklerinde kullanılır.
- **Anahtar bölümler:**
  - Wichtige Regeln und Grundlagen der Heilmittelversorgung
  - Auf einen Blick: So funktioniert die Heilmittelverordnung
  - Fokus: Blankoverordnung
  - So wird verordnet (Physiotherapie, Podologische Therapie, Ergotherapie, Stimm-, Sprech-, Sprach-, Schlucktherapie, Ernährungstherapie)
  - Service: Fortbildungen nutzen
- **Kaynak niteliği:** sektor rehberi

### wissensbank/physiotherapie/NOVENTI-Leitfaden-Blankoverordnung-Physiotherapie.txt
- **Ne:** NOVENTI Health SE tarafından hazırlanan "Rezeptabrechnung BLANKOVERORDNUNG PHYSIOTHERAPIE AUF EINEN BLICK: PRAXISLEITFADEN" başlıklı pratik rehberdir.
- **Kapsam:** Fizyoterapide Blankoverordnung uygulamasının esasları (omuz bölgesindeki 114 tanı için EX tanı grubu), 16 haftalık geçerlilik ve 28 günlük başlama süresi, Ampelsystem (trafik ışığı sistemi) ile harcama ve kesinti (Absetzung) denetimi, Muster 13 formundaki düzenlemeler, faturalandırma ve düzeltme imkanlarını kapsar.
- **Sürüm / Stand:** Stand März 2026
- **Geçerlilik (in Kraft):** 1. November 2024
- **Ne zaman lazım:** Fizyoterapistler ve faturalandırma (Abrechnung) uzmanları Blankoverordnung reçetelerini kesintisiz ve kurallara uygun biçimde faturalandırmak istediklerinde başvururlar.
- **Anahtar bölümler:**
  - Was ist die Blankoverordnung? (Anwendungsbereich und Gültigkeit)
  - Vorteile und Chancen (Sicherheit vor Absetzungen durch das Ampelsystem Blankoverordnung)
  - Umgang mit der Blankoverordnung (Wie sieht die Blankoverordnung aus?)
  - Regelungen zur Vergütung / Möglichkeiten zur Korrektur
- **Kaynak niteliği:** ticari yayın

### wissensbank/gemeinsam/icd-10-gm/icd10gm2026syst_metadaten_liesmich.txt
- **Ne:** BfArM tarafından yayımlanan "ICD-10-GM Version 2026 Systematisches Verzeichnis Metadaten TXT (CSV)" paketinin LIESMICH (beni oku) açıklama dosyasıdır.
- **Kapsam:** `icd10gm2026syst-meta.zip` paket içeriği, PDF referans sürümü uyarıları, ilişkisel veritabanı yapısı, yaş/cinsiyet denetimleri, § 295 ve § 301 kodlama kuralları ile TXT dosyalarının alan tanımları (Datensatzbeschreibung) ve SQL tablo oluşturma komutlarını içerir.
- **Sürüm / Stand:** Stand der Klassifikation: 12.09.2025 (ICD-10-GM Version 2026)
- **Geçerlilik (in Kraft):** belgede bulunamadı · BfArM: 01.01.2026'dan beri; **ICD-10-GM 2027 yayımlanmayacak** (üç yıllık döngü, 2026 sürümü *voraussichtlich bis Ende 2028*) — kaynak ve kontrol tarihleri REGISTER §1 / Z-08 (24.11.2026)
- **Bilinen hata:** Corrigenda 28.01.2026 — `kodes.txt` Feld 22/23 `j017` aslında `j018` (U10.90, U10.91, E66.05/15/25/85/95); dosya düzeltilmedi, REGISTER Z-08
- **Ne zaman lazım:** Tıbbi yazılım geliştiricileri ve veri analistleri ICD-10-GM 2026 tanı kütüklerini veritabanına aktarırken ve doğrulama mantıklarını kurarken kullanılır.
- **Anahtar bölümler:**
  - INHALT DES ZIP-FILES icd10gm2026syst-meta.zip
  - HINWEISE ZUR REFERENZFASSUNG
  - INFORMATIONEN ZU DEN METADATEN UND ZUM DATENBANKAUFBAU
  - DATENSATZBESCHREIBUNG
- **Kaynak niteliği:** veri dosyası

#### Ek Bilgi (icd10gm2026syst_metadaten_liesmich.txt paketi ve alan yapısı):
- **Paketteki Diğer Dosyalar ve İşlevleri:**
  - `downloadbedingungen-2025.pdf`: Veri indirme ve kullanım şartları dokümanı.
  - `icd10gm2026syst_kapitel.txt`: ICD-10 sistematiğinin bölüm (Kapitel) numaraları ve başlıkları (Feld 1-2).
  - `icd10gm2026syst_gruppen.txt`: Bölümler altındaki tanı grubu aralıkları ve grup başlıkları (Feld 1-4).
  - `morbl_2026.txt`: Morbidite istatistik kütük listesi (Feld 1-2).
  - `mortl1_2026.txt`, `mortl1grp_2026.txt`, `mortl2_2026.txt`, `mortl3_2026.txt`, `mortl3grp_2026.txt`, `mortl4_2026.txt`: WHO önerilerine dayalı 1-4 arası Mortalite listeleri ve grup tabloları.
  - `ZUSATZDATEIEN` klasöründeki PDF dosyaları (`icd10gm2026syst_01_...pdf` - `11_...pdf`): Ön yazılar, yorumlar, kodlama talimatı, morfoloji eki ve klinik değerlendirme ölçekleri (Barthel-Index, Erw. Barthel-Index, FRB, FIM, MMSE, Adipositas).
- **`Klassifikationsdateien/icd10gm2026syst_kodes.txt` Alan Yapısı (28 Alan):**
  - Feld 1: Klassifikationsebene (3=Dreisteller, 4=Viersteller, 5=Fünfsteller)
  - Feld 2: Ort der Schlüsselnummer im Klassifikationsbaum (T=terminale, N=nichtterminale)
  - Feld 3: Art der Vier- und Fünfsteller (X=explizit, S=per Subklassifikation)
  - Feld 4: Kapitelnummer (max. 2 Zeichen)
  - Feld 5: erster Dreisteller der Gruppe (3 Zeichen)
  - Feld 6: Schlüsselnummer ohne eventuelles Kreuz (bis zu 7 Zeichen)
  - Feld 7: Schlüsselnummer ohne Strich, Stern und Ausrufezeichen (bis zu 6 Zeichen)
  - Feld 8: Schlüsselnummer ohne Punkt, Strich, Stern und Ausrufezeichen (bis zu 5 Zeichen)
  - Feld 9: Klassentitel (zusammengesetzt, bis zu 255 Zeichen)
  - Feld 10: Titel des dreistelligen Kodes (bis zu 255 Zeichen)
  - Feld 11: Titel des vierstelligen Kodes (bis zu 255 Zeichen)
  - Feld 12: Titel des fünfstelligen Kodes (bis zu 255 Zeichen)
  - Feld 13: Verwendung der Schlüsselnummer nach Paragraph 295 (P, O, Z, V)
  - Feld 14: Verwendung der Schlüsselnummer nach Paragraph 301 (P, O, Z, V)
  - Feld 15: Bezug zur Mortalitätsliste 1
  - Feld 16: Bezug zur Mortalitätsliste 2
  - Feld 17: Bezug zur Mortalitätsliste 3
  - Feld 18: Bezug zur Mortalitätsliste 4
  - Feld 19: Bezug zur Morbiditätsliste
  - Feld 20: Geschlechtsbezug der Schlüsselnummer (9=kein, M=männlich, W=weiblich)
  - Feld 21: Art des Fehlers bei Geschlechtsbezug (9=irrelevant, K=Kann-Fehler)
  - Feld 22: untere Altersgrenze für eine Schlüsselnummer (9999, t000-t364, j001-j124)
  - Feld 23: obere Altersgrenze für eine Schlüsselnummer (9999, t000-t364, j001-j124)
  - Feld 24: Art des Fehlers bei Altersbezug (9=irrelevant, M=Muss-Fehler, K=Kann-Fehler)
  - Feld 25: Krankheit in Mitteleuropa sehr selten? (J=Ja, N=Nein)
  - Feld 26: Schlüsselnummer mit Inhalt belegt? (J=Ja, N=Nein)
  - Feld 27: IfSG-Meldung (Arzt-Meldepflicht nach Infektionsschutzgesetz: J=Ja, N=Nein)
  - Feld 28: IfSG-Labor (Laborausschlussziffer EBM 32006: J=Ja, N=Nein)

---

## Gesetzliche Unfallversicherung (DGUV) — BG / Unfallkasse, §302 DIŞI

> Üç dosyanın PDF'i de `.txt`'si de **yalnız yerel** (git dışında — REGISTER W-08…W-10, W-A13). Dosya bu makinede
> yoksa REGISTER'daki Herkunft URL'inden indirilir, `pdftotext -enc UTF-8 -layout` ile üretilir.
> BG vakası §302/DTA'dan **geçmez**; bu belgeler GKV belgeleriyle karıştırılmaz.

### gemeinsam/unfallversicherung-dguv/DGUV_Handlungsanleitung_Heilmittel_Rehaverfahren_p022302_2026-01.txt
- **Ne:** „Handlungsanleitung — Heilmittel und Rehabilitationsverfahren in der gesetzlichen Unfallversicherung" (DGUV). 54 sayfa, 2629 satır, ~37k token.
- **Kapsam:** UV'de kim Heilmittel verordnet, hangi Vordruck'la, hangi süre/Frist'le; Therapeut'un ve UV-Träger'in görevleri; ne zaman Kostenzusage/Genehmigung gerekir; tüm Verordnung ve Bericht formlarının Muster'i. **Podologie yok, Logopädie yalnız BGSW/form içinde anılıyor** (`grep -i podolog` → 0).
- **Sürüm:** Ausgabe Januar 2026 · Webcode p022302 (künye, satır 5-22).
- **Anzuwenden ab:** belirtilmemiş.
- **Ne zaman lazım:** BG reçetesi/faturası alanları (Unfalltag, Aktenzeichen, UV-Träger); „BG'de Kostenzusage ne zaman şart"; Physio/Ergo BG Verordnung süre ve Frist kuralları; F 2400 / F 2402 alan adları.
- **Anahtar bölümler** (satır no = `.txt`):
  - satır 5-22 — **künye**: Ausgabe, telif/çoğaltma kaydı
  - satır 23-175 — içindekiler · satır 176-181 — Verordnung Vordruck'ları yalnız elektronik, Landesverband'dan
  - **Teil A Physiotherapie** satır 183-331: §2 Ausstellen der Verordnung — *wer verordnet* (D-Arzt, Handchirurg § 37 Abs. 3, hinzugezogener Arzt § 12; diğerleri yalnız UV-Träger onayıyla) · F 2400 · **max. 4 Wochen** · Behandlungsbeginn **14 Tage** (dringend 7) · Gültigkeit **2 Monate** · Unterbrechung ≤ 14 Tage · **Langzeitverordnung 6 Monate → schriftliche Kostenzusage vorab** (satır 254-260) · §3 Therapeut (satır 274-286: F 2400 kabulü = Vereinbarung + vereinbarte Gebühren kabulü) · §4 UV-Träger (Bezahlung nach Rahmenvertrag) · Hinweise (Zeitintervall = **10 Min.**, Behandlungseinheit tanımı, § 7 Abs. 3/4/6/7 der Vereinbarung)
  - **Teil B Ergotherapie** satır 332-470: aynı yapı, F 2402, Zeitintervall = **15 Min.** (satır 1707)
  - **Teil C EAP/MTT** satır 471-676: **§5 Kostenzusage satır 619-630** (Einrichtung holt ein, UV-Träger 3 Arbeitstage; isolierte MTT ohne Kostenzusage) · §6 Abrechnung gemäß EAP-Gebührenverzeichnis · §7 Rechnungsbegleichung spätestens 4 Wochen
  - Teil D BGSW satır 677-899 (§6 Genehmigung 826) · Teil E ABMR 900-1070 · Teil F ITT 1071-1321 (Folgeverordnung → Kostenzusage, 1274) · **Teil G Rehasport/Funktionstraining 1322-1473 (§3 Kostenzusage 1432)**
  - **Anlage 1 — F 2400 Verordnung Physiotherapie** satır 1474-1609: başlık alanları **„Unfallversicherungsträger"**, „Name, Vorname der versicherten Person", „Vollständige Anschrift", „Beschäftigt als", **„Unfalltag und ggf. Aktenzeichen des Unfallversicherungsträgers"** (1479-1488) · kabul şartı metni „Fehlen festgelegte Voraussetzungen, besteht kein Vergütungsanspruch" (1479-1484) · dipnot 2: 8xxx = Vereinbarung, 9xxx = BG-Nebenkostentarif (1598)
  - Anlage 2 — F 2402 Ergotherapie 1610-1716 · Anlage 3 — F 2410 EAP/MTT + F 2414 1717-1835 · Anlage 4 — BGSW F 2150/2152/2156/2160/2158 1836-2229 (Bericht formlarında „Rechnungsnummer · Institutionskennzeichen (IK) · Falls kein IK – Bankverbindung (IBAN)", ör. 2165-2167) · Anlage 5 ABMR 2230-2470 · Anlage 6 F 2408 ITT 2471-2535 · Anlage 7 F 2406 Rehasport 2536-2620
- ⚠️ Form sayfalarında `-layout` sütunları iç içe geçiriyor (ör. 1515, 1624) — alan **adını** ararken yeter, form **düzenini** okurken PDF sayfasına bak. Rückseite'deki Leistungsziffer listesi türevden alınmaz.
- ⚠️ Belgenin verdiği `…/reha_leistung/verguetung/index.jsp` adresi ölü (404, 10.10.2026) — güncel adres REGISTER W-08'de.
- **Sicil kaydı:** REGISTER **W-08**, zincir **Z-19**.

### gemeinsam/unfallversicherung-dguv/DGUV_Gebuehrenverzeichnis_Physiotherapie_ab_2026-01-01.txt
- **Ne:** DGUV Leistungs- und Gebührenverzeichnis Physiotherapie, A- und B-Positionen mit UV-GOÄ-Nrn. 3 sayfa, 204 satır.
- **Kapsam:** Ziffer (8xxx / 9xxx) · Art der Behandlung · Behandlungszeit in Zeitintervallen · Preis pro Zeitintervall. Gruppen: Krankengymnastik, Massage/Wärme/Elektro u. a., Hausbesuch (8602). **Podologie yok.**
- **Sürüm:** „gültig ab 01.01.2026".
- **Anzuwenden ab:** 01.01.2026 — ilk tedavi günü ölçüt (satır 202-204); „bis zum Abschluss einer neuen Vereinbarung" (satır 199-200).
- **Ne zaman lazım:** Physio BG faturası fiyatı (bugün kodda yok — vertikal sıralama).
- **Anahtar bölümler:** satır 1-9 başlık · 10+ Gruppe 1 Krankengymnastik · 192 Hausbesuch · 195-196 A/B açıklaması · 199-204 geçerlilik kuralı.
- ⚠️ Fiyat **PDF'ten** okunur (kural 2). **Sicil:** REGISTER **W-09**.

### gemeinsam/unfallversicherung-dguv/DGUV_Gebuehrenverzeichnis_Ergotherapie_ab_2026-09-01.txt
- **Ne:** „Leistungs- und Gebührenverzeichnis für Leistungen der Ergotherapie in der gesetzlichen Unfallversicherung", Anlage zu § 8 der Vereinbarungen DGUV/SVLFG – DVE/BED. 2 sayfa, 78 satır.
- **Kapsam:** Leistungs-Nr. 11.x–12.x + UV-GOÄ-Nrn. 965x–966x · Regelzeitintervalle à 15 Min. · Preis. **Podologie yok.**
- **Sürüm:** „gültig ab 1. September 2026".
- **Anzuwenden ab:** 01.09.2026 — ilk tedavi günü ölçüt (satır 74-78).
- **Ne zaman lazım:** Ergo BG faturası fiyatı (bugün kodda yok).
- **Anahtar bölümler:** satır 1-8 başlık · 74-78 geçerlilik kuralı.
- ⛔ **Bu `.txt`'de sütunlar kaymış — Nr./Bezeichnung/Preis eşlemesi YANLIŞ okunur.** Yalnız PDF. **Sicil:** REGISTER **W-10**.

---

## KBV Blankoformularbedruckung — M3 yerel PDF417 okuyucu

### gemeinsam/heilmittel-richtlinie/KBV_ITA_VGEX_Technisches_Handbuch_BFB_V4_80_20260513.txt
- **Ne:** KBV Technisches Handbuch Blankoformularbedruckung; orijinal PDF ve deterministik TXT yalnız kaynak çalışma klasöründe yerel; bu checkout/commit içinde bulunmaz. Sicil W-07.
- **Kapsam:** PDF417 dinamik satztabellen, Muster13 alanları, TAB ayrımı, ISO 8859-15. Barcode formun yalnız bir bölümünü içerir; eksik alanlar otomatik tamamlanmaz.
- **Sürüm:** 4.80 / 13.05.2026, kapak IN KRAFT (yayıncının güncel dosyası 07.10.2026 kontrol edildi).
- **Anzuwenden ab:** belirtilmemiş; kapak IN KRAFT.
- **Ne zaman lazım:** M3.1 kaynak kontrolü, M3.3 Muster13 parser, yerel barcode testleri.
- **Anahtar bölümler:** §2.1 s.10 (barcode kısmi veri); §2.4 s.11 (TAB, boş alan korunur, son alandan sonra TAB yok); §2.10 s.12 (ISO 8859-15); §2.11.1 s.13 (standart header); §3.11.1 s.59–60 (**33 alan; Muster13 barcode sürümü 10**, genel sürüm 05 değil); §5.6.2 s.126 (karakter tablosu).
- **Yayın:** `.vercelignore` bütün wissensbank'ı dışlar; TXT yeniden dağıtım izni belirsiz; legal-de açıklığa kavuşturmadan ham PDF/TXT kopyalama, staging veya push yok (REGISTER W-07). Burada yalnız kaynak kimliği ve bölüm haritası yayımlanır.

### Öffentliche PDF-Muster für den Rezeptscanner (W-31)

- **KBV Muster 13.1/E und 13.2/E (10.2020).** Zwei getrennte, leere PDF-Seiten im Ordner `Muster13_E (10.2020)` des Musterpakets. Vorderseite der Heilmittelverordnung und Rückseite mit Empfangsbestätigung. [KBV-Musterpaket](https://update.kbv.de/ita-update/Blankoformulare/Muster.zip)
- **AOK Muster 13.** Zweiseitiger Leervordruck mit Vorder- und Rückseite. Stand laut Downloadseite 01.01.2021. [AOK-Vordruck](https://www.aok.de/gp/fileadmin/user_upload/Heilmittel/Vordrucke/Heilmittelverordnung_Muster_13.pdf)
- **KV Nordrhein Muster 16.** Dreiseitige Ausfüllhilfe, Stand Oktober 2026. Seite 1 zeigt ein fiktives Arzneimittelrezept für die Prüfung eines Fremdformulars. [KVNO-Ausfüllhilfe](https://www.kvno.de/fileadmin/shared/pdf/online/verordnungen/rezept_ausfuellhilfe.pdf)
- **Prüfzweck.** Leervordrucke und Fremdformular dienen als Negativfälle für den lokalen PDF417-Import. Synthetische Beispiele mit gültiger Nutzlast liegen unter `tools/browser-probe/fixtures/m3/`.

---

## DATEV-Format (EXTF) — Steuerberater-Export, §302 DIŞI

> Klasör **yalnız yerel** (`.gitignore` → `wissensbank/gemeinsam/datev-format/`, REGISTER W-13 / W-A14). Dosya bu makinede
> yoksa REGISTER W-13'teki `curl` satırıyla yeniden üretilir. Fatura/vergi iddiası `.txt`'ye değil ham JSON'a + sürüme dayanır.

### gemeinsam/datev-format/DATEV-Format_Formatbeschreibung_de_20261022.txt
- **Ne:** DATEV Developer Portal „DATEV-Format" tam Almanca metni (HTML gövdesi aynen). ~5900 satır, ~45k token — tamamını okuma.
- **Sürüm:** Header 700 · Buchungsstapel Formatversion 13 · Changelog son kaydı März 2025.
- **Ne zaman lazım:** DATEV EXTF export'u (Buchungsstapel, Debitoren/Kreditoren, Sachkontenbeschriftung) yazarken/doğrularken.
- **Anahtar bölümler** (satır no = `.txt`):
  - 3-36 Einstieg: Technischer Aufbau (Semikolon, CR/LF, Text in "", "" verdoppeln, Dezimalkomma) + Musterdatei (satır 20 Header, satır 21 Spaltenüberschriften)
  - 37-44 Zeichensatz (ISO-8859-1/CP1252 default; Unicode nur mit BOM; KrStaPv kein Unicode)
  - 45-82 Formatübersicht + Volumengrenze 99.999 Buchungen/Datei
  - **83-307 Header Satzaufbau — 31 alan** (Kennzeichen … Anwendungsinformation)
  - **308-1213 Buchungsstapel — 125 alan** (alan tablosu ayrıca `.tsv`)
  - 1214 Wiederkehrende Buchungen · 1856 Debitoren/Kreditoren · 3778 Zahlungsbedingungen · 4046 Sachkontenbeschriftung · 4103 Diverse Adressen
  - 5576 Import/Export (Stapelverarbeitung, KrStaPv.exe, accounting:extf-files) · 5608 Format-Kategorie/Version tablosu · 5680 Notation für Ausdrücke · 5841 Changelog
- **Kodda karşılığı:** `api-backend/lib/datev.js` (`EXTF_SPALTEN`, Formatversion 13) · test `api-backend/lib/datev.test.js`.
- ⚠️ Tablo sütun adları Musterdatei başlığından farklı yazılmış (ör. „Umsatz" ↔ „Umsatz (ohne Soll/Haben-Kz)") — 2. satır için satır 21 esas (REGISTER W-13).
- **Sicil kaydı:** REGISTER **W-13**.

### gemeinsam/datev-format/DATEV-Format_Buchungsstapel_Felder_V13_20261022.tsv
- **Ne:** Buchungsstapel V13 alan tablosu, 125 satır, sekme ayrılmış: Nr · MUSS (orijinalde kalın = Pflicht: #1, #2, #7, #8, #10) · Überschrift · Ausdruck (regex) · Beschreibung. Deterministik parser, türev.
- **Sicil kaydı:** REGISTER **W-13**.

### gemeinsam/datev-format/Musterdaten_EXTF_Buchungsstapel.csv
- **Ne:** DATEV'in resmî örnek dosyası (Musterdaten zip'inden). 56 satır: Header + başlık + 54 Buchung, her satır 125 alan, CRLF, BOM'suz UTF-8.
- **Sicil kaydı:** REGISTER **W-13**.

## Depo dışı belgeler — ⛔ dağıtım kısıtlı, yalnız harita

> Bu bölümdeki belgeler **depoda yoktur ve girmez** (public depo, yayıncının dağıtım kısıtı).
> Dosya Drive'da durur; burada yalnız *içinde nerede ne var* haritası tutulur ki belge her
> seferinde baştan taranmasın. Okumak gerekirse `pdftotext -enc UTF-8 -layout` **depo dışına**
> (scratch/temp) çıkarılır, iş bitince silinir. Sayfa numaraları **PDF sayfasıdır** (basılı no değil).

### Microsoft C5 Report — „Azure + Dynamics 365 + Online Services – Public & Government C5 Report (04-01-2025 to 3-31-2026).pdf"
- **Nerede:** Drive `I:\My Drive\Ops Praxura gitnogo\` (28.09.2026'da henüz Kemal'in masaüstünde,
  taşıma bekliyor — REGISTER W-A12). 208 sayfa, ~1,9 MB. Metin çıkarımı ~11.500 satır.
- **Ne:** Microsoft Corporation – Azure Including Dynamics 365 (Azure & Azure Government) için
  BSI **C5:2020** denetim raporu; denetçi **Deloitte & Touche LLP**, rapor tarihi 07.07.2026.
- **Kapsam:** Azure + Dynamics 365 + Microsoft datacenter'ları; servis bazında kapsam tablosu
  (Azure / Azure Government sütunları + H1/H2 dönem sütunları), C5 kriteri başına kontrol ve
  test sonucu, Microsoft yönetiminin istisnalara cevabı.
- **Sürüm:** inceleme dönemi **01.04.2025 – 31.03.2026** (kapak). Sürüm numarası yok.
- **Anzuwenden ab:** — (testat belgesi). Sonraki dönem ~Temmuz 2027.
- **Ne zaman lazım:** bir bulut AI/hosting sağlayıcısının §393 SGB V C5 **Typ-2** kanıtı
  sorulduğunda — hangi servis kapsamda, hangi dönem, istisna var mı.
- **Anahtar bölümler:**
  - s.1 — **dağıtım kısıtı** paragrafı (kapağın üstü)
  - s.3 — içindekiler (Section 1–5, basılı sayfa noları)
  - s.4–6 — Executive Summary: kapsam, dönem, **datacenter listesi** (EMEA: Germany West Central,
    Germany North, Sweden Central, Sweden South … — s.5)
  - s.8–11 — **Section 1** Deloitte görüşü: şartsız, „suitability of the design and operating
    effectiveness … throughout the period" (= Typ 2) · CUEC notu s.9 · rapor tarihi s.11
  - s.12–13 — Section 2 Management's Assertion
  - s.14– — **Section 3**; kapsam tablosu s.16–24: s.16 dipnot 5 (H1/H2 tanımı) · s.17 dipnot 6/7
    (servis bazında kısaltılmış dönemler) · **s.19 „AI + Machine Learning"**: Azure OpenAI Service
    (dipnot 6 → yalnız 01.04.–31.12.2025), Microsoft Foundry + alt servisleri
  - s.45 — servis açıklamaları: Azure OpenAI Service · **Microsoft Foundry kapsam cümlesi**
    („Foundry Models is limited to Azure Direct Models; third-party model providers … excluded")
  - s.~89–198 — **Section 4** C5 kriteri × kontrol × test sonucu. Grep: `Exception Noted:` /
    `Exceptions Noted:` → 20 kriter (s.100–161)
  - s.199+ — Section 5 Other Information · **s.200–201 „Management's Response to Exceptions
    Noted"**: DS-1, SDL-1, PE-4, VM-6, BC-8, SOC2-1, SDL-2 (7 kontrol-seviyesi istisna)
- ⚠️ Rapor **servis↔bölge eşlemesi vermiyor** — datacenter listesinde bir bölgenin olması, o
  servisin orada denetlendiği anlamına gelmez.
- **Sicil kaydı:** `wissensbank/REGISTER.md` → **W-06** (Herkunft, dağıtım şartları, zincir Z-15).

### gematik „Elektronische Verordnung von Heilmitteln" (gemF_VO_Heilmittel_V1.0.0_CC, 17.07.2026)
- **Nerede:** depoda yok (telif); https://gemspec.gematik.de/prereleases/Draft_VO_Heilmittel_26_1/gemF_VO_Heilmittel_V1.0.0_CC/ — REGISTER **W-50**.
- **Ne:** eVO Heilmittel Fachkonzept, taslak. Teknik spesifikasyon ve FHIR profili içermez.
- **Ne zaman lazım:** eVO akışı, durum adları, süreler, veri setleri tasarlanırken (yalnız yön olarak).
- **Anahtar bölümler:** 2.2 Rechtsgrundlagen · 3.3 Heilmittelerbringende ihtiyaçları · 5.2.2-5.2.4 Einlösewege (eGK/G-ID + PoPP, FdV, Patientenausdruck) · **5.2.7 Fristen, Tabelle 6** (GKV ve **DGUV ayrı**, Ergo için ek not) · 5.3 Korrektur · 5.4.2 Leistungsdatensatz · 5.4.3 Abrechnungsdatensatz · 5.6.4 Quittung · 5.7 Abrechnung · 6 Statusmodell · 7 Löschregeln · 8 Handlungsbedarf für den Gesetzgeber (rein privat praxis bugün SMC-B alamaz)

### GeDIG-Entwurf — BT-Drs. 21/8279 (30.09.2026)
- **Nerede:** depoda yok; https://dserver.bundestag.de/btd/21/082/2108279.pdf — REGISTER **W-53**. ⚠️ Kanun değil.
- **Anahtar bölümler:** Art. 1 Nr. 22 (§ 291b Abs. 5a) · Nr. 42 (§ 332a) · **Nr. 76 (§ 360 Abs. 7/8, S. 49-50)** · Nr. 97 (§§ 386a-386c) · Art. 16 Inkrafttreten. Kabinettsfassung'da madde numaraları aynı, sayfa numaraları farklı.

### gematik — diğer TI kaynakları (yalnız adres)
- Primärsystemhersteller sayfası **W-51** · Best_Konf-PS-TI V1.3.0 **W-52** (Kap. 1: gönüllü yöntem) · OneRoadmap Q4/2026 **W-54** (eRp 29.1; tarihler XLSX'te) · Zulassung listesi **W-56**. Adresler REGISTER'da.

## Physio-Vertragsquellen ergänzt 07.11.2026

### wissensbank/physiotherapie/20220331_Vertrag__Lesefassung_Stand_04.04.2022_telemedizinische_Leistungen_Physiotherapie.txt
- **Ne:** Physiotherapie §125 Hauptvertrag (REGISTER W-17). Original-PDF und TXT ausschließlich lokal.
- **Sürüm:** Lesefassung nach Ergänzungsvereinbarung 04.04.2022 · **Anzuwenden ab:** Inkrafttreten im Vertrag; aktuelle Lesefassung laut Herausgeber am 07.11.2026, erneut bestätigt 02.12.2026.
- **Anahtar bölümler (TXT neu erzeugt 02.12.2026, Zeilen inkl. 3-zeiligem Kopf):** Inhaltsverzeichnis Z.~40–70 · §8 Gesetzliche Zuzahlung Z.645–725 (PDF S.16–18) — Abs.2 Zuzahlungspflicht/Befreiung §62 SGB V/Status auf Verordnung bindend Z.652–658 · Abs.3 Befreiungsstatus beim Jahreswechsel Z.660–665 · Abs.4 Höhe 10 %, Fälligkeit, Schlüssel 2 Z.667–693. Andere §§ per `grep -n "^§ "` suchen (alte Zeilenangaben §6 Z.515/§7 Z.544 ungültig).
- **Okuma:** TXT zuerst; jede fachliche Aussage gegen Original/PDF-Seite/Version absichern. Zahlen deterministisch, nicht durch KI transkribieren.

### wissensbank/physiotherapie/20241202_Lesefassung_Anlage_3a_gueltig_ab_01.12.2024_Physiotherapie.txt
- **Ne:** Physiotherapie §125 Anlage 3a Ärzte (REGISTER W-18). Original-PDF und TXT ausschließlich lokal.
- **Sürüm:** Lesefassung gültig ab 01.12.2024 · **Anzuwenden ab:** 01.12.2024.
- **Anahtar bölümler:** Entlassmanagement Z.59–73; Zuzahlungsstatus und Jahreswechsel Z.355–374; weitere Verordnungsangaben über Feldüberschriften suchen.
- **Okuma:** TXT zuerst; jede fachliche Aussage gegen Original/PDF-Seite/Version absichern. Zahlen deterministisch, nicht durch KI transkribieren.

### wissensbank/physiotherapie/20220324_Physiotherapie_Aenderung_Anlage_3b-Lesefassung_notwendige_Angaben_Zahnaerzte.txt
- **Ne:** Physiotherapie §125 Anlage 3b Zahnärzte (REGISTER W-19). Original-PDF und TXT ausschließlich lokal.
- **Sürüm:** Lesefassung Stand 04.04.2022 · **Anzuwenden ab:** Inkrafttreten im Original prüfen; aktuelle Lesefassung laut Herausgeber.
- **Anahtar bölümler:** Zahnärztliche Verordnungsangaben; eigene Verfahrensprüfung erforderlich.
- **Okuma:** TXT zuerst; jede fachliche Aussage gegen Original/PDF-Seite/Version absichern. Zahlen deterministisch, nicht durch KI transkribieren.

### wissensbank/physiotherapie/20240830_Vertrag_nach__125a_SGB_V_Physiotherapie.txt
- **Ne:** Physiotherapie §125a Hauptvertrag Blankoverordnung (REGISTER W-20). Original-PDF und TXT ausschließlich lokal.
- **Sürüm:** i.d.F. 01.11.2024 · **Anzuwenden ab:** 01.11.2024.
- **Anahtar bölümler:** §2 Gültigkeit/Unterbrechung/Wiederaufnahme/ZHE05 Z.118–159; §3 Zuzahlung Z.173–183.
- **Okuma:** TXT zuerst; jede fachliche Aussage gegen Original/PDF-Seite/Version absichern. Zahlen deterministisch, nicht durch KI transkribieren.

### wissensbank/physiotherapie/20240830_Anlage_1_Vertrag_nach__125a_SGB_V_Physiotherapie.txt
- **Ne:** Physiotherapie §125a Anlage 1 Schulter (REGISTER W-21). Original-PDF und TXT ausschließlich lokal.
- **Sürüm:** i.d.F. 01.11.2024 · **Anzuwenden ab:** 01.11.2024.
- **Anahtar bölümler:** Indikationsspezifische Regeln, Ampelsystem; Diagnosecodes aus Anhang1.
- **Okuma:** TXT zuerst; jede fachliche Aussage gegen Original/PDF-Seite/Version absichern. Zahlen deterministisch, nicht durch KI transkribieren.

### wissensbank/physiotherapie/20251128_Physiotherapie_Vertrag_125a_Anhang_1_zur_Anlage_1_barrierearm.txt
- **Ne:** Physiotherapie §125a Anhang 1 zur Anlage 1 (REGISTER W-22). Original-PDF und TXT ausschließlich lokal.
- **Sürüm:** gültig ab 01.01.2026 · **Anzuwenden ab:** 01.01.2026.
- **Anahtar bölümler:** ICD-Liste Schulter; ausschließlich deterministisch auswerten.
- **Okuma:** TXT zuerst; jede fachliche Aussage gegen Original/PDF-Seite/Version absichern. Zahlen deterministisch, nicht durch KI transkribieren.

### wissensbank/physiotherapie/20251211_Physiotherapie_Vertrag_125a_Anlage_2_barrierefrei.txt
- **Ne:** Physiotherapie §125a Anlage 2 Vergütung (REGISTER W-23). Original-PDF und TXT ausschließlich lokal.
- **Sürüm:** Lesefassung gültig ab 01.01.2026 · **Anzuwenden ab:** 01.01.2026 · **gilt bis 31.12.2026**, Nachfolger `20261125_Physiotherapie_Vertrag_125a_Anlage_2` (W-40).
- **Anahtar bölümler:** LEGS Z.33–36; Preise Z.40ff; Abrechnungsbedingungen TeilB; keine JS/DB-Übernahme erfolgt.
- **Okuma:** TXT zuerst; jede fachliche Aussage gegen Original/PDF-Seite/Version absichern. Zahlen deterministisch, nicht durch KI transkribieren.

### wissensbank/physiotherapie/20240830_Anlage3a_Vertrag_nach__125a_SGB_V_Physiotherapie.txt
- **Ne:** Physiotherapie §125a Anlage 3a Ärzte (REGISTER W-24). Original-PDF und TXT ausschließlich lokal.
- **Sürüm:** i.d.F. 01.11.2024 · **Anzuwenden ab:** 01.11.2024.
- **Anahtar bölümler:** Notwendige Verordnungsangaben und Abrechnungsregeln; Zuzahlungsstatus Z.142ff.
- **Okuma:** TXT zuerst; jede fachliche Aussage gegen Original/PDF-Seite/Version absichern. Zahlen deterministisch, nicht durch KI transkribieren.

### wissensbank/physiotherapie/20240830_Anhang_A_Vertrag_nach__125a_SGB_V_Physiotherapie.txt
- **Ne:** Physiotherapie §125a Anhang A Wiederaufnahme (REGISTER W-25). Original-PDF und TXT ausschließlich lokal.
- **Sürüm:** belirtilmemiş; Formular nennt16-Wochen-Gültigkeit · **Anzuwenden ab:** zum Vertrag01.11.2024 veröffentlicht; kein eigener Termin angegeben.
- **Anahtar bölümler:** Wiederaufnahme-Bestätigung bei Rezidiv Z.24–34.
- **Okuma:** TXT zuerst; jede fachliche Aussage gegen Original/PDF-Seite/Version absichern. Zahlen deterministisch, nicht durch KI transkribieren.

### wissensbank/gemeinsam/302-tp5/Anlage_1_20230102_Pruefziffernberechnung-KVNR.txt
- **Ne:** Prüfziffernberechnung KVNR §290, Anlage1 (W-26).
- **Sürüm:** Stand02.Januar2023; eigener Gültigkeitsbeginn belirtilmemiş.
- **Anahtar bölümler:** einzige Originalseite; unveränderlicher Teil links, Buchstabe als zweistellige Alphabetposition, alternierende Faktoren1/2, Quersummen und Modulo10; veränderliche Familien-/Kassenteile separat.
- **Okuma:** lokale TXT-Ableitung samt Quellenkopf; Regeln/Beispiele stets gegen Original prüfen.

### wissensbank/ergotherapie/20260629_Vertrag_125_Ergotherapie_Anlage_2.txt
- **Ne:** Ergo §125 Abs.1 Anlage 2 Vergütungsvereinbarung (REGISTER **W-32**). ⚠️ TXT yalnız yerel. Satır no 3 satırlık Quellenkopf dahil.
- **Sürüm:** Lesefassung Stand 01.07.2026 (Schiedsstelle 1 HE 12-26)
- **Geçerlilik:** 01.07.2026, açık uçlu
- **İçerdiği fiyat/pozisyon numarası var mı:** evet (X4xxx Positionen, Preis + Zuzahlung) — YZ ile çevrilmez, ikinci kaynak Preisstammdatei
- **Anahtar bölümler:** Teil A Vergütungsliste ab Z.40 · Teil B Abrechnung/Laufzeit (Abs. 8 Z.506, Abs. 9 Z.510). **Ersetzt** 20240531_Ergo_Anlage_2 (DÜŞMÜŞ).

### wissensbank/ergotherapie/20260316_Ergotherapie_125_Absatz_1_SGB_V_Anlage_1_final.txt
- **Ne:** Ergo §125 Abs.1 Anlage 1 Leistungsbeschreibung (REGISTER **W-33**). ⚠️ TXT yalnız yerel. Satır no 3 satırlık Quellenkopf dahil.
- **Sürüm:** Lesefassung nach Ergänzungsvereinbarung 16.03.2026
- **Geçerlilik:** wie W-27 (Herausgeber: ab 01.04.2026)
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** Leistungsbeschreibung je Position — mit `grep -n "X4"` ansteuern; 1339 Z. (TXT 23.12.2026), nie komplett lesen.

### wissensbank/ergotherapie/20240215_Ergo_Vertrag_nach_125a_SGB_V_bf.txt
- **Ne:** Ergo Vertrag § 125a SGB V (Blankoverordnung) (REGISTER **W-34**). ⚠️ TXT yalnız yerel. Satır no 3 satırlık Quellenkopf dahil.
- **Sürüm:** i.d.F. 01.04.2024
- **Geçerlilik:** 01.04.2024, açık uçlu (§ 12)
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** § 1 Geltungsbereich Z.146 · § 2 Besonderheiten Z.190 · § 3 Zuzahlung Z.288 · § 4 Richtwerte Z.305 · § 9 Abrechnung Z.364 · § 12 Inkrafttreten Z.403

### wissensbank/ergotherapie/20240215_Ergo_125a_Anlage_1_Indikationsspezifische_Anlage_bf.txt
- **Ne:** Ergo §125a Anlage 1 (SB1, PS3, PS4) (REGISTER **W-35**). ⚠️ TXT yalnız yerel. Satır no 3 satırlık Quellenkopf dahil.
- **Sürüm:** i.d.F. 01.04.2024
- **Geçerlilik:** 01.04.2024, açık uçlu
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** Zeitintervalle à 15 min Z.172-176 · Ampelphasen grün/gelb/rot Z.201-235, Mengen je Diagnosegruppe Z.250-264

### wissensbank/ergotherapie/20260629_Vertrag_125a_Ergotherapie_Anlage_2.txt
- **Ne:** Ergo §125a Anlage 2 Vergütungsvereinbarung (REGISTER **W-36**). ⚠️ TXT yalnız yerel. Satır no 3 satırlık Quellenkopf dahil.
- **Sürüm:** i.d.F. 01.07.2026 (LEGS 2600502)
- **Geçerlilik:** 01.07.2026, açık uçlu; einige Positionen abrechenbar frühestens 01.08.2026 (Z.456)
- **İçerdiği fiyat/pozisyon numarası var mı:** evet (54xxx: Analyse 54003, Pauschale 54503, ZI-Positionen) — YZ ile çevrilmez
- **Anahtar bölümler:** A. Vergütungsliste ab Z.36 (54503 Z.84 — ⚠️ W-A23) · B. Abrechnung/Laufzeit ab Z.361 (Abs. 9 Z.468)

### wissensbank/ergotherapie/20240215_Ergo_125a_Anlage_3_bf.txt
- **Ne:** Ergo §125a Anlage 3 Pflichtangaben Blanko-Verordnung + Abrechnung (REGISTER **W-37**). ⚠️ TXT yalnız yerel. Satır no 3 satırlık Quellenkopf dahil.
- **Sürüm:** i.d.F. 01.04.2024
- **Geçerlilik:** 01.04.2024, açık uçlu
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** Pkt. 1 Formerfordernis Z.42 (Wort „BLANKOVERORDNUNG“ Z.58-126) · Pkt. 2 Verordnungsdaten Z.139

### wissensbank/ergotherapie/20250725_FAK_Vertrag_125a_Ergotherapie_bf.txt
- **Ne:** Ergo §125a FAK (Auslegungshilfe, nicht normativ) (REGISTER **W-38**). ⚠️ TXT yalnız yerel. Satır no 3 satırlık Quellenkopf dahil.
- **Sürüm:** Stand 29.07.2025
- **Geçerlilik:** belirtilmemiş
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** Tabelle Nr.1-… Thema/Inhalt/Frage/Antwort, 65 Z.

### wissensbank/ergotherapie/20260316_Ergotherapie_125_Absatz_1_SGB_V_Anlage_3_final.txt
- **Ne:** Ergo §125 Anlage 3 Pflichtangaben Verordnung + Abrechnung (**W-70**). ⚠️ TXT yalnız yerel.
- **Sürüm:** Lesefassung 16.03.2026
- **Geçerlilik:** ab 01.04.2026 (Herausgeber)
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** Pkt. 2 Vordrucke Z.63 · 3 Bedruckung Z.77 · 4 Korrekturen Z.99 · 5 Verordnungsdaten Z.201, Felder: a Personalien Z.312 · c Hausbesuch Z.440 · e Dringlich Z.514 · f Einheiten Z.564 · g Heilmittel Z.651 · i Frequenz Z.765 · j Diagnosegruppe Z.819 · k ICD Z.856 · l Leitsymptomatik Z.878 · n Arztstempel Z.941 · o Bestätigung Z.963 · p Rechnungsdaten Z.1003 · q Abbruch Z.1040

### wissensbank/ergotherapie/20260316_Ergotherapie_125_Absatz_1_SGB_V_Anlage_4_final.txt
- **Ne:** Ergo §125 Anlage 4 Fortbildung (**W-71**). ⚠️ TXT yalnız yerel.
- **Sürüm:** Lesefassung 16.03.2026
- **Geçerlilik:** wie W-70
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** Umfang/Punkte Z.46 · Betrachtungszeitraum Z.70 · Inhalte Z.100 · Nachweis Z.228

### wissensbank/ergotherapie/20260316_Ergotherapie_125_Absatz_1_SGB_V_Anlage_5_final.txt
- **Ne:** Ergo §125 Anlage 5 Zulassungsvoraussetzungen (**W-72**). ⚠️ TXT yalnız yerel.
- **Sürüm:** Lesefassung 16.03.2026
- **Geçerlilik:** wie W-70
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** Qualifikation Z.28 · Räume Z.43 · Pflichtausstattung Z.70 · Hausbesuch Z.111

### wissensbank/ergotherapie/20241210_Ergo_Anlage_7_Technische_Voraussetzungen_Telemedizin_bf.txt
- **Ne:** Ergo §125 Anlage 7 Telemedizin-Technik (**W-74**). ⚠️ TXT yalnız yerel.
- **Sürüm:** —
- **Geçerlilik:** ab 01.01.2025
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** § 3 Leistungserbringer Z.57 · § 5 Videodienst Z.80 · § 7 Inkrafttreten Z.146

### wissensbank/ergotherapie/20260316_Ergotherapie_125_Absatz_1_SGB_V_FAK_final.txt
- **Ne:** Ergo §125 FAK, nicht normativ (**W-76**). ⚠️ TXT yalnız yerel.
- **Sürüm:** Stand 16.03.2026
- **Geçerlilik:** belirtilmemiş
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** Nr. 3-7 Abrechnung ab Z.47 · 14-18 Unterbrechung/Ausfall ab Z.136 · 25 Schiene Z.273 · 33-34 Zuzahlung ab Z.381

### wissensbank/gemeinsam/heilmittel-richtlinie/HeilM-RL_2026-08-20_iK-2027-01-01.txt
- **Ne:** HeilM-RL inkl. Heilmittelkatalog (**W-58**). ⛔ Erst ab 01.01.2027 anwenden.
- **Sürüm:** Fassung 20.08.2026
- **Geçerlilik:** 01.01.2027, açık uçlu
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır (Diagnosegruppen, Höchstmengen)
- **Anahtar bölümler:** § 7 Z.476 · § 8 LHB ab Z.550 · § 12 Z.651 · § 13 Z.725 · § 15 Z.809 · § 16 Z.817 · Ergo §§ 35-39 Z.1686-1830 · Anlage 2 LHB-Liste Z.2127 · Anlage 3 Änderungen Z.2592 · Katalog Ergo: EN1 Z.4095, EN2 Z.4137, EN3 Z.4174, PS1-PS4 Z.4210-4325

### wissensbank/gemeinsam/heilmittel-richtlinie/heilmittel-diagnoseliste_Stand_2027-01-01.txt
- **Ne:** KBV LHB/BVB/Blanko-Liste (**W-59**). ⛔ Erst ab 01.01.2027. ⚠️ TXT yalnız yerel.
- **Sürüm:** Stand 01.01.2027
- **Geçerlilik:** 01.01.2027
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır (ICD)
- **Anahtar bölümler:** Dokumentenhistorie Z.46-77 · LHB/BVB ab Z.186 (G23.2/G23.3 Z.278-280) · Blanko ab Z.1372

### wissensbank/gemeinsam/heilmittel-richtlinie/BMV-Ae_Anlage_2_Vordruck-Erlaeuterungen_Stand_2026-01.txt
- **Ne:** Ausfüllhinweise aller Vordrucke, hier Muster 13 (**W-80**). ⚠️ TXT yalnız yerel.
- **Sürüm:** Stand Januar 2026
- **Geçerlilik:** aktuell 23.12.2026
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** **Muster 13 Z.2015-2230**; Rest nicht lesen (5246 Z.)

### wissensbank/gemeinsam/gesetze/SGB_5_Auszug_Heilmittel_124-125b_302_303_TI_340-380.txt
- **Ne:** SGB V Heilmittel- und TI-Paragraphen (**W-82**), amtliches Werk, git-fähig.
- **Sürüm:** builddate 21.12.2026
- **Geçerlilik:** geltende Fassung
- **İçerdiği fiyat/pozisyon numarası var mı:** hayır
- **Anahtar bölümler:** § 124 Z.15 · § 125 Z.58 · § 125a Z.152 (Pauschalen-Verbot Z.184) · § 302 Z.231 · § 303 Z.303 · § 340 eHBA/SMC-B Z.329 · § 352 Z.390 · § 360 Z.495 (Abs. 7 eVO Z.555, Abs. 8 TI Z.571) · § 361a Z.708 · § 380 Z.793

### wissensbank/gemeinsam/preisstammdatei/HMP_Stand_2027-01-01.xml
- **Ne:** GKV-Preisstammdatei (**W-81**), Zweitquelle. ⚠️ XML yalnız yerel.
- **Sürüm:** Stand 01.01.2027
- **Geçerlilik:** 01.01.2027
- **İçerdiği fiyat/pozisyon numarası var mı:** evet — nur per Skript lesen
- **Anahtar bölümler:** je `<HMP>`: HMP4, Heilmittelbereich, Gueltig_ab, Hoechstpreis; Ergo-Regelpositionen als `X4…/X9…`, Blanko als `54…/59…`

> Weitere am 23.12.2026 aufgenommene Quellen ohne eigene Bölüm-Karte (nur bei Bedarf lesen): W-73, W-75, W-77, W-83, W-60, W-85, W-86 — siehe REGISTER.
