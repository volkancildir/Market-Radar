import { readFile, writeFile } from "node:fs/promises";

const registry = JSON.parse(await readFile("data/source-registry.json", "utf8"));
const oldOffers = JSON.parse(await readFile("data/offers.json", "utf8"));
const report = { checkedAt: new Date().toISOString(), strategy: "official-sitemap-category-product-pages", limits: { maxProductPagesPerRetailer: 300, maxSitemaps: 40, concurrency: 3 }, sources: [] };
const UA = "MarketRadarPublicPriceReader/2.0 (+https://volkancildir.github.io/Market-Radar/)";
const MAX_HTML = 8_000_000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function cleanText(value) {
  return String(value ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/\s+/g, " ").trim();
}
function parsePrice(value) {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== "string") return null;
  const s = value.replace(/[^\d,.-]/g, "").trim();
  if (!s) return null;
  let normalized = s;
  if (s.includes(",") && s.includes(".")) normalized = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) normalized = s.replace(/\./g, "").replace(",", ".");
  else normalized = s.replace(/\.(?=\d{3}(?:\D|$))/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? n : null;
}
function absoluteUrl(value, base) {
  try { const u = new URL(value, base); return u.protocol === "https:" && !/\.(?:jpg|jpeg|png|webp|gif|svg|pdf|mp4|zip)(?:$|\?)/i.test(u.pathname) ? u.href : null; } catch { return null; }
}
function typeHas(type, expected) { return type === expected || (Array.isArray(type) && type.includes(expected)); }
function imageValue(value) {
  if (Array.isArray(value)) return imageValue(value[0]);
  if (typeof value === "object" && value) return value.url ?? value.contentUrl ?? null;
  return typeof value === "string" ? value : null;
}
function walkJsonLd(node, out, pageUrl) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { for (const child of node) walkJsonLd(child, out, pageUrl); return; }
  if (typeHas(node["@type"], "Product") && node.name) {
    const offers = Array.isArray(node.offers) ? node.offers : [node.offers ?? {}];
    const offer = offers.find(x => x && (x.price != null || x.lowPrice != null)) ?? {};
    const price = parsePrice(offer.price ?? offer.lowPrice ?? node.price);
    const currency = String(offer.priceCurrency ?? node.priceCurrency ?? "TRY").toUpperCase();
    if (price && currency === "TRY") out.push({
      name: cleanText(node.name), price, currency, sku: node.sku ?? node.gtin13 ?? node.gtin ?? node.productID ?? null,
      brand: typeof node.brand === "string" ? node.brand : node.brand?.name ?? null,
      image: imageValue(node.image), url: absoluteUrl(node.url ?? offer.url ?? pageUrl, pageUrl),
      sourceMethod: "jsonld-product-offer"
    });
  }
  for (const value of Object.values(node)) if (value && typeof value === "object") walkJsonLd(value, out, pageUrl);
}
function pageMeta(html, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\function extractProducts(html, pageUrl) {");
  const a = html.match(new RegExp("<meta[^>]+(?:property|name)=[\"']" + escaped + "[\"'][^>]+content=[\"']([^\"']+)[\"']", "i"));
  if (a) return a[1];
  return html.match(new RegExp("<meta[^>]+content=[\"']([^\"']+)[\"'][^>]+(?:property|name)=[\"']" + escaped + "[\"']", "i"))?.[1] ?? null;
}
function visibleProductPrice(html, pageUrl) {
  const path = new URL(pageUrl).pathname;
  if (!/(?:\\/urun\\/|\\/product\\/|(?:_p-|[-_]p\\d{4,}|-p-[a-z0-9]{4,}))/i.test(path)) return null;
  const h1 = html.match(/<h1\\b[^>]*>([\\s\\S]*?)<\\/h1>/i);
  const name = cleanText(h1?.[1] ?? pageMeta(html, "og:title") ?? pageMeta(html, "twitter:title"));
  if (!name) return null;
  const start = h1 ? html.indexOf(h1[0]) : 0;
  const region = html.slice(Math.max(0, start), Math.max(0, start) + 7000)
    .replace(/<script\\b[\\s\\S]*?<\\/script>/gi, " ")
    .replace(/<style\\b[\\s\\S]*?<\\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\\s+/g, " ");
  const priceMatch = region.match(/(?:₺|TL)\\s*([0-9][0-9.,]*)|([0-9][0-9.,]*)\\s*(?:₺|TL)\\b/i);
  const price = parsePrice(priceMatch?.[1] ?? priceMatch?.[2]);
  if (!price) return null;
  const image = pageMeta(html, "og:image") ?? html.match(/<img[^>]+(?:src|data-src)=["']([^"']+)["']/i)?.[1] ?? null;
  const sku = path.match(/(?:-p-|_p-)([a-z0-9]+)$/i)?.[1] ?? null;
  return { name, price, currency: "TRY", sku, brand: null, image, url: pageUrl, sourceMethod: "visible-product-price" };
}
function extractProducts(html, pageUrl) {
  const found = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walkJsonLd(JSON.parse(m[1].replace(/^\s*<!--|-->\s*$/g, "")), found, pageUrl); } catch {}
  }
  const productBlocks = [...html.matchAll(/<([a-z][\w:-]*)\b(?=[^>]*\bitemtype=["']https?:\/\/schema\.org\/Product["'])[^>]*>([\s\S]*?)<\/\1>/gi)];
  for (const block of productBlocks) {
    const body = block[2];
    const name = cleanText(body.match(/itemprop=["']name["'][^>]*>([\s\S]*?)<\//i)?.[1] ?? body.match(/<[^>]*itemprop=["']name["'][^>]*content=["']([^"']+)/i)?.[1]);
    const priceRaw = body.match(/itemprop=["']price["'][^>]*content=["']([^"']+)/i)?.[1] ?? body.match(/itemprop=["']price["'][^>]*>([^<]+)/i)?.[1];
    const currency = (body.match(/itemprop=["']priceCurrency["'][^>]*content=["']([^"']+)/i)?.[1] ?? "TRY").toUpperCase();
    const price = parsePrice(priceRaw);
    if (name && price && currency === "TRY") found.push({ name, price, currency, sku: body.match(/itemprop=["'](?:sku|gtin13|productID)["'][^>]*content=["']([^"']+)/i)?.[1] ?? null, brand: null, image: body.match(/itemprop=["']image["'][^>]*content=["']([^"']+)/i)?.[1] ?? null, url: pageUrl, sourceMethod: "schema-microdata-product-offer" });
  }
  if (/\/(?:urun|product|p|kapida\/[^?#]+_p-|[^/]+-p-\d+|[^/]+-p\d+)\b/i.test(new URL(pageUrl).pathname)) {
    const meta = key => {
      const a = html.match(new RegExp("<meta[^>]+(?:property|name)=[\"']" + key + "[\"'][^>]+content=[\"']([^\"']+)[\"']", "i"));
      if (a) return a[1];
      return html.match(new RegExp("<meta[^>]+content=[\"']([^\"']+)[\"'][^>]+(?:property|name)=[\"']" + key + "[\"']", "i"))?.[1] ?? null;
    };
    const name = cleanText(meta("og:title") ?? meta("twitter:title"));
    const price = parsePrice(meta("product:price:amount") ?? meta("og:price:amount"));
    const currency = String(meta("product:price:currency") ?? meta("og:price:currency") ?? "TRY").toUpperCase();
    if (name && price && currency === "TRY" && !found.some(x => x.name === name && x.price === price)) found.push({ name, price, currency, sku: meta("product:retailer_item_id"), brand: null, image: meta("og:image"), url: pageUrl, sourceMethod: "open-graph-product-price" });
  }
  const visible = visibleProductPrice(html, pageUrl);\n  if (visible && !found.some(x => x.name === visible.name && x.price === visible.price)) found.push(visible);\n  const fallbackImage = pageMeta(html, "og:image");\n  if (fallbackImage) for (const item of found) if (!item.image) item.image = fallbackImage;\n  const pathSku = new URL(pageUrl).pathname.match(/(?:-p-|_p-)([a-z0-9]+)$/i)?.[1] ?? null;\n  if (pathSku) for (const item of found) if (!item.sku) item.sku = pathSku;\n  return found.filter(x => x.name && x.price > 0);
}

function extractProductLinks(html, pageUrl) {
  const origin = new URL(pageUrl).origin;
  const links = new Set();
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["']/gi)) {
    const url = absoluteUrl(m[1], pageUrl);
    if (!url || new URL(url).origin !== origin) continue;
    const path = new URL(url).pathname;
    if (/\/(?:urun|product|p)\//i.test(path) || /(?:_p-\d{4,}|-p-\d{4,}|\/\d{5,}\/?$)/i.test(path)) links.add(url);
  }
  return [...links];
}

async function request(url, accept = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8") {
  const response = await fetch(url, { headers: { "user-agent": UA, accept }, signal: AbortSignal.timeout(18000), redirect: "follow" });
  if (!response.ok) throw Object.assign(new Error("HTTP " + response.status), { status: response.status });
  const text = await response.text();
  if (text.length > MAX_HTML) throw new Error("Response size limit exceeded");
  return { text, finalUrl: response.url || url, status: response.status };
}
async function discoverSitemapUrls(baseUrl, row) {
  const origin = new URL(baseUrl).origin;
  const queue = [origin + "/robots.txt", origin + "/sitemap.xml", origin + "/sitemap_index.xml"];
  const visited = new Set(), productUrls = new Set();
  while (queue.length && visited.size < report.limits.maxSitemaps) {
    const url = queue.shift();
    if (visited.has(url)) continue;
    visited.add(url);
    try {
      const { text: body } = await request(url, "text/plain,application/xml,text/xml,*/*");
      if (/robots\.txt$/i.test(url)) {
        for (const m of body.matchAll(/^\s*Sitemap:\s*(\S+)/gim)) {
          const next = absoluteUrl(m[1], origin);
          if (next && new URL(next).origin === origin) queue.push(next);
        }
        continue;
      }
      for (const m of body.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)) {
        const next = absoluteUrl(cleanText(m[1]), origin);
        if (!next || new URL(next).origin !== origin) continue;
        if (/\.xml(?:\?|$)/i.test(new URL(next).pathname)) queue.push(next);
        else if (/\/(?:urun|product|p)\//i.test(new URL(next).pathname) || /(?:_p-|[-_]p\d{5,}|-p-[a-z0-9]{4,}|-p[a-z0-9]{4,})/i.test(new URL(next).pathname)) productUrls.add(next);
      }
    } catch (error) { row.discoveryWarnings.push({ url, error: String(error.message ?? error) }); }
  }
  return [...productUrls].slice(0, report.limits.maxProductPagesPerRetailer);
}
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) { const i = next++; if (i >= items.length) return; results[i] = await fn(items[i], i); }
  }));
  return results;
}
function productKey(p) { return String(p.sku || p.name).toLocaleLowerCase("tr").replace(/\s+/g, " ").trim(); }
function packFromName(name) { return name.match(/\b\d+(?:[.,]\d+)?\s?(?:kg|gr|g|ml|lt|l|adet|'li|lı|x)\b/i)?.[0] ?? null; }
function toOffer(retailer, p, pageUrl, checkedAt) {
  const productUrl = absoluteUrl(p.url, pageUrl) ?? pageUrl;
  const key = productKey(p);
  return {
    id: "auto-" + retailer.id + "-" + Buffer.from(key).toString("base64url").slice(0, 28),
    market: retailer.name, productName: p.name, packSize: packFromName(p.name), sourceSku: p.sku ?? null, brand: p.brand ?? null,
    imageUrl: absoluteUrl(p.image, pageUrl), price: p.price, originalPrice: null, currency: "TRY", priceType: "normal",
    sourceUrl: productUrl, checkedAt, region: "Resmî sayfanın herkese açık görünümü; ilçe/şube kapsamı doğrulanmadı", district: null,
    sourceMethod: p.sourceMethod, sourceNote: "Resmî alan adında herkese açık ürün sayfasındaki ürün ve fiyat alanından alındı.", priceObservedAt: checkedAt, lastSeenAt: checkedAt,
    verification: "official-structured-data", automatedRefresh: "public-catalog-crawl"
  };
}

const nextOffers = [...oldOffers];
for (const retailer of registry.retailers) {
  const seed = retailer.fetchUrl ?? retailer.officialUrl;
  const row = { id: retailer.id, name: retailer.name, seedUrl: seed, status: "started", httpStatus: null, sitemapUrlsFound: 0, pagesAttempted: 0, pagesRead: 0, productsFound: 0, added: 0, blocked: 0, errors: [], discoveryWarnings: [] };
  try {
    const urls = new Set([seed, ...await discoverSitemapUrls(retailer.officialUrl, row)]);
    row.sitemapUrlsFound = Math.max(0, urls.size - 1);
    const pageUrls = [...urls].slice(0, report.limits.maxProductPagesPerRetailer + 1);
    const checkedAt = new Date().toISOString();
    const readPages = async list => mapLimit(list, report.limits.concurrency, async url => {
      await sleep(350);
      try { const { text: html, status } = await request(url); return { url, status, html, products: extractProducts(html, url) }; }
      catch (error) { return { url, status: error.status ?? null, error: String(error.message ?? error), products: [] }; }
    });
    let pages = await readPages(pageUrls);
    const categoryLinks = new Set();
    for (const page of pages) {
      if (page.html && (page.url === seed || /\/(?:kategori|category|c|kapida)\//i.test(new URL(page.url).pathname))) {
        for (const link of extractProductLinks(page.html, page.url)) if (!urls.has(link)) categoryLinks.add(link);
      }
    }
    const remaining = Math.max(0, report.limits.maxProductPagesPerRetailer + 1 - pages.length);
    const extraUrls = [...categoryLinks].slice(0, remaining);
    if (extraUrls.length) pages = pages.concat(await readPages(extraUrls));
    row.categoryProductLinksFound = categoryLinks.size;
    row.pagesAttempted = pages.length;
    row.pagesRead = pages.filter(x => !x.error).length;
    row.blocked = pages.filter(x => x.status === 403 || x.status === 429).length;
    row.httpStatus = pages[0]?.status ?? null;
    for (const page of pages) {
      if (page.error) { row.errors.push({ url: page.url, status: page.status, error: page.error }); continue; }
      for (const p of page.products) {
        const nameKey = String(p.name).toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
        const skuKey = String(p.sku ?? "").toLocaleLowerCase("tr");
        const duplicateIndex = nextOffers.findIndex(o => o.market === retailer.name && ((skuKey && String(o.sourceSku ?? "").toLocaleLowerCase("tr") === skuKey) || String(o.productName).toLocaleLowerCase("tr").replace(/\s+/g, " ").trim() === nameKey));
        const incoming = toOffer(retailer, p, page.url, checkedAt);
        if (duplicateIndex >= 0) {
          const existing = nextOffers[duplicateIndex];
          if (existing.price !== incoming.price) { incoming.previousPrice = existing.price; incoming.priceChangedAt = checkedAt; }
          nextOffers[duplicateIndex] = { ...existing, ...incoming };
        } else nextOffers.push(incoming);
        row.productsFound++;
      }
    }
    row.added = row.productsFound;
    row.status = row.productsFound ? "products_extracted" : row.blocked ? "blocked_or_limited" : row.pagesRead ? "pages_read_no_verified_prices" : "source_unavailable";
    row.note = row.productsFound ? "Resmî ürün sayfalarından doğrulanabilir fiyat alanları toplandı." : "Bu çalıştırmada doğrulanabilir ürün-fiyat çifti bulunamadı; fiyat tahmini yapılmadı.";
    row.sampleProducts = nextOffers.filter(o => o.market === retailer.name && o.automatedRefresh === "public-catalog-crawl").slice(-5).map(o => ({ name: o.productName, price: o.price }));
  } catch (error) {
    row.status = "source_unavailable";
    row.errors.push({ url: seed, error: String(error.message ?? error) });
  }
  report.sources.push(row);
}
await writeFile("data/offers.json", JSON.stringify(nextOffers, null, 2) + "\n");
await writeFile("data/fetch-report.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
