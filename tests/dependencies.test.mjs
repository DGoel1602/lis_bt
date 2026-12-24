import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { Html, Head, Body, Text, Tailwind, render } from "@react-email/components";
import { createUploadthing, createRouteHandler } from "uploadthing/next";
import { UploadThingError } from "uploadthing/server";

// These integrations use the patched transitive dependencies in package.json.
test("email rendering keeps styled HTML and plain text", async () => {
  const email = createElement(
    Html,
    null,
    createElement(Head),
    createElement(Tailwind, null,
      createElement(Body, null,
        createElement(Text, { className: "text-gray-700" }, "LIS Boutique & You")
      )
    )
  );

  const html = await render(email);
  assert.match(html, /LIS Boutique &amp; You/);
  assert.match(html, /style="[^"]*color:/);
  assert.match(await render(email, { plainText: true }), /LIS Boutique & You/);
});

test("upload routes check permission before preparing an upload", async () => {
  const f = createUploadthing();
  let checked = false;
  let allowed = false;
  let registered = false;
  const router = {
    imageUploader: f({ image: { maxFileSize: "32MB", maxFileCount: 100 } })
      .middleware(async () => {
        checked = true;
        if (!allowed) throw new UploadThingError({ code: "FORBIDDEN", message: "Unauthorized" });
        return { userId: "test" };
      })
      .onUploadComplete(async () => ({ uploadedBy: "test" })),
  };
  const { GET, POST } = createRouteHandler({
    router,
    config: {
      logLevel: "None",
      isDev: false,
      token: Buffer.from(JSON.stringify({
        apiKey: "sk_test", appId: "test", regions: ["sea1"],
      })).toString("base64"),
      fetch: async (url) => {
        assert.match(String(url), /\/route-metadata$/);
        registered = true;
        return Response.json({ ok: true });
      },
    },
  });
  const config = await GET(new Request("http://localhost/api/uploadthing"));
  assert.equal(config.status, 200);
  assert.equal((await config.json())[0].slug, "imageUploader");

  const uploadRequest = () => new Request(
    "http://localhost/api/uploadthing?actionType=upload&slug=imageUploader",
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-uploadthing-package": "test" },
      body: JSON.stringify({
        files: [{ name: "test.jpg", size: 10, type: "image/jpeg", lastModified: 0 }],
        input: null,
      }),
    }
  );
  const response = await POST(uploadRequest());
  assert.equal(checked, true);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { message: "Unauthorized" });
  assert.equal(registered, false);

  allowed = true;
  const upload = await POST(uploadRequest());
  assert.equal(upload.status, 200);
  const [file] = await upload.json();
  assert.equal(file.name, "test.jpg");
  assert.ok(file.key);
  assert.match(file.url, /^https:\/\//);
  assert.equal(registered, true);
});
