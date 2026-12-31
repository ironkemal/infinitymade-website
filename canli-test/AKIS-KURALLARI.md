# İş tamamlığı kuralları

> `PRUEFREGELN.md` "bu ekran doğru mu" diye sorar. Bu dosya "bu iş baştan sona bitiyor mu" diye sorar.
> Kaynak: Kemal, 31.12.2026. "Bir şey yapılıyor ama oraya köprü yok, kimse ulaşamıyor; ya da orada yapılıyor,
> sonunda bir şey çıkmıyor." İlk uygulama (faturayı başkasına yazma) sekiz zorunlu eksik buldu; testlerin hepsi yeşildi.

## Kodlamadan önce: akış kartı

Kısa, en çok bir ekran. Cevabı bilinmeyen satır alan uzmanına sorulur (`physio`, `podoloji`, `gkv-302`, `legal-de`).

```
İŞ:        <kim, hangi anda, neyi bitirmek istiyor>
GİRİŞ:     <ihtiyacın doğduğu her ekran; her birinden kaç tık>
SENARYO:   <normal · sonradan değişti · yanlış girildi · geri al/storno · yarım kaldı · yetkisi yok · veri eksik>
ÇIKIŞ:     <sonucun görünmesi gereken her yer, aşağıdaki listeden>
KESİN:     <olmazsa iş bitmez>
GÜZEL OLUR:<efor: küçük / orta / büyük>
GEREKSİZ:  <neden>
```

## Evet/hayır soruları

**AK-01 Giriş:** İhtiyacın doğduğu her yerden ulaşılıyor mu? Yalnız ayarlarda ya da başka bir formun içinde duran özellik yok sayılır.
**AK-02 Görünürlük:** Kullanıcı kaydetmeden önce neyin olacağını görüyor mu (alıcı, tutar, tarih)?
**AK-03 Sıra:** Adımlar ters sırada yapılırsa ne oluyor? Örnek: önce taslak, sonra alıcı.
**AK-04 Çıkış:** Sonuç şu yerlerin her birinde doğru mu, ya da neden gerekmiyor? Liste · arama · hasta kaydı · ekran görünümü · kâğıt çıktı · PDF · mail · ödeme · açık kalemler · ihtar · muhasebe (DATEV) · kasa dosyası (§302) · istatistik · hasta bilgi talebi ve silme · yardım.
**AK-05 Aynı şey iki yerde:** Ekrandaki ile PDF'teki aynı bilgiyi mi veriyor?
**AK-06 Geri dönüş:** Yanlış yapılınca düzeltme yolu var mı ve mesaj sıradaki adımı söylüyor mu? "Olmaz" tek başına mesaj değildir.
**AK-07 Verilen söz:** Ekrandaki cümle gerçekten oluyor mu? "Sonraki reçeteye sayılır" yazıyorsa sayan yer nerede?
**AK-08 Kilit:** Bir düğmeyi kapatan kural, aynı işi yapan öteki yollarda da geçerli mi?
**AK-09 Yetki ve kutu:** Çalışan hesabında ve müşterinin kutusunda da bitiyor mu?
**AK-10 Sadelik:** İhtiyacı olmayan kullanıcı bunu hiç fark etmeden işini yapabiliyor mu?

## Kodladıktan sonra

1. Ana sayfadan başla, adres çubuğunu ve kod çağrısını kullanma. Kartın her GİRİŞ'inden gir, her ÇIKIŞ'ı gözle gör.
2. En önemli yol bir tarayıcı probuna yazılır (`tools/browser-probe/`), tıklayarak.
3. "Hayır" varsa iş bitmemiştir: düzelt ya da raporda açıkça "eksik" de.

## Otomatik kısım

`tools/check-bruecken.sh` her commit'te çağıranı olmayan dosya, fonksiyon ve sunucu ucunu durdurur. Bilinçli istisna gerekçesiyle
`tools/.bruecken-bekannt.json`'a yazılır; `OFFEN:` ile başlayan gerekçe gerçek eksiktir. Kapı yalnız kopuk **kodu** görür;
kötü yerde duran düğmeyi ya da yanlış yere giden sonucu göremez, onun için yukarıdaki sorular var.

## Uygulamayı akış akış gezme sırası

Tur başına bir akış, `akis-ustasi` ile. Bitenin yanına tarih yazılır.

1. Faturayı başkasına yazma ve genel fatura: 31.12.2026
2. Zuzahlung: tahsil, düzeltme, Guthaben, iade, ihtar
3. Verordnung kabulü → randevu serisi → tedavi → §302
4. Randevu talebi → hasta kaydı → randevu
5. Randevu iptali, Ausfallrechnung, bekleme listesi
6. Podoloji dokümantasyonu: Anamnese, Fußbefund, Therapiebericht
7. Ekip: davet, yetki, hastalık bildirimi, ayrılan çalışan
8. Kutu: kurulum, güncelleme, yedek, geri yükleme
9. Hasta bilgi talebi ve silme
