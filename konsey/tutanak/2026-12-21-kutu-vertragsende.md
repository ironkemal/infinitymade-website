# Konsey Kararı — Kutu Vertragsende akışı (Lesemodus, Sperren, sertifika, update)
Tarih: 2026-12-21 · Oturan üyeler: legal-de, onprem, guvenlik, fonksiyon-ustasi, muhalif, deger-mi
Tetik: test kutusu `zaun-ameise-69` Ops'tan "iptal" edildi; merkez kimliği kapandı ama kutu tam çalışmaya devam etti.

## KARAR
Seçenek A, iki kademeli. **Sözleşme sonu ≠ Sperren.**
(1) **Vertrag beenden** (normal son): Ops'ta bağ açıkken lisansa `gueltig_bis = Vertragsende` yazılır
(varsayılan: AGB §6'ya göre ay sonu); `stand` o güne kadar `aktiv` kalır. Kutu tarihte kendi saatiyle
`nur_lesen`'e geçer (`lizenz.js` `modusBerechnen` bunu zaten yapıyor). Merkez kimliği **açık kalır**:
lisans yenileme, IP, CAA ve acme-dns (sertifika) çalışmaya devam eder; yalnız KI jetonu
`gueltig_bis` geçmiş ya da `stand=beendet` ise **403** döner. Güncellemeler (kutunun kendi
gece timer'ı, GHCR) **hiç kesilmez** — güvenlik yamaları dahil, saklama süresi boyunca.
(2) **Sperren** (yalnız kötüye kullanım: lisans kopyalama, çalıntı kutu): bugünkü "iptal" — dört
imzalı yol 401, CNAME silinir. Ops'ta adı "Sperren (Missbrauch)" olur, kutu adı elle yazılarak
onaylanır, onay penceresi sonucu açıkça söyler.
(3) **Lesemodus kutuda gerçekten zorlanır:** bugün `nur_lesen` yalnız yeni Behandler/Standort'u
engelliyor; kutuya Express seviyesinde genel yazma kapısı gelir (`lib/nur-lesen.js` genişletilir,
`box_lizenz_status.modus='nur_lesen'` okur). Okuma, yazdırma, export, DSGVO-Auskunft/Löschantrag,
Lizenz, Support açık kalır. Lesemodus **süresiz**, en az yasal saklama süresi boyunca.
(4) **Tam praxis export'u** (tek paket: CSV/JSON tablolar + var olan PDF/DTA dosyaları + belgeler,
Praxura olmadan açılabilir) yazılır; bugün yalnız parça export'lar var.
(5) **AGB:** §6 Abs. 3 ve §5 Abs. 7 legal-de taslağıyla güncellenir.
(6) **`SPERREN_SCHARF=true` ŞİMDİ AÇILMAZ.** Şartlar: yeni AGB her sözleşmede kabul edilmiş ·
iki kademeli Mahn-Mail + kaydı · kutuda yazma kapısı + export E2E test edildi · beendet kutuda
sertifika yenilemesi test edildi · avukat kontrolü (tek soru aşağıda).

## Gerekçe
Belirleyici üç olgu: (a) onprem — güncellemeler merkezden değil kutunun GHCR timer'ından geliyor,
merkez kesemez; kesmek hasta verisi sunucusunu yamasız bırakır. (b) fonksiyon-ustasi — kutuda
genel yazma kilidi yok, "nur_lesen" bugün kodda karşılığı olmayan bir söz. (c) legal-de — okuma ve
sertifika saklama süresi boyunca sürmezse AGB §5(7) ve §307 BGB riski (veri rehini).

## Ödün verilenler
- 10 yıllık taahhüt: sözleşmesi biten her kutu için GHCR imaj kanalı ve acme-dns kaydı saklama
  süresi boyunca açık tutulur (guvenlik: bilerek kabul).
- Kopyalanmış volume + silinmiş durum dosyası ile imzalı lisans `gueltig_bis`'e kadar kullanılabilir;
  on-prem'de tam önlenemez, yalnız AGB ile karşılanır.
- Satıştan önceki iş yükü artıyor (deger-mi ≈ 4–6 gün tahmini; KI-kutu hatasıyla yarışıyor).

## Uzlaşma
A'nın yönü; okuma + export asla kilitlenmez (K9/G5); iptal ≠ sözleşme sonu; SPERREN_SCHARF testsiz açılmaz.

## Anlaşmazlık
- Sertifika/update süresi: muhalif + guvenlik ilk turda "90 gün sonra yalnız LAN" dedi; legal-de
  "saklama süresi boyunca". Kör nokta turunda ikisi de geri çekti (Weg C'de LAN yok; update kesilmiyor).
- deger-mi: (2)(3) ve (5)'i ilk gerçek sözleşmeye ertelemek istedi. Chairman kısmen aşar: yazma
  kapısı (3) olmadan "Vertrag beenden" anlamsız; KI 403 küçük. Export paketi (4) ve E2E test ilk
  satıştan önce zorunlu (60 günlük iade hakkı ilk çıkışı satıştan 2 ay sonraya getirebilir).

## Kör noktalar
- Kutuda genel yazma kilidi yok (fonksiyon-ustasi) — ilk turda kimse görmemişti.
- Weg C'de kutunun LAN'ı yok; "yalnız LAN" önerileri uygulanamaz.
- `beendet` kutuya iptal sonrası hiç ulaşamaz → tarih önceden yazılmalı (çözüm (1)).
- Hiç lisans almamış (vorläufig) kutular `beendet`'i alamaz; gerçek müşteriye kutu lisanssız teslim edilmez.

## Uygulama — builder'a
- [ ] Merkez: `lizenz_stand='beendet'` veya `gueltig_bis < şimdi` → `/v1/ki/jeton` 403; lisans/IP/CAA/acme açık; `iptal` davranışı aynı. Test: beendet kimlikle KI jeton → 403 — K2
- [ ] Ops (`ops/praxen-box.js`, `ops/boxes.js`): "Vertrag beenden" (tarih, varsayılan ay sonu → `gueltig_bis`, stand aktiv kalır); "iptal" → "Sperren (Missbrauch)", kutu adı elle, açıklayıcı uyarı — K2
- [ ] Kutu: genel yazma kapısı `nur_lesen` modunda (lib/nur-lesen.js genişletme; açık yollar: export, DSGVO, lizenz, setup, support); birim testleri — K3
- [ ] Tam praxis export paketi (envanter + tek ZIP ucu, `api-backend/server.js`'e) — K3
- [ ] AGB §6(3) + §5(7) legal-de metniyle, `agb.html` — K1
- [ ] `ONPREM_MIGRATION_PLAYBOOK.md` + `LIZENZ-VERTRAG.md`'ye Vertragsende akışı ve SPERREN_SCHARF şartları — K1

## Backlog (karara dahil DEĞİL)
- İki kademeli Mahn-Mail (ilk ödeme gecikmesine kadar elle)
- acme CNAME'e `sertifika_bis` (saklama sonu) notu, sonra elle silme (muhalif)
- Lisans `gueltig_bis`'i kısa yenileme döngüsü (aylık/çeyreklik) — kopya riskini daraltır
- Kutuda KI test düğmesi yok / KI çalışmıyor (Melih)
- Eski test kutuları (`hafer-turm-9` vb.) temizliği; `zaun-ameise-69` `deinstallieren.sh` ile

## Sert veto
guvenlik 3. konu (güncellemelerin süresiz kesilmesi = var olan güvenlik kontrolünü kaldırmak):
güncellemeler hiç kesilmediği için **kalktı**. Kalan şartlar: beendet kimlik KI'ye 403; Sperren
elle ad yazarak. legal-de: veto yok, şartlı. Avukata tek soru: „Lesemodus statt Sperre bei
Zahlungsverzug — § 307 BGB B2B haltbar?“ (tahmin 150–250 €, Kemal kararı).

## Nachtrag 21.12.2026 (spät) — Schalter an (Kemal)
Kemal: "veritabanı kilidini de yap, sonra şalteri aç". Yeni yöntem (compliance/ANWALT-FRAGEN.md AF-13):
avukat şartı prognozla karşılandı; sözleşmeli müşteri yok → AGB ilk sözleşmeden itibaren; Mahn-Mail ilk
vakaya kadar elle. Yapılanlar: migration `0189_lesemodus_box.sql` (kutuda `mandant_schreibbar()` +
`services_oeffentlich_buchbar()` `box_lizenz_status.modus='nur_lesen'` okur; SaaS dalı aynı — canlıda
ROLLBACK testiyle doğrulandı), onprem saat bulgusu: süre dolumu yalnız kutu saatine göreyse `ohne_neue`,
`nur_lesen` yalnız `stand=beendet` veya merkezin onayladığı dolumda (`ausgestellt > gueltig_bis`),
`SPERREN_SCHARF=true`. Mevcut kutular etkilenmez (onprem: vorläufig → voll; schnee-strand-29 2027-12'ye kadar).
Açık: gerçek kutuda `beendet` E2E testi (lisansı `--stand=beendet` yap → kutu çeker → okuma modu + export +
sertifika → `aktiv`'e geri al).
