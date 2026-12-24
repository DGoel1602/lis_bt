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
import { Check, LoaderIcon, X } from "lucide-react";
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

function MediaPreview({ item }: { item: ProductMedia }) {
  const fileType = useFileTypeDetector(item.preview);
  const isVideo = item.file ? item.file.type.startsWith("video/") : fileType === "video";

  return isVideo ? (
    <video src={item.preview} controls className="w-fit rounded" />
  ) : (
    <img src={item.preview} alt="preview" className="w-fit rounded object-cover" />
  );
}

export default function ProductForm({ product }: { product?: dataProductType }) {
  const { user, customData, isUserLoading, isCustomDataLoading } = useUser();
  const [productId, setProductId] = useState(product?.id);
  const [mediaFiles, setMediaFiles] = useState<ProductMedia[]>(() =>
    product?.media.map((url, index) => ({ id: `existing-${index}`, url, preview: url })) ?? []
  );
  const previewUrls = useRef(new Set<string>());
  const [status, setStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [mediaError, setMediaError] = useState("");

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: product?.title ?? "",
      type: product?.type ?? "Other",
      sizes: product?.sizes ?? [],
      dispatch: getDispatchText(product?.dispatch ?? ""),
      inStock: product?.inStock ?? true,
      description: product?.description ?? "",
      price: product?.price ?? 0,
      customPrice: product?.customPrice ?? 0,
      unstitchPrice: product?.unstitchPrice ?? 0,
    },
  });
  const { isSubmitting } = form.formState;
  const price = useWatch({ control: form.control, name: "price" });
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

  function onDragEnd(result: DropResult) {
    if (!result.destination) return;
    const items = [...mediaFiles];
    const [moved] = items.splice(result.source.index, 1);
    items.splice(result.destination.index, 0, moved);
    setMediaFiles(items);
    setStatus(null);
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
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          onChange={() => setStatus(null)}
          className="m-5"
        >
          <fieldset disabled={isSubmitting} className="space-y-8 min-w-0">
            <h1 className="text-2xl font-bold">{productId ? "Edit product" : "Make product"}</h1>
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Title</FormLabel>
                  <FormControl>
                    <Input placeholder="Title" {...field} />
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
                  <FormLabel>Type</FormLabel>
                  <FormControl>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                    >
                      <SelectTrigger className="w-[180px]">
                        <SelectValue placeholder="Other" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectLabel>Type</SelectLabel>
                          {[...collections, "Other"].map((c) => {
                            return (
                              <SelectItem key={c} value={c}>
                                {c}
                              </SelectItem>
                            );
                          })}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="sizes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Sizes</FormLabel>
                  <FormControl>
                    <ToggleGroup
                      type="multiple"
                      className="flex flex-wrap gap-2"
                      value={field.value}
                      onValueChange={field.onChange}
                    >
                      {sizes.map((size) => (
                        <ToggleGroupItem
                          key={size}
                          value={size}
                          className="px-20 py-2 text-lg rounded-xl border w-fit data-[state=on]:bg-slate-800 data-[state=on]:text-white"
                        >
                          <p>{size}</p>
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="dispatch"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Dispatch</FormLabel>
                  <FormControl>
                    <RadioGroup
                      className="flex flex-col gap-2 mt-3"
                      value={field.value}
                      onValueChange={field.onChange}
                    >
                      {dispatchOptions.map((type) => (
                        <div className="flex gap-3" key={type}>
                          <RadioGroupItem
                            key={type}
                            value={type}
                            id={type}
                            className="px-2 py-2 text-lg rounded-xl border w-fit"
                          />
                          <Label htmlFor={type}>{type}</Label>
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
                <FormItem>
                  <FormLabel>In Stock</FormLabel>
                  <FormControl>
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="inStock-switch"
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                      <Label htmlFor="inStock-switch">In stock</Label>
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Textarea placeholder="" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="price"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Normal Price</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min="1"
                      step="any"
                      {...field}
                      value={Number.isNaN(field.value) ? "" : field.value}
                      onChange={(event) => field.onChange(event.target.valueAsNumber)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="customPrice"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Customised Price</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min="1"
                      step="any"
                      {...field}
                      value={Number.isNaN(field.value) ? "" : field.value}
                      onChange={(event) => field.onChange(event.target.valueAsNumber)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="unstitchPrice"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Unstitched Price</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min="1"
                      step="any"
                      {...field}
                      value={Number.isNaN(field.value) ? "" : field.value}
                      onChange={(event) => field.onChange(event.target.valueAsNumber)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div>
              <Label htmlFor="product-media">Images and videos</Label>
              <Input
                id="product-media"
                type="file"
                name="file"
                accept="image/*,video/*"
                multiple
                onChange={handleFileChange}
              />
              {mediaError && <p role="alert" className="text-sm text-red-500 mt-2">{mediaError}</p>}
            </div>

            {mediaFiles.length > 0 && (
              <DragDropContext onDragEnd={onDragEnd}>
                <Droppable droppableId="droppable" direction="horizontal">
                  {(provided) => (
                    <div
                      {...provided.droppableProps}
                      ref={provided.innerRef}
                      className="flex max-h-[80vh] overflow-x-auto relative max-w-[95%]"
                    >
                      {mediaFiles.map((item, index) => (
                        <Draggable
                          key={item.id}
                          draggableId={item.id}
                          index={index}
                          isDragDisabled={isSubmitting}
                        >
                          {(provided) => (
                            <div
                              ref={provided.innerRef}
                              {...provided.draggableProps}
                              {...provided.dragHandleProps}
                              className="cursor-grab p-1 basis-[40%] shrink-0 py-5 border-2 border-black active:cursor-grabbing"
                            >
                              <div className="relative w-fit">
                                <MediaPreview item={item} />
                                <button
                                  type="button"
                                  aria-label={`Remove media ${index + 1}`}
                                  onClick={() => remove(item.id)}
                                  className="absolute top-3 right-3 rounded-full bg-white w-5 h-5 flex items-center justify-center"
                                >
                                  <X className="w-4" />
                                </button>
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

            {isSubmitting && (
              <div role="status" className="flex items-center gap-2">
                <LoaderIcon className="w-5 animate-spin" />
                Saving product...
              </div>
            )}
            {status && (
              <div
                role={status.type === "error" ? "alert" : "status"}
                className={`flex items-center gap-2 ${status.type === "error" ? "text-red-500" : "text-green-600"}`}
              >
                {status.type === "success" && <Check className="w-5" />}
                {status.message}
              </div>
            )}
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Saving..." : productId ? "Save changes" : "Submit"}
            </Button>
          </fieldset>
        </form>
      </Form>
      <Footer />
    </>
  );
}
