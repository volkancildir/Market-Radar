import { readFile, writeFile } from "node:fs/promises";
import { extractBimAktuelProducts, extractEmbeddedCatalogProducts, extractRetailerCategoryLinks, isRetailerProductUrl } from "./retailer-adapters.mjs";
import { findProductImage, normalizeProductImage } from "./product-images.mjs";

const registry = JSON.parse(await readFile("data/source-registry.json", "utf8"));
const oldOffers = JSON.parse(await readFile("data/offers.json", "utf8"));
let previousReport = { sources: [] };
try { previousReport = JSON.parse(await readFile("data/fetch-report.json", "utf8")); } catch {}
// Full catalogue discovery uses a larger page budget; incremental runs stay deliberately small.
const incrementalMode = process.env.FETCH_MODE === "incremental";
const report = {
  checkedAt: new Date().toISOString(),
  strategy: incrementalMode ? "incremental-15-minute-price-refresh" : "official-sitemap-category-product-pages",
  limits: { maxProductPagesPerRetailer: incrementalMode ? 40 : 12000, maxSitemaps: 200, concurrency: 2, requestDelayMs: 700, stopOnHttp: [403, 429] },
  sources: []
};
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
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  if (/^(?:null|undefined|#|about:blank)$/i.test(raw) || /(?:^|\/)(?:null|undefined)(?:$|[?#])/i.test(raw)) return null;
  try { const u = new URL(raw, base); return u.protocol === "https:" && !/\.(?:jpg|jpeg|png|webp|gif|svg|pdf|mp4|zip)(?:$|\?)/i.test(u.pathname) ? u.href : null; } catch { return null; }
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
function absoluteImageUrl(value, base) {
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  if (/^(?:null|undefined|#|about:blank)$/i.test(raw) || /(?:^|\/)(?:null|undefined)(?:$|[?#])/i.test(raw)) return null;
  try {
    const u = new URL(raw, base);
    return u.protocol === "https:" && !/^data:/i.test(raw) && !/logo|sprite|placeholder|spinner|(?:^|\/)yok(?:\.|$)|no[-_]?image|default[-_]?image|\/seo(?:\/|$)/i.test(u.pathname) ? u.href : null;
  } catch { return null; }
}
function firstProductImage(html, pageUrl, productName, productSku = null) {
  return findProductImage(html, pageUrl, productName, productSku);
}
function pageMeta(html, key) {
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = {};
    for (const m of tag[0].matchAll(/([a-z:-]+)\s*=\s*["']([^"']*)["']/gi)) attrs[m[1].toLowerCase()] = m[2];
    if ((attrs.property || attrs.name) === key) return attrs.content ?? null;
  }
  return null;
}
function visibleProductPrice(html, pageUrl) {
  const path = new URL(pageUrl).pathname;
  if (!/(\/urun\/|\/product\/|(?:_p-|[-_]p\d{4,}|-p-[a-z0-9]{4,}))/i.test(path)) return null;
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const name = cleanText(h1?.[1] ?? pageMeta(html, "og:title") ?? pageMeta(html, "twitter:title") ?? title?.[1]).replace(/\s*[-|–]\s*(?:KOOP MARKET|Migros|A101).*$/i, "").replace(/\s+\d{1,3}(?:[.,]\d{2})?\s*(?:₺|TL)?$/i, "").trim();
  if (!name) return null;
  const start = h1 ? html.indexOf(h1[0]) : Math.max(0, html.indexOf(name));
  const region = html.slice(Math.max(0, start), Math.max(0, start) + 7000)
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ");
  const normalizedRegion = region.replace(/(\d+[,.])\s+(\d{2})(?=\s*(?:₺|TL)\b)/gi, "$1$2");
  const priceMatches = [...normalizedRegion.matchAll(/(\d{1,3}(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{1,2})?)\s*(?:₺|TL)\b/gi)];
  const price = parsePrice(priceMatches[0]?.[1] ?? null);
  if (!price) return null;
  const image = firstProductImage(html, pageUrl, name, path.match(/(?:-p-|_p-)([a-z0-9]+)$/i)?.[1] ?? null);
  const sku = path.match(/(?:-p-|_p-)([a-z0-9]+)$/i)?.[1] ?? null;
  return { name, price, currency: "TRY", sku, brand: null, image, url: pageUrl, sourceMethod: "visible-product-price" };
}
function extractCatalogCardProducts(html, pageUrl) {
  const host = new URL(pageUrl).hostname;
  const results = [];
  if (host === "www.a101.com.tr" && /^\/kapida\//i.test(new URL(pageUrl).pathname)) {
    for (const anchor of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const href = anchor[1].match(/\bhref=["']([^"']*_p-\d+[^"']*)["']/i)?.[1] ?? null;
      if (!href) continue;
      const label = cleanText(anchor[2]);
      const prices = [...label.matchAll(/₺\s*([0-9][0-9.,]*)/g)];
      if (!prices.length) continue;
      const price = parsePrice(prices[0][1]);
      if (!price) continue;
      const name = cleanText(label.slice(0, prices[0].index).replace(/%\s*\d+\s*İNDİRİM/gi, "").replace(/^\s*[-|·]+\s*/, ""));
      if (name.length < 4 || /^(?:Giriş Yap|Sepet|Ürünleri Keşfet)$/i.test(name)) continue;
      const originalPrice = prices[1] ? parsePrice(prices[1][1]) : null;
      const conditional = /TL\s*Sepette/i.test(label);
      const discounted = /%\s*\d+\s*İNDİRİM/i.test(label);
      const image = findProductImage(anchor[2], pageUrl, name, href.match(/_p-(\d+)/i)?.[1] ?? null);
      results.push({
        name, price, originalPrice, currency: "TRY", sku: href.match(/_p-(\d+)/i)?.[1] ?? null,
        brand: null, image, url: absoluteUrl(href, pageUrl) ?? pageUrl,
        sourceMethod: "official-category-product-card",
        priceType: conditional ? "kosullu" : discounted ? "indirimli" : "normal"
      });
    }
  }
  if (host === "www.tkkoop.com.tr" && (new URL(pageUrl).pathname === "/" || /\/haftalik-kampanyalar\/kat-kat-firsat\/?$/i.test(new URL(pageUrl).pathname))) {
    for (const anchor of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const href = anchor[1].match(/\bhref=["']([^"']*\/urun\/[^"']+)["']/i)?.[1] ?? null;
      if (!href) continue;
      const label = cleanText(anchor[2]).replace(/(\d+)[,.]\s*(\d{2})\s*(?=TL\b)/gi, "$1.$2 ");
      const match = label.match(/(\d{1,3}(?:\.\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)\s*TL\b/i);
      const price = parsePrice(match?.[1]);
      if (!price) continue;
      const name = cleanText(label.slice(0, match.index)).replace(/[|·–-]+\s*$/, "").trim();
      if (name.length < 5 || /^(?:Ürünler|Kampanyalar|Mağaza Bul)$/i.test(name)) continue;
      const image = findProductImage(anchor[2], pageUrl, name);
      results.push({
        name, price, currency: "TRY", sku: null, brand: null, image,
        url: absoluteUrl(href, pageUrl) ?? pageUrl,
        sourceMethod: /\/haftalik-kampanyalar\//i.test(new URL(pageUrl).pathname) ? "official-weekly-campaign-card" : "official-homepage-product-card",
        priceType: /\/haftalik-kampanyalar\//i.test(new URL(pageUrl).pathname) ? "aktuel" : "normal"
      });
    }
  }
  if (host === "www.tkkoop.com.tr" && new URL(pageUrl).pathname === "/") {
    for (const anchor of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const label = cleanText(anchor[2]).replace(/(\d+)[,.]\s*(\d{2})\s*(?=TL\b)/gi, "$1.$2 ");
      const match = label.match(/(\d{1,3}(?:\.\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)\s*TL\b/i);
      const price = parsePrice(match?.[1]);
      const name = cleanText(label.replace(match?.[0] ?? "", "")).replace(/[|·–-]+\s*$/, "").trim();
      if (!price || name.length < 7 || /BÜLTENİ İNDİR|ÜRÜNLERİNİ GÖR/i.test(name)) continue;
      const href = anchor[1].match(/\bhref=["']([^"']+)["']/i)?.[1] ?? null;
      const imageRaw = anchor[2].match(/<img[^>]+(?:data-zoom-image|data-original|data-src|data-lazy-src|srcset|src)=["']([^"']+)["']/i)?.[1]?.split(",")[0]?.trim().split(/\s+/)[0] ?? null;
      const image = imageRaw && !/(?:^|\/)(?:null|undefined)(?:$|[?#])/i.test(imageRaw.trim()) && !/^(?:#|about:blank)$/i.test(imageRaw.trim()) ? imageRaw : null;
      results.push({
        name, price, currency: "TRY", sku: null, brand: null, image,
        url: absoluteUrl(href, pageUrl) ?? pageUrl,
        sourceMethod: "official-product-card", priceType: "normal"
      });
    }
  }
  return results;
}

function retailerIdForHost(host) {
  if (host.endsWith("migros.com.tr")) return "migros";
  if (host.endsWith("carrefoursa.com")) return "carrefoursa";
  if (host.endsWith("a101.com.tr")) return "a101";
  if (host.endsWith("sokmarket.com.tr")) return "sok";
  if (host.endsWith("bim.com.tr")) return "bim";
  if (host.endsWith("tkkoop.com.tr")) return "tarim-kredi";
  return "unknown";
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
  // Retailer-specific public embedded catalog JSON (Next/Nuxt/Apollo/application state).
  const retailerId = retailerIdForHost(new URL(pageUrl).hostname);
  for (const item of extractEmbeddedCatalogProducts(html, pageUrl, retailerId)) {
    if (!found.some(x => x.name === item.name && x.price === item.price && (x.sku || x.url) === (item.sku || item.url))) found.push(item);
  }
  // BİM has a dedicated server-rendered product-card structure; it carries the exact brand, size, price, image and product URL.
  if (retailerId === "bim") {
    for (const item of extractBimAktuelProducts(html, pageUrl)) {
      if (!found.some(x => (item.sku && String(x.sku ?? "") === item.sku) || (x.name === item.name && x.price === item.price))) found.push(item);
    }
  }
  // Generic text scraping can mistake instalments or unit prices for shelf prices; require structured or retailer-specific card data.
  for (const card of extractCatalogCardProducts(html, pageUrl)) {
    if (!found.some(x => x.name === card.name && x.price === card.price)) found.push(card);
  }
  const productPath = /\/(?:urun|product)\//i.test(new URL(pageUrl).pathname) || /(?:-p-|_p-)[a-z0-9]+$/i.test(new URL(pageUrl).pathname);
  const fallbackImage = productPath && found.length === 1 ? firstProductImage(html, pageUrl, found[0].name, found[0].sku) : null; // Never assign a category/homepage banner to every product card.
  // A page-level image/SKU belongs to the page product only when exactly one product was extracted.
  // Never copy one product image or identifier onto related products found in the same document.
  if (found.length === 1 && fallbackImage && !found[0].image) found[0].image = fallbackImage;
  const pathSku = new URL(pageUrl).pathname.match(/(?:-p-|_p-)([a-z0-9]+)$/i)?.[1] ?? null;
  if (found.length === 1 && pathSku && !found[0].sku) found[0].sku = pathSku;
  return found.filter(x => x.name && x.price > 0);
}

function extractProductLinks(html, pageUrl) {
  const origin = new URL(pageUrl).origin;
  const retailerId = retailerIdForHost(new URL(pageUrl).hostname);
  const links = new Set();
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["']/gi)) {
    const url = absoluteUrl(m[1], pageUrl);
    if (!url || new URL(url).origin !== origin) continue;
    const path = new URL(url).pathname;
    if (isRetailerProductUrl(url, retailerId) || /(?:_p-[a-z0-9]{4,}|-p-[a-z0-9]{4,}|\/\d{5,}\/?$)/i.test(path)) links.add(url);
  }
  return [...links];
}

function isCurrentBimDiscountRange(label, now = new Date()) {
  const months = { ocak: 0, subat: 1, şubat: 1, mart: 2, nisan: 3, mayis: 4, mayıs: 4, haziran: 5, temmuz: 6, agustos: 7, ağustos: 7, eylul: 8, eylül: 8, ekim: 9, kasim: 10, kasım: 10, aralik: 11, aralık: 11 };
  const normalized = String(label || "").toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
  const match = normalized.match(/(\d{1,2})\s*([a-zçğıöşü]+)?\s*[-–]\s*(\d{1,2})\s*([a-zçğıöşü]+)/i);
  if (!match) return false;
  const startDay = Number(match[1]), startMonth = months[match[2] || match[4]], endDay = Number(match[3]), endMonth = months[match[4]];
  if (startMonth == null || endMonth == null || startDay < 1 || endDay < 1) return false;
  const year = now.getFullYear();
  let start = new Date(year, startMonth, startDay);
  let end = new Date(year, endMonth, endDay, 23, 59, 59, 999);
  if (end < start) end = new Date(year + 1, endMonth, endDay, 23, 59, 59, 999);
  if (now < start && startMonth > endMonth) start = new Date(year - 1, startMonth, startDay);
  return now >= start && now <= end;
}
function isCurrentBimAktuelDate(label, now = new Date()) {
  const months = { ocak: 0, subat: 1, şubat: 1, mart: 2, nisan: 3, mayis: 4, mayıs: 4, haziran: 5, temmuz: 6, agustos: 7, ağustos: 7, eylul: 8, eylül: 8, ekim: 9, kasim: 10, kasım: 10, aralik: 11, aralık: 11 };
  const match = String(label || "").toLocaleLowerCase("tr").match(/(\\d{1,2})\\s+([a-zçğıöşü]+)/i);
  if (!match || months[match[2]] == null) return false;
  const day = Number(match[1]), month = months[match[2]];
  if (day < 1 || day > 31) return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let start = new Date(today.getFullYear(), month, day);
  if (start.getTime() - today.getTime() > 183 * 86400000) start = new Date(today.getFullYear() - 1, month, day);
  if (today.getTime() - start.getTime() > 183 * 86400000) start = new Date(today.getFullYear() + 1, month, day);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6, 23, 59, 59, 999);
  return today >= start && now <= end;
}
function extractCatalogPageLinks(html, pageUrl) {
  const origin = new URL(pageUrl).origin;
  const retailerId = retailerIdForHost(new URL(pageUrl).hostname);
  const found = new Set(extractRetailerCategoryLinks(html, pageUrl, retailerId));
  for (const m of html.matchAll(/<a\\b([^>]*)href=["']([^"'#]+)["']([^>]*)>([\\s\\S]*?)<\\/a>/gi)) {
    const attrs = m[1] + " " + m[3];
    const anchorText = cleanText(m[4]);
    const href = absoluteUrl(m[2], pageUrl);
    if (!href || new URL(href).origin !== origin) continue;
    const u = new URL(href), path = u.pathname;
    const isProduct = isRetailerProductUrl(href, retailerId) || /(?:_p-[a-z0-9]{4,}|-p-[a-z0-9]{4,})/i.test(path);
    if (isProduct) continue;
    const isPagination = /(?:^|[?&])(?:page|p|currentPage|pageNo|sayfa|offset|startIndex)=/i.test(u.search) || /rel=["']?next/i.test(attrs);
    const hasBimDateKey = retailerId === "bim" && /(?:^|[?&])Bim_AktuelTarihKey=\\d+/i.test(u.search);
    const isCurrentBimAktuel = hasBimDateKey && isCurrentBimAktuelDate(anchorText);
    const isActiveBimDiscount = retailerId === "bim" && /(?:^|[?&])Bim_AktuelTarihKey=\\d+/i.test(u.search) && isCurrentBimDiscountRange(anchorText);
    if (isPagination || isCurrentBimAktuel || isActiveBimDiscount) found.add(u.href);
  }
  // Some BİM catalogue selectors expose date-key URLs as option values instead of anchors.
  if (retailerId === "bim") {
    for (const m of html.matchAll(/<option\\b([^>]*)value=["']([^"']*Bim_AktuelTarihKey=\\d+[^"']*)["'][^>]*>([\\s\\S]*?)<\\/option>/gi)) {
      const href = absoluteUrl(m[2], pageUrl);
      if (!href || new URL(href).origin !== origin) continue;
      if (isCurrentBimAktuelDate(cleanText(m[3])) || isCurrentBimDiscountRange(cleanText(m[3]))) found.add(href);
    }
  }
  return [...found];
}
async function request(url, accept = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8") {
  const response = await fetch(url, { headers: { "user-agent": UA, accept }, signal: AbortSignal.timeout(12000), redirect: "follow" });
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
function packFromName(name) { return name.match(/\b\d+(?:[.,]\d+)?\s?(?:kg|gr|g|ml|lt|l|adet|'li|lı|x|m)\b/i)?.[0] ?? null; }
function packFromProduct(name, productUrl) {
  const named = packFromName(name);
  if (named) return named;
  const slug = String(productUrl ?? "").split("?")[0].split("/").pop() ?? "";
  const multi = slug.match(/-(\d+)-x-(\d+)-(kg|gr|g|ml|lt|l)$/i);
  if (multi) return multi[1] + " x " + multi[2] + " " + multi[3].toLowerCase();
  const match = slug.match(/-(\d+(?:-\d+)?)-(kg|gr|g|ml|lt|l|m|ad|adet|li)$/i);
  if (!match) return null;
  let amount = match[1].replace("-", ".");
  const unit = match[2].toLowerCase();
  if (unit === "l" && /^\d{2}$/.test(amount) && Number(amount) >= 20) amount = amount[0] + "." + amount[1];
  return unit === "li" ? amount + "'li" : unit === "ad" || unit === "adet" ? amount + " adet" : amount + " " + unit;
}
function toOffer(retailer, p, pageUrl, checkedAt) {
  const productUrl = absoluteUrl(p.url, pageUrl) ?? pageUrl;
  const key = productKey(p);
  return {
    id: "auto-" + retailer.id + "-" + Buffer.from(key).toString("base64url").slice(0, 28),
    market: retailer.name, productName: p.name, packSize: p.packSize ?? packFromProduct(p.name, productUrl), sourceSku: p.sku ?? null, brand: p.brand ?? null,
    imageUrl: normalizeProductImage(p.image, pageUrl), price: p.price, originalPrice: p.originalPrice ?? null, currency: "TRY", priceType: p.priceType ?? "normal",
    sourceUrl: productUrl, checkedAt, region: "Resmî sayfanın herkese açık görünümü; ilçe/şube kapsamı doğrulanmadı", district: null,
    sourceMethod: p.sourceMethod, sourceNote: p.sourceMethod === "official-bim-aktuel-product-card" ? "BİM resmî aktüel ürün kartından marka, ürün adı, gramaj, fiyat ve görsel birlikte alındı; mağaza stoğu ayrıca teyit edilmelidir." : p.sourceMethod === "official-aktuel-catalogue" ? "BİM resmî aktüel ürün kartında görülen katalog fiyatı; mağaza stoğu ayrıca teyit edilmelidir." : p.sourceMethod === "official-discount-catalogue" ? "BİM resmî indirim kataloğunda görülen fiyat; normal fiyat ve indirimli fiyat ayrı alanlarda saklanır, kampanya süresi kontrol edilmelidir." : p.sourceMethod === "official-homepage-product-card" ? "Tarım Kredi resmî ana sayfasındaki ürün kartında görülen fiyat; şube bazında farklılık gösterebilir." : p.sourceMethod === "official-weekly-campaign-card" ? "Tarım Kredi resmî haftalık kampanya sayfasındaki fiyat; kampanya tarihleri içinde geçerlidir." : p.sourceMethod === "official-category-product-card" ? "A101 Kapıda resmî kategori kartında görülen fiyat; indirim ve sepet koşulları ayrı işaretlenmiştir." : "Resmî alan adında herkese açık ürün sayfasındaki ürün ve fiyat alanından alındı.", priceObservedAt: checkedAt, lastSeenAt: checkedAt,
    verification: ["jsonld-product-offer","schema-microdata-product-offer","open-graph-product-price"].includes(p.sourceMethod) ? "official-structured-data" : "official-page-observed", automatedRefresh: "public-catalog-crawl"
  };
}

const officialHosts = {
  "Migros": ["migros.com.tr", "www.migros.com.tr"],
  "CarrefourSA": ["carrefoursa.com", "www.carrefoursa.com"],
  "A101": ["a101.com.tr", "www.a101.com.tr"],
  "ŞOK": ["sokmarket.com.tr", "www.sokmarket.com.tr"],
  "BİM": ["bim.com.tr", "www.bim.com.tr"],
  "Tarım Kredi": ["tkkoop.com.tr", "www.tkkoop.com.tr"]
};
const nextOffers = oldOffers.filter(o => {
  if (o.market === "Tarım Kredi" && ["official-weekly-campaign-listing", "visible-product-price"].includes(o.sourceMethod)) return false;
  const host = String(o.sourceUrl ?? "").match(/^https:\/\/([^/]+)/i)?.[1]?.toLowerCase();
  return !!host && officialHosts[o.market]?.includes(host);
});
for (const retailer of registry.retailers) {
  const seed = retailer.fetchUrl ?? retailer.fetchUrls?.[0] ?? retailer.officialUrl;
  const seeds = [...new Set([...(retailer.fetchUrls ?? []), seed, ...(retailer.catalogUrls ?? []), ...(retailer.catalogUrl ? [retailer.catalogUrl] : [])])];
  const row = { id: retailer.id, name: retailer.name, seedUrl: seed, seedUrls: seeds, status: "started", httpStatus: null, sitemapUrlsFound: 0, pagesAttempted: 0, pagesRead: 0, productsFound: 0, added: 0, blocked: 0, newRecords: 0, updatedRecords: 0, lastAttemptAt: null, errors: [], discoveryWarnings: [] };
  const previousSource = (previousReport.sources || []).find(x => x.id === retailer.id);
  const previousAttempt = previousSource?.lastAttemptAt ?? previousReport.checkedAt ?? null;
  if (incrementalMode && previousSource?.blocked > 0 && previousAttempt && Date.now() - Date.parse(previousAttempt) < 6 * 60 * 60 * 1000) {
    row.status = "skipped_recent_403";
    row.blocked = previousSource.blocked;
    row.lastAttemptAt = previousAttempt;
    row.note = "Önceki resmî site kontrolü 403/429 ile engellendi; gereksiz tekrar isteği oluşturmamak için tam tarama zamanına kadar bekletildi.";
    report.sources.push(row);
    continue;
  }
  try {
    const sitemapProductUrls = incrementalMode ? [] : await discoverSitemapUrls(retailer.officialUrl, row);
    const urls = new Set([...seeds, ...sitemapProductUrls]);
    row.sitemapUrlsFound = sitemapProductUrls.length;
    const incrementalUrls = [];
    if (incrementalMode) {
      const candidates = oldOffers.filter(o => {
        if (o.market !== retailer.name) return false;
        const url = String(o.sourceUrl || "");
        return /\/(?:urun|product|p)\//i.test(url) || /(?:_p-|[-_]p-)[a-z0-9]+$/i.test(url);
      });
      candidates.sort((a, b) => Date.parse(a.checkedAt || 0) - Date.parse(b.checkedAt || 0));
      for (const offer of candidates) {
        if (offer.sourceUrl && !seeds.includes(offer.sourceUrl) && !incrementalUrls.includes(offer.sourceUrl)) incrementalUrls.push(offer.sourceUrl);
        if (incrementalUrls.length >= report.limits.maxProductPagesPerRetailer) break;
      }
    }
    // A full scan reads catalogue roots and category pages first. Sitemap PDPs are processed
    // afterwards so they cannot consume the entire page budget before category discovery.
    const pageUrls = incrementalMode
      ? [...new Set([...seeds, ...incrementalUrls.slice(0, report.limits.maxProductPagesPerRetailer)])]
      : [...new Set(seeds)].slice(0, report.limits.maxProductPagesPerRetailer);
    const checkedAt = new Date().toISOString();
    row.lastAttemptAt = checkedAt;
    let retailerBlocked = false;
    const readPages = async list => mapLimit(list, report.limits.concurrency, async url => {
      if (retailerBlocked) return { url, skipped: true, status: null, products: [] };
      await sleep(700);
      try {
        const { text: html, status } = await request(url);
        if (status === 403 || status === 429) retailerBlocked = true;
        return { url, status, html, products: extractProducts(html, url) };
      } catch (error) {
        if (error.status === 403 || error.status === 429) retailerBlocked = true;
        return { url, status: error.status ?? null, error: String(error.message ?? error), products: [] };
      }
    });
    let pages = await readPages(pageUrls);
    const categoryLinks = new Set();
    const catalogPageUrls = new Set();
    if (!incrementalMode) {
      const visitedCatalogPages = new Set(pageUrls);
      let frontier = [];
      for (const page of pages) {
        if (!page.html) continue;
        for (const link of extractProductLinks(page.html, page.url)) categoryLinks.add(link);
        for (const link of extractCatalogPageLinks(page.html, page.url)) {
          if (!visitedCatalogPages.has(link)) {
            catalogPageUrls.add(link);
            visitedCatalogPages.add(link);
            frontier.push(link);
          }
        }
      }
      let catalogPagesRead = 0;
      while (frontier.length && pages.length < report.limits.maxProductPagesPerRetailer && !retailerBlocked) {
        const batch = frontier.slice(0, Math.min(250, report.limits.maxProductPagesPerRetailer - pages.length));
        if (!batch.length) break;
        const categoryPages = await readPages(batch);
        pages = pages.concat(categoryPages);
        catalogPagesRead += categoryPages.length;
        const nextFrontier = new Set();
        for (const page of categoryPages) {
          if (!page.html) continue;
          for (const link of extractProductLinks(page.html, page.url)) categoryLinks.add(link);
          for (const link of extractCatalogPageLinks(page.html, page.url)) {
            if (!visitedCatalogPages.has(link)) {
              visitedCatalogPages.add(link);
              nextFrontier.add(link);
            }
          }
        }
        frontier = [...nextFrontier];
      }
      row.catalogPagesDiscovered = catalogPageUrls.size;
      row.catalogPagesRead = catalogPagesRead;
      const productUrls = new Set([...sitemapProductUrls, ...categoryLinks]);
      const remaining = Math.max(0, report.limits.maxProductPagesPerRetailer - pages.length);
      const extraUrls = [...productUrls].filter(url => !visitedCatalogPages.has(url)).slice(0, remaining);
      row.productPagesDiscovered = productUrls.size;
      if (extraUrls.length) pages = pages.concat(await readPages(extraUrls));
    }
    row.categoryProductLinksFound = categoryLinks.size;
    row.pagesAttempted = pages.filter(x => !x.skipped).length;
    row.pagesRead = pages.filter(x => !x.error && !x.skipped).length;
    row.stopReason = retailerBlocked ? "HTTP 403/429 alındı; aynı markete yeni istek gönderilmeden tarama durduruldu." : null;
    row.blocked = pages.filter(x => x.status === 403 || x.status === 429).length;
    row.httpStatus = pages[0]?.status ?? null;
    for (const page of pages) {
      if (page.error) { row.errors.push({ url: page.url, status: page.status, error: page.error }); continue; }
      for (const p of page.products) {
        const incoming = toOffer(retailer, p, page.url, checkedAt);
        const nameKey = String(p.name).toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
        const skuKey = String(p.sku ?? "").toLocaleLowerCase("tr");
        const productUrl = /\/(?:urun|product)\//i.test(incoming.sourceUrl) || /(?:_p-|[-_]p-)[a-z0-9]+$/i.test(incoming.sourceUrl);
        const duplicateIndex = nextOffers.findIndex(o => o.market === retailer.name && ((productUrl && o.sourceUrl === incoming.sourceUrl) || (skuKey && String(o.sourceSku ?? "").toLocaleLowerCase("tr") === skuKey) || String(o.productName).toLocaleLowerCase("tr").replace(/\s+/g, " ").trim() === nameKey));
        if (duplicateIndex >= 0) {
          row.updatedRecords++;
          const existing = nextOffers[duplicateIndex];
          const currentCampaignCard = existing.checkedAt === checkedAt && existing.sourceMethod === "official-weekly-campaign-card";
          if (currentCampaignCard && incoming.sourceMethod !== "official-weekly-campaign-card") {
            incoming.price = existing.price;
            incoming.priceType = "aktuel";
            incoming.sourceMethod = existing.sourceMethod;
            incoming.sourceNote = existing.sourceNote;
          }
          if (existing.price !== incoming.price) { incoming.previousPrice = existing.price; incoming.priceChangedAt = checkedAt; }
          nextOffers[duplicateIndex] = {
            ...existing, ...incoming,
            // Preserve a previously verified product image when a retailer omits it on a later refresh.
            imageUrl: incoming.imageUrl || existing.imageUrl || null,
            imageSource: incoming.imageUrl ? incoming.imageSource : existing.imageSource,
            imageAttribution: incoming.imageUrl ? incoming.imageAttribution : existing.imageAttribution,
            imageVerifiedAt: incoming.imageUrl ? incoming.imageVerifiedAt : existing.imageVerifiedAt
          };
        } else { nextOffers.push(incoming); row.newRecords++; }
        row.productsFound++;
      }
    }
    row.added = row.newRecords;
    row.status = row.productsFound ? "products_extracted" : row.blocked ? "blocked_or_limited" : row.pagesRead ? "pages_read_no_verified_prices" : "source_unavailable";
    row.note = row.productsFound ? "Resmî ürün sayfalarından doğrulanabilir fiyat alanları toplandı." : "Bu çalıştırmada doğrulanabilir ürün-fiyat çifti bulunamadı; fiyat tahmini yapılmadı.";
    row.sampleProducts = nextOffers.filter(o => o.market === retailer.name && o.automatedRefresh === "public-catalog-crawl" && o.checkedAt === checkedAt).slice(-5).map(o => ({ name: o.productName, price: o.price }));
  } catch (error) {
    row.status = "source_unavailable";
    row.errors.push({ url: seed, error: String(error.message ?? error) });
  }
  report.sources.push(row);
}
report.summary = { totalStoredObservations: nextOffers.length, byMarket: Object.fromEntries(registry.retailers.map(r => [r.name, nextOffers.filter(o => o.market === r.name).length])), refreshedThisRun: report.sources.reduce((n, r) => n + r.productsFound, 0), newThisRun: report.sources.reduce((n, r) => n + (r.newRecords || 0), 0), updatedThisRun: report.sources.reduce((n, r) => n + (r.updatedRecords || 0), 0) };
const uniqueOffers = new Map();
for (const offer of nextOffers) {
  const sku = String(offer.sourceSku ?? "").trim().toLocaleLowerCase("tr");
  const specificUrl = /\/(?:urun|product)\//i.test(String(offer.sourceUrl ?? "")) || /(?:_p-|[-_]p-)[a-z0-9]+$/i.test(String(offer.sourceUrl ?? ""));
  const identity = sku ? "sku:" + sku : specificUrl ? "url:" + offer.sourceUrl : "name:" + String(offer.productName).toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
  const key = offer.market + "|" + identity;
  const previous = uniqueOffers.get(key);
  if (!previous || Date.parse(offer.checkedAt || 0) >= Date.parse(previous.checkedAt || 0)) uniqueOffers.set(key, offer);
}
const finalOffers = [...uniqueOffers.values()];
report.summary = { ...report.summary, totalStoredObservations: finalOffers.length, byMarket: Object.fromEntries(registry.retailers.map(r => [r.name, finalOffers.filter(o => o.market === r.name).length])) };
await writeFile("data/offers.json", JSON.stringify(finalOffers, null, 2) + "\n");
await writeFile("data/fetch-report.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
