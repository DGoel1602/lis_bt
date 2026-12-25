import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsx from "react/jsx-runtime";
import currency from "currency.js";
import ts from "typescript";
import { getSalePrice } from "../lib/product-price.ts";

test("sale prices use the original price and round discounted amounts to cents", () => {
  for (const percent of [0, 10, 20, 30, 40, 50]) {
    assert.equal(getSalePrice(100, percent), 100 - percent);
  }
  assert.equal(getSalePrice(19.99, 20), 15.99);
  assert.equal(getSalePrice(1.01, 50), 0.51);
  assert.equal(getSalePrice(19.99), 19.99);
});

const CurrencyContext = React.createContext(["USD", () => {}, 1]);
const source = readFileSync(new URL("../app/components/currency.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
});
const imports = {
  react: React,
  "react/jsx-runtime": jsx,
  "../currencyContext": { CurrencyContext },
  "currency.js": currency,
  "@/lib/product-price": { getSalePrice },
};
const loaded = { exports: {} };
new Function("require", "module", "exports", outputText)((name) => {
  assert.ok(Object.hasOwn(imports, name), `Unexpected import: ${name}`);
  return imports[name];
}, loaded, loaded.exports);

test("prices strike through the original only during a sale and convert both amounts", () => {
  function render(salePercent, rate = 1, code = "USD") {
    return renderToStaticMarkup(React.createElement(CurrencyContext.Provider, {
      value: [code, () => {}, rate],
    }, React.createElement(loaded.exports.Currency, { price: 19.99, salePercent })));
  }
  for (const salePercent of [undefined, 0]) {
    const html = render(salePercent);
    assert.doesNotMatch(html, /<s[ >]|Sale price/);
    assert.match(html, /\$19\.99/);
  }
  const html = render(20, 0.8, "GBP");
  assert.match(html, /<s class=/);
  assert.match(html, /Original price:.*£15\.99<\/s>/);
  assert.match(html, /Sale price:.*£12\.79/);
});
