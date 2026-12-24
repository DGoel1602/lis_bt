"use client";

import {
  createContext,
  Dispatch,
  SetStateAction,
  useEffect,
  useState,
} from "react";
import { toast } from "sonner";
import { getExchangeRate, supportedCurrencies } from "@/lib/exchange-rate";

type contextType = [string, Dispatch<SetStateAction<string>>, number];

export const CurrencyContext = createContext<contextType>([
  "USD",
  () => null,
  1,
]);

export default function CurrencyLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [requestedCurrency, setCurrency] = useState("USD");
  const [{ currency, exchange }, setSelection] = useState({ currency: "USD", exchange: 1 });

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("currency");
      if (stored && supportedCurrencies.includes(stored)) setCurrency(stored);
    } catch {
      // Currency selection still works when browser storage is unavailable.
    }
  }, []);

  useEffect(() => {
    if (requestedCurrency === currency) return;
    let current = true;
    getExchangeRate(requestedCurrency).then((rate) => {
      if (!current) return;
      setSelection({ currency: requestedCurrency, exchange: rate });
      try {
        window.localStorage.setItem("currency", requestedCurrency);
      } catch {
        // Saving a preference is optional.
      }
    }).catch(() => {
      if (!current) return;
      setCurrency(currency);
      toast.error("Couldn't update currency. Please try again.");
    });
    return () => { current = false; };
  }, [requestedCurrency, currency]);

  return (
    <CurrencyContext.Provider value={[currency, setCurrency, exchange]}>
      {children}
    </CurrencyContext.Provider>
  );
}
