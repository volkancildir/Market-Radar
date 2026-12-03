import test from "node:test";
import assert from "node:assert/strict";
import { extractApiRows, normalizeGetirProduct, normalizeRetailerProduct } from "./fetch-external-catalogs.mjs";

test("extracts API product rows", () => {
  const rows = extractApiRows({ ok: true, data: { results: [{ product_id: "abc", title: "Süt" }] } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Süt");
});

test("keeps Getir and GetirBüyük as separate price lists", () => {
  const product = { product_id: "123", title: "Kuzeyden Su", brand: { name: "Kuzeyden" }, size: "24 x 500 ml", price: 473.99, original_price: 695.76, currency: "TRY", url: "https://getir.com/urun/123/" };
  const getir = normalizeGetirProduct(product, "getir", "2026-12-03T00:00:00.000Z", "full");
  const buyuk = normalizeGetirProduct({ ...product, price: 487.5 }, "buyuk", "2026-12-03T00:00:00.000Z", "full");
  assert.equal(getir.market, "Getir");
  assert.equal(buyuk.market, "GetirBüyük");
  assert.notEqual(getir.id, buyuk.id);
  assert.equal(getir.priceType, "indirimli");
  assert.equal(getir.packSize, "24 x 500 ml");
});

test("keeps CarrefourSA Kart price separate from shelf price", () => {
  const rows = normalizeRetailerProduct("CarrefourSA", {
    product_id: "30216932", title: "Muratbey Burgu Peynir kg",
    brand: { name: "MURATBEY" }, price: 899, member_price: 699.95,
    currency: "TRY", url: "https://www.carrefoursa.com/muratbey-p-30216932"
  }, "2026-12-03T00:00:00.000Z");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].price, 899);
  assert.equal(rows[1].price, 699.95);
  assert.equal(rows[1].priceType, "kartli");
});

test("keeps A101 basket condition as a separate conditional price", () => {
  const rows = normalizeRetailerProduct("A101", {
    product_id: "12002661", title: "Torku Peynir 1 Kg", price: 599,
    basket_offer: { price: 409, condition: "10 TL ve üzeri alışveriş" },
    currency: "TRY", url: "https://www.a101.com.tr/kapida/peynir_p-12002661"
  }, "2026-12-03T00:00:00.000Z");
  assert.equal(rows.length, 2);
  assert.equal(rows[1].price, 409);
  assert.equal(rows[1].priceType, "kosullu");
  assert.match(rows[1].sourceNote, /10 TL ve üzeri/);
});

test("rejects missing names, invalid prices and non-TRY products", () => {
  assert.equal(normalizeGetirProduct({ title: "Süt", price: 0 }, "getir"), null);
  assert.equal(normalizeGetirProduct({ title: "Süt", price: 10, currency: "USD" }, "getir"), null);
  assert.equal(normalizeGetirProduct({ title: "", price: 10 }, "getir"), null);
  assert.deepEqual(normalizeRetailerProduct("ŞOK", { title: "Peynir", price: 0 }), []);
});

test("rejects untrusted product URLs and falls back to the official shop domain", () => {
  const offer = normalizeGetirProduct({ product_id: "123", title: "Süt", price: 10, url: "https://evil.example/item" }, "getir");
  assert.equal(new URL(offer.sourceUrl).hostname, "getir.com");
});
