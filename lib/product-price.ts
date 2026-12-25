import currency from "currency.js";

export function getSalePrice(price: number, salePercent = 0) {
  return salePercent ? currency(price * (100 - salePercent) / 100).value : price;
}
