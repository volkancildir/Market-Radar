import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const API_BASE = "https://api.reefapi.com/getir/v1";
const API_KEY = process.env.REEFAPI_KEY ?? "";
const FETCH_MODE = process.env.FETCH_MODE === "incremental" ? "incremental" : "full";
const SERVICES = [
  { key: "getir", market: "Getir" },
  { key: "buyuk", market: "GetirBüyük" }
];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function extractApiRows(payload) {
  const data = payload?.data ?? payload ?? {};
  for (const candidate of [data.results, data.products, data.items, data.rows, data.category?.products]) {
    if (Array.isArray(candidate)) return candidate;
  }
  if (Array.isArray(data)) return data;
  return [];
}

function getPrice(value) {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 && n < 1e7 ? n : null;
}
function getBrand(value) {
  if (typeof value === "string") return value.trim() || null;
  if (value && typeof value === "object") return value.name ?? value.title ?? null;
  return null;
}
function trustedGetirUrl(value, productId, service) {
  try {
    const u = new URL(value);
    if (u.protocol === "https:" && (u.hostname === "getir.com" || u.hostname.endsWith(".getir.com"))) return u.href;
  } catch {}
  if (!productId) return "https://getir.com/";
  return service === "buyuk"
    ? `https://getir.com/buyuk/urun/${encodeURIComponent(productId)}/`
    : `https://getir.com/urun/${encodeURIComponent(productId)}/`;
}

export function normalizeGetirProduct(product, service, checkedAt = new Date().toISOString()) {
  const name = String(product?.title ?? product?.name ?? product?.short_name ?? "").replace(/\\s+/g, " ").trim();
  const productId = String(product?.product_id ?? product?.id ?? "").trim();
  const price = getPrice(product?.price ?? product?.current_price);
  const currency = String(product?.currency ?? "TRY").toUpperCase();
  if (name.length < 3 || !price || currency !== "TRY") return null;
  const originalPrice = getPrice(product?.original_price ?? product?.struck_price ?? product?.old_price);
  const market = service === "buyuk" ? "GetirBüyük" : "Getir";
  const image = typeof product?.image === "string" ? product.image : Array.isArray(product?.images) ? product.images.find(x => typeof x === "string") : null;
  const category = typeof product?.category === "string" ? product.category : product?.category?.name ?? null;
  const subcategory = typeof product?.subcategory === "string" ? product.subcategory : product?.subcategory?.name ?? null;
  return {
    id: `external-getir-${service}-${productId || Buffer.from(name.toLocaleLowerCase("tr")).toString("base64url").slice(0, 20)}`,
    market,
    productName: name,
    packSize: product?.size ?? product?.pack_size ?? null,
    sourceSku: productId || null,
    barcode: product?.barcode ?? product?.gtin ?? null,
    brand: getBrand(product?.brand),
    imageUrl: image,
    price,
    originalPrice: originalPrice && originalPrice > price ? originalPrice : null,
    currency: "TRY",
    priceType: originalPrice && originalPrice > price ? "indirimli" : "normal",
    sourceUrl: trustedGetirUrl(product?.url, productId, service),
    checkedAt,
    region: "Getir herkese açık katalog fiyatı; teslimat adresi/şube fiyatı doğrulanmadı",
    district: null,
    sourceMethod: FETCH_MODE === "incremental" ? "reefapi-getir-deals" : "reefapi-getir-category",
    sourceNote: "ReefAPI üzerinden alınan Getir herkese açık katalog verisi; Getir'in resmî API'si değildir. Adrese özel fiyat ve stok bilgisi doğrulanmadı.",
    priceObservedAt: checkedAt,
    lastSeenAt: checkedAt,
    verification: "third-party-public-catalogue",
    automatedRefresh: "reefapi-public-catalogue",
    category,
    subcategory,
    unitPrice: getPrice(product?.unit_price),
    unitPriceUnit: product?.unit_price_unit ?? null,
    discountPercent: getPrice(product?.discount_percent),
    stockStatus: null
  };
}

