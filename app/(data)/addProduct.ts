"use server";

import { revalidatePath } from "next/cache";
import { dataProductType } from "./getProducts";
import { createClient } from "@/utils/supabase/server";
import { productSchema } from "./product-schema";

export async function addProduct(
  product: Omit<dataProductType, "id" | "createdAt" | "salePercent"> & { salePercent?: number }
): Promise<{ success: boolean; id?: string; error?: string }> {
  const parsed = productSchema.safeParse(product);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { success: false, error: `${issue.path.join(".") || "Product"}: ${issue.message}` };
  }

  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return { success: false, error: "UNAUTHORIZED" };
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("admin")
      .eq("id", user.id)
      .single();
    if (profileError || !profile?.admin) {
      return { success: false, error: "UNAUTHORIZED" };
    }

    const values = parsed.data;
    const { data, error } = await supabase.from("products").insert({
      title: values.title,
      description: values.description,
      media: values.media,
      price: values.price,
      custom_price: values.customPrice,
      unstitch_price: values.unstitchPrice,
      sale_percent: values.salePercent ?? 0,
      dispatch: values.dispatch,
      sizes: values.sizes,
      in_stock: values.inStock,
      type: values.type,
    }).select("id").single();

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/search");
    return { success: true, id: data.id };
  } catch (error: unknown) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to add product" };
  }
}
