import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const html = fs.readFileSync("index.html", "utf8");
const inlineScripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map((match) => match[1])
  .filter((code) => code.trim());
assert.ok(inlineScripts.length > 0, "index.html must contain its application script");
inlineScripts.forEach((code, index) => {
  new vm.Script(code, { filename: "index.html:inline-script-" + (index + 1) });
});

function extractFunction(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, "Could not find function: " + startMarker);
  return html.slice(start, end).trim();
}

const classifierSource = extractFunction("function catFor(n){", "\nfunction renderCategoryList");
const catFor = vm.runInNewContext(classifierSource + "\ncatFor", {});
const cases = [
  ["Dimes Meyveli İçecek Vişne", "icecek"],
  ["Dimes Meyveli İçecek Kayısı", "icecek"],
  ["Lavi Meyveli İçecek Vişne", "icecek"],
  ["Meysu Meyveli İçecek Vişne", "icecek"],
  ["Iff’s Vişne 350 g", "dondurulmus"],
  ["Iff’s Böğürtlen 350 g", "dondurulmus"],
  ["İnci Biber Dolgulu Yeşil Zeytin", "sut-kahvalti"],
  ["Yurdum Közlenmiş Biber", "temel-gida"],
  ["Yurdum Közlenmiş Patlıcan", "temel-gida"],
  ["Nescafe 3ü1 Arada Ice Choco Çikolata Aromalı 10,6 G", "icecek"],
  ["L'or Çikolata Aromalı Kapsül Kahve 10'lu 52 G", "icecek"],
  ["Eti Çikolatalı Gofret 29 G", "atistirmalik"],
  ["Eti Browni Gold Kakaolu", "atistirmalik"],
  ["Nestle Bitter Çikolata", "atistirmalik"],
  ["Dr.Oetker Sıcak Çikolata 252 G", "icecek"],
  ["Burcu Rende Domates 685 G", "temel-gida"],
  ["Tat Domates Rendesi 685 G", "temel-gida"],
  ["TARİŞ KURU İNCİR 250 G", "atistirmalik"],
  ["Dr.Oetker Cool Dream Çilek Aromalı 64 G", "firin-pastane"],
  ["Ülker Yupo Metre Çilek Aromalı 50 G", "atistirmalik"],
  ["Ülker Yupo Eğlenjeli Çilek 80 G", "atistirmalik"],
  ["Hero Goodies Çilek Elma Pouch 100 G", "bebek"],
  ["Hipp Organik Havuç Fındık Üzümlü Elma Portakallı Tahıl Patlağı 30 G", "bebek"],
  ["Migros %3 Yağlı Uht Süt 1 L", "sut-kahvalti"],
  ["Tahmis Sütlü Toz Menengiç Kahvesi Paket 100 G", "icecek"],
  ["Duru Pilavlık Bulgur 1 Kg", "temel-gida"],
  ["Pınar Piliç Kroket 430 G", "et-balik-sarkuteri"],
  ["SuperFresh Bezelye 450 G", "dondurulmus"],
  ["ELİT SIVI KREM AMONYAK", "temizlik"],
  ["COLGATE ÇÜRÜKLERE KARŞI KORUMA", "kisisel-bakim"],
  ["Cif Limonlu Yüzey Temizleyici", "temizlik"],
  ["Cif Limonlu Krem Temizleyici", "temizlik"],
  ["Taze Elma Starking 1 Kg", "meyve-sebze"],
  ["Hipp Organik Elma ve Muz Püresi 190 G", "bebek"],
  ["Migros Domates Püresi 700 G", "temel-gida"],
  ["TK Anadolu Elma Sirkesi 750 Ml", "temel-gida"],
["Tamek Acı Biber Salçası 540 G","temel-gida"],
  ["Tamek Tatlı Biber Salçası 540 G","temel-gida"],
  ["Tat Doğranmış Domates 400 G","temel-gida"],
  ["Demko Doğranmış Domates 400 G","temel-gida"],
  ["Taze Domates 1 Kg","meyve-sebze"],
  ["Taze Biber 500 G","meyve-sebze"],
  ["Peysan Tam Yağlı Tava Peyniri","sut-kahvalti"],
["Kayseri Şeker Organik Kristal Şeker 500 G","temel-gida"],
["Dr.Oetker Wolke Limonlu Kek Karışımı 430 G","firin-pastane"],
["Pakmaya Muzlu Puding 117 G","firin-pastane"],
["Dr.Oetker Krem Şanti","firin-pastane"],
["Hünnap Keçi Sütlü Bebe Bisküvisi 400 G","bebek"],
["Hero Goodies Bisküvi - Muz - Portakal Pouch 100 G","bebek"],
["Hero Goodies Çilek Kakao Meyve Bar 30 G","bebek"],
["Hipp Organik Elmalı İçecek 200 Ml","bebek"],
["SuperFresh Bezelye 450 G","dondurulmus"],
["ROOC MEYVE SEBZE BIÇAĞI","ev-yasam"],
["Çaykur Bardak Poşet Çay 25'li","icecek"],
["Burcu Rende Domates 685 G","temel-gida"],
["Tariş Kuru İncir 250 G","atistirmalik"],
  ["Cif Limonlu Krem Temizleyici 750 Ml","temizlik"],
  ["Cif Meyve Sebze Yüzey Temizleyici","temizlik"],
  ["Domates Salçası 700 G","temel-gida"],
  ["Tamek Tatlı Biber Salçası 540 G","temel-gida"],
  ["Elma Sirkesi 750 Ml","temel-gida"],
  ["Cappy Meyveli İçecek Vişne 1 L","icecek"],
  ["Dimes Meyveli İçecek Kayısı 1 L","icecek"],
  ["Powerbank 10000 mAh","elektronik"]
];
for (const [name, expected] of cases) {
  assert.equal(catFor(name), expected, "Wrong category for: " + name);
}

