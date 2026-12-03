# MarketRadar

İstanbul odaklı market fiyat karşılaştırma uygulaması. Kullanıcının seçtiği sekiz marketin resmî internet sayfaları kaynak olarak tanımlıdır:

Migros, CarrefourSA, A101, ŞOK, BİM, Happy Center, Bizim Toptan ve Tarım Kredi.

## Gerçek fiyat verisi ilkesi
- Sadece marketlerin resmî sayfalarında açıkça görülen fiyatlar kaydedilir.
- Fiyat türü (normal, indirimli, kartlı, koşullu, koli/paket) ayrı tutulur.
- Ürün adı, gramaj ve varyant aynı değilse iki kayıt aynı ürünmüş gibi karşılaştırılmaz.
- Kaynakta fiyat bulunamazsa fiyat uydurulmaz.
- Şube/ilçe fiyatı doğrulanmadıkça Türkiye geneli veya çevrimiçi kaynak fiyatı olarak belirtilir.
- Otomatik veri çekme CAPTCHA, giriş, özel oturum veya anti-bot aşımı yapmaz.

## Dosyalar
- `index.html`: sıfırdan oluşturulmuş mobil uyumlu arayüz.
- `data/offers.json`: resmî kaynak sayfalarında görülen fiyat kayıtları.
- `data/observed-offers.json`: A101, ŞOK ve CarrefourSA resmî kataloglarından web üzerinden doğrulanıp elle kaydedilen ilk 102 ürün-fiyat gözlemi; koşullu/kartlı fiyatlar ayrı işaretlenir. Bu dosya otomatik tarama değildir ve her kayıt kaynak sayfasına bağlanır.
- `data/source-registry.json`: sekiz marketin kaynak ve erişim durumu.
- `data/fetch-report.json`: otomatik kaynak kontrolünün son raporu.
- TÜBİTAK Market Fiyatı (https://marketfiyati.org.tr/): altı seçili market için şube bazlı kamu fiyatlarını kontrol etmek üzere resmî referans bağlantısı; API entegrasyonu belgelenmiş ve izinli erişim doğrulanana kadar etkin değildir.
- `data/categories.json`: ürün sınıflandırma ağacı.
- `data/locations.json`: Türkiye il/ilçe listesi; İstanbul ilçeleri arayüzde seçilebilir.
- `scripts/fetch-offers.mjs`: herkese açık sayfalardaki JSON-LD Product/Offer alanlarını kontrol eder.
- `.github/workflows/sync-official-prices.yml`: altı saatte bir kaynak kontrolü yapar.

## Önemli sınır
Kaynak sayfasına erişebilmek, marketin otomatik toplama izni verdiği anlamına gelmez. Bu ilk sürümde otomatik okuyucu yalnızca açık JSON-LD Product/Offer alanlarını kontrol eder; erişilebilir JSON-LD fiyatı aynı üründe değişirse eski fiyatı ikinci bir güncel kayıt gibi çoğaltmak yerine mevcut kaydı günceller. Para birimi TRY değilse kayıt eklemez. TÜBİTAK Market Fiyatı resmî referans olarak görünür, ancak belgelenmiş API izni doğrulanmadan otomatik sorgulanmaz. Şema yoksa rapora “ürün fiyat şeması bulunamadı” yazar; sayfa içeriğinden tahminle veri üretmez. Marketlerin bölgesel fiyat kapsamı ve otomatik veri paylaşım izni ayrıca doğrulanmalıdır.
