---
name: denetim
description: Tek bir akışı farklı uzmanlara birbirinden bağımsız inceletip hataları bulan denetim turu. Uzmanlar ayrı ayrı bakar, soğuk bir ajan bulguları çürütmeye çalışır, ayakta kalanlar tek listede birleşir. "Şu akışı denetle", "denetimi başlat", "uzmanlara kontrol ettir", "eksikleri ve hataları bul" isteklerinde kullan. YALNIZ kullanıcı isteyince başlar. "A mı B mi" kararı için konsey, tek commit incelemesi için /code-review kullanılır.
---

# Denetim turu

**Denetim hata bulur, konsey karar verir.** Hata ararken uzmanlar birbirini görmez: birbirini gören
uzman ilk söylenene uyum sağlar ve aynı kör noktayı paylaşır.

Kullanıcı istemeden başlatma. İstediğinde bu turun ajanları için ayrıca izin sorma. Tur **yalnız okur**:
kod, veritabanı ve canlı sistem değişmez.

---

## Aşama 0 — Kapsam

**Bir tur = bir akış.** "Bütün proje" denirse akışlara böl, sırayı öner, ilkiyle başla.

Kısa bir kapsam bloğu yaz; her uzmana aynen gider:

```
AKIŞ: <nereden başlar, nerede biter>
KULLANICI: <kim, hangi anda>
ALAN: <Podologie | Physio | ortak | Ops/Kundenbereich | Box>
SÜRÜM: <git commit; yayında mı, yerel dal mı>
BAKILMAYACAK: <bilinçli dışarıda bırakılanlar>
```

Başlamadan önce `konsey/KARARLAR.md`'de akışı ara ve kapanmış kararların başlıklarını bloğa ekle.
Ops panosunda aynı konuda açık kart varsa onları da ekle ki yeniden bulunmasın.

**İş tamamlığı turu** ("mantığı tamam mı", "köprü eksik mi"): her turda `akis-ustasi` da oturur; ölçüt
`canli-test/AKIS-KURALLARI.md`, sonuç Kesin / Güzel olur / Gereksiz diye ayrılır.

## Aşama 1 — Uzmanları seç

En az 3, en çok 6 uzman. Hepsini her akışa oturtma.

| Akış türü | Uzmanlar |
|---|---|
| Podoloji: Rezept → Behandlung → Rechnung/§302 | `gkv-302`, `podoloji`, `db-ustasi`, `kod-denetcisi`, `ux-uzmani`, `guvenlik` |
| Physio (Ergo/Logo ince ayarı ertelendi) | `physio`, `gkv-302`, `kod-denetcisi`, `db-ustasi`, `ux-uzmani` |
| Kutu: kurulum, güncelleme, yedek, dönüş | `onprem`, `guvenlik`, `kod-denetcisi`, `db-ustasi` |
| Online-Anfrage, giriş, roller, hasta verisi | `guvenlik`, `legal-de`, `kod-denetcisi`, `ux-uzmani` |
| Ops, Kundenbereich, fatura, fesih | `operasyon-uzmani`, `ux-uzmani`, `kod-denetcisi`, `guvenlik`, `legal-de` |
| Yapay zekâ özellikleri | `legal-de`, `guvenlik`, `kod-denetcisi`, `onprem` |
| Site, demo, satış yolu | `ux-uzmani`, `mentor`, `legal-de` |

Telefonda kullanılan ekran varsa `mobil-ui` yalnız **ölçer**, düzeltmez.

## Aşama 2 — Bağımsız inceleme

Uzmanları **en çok 3'erli gruplar** hâlinde paralel çağır (daha fazlası oturum kotasını tüketir).
İkinci gruba birincinin sonucunu **verme**. Brifing:

```
<kapsam bloğu>

Denetim turundasın. Yalnız kendi alanından bak, akışı baştan sona yürü.
- En çok 10 bulgu, önem sırasıyla. Azsa az yaz; "bulgu yok" geçerli cevaptır.
- Her bulgu: kime ne olur · kanıt (dosya:satır / ekran / belge + bölüm + sürüm) · tekrar yolu ·
  önem · en küçük çözüm · düzeldiği nasıl anlaşılır
- Önem: SATIŞI ENGELLER | İLK MÜŞTERİDEN ÖNCE | SONRA
- Kanıtın yoksa ŞÜPHE listesine yaz.
- Sonda: SAĞLAM (bakıp sorun bulmadığın) ve BAKMADIM (atladığın) listeleri.
- Hiçbir şeyi değiştirme: kod, veri, sicil, canlı sistem. Sicile kayıt turdan sonra.
- Gerçek hasta verisi, müşteri adı ya da sır yazma.
```

