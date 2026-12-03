# MarketRadar — alternatif katalog kaynağı kurulumu

## Neden ek kaynak?
Resmî market sayfalarına doğrudan erişim 403/429 ile sınırlandığında MarketRadar aynı herkese açık katalog verisini sağlayan ayrı bir veri sağlayıcı üzerinden de okuyabilir. Bu kayıtlar resmî market API'si veya market ortaklığı olarak etiketlenmez.

## Etkinleştirilen kaynaklar
- Getir ve GetirBüyük: ayrı kataloglar ve ayrı fiyat kayıtları.
- A101 Kapıda: raf fiyatı, indirim ve varsa sepet/çoklu alım koşullu fiyatı ayrı kayıtlar.
- CarrefourSA: normal fiyat ve CarrefourSA Kart fiyatı ayrı kayıtlar.
- ŞOK: sağlayıcının varsayılan çevrimiçi mağaza kodu dönen kayda eklenir.

Migros, BİM ve Tarım Kredi için mevcut resmî sayfa toplayıcısı birincil kaynak olmaya devam eder. Bu kaynaklar için üçüncü taraf alternatif entegrasyon henüz etkinleştirilmedi.

## Sağlayıcı dokümanları
- [Getir ve GetirBüyük](https://reefapi.com/getir-api)
- [A101 Kapıda](https://reefapi.com/docs/a101)
- [CarrefourSA](https://reefapi.com/docs/carrefoursa)
- [ŞOK Market](https://reefapi.com/tr/sok-api)

## API anahtarı ekleme
1. ReefAPI hesabı açıp ücretsiz deneme anahtarını oluştur.
2. GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** yoluna git.
3. Secret adını tam olarak `REEFAPI_KEY` yap ve anahtarı değer alanına ekle.
4. Anahtarı kod dosyalarına, commit mesajına veya herkese açık issue'lara yazma.

Anahtar eklenmeden hiçbir üçüncü taraf API çağrısı yapılmaz. Anahtar eklenince tam katalog taraması 24 saatte bir çalışır; Getir ve GetirBüyük indirim listeleri 15 dakikalık aralıklarda sırayla kontrol edilir.

## Kredi ve fiyat sınırları
ReefAPI ücretsiz deneme için 1.000 kredi belirtiyor; ücretli kullanımda kredi başına fiyatlandırma geçerli. Kredi bakiyesini ve güncel fiyatlandırmayı sağlayıcı panelinden kontrol et. Ödeme yöntemi eklemeden önce ücretli kullanım koşullarını incele.

- Üçüncü taraf fiyatlar kartlarda ayrıca etiketlenir.
- Getir fiyatı adres/mahalleye özel fiyat veya stok garantisi değildir.
- A101 sepet fiyatı ve CarrefourSA Kart fiyatı koşullu teklif olarak ayrı tutulur.
- ŞOK mağaza kodu kaydedilir; tek mağaza fiyatı tüm şubelere genellenmez.
- Resmî market fiyatı ile üçüncü taraf katalog fiyatı çakışırsa resmî kayıt önceliklidir.
- API hata verirse eski fiyat yeni fiyatmış gibi gösterilmez; kayıt tarihi korunur.
