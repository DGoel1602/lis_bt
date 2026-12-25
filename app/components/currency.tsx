import { useContext } from "react";
import { CurrencyContext } from "../currencyContext";
import currency from "currency.js";
import { getSalePrice } from "@/lib/product-price";

type propsType = {
  price: number;
  salePercent?: number;
};

function getCurrencySymbol(isoCode: string, locale = "en-US") {
  try {
    const formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: isoCode,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });

    const parts = formatter.formatToParts(0);
    const currencyPart = parts.find((part) => part.type === "currency");

    return currencyPart ? currencyPart.value : "";
  } catch (error) {
    console.error(`Error getting currency symbol for ${isoCode}:`, error);
    return ""; // Return an empty string or handle the error as appropriate
  }
}

export function Currency(props: propsType) {
  const [currencyType, _, exchange] = useContext(CurrencyContext);
  const price = props.price * exchange;
  const salePrice = getSalePrice(props.price, props.salePercent) * exchange;
  const symbol = getCurrencySymbol(currencyType);

  return (
    <p className="flex flex-wrap items-baseline gap-x-2 text-slate-900 text-sm font-semibold">
      {!!props.salePercent && (
        <s className="font-normal text-slate-500">
          <span className="sr-only">Original price: </span>
          {currency(price).format({ symbol })}
        </s>
      )}
      <span>
        {!!props.salePercent && <span className="sr-only">Sale price: </span>}
        {currency(salePrice).format({ symbol })}
      </span>
    </p>
  );
}
