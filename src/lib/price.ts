export type PriceRange = { min?: number; max?: number };

const AMOUNT = String.raw`(?:£|\$|€|gbp|usd|eur)?\s*(\d+(?:,\d{3})*(?:\.\d+)?)(?!\d|[.,]\d)(?![\s-]*(?:%|percent|g\b|kg|ml|l\b|lit|mm|cm|m\b|km|miles?|days?|seasons?|hours?|minutes?|mins?|people|persons?))`;
const MAX = String.raw`(?:under|below|less than|cheaper than|up to|at most|no more than|max(?:imum)?(?: of)?|within)`;
const MIN = String.raw`(?:over|above|more than|at least|from|min(?:imum)?(?: of)?)`;

const BETWEEN = new RegExp(String.raw`\bbetween\s+${AMOUNT}\s+(?:and|to|-)\s+${AMOUNT}`, "i");
const NOT_OVER = new RegExp(String.raw`\b(?:not|nothing)\s+(?:over|above|more than)\s+${AMOUNT}`, "i");
const UPPER = new RegExp(String.raw`\b${MAX}\s+${AMOUNT}`, "i");
const LOWER = new RegExp(String.raw`\b${MIN}\s+${AMOUNT}`, "i");

/**
 * Read a price limit out of a shopper's own words ("trail shoes under £100").
 * Numbers followed by another unit ("under 2 kg") are not prices.
 */
export function priceRangeFromText(text: string): PriceRange {
  const num = (s: string) => Number(s.replace(/,/g, ""));

  const between = text.match(BETWEEN);
  if (between) {
    const [a, b] = [num(between[1]), num(between[2])];
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }

  const notOver = text.match(NOT_OVER);
  if (notOver) return { max: num(notOver[1]) };

  const range: PriceRange = {};
  const upper = text.match(UPPER);
  const lower = text.match(LOWER);
  if (upper) range.max = num(upper[1]);
  if (lower) range.min = num(lower[1]);
  return range;
}

/** A product with no price can't be shown to break a limit, so it is left out when there is one. */
export function inPriceRange(price: string | null, range: PriceRange): boolean {
  if (range.min === undefined && range.max === undefined) return true;
  if (price === null) return false;
  const value = Number(price);
  return value >= (range.min ?? 0) && value <= (range.max ?? Infinity);
}
