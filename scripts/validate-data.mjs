import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { Script } from "node:vm";
const json = async p => JSON.parse(await readFile(p, "utf8"));
const registry = await json("data/source-registry.json");
const offers = await json("data/offers.json");
const locations = await json("data/locations.json");
const taxonomy = await json("data/categories.json");
const html = await readFile("index.html", "utf8");
const inlineScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(inlineScript, "Ana sayfa JavaScript bölümü bulunmalı.");
new Script(inlineScript, { filename: "index.html:inline-script" });
const allowed = new Set(["Migros","CarrefourSA","A101","ŞOK","BİM","Tarım Kredi"]);
const hosts = {"Migros":["migros.com.tr","www.migros.com.tr"],"CarrefourSA":["carrefoursa.com","www.carrefoursa.com"],"A101":["a101.com.tr","www.a101.com.tr"],"ŞOK":["sokmarket.com.tr","www.sokmarket.com.tr"],"BİM":["bim.com.tr","www.bim.com.tr"],"Tarım Kredi":["tkkoop.com.tr","www.tkkoop.com.tr"]};
assert.equal(registry.retailers.length,6,"Altı resmî market tanımlı olmalı.");
assert.equal(new Set(registry.retailers.map(x=>x.name)).size,6,"Market adları benzersiz olmalı.");
assert.ok(Array.isArray(offers),"Teklif listesi dizi olmalı.");
assert.equal(locations.provinces.length,81,"81 il bulunmalı.");
assert.ok(locations.districts.some(x=>x.provinceId===34&&x.name==="Kadıköy"),"İstanbul ilçe verisi eksik.");
assert.ok(taxonomy.categories.length>=10,"Kategori ağacı eksik.");
assert.ok(html.includes("function renderCategoryList()") && html.includes("data/categories.json"),"Arayüz tüm kategori ağacını yüklemeli.");
assert.ok(html.includes("marketfiyati.org.tr"),"TÜBİTAK Market Fiyatı resmî referansı arayüzde bulunmalı.");
assert.ok(registry.publicPricePlatform?.url==="https://marketfiyati.org.tr/","TÜBİTAK resmî kaynak kaydı eksik.");
for(const r of registry.retailers){assert.ok(allowed.has(r.name));assert.ok(r.officialUrl.startsWith("https://"));}
// Regression tests: category must follow the actual product type, not an incidental ingredient/flavour word.
const categoryFn = inlineScript.match(/function catFor\(n\)\{[\s\S]*?\n\}/)?.[0];
assert.ok(categoryFn, "Category classifier must be present.");
const classify = new Script(categoryFn + "; catFor").runInNewContext();
for (const [name, expected] of [
 ["Cif Krem Temizleyici 750 ml","temizlik"],
 ["Cappy %100 Elma Suyu Karton Kutu 1 L","icecek"],
 ["Dimes Sıkma Portakal Suyu 250 Ml","icecek"],
 ["Fersan Elma Suyu Konsantresi 340 G","temel-gida"],
 ["Aknaz Yarım Yağlı Eritme Peyniri","sut-kahvalti"],
 ["Hasmandıra Klasik İnek Peyniri 300 G","sut-kahvalti"],
 ["Bind Activit Premium Bulaşık Makinesi Kapsül","temizlik"],
 ["Sparx Winter Bulaşık Makinesi Kapsül","temizlik"],
 ["Lay’s Fırınlanmış Yoğurtu & Mevsim Yeşillikli Süper Boy 110 G","atistirmalik"],
 ["Doritos Twist Cheddar Peyniri Aromalı 115 G","atistirmalik"],
 ["Eti Gong Pops Peynirli Acılı Mısır Patlaği 80 G","atistirmalik"],
 ["Biscolata Stix Sütlü 40 G","atistirmalik"],
 ["Pol's Freeze Fresh Tropikal Muz 20 G","atistirmalik"],
 ["Uno Grissuno Yulaflı Karabuğdaylı 150 G","firin-pastane"],
 ["Aly Taco Shells 135 G","firin-pastane"],
 ["Pesotti Kedidili 200 G","firin-pastane"],
 ["Migros Profiterollü Pasta 580 G","firin-pastane"],
 ["Coquette San Sebastian Cheesecake Kavanozda 180 G","firin-pastane"],
 ["Unİstanbul 3 Yapraklı Yufka 500 G","firin-pastane"],
 ["Çerezza Dev Yer Fıstıklı Mısır Çerezi Parti Boy 145 G","atistirmalik"],
 ["Lay's Klasik Süper Boy 125 G","atistirmalik"],
 ["Pringles Sour Cream and Onion 140 G","atistirmalik"],
 ["Foodry Freeze-Dried Dondurularak Kurutulmuş Mango 17 G","atistirmalik"],
 ["Kellogg's Corn Flakes Mısır Gevreği 400 G","temel-gida"],
 ["Eti Lifalif Kuru Meyveli ve Fındıklı Müsli 350 g","temel-gida"],
 ["Bağdat Zerdeçal Tuzluklu Cam 55 G","temel-gida"],
 ["Fıstıklı Baklava Kg","firin-pastane"],
 ["Sade Açma Adet","firin-pastane"],
 ["Coquette Mozaik Pasta 600 G","firin-pastane"],
 ["Nesfit Kırmızı Meyveli Tam Tahıllı Bar 23,5 G","atistirmalik"],
 ["Weetabix Proteinli Tam Tahıllı Bar 440 G","atistirmalik"],
 ["Ülker Dankek Pöti Meyveli 35 G","atistirmalik"],
 ["Grisini - Susamlı Kg.","firin-pastane"],
 ["Migros Kuru Nane 30 G","temel-gida"],



 ["Untad Çavdar Ekmeği 500 G","firin-pastane"],
 ["Unabella Tortilla Sade 15 Cm 330 G","firin-pastane"],

 ["ROOC Meyve Sebze Bıçağı","ev-yasam"],
 ["Elma","meyve-sebze"],
 ["Taze Domates 1 Kg","meyve-sebze"],
 ["Burcu Rende Domates 685 G","temel-gida"],
 ["Tat Domates Rendesi 685 G","temel-gida"],
 ["TARİŞ KURU İNCİR 250 G","atistirmalik"],
 ["Dr.Oetker Cool Dream Çilek Aromalı 64 G","firin-pastane"],
 ["Ülker Yupo Metre Çilek Aromalı 50 G","atistirmalik"],
 ["Ülker Yupo Eğlenjeli Çilek 80 G","atistirmalik"],
 ["Hero Goodies Çilek Elma Pouch 100 G","bebek"],
 ["Hipp Organik Havuç Fındık Üzümlü Elma Portakallı Tahıl Patlağı 30 G","bebek"],
 ["Elma Aromalı Granül İçecek 300 G","icecek"],
 ["Meyve Suyu 1 L","icecek"],
 ["Çikolatalı Kahve 10'lu","icecek"],
 ["Sütlü Çikolata 80 G","atistirmalik"],
 ["Migros %3 Yağlı Uht Süt 1 L","sut-kahvalti"],
 ["Tahmis Sütlü Toz Menengiç Kahvesi Paket 100 G","icecek"],
 ["Duru Pilavlık Bulgur 1 Kg","temel-gida"],
 ["Pınar Piliç Kroket 430 G","et-balik-sarkuteri"],
 ["SuperFresh Bezelye 450 G","dondurulmus"],
 ["ELİT SIVI KREM AMONYAK","temizlik"],
 ["COLGATE ÇÜRÜKLERE KARŞI KORUMA","kisisel-bakim"]
]) assert.equal(classify(name), expected, "Yanlış kategori: " + name);
const seen=new Set();
for(const [i,o] of offers.entries()){
 const at="offers["+i+"]";
 assert.ok(allowed.has(o.market),at+" market adı geçersiz");
 assert.ok(typeof o.productName==="string"&&o.productName.trim(),at+" ürün adı boş");
 assert.ok(typeof o.price==="number"&&Number.isFinite(o.price)&&o.price>0,at+" fiyat geçersiz");
 assert.equal(o.currency,"TRY",at+" para birimi TRY olmalı");
 assert.ok(["normal","indirimli","kartli","kosullu","paket","aktuel"].includes(o.priceType),at+" fiyat türü geçersiz");
 assert.ok(!Number.isNaN(Date.parse(o.checkedAt)),at+" kontrol tarihi geçersiz");
 const u=new URL(o.sourceUrl);
 assert.equal(u.protocol,"https:",at+" kaynak HTTPS olmalı");
 assert.ok(hosts[o.market].some(h=>u.hostname===h||u.hostname.endsWith("."+h)),at+" kaynak resmî market alan adı değil");
 assert.ok(o.sourceMethod&&o.sourceNote,at+" veri kökeni açıklanmalı");
 assert.ok(["official-page-observed","official-structured-data"].includes(o.verification),at+" doğrulama yöntemi belirtilmeli");
 const k=[o.market,o.productName,o.packSize||"",o.price,o.sourceUrl].join("|");
 assert.ok(!seen.has(k),at+" yinelenen fiyat kaydı");seen.add(k);
}
const automated=offers.filter(o=>String(o.automatedRefresh||"").startsWith("public-"));
const autoKeys=new Set();
for(const o of automated){const k=[o.market,o.sourceSku||o.productName.toLocaleLowerCase("tr")].join("|");assert.ok(!autoKeys.has(k),"Otomatik güncel fiyat yinelenmemeli: "+k);autoKeys.add(k);}
console.log("Kontrol başarılı:",offers.length,"fiyat gözlemi;",automated.length,"otomatik doğrulanmış kayıt;",taxonomy.categories.length,"ana kategori;",registry.retailers.length,"market;",locations.districts.filter(x=>x.provinceId===34).length,"İstanbul ilçesi.");

