import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { normalizeProductImage } from "./product-images.mjs";

const API_BASE = "https://api.reefapi.com";
const API_KEY = process.env.REEFAPI_KEY ?? "";
const MAVIAPI_KEY = process.env.MAVIAPI_KEY ?? "";
const FETCH_MODE = "full";
const FULL_SYNC_HOURS = Math.max(6, Number(process.env.REEFAPI_FULL_SYNC_HOURS || 24));
const SERVICES = [];
const SEARCH_TERMS = [
  "süt","laktozsuz süt","UHT süt","yoğurt","süzme yoğurt","meyveli yoğurt","kefir","ayran","peynir","beyaz peynir","kaşar peynir","lor peyniri","labne","tereyağı","margarin","krema","yumurta",
  "tavuk","tavuk göğsü","tavuk but","kanat","hindi","kıyma","dana eti","sucuk","salam","sosis","pastırma","balık","ton balığı",
  "elma","muz","portakal","mandalina","limon","domates","salatalık","biber","patates","soğan","havuç","marul","yeşillik","mantar",
  "ekmek","tost ekmeği","lavaş","yufka","simit","poğaça","un","pirinç","bulgur","mercimek","nohut","fasulye","makarna","erişte","yulaf","gevrek","müsli",
  "ayçiçek yağı","zeytinyağı","şeker","tuz","salça","ketçap","mayonez","sos","sirke","baharat","reçel","bal","tahin","pekmez","zeytin",
  "dondurulmuş sebze","dondurulmuş patates","pizza","mantı","börek","dondurma","bisküvi","gofret","çikolata","şekerleme","cips","kraker","kuruyemiş","kuru meyve","kek","pasta",
  "su","maden suyu","soda","meyve suyu","gazlı içecek","soğuk çay","kahve","Türk kahvesi","filtre kahve","çay","bitki çayı","enerji içeceği",
  "deterjan","bulaşık deterjanı","çamaşır deterjanı","yumuşatıcı","yüzey temizleyici","bulaşık makinesi tableti","çamaşır suyu","tuvalet kağıdı","kağıt havlu","peçete",
  "şampuan","duş jeli","diş macunu","diş fırçası","sabun","deodorant","ıslak mendil","bebek bezi","bebek maması","kedi maması","köpek maması","kedi kumu"
];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function extractApiRows(payload) {
  const data = payload?.data ?? payload ?? {};
  for (const candidate of [data.results, data.products, data.items, data.rows, data.category?.products]) {
    if (Array.isArray(candidate)) return candidate;
  }
  return Array.isArray(data) ? data : [];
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
function getPack(product) {
  const direct = product?.size ?? product?.pack_size ?? product?.package_size ?? product?.net_quantity ?? product?.netQuantity;
  if (direct) return String(direct);
  const name = String(product?.title ?? product?.name ?? "");
  return name.match(/\b\d+(?:[.,]\d+)?\s?(?:kg|gr|g|ml|lt|l|adet|'li|lı)\b/i)?.[0] ?? null;
}
function safeOfficialUrl(value, market, productId) {
  const hosts = {
    "A101": ["a101.com.tr", "www.a101.com.tr"],
    "CarrefourSA": ["carrefoursa.com", "www.carrefoursa.com"],
    "ŞOK": ["sokmarket.com.tr", "www.sokmarket.com.tr"],
    "Getir": ["getir.com", "www.getir.com"],
    "GetirBüyük": ["getir.com", "www.getir.com"]
  };
  try {
    const u = new URL(value);
    if (u.protocol === "https:" && hosts[market]?.includes(u.hostname)) return u.href;
  } catch {}
  if (market === "Getir" && productId) return `https://getir.com/urun/${encodeURIComponent(productId)}/`;
  if (market === "GetirBüyük" && productId) return `https://getir.com/buyuk/urun/${encodeURIComponent(productId)}/`;
  const root = market === "A101" ? "https://www.a101.com.tr/kapida"
    : market === "CarrefourSA" ? "https://www.carrefoursa.com/"
    : market === "ŞOK" ? "https://www.sokmarket.com.tr/"
    : "https://getir.com/";
  return root;
}
function makeOffer({ market, product, price, priceType, originalPrice, suffix = "", sourceMethod, checkedAt, condition = null }) {
  const productId = String(product?.product_id ?? product?.id ?? product?.sku ?? "").trim();
  const name = String(product?.title ?? product?.name ?? product?.short_name ?? "").replace(/\s+/g, " ").trim();
  const numericPrice = getPrice(price);
  if (name.length < 3 || !numericPrice || String(product?.currency ?? "TRY").toUpperCase() !== "TRY") return null;
  const image = product?.image ?? product?.image_url ?? product?.thumbnail ?? product?.thumbnail_url ?? product?.main_image ?? product?.images ?? null;
  const sourceSku = productId ? productId + suffix : null;
  const category = typeof product?.category === "string" ? product.category : product?.category?.name ?? null;
  const sourceUrl = safeOfficialUrl(product?.url ?? product?.product_url, market, productId);
  const scope = product?.store_id ?? product?.store_code ?? product?.store?.store_id ?? null;
  return {
    id: "external-" + market.toLocaleLowerCase("tr").replace(/[^a-z0-9]+/g, "-") + "-" + (sourceSku || Buffer.from(name.toLocaleLowerCase("tr")).toString("base64url").slice(0, 20)),
    market, productName: name, packSize: getPack(product), sourceSku,
    barcode: product?.barcode ?? product?.ean ?? product?.gtin ?? product?.gtin13 ?? null,
    brand: getBrand(product?.brand), imageUrl: normalizeProductImage(image, sourceUrl),
    price: numericPrice, originalPrice: getPrice(originalPrice) && getPrice(originalPrice) > numericPrice ? getPrice(originalPrice) : null,
    currency: "TRY", priceType,
    sourceUrl, checkedAt, priceObservedAt: checkedAt, lastSeenAt: checkedAt,
    region: market === "ŞOK" ? "ŞOK API varsayılan çevrimiçi mağazası; mağaza kodu kayıtta" : "Herkese açık çevrimiçi katalog; adres/şube fiyatı ayrıca doğrulanmadı",
    district: null, storeCode: scope,
    sourceMethod, sourceProvider: "ReefAPI",
    sourceNote: "ReefAPI üzerinden alınan herkese açık katalog verisi; marketin resmî API'si veya marketle ortaklık değildir. " + (condition ? "Koşul: " + condition + ". " : "") + "Bölge ve stok kapsamı kaynak notunda belirtilmiştir.",
    verification: "third-party-public-catalogue", automatedRefresh: "reefapi-public-catalogue",
    category, unitPrice: getPrice(product?.unit_price), unitPriceUnit: product?.unit_price_unit ?? null,
    stockStatus: product?.availability ?? (typeof product?.in_stock === "boolean" ? (product.in_stock ? "in_stock" : "out_of_stock") : null)
  };
}

export function normalizeGetirProduct(product, service, checkedAt = new Date().toISOString(), mode = FETCH_MODE) {
  const market = service === "buyuk" ? "GetirBüyük" : "Getir";
  const price = getPrice(product?.price ?? product?.current_price);
  const original = getPrice(product?.original_price ?? product?.struck_price ?? product?.old_price);
  const base = makeOffer({ market, product, price, priceType: original && original > price ? "indirimli" : "normal", originalPrice: original, sourceMethod: mode === "incremental" ? "reefapi-getir-deals" : "reefapi-getir-category", checkedAt });
  if (!base) return null;
  base.sourceNote = "ReefAPI üzerinden alınan Getir herkese açık katalog fiyatı; Getir'in resmî API'si değildir. Adrese özel fiyat ve stok bilgisi doğrulanmadı.";
  base.discountPercent = getPrice(product?.discount_percent);
  base.unitPrice = getPrice(product?.unit_price);
  base.unitPriceUnit = product?.unit_price_unit ?? null;
  return base;
}

export function normalizeRetailerProduct(market, product, checkedAt = new Date().toISOString()) {
  const price = getPrice(product?.price ?? product?.shelf_price);
  const original = getPrice(product?.price_before_discount ?? product?.original_price ?? product?.struck_price);
  const sourceMethod = "reefapi-" + market.toLocaleLowerCase("tr").replace(/[^a-z0-9]+/g, "-") + "-search";
  const main = makeOffer({ market, product, price, priceType: original && original > price ? "indirimli" : "normal", originalPrice: original, sourceMethod, checkedAt });
  if (!main) return [];
  const output = [main];
  if (market === "CarrefourSA") {
    const memberPrice = getPrice(product?.member_price);
    if (memberPrice && memberPrice < price) {
      const member = makeOffer({ market, product, price: memberPrice, priceType: "kartli", originalPrice: price, suffix: ":member", sourceMethod: "reefapi-carrefoursa-member-price", checkedAt, condition: product?.member_price_condition ?? "CarrefourSA Kart" });
      if (member) output.push(member);
    }
  }
  if (market === "A101") {
    const basket = getPrice(product?.basket_offer?.price);
    if (basket && basket < price) {
      const conditional = makeOffer({ market, product, price: basket, priceType: "kosullu", originalPrice: price, suffix: ":basket", sourceMethod: "reefapi-a101-basket-offer", checkedAt, condition: product?.basket_offer?.condition ?? "Sepet koşulu" });
      if (conditional) output.push(conditional);
    }
    const multi = getPrice(product?.multi_buy?.price_per_item ?? product?.multi_buy?.unit_price);
    if (multi && multi < price) {
      const conditional = makeOffer({ market, product, price: multi, priceType: "paket", originalPrice: price, suffix: ":multi", sourceMethod: "reefapi-a101-multi-buy", checkedAt, condition: product?.multi_buy?.condition ?? "Çok al az öde" });
      if (conditional) output.push(conditional);
    }
  }
  return output;
}

async function apiPost(path, body) {
  const response = await fetch(`${API_BASE}/${path}`, {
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
function pageCount(payload) {
  const d = payload?.data ?? {};
  return Number(d.total_pages ?? d.page_count ?? d.pagination?.total_pages ?? d.pagination?.page_count ?? 1) || 1;
}
async function fetchGetir(service) {
  if (FETCH_MODE === "incremental") {
    const payload = await apiPost("getir/v1/deals", { service, page: 1, page_size: 200 });
    return { rows: extractApiRows(payload), calls: 1, categories: 0, errors: [] };
  }
  const categoriesPayload = await apiPost("getir/v1/categories", { service });
  const d = categoriesPayload.data ?? {};
  const categories = Array.isArray(d.categories) ? d.categories : Array.isArray(d.results) ? d.results : Array.isArray(d.items) ? d.items : Array.isArray(d) ? d : [];
  if (!categories.length) throw new Error("Getir kategori ağacı boş.");
  const rows = [], errors = [];
  let calls = 1;
  for (const category of categories) {
    const categoryId = category.id ?? category.slug ?? category.name;
    if (!categoryId) continue;
    const first = await apiPost("getir/v1/category", { service, category: categoryId, page: 1, page_size: 200 });
    calls++;
    rows.push(...extractApiRows(first));
    const pages = Math.min(pageCount(first), 20);
    for (let page = 2; page <= pages; page++) {
      try {
        const next = await apiPost("getir/v1/category", { service, category: categoryId, page, page_size: 200 });
        calls++; rows.push(...extractApiRows(next)); await sleep(200);
      } catch (error) { errors.push({ category: category.name ?? categoryId, page, error: String(error.message ?? error) }); break; }
    }
  }
  return { rows, calls, categories: categories.length, errors };
}

async function maviGet(path) {
  const response = await fetch(`https://api.maviapi.com/v1/sites/a101${path}`, {
    headers: { authorization: `Bearer ${MAVIAPI_KEY}`, accept: "application/json" },
    signal: AbortSignal.timeout(90000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.error) throw new Error(String(payload?.message ?? payload?.error?.message ?? `HTTP ${response.status}`).slice(0, 500));
  return payload;
}

async function fetchA101MaviCatalogue() {
  const categoryPayload = await maviGet("/categories");
  const root = categoryPayload.data ?? categoryPayload;
  const initial = Array.isArray(root.categories) ? root.categories : [];
  if (!initial.length) throw new Error("MaviAPI A101 kategori listesi boş döndü.");
  const queue = [...initial], seen = new Set(), rows = [], errors = [];
  let calls = 1, categoriesRead = 0, reportedProducts = 0, incompleteCategories = 0;
  while (queue.length) {
    const category = queue.shift();
    const id = String(category.id ?? category.slug ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    try {
      const payload = await maviGet(`/categories/${encodeURIComponent(id)}/products`);
      calls++; categoriesRead++;
      const data = payload.data ?? payload;
      const products = Array.isArray(data.products) ? data.products : extractApiRows(payload);
      const total = Number(data.total ?? data.category?.total ?? products.length);
      if (Number.isFinite(total)) reportedProducts += total;
      if (products.length < total) incompleteCategories++;
      rows.push(...products);
      for (const child of data.subcategories ?? []) if (child?.id && !seen.has(String(child.id))) queue.push(child);
      await sleep(100);
    } catch (error) { errors.push({ category: category.name ?? id, categoryId: id, error: String(error.message ?? error) }); }
  }
  const uniqueRows = [...new Map(rows.map(p => [String(p.id ?? p.product_id ?? p.url ?? p.name), p])).values()];
  return { rows: uniqueRows, calls, categories: categoriesRead, pagesRead: categoriesRead, errors, reportedProducts, returnedProducts: uniqueRows.length, incompleteCategories, categoriesDiscovered: seen.size };
}
async function fetchSearchMarket(market) {
  const rows = [], errors = [];
  let calls = 0, queries = 0, pagesRead = 0;
  for (const query of SEARCH_TERMS) {
    try {
      const path = market === "A101" ? "a101/v1/search" : "carrefoursa/v1/search";
      const pageSize = market === "A101" ? 60 : 100;
      const firstPage = market === "A101" ? 1 : 1;
      const first = await apiPost(path, market === "A101"
        ? { query, channel: "kapida", page: firstPage }
        : { query, page: firstPage, page_size: pageSize });
      calls++; queries++; pagesRead++;
      rows.push(...extractApiRows(first));
      const data = first?.data ?? {};
      const total = Number(data.total_results ?? data.total ?? data.pagination?.total ?? 0);
      const pages = Math.max(pageCount(first), total > 0 ? Math.ceil(total / pageSize) : 1);
      for (let page = firstPage + 1; page <= pages; page++) {
        const next = await apiPost(path, market === "A101"
          ? { query, channel: "kapida", page }
          : { query, page, page_size: pageSize });
        calls++; pagesRead++;
        rows.push(...extractApiRows(next));
        await sleep(120);
      }
      await sleep(150);
    } catch (error) { errors.push({ query, error: String(error.message ?? error) }); }
  }
  return { rows, calls, queries, pagesRead, errors };
}

function flattenSokCategories(value, output = []) {
  if (!Array.isArray(value)) return output;
  for (const category of value) {
    if (!category || typeof category !== "object") continue;
    const id = category.id ?? category.category_id ?? category.categoryId;
    if (id != null) output.push({ id: String(id), name: category.name ?? category.title ?? String(id) });
    flattenSokCategories(category.children ?? category.subcategories ?? category.categories ?? [], output);
  }
  return output;
}

async function fetchSokFullCatalogue() {
  const tree = await apiPost("sok/v1/categories", { channel: "market" });
  const data = tree?.data ?? {};
  const categories = flattenSokCategories(data.categories ?? data.results ?? data.items ?? []);
  if (!categories.length) throw new Error("ŞOK kategori ağacı boş döndü; tam katalog taraması doğrulanamadı.");
  const unique = [...new Map(categories.map(x => [x.id, x])).values()];
  const rows = [], errors = [];
  let calls = 1, pagesRead = 0;
  for (const category of unique) {
    try {
      const first = await apiPost("sok/v1/category/products", {
        category_id: category.id, channel: "market", page: 0, page_size: 100
      });
      calls++; pagesRead++;
      rows.push(...extractApiRows(first));
      const pages = pageCount(first);
      for (let page = 1; page < pages; page++) {
        const next = await apiPost("sok/v1/category/products", {
          category_id: category.id, channel: "market", page, page_size: 100
        });
        calls++; pagesRead++;
        rows.push(...extractApiRows(next));
        await sleep(120);
      }
    } catch (error) {
      errors.push({ category: category.name, categoryId: category.id, error: String(error.message ?? error) });
    }
  }
  return { rows, calls, categories: unique.length, pagesRead, errors };
}

function upsertOffers(existingOffers, incomingOffers) {
  const offers = [...existingOffers];
  const index = new Map();
  for (let i = 0; i < offers.length; i++) {
    const o = offers[i];
    if (o.verification === "third-party-public-catalogue") index.set(`${o.market}|${o.sourceSku || o.productName}|${o.priceType}`, i);
  }
  const stats = { added: 0, updated: 0, matchedOfficial: 0 };
  for (const incoming of incomingOffers) {
    const nameKey = String(incoming.productName).toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
    const packKey = String(incoming.packSize ?? "").toLocaleLowerCase("tr").trim();
    const officialMatch = offers.find(o => o.market === incoming.market && ["official-structured-data","official-page-observed"].includes(o.verification) &&
      String(o.productName).toLocaleLowerCase("tr").replace(/\s+/g, " ").trim() === nameKey &&
      String(o.packSize ?? "").toLocaleLowerCase("tr").trim() === packKey &&
      o.priceType === incoming.priceType);
    if (officialMatch) { stats.matchedOfficial++; continue; }
    const key = `${incoming.market}|${incoming.sourceSku || nameKey}|${incoming.priceType}`;
    const idx = index.get(key);
    if (idx == null) { index.set(key, offers.length); offers.push(incoming); stats.added++; }
    else {
      const old = offers[idx];
      if (old.price !== incoming.price) { incoming.previousPrice = old.price; incoming.priceChangedAt = incoming.checkedAt; }
      offers[idx] = { ...old, ...incoming }; stats.updated++;
    }
  }
  return { offers, stats };
}

async function main() {
  const checkedAt = new Date().toISOString();
  let offers = [];
  let previousReport = {};
  try { offers = JSON.parse(await readFile("data/offers.json", "utf8")); } catch {}
  try { previousReport = JSON.parse(await readFile("data/external-fetch-report.json", "utf8")); } catch {}
  if (!Array.isArray(offers)) offers = [];
  const report = { checkedAt, strategy: FETCH_MODE === "incremental" ? "alternating-getir-deals-refresh" : "daily-third-party-public-catalogue-refresh", provider: "ReefAPI", officialProvider: false, sources: [] };
  report.fullCatalogueCheckedAt = previousReport.fullCatalogueCheckedAt ?? null;

  if (!API_KEY && !MAVIAPI_KEY) {
    report.checkedAt = previousReport.checkedAt ?? null;
    report.strategy = previousReport.strategy ?? report.strategy;
    report.sources = [
      { market: "A101", status: "missing_api_key", note: "MAVIAPI_KEY gerekli." },
      { market: "CarrefourSA", status: "missing_api_key", note: "REEFAPI_KEY gerekli." },
      { market: "ŞOK", status: "missing_api_key", note: "REEFAPI_KEY gerekli." },
      ...SERVICES.map(x => ({ market: x.market, status: "missing_api_key", note: "REEFAPI_KEY gerekli." }))
    ];
  } else {
    const incoming = [];
    if (FETCH_MODE === "incremental") {
      const bucket = Math.floor(Date.now() / 900000);
      const service = SERVICES[bucket % SERVICES.length];
      const row = { market: service.market, status: "started", calls: 0, productsFound: 0 };
      try {
        const result = await fetchGetir(service.key);
        row.calls = result.calls; row.productsFound = result.rows.length;
        incoming.push(...result.rows.map(x => normalizeGetirProduct(x, service.key, checkedAt, "incremental")).filter(Boolean));
        row.status = row.productsFound ? "products_extracted" : "no_verified_products";
        row.note = "İndirimli Getir kataloğu yenilendi; Getir ve GetirBüyük sırayla 15 dakikalık aralıklarla kontrol edilir.";
      } catch (error) { row.status = "source_unavailable"; row.errors = [{ error: String(error.message ?? error) }]; }
      report.sources.push(row);
    } else {
      const lastFull = Date.parse(previousReport.fullCatalogueCheckedAt ?? "");
      const recentFull = Number.isFinite(lastFull) && Date.now() - lastFull < FULL_SYNC_HOURS * 3600000;
      if (recentFull) {
        report.sources.push(...["A101","CarrefourSA","ŞOK",...SERVICES.map(x=>x.market)].map(market => ({ market, status: "skipped_recent_full_sync", note: "Geniş katalog taraması günlük sınır nedeniyle atlandı." })));
        report.fullCatalogueCheckedAt = previousReport.fullCatalogueCheckedAt;
      } else {
        for (const market of ["A101","CarrefourSA","ŞOK"]) {
          const row = { market, status: "started", calls: 0, queriesAttempted: 0, productsFound: 0, errors: [] };
          if (market === "A101" && !MAVIAPI_KEY) {
            row.status = "missing_api_key"; row.note = "Tam kategori kataloğu için MAVIAPI_KEY gerekli.";
            report.sources.push(row); continue;
          }
          if (market !== "A101" && !API_KEY) {
            row.status = "missing_api_key"; row.note = "Bu sağlayıcı için REEFAPI_KEY gerekli.";
            report.sources.push(row); continue;
          }
          try {
            const result = market === "A101" ? await fetchA101MaviCatalogue()
              : market === "ŞOK" ? await fetchSokFullCatalogue()
              : await fetchSearchMarket(market);
            row.calls = result.calls; row.queriesAttempted = result.queries ?? 0;
            row.categoriesRead = result.categories ?? 0; row.pagesRead = result.pagesRead ?? 0;
            row.errors = result.errors;
            if (market === "A101") {
              row.categoriesDiscovered = result.categoriesDiscovered ?? 0;
              row.sourceReportedProducts = result.reportedProducts ?? 0;
              row.productsReturnedByProvider = result.returnedProducts ?? 0;
              row.incompleteCategories = result.incompleteCategories ?? 0;
              row.catalogueCoverage = result.reportedProducts > 0 ? Math.round(result.returnedProducts / result.reportedProducts * 10000) / 100 : null;
            }
            const normalized = result.rows.flatMap(p => normalizeRetailerProduct(market, p, checkedAt)).map(offer => market === "A101" ? {
              ...offer, sourceProvider: "MaviAPI", sourceMethod: "maviapi-a101-category-catalogue",
              sourceNote: "MaviAPI üzerinden A101 Kapıda kategori kataloğundan alınan üçüncü taraf veri; A101 resmî API'si değildir. Fotoğraf A101 ürün kaydındaki görsel URL'sinden alınır.",
              verification: "third-party-public-catalogue", automatedRefresh: "maviapi-a101-category-catalogue"
            } : offer);
            row.productsFound = normalized.length; incoming.push(...normalized);
            row.status = normalized.length ? "products_extracted" : "no_verified_products";
            row.note = market === "ŞOK"
              ? "ŞOK kategori ağacı ve her kategori için sayfalı ürün listesi tarandı; kaynak/mağaza kapsamı her kayıtta belirtilir."
              : "A101 Kapıda aramaları tüm bildirilen sonuç sayfalarıyla tarandı; arama tabanlı tarama, sitenin yayımlamadığı ürünleri garanti etmez.";
          } catch (error) { row.status = "source_unavailable"; row.errors.push({ error: String(error.message ?? error) }); }
          report.sources.push(row);
        }
        report.fullCatalogueCheckedAt = checkedAt;
      }
    }
    const result = upsertOffers(offers, incoming);
    offers = result.offers;
    report.summary = { incomingValidOffers: incoming.length, added: result.stats.added, updated: result.stats.updated, matchedOfficial: result.stats.matchedOfficial, totalStoredOffers: offers.length };
    await writeFile("data/offers.json", JSON.stringify(offers, null, 2) + "\n");
  }
  await writeFile("data/external-fetch-report.json", JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
