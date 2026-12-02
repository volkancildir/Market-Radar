# MarketRadar veri altyapısı

## Amaç
Migros, CarrefourSA, A101, ŞOK, BİM, Happy Center, Bizim Toptan ve Tarım Kredi ürünlerini; ürün kimliği, bölge, fiyat türü ve gözlem zamanı korunarak karşılaştırmak.

## Önemli veri kuralları
- Örnek/demo fiyatları gerçek fiyat olarak sunulmaz.
- Ürün eşleştirmesinde önce barkod (GTIN/EAN), sonra marka + ürün adı + net miktar + varyant kullanılır.
- Farklı gramaj, aroma, yağ oranı veya paket adedi olan ürünler aynı ürün sayılmaz.
- Kampanya fiyatı ve normal fiyat ayrı saklanır; koşullu kampanyanın koşulu da kaydedilir.
- Bölgesel fiyatlar il/ilçe/mahalle veya hizmet veren mağaza düzeyinde tutulur.
- Her fiyatın kaynağı, son görülme zamanı ve mümkünse kaynak ürün bağlantısı bulunur.
- Kaynakta bulunmayan alanlar tahmin edilmez; null bırakılır.

## İlk kaynak incelemesi (2 Aralık 2026)
| Market | Kamuya açık kaynakta görülen durum | Bölge notu |
|---|---|---|
| ŞOK | Cepte ŞOK sitesinde ürün listeleri, miktar ve fiyatlar görüntülenebiliyor. | Bölgesel fiyat/stok kapsamı ayrıca doğrulanmalı. |
| A101 | A101 Kapıda ürün ve kategori sayfaları mevcut. | Stokların bölgeye göre değişebildiği belirtiliyor. |
| BİM | Resmî aktüel ürün kataloglarında ürün, miktar ve kampanya fiyatı var. | Bu katalog tüm mağazalardaki tüm ürünlerin tam listesi değildir. |
| Migros | Sanal Market ürün arama ve fiyatları mevcut. | Teslimat bölgesi seçimi ilgili mağazanın stoklarına bağlanıyor. |
| CarrefourSA | Ürün portföyü ve sipariş fiyatları çevrimiçi görüntülenebiliyor. | Semt seçimi portföy/fiyatı değiştiriyor; internet fiyatı mağaza fiyatından farklı olabilir. |

Resmî başlangıç sayfaları:
- ŞOK: https://www.sokmarket.com.tr/
- A101 Kapıda: https://www.a101.com.tr/kapida
- BİM aktüel: https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx
- Migros: https://www.migros.com.tr/
- CarrefourSA: https://www.carrefoursa.com/

## Entegrasyon yaklaşımı
Her market için ayrı bir adapter yazılacak. Adapter yalnızca resmî/izinli ve erişilebilir kaynaklardan veri alacak; giriş, CAPTCHA veya erişim kısıtlarını aşmaya çalışmayacak. Resmî API/iş ortaklığı akışı bulunmayan kaynaklarda otomatik toplama başlatılmadan önce kullanım koşulları ve izin durumu kontrol edilecek.

Önerilen işlem hattı:
1. Kaynak kataloğu / izinli API'den ham ürünleri al.
2. Kaynak kayıtlarını standart ürün şemasına dönüştür.
3. GTIN ile eşleştir; GTIN yoksa kontrollü isim/marka/miktar eşleştirmesi yap.
4. Bölge ve fiyat türü bilgilerini koru.
5. Fiyat gözlemini zaman damgasıyla kaydet.
6. Saatlik görevde yalnızca başarıyla alınan kayıtları güncelle; hata halinde eski fiyatı yeni fiyatmış gibi gösterme.
7. Arayüzde kaynak, bölge ve son kontrol zamanını göster.

## Önerilen depolama
- products: ortak ürün kimliği, marka, ad, miktar, barkod, kategori
- offers: market, kaynak ürün kimliği, ürün kimliği, fiyat, eski fiyat, kampanya koşulu, fiyat türü
- locations: il, ilçe, mahalle, mağaza/hizmet alanı kimliği
- price_observations: teklif, fiyat, stok, kaynak zamanı, kontrol zamanı
- ingestion_runs: market, başlangıç/bitiş, durum, ürün sayısı, hata özeti

## Güncelleme ve güvenilirlik
Hedef güncelleme sıklığı saatte birdir; ancak her marketin erişim ve yayınlama koşulları buna izin vermeyebilir. Başarısız güncellemede son başarılı gözlem korunur ve arayüzde eski olduğu açıkça belirtilir. Fiyat geçmişi silinmez.

## Şu anki uygulama durumu
GitHub Pages sürümünde demo fiyatlar kaldırılmıştır; doğrulanmış canlı teklif bulunmadığı için liste boş görünür. `data/offers.json` canlı tekliflerin yayımlanacağı veri dosyasıdır ve şu anda boştur. `scripts/validate-data.mjs` yalnızca izin verilen sekiz marketin resmî HTTPS alan adlarından gelen kayıtları, zorunlu fiyat/kaynak/zaman alanlarını ve demo kayıt yasağını kontrol eder. GitHub Actions bu doğrulamayı push, pull request ve manuel çalıştırmada yürütür. Bu testler veri kaynağına erişim veya otomatik fiyat çekimi sağlamaz; henüz beş market için çalışan ve yetkilendirilmiş veri toplayıcı yoktur.


