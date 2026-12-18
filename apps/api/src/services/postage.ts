/**
 * What it costs to post a parcel (D123), from Australia Post's Postage Assessment Calculator: the
 * normal retail price from our postcode to the customer's, for the parcel's size and weight.
 *
 * Checkout must never fail because Australia Post is slow or down, so any problem — no key, a
 * timeout, an odd answer — returns null and the caller charges the venue's fallback price.
 */
export interface Parcel {
  fromPostcode: string;
  toPostcode: string;
  weightGrams: number;
}

export interface PostageQuoter {
  /** Cents, or null when Australia Post can't say. */
  quote(parcel: Parcel): Promise<number | null>;
}

const ENDPOINT = "https://digitalapi.auspost.com.au/postage/parcel/domestic/calculate.json";
const TIMEOUT_MS = 3000;
const CACHE_MS = 60 * 60_000;
/** A padded envelope that holds an order of cards, in centimetres. */
const ENVELOPE = { length: "22", width: "16", height: "2" };

/** A padded envelope plus the cards in it. */
export const parcelWeightGrams = (cards: number) => 50 + cards * 10;

export function createAusPost(apiKey: string | undefined, fetcher: typeof fetch = fetch, now: () => number = Date.now): PostageQuoter {
  const cache = new Map<string, { cents: number; until: number }>();
  return {
    async quote({ fromPostcode, toPostcode, weightGrams }) {
      if (!apiKey) return null;
      const key = `${fromPostcode}:${toPostcode}:${weightGrams}`;
      const hit = cache.get(key);
      if (hit && hit.until > now()) return hit.cents;
      const query = new URLSearchParams({
        from_postcode: fromPostcode,
        to_postcode: toPostcode,
        ...ENVELOPE,
        weight: (weightGrams / 1000).toString(),
        service_code: "AUS_PARCEL_REGULAR",
      });
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetcher(`${ENDPOINT}?${query}`, { headers: { "AUTH-KEY": apiKey }, signal: AbortSignal.timeout(TIMEOUT_MS) });
          if (res.status >= 500) continue; // worth one more try
          if (!res.ok) break;
          const body = (await res.json()) as { postage_result?: { total_cost?: string } };
          const cents = Math.round(Number(body.postage_result?.total_cost) * 100);
          if (!Number.isFinite(cents) || cents <= 0) break;
          cache.set(key, { cents, until: now() + CACHE_MS });
          return cents;
        } catch {
          // Timed out or unreachable: try once more, then fall back.
        }
      }
      console.warn(`Australia Post postage unavailable for ${toPostcode}; charging the fallback price`);
      return null;
    },
  };
}

const STATE_POSTCODES: Record<string, [number, number][]> = {
  NSW: [[1000, 2599], [2619, 2899], [2921, 2999]],
  ACT: [[200, 299], [2600, 2618], [2900, 2920]],
  VIC: [[3000, 3999], [8000, 8999]],
  QLD: [[4000, 4999], [9000, 9999]],
  SA: [[5000, 5999]],
  WA: [[6000, 6999]],
  TAS: [[7000, 7999]],
  NT: [[800, 999]],
};
/** Places whose post comes through the state next door. */
const BORDER: Record<string, string[]> = { "2611": ["NSW"], "2618": ["NSW"], "2620": ["ACT"], "4383": ["NSW"], "4385": ["NSW"], "3644": ["NSW"], "3707": ["NSW"], "0872": ["SA", "WA"] };

export function postcodeInState(postcode: string, state: string): boolean {
  const n = Number(postcode);
  return (STATE_POSTCODES[state] ?? []).some(([from, to]) => n >= from && n <= to) || (BORDER[postcode] ?? []).includes(state);
}

/**
 * The tracking number from what the scanner read. An Australia Post parcel barcode wraps it in a
 * product number: 01 99312650999998 91 <tracking number>.
 */
export function trackingFromScan(scan: string): string {
  const clean = scan.replace(/^\]C1/, "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return /^01\d{14}91([A-Z0-9]{8,})$/.exec(clean)?.[1] ?? clean;
}

export const trackingUrl = (trackingNumber: string) => `https://auspost.com.au/mypost/track/details/${encodeURIComponent(trackingNumber)}`;
