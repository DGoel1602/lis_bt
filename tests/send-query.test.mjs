import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { isValidPhoneNumber } from "libphonenumber-js/min";
import { supportedCurrencies } from "../lib/exchange-rate.ts";

// Execute the actual server action with local adapters; no Next server, database,
// exchange-rate provider, or email provider is contacted by these tests.
const source = readFileSync(new URL("../app/(data)/sendQuery.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

const user = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "customer@example.test",
  email_confirmed_at: "2026-12-01T00:00:00Z",
  user_metadata: { full_name: "Verified Customer" },
};
const product = {
  id: "product-1", title: "Silk saree", type: "Sarees", sizes: ["M", "Customized"],
  dispatch: "Ready to be shipped!", in_stock: true, media: ["https://example.test/saree.jpg"],
  description: "A silk saree", price: 50, custom_price: 60, unstitch_price: 40,
  created_at: "2026-12-01T00:00:00Z", sale_percent: 30,
};
const input = {
  requestId: "22222222-2222-4222-8222-222222222222",
  customerPhone: "+16892677473",
  query: "Please tell me about these items.",
  cartItems: [{ productId: product.id, size: "M", quantity: 2 }],
  currencyCode: "CAD",
};

function actionWith(options = {}) {
  const events = [];
  const sent = [];
  const client = {
    auth: { getUser: async () => {
      events.push("auth");
      return { data: { user: "user" in options ? options.user : user }, error: null };
    } },
    rpc: async (name, args) => {
      events.push("quota");
      assert.equal(name, "claim_inquiry_send");
      assert.equal(args.p_request_id, input.requestId);
      return options.quotaError ? { data: null, error: { message: "Missing RPC" } }
        : { data: options.quota ?? { allowed: true, retry_after_seconds: 0 }, error: null };
    },
    from: (table) => {
      assert.equal(table, "products");
      return { select: () => ({ in: async (_, ids) => {
        events.push("products");
        assert.deepEqual(Array.from(ids), [product.id]);
        return { data: options.products ?? [product], error: options.productError ? { message: "Unavailable" } : null };
      } }) };
    },
  };
  class MockResend {
    emails = { send: async (payload, requestOptions) => {
      const kind = payload.to === user.email ? "customer" : "internal";
      events.push(kind);
      sent.push({ kind, payload, options: requestOptions });
      if (options.throwEmail === kind) throw new Error("Mock email timeout");
      return options.failEmail === kind ? { data: null, error: { message: "Mock email rejection" } }
        : { data: { id: `accepted-${kind}` }, error: null };
    } };
  }
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, process: { env: { RESEND_API_KEY: "local-test-key" } },
    console: { error() {} },
    require: (name) => {
      if (name === "resend") return { Resend: MockResend };
      if (name === "zod") return { z };
      if (name === "libphonenumber-js/min") return { isValidPhoneNumber };
      if (name === "react") return { createElement: (type, props) => ({ type, props }) };
      if (name.includes("Template")) return { default: name };
      if (name === "@/utils/supabase/server") return { createClient: async () => client };
      if (name === "@/lib/exchange-rate") return {
        supportedCurrencies,
        getExchangeRate: async (currency) => {
          events.push("rate");
          assert.equal(currency, input.currencyCode);
          if (options.rateError) throw new Error("Exchange rate unavailable");
          return 1.5;
        },
      };
      throw new Error(`Unexpected server action import: ${name}`);
    },
  });
  return { sendQuery: exports.sendQuery, sent, events };
}

test("inquiries require a verified account email before any quota or email calls", async () => {
  for (const account of [null, { ...user, email_confirmed_at: undefined }]) {
    const action = actionWith({ user: account });
    assert.equal((await action.sendQuery(input)).success, false);
    assert.deepEqual(action.events, ["auth"]);
  }
});

