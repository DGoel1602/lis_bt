import { notFound } from "next/navigation";
import getProductById from "../(data)/getProductById";
import ProductForm from "./ProductForm";

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string | string[] }>;
}) {
  const { edit } = await searchParams;
  const productId = Array.isArray(edit) ? edit[0] : edit;
  const product = productId ? await getProductById(productId) : null;

  if (productId && !product) notFound();

  return <ProductForm key={product?.id ?? "new"} product={product ?? undefined} />;
}
