import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { render } from "@react-email/render";
import { getSalePrice } from "../lib/product-price.ts";

const require = createRequire(import.meta.url);
const product = {
  id: "sale-product", title: "Silk saree", media: ["https://example.test/saree.jpg"],
  price: 39.99, customPrice: 59.99, unstitchPrice: 19.99, salePercent: 50,
};

for (const name of ["QueryCustomerTemplate", "QueryInternalTemplate"]) {
  const source = readFileSync(new URL(`../app/components/${name}.tsx`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (module) => {
      if (module === "@/lib/product-price") return { getSalePrice };
      assert.ok(["react", "@react-email/components", "@react-email/tailwind"].includes(module));
      return require(module);
    },
  });
  const Template = exports.default;

  test(`${name} shows each size's sale price in the selected currency and removes strikes for None`, async () => {
    const html = await render(React.createElement(Template, {
      customerName: "Customer", customerEmail: "customer@example.test", customerPhone: "+16892677473",
      query: "Please tell me about these items.", currencyCode: "CAD", exchangeRate: 1.5,
      cartItems: [
        { product, size: "M", quantity: 2 },
        { product, size: "Customized", quantity: 3 },
        { product, size: "Unstitched", quantity: 4 },
        { product: { ...product, salePercent: 0 }, size: "M", quantity: 1 },
      ],
    }));
    const prices = [...html.matchAll(/Price:([\s\S]*?)<\/p>/g)].map((match) => match[1].replace(/<!--.*?-->/g, "").trim());
    assert.deepEqual(prices, [
      "<s>CA$59.99</s> CA$30.00",
      "<s>CA$89.99</s> CA$45.00",
      "<s>CA$29.99</s> CA$15.00",
      "CA$59.99",
    ]);
    for (const quantity of [1, 2, 3, 4]) {
      assert.match(html.replace(/<!--.*?-->/g, ""), new RegExp(`Quantity: ${quantity}<`));
    }
  });
}
