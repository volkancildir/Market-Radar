import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const registry = await readJson("data/source-registry.json");
const offers = await readJson("data/offers.json");
const locations = await readJson("data/locations.json");
const taxonomy = await readJson("data/categories.json");

const allowedMarkets = new Set(["Migros", "CarrefourSA", "A101", "ŞOK", "BİM", "Happy Center", "Bizim Toptan", "Tarım Kredi"]);
const officialHosts = {
  "ŞOK": ["sokmarket.com.tr", "www.sokmarket.com.tr"],
  "A101": ["a101.com.tr", "www.a101.com.tr"],
  "BİM": ["bim.com.tr", "www.bim.com.tr"],
  "Migros": ["migros.com.tr", "www.migros.com.tr"],
  "CarrefourSA": ["carrefoursa.com", "www.carrefoursa.com"],
  "Happy Center": ["happycenter.com.tr", "www.happycenter.com.tr"],
  "Bizim Toptan": ["bizimtoptan.com.tr", "www.bizimtoptan.com.tr"],
  "Tarım Kredi": ["tkkoop.com.tr", "www.tkkoop.com.tr"]
};

assert.equal(registry.retailers.length, 8, "Kaynak kaydında sekiz market bulunmalı.");
assert.ok(Array.isArray(offers), "data/offers.json bir dizi olmalı.");
assert.equal(locations.provinces.length, 81, "Konum verisinde 81 il bulunmalı.");
assert.equal(locations.districts.length, 973, "Konum verisinde 973 ilçe bulunmalı.");
assert.ok(Array.isArray(taxonomy.categories) && taxonomy.categories.length >= 10, "Ürün kategori ağacı eksik.");
const categoryIds = new Set();
const subcategoryIds = new Set();
let productTypeCount = 0;
for (const category of taxonomy.categories) {
  assert.ok(!categoryIds.has(category.id), `Tekrarlanan kategori: ${category.id}`); categoryIds.add(category.id);
  for (const subcategory of category.subcategories) {
    assert.ok(!subcategoryIds.has(category.id + "/" + subcategory.id), `Tekrarlanan alt kategori: ${subcategory.id}`); subcategoryIds.add(category.id + "/" + subcategory.id);
    assert.ok(Array.isArray(subcategory.types) && subcategory.types.length > 0, `Ürün tipi eksik: ${subcategory.name}`);
    productTypeCount += subcategory.types.length;
  }
}
assert.ok(productTypeCount >= 200, "Ürün tipi taksonomisi eksik.");
const provinceIds = new Set(locations.provinces.map((province) => province.id));
assert.equal(provinceIds.size, 81, "İl kimlikleri benzersiz olmalı.");
for (const district of locations.districts) {
  assert.ok(provinceIds.has(district.provinceId), `İlçenin ili bulunamadı: ${district.name}`);
}

for (const market of allowedMarkets) {
  const entry = registry.retailers.find((item) => item.name === market);
  assert.ok(entry, `Kaynak kaydı eksik: ${market}`);
  assert.ok(entry.officialUrl, `Resmî adres eksik: ${market}`);
}

const seen = new Set();
for (const [index, offer] of offers.entries()) {
  const at = `offers[${index}]`;
  assert.ok(allowedMarkets.has(offer.market), `${at}: bilinmeyen market`);
  assert.equal(offer.isDemo, false, `${at}: demo kayıt yayımlanamaz`);
  assert.ok(Object.hasOwn(offer, "sourceProductId"), `${at}: sourceProductId alanı zorunlu`);
  assert.ok(offer.sourceProductId === null || typeof offer.sourceProductId === "string", `${at}: sourceProductId geçersiz`);
  assert.equal(offer.currency, "TRY", `${at}: para birimi TRY olmalı`);
  assert.equal(typeof offer.productName, "string");
  assert.ok(offer.productName.trim(), `${at}: ürün adı boş`);
  assert.equal(typeof offer.price, "number");
  assert.ok(Number.isFinite(offer.price) && offer.price >= 0, `${at}: fiyat geçersiz`);
  assert.ok(["online", "in_store", "campaign", "conditional_campaign", "unknown"].includes(offer.priceType), `${at}: fiyat türü geçersiz`);
  assert.ok(typeof offer.checkedAt === "string" && !Number.isNaN(Date.parse(offer.checkedAt)), `${at}: kontrol zamanı geçersiz`);
  assert.ok(typeof offer.sourceUrl === "string", `${at}: kaynak URL zorunlu`);
  const url = new URL(offer.sourceUrl);
  assert.equal(url.protocol, "https:", `${at}: kaynak HTTPS olmalı`);
  assert.ok(officialHosts[offer.market].includes(url.hostname), `${at}: kaynak marketin resmî alan adı değil`);
  if (offer.barcode) assert.match(offer.barcode, /^[0-9]{8,14}$/, `${at}: barkod biçimi geçersiz`);
  if (offer.priceType === "conditional_campaign") {
    assert.ok(offer.campaignCondition?.trim(), `${at}: koşullu kampanyanın şartı yazılmalı`);
  }
  const identity = [offer.market, offer.sourceProductId || offer.barcode || offer.sourceUrl, offer.province ?? "", offer.district ?? "", offer.storeId ?? ""].join("|");
  assert.ok(!seen.has(identity), `${at}: aynı mağaza/ürün/bölge kaydı tekrarlanmış`);
  seen.add(identity);
}

console.log(`Veri kontrolü başarılı: ${offers.length} doğrulanmış teklif.`);
