# İlk gerçek müşteride denenecekler

**Kural (Kemal, 23.12.2026):** Buraya yalnız gerçek bir müşteri olmadan denenemeyen iş girer. Kendimiz müşteri gibi
davranıp deneyebildiğimiz her şey (mail, davet, parola, kurulum, uydurma fatura) `KUTU_HAZIRLIK_SPRINT.md` §5b'ye gider.
Yeni satır eklemeden önce soru: "Bunu uydurma praxis, ikinci mail adresi ya da kendi banka hesabımızla deneyebilir miyiz?" Evetse buraya yazılmaz.

Müşteri adı yazılmaz (depo public), yalnız rumuz. Denenen satır ✅ + tarih + sonuç alır, silinmez.

## 1. Kasse ile faturalama
| # | Ne denenecek | Neden müşteri şart | Tamam sayılır |
|---|---|---|---|
| M1 | Praxis'in kendi ITSG sertifikası: başvuru, P12'yi kutuya yükleme, Annahmestelle'nin gerçek anahtarıyla şifreleme | Sertifika praxis'in IK'sına verilir | Dosya şifreleniyor, Annahmestelle açabiliyor |
| M2 | Erprobungsverfahren: gerçek reçetelerle dosya + kâğıt, her Annahmestelle için | Yalnız praxis kendi IK'sıyla yapabilir; gerçek hasta verisi gerekir | Yazılı olumlu cevap (Zulassung). Ondan önce "Echt" kilidi açılmaz |
| M3 | Dosyayı praxis'in kendisinin göndermesi (Dakota ya da şifreli mail) | Gönderen praxis'tir, biz değiliz | Annahmestelle'den alındı cevabı |
| M4 | Kâğıt reçeteler ve Begleitzettel'in Papierannahmestelle'ye gitmesi | Gerçek Urbeleg gerekir | Kâğıt eksik diye geri dönüş yok |
| M5 | Kasse'nin ilk ödemesi, tutarın bizim hesapla karşılaştırılması | Gerçek para | Kuruşu kuruşuna aynı ya da fark açıklanmış |
| M6 | İlk kesinti (Absetzung) ve düzeltme faturası | Kasse'nin gerçek itirazı gerekir | Düzeltme kabul edildi |
| M7 | Bir ay paralel çalışma: aynı reçeteler eski programda ve Praxura'da, tutarlar karşılaştırılır | Gerçek reçete çeşitliliği | Fark yok ya da bizim hatamız düzeltildi |

## 2. Kurulum ve veri taşıma
| # | Ne denenecek | Neden müşteri şart | Tamam sayılır |
|---|---|---|---|
| M8 | Praxis'in kendi adına Hetzner hesabı açıp Hetzner ile AVV yapması | Hesap ve sözleşme müşterinin | Kurulum bittiğinde sunucu müşterinin hesabında; geçen süre not edildi |
| M9 | Eski programdan gerçek hasta verisini alma (CSV) | Gerçek dışa aktarma dosyalarının hâlini bilmiyoruz | Hasta sayısı tutuyor, 20 rastgele kayıt doğru |
| M10 | Praxis'in kendi bilgisayarları, yazıcısı, telefonları, modemi | Her praxis'in donanımı farklı | Resepsiyondan bir gün boyunca açılıyor, Muster 13 ve makbuz doğru basılıyor |
| M11 | Kurtarma anahtarının müşteri tarafından gerçekten saklanması | İnsan davranışı | 4 hafta sonra sorulduğunda anahtarı bulabiliyor |

## 3. Günlük kullanım
| # | Ne denenecek | Neden müşteri şart | Tamam sayılır |
|---|---|---|---|
| M12 | Farklı doktor programlarından çıkan gerçek reçetelerin barkodu | Baskı kalitesi ve içerik değişiyor | 30 reçetenin kaçı okundu, okunmayanların sebebi yazıldı |
| M13 | Resepsiyon ve terapistlerin yardım almadan bir iş günü | Biz ekranı fazla iyi tanıyoruz | Takıldıkları yerler listelendi |
| M14 | Birkaç kişinin aynı anda tam hafta çalışması | Gerçek yoğunluk | Hız şikâyeti ve kayıp kayıt yok |
| M15 | Gerçek hastaların onay, imza ve randevu mailleriyle tepkisi | Gerçek hasta | Hasta soru sormadan tamamlıyor |
| M16 | Praxis'in Steuerberater'inin DATEV dosyasını içeri alması | Kendi hesap planı ve programı | Steuerberater "alındı" diyor |
| M17 | Praxis çalışırken gelen ilk güncelleme | Dolu veritabanı, canlı kullanım | Kesinti süresi yazıldı, veri tam |

## 4. Sözleşme ve para
| # | Ne denenecek | Neden müşteri şart | Tamam sayılır |
|---|---|---|---|
| M18 | Sözleşme, AVV ve teslim tarihinin gerçek karşı tarafla imzalanması | Karşı tarafın itiraz ve soruları | İmzalı belge panelde, teslim tarihi Ops'ta |
| M19 | İlk gerçek fatura ve ilk SEPA çekimi | Gerçek borç ilişkisi | Para geldi, panelde "bezahlt" |
| M20 | İlk gerçek destek talebi, uzaktan bağlanmayla çözüm | Gerçek sorun, gerçek acele | Cevap ve çözüm süresi yazıldı, ekranda hasta verisi kaydedilmedi |

**İlk müşteriden ÖNCE kapanacak (Kemal 26.12.2026: toplu yapılacak):** Hetzner veri işleme sözleşmesi (AVV) kobi sunucusunu (Helsinki) kapsıyor mu? Hesapta kontrol et, tarihli PDF + alt yüklenici listesini kaydet, `compliance/UNTERAUFTRAGSVERARBEITER.md` satırını güncelle. praxura.de bu kanıt olmadan taşındı.

## Sıra
Kurulum günü: M8, M10, M18 · ilk hafta: M9, M11, M12, M13, M15 · ilk ay: M1, M2, M7, M14, M17, M19, M20 · Zulassung sonrası: M3, M4, M5, M6, M16.

Kaynaklar: `ABRECHNUNG_ECHTBETRIEB_PLAN.md` Faz 2 · `KUTU_HAZIRLIK_SPRINT.md` §5b ve E1 · `Physio/PARTNER-FRAGEN.md` · 23.12.2026 genel kontrolü.
