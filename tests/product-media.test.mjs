import assert from "node:assert/strict";
import test from "node:test";
import { uploadProductMedia, validateImageCover } from "../app/admin/product-media.ts";

test("the cover must be an image before any upload starts", async () => {
  const localImage = { id: "image", preview: "image-preview", file: new File(["image"], "image.webp", { type: "image/webp" }) };
  const localVideo = { id: "video", preview: "video-preview", file: new File(["video"], "video.mp4", { type: "video/mp4" }) };
  const existing = { id: "existing", preview: "saved-url", url: "saved-url" };
  const noLookup = async () => assert.fail("Local files use their MIME type");

  await validateImageCover(localImage, noLookup);
  await assert.rejects(validateImageCover(localVideo, noLookup), /^Error: Move an image to the first position\.$/);
  await validateImageCover(existing, async (url) => {
    assert.equal(url, "saved-url");
    return "image";
  });
  await assert.rejects(validateImageCover(existing, async () => "video"), /Move an image to the first position\./);
  await assert.rejects(validateImageCover(existing, async () => "unavailable"), /first image could not be loaded/);
  assert.deepEqual(existing, { id: "existing", preview: "saved-url", url: "saved-url" });
});

test("media saves preserve mixed order and reuse uploads after failure", async () => {
  let media = [
    { id: "old-video", preview: "video-url", url: "video-url" },
    { id: "image", preview: "image-preview", file: new File(["image"], "image.webp", { type: "image/webp" }) },
    { id: "old-image", preview: "image-url", url: "image-url" },
    { id: "video", preview: "video-preview", file: new File(["video"], "video.mp4", { type: "video/mp4" }) },
  ];
  const attempts = [];
  const rememberUpload = (uploaded, url) => {
    media = media.map((item) => item.id === uploaded.id ? { ...item, url } : item);
  };

  await assert.rejects(uploadProductMedia(media, async (file) => {
    attempts.push(file.name);
    if (file.type.startsWith("video/")) throw new Error("Upload unavailable");
    return `uploaded-${file.name}`;
  }, rememberUpload), /Upload unavailable/);

  const urls = await uploadProductMedia(media, async (file) => {
    attempts.push(file.name);
    return `uploaded-${file.name}`;
  }, rememberUpload);

  assert.deepEqual(urls, ["video-url", "uploaded-image.webp", "image-url", "uploaded-video.mp4"]);
  assert.deepEqual(attempts, ["image.webp", "video.mp4", "video.mp4"]);

  const reordered = [media[3], media[0]];
  assert.deepEqual(await uploadProductMedia(reordered, async () => {
    assert.fail("Existing media must not be uploaded again");
  }, rememberUpload), ["uploaded-video.mp4", "video-url"]);

  assert.deepEqual(await uploadProductMedia([
    { id: "only-video", preview: "video-preview", file: new File(["video"], "only.mp4", { type: "video/mp4" }) },
  ], async (file) => {
    assert.equal(file.type, "video/mp4");
    return "only-video-url";
  }, () => {}), ["only-video-url"]);
});
