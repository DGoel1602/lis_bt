import { collections } from "@/lib/product-options";
import getProductById from "@/app/(data)/getProductById";
import Footer from "@/app/components/footer";
import Header from "@/app/components/header";
import ProductDetailsClient from "./ProductDetailsClient";

export type ParamsType = Promise<{ id: string }>;
type Props = { params: ParamsType };

export default async function Page({ params }: Props) {
  const { id } = await params;
  const product = await getProductById(id);

  if (!product) {
    return <div>Product not found.</div>;
  }

  return (
    <div>
      <Header collections={collections} />
      <ProductDetailsClient product={product} />
      <Footer />
    </div>
  );
}
