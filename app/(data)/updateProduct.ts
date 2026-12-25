"use server";

import { revalidatePath } from "next/cache";
import { dataProductType } from "./getProducts";
import { createClient } from "@/utils/supabase/server";
import { productUpdateSchema } from "./product-schema";

export async function updateProduct(
  product: Partial<Omit<dataProductType, "createdAt">> & { id: string }
): Promise<{ success: boolean; error?: string }> {
  const parsed = productUpdateSchema.safeParse(product);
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
    // Undefined fields are omitted by the client, preserving partial updates.
    const { error } = await supabase.from("products").update({
      title: values.title,
      description: values.description,
      media: values.media,
      price: values.price,
      custom_price: values.customPrice,
      unstitch_price: values.unstitchPrice,
      sale_percent: values.salePercent,
      dispatch: values.dispatch,
      sizes: values.sizes,
      in_stock: values.inStock,
      type: values.type,
    }).eq("id", values.id).select("id").single();

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath(`/products/${values.id}`);
    revalidatePath("/search");
    revalidatePath("/admin");
    return { success: true };
  } catch (error: unknown) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to update product" };
  }
}
