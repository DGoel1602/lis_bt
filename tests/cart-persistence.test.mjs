import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const code = ts.transpileModule(readFileSync(new URL("../app/components/cartContext.tsx", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2017, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const saved = { productId: "saved", size: "M", quantity: 1 };
const guest = { productId: "guest", size: "M", quantity: 1 };
const flush = () => new Promise(setImmediate);

function mount({ guestItems = [], profileError = false, productsError = false, saveError = false, storageWriteError = false, storage = new Map(), save, salePercent } = {}) {
  if (guestItems.length) storage.set("local_cart", JSON.stringify(guestItems));
  const effects = [], writes = [], messages = [], states = [];
  let api;
  const db = { from(table) {
    if (table === "products") return { select: () => ({ in: async (_column, ids) => ({
      data: productsError ? null : ids.map(id => ({ id, title: id, media: [], sizes: ["M"], price: 10, dispatch: "Ready to be shipped!", sale_percent: salePercent })),
      error: productsError ? new Error("Product read failed") : null,
    }) }) };
    return {
      select: () => ({ eq: () => ({ single: async () => ({ data: { cart: [saved] }, error: profileError ? new Error("Profile read failed") : null }) }) }),
      update: (data) => ({ eq: () => ({ select: () => ({ single: async () => {
        writes.push(JSON.parse(JSON.stringify(data.cart)));
        return save ? save(data.cart) : { data: { id: "user" }, error: saveError ? new Error("Save failed") : null };
      } }) }) }),
    };
  } };
  const modules = {
    react: {
      createContext: () => ({ Provider: "provider" }),
      useState: initial => { const index = states.push(initial) - 1; return [initial, value => { states[index] = value; }]; },
      useRef: current => ({ current }), useCallback: fn => fn, useEffect: fn => effects.push(fn),
    },
    "react/jsx-runtime": { jsx: (_tag, props) => { api = props.value; return null; } },
    "./auth-context": { useUser: () => ({ user: { id: "user" }, isUserLoading: false }) },
    "@/utils/supabase/client": { createClient: () => db },
    "@/lib/product-options": { getDispatchText: value => value },
    sonner: { toast: { error: message => messages.push(message) } },
  };
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: name => { assert.ok(name in modules, `Unexpected import: ${name}`); return modules[name]; },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => {
        if (storageWriteError) throw new Error("Storage is full");
        storage.set(key, value);
      },
      removeItem: key => storage.delete(key),
    },
    console: { error() {} },
  });
  exports.CartProvider({ children: null });
  const cleanup = effects[0]();
  return { writes, messages, states, storage, api, cleanup };
}

test("failed wishlist reads never overwrite saved data or discard the guest cart", async () => {
  for (const failure of [{ productsError: true }, { profileError: true }]) {
    const app = mount({ ...failure, guestItems: [guest] });
    await flush();
    assert.equal(app.writes.length, 0);
    assert.deepEqual(JSON.parse(app.storage.get("local_cart")), [guest]);
    app.api.addToCart({ id: "new" }, "M", 1);
    await flush();
    assert.equal(app.writes.length, 0, "edits must not replace a wishlist that failed to load");
    assert.ok(app.messages.length);
  }
});

test("loading an existing wishlist is read-only", async () => {
  const app = mount();
  await flush();
  assert.equal(app.states[0].length, 1);
  assert.equal(app.writes.length, 0);
});

test("wishlist loading uses current product sales and defaults older products to None", async () => {
  for (const salePercent of [undefined, 0, 30]) {
    const app = mount({ salePercent });
    await flush();
    assert.equal(app.states[0][0].product.salePercent, salePercent ?? 0);
    assert.equal(app.writes.length, 0);
  }
});

test("guest merging clears guest storage only after a successful save", async () => {
  const failed = mount({ guestItems: [guest], saveError: true });
  await flush();
  assert.deepEqual(JSON.parse(failed.storage.get("local_cart")), [guest]);
  assert.equal(JSON.parse(failed.storage.get("local_cart:user")).cart.length, 2);
  assert.equal(failed.states[0].length, 2);

  const succeeded = mount({ guestItems: [guest] });
  await flush();
  assert.deepEqual(succeeded.writes, [[saved, guest]]);
  assert.equal(succeeded.storage.has("local_cart"), false);
  assert.equal(succeeded.storage.has("local_cart:user"), false);
});

test("retrying a failed save preserves subsequent removals from the merged guest wishlist", async () => {
  const app = mount({ guestItems: [guest], saveError: true });
  await flush();
  app.api.removeFromCart("guest", "M");
  await flush();
  const reloaded = mount({ storage: app.storage });
  await flush();
  assert.deepEqual(reloaded.writes, [[saved]]);
  assert.equal(reloaded.states[0].length, 1);
  assert.equal(reloaded.storage.has("local_cart"), false);
});

test("rapid edits save in order and retain the newest backup until it succeeds", async () => {
  const finish = [];
  const app = mount({ save: () => new Promise(resolve => finish.push(resolve)) });
  await flush();
  app.api.updateCartItem("saved", "M", "M", 2);
  app.api.updateCartItem("saved", "M", "M", 3);
  await flush();
  assert.equal(app.writes.length, 1);
  assert.equal(app.writes[0][0].quantity, 2);
  finish.shift()({ data: { id: "user" }, error: null });
  await flush();
  assert.equal(app.writes.length, 2);
  assert.equal(app.writes[1][0].quantity, 3);
  assert.equal(JSON.parse(app.storage.get("local_cart:user")).cart[0].quantity, 3);
  finish.shift()({ data: { id: "user" }, error: null });
  await flush();
  assert.equal(app.storage.has("local_cart:user"), false);
});

test("an abandoned load cannot merge or save a different session's wishlist", async () => {
  const app = mount({ guestItems: [guest] });
  app.cleanup();
  await flush();
  assert.equal(app.writes.length, 0);
  assert.equal(app.states[0].length, 0);
  assert.ok(app.storage.has("local_cart"));
});

test("full browser storage does not prevent account saves or claim a missing backup exists", async () => {
  for (const saveError of [false, true]) {
    const app = mount({ storageWriteError: true, saveError });
    await flush();
    app.api.updateCartItem("saved", "M", "M", 2);
    await flush();
    assert.equal(app.writes.length, 1);
    assert.equal(app.writes[0][0].quantity, 2);
    assert.equal(app.messages.length, saveError ? 1 : 0);
    if (saveError) assert.match(app.messages[0], /keep this page open/);
  }
});
