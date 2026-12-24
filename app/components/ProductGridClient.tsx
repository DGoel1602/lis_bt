"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useState, useRef, useCallback } from "react";
import { SelectDemo } from "./sortByCombobox";
import { dataProductType } from "@/app/(data)/getProducts";
import ProductCard from "./productCard";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";

type ListPosition = {
  key: string;
  page: number;
  sort: string;
  inStock: boolean;
  scrollY: number;
};

interface ProductGridClientProps {
  initialProducts: dataProductType[];
  initialTotalCount: number;
  getProductsAction: (
    col: string,
    sort: string,
    page: number,
    search: string,
    inStockOnly?: boolean
  ) => Promise<[dataProductType[], number]>;
}

export default function ProductGridClient({
  initialProducts,
  initialTotalCount,
  getProductsAction,
}: ProductGridClientProps) {
  const searchParams = useSearchParams();
  const collection = searchParams.get("col") || "";
  const search = searchParams.get("search") || "";
  const [selectedSort, setSelectedSort] = useState("");
  const [productsData, setProductsData] =
    useState<dataProductType[]>(initialProducts);
  const [totalCount, setTotalCount] = useState<Number>(initialTotalCount);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [hasMore, setHasMore] = useState(
    initialProducts.length < initialTotalCount
  );
  const [showInStockOnly, setShowInStockOnly] = useState(false);
  const listKey = JSON.stringify([collection, search]);
  const previousQuery = useRef<{ key: string; sort: string; inStock: boolean; initialProducts: dataProductType[] } | null>(null);
  const loadedPage = useRef(0);
  const requestVersion = useRef(0);
  const pendingScroll = useRef<number | null>(null);

  const observer = useRef<IntersectionObserver | null>(null);
  const lastProductRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (observer.current) observer.current.disconnect();
      if (loading) return;
      observer.current = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && hasMore) {
          setPage((prev) => prev + 1);
        }
      });
      if (node) observer.current.observe(node);
    },
    [loading, hasMore]
  );

  async function fetchProducts(pageToLoad: number, reset = false) {
    const version = requestVersion.current;
    setLoading(true);
    setLoadError(false);
    try {
      const [fetchedProducts, count] = await getProductsAction(
        collection, selectedSort, pageToLoad, search, showInStockOnly
      );
      if (version !== requestVersion.current) return;

      if (reset) {
        setProductsData(fetchedProducts);
        setPage(0);
        setHasMore(fetchedProducts.length < count);
      } else {
        setProductsData((previous) => {
          const products = [...previous, ...fetchedProducts];
          setHasMore(products.length < count);
          return products;
        });
      }
      loadedPage.current = pageToLoad;
      setTotalCount(count);
    } catch {
      if (version !== requestVersion.current) return;
      setLoadError(true);
      setHasMore(false);
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }

  useEffect(() => {
    const previous = previousQuery.current;
    if (previous?.key === listKey && previous.sort === selectedSort && previous.inStock === showInStockOnly && previous.initialProducts === initialProducts) return;

    const saved: ListPosition | undefined = previous === null
      ? window.history.state?.productList
      : undefined;
    const restore = saved?.key === listKey && Number.isSafeInteger(saved.page) && saved.page >= 0 && Number.isFinite(saved.scrollY)
      ? saved
      : undefined;
    const sort = restore?.sort ?? selectedSort;
    const inStock = restore?.inStock ?? showInStockOnly;
    if (sort !== selectedSort || inStock !== showInStockOnly) {
      setSelectedSort(sort);
      setShowInStockOnly(inStock);
      return;
    }
    const lastPage = Math.max(0, Math.ceil(initialTotalCount / Math.max(initialProducts.length, 1)) - 1);
    const pageToRestore = Math.min(restore?.page ?? 0, lastPage);
    previousQuery.current = { key: listKey, sort, inStock, initialProducts };
    const version = ++requestVersion.current;
    setLoading(true);
    setLoadError(false);
    loadedPage.current = pageToRestore;
    setPage(pageToRestore);

    // Keep only position/filter metadata in history. Reload products so edits are
    // visible, then restore the scroll after every previously loaded page exists.
    Promise.all(Array.from({ length: pageToRestore + 1 }, (_, page) =>
      getProductsAction(collection, sort, page, search, inStock)
    )).then((pages) => {
      if (version !== requestVersion.current) return;
      const products = pages.flatMap(([items]) => items);
      const count = pages[0][1];
      pendingScroll.current = restore?.scrollY ?? null;
      setProductsData(products);
      setTotalCount(count);
      setHasMore(products.length < count);
      setLoading(false);
    }).catch(() => {
      if (version !== requestVersion.current) return;
      setLoadError(true);
      setHasMore(false);
      setLoading(false);
    });
  }, [listKey, selectedSort, showInStockOnly, initialProducts]);

  useEffect(() => {
    if (page <= loadedPage.current) return;
    fetchProducts(page);
  }, [page]);

  useLayoutEffect(() => {
    if (loading || pendingScroll.current === null) return;
    window.scrollTo(0, pendingScroll.current);
    pendingScroll.current = null;
  }, [loading, productsData]);

  function rememberPosition(event: React.MouseEvent<HTMLDivElement>) {
    const link = (event.target as Element).closest('a[href^="/products/"]');
    if (!link) return;
    const position: ListPosition = {
      key: listKey,
      page: loadedPage.current,
      sort: selectedSort,
      inStock: showInStockOnly,
      scrollY: window.scrollY,
    };
    window.history.replaceState({ ...window.history.state, productList: position }, "");
  }

  return (
    <div onClickCapture={rememberPosition} className="flex flex-col w-full max-w-7xl mx-auto px-5 mt-6">
      <div className="flex justify-between items-center">
        <p className="text-xs text-slate-800">
          {collection && `${collection}    |    `} {`${totalCount}`} Results
        </p>
        <div className="flex items-center space-x-4">
          <SelectDemo
            selectedSort={selectedSort}
            setSelectedSort={setSelectedSort}
          />
        </div>
      </div>

      <div className="flex justify-start py-3 w-full items-center space-x-2">
        <Switch
          id="in-stock-only"
          checked={showInStockOnly}
          onCheckedChange={setShowInStockOnly}
        />
        <Label htmlFor="in-stock-only">In Stock Only</Label>
      </div>

      {search && (
        <p className="w-full h-8 mt-7 flex justify-center items-center text-2xl font-[Overpass] font-thin">
          Search results for "{search}"
        </p>
      )}

      {loadError && (
        <p role="alert" className="text-sm text-red-600 mt-4">
          Unable to load products. Please refresh and try again.
        </p>
      )}

      <div className="grid grid-cols-2 row-auto gap-1 lg:grid-cols-4 md:gap-3 mb-10 mt-8">
        {productsData.map((product, idx) => {
          if (idx === productsData.length - 1) {
            return (
              <div ref={lastProductRef} key={product.id}>
                <ProductCard
                  priority={page === 0 ? true : false}
                  updateProducts={() => fetchProducts(0, true)}
                  product={product}
                />
              </div>
            );
          } else {
            return (
              <ProductCard
                key={product.id}
                priority={page === 0 ? true : false}
                updateProducts={() => fetchProducts(0, true)}
                product={product}
              />
            );
          }
        })}
        {loading &&
          new Array(10)
            .fill(null)
            .map((_, i) => (
              <Skeleton
                key={`skeleton-${i}`}
                className="w-full aspect-3/5 mb-5"
              />
            ))}
      </div>
    </div>
  );
}
