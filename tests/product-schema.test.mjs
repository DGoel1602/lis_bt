import assert from "node:assert/strict";
import test from "node:test";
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

test("rejects missing IDs and empty updates", () => {
  for (const input of [{ inStock: false }, { id: "" }, { id: "  " }, { id: "product-1" }]) {
    assert.equal(productUpdateSchema.safeParse(input).success, false);
  }
  assert.equal(productUpdateSchema.safeParse({ id: "product-1", title: undefined }).success, false);
});

test("rejects unknown fields and direct database column writes", () => {
  for (const field of ["admin", "createdAt", "created_at", "custom_price", "in_stock"]) {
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