test("server validation rejects forged fields and malformed wishlist inputs", async () => {
  for (const invalid of [
    { ...input, customerEmail: "someone-else@example.test" },
    { ...input, exchangeRate: 0.01 },
    { ...input, customerPhone: "invalid" },
    { ...input, cartItems: [] },
    { ...input, cartItems: [{ ...input.cartItems[0], quantity: -1 }] },
    { ...input, cartItems: [{ ...input.cartItems[0], quantity: 1.5 }] },
    { ...input, cartItems: [{ ...input.cartItems[0], product: { price: 0.01 } }] },
    { ...input, cartItems: [{ ...input.cartItems[0], salePercent: 50 }] },
    { ...input, currencyCode: "XYZ" },
    { ...input, requestId: "" },
  ]) {
    const action = actionWith();
    assert.equal((await action.sendQuery(invalid)).success, false);
    assert.equal(action.sent.length, 0);
    assert.equal(action.events.length, 0);
  }
});

test("durable cooldown/daily quota and missing RPC fail closed before provider calls", async () => {
  for (const options of [
    { quota: { allowed: false, retry_after_seconds: 60 } },
    { quota: { allowed: false, retry_after_seconds: 86400 } },
    { quotaError: true },
  ]) {
    const action = actionWith(options);
    assert.equal((await action.sendQuery(input)).success, false);
    assert.deepEqual(action.events, ["auth", "quota"]);
    assert.equal(action.sent.length, 0);
  }
});

test("missing products, invalid sizes, and unavailable rates send no emails", async () => {
  for (const options of [{ products: [] }, { products: [{ ...product, sizes: ["L"] }] }, { rateError: true }, { productError: true }]) {
    const action = actionWith(options);
    assert.equal((await action.sendQuery(input)).success, false);
    assert.equal(action.sent.length, 0);
  }
});

test("email recipients, product prices, and rates come from trusted server sources", async () => {
  const action = actionWith();
  const result = await action.sendQuery(input);
  assert.equal(result.success, true);
  assert.equal(result.customerReceiptSent, true);
  assert.deepEqual(action.sent.map((mail) => mail.kind), ["internal", "customer"]);
  for (const mail of action.sent) {
    assert.equal(mail.payload.react.props.customerEmail, user.email);
    assert.equal(mail.payload.react.props.customerName, user.user_metadata.full_name);
    assert.equal(mail.payload.react.props.exchangeRate, 1.5);
    assert.equal(mail.payload.react.props.cartItems[0].product.price, product.price);
    assert.equal(mail.payload.react.props.cartItems[0].product.salePercent, product.sale_percent);
    assert.equal(mail.payload.react.props.cartItems[0].quantity, 2);
  }
});

test("inquiries use no sale for older products without a saved discount", async () => {
  const action = actionWith({ products: [{ ...product, sale_percent: undefined }] });
  assert.equal((await action.sendQuery(input)).success, true);
  assert.ok(action.sent.every((mail) => mail.payload.react.props.cartItems[0].product.salePercent === 0));
});

test("internal email failure sends no customer confirmation and retries keep the reference/key", async () => {
  const action = actionWith({ failEmail: "internal" });
  const first = await action.sendQuery(input);
  const retry = await action.sendQuery(input);
  assert.equal(first.success, false);
  assert.equal(retry.orderId, input.requestId);
  assert.equal(first.orderId, retry.orderId);
  assert.deepEqual(action.sent.map((mail) => mail.kind), ["internal", "internal"]);
  assert.equal(action.sent[0].options.idempotencyKey, action.sent[1].options.idempotencyKey);
});

test("a customer receipt rejection or timeout does not turn an accepted inquiry into failure", async () => {
  for (const options of [{ failEmail: "customer" }, { throwEmail: "customer" }]) {
    const action = actionWith(options);
    const result = await action.sendQuery(input);
    assert.equal(result.success, true);
    assert.equal(result.customerReceiptSent, false);
    assert.equal(result.orderId, input.requestId);
    assert.deepEqual(action.sent.map((mail) => mail.kind), ["internal", "customer"]);
  }
});