Ajanın kendi tanımındaki çıktı biçimi bu turda geçerli değildir; ortak biçim bağlayıcıdır.

`ux-uzmani` oturuyorsa akışın ekran görüntülerini önce sen hazırla (yerel sunucu ya da test hesabı,
uydurma veri) ve yollarını ona ver; görüntü yoksa kapsam bloğuna "görüntü yok" yaz.

## Aşama 3 — Çürütme

Aynı bulguları birleştir, her birine numara ver. Sonra **soğuk başlayan, bulguyu yazmamış bir ajan**
(`general-purpose`, `model: "sonnet"`) çağır. Para, hukuk ve güvenlik bulgularında güçlü model kullan.
Bulguyu yazan uzmanın adını ve önem derecesini gönderme.

```
Aşağıdaki iddiaları ÇÜRÜTMEYE çalış. Kodu ve belgeyi kendin aç, anlatıma güvenme.
Her iddia için tek hüküm:
- DOĞRULANDI: aynı sonuca kendi yolundan vardın (yolu yaz)
- ÇÜRÜDÜ: neden yanlış (dosya:satır; ör. kontrol üst katmanda var, bilinçli karar)
- BELİRSİZ: ne yapılırsa kesinleşir
Hiçbir şeyi değiştirme.
```

- **DOĞRULANDI** olmayan hiçbir şey hata diye rapora girmez. **BELİRSİZ** ayrı listede durur.
- Canlıda denenerek kesinleşecek olan `canli-test`e gider: yalnız test hesabıyla, kullanıcı onayıyla.
- "SATIŞI ENGELLER" bulgularını raporlamadan önce sen de kendi gözünle aç.
- §302 ve fiyat iddiaları orijinal belgeye, bölüme ve sürüme dayanmıyorsa BELİRSİZ sayılır.

## Aşama 4 — Birleştir ve ayır

| Bulgu | Nereye |
|---|---|
| Çözümü belli | Ops kartı |
| Gerçekten iki makul yol var ve geri alması pahalı | `/konsey` (bulgu başına değil, konu başına bir toplantı) |
| Yalnız gerçek praxis cevaplayabilir | `Physio/PARTNER-FRAGEN.md` ya da kullanıcıya soru |
| Güvenlik açığı | yalnız `guvenlik/REGISTER.md`; başka yerde yalnız numarası |
| Çürüyen iddia | ilgili sicile "çürüdü" kaydı, yeniden araştırılmasın |

**Depo public.** Tam rapor `Claude outputs/JJJJ-MM-TT-denetim-<akış>/RAPOR.md`'ye yazılır ve **commit
edilmez**. Açığın nasıl kullanılacağı rapora, Ops kartına ya da `fortschritte/`'ye yazılmaz.

Ops kartları: önce açık kartlarda aynısını ara, sonra listeyi kullanıcıya göster, onaydan sonra
`node ops/tools/ingest.mjs` ile yaz (önce `--dry`). "SONRA" bulguları tek toplu karta girer.

## Aşama 5 — Kullanıcıya rapor

Kısa, günlük dil, dosya adı yerine ekran ve iş:

```
<akış> denetlendi: <n> iddia, <n> doğrulandı, <n> çürüdü, <n> belirsiz.

Satışı engelleyen: …
İlk müşteriden önce: …
Karar bekleyen: …
Sağlam çıkan: …
Bakılmayan: …
```

"Her şey bulundu" denmez. Uzmanlar aynı tür modeldir ve aynı şeyi kaçırabilir; gerçek praxis kullanımı,
dış sızma testi, avukat ve resmî §302 onayı bu turun yerine geçmez.

**Turdan sonra ölç:** kaç bulgu ayakta kaldı, hangi uzman boş geçti? Aynı akış türünde iki kez üst üste
bulgu getirmeyen uzmanı tablodan çıkar.

## Kontrol listesi

- [ ] Kullanıcı istedi, akış tek ve sınırları yazılı
- [ ] Kapanmış kararlar ve açık kartlar kapsam bloğunda
- [ ] Uzmanlar birbirinin sonucunu görmedi
- [ ] Çürütmeyi bulguyu yazmayan ajan yaptı
- [ ] Yalnız doğrulananlar hata diye yazıldı
- [ ] Güvenlik ayrıntısı public yere çıkmadı
- [ ] Kod, veri ve canlı sistem değişmedi
