import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const products = Array.from({ length: 55 }, (_, index) => ({
  id: String(index).padStart(2, "0"),
  created_at: new Date(Date.UTC(2026, 0, 55 - index)).toISOString(),
  price: 100 + Math.floor((54 - index) / 2),
  sale_percent: index % 4 === 0 ? 50 : 0,
  in_stock: index >= 25,
  dispatch: "Ready to be shipped!",
})).map((product) => ({
  ...product,
  sale_price: Math.round(product.price * (100 - product.sale_percent)) / 100,
}));
let lastQuery;
let failRequest = false;
globalThis.catalogTestClient = createClient("http://127.0.0.1:9", "test-key", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: async (url) => {
    lastQuery = new URL(url).searchParams;
    if (failRequest) return new Response(JSON.stringify({ message: "Private database error" }), { status: 400 });
    const matching = products.filter((product) => lastQuery.get("in_stock") !== "eq.true" || product.in_stock);
    matching.sort((a, b) => {
      for (const order of lastQuery.get("order").split(",")) {
        const [column, direction] = order.split(".");
        const comparison = a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0;
        if (comparison) return direction === "asc" ? comparison : -comparison;
      }
      return 0;
    });
    const offset = Number(lastQuery.get("offset"));
    const limit = Number(lastQuery.get("limit"));
    return new Response(JSON.stringify(matching.slice(offset, offset + limit)), {
      headers: { "content-type": "application/json", "content-range": `*/${matching.length}` },
    });
  } },
});
// Resolve the app aliases without loading credentials or contacting a database.
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === "@/lib/db") return { url: "data:text/javascript,export default globalThis.catalogTestClient", shortCircuit: true };
  if (specifier === "@/lib/product-options") return nextResolve(new URL("../lib/product-options.ts", import.meta.url).href, context);
  return nextResolve(specifier, context);
} });
const { default: getProducts } = await import("../app/(data)/getProducts.ts");
hooks.deregister();
delete globalThis.catalogTestClient;

test("requested sort is primary and equal values have stable ID order", async () => {
  for (const [sort, order] of [["p0", "sale_price.asc,id.asc"], ["p1", "sale_price.desc,id.asc"], ["d0", "created_at.desc,id.asc"], ["d1", "created_at.asc,id.asc"], ["", "created_at.desc,id.asc"]]) {
    await getProducts("", sort, 0, "");
    assert.equal(lastQuery.get("order"), order);
  }
  const [first] = await getProducts("", "p0", 0, "");
  const [second] = await getProducts("", "p0", 1, "");
  const expected = [...products].sort((a, b) => a.sale_price - b.sale_price || a.id.localeCompare(b.id));
  assert.deepEqual([...first, ...second].map((product) => product.id), expected.slice(0, 50).map((product) => product.id));
  assert.equal(first[0].salePercent, 50);
  assert.equal(first[0].price, products.find((product) => product.id === first[0].id).price);
});

test("stock filter applies before pagination and returns the filtered count", async () => {
  const [first, count] = await getProducts("", "", 0, "", true);
  assert.equal(lastQuery.get("in_stock"), "eq.true");
  assert.equal(count, 30);
  assert.deepEqual(first.map((product) => product.id), products.slice(25, 50).map((product) => product.id));
  const [second, nextCount] = await getProducts("", "", 1, "", true);
  assert.equal(nextCount, 30);
  assert.deepEqual(second.map((product) => product.id), products.slice(50).map((product) => product.id));
  const [, unfilteredCount] = await getProducts("", "", 0, "");
  assert.equal(unfilteredCount, 55);
  assert.equal(lastQuery.has("in_stock"), false);
});

test("query failures are reported without exposing database details", async () => {
  failRequest = true;
  try {
    await assert.rejects(getProducts("", "", 0, ""), { message: "Unable to load products. Please try again." });
  } finally {
    failRequest = false;
  }
});
