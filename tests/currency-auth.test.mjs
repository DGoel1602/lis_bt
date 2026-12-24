import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { getExchangeRate } from "../lib/exchange-rate.ts";

// Replace browser hooks and provider calls while running the real module code.
function loadModule(path, imports, window = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", "window", outputText)(
    (name) => {
      assert.ok(Object.hasOwn(imports, name), `Unexpected import: ${name}`);
      return imports[name];
    }, module, module.exports, window
  );
  return module.exports;
}

test("exchange rates accept supported currencies and reject failed or invalid responses", async () => {
  assert.equal(await getExchangeRate("USD", () => assert.fail("USD needs no request")), 1);
  await assert.rejects(getExchangeRate("INVALID", () => assert.fail("Invalid currency needs no request")));
  assert.equal(await getExchangeRate("GBP", async (url) => {
    assert.match(url, /base=USD&symbols=GBP$/);
    return Response.json({ rates: { GBP: 0.8 } });
  }), 0.8);
  for (const rate of [undefined, null, 0, -1, "0.8"]) {
    await assert.rejects(getExchangeRate("GBP", async () => Response.json({ rates: { GBP: rate } })));
  }
  await assert.rejects(getExchangeRate("GBP", async () => new Response("Unavailable", { status: 503 })));
  await assert.rejects(getExchangeRate("GBP", async () => { throw new Error("Offline"); }));
});

test("currency changes keep matching prices while pending, failed, or completed out of order", async () => {
  const states = [], effects = [], requests = [], errors = [], stored = new Map();
  let stateIndex = 0, effectIndex = 0;
  const react = {
    createContext: () => ({ Provider: "provider" }),
    useState(initial) {
      const index = stateIndex++;
      if (!(index in states)) states[index] = initial;
      return [states[index], (value) => {
        states[index] = typeof value === "function" ? value(states[index]) : value;
      }];
    },
    useEffect(callback, deps) {
      const index = effectIndex++;
      const previous = effects[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
        previous?.cleanup?.();
        effects[index] = { deps, cleanup: callback() };
      }
    },
  };
  const { default: CurrencyLayout } = loadModule("../app/currencyContext.tsx", {
    react,
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }) },
    sonner: { toast: { error: (message) => errors.push(message) } },
    "@/lib/exchange-rate": {
      supportedCurrencies: ["USD", "GBP", "CAD"],
      getExchangeRate: (currency) => new Promise((resolve, reject) => requests.push({ currency, resolve, reject })),
    },
  }, { localStorage: { getItem: (key) => stored.get(key), setItem: (key, value) => stored.set(key, value) } });
  function render() {
    stateIndex = effectIndex = 0;
    return CurrencyLayout({ children: null }).props.value;
  }
  function select(currency) {
    render()[1](currency);
    return render();
  }
  const selection = () => { const [currency, , rate] = render(); return [currency, rate]; };
  const settle = () => new Promise(setImmediate);

  select("GBP");
  assert.deepEqual(selection(), ["USD", 1]);
  select("USD");
  requests[0].resolve(0.8);
  await settle();
  assert.deepEqual(selection(), ["USD", 1]);

  select("CAD");
  requests[1].resolve(1.4);
  await settle();
  assert.deepEqual(selection(), ["CAD", 1.4]);
  assert.equal(stored.get("currency"), "CAD");

  select("GBP");
  requests[2].reject(new Error("Offline"));
  await settle();
  assert.deepEqual(selection(), ["CAD", 1.4]);
  assert.equal(errors.length, 1);
  select("GBP");
  assert.equal(requests.length, 4, "A failed selection can be retried");
});

test("Google callback exchanges the code and keeps return URLs on this site", async () => {
  const codes = [];
  const { GET } = loadModule("../app/(auth)/auth/callback/route.ts", {
    "next/server": { NextResponse: { redirect: (url) => Response.redirect(url, 307) } },
    "@/utils/supabase/server": { createClient: async () => ({ auth: {
      exchangeCodeForSession: async (code) => {
        codes.push(code);
        if (code === "offline") throw new Error("Offline");
        return { error: code === "expired" ? new Error("Expired") : null };
      },
    } }) },
  });
  for (const next of ["/admin", "https://shop.example/admin", "https://outside.example", "//outside.example", "javascript:alert(1)"]) {
    const request = new Request(`https://shop.example/auth/callback?code=valid&next=${encodeURIComponent(next)}`);
    const response = await GET(request);
    assert.equal(response.headers.get("location"), next.includes("admin") ? "https://shop.example/admin" : "https://shop.example/");
  }
  for (const query of ["", "?code=expired", "?code=offline", "?error=access_denied"]) {
    const response = await GET(new Request(`https://shop.example/auth/callback${query}`));
    assert.equal(response.headers.get("location"), "https://shop.example/error");
  }
  assert.deepEqual(codes, ["valid", "valid", "valid", "valid", "valid", "expired", "offline"]);
});
