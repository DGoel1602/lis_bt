"use client";

import { getDispatchText } from "@/lib/product-options";
import { dataProductType as Product } from "@/app/(data)/getProducts";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { useUser } from "./auth-context";
import { toast } from "sonner";
import { createClient } from "@/utils/supabase/client";

type CartItem = {
  product: Product;
  size: string;
  quantity: number;
};

type CartContextType = {
  cart: CartItem[];
  addToCart: (product: Product, size: string, quantity: number) => void;
  removeFromCart: (productId: string, size: string) => void;
  updateCartItem: (
    productId: string,
    oldSize: string,
    newSize: string,
    quantity: number
  ) => void;
  isCartOpen: boolean;
  setIsCartOpen: (isOpen: boolean) => void;
};

const CartContext = createContext<CartContextType | undefined>(undefined);

const LOCAL_STORAGE_CART_KEY = "local_cart";
type SavedCartItem = { productId: string; size: string; quantity: number };

function readCart(value: unknown): SavedCartItem[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("Invalid saved wishlist");
  return value.filter((item) =>
    item && typeof item.productId === "string" && typeof item.size === "string"
  ).map((item) => ({
    productId: item.productId,
    size: item.size,
    quantity: Number.isSafeInteger(item.quantity) && item.quantity > 0 ? item.quantity : 1,
  }));
}

