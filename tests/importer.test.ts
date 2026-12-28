import assert from "node:assert/strict";
import { test } from "node:test";
import Papa from "papaparse";
import { detectFormat, guessMapping, htmlToText, parsePrice, parseStock, readProducts, splitHeader } from "../src/lib/importer";

const shop = { website: "https://shop.example", currency: "GBP" };

function read(csv: string, today?: Date) {
  const { headers, rows } = splitHeader(Papa.parse<string[]>(csv.trim(), { skipEmptyLines: "greedy" }).data);
  const format = detectFormat(headers);
  return { format, ...readProducts({ format, headers, rows, shop, mapping: guessMapping(headers), today }) };
}

test("prices in the ways people write them", () => {
  const cases: [string, number | undefined][] = [
    ["19.99", 19.99], ["£1,299.00", 1299], ["1.299,00 €", 1299], ["19,99", 19.99], ["1,299", 1299],
    ["Rs. 500", 500], ["1.299.000", 1299000], ["", undefined], ["free", undefined], ["-5", undefined], ["10 - 20", undefined],
  ];
  for (const [raw, expected] of cases) assert.equal(parsePrice(raw), expected, raw);
});

test("stock in the ways people write it", () => {
  for (const s of ["Yes", "in stock", "12", "TRUE", "1", "backorder"]) assert.equal(parseStock(s), true, s);
  for (const s of ["No", "Out of stock", "0", "-3", "sold out", "FALSE"]) assert.equal(parseStock(s), false, s);
  for (const s of ["", "ask us"]) assert.equal(parseStock(s), undefined, s);
});

test("HTML descriptions become readable text", () => {
  assert.equal(
    htmlToText("<style>p{}</style><p>Soft &amp; warm</p><ul><li>100% wool</li><li>&pound;5 &lt; &#163;6</li></ul>"),
    "Soft & warm\n- 100% wool\n- £5 < £6"
  );
  assert.equal(htmlToText("fits sizes < 10 and > 4"), "fits sizes < 10 and > 4");
});

test("Shopify: older column names, variants, drafts and extra image rows", () => {
  const r = read(`
Handle,Title,Body (HTML),Vendor,Type,Tags,Published,Option1 Name,Option1 Value,Variant Inventory Tracker,Variant Inventory Qty,Variant Inventory Policy,Variant Price,Image Src,Status
tee,Blue Tee,<p>Soft</p>,Acme,Shirts,"summer, cotton",true,Size,S,shopify,0,deny,20.00,https://cdn.example/1.jpg,active
tee,,,,,,,,M,shopify,4,deny,25.00,https://cdn.example/2.jpg,
tee,,,,,,,,,,,,,https://cdn.example/3.jpg,
cap,Cap,,Acme,,,true,Title,Default Title,shopify,0,deny,9.00,,active
card,Card,,Acme,,,true,Title,Default Title,,0,deny,5.00,,active
old,Old Tee,,Acme,,,true,Title,Default Title,shopify,5,deny,9.00,,draft`);
  assert.equal(r.format, "shopify");
  assert.deepEqual(r.products.map((p) => p.external_id), ["tee", "cap", "card"]);
  const [tee, cap, card] = r.products;
  assert.equal(tee.price, 20);
  assert.equal(tee.in_stock, true);
  assert.equal(tee.url, "https://shop.example/products/tee");
  assert.equal(tee.image_url, "https://cdn.example/1.jpg");
  assert.deepEqual(tee.metadata, {
    Brand: "Acme", Type: "Shirts", Size: "S, M",
    "Price range": "20.00 to 25.00 GBP, depending on the option", "Sold out options": "S",
  });
  assert.equal(cap.in_stock, false);
  assert.deepEqual(cap.metadata, { Brand: "Acme" });
  assert.equal(card.in_stock, true, "untracked stock never sells out");
  assert.deepEqual(r.skipped, [{ reason: "Draft, archived or hidden in Shopify", titles: ["Old Tee"] }]);
});

