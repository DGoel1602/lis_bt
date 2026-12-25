"use server";

import { getDispatchText } from "@/lib/product-options";

import supabase from "@/lib/db";

type ProductsType = [dataProductType[], number];

export type dataProductType = {
  id: string;
  title: string;
  type: string;
  sizes: string[];
  dispatch: string;
  inStock: boolean;
  media: string[];
  description: string;
  price: number;
  customPrice: number;
  unstitchPrice: number;
  salePercent: number;
  createdAt: string;
};

export default async function getProducts(
  col: string,
  sort: string,
  page: number,
  search: string,
  inStockOnly = false
) {
  let res = supabase.from("products").select("*", { count: "exact" });
  if (col) {
    res = res.eq("type", col);
  }
  if (inStockOnly) {
    res = res.eq("in_stock", true);
  }
  res = sort === "p0" || sort === "p1"
    ? res.order("sale_price", { ascending: sort === "p0" })
    : res.order("created_at", { ascending: sort === "d1" });
  res = res.order("id", { ascending: true });
  if (search){
    res = res.or(`title.ilike.%${search}%,description.ilike.%${search}%,dispatch.ilike.%${search}%,type.ilike.%${search}%`);
  }
  
  const pageLength = 25;
  res = res.range(page * pageLength, page * pageLength + (pageLength - 1));

  const { data, count, error } = await res;
  if (error) throw new Error("Unable to load products. Please try again.");

  if (data?.length) {
    return [
      data.map((product) => {
        return {
          title: product.title,
          description: product.description,
          media: product.media,
          price: product.price,
          customPrice: product.custom_price,
          unstitchPrice: product.unstitch_price,
          salePercent: product.sale_percent ?? 0,
          dispatch: getDispatchText(product.dispatch),
          sizes: product.sizes,
          inStock: product.in_stock,
          type: product.type,
          id: product.id,
          createdAt: product.created_at,
        };
      }),
      count ?? 0,
    ] as ProductsType;
  } else {
    return [[], count ?? 0] as ProductsType;
  }
}