export const CartProvider = ({ children }: { children: React.ReactNode }) => {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const { user, isUserLoading } = useUser();
  const userId = user?.id ?? null;
  const supabase = createClient();
  const currentCart = useRef<CartItem[]>([]);
  const loadedFor = useRef<string | null | undefined>(undefined);
  const mergedGuest = useRef<string | null>(null);
  const saveQueue = useRef<Promise<boolean>>(Promise.resolve(true));

  const getLocalCart = useCallback(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_CART_KEY);
    return readCart(saved ? JSON.parse(saved) : []);
  }, []);

  const saveCartToDatabase = useCallback((items: CartItem[]) => {
    if (!userId) return Promise.resolve(false);
    const cartData = items.map((item) => ({
      productId: item.product.id, size: item.size, quantity: item.quantity,
    }));
    const backupKey = `${LOCAL_STORAGE_CART_KEY}:${userId}`;
    const guestSnapshot = mergedGuest.current;
    const snapshot = JSON.stringify({ cart: cartData, guestCart: guestSnapshot });
    // Keep failed saves on this device, scoped to the signed-in account.
    let backedUp = false;
    try {
      localStorage.setItem(backupKey, snapshot);
      backedUp = true;
    } catch (error) {
      console.error("Could not back up wishlist on this device:", error);
    }
    const save = async () => {
      try {
        const { error } = await supabase.from("profiles")
          .update({ cart: cartData }).eq("id", userId).select("id").single();
        if (error) throw error;
      } catch (error) {
        console.error("Could not save wishlist:", error);
        toast.error(backedUp
          ? "Could not save your wishlist to your account. Your changes are kept on this device."
          : "Could not save your wishlist. Please keep this page open and try again.");
        return false;
      }
      try {
        if (localStorage.getItem(backupKey) === snapshot) localStorage.removeItem(backupKey);
        if (guestSnapshot && JSON.stringify(getLocalCart()) === guestSnapshot) {
          localStorage.removeItem(LOCAL_STORAGE_CART_KEY);
        }
      } catch (error) {
        console.error("Could not clear saved wishlist backup:", error);
      }
      return true;
    };
    // Writes must finish in order, or an earlier edit can replace a newer one.
    saveQueue.current = saveQueue.current.then(save, save);
    return saveQueue.current;
  }, [userId, supabase, getLocalCart]);

  useEffect(() => {
    if (isUserLoading) return;
    let cancelled = false;
    loadedFor.current = undefined;
    mergedGuest.current = null;
    currentCart.current = [];
    setCart([]);

    async function loadCart() {
      try {
        const guestCart = getLocalCart();
        const guestSnapshot = JSON.stringify(guestCart);
        let savedCart: SavedCartItem[] = [];
        let hasBackup = false;
        let guestAlreadyMerged = false;
        if (userId) {
          const { data: profile, error } = await supabase.from("profiles")
            .select("cart").eq("id", userId).single();
          if (error || !profile) throw error ?? new Error("Wishlist profile not found");
          const backupKey = `${LOCAL_STORAGE_CART_KEY}:${userId}`;
          const stored = localStorage.getItem(backupKey);
          const backup = stored ? JSON.parse(stored) : null;
          if (backup && !Array.isArray(backup.cart)) throw new Error("Invalid pending wishlist save");
          hasBackup = backup !== null;
          savedCart = backup ? readCart(backup.cart) : readCart(profile.cart);
          // A pending save already includes the guest merge, including later edits.
          guestAlreadyMerged = backup?.guestCart === guestSnapshot;
        }

        const merged = [...savedCart];
        for (const item of guestAlreadyMerged ? [] : guestCart) {
          const index = merged.findIndex((saved) => saved.productId === item.productId && saved.size === item.size);
          if (index === -1) merged.push(item);
          else merged[index] = item;
        }
        const ids = [...new Set(merged.map((item) => item.productId))];
        let products: Product[] = [];
        if (ids.length) {
          const { data, error } = await supabase.from("products").select("*").in("id", ids);
          if (error || !data) throw error ?? new Error("Wishlist products could not be loaded");
          products = data.map((product) => ({
            id: product.id,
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
            createdAt: product.created_at as string,
          }));
        }
        if (cancelled) return;
        const resolved = merged.flatMap((item) => {
          const product = products.find((product) => product.id === item.productId);
          return product ? [{ product, size: item.size, quantity: item.quantity }] : [];
        });
        currentCart.current = resolved;
        setCart(resolved);
        mergedGuest.current = guestCart.length ? guestSnapshot : null;
        loadedFor.current = userId;

        // Loading an existing wishlist never rewrites it. Only merge guest items
        // or retry a pending save after all reads have succeeded.
        if (userId && (guestCart.length || hasBackup)) {
          await saveCartToDatabase(resolved);
        }
      } catch (error) {
        console.error("Could not load wishlist:", error);
        if (!cancelled) toast.error("Could not load your wishlist. Please reload and try again.");
      }
    }
    loadCart();
    return () => { cancelled = true; };
  }, [userId, isUserLoading, supabase, getLocalCart, saveCartToDatabase]);

  function changeCart(update: (items: CartItem[]) => CartItem[]) {
    if (isUserLoading || loadedFor.current !== userId) {
      toast.error("Your wishlist has not finished loading. Please try again.");
      return;
    }
    const updated = update(currentCart.current);
    currentCart.current = updated;
    setCart(updated);
    try {
      if (userId) {
        saveCartToDatabase(updated);
      } else {
        localStorage.setItem(LOCAL_STORAGE_CART_KEY, JSON.stringify(updated.map((item) => ({
          productId: item.product.id, size: item.size, quantity: item.quantity,
        }))));
      }
    } catch (error) {
      console.error("Could not keep wishlist on this device:", error);
      toast.error("Could not save your wishlist. Please keep this page open and try again.");
    }
  }

  const addToCart = (product: Product, size: string, quantity: number) => {
    changeCart((items) => {
      const exists = items.some((item) => item.product.id === product.id && item.size === size);
      return exists
        ? items.map((item) => item.product.id === product.id && item.size === size ? { ...item, quantity } : item)
        : [...items, { product, size, quantity }];
    });
  };

  const removeFromCart = (productId: string, size: string) => {
    changeCart((items) => items.filter((item) => !(item.product.id === productId && item.size === size)));
  };

  const updateCartItem = (productId: string, oldSize: string, newSize: string, quantity: number) => {
    changeCart((items) => items.map((item) =>
      item.product.id === productId && item.size === oldSize ? { ...item, size: newSize, quantity } : item
    ));
  };

  return (
    <CartContext.Provider
      value={{
        cart,
        addToCart,
        removeFromCart,
        updateCartItem,
        isCartOpen,
        setIsCartOpen,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
};