async function apiPost(endpoint, body) {
  const response = await fetch(`${API_BASE}/${endpoint}`, {
    method: "POST",
    headers: { "x-api-key": API_KEY, "content-type": "application/json", "accept": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.ok === false) {
    const message = payload?.error?.message ?? payload?.error ?? `HTTP ${response.status}`;
    throw new Error(String(message).slice(0, 500));
  }
  return payload;
}

async function fetchService(service) {
  const rows = [];
  const errors = [];
  let calls = 0;
  if (FETCH_MODE === "incremental") {
    const payload = await apiPost("deals", { service: service.key, page: 1, page_size: 200 });
    calls++;
    rows.push(...extractApiRows(payload));
    return { rows, errors, calls, categories: 0, mode: "deals-first-page" };
  }

  const categoryPayload = await apiPost("categories", { service: service.key });
  calls++;
  const data = categoryPayload.data ?? {};
  const categories = Array.isArray(data.categories) ? data.categories
    : Array.isArray(data.results) ? data.results
    : Array.isArray(data.items) ? data.items
    : Array.isArray(data) ? data : [];
  if (!categories.length) throw new Error("Kategori ağacı boş veya API yanıt şeması değişmiş.");
  for (const category of categories) {
    const categoryId = category.id ?? category.slug ?? category.name;
    if (!categoryId) continue;
    let page = 1;
    let pageCount = 1;
    while (page <= pageCount && page <= 30) {
      try {
        const payload = await apiPost("category", { service: service.key, category: categoryId, page, page_size: 200 });
        calls++;
        rows.push(...extractApiRows(payload));
        const meta = payload.data?.pagination ?? payload.data?.meta ?? payload.meta ?? payload.data ?? {};
        pageCount = Number(meta.page_count ?? meta.pageCount ?? meta.total_pages ?? 1) || 1;
      } catch (error) {
        errors.push({ category: category.name ?? String(categoryId), page, error: String(error.message ?? error) });
        break;
      }
      page++;
      if (page <= pageCount) await sleep(250);
    }
  }
  return { rows, errors, calls, categories: categories.length, mode: "all-categories" };
}

async function main() {
const checkedAt = new Date().toISOString();
const report = {
  checkedAt,
  strategy: FETCH_MODE === "incremental" ? "getir-deals-refresh" : "getir-full-category-catalogue",
  provider: "ReefAPI",
  officialProvider: false,
  sources: []
};
let offers = [];
try { offers = JSON.parse(await readFile("data/offers.json", "utf8")); } catch {}
if (!Array.isArray(offers)) offers = [];

if (!API_KEY) {
  report.sources = SERVICES.map(service => ({
    id: `getir-${service.key}`, market: service.market, status: "missing_api_key",
    note: "GitHub Actions Secrets içine REEFAPI_KEY eklenince veri çekimi etkinleşir."
  }));
} else {
  for (const service of SERVICES) {
    const row = { id: `getir-${service.key}`, market: service.market, status: "started", calls: 0, categories: 0, productsFound: 0, errors: [] };
    try {
      const result = await fetchService(service.key);
      row.calls = result.calls;
      row.categories = result.categories;
      row.errors = result.errors;
      const normalized = result.rows.map(product => normalizeGetirProduct(product, service.key, checkedAt)).filter(Boolean);
      row.productsFound = normalized.length;
      row.apiRowsReceived = result.rows.length;
      row.mode = result.mode;
      const map = new Map(offers.map((offer, index) => [`${offer.market}|${offer.sourceSku || offer.productName}`, index]));
      for (const incoming of normalized) {
        const key = `${incoming.market}|${incoming.sourceSku || incoming.productName}`;
        const index = map.get(key);
        if (index == null) {
          map.set(key, offers.length);
          offers.push(incoming);
          row.newRecords = (row.newRecords ?? 0) + 1;
        } else {
          const existing = offers[index];
          if (existing.price !== incoming.price) {
            incoming.previousPrice = existing.price;
            incoming.priceChangedAt = checkedAt;
          }
          offers[index] = { ...existing, ...incoming };
          row.updatedRecords = (row.updatedRecords ?? 0) + 1;
        }
      }
      row.status = normalized.length ? "products_extracted" : "no_verified_products";
      row.note = "Getir ve GetirBüyük ayrı fiyat listeleri olarak kaydedildi; bölgesel fiyat ve stok ayrıca doğrulanmadı.";
    } catch (error) {
      row.status = "source_unavailable";
      row.errors.push({ error: String(error.message ?? error) });
    }
    report.sources.push(row);
  }
  const unique = new Map();
  for (const offer of offers) {
    const key = offer.market + "|" + (offer.sourceSku || String(offer.productName).toLocaleLowerCase("tr").replace(/\\s+/g, " ").trim());
    const previous = unique.get(key);
    if (!previous || Date.parse(offer.checkedAt ?? 0) >= Date.parse(previous.checkedAt ?? 0)) unique.set(key, offer);
  }
  offers = [...unique.values()];
  await writeFile("data/offers.json", JSON.stringify(offers, null, 2) + "\n");
}
await writeFile("data/external-fetch-report.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));

}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
