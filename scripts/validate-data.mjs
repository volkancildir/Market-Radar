import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { Script } from "node:vm";
const json = async p => JSON.parse(await readFile(p, "utf8"));
const registry = await json("data/source-registry.json");
const offers = await json("data/offers.json");
const locations = await json("data/locations.json");
const taxonomy = await json("data/categories.json");
const html = await readFile("index.html", "utf8");
const inlineScript = html.match(/<script>([\\s\\S]*?)<\\/script>/)?.[1];
assert.ok(inlineScript, "Ana sayfa JavaScript bölümü bulunmalı.");
new Script(inlineScript, { filename: "index.html:inline-script" });
const allowed = new Set(["Migros","CarrefourSA","A101","ŞOK","BİM","Happy Center","Bizim Toptan","Tarım Kredi"]);
const hosts = {"Migros":["migros.com.tr","www.migros.com.tr"],"CarrefourSA":["carrefoursa.com","www.carrefoursa.com"],"A101":["a101.com.tr","www.a101.com.tr"],"ŞOK":["sokmarket.com.tr","www.sokmarket.com.tr"],"BİM":["bim.com.tr","www.bim.com.tr"],"Happy Center":["happycenter.com.tr","www.happycenter.com.tr"],"Bizim Toptan":["bizimtoptan.com.tr","www.bizimtoptan.com.tr"],"Tarım Kredi":["tkkoop.com.tr","www.tkkoop.com.tr"]};
assert.equal(registry.retailers.length,8,"Sekiz resmî market tanımlı olmalı.");
assert.equal(new Set(registry.retailers.map(x=>x.name)).size,8,"Market adları benzersiz olmalı.");
assert.ok(Array.isArray(offers),"Teklif listesi dizi olmalı.");
assert.equal(locations.provinces.length,81,"81 il bulunmalı.");
assert.ok(locations.districts.some(x=>x.provinceId===34&&x.name==="Kadıköy"),"İstanbul ilçe verisi eksik.");
assert.ok(taxonomy.categories.length>=10,"Kategori ağacı eksik.");
for(const r of registry.retailers){assert.ok(allowed.has(r.name));assert.ok(r.officialUrl.startsWith("https://"));}
const seen=new Set();
for(const [i,o] of offers.entries()){
 const at="offers["+i+"]";
 assert.ok(allowed.has(o.market),at+" market adı geçersiz");
 assert.ok(typeof o.productName==="string"&&o.productName.trim(),at+" ürün adı boş");
 assert.ok(typeof o.price==="number"&&Number.isFinite(o.price)&&o.price>0,at+" fiyat geçersiz");
 assert.equal(o.currency,"TRY",at+" para birimi TRY olmalı");
 assert.ok(["normal","indirimli","kartli","kosullu","paket"].includes(o.priceType),at+" fiyat türü geçersiz");
 assert.ok(!Number.isNaN(Date.parse(o.checkedAt)),at+" kontrol tarihi geçersiz");
 const u=new URL(o.sourceUrl);
 assert.equal(u.protocol,"https:",at+" kaynak HTTPS olmalı");
 assert.ok(hosts[o.market].includes(u.hostname),at+" kaynak resmî market alan adı değil");
 assert.ok(o.sourceMethod&&o.sourceNote,at+" veri kökeni açıklanmalı");
 const k=[o.market,o.productName,o.packSize||"",o.price,o.sourceUrl].join("|");
 assert.ok(!seen.has(k),at+" yinelenen fiyat kaydı");seen.add(k);
}
console.log("Kontrol başarılı:",offers.length,"resmî kaynak gözlem kaydı;",registry.retailers.length,"market;",locations.districts.filter(x=>x.provinceId===34).length,"İstanbul ilçesi.");
