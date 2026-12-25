import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { productSchema, productUpdateSchema } from "../app/(data)/product-schema.ts";
import { getDispatchText } from "../lib/product-options.ts";

const product = {
  title: "Silk saree",
  type: "Sarees",
  sizes: ["Unstitched", "Customized"],
  dispatch: "Ships in one week",
  inStock: true,
  media: ["https://example.com/saree.jpg"],
  description: "A handwoven silk saree.",
  price: 1200,
  customPrice: 1500,
  unstitchPrice: 1000,
};

test("accepts a complete product and a full edit", () => {
  assert.deepEqual(productSchema.parse(product), product);
  assert.deepEqual(productUpdateSchema.parse({ id: "product-1", ...product }), {
    id: "product-1",
    ...product,
  });
});

test("preserves the stock-only update API without adding omitted fields", () => {
  assert.deepEqual(productUpdateSchema.parse({ id: "product-1", inStock: false }), {
    id: "product-1",
    inStock: false,
  });
});

test("accepts supported sales and rejects invalid percentages", () => {
  for (const salePercent of [0, 10, 20, 30, 40, 50]) {
    assert.equal(productSchema.parse({ ...product, salePercent }).salePercent, salePercent);
    assert.deepEqual(productUpdateSchema.parse({ id: "product-1", salePercent }), { id: "product-1", salePercent });
  }
  for (const salePercent of [-10, 1, 15, 60, 100, 10.5, NaN, Infinity, "20", null]) {
    assert.equal(productSchema.safeParse({ ...product, salePercent }).success, false);
    assert.equal(productUpdateSchema.safeParse({ id: "product-1", salePercent }).success, false);
  }
});

test("product writes preserve base prices and omitted discounts", async () => {
  const writes = [];
  const result = { data: { id: "product-1" }, error: null };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: "admin" } }, error: null }) },
    from: (table) => table === "profiles"
      ? { select: () => ({ eq: () => ({ single: async () => ({ data: { admin: true }, error: null }) }) }) }
      : {
        insert: (value) => {
          writes.push(JSON.parse(JSON.stringify(value)));
          return { select: () => ({ single: async () => result }) };
        },
        update: (value) => {
          writes.push(JSON.parse(JSON.stringify(value)));
          return { eq: () => ({ select: () => ({ single: async () => result }) }) };
        },
      },
  };
  const actions = {};
  for (const name of ["addProduct", "updateProduct"]) {
    const code = ts.transpileModule(readFileSync(new URL(`../app/(data)/${name}.ts`, import.meta.url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    vm.runInNewContext(code, {
      exports: actions,
      require: (specifier) => {
        if (specifier === "next/cache") return { revalidatePath() {} };
        if (specifier === "@/utils/supabase/server") return { createClient: async () => client };
        if (specifier === "./product-schema") return { productSchema, productUpdateSchema };
        throw new Error(`Unexpected product action import: ${specifier}`);
      },
    });
  }
  assert.equal((await actions.addProduct(product)).success, true);
  assert.equal(writes.at(-1).sale_percent, 0);
  assert.equal((await actions.addProduct({ ...product, salePercent: 30 })).success, true);
  assert.equal(writes.at(-1).sale_percent, 30);
  assert.equal(writes.at(-1).price, product.price);
  assert.equal(writes.at(-1).custom_price, product.customPrice);
  assert.equal(writes.at(-1).unstitch_price, product.unstitchPrice);
  assert.equal((await actions.updateProduct({ id: "product-1", inStock: false })).success, true);
  assert.deepEqual(writes.at(-1), { in_stock: false });
  assert.equal((await actions.updateProduct({ id: "product-1", salePercent: 0 })).success, true);
  assert.deepEqual(writes.at(-1), { sale_percent: 0 });
});

test("rejects missing IDs and empty updates", () => {
  for (const input of [{ inStock: false }, { id: "" }, { id: "  " }, { id: "product-1" }]) {
    assert.equal(productUpdateSchema.safeParse(input).success, false);
  }
  assert.equal(productUpdateSchema.safeParse({ id: "product-1", title: undefined }).success, false);
});

test("rejects unknown fields and direct database column writes", () => {
  for (const field of ["admin", "createdAt", "created_at", "custom_price", "in_stock", "sale_percent", "sale_price"]) {
    assert.equal(productSchema.safeParse({ ...product, [field]: true }).success, false);
    assert.equal(productUpdateSchema.safeParse({ id: "product-1", inStock: false, [field]: true }).success, false);
  }
});

test("requires nonempty text, sizes, and media", () => {
  for (const field of ["title", "type", "description", "dispatch"]) {
    assert.equal(productSchema.safeParse({ ...product, [field]: "   " }).success, false);
  }
  for (const field of ["sizes", "media"]) {
    for (const value of [[], [""], ["  "], [123], "one item"]) {
      assert.equal(productSchema.safeParse({ ...product, [field]: value }).success, false);
      assert.equal(productUpdateSchema.safeParse({ id: "product-1", [field]: value }).success, false);
    }
  }
});

test("rejects invalid prices and values with the wrong type without coercion", () => {
  for (const field of ["price", "customPrice", "unstitchPrice"]) {
    for (const value of [0, -1, NaN, Infinity, -Infinity, "1200", null]) {
      assert.equal(productSchema.safeParse({ ...product, [field]: value }).success, false);
      assert.equal(productUpdateSchema.safeParse({ id: "product-1", [field]: value }).success, false);
    }
  }
  assert.equal(productUpdateSchema.safeParse({ id: "product-1", inStock: "false" }).success, false);
  assert.equal(productSchema.safeParse(null).success, false);
});

test("normalizes legacy dispatch text while preserving ready and custom text", () => {
  assert.equal(getDispatchText("Will be shipped in 15-20 days."), "Will be shipped in 10-15 days.");
  assert.equal(getDispatchText("Ready to be shipped!"), "Ready to be shipped!");
  assert.equal(getDispatchText("Ships after custom fitting"), "Ships after custom fitting");
});
