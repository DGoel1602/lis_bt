"use server";

import { Resend } from "resend";
import * as React from "react";
import { z } from "zod";
import { isValidPhoneNumber } from "libphonenumber-js/min";
import QueryCustomerTemplate from "@/app/components/QueryCustomerTemplate";
import QueryInternalTemplate from "@/app/components/QueryInternalTemplate";
import { createClient } from "@/utils/supabase/server";
import { getExchangeRate, supportedCurrencies } from "@/lib/exchange-rate";
import type { dataProductType } from "./getProducts";

const inquirySchema = z.object({
  requestId: z.string().uuid("Reload the page before sending your inquiry."),
  customerPhone: z.string().trim().max(40).refine(isValidPhoneNumber, "Enter a valid phone number."),
  query: z.string().trim().min(1).max(2000),
  cartItems: z.array(z.object({
    productId: z.string().trim().min(1).max(200),
    size: z.string().trim().min(1).max(100),
    quantity: z.number().int().min(1).max(100),
  }).strict()).min(1, "Your wishlist is empty.").max(50, "Send at most 50 wishlist items at a time."),
  currencyCode: z.string().refine((currency) => supportedCurrencies.includes(currency), "Select a supported currency."),
}).strict();

type SendQueryProps = z.infer<typeof inquirySchema>;
type SendQueryResult = {
  success: boolean;
  error?: string;
  orderId?: string;
  customerReceiptSent?: boolean;
};

const resend = new Resend(process.env.RESEND_API_KEY);

export async function sendQuery(input: SendQueryProps): Promise<SendQueryResult> {
  const parsed = inquirySchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }
  const { requestId: orderId, customerPhone, query, currencyCode } = parsed.data;

  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user?.email || !user.email_confirmed_at) {
      return { success: false, error: "Log in with a verified email address to send an inquiry.", orderId };
    }

    const { data: quota, error: quotaError } = await supabase.rpc("claim_inquiry_send", {
      p_request_id: orderId,
    });
    if (quotaError || !quota || typeof quota !== "object" || Array.isArray(quota)
      || typeof quota.allowed !== "boolean" || typeof quota.retry_after_seconds !== "number") {
      console.error("Inquiry rate limit unavailable:", quotaError);
      return { success: false, error: "Inquiry sending is temporarily unavailable. Please contact us directly.", orderId };
    }
    if (!quota.allowed) {
      const minutes = Math.max(1, Math.ceil(quota.retry_after_seconds / 60));
      return { success: false, error: `Please wait ${minutes} minute${minutes === 1 ? "" : "s"} before sending another inquiry.`, orderId };
    }

    const productIds = [...new Set(parsed.data.cartItems.map((item) => item.productId))];
    const { data: products, error: productError } = await supabase
      .from("products")
      .select("*")
      .in("id", productIds);
    if (productError || !products) {
      return { success: false, error: "We couldn't load your wishlist products. Please try again in a minute.", orderId };
    }

    const cartItems: { product: dataProductType; size: string; quantity: number }[] = [];
    for (const item of parsed.data.cartItems) {
      const product = products.find((entry) => entry.id === item.productId);
      if (!product || !product.sizes.includes(item.size)) {
        return { success: false, error: "A wishlist product or size is no longer available. Refresh your wishlist before sending.", orderId };
      }
      if (![product.price, product.custom_price, product.unstitch_price].every((price) => Number.isFinite(price) && price >= 1)) {
        return { success: false, error: "A wishlist price is unavailable. Please contact us directly.", orderId };
      }
      cartItems.push({
        size: item.size,
        quantity: item.quantity,
        product: {
          id: product.id,
          title: product.title,
          type: product.type,
          sizes: product.sizes,
          dispatch: product.dispatch,
          inStock: product.in_stock,
          media: product.media,
          description: product.description,
          price: product.price,
          customPrice: product.custom_price,
          unstitchPrice: product.unstitch_price,
          salePercent: product.sale_percent ?? 0,
          createdAt: product.created_at ?? "",
        },
      });
    }

    const exchangeRate = await getExchangeRate(currencyCode);
    const customerName = typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim().slice(0, 200) || user.email
      : user.email;
    const details = {
      customerName, customerEmail: user.email, customerPhone, query,
      orderId, cartItems, currencyCode, exchangeRate,
    };
    const idempotencyKey = `inquiry/${user.id}/${orderId}`;

    // Never acknowledge the inquiry to the customer before the business send is
    // accepted. The same reference/key is reused after an ambiguous timeout.
    const internal = await resend.emails.send({
      from: "LIS Boutique <auth@lisboutique.in>",
      to: "lisboutique06@gmail.com",
      subject: `New Customer Inquiry from ${customerName} (ID: ${orderId})`,
      react: React.createElement(QueryInternalTemplate, details),
    }, { idempotencyKey: `${idempotencyKey}/internal` });
    if (internal.error) {
      console.error("Business inquiry email failed:", internal.error);
      return { success: false, error: "We couldn't confirm your inquiry was sent. Please retry in a minute with the same inquiry reference.", orderId };
    }

    try {
      const customer = await resend.emails.send({
        from: "LIS Boutique <auth@lisboutique.in>",
        to: user.email,
        subject: "Your Inquiry to LIS Boutique",
        react: React.createElement(QueryCustomerTemplate, details),
      }, { idempotencyKey: `${idempotencyKey}/customer` });
      if (customer.error) console.error("Customer inquiry receipt failed:", customer.error);
      return { success: true, orderId, customerReceiptSent: !customer.error };
    } catch (error) {
      // The business already has the inquiry. Retrying it would risk duplicate
      // enquiries merely because the optional customer receipt could not send.
      console.error("Customer inquiry receipt failed:", error);
      return { success: true, orderId, customerReceiptSent: false };
    }
  } catch (error) {
    console.error("Inquiry submission failed:", error);
    return { success: false, error: "We couldn't confirm your inquiry was sent. Please retry in a minute with the same inquiry reference.", orderId };
  }
}
