export type ProductMedia = {
  id: string;
  preview: string;
  url?: string;
  file?: File;
};

export type CoverMediaType = "image" | "video" | "unavailable";

export async function validateImageCover(
  cover: ProductMedia,
  detectExistingMedia: (url: string) => Promise<CoverMediaType>
): Promise<void> {
  const type = cover.file
    ? cover.file.type.startsWith("image/") ? "image" : "video"
    : await detectExistingMedia(cover.url ?? cover.preview);

  if (type === "video") throw new Error("Move an image to the first position.");
  if (type !== "image") {
    throw new Error("The first image could not be loaded. Try again or choose another image.");
  }
}

// Report each upload immediately so failed saves can reuse completed uploads.
export async function uploadProductMedia(
  media: ProductMedia[],
  uploadFile: (file: File) => Promise<string>,
  onUploaded: (item: ProductMedia, url: string) => void
): Promise<string[]> {
  const urls: string[] = [];

  for (const item of media) {
    if (item.url) {
      urls.push(item.url);
      continue;
    }

    if (!item.file) throw new Error("A selected media file is missing. Add it again.");

    const url = await uploadFile(item.file);
    onUploaded(item, url);
    urls.push(url);
  }

  return urls;
}
