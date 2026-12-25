"use client";

import { genUploader } from "uploadthing/client";
import type { UploadRouter } from "@/app/api/uploadthing/core";
import Header from "../components/header";
import Footer from "../components/footer";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { v4 as uuidv4 } from "uuid";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { z } from "zod";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useEffect, useRef, useState } from "react";
import { Check, GripVertical, LoaderIcon, Plus, X } from "lucide-react";
import Link from "next/link";
import {
  DragDropContext,
  Droppable,
  Draggable,
  type DropResult,
} from "@hello-pangea/dnd";
import { addProduct } from "../(data)/addProduct";
import { updateProduct } from "../(data)/updateProduct";
import type { dataProductType } from "../(data)/getProducts";
import { productSchema } from "../(data)/product-schema";
import { getSalePrice } from "@/lib/product-price";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import webpfy from "webpfy";
import { useUser } from "../components/auth-context";
import { useFileTypeDetector } from "../components/fileDetector";
import {
  collections,
  sizes,
  dispatchOptions,
  getDispatchText,
} from "@/lib/product-options";
import {
  uploadProductMedia,
  validateImageCover,
  type CoverMediaType,
  type ProductMedia,
} from "./product-media";

const { uploadFiles } = genUploader<UploadRouter>();
const formSchema = productSchema.omit({ media: true });

function detectCoverMedia(url: string): Promise<CoverMediaType> {
  return new Promise((resolve) => {
    const image = new Image();
    const video = document.createElement("video");
    const timeout = window.setTimeout(() => finish("unavailable"), 10000);

    function finish(type: CoverMediaType) {
      window.clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      video.onloadedmetadata = null;
      video.onerror = null;
      image.src = "";
      video.removeAttribute("src");
      video.load();
      resolve(type);
    }

    image.onload = () => finish("image");
    image.onerror = () => {
      video.onloadedmetadata = () => finish("video");
      video.onerror = () => finish("unavailable");
      video.preload = "metadata";
      video.src = url;
    };
    image.src = url;
  });
}

function MediaPreview({ item, index }: { item: ProductMedia; index: number }) {
  const fileType = useFileTypeDetector(item.preview);
  const isVideo = item.file ? item.file.type.startsWith("video/") : fileType === "video";

  return isVideo ? (
    <video src={item.preview} controls className="h-full w-full object-contain" />
  ) : (
    <img src={item.preview} alt={`Product media ${index + 1}`} className="h-full w-full object-contain" />
  );
}

