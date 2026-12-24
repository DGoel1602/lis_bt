export const supportedCurrencies = ["USD", "GBP", "AUD", "NZD", "MYR", "SGD", "CAD"];

export async function getExchangeRate(currency: string, fetcher = fetch): Promise<number> {
  if (!supportedCurrencies.includes(currency)) {
    throw new Error("Please select a supported currency.");
  }
  if (currency === "USD") return 1;

  const response = await fetcher(
    `https://api.frankfurter.dev/v1/latest?base=USD&symbols=${currency}`,
    { cache: "no-store", signal: AbortSignal.timeout(10000) }
  );
  if (!response.ok) throw new Error("Couldn't load the exchange rate. Please try again.");

  const data = await response.json();
  const rate = data?.rates?.[currency];
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
    throw new Error("Couldn't load the exchange rate. Please try again.");
  }
  return rate;
}
