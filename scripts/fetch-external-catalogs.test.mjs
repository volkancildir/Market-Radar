import test from "node:test";
import assert from "node:assert/strict";
import { extractApiRows, normalizeGetirProduct } from "./fetch-external-catalogs.mjs";

test("extracts Getir API product rows", () => {
  const rows = extractApiRows({ ok: true, data: { results: [{ product_id: "abc", title: "Süt" }] } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Süt");
});

test("keeps Getir and GetirBüyük as separate price lists", () => {
  const product = { product_id: "123", title: "Kuzeyden Su", brand: { name: "Kuzeyden" }, size: "24 x 500 ml", price: 473.99, original_price: 695.76, currency: "TRY", url: "https://getir.com/urun/123/" };
  const getir = normalizeGetirProduct(product, "getir", "2026-12-03T00:00:00.000Z");
  const buyuk = normalizeGetirProduct({ ...product, price: 487.5 }, "buyuk", "2026-12-03T00:00:00.000Z");
  assert.equal(getir.market, "Getir");
  assert.equal(buyuk.market, "GetirBüyük");
  assert.notEqual(getir.id, buyuk.id);
  assert.equal(getir.priceType, "indirimli");
  assert.equal(getir.packSize, "24 x 500 ml");
});

test("rejects missing names, invalid prices and non-TRY products", () => {
  assert.equal(normalizeGetirProduct({ title: "Süt", price: 0 }, "getir"), null);
  assert.equal(normalizeGetirProduct({ title: "Süt", price: 10, currency: "USD" }, "getir"), null);
  assert.equal(normalizeGetirProduct({ title: "", price: 10 }, "getir"), null);
});

test("does not trust external product URLs", () => {
  const offer = normalizeGetirProduct({ product_id: "123", title: "Süt", price: 10, url: "https://evil.example/item" }, "getir");
  assert.equal(new URL(offer.sourceUrl).hostname, "getir.com");
});