test("Shopify: current column names, and a file without quantities", () => {
  const r = read(`
Title,URL handle,Description,Vendor,Type,Tags,Published on online store,Status,Option1 name,Option1 value,Price,Inventory tracker,Continue selling when out of stock,Product image URL
Mug,mug,Holds tea,Acme,,,TRUE,Active,Title,Default Title,8.50,shopify,DENY,https://cdn.example/m.jpg`);
  assert.equal(r.format, "shopify");
  assert.equal(r.products[0].price, 8.5);
  assert.equal(r.products[0].in_stock, true);
  assert.match(r.warnings.join(), /no stock quantities/);
});

test("WooCommerce: variations, sales, categories and private products", () => {
  const r = read(
    `
ID,Type,SKU,Name,Published,Visibility in catalog,Short description,Description,Date sale price starts,Date sale price ends,In stock?,Stock,Sale price,Regular price,Categories,Tags,Images,Parent,External URL,Attribute 1 name,Attribute 1 value(s),Attribute 1 visible
44,variable,vneck,V-Neck,1,visible,Short,Long\\nline,,,1,,,,Clothing > Tshirts,"new, soft","https://x.example/a.jpg, https://x.example/b.jpg",,,Color,"Blue, Red",1
48,simple,beanie,Beanie,1,visible,,Warm,,2026-01-31,1,,18,20,Clothing > Accessories,,,,,Supplier code,Z9,0
49,simple,cap,Cap,1,visible,,Cool,,2027-01-31,0,0,16,18,,,,,,,,
50,simple,secret,Secret,0,visible,,,,,1,,,5,,,,,,,,
90,variation,vneck-blue,V-Neck - Blue,1,visible,,,,,1,,,15,,,,id:44,,Color,Blue,
91,variation,vneck-red,V-Neck - Red,1,visible,,,,,0,,,20,,,,vneck,,Color,Red,`,
    new Date("2026-12-28")
  );
  assert.equal(r.format, "woocommerce");
  const [vneck, beanie, cap] = r.products;
  assert.equal(r.products.length, 3);
  assert.equal(vneck.price, 15);
  assert.equal(vneck.in_stock, true);
  assert.equal(vneck.description, "Short\nLong\nline");
  assert.equal(vneck.image_url, "https://x.example/a.jpg");
  assert.equal(vneck.url, "https://shop.example/?post_type=product&p=44");
  assert.deepEqual(vneck.tags, ["Clothing", "Tshirts", "new", "soft"]);
  assert.equal(vneck.metadata?.Color, "Blue, Red");
  assert.equal(beanie.price, 20, "the sale is over");
  assert.deepEqual(beanie.metadata, {}, "hidden attributes stay private");
  assert.equal(cap.price, 16, "the sale is on");
  assert.equal(cap.in_stock, false);
  assert.deepEqual(r.skipped[0].titles, ["Secret"]);
});

test("any spreadsheet: matching columns, stable ids, unsafe links and private columns", () => {
  const r = read(`
Product Name,Price,Qty,Link,Cost price
Oak Table,"£1,250",2,javascript:alert(1),600
Oak Table,£900,0,www.shop.example/t,400
,£5,1,,`);
  assert.equal(r.format, "spreadsheet");
  assert.deepEqual(r.products.map((p) => [p.external_id, p.price, p.in_stock, p.url]), [
    ["oak-table", 1250, true, undefined],
    ["oak-table-2", 900, false, "https://www.shop.example/t"],
  ]);
  assert.ok(!JSON.stringify(r.products).includes("600"), "cost price must not be shared by default");
  assert.equal(r.skipped[0].reason, "No product name");
});

test("a title row above the column names is ignored", () => {
  const { headers, rows } = splitHeader([["", ""], ["My products", ""], ["Name", "Price"], ["Tee", "5"]]);
  assert.deepEqual(headers, ["Name", "Price"]);
  assert.equal(rows.length, 1);
});