// Extended catalogue-audit regression tests.
for (const [name, expected] of [["Gurmepack Tavuklu Yemek","gurmepack-yemek"],["Çiçek Buketi","cicek"],["Spiralli Defter 80 Yaprak","kitap-kirtasiye-oyuncak"],["Bluetooth Kulaklık","elektronik"],["Dimes Meyveli İçecek Vişne","icecek"],["Dimes Meyveli İçecek Kayısı","icecek"],["Lavi Meyveli İçecek Vişne","icecek"],["Meysu Meyveli İçecek Vişne","icecek"],["Iff’s Vişne 350 g","dondurulmus"],["Iff’s Böğürtlen 350 g","dondurulmus"],["İnci Biber Dolgulu Yeşil Zeytin","sut-kahvalti"],["Yurdum Közlenmiş Biber","temel-gida"],["Yurdum Közlenmiş Patlıcan","temel-gida"],["Kent Boringer Portakal Aromalı Granül 300 G","icecek"],["Doğadan Form Mango Şeftali Aromalı Avokado Yaprağı 18'li 27 G","icecek"],["Veronelli Lazanya 500 G","temel-gida"],["Pastavilla Junior Sebzeli Uzay Serisi 350G","temel-gida"],["Arbella Plus Glutensiz Burgu 400 G","temel-gida"],["Hazek Zahterli Çörek 400 G","firin-pastane"],["Dr.oetker Dekor Renkli Harfler 20 G","firin-pastane"],["Uno Denge Tam Buğdaylı & Çiya Tohumlu 400 G","firin-pastane"],["Untad Kanepe Sandviç 6'lı 200 G","firin-pastane"],["Elma","meyve-sebze"],["Burcu Rende Domates 685 G","temel-gida"],["Tariş Kuru İncir 250 G","atistirmalik"],["Hero Goodies Çilek Elma Pouch 100 G","bebek"],["Cif Krem Temizleyici 750 ml","temizlik"],["ROOC Meyve Sebze Bıçağı","ev-yasam"],["Çaykur Bardak Poşet Çay 25'li","icecek"],["Migros %3 Yağlı Uht Süt 1 L","sut-kahvalti"]]) assert.equal(classify(name), expected, "Yanlış kategori: " + name);

 
// Category leak regressions found during a full audit of the stored catalogue.
for (const [name, expected] of [
 ["Tada Ankara Tava 220 G","hazir-yemek"],
 ["Sütaş Tava Yoğurt 1 Kg","sut-kahvalti"],
 ["Hasmandıra Tava Tereyağı 350 G","sut-kahvalti"],
 ["Bolez Köylüm Piliç Izgara Tava Kg","et-balik-sarkuteri"],
 ["Sek Çilekli Milkshake Bardak 285 Ml","icecek"],
 ["Danone Süprix Marvel Oyuncak Hediyeli Çilek Aromalı Yoğurt 90 G","sut-kahvalti"],
 ["Ülker Oneo Slims Karpuz 14 G","atistirmalik"],
 ["Biscolata Mood Bardak 125 G","atistirmalik"],
 ["Gorilla Energy Drink Nar Ahududu 500 Ml","icecek"],
 ["Superfresh Ayçiçekyağlı Ton Balığı 2x140 G","et-balik-sarkuteri"],
 ["Superfresh Mısır 200 G","temel-gida"],
 ["Superfresh Garnitür 3 x 200 G","temel-gida"],
 ["Burcu Dilim Mantar Cam Kavanoz 310 G","temel-gida"],
 ["Tada Vegan Zeytinyağlı Ispanak 200 G","hazir-yemek"],
 ["Benante Mango Dik Kenarlı Servis Kasesi","ev-yasam"],
 ["Fo Orman Meyveli Dondurma Sosu 350 G","temel-gida"],
 ["Koska Dondurma Külahı 10'lu 36 G","firin-pastane"],
 ["Elite Organic Powerbank Shot 60 Ml","icecek"]
]) assert.equal(classify(name), expected, "Kategori sızıntısı: " + name);