## Resmî kaynak doğrulama notları (2 Aralık 2026)
- ŞOK'un resmî Cepte ŞOK katalog sayfalarında ürün adı, miktar ve fiyat alanları görülebiliyor. Bu, otomatik toplama izni veya seçilen fiziksel mağazaya özel fiyat kanıtı değildir.
- A101 Kapıda'nın resmî sayfaları ürün/kategori içerikleri sunuyor; A101'in resmî kampanya sayfası stokların bölgeye göre değişebileceğini belirtiyor.
- BİM'in resmî sitesi aktüel ürünlerin haftalık ve sınırlı stoklu olduğunu söylüyor. Bu nedenle aktüel katalog, tüm BİM ürün portföyü yerine kullanılamaz.
- Migros'un resmî işlem rehberi, il/semt seçimiyle hizmet veren mağazanın çevrimiçi stoklarına bağlanıldığını açıklıyor.
- CarrefourSA'nın resmî sipariş rehberi, il/ilçe/mahalle seçiminin operasyon mağazasının portföy, fiyat ve stoklarını değiştirdiğini açıklıyor.

Kaynakların URL'leri, doğrulama durumları ve entegrasyon engelleri `data/source-registry.json` içindedir. Bugün itibarıyla beş market için de otomatik kullanımına izin verilmiş bir API/feed doğrulanmış değildir. Bu nedenle hiçbir otomatik çekici etkinleştirilmemiştir. Veri dosyasına kayıt eklenmeden önce resmî kaynak, fiyat türü ve bölge bilgisi doğrulanmalı; CI doğrulaması da bu kayıtların temel bütünlüğünü denetlemelidir.


## TÜBİTAK Market Fiyatı incelemesi (2 Aralık 2026)
İncelenen referans: https://marketfiyati.org.tr/ . TÜBİTAK'ın 11 Şubat 2025 tarihli duyurusu, platformun yaklaşık 50 bin ürün için A101, BİM, CarrefourSA, Hakmar, Migros, Tarım Kredi ve ŞOK verilerini bir araya getirdiğini açıklıyor. Kullanıcı akışından alınan genel fikirler; ürün arama, konum seçimi, ürün bazında market fiyatlarını karşılaştırma ve kaynak/veri kalitesini görünür tutmadır. MarketRadar bu genel iş akışını kendi arayüzü ve veri modeliyle uygular; TÜBİTAK'ın görsel tasarımını, metinlerini veya kodunu kopyalamaz.

**Önemli hukuki/teknik sınır:** Market Fiyatı kullanım koşulları, TÜBİTAK BİLGEM'in yazılı izni olmadan sitedeki içeriğin kopyalanmasını, işlenmesini, çoğaltılmasını ve türev sürüm oluşturulmasını yasaklıyor. Bu nedenle siteyi kazıyarak veri çekmek veya arka uç uç noktalarını tersine mühendislikle kullanmak entegrasyon yöntemi değildir. MarketRadar yalnızca marketlerin kendi resmî ve izinli veri akışlarını veya yazılı izin alınmış veri paylaşımını kullanacaktır.

## Ürün taksonomisi ve kalite uyarıları
- `data/categories.json` içinde 12 ana kategori, 47 alt kategori ve 239 ürün tipi bulunur.
- Ana kategori → alt kategori → ürün tipi filtreleri birbirine bağlıdır.
- Marketin verdiği kategori bilgisi varsa kaynağı saklanır. Ürün adından otomatik sınıflandırma yapılırsa arayüz bunu tahmin olarak işaretler; eşleşmeyen ürün “Sınıflandırılmamış” kalır.
- Her marketin veri erişim izni ve kapsamı ayrı gösterilir. BİM aktüel kataloğu tam ürün kataloğu gibi sunulmaz.
- Fiyat kaydında barkod yoksa farklı marketlerde kesin eşleştirme yapılmadığı; il/ilçe/şube yoksa mağaza bazlı kapsamın doğrulanamadığı; 24 saatten eskiyse verinin eski olduğu uyarılır.
- Geçersiz veya resmî olmayan alan adından gelen kayıtlar listeden çıkarılır ve dışlanan kayıt sayısı görünür.


## Kullanıcı tarafından seçilen güncel market kapsamı (2 Aralık 2026)

Aktif karşılaştırma listesi: Migros, CarrefourSA, A101, ŞOK, BİM, Happy Center, Bizim Toptan ve Tarım Kredi. File Market, Seç Market, Metro Market ve Hakmar kapsam dışıdır. `data/source-registry.json`, `data/offer.schema.json`, `index.html` ve `scripts/validate-data.mjs` bu sekiz markete göre güncellenmiştir.

Yeni resmî kaynak incelemesi: Happy Center ürün sayfalarında fiyat ve şube seçimi; Bizim Toptan'da ürün/paket fiyatı ve koliyle alım fiyatı; Tarım Kredi ürün sayfalarında ürün ve fiyat alanları görülebilir. Bu görünürlük otomatik veri toplama izni anlamına gelmez. Tarım Kredi kendi sayfalarında fiyat ve stok bilgisinin bilgilendirme amaçlı olabileceğini ve bağlayıcı fiyatın satış noktasında geçerli olduğunu belirtir. Bu nedenle üç market için de `authorizedAutomatedFeedVerified=false` bırakılmıştır.