export default function ProductForm({ product }: { product?: dataProductType }) {
  const { user, customData, isUserLoading, isCustomDataLoading } = useUser();
  const [productId, setProductId] = useState(product?.id);
  const [mediaFiles, setMediaFiles] = useState<ProductMedia[]>(() =>
    product?.media.map((url, index) => ({ id: `existing-${index}`, url, preview: url })) ?? []
  );
  const previewUrls = useRef(new Set<string>());
  const mediaInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [mediaError, setMediaError] = useState("");
  const savedDispatch = getDispatchText(product?.dispatch ?? "");
  const availableDispatchOptions = savedDispatch && !dispatchOptions.includes(savedDispatch)
    ? [...dispatchOptions, savedDispatch]
    : dispatchOptions;
  const categoryOptions = Array.from(new Set([...collections, "Other", ...(product ? [product.type] : [])]));
  const sizeOptions = Array.from(new Set([...sizes, ...(product?.sizes ?? [])]));
  const otherSizes = ["Unstitched", "Customized", "One Size"];
  const sizeGroups = [
    { label: "Adult sizes", options: sizeOptions.filter((size) => !otherSizes.includes(size) && !/(months|years)$/.test(size)) },
    { label: "Children's sizes", options: sizeOptions.filter((size) => /(months|years)$/.test(size)) },
    { label: "Other options", options: sizeOptions.filter((size) => otherSizes.includes(size)) },
  ];

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: product?.title ?? "",
      type: product?.type ?? "Other",
      sizes: product?.sizes ?? [],
      dispatch: savedDispatch,
      inStock: product?.inStock ?? true,
      description: product?.description ?? "",
      price: product?.price ?? 0,
      customPrice: product?.customPrice ?? 0,
      unstitchPrice: product?.unstitchPrice ?? 0,
      salePercent: product?.salePercent ?? 0,
    },
  });
  const { isSubmitting } = form.formState;
  const price = useWatch({ control: form.control, name: "price" });
  const salePercent = useWatch({ control: form.control, name: "salePercent" }) ?? 0;
  const selectedSizes = useWatch({ control: form.control, name: "sizes" });

  useEffect(() => {
    if (productId || !Number.isFinite(price) || price < 1) return;

    if (!selectedSizes.includes("Unstitched") && !form.getFieldState("unstitchPrice").isDirty) {
      form.setValue("unstitchPrice", price);
    }
    if (!selectedSizes.includes("Customized") && !form.getFieldState("customPrice").isDirty) {
      form.setValue("customPrice", price);
    }
  }, [price, selectedSizes, productId, form]);

  useEffect(() => {
    const urls = previewUrls.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  async function onSubmit(values: z.infer<typeof formSchema>) {
    setStatus(null);
    if (mediaFiles.length === 0) {
      setMediaError("Add at least one image or video.");
      return;
    }
    setMediaError("");

    try {
      // Listing and enquiry thumbnails use the first media item as the cover.
      await validateImageCover(mediaFiles[0], detectCoverMedia);
      const media = await uploadProductMedia(
        mediaFiles,
        async (file) => {
          let uploadFile = file;
          const isVideo = file.type.startsWith("video/");
          if (!isVideo) {
            const { webpBlob, fileName } = await webpfy({ image: file });
            uploadFile = new File([webpBlob], fileName, { type: "image/webp" });
          }
          const responses = await uploadFiles(isVideo ? "videoUploader" : "imageUploader", {
            files: [uploadFile],
          });
          const url = responses[0]?.ufsUrl;
          if (!url) throw new Error(`Upload failed for ${file.name}. Please try again.`);
          return url;
        },
        (uploaded, url) => {
          setMediaFiles((items) =>
            items.map((item) => item.id === uploaded.id ? { ...item, url } : item)
          );
        }
      );

      const input = { ...values, media };
      if (productId) {
        const result = await updateProduct({ ...input, id: productId });
        if (!result.success) throw new Error(result.error || "Could not save the product.");
      } else {
        const result = await addProduct(input);
        if (!result.success) throw new Error(result.error || "Could not create the product.");
        setProductId(result.id);
      }
      setStatus({
        type: "success",
        message: productId ? "Product saved." : "Product created.",
      });
    } catch (error) {
      setStatus({
        type: "error",
        message: error instanceof Error
          ? error.message
          : "Could not save the product. Please try again.",
      });
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.some((file) => !file.type.startsWith("image/") && !file.type.startsWith("video/"))) {
      setMediaError("Choose image or video files.");
      return;
    }

    const added = files.map((file) => {
      const preview = URL.createObjectURL(file);
      previewUrls.current.add(preview);
      return { id: uuidv4(), file, preview };
    });
    setMediaFiles((items) => [...items, ...added]);
    setMediaError("");
    setStatus(null);
  }

  function remove(id: string) {
    const item = mediaFiles.find((file) => file.id === id);
    if (item && previewUrls.current.delete(item.preview)) URL.revokeObjectURL(item.preview);
    setMediaFiles((items) => items.filter((file) => file.id !== id));
    setStatus(null);
  }

  function moveMedia(from: number, to: number) {
    if (to < 0 || to >= mediaFiles.length) return;
    setMediaFiles((items) => {
      const reordered = [...items];
      const [moved] = reordered.splice(from, 1);
      reordered.splice(to, 0, moved);
      return reordered;
    });
    setStatus(null);
  }

  function onDragEnd(result: DropResult) {
    if (result.destination) moveMedia(result.source.index, result.destination.index);
  }

  if (isUserLoading || isCustomDataLoading) {
    return <div className="m-5" role="status">Loading...</div>;
  }
  if (!user || !customData.admin) {
    return <div className="m-5">404 Unauthorized</div>;
  }

  return (
    <>
      <Header collections={collections} />
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        <Form {...form}>
          <form noValidate onSubmit={form.handleSubmit(onSubmit)} onChange={() => setStatus(null)}>
            <fieldset disabled={isSubmitting} className="min-w-0 space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6">
                <h1 className="text-2xl font-bold">{productId ? "Edit product" : "Create product"}</h1>
                <Button asChild variant="outline" className="min-h-11">
                  <Link href="/search">Back to products</Link>
                </Button>
              </div>

              <section aria-labelledby="product-details-heading" className="space-y-5">
                <h2 id="product-details-heading" className="text-lg font-semibold">Product details</h2>
                <div className="grid gap-5 sm:grid-cols-3">
                  <FormField
                    control={form.control}
                    name="title"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-2">
                        <FormLabel>Title</FormLabel>
                        <FormControl>
                          <Input className="h-11" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="type"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Category</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger ref={field.ref} onBlur={field.onBlur} className="min-h-11 w-full">
                              <SelectValue placeholder="Choose a category" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectGroup>
                              <SelectLabel>Category</SelectLabel>
                              {categoryOptions.map((category) => (
                                <SelectItem key={category} value={category}>{category}</SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description</FormLabel>
                      <FormControl>
                        <Textarea rows={4} className="min-h-28 resize-y" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </section>

              <section aria-labelledby="product-availability-heading" className="space-y-6 border-t border-slate-200 pt-6">
                <h2 id="product-availability-heading" className="text-lg font-semibold">Sizes and availability</h2>
                <FormField
                  control={form.control}
                  name="sizes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Sizes</FormLabel>
                      <FormControl>
                        <ToggleGroup
                          ref={field.ref}
                          type="multiple"
                          aria-label="Sizes"
                          className="w-full flex-col items-stretch gap-4"
                          value={field.value}
                          onValueChange={field.onChange}
                          onBlur={field.onBlur}
                        >
                          {sizeGroups.map((group) => (
                            <div key={group.label} className="space-y-2" role="group" aria-label={group.label}>
                              <p className="text-sm text-slate-600">{group.label}</p>
                              <div className="flex flex-wrap gap-2">
                                {group.options.map((size) => (
                                  <ToggleGroupItem
                                    key={size}
                                    value={size}
                                    className="min-h-11 min-w-11 flex-none rounded-md border border-slate-300 px-3 text-sm first:rounded-md last:rounded-md data-[state=on]:border-slate-800 data-[state=on]:bg-slate-800 data-[state=on]:text-white"
                                  >
                                    {size}
                                  </ToggleGroupItem>
                                ))}
                              </div>
                            </div>
                          ))}
                        </ToggleGroup>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="grid gap-6 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="dispatch"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Dispatch</FormLabel>
                        <FormControl>
                          <RadioGroup ref={field.ref} value={field.value} onValueChange={field.onChange} onBlur={field.onBlur} aria-label="Dispatch" className="gap-1">
                            {availableDispatchOptions.map((option, index) => (
                              <div className="flex min-h-11 items-center gap-3" key={option}>
                                <RadioGroupItem value={option} id={`dispatch-${index}`} />
                                <Label htmlFor={`dispatch-${index}`} className="flex min-h-11 flex-1 items-center leading-5">{option}</Label>
                              </div>
                            ))}
                          </RadioGroup>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="inStock"
                    render={({ field }) => (
                      <FormItem className="flex min-h-11 items-center gap-3 self-start sm:mt-6">
                        <FormControl>
                          <Switch checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                        <FormLabel className="flex min-h-11 items-center">In stock</FormLabel>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </section>

              <section aria-labelledby="product-pricing-heading" className="space-y-5 border-t border-slate-200 pt-6">
                <h2 id="product-pricing-heading" className="text-lg font-semibold">Pricing (USD)</h2>
                <FormField
                  control={form.control}
                  name="salePercent"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Sale</FormLabel>
                      <FormControl>
                        <RadioGroup
                          ref={field.ref}
                          value={String(field.value ?? 0)}
                          onValueChange={(value) => field.onChange(Number(value))}
                          onBlur={field.onBlur}
                          aria-label="Sale"
                          className="grid grid-cols-3 gap-x-4 gap-y-0 sm:flex sm:flex-wrap sm:gap-x-6"
                        >
                          {[0, 10, 20, 30, 40, 50].map((percent) => (
                            <div key={percent} className="flex min-h-11 items-center gap-2">
                              <RadioGroupItem value={String(percent)} id={`sale-${percent}`} />
                              <Label htmlFor={`sale-${percent}`} className="flex min-h-11 flex-1 items-center">
                                {percent ? `${percent}%` : "None"}
                              </Label>
                            </div>
                          ))}
                        </RadioGroup>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="grid gap-5 sm:grid-cols-3">
                  {([
                    { name: "price", label: "Standard price" },
                    { name: "customPrice", label: "Customized price" },
                    { name: "unstitchPrice", label: "Unstitched price" },
                  ] as const).map(({ name, label }) => (
                    <FormField
                      key={name}
                      control={form.control}
                      name={name}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{label}</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              inputMode="decimal"
                              min="1"
                              step="any"
                              className="h-11"
                              {...field}
                              value={Number.isNaN(field.value) ? "" : field.value}
                              onChange={(event) => field.onChange(event.target.valueAsNumber)}
                            />
                          </FormControl>
                          {salePercent > 0 && Number.isFinite(field.value) && field.value >= 1 && (
                            <p className="text-sm text-slate-600">
                              Sale price: ${getSalePrice(field.value, salePercent).toFixed(2)}
                            </p>
                          )}
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ))}
                </div>
              </section>

              <section aria-labelledby="product-media-heading" className="space-y-4 border-t border-slate-200 pt-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="product-media-heading" className="text-lg font-semibold">Images and videos</h2>
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => mediaInput.current?.click()}>
                    <Plus aria-hidden="true" />
                    Add images or videos
                  </Button>
                </div>
                <Input
                  ref={mediaInput}
                  id="product-media"
                  type="file"
                  name="file"
                  accept="image/*,video/*"
                  multiple
                  aria-label="Add images or videos"
                  className="sr-only"
                  tabIndex={-1}
                  onChange={handleFileChange}
                />
                {mediaError && <p role="alert" className="text-sm text-red-500">{mediaError}</p>}
                {mediaFiles.length === 0 && <p className="text-sm text-slate-500">No images or videos added.</p>}

                {mediaFiles.length > 0 && (
                  <DragDropContext onDragEnd={onDragEnd}>
                    <Droppable droppableId="droppable" direction="horizontal">
                      {(provided) => (
                        <div {...provided.droppableProps} ref={provided.innerRef} className="flex gap-3 overflow-x-auto pb-2">
                          {mediaFiles.map((item, index) => (
                            <Draggable key={item.id} draggableId={item.id} index={index} isDragDisabled={isSubmitting} disableInteractiveElementBlocking>
                              {(provided) => (
                                <div ref={provided.innerRef} {...provided.draggableProps} className="w-44 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-white">
                                  <div className="flex items-center justify-between">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      {...provided.dragHandleProps}
                                      aria-label={`Drag media ${index + 1} to reorder`}
                                      className="h-11 w-11 cursor-grab active:cursor-grabbing"
                                    >
                                      <GripVertical aria-hidden="true" />
                                    </Button>
                                    <span className="text-xs font-medium text-slate-700">{index === 0 ? "Cover" : `Media ${index + 1}`}</span>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      aria-label={`Remove media ${index + 1}`}
                                      onClick={() => remove(item.id)}
                                      className="h-11 w-11"
                                    >
                                      <X aria-hidden="true" />
                                    </Button>
                                  </div>
                                  <div className="aspect-4/5 bg-slate-50">
                                    <MediaPreview item={item} index={index} />
                                  </div>
                                  <div className="grid grid-cols-2 gap-2 border-t border-slate-200 p-2">
                                    <Button type="button" variant="outline" className="min-h-11 px-2 text-xs" disabled={index === 0} aria-label={`Move media ${index + 1} left`} onClick={() => moveMedia(index, index - 1)}>
                                      Previous
                                    </Button>
                                    <Button type="button" variant="outline" className="min-h-11 px-2 text-xs" disabled={index === mediaFiles.length - 1} aria-label={`Move media ${index + 1} right`} onClick={() => moveMedia(index, index + 1)}>
                                      Next
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </Draggable>
                          ))}
                          {provided.placeholder}
                        </div>
                      )}
                    </Droppable>
                  </DragDropContext>
                )}
              </section>

              <div className="flex flex-col gap-4 border-t border-slate-200 pt-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  {isSubmitting && (
                    <div role="status" className="flex items-center gap-2">
                      <LoaderIcon className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Saving product...
                    </div>
                  )}
                  {status && (
                    <div role={status.type === "error" ? "alert" : "status"} className={`flex items-center gap-2 ${status.type === "error" ? "text-red-500" : "text-green-600"}`}>
                      {status.type === "success" && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                      {status.message}
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-3 sm:ml-auto sm:flex-row">
                  {status?.type === "success" && productId && (
                    <Button asChild variant="outline" className="min-h-11">
                      <Link href={`/products/${productId}`}>View product</Link>
                    </Button>
                  )}
                  <Button type="submit" disabled={isSubmitting} className="min-h-11">
                    {isSubmitting ? "Saving..." : productId ? "Save changes" : "Create product"}
                  </Button>
                </div>
              </div>
            </fieldset>
          </form>
        </Form>
      </main>
      <Footer />
    </>
  );
}