const brandSource = extractFunction("function brandForDisplay(o){", "\nfunction hasVerifiedMarketImage");
const brandForDisplay = vm.runInNewContext(brandSource + "\nbrandForDisplay", {});
assert.equal(brandForDisplay({ productName: "ETİ PİZZA KRAKER" }), "Eti");
assert.equal(brandForDisplay({ productName: "TK ANADOLU ELMA SİRKESİ" }), "TK Anadolu");
assert.equal(brandForDisplay({ productName: "CIF LIMONLU TEMIZLEYICI" }), "Cif");
assert.ok(html.includes("Marka: <b>"), "Product cards must show brand");
assert.ok(html.includes("Market: <b>"), "Product cards must show retailer");
assert.ok(!html.includes("iconFor") && !html.includes('class="p-icon"'), "Product cards must never substitute emoji or generic icons for product photos");
const imageSource = extractFunction("function hasVerifiedMarketImage(o){", "\nfunction renderProducts");
const hasVerifiedMarketImage = vm.runInNewContext(imageSource + "\nhasVerifiedMarketImage", {URL});
assert.equal(hasVerifiedMarketImage({market:"Migros",imageUrl:"https://images.migrosone.com/products/milk.jpg"}), true);
assert.equal(hasVerifiedMarketImage({market:"Migros",imageUrl:"https://random.example/chocolate.jpg"}), false);
assert.equal(hasVerifiedMarketImage({market:"BİM",imageUrl:"https://cdn1.bim.com.tr/uploads/milk.webp"}), true);
assert.equal(hasVerifiedMarketImage({market:"BİM",imageUrl:"https://images.migrosone.com/products/milk.jpg"}), false);
assert.equal(hasVerifiedMarketImage({market:"Tarım Kredi",imageUrl:""}), false);


const matchSource = extractFunction("function searchNorm(value){", "\nfunction renderProducts");
const matchFns = vm.runInNewContext(matchSource + "\n({searchMatches,poultryType,equivalentOffer})", {brandForDisplay: () => ""});
assert.equal(matchFns.searchMatches("tavuk", {productName:"Banvit Piliç Gövde Tavuk",market:"BİM",packSize:"1 Kg"}), true);
assert.equal(matchFns.searchMatches("piliç", {productName:"E.S.K GÖVDE TAVUK",market:"Tarım Kredi"}), true);
assert.equal(matchFns.searchMatches("tavuk", {productName:"Knorr Kremalı Tavuk Çorbası",market:"Migros"}), false);
assert.equal(matchFns.searchMatches("tavuk", {productName:"Pakmaya Tavuk Göğsü 130 G",market:"Migros"}), false);
assert.equal(matchFns.poultryType("E.S.K GÖVDE TAVUK"), "whole");
assert.equal(matchFns.poultryType("Tavuk Göğüs 1 Kg"), "breast");
assert.equal(matchFns.equivalentOffer(
  {market:"Tarım Kredi",productName:"E.S.K GÖVDE TAVUK"},
  {market:"BİM",productName:"Banvit GÖVDE PİLİÇ"}
), true);
assert.equal(matchFns.equivalentOffer(
  {market:"Migros",productName:"Pınar Piliç Kroket 430 G"},
  {market:"BİM",productName:"Banvit Tavuk Topları 1000 G"}
), false);

console.log("Validated " + inlineScripts.length + " inline script(s), " + cases.length + " category cases, brand fallbacks, and product-card retailer/brand labels.");
