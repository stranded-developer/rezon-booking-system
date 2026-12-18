import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GiftOrderView } from "@/components/gift-order-view";
import { Notice, PageShell } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import type { GiftOrder } from "@/lib/types";

export const metadata: Metadata = { title: "Your gift card order — Racegrounds", robots: { index: false, follow: false } };

/**
 * The customer's own tracking link (D125): our page until the card is posted, then the same link
 * goes straight to Australia Post's live tracking.
 */
export default async function GiftOrderPage(props: PageProps<"/gift-cards/[ref]">) {
  const { ref } = await props.params;
  const search = await props.searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const token = one(search.token) ?? "";
  let order: GiftOrder | null = null;
  let error = "This link is missing its code. Please use the link from your email.";
  if (token) {
    try {
      order = (await api<{ order: GiftOrder }>(`/gift-cards/orders/${encodeURIComponent(ref)}?token=${encodeURIComponent(token)}`)).order;
    } catch (err) {
      error = errorMessage(err);
    }
  }
  if (order?.trackingUrl) redirect(order.trackingUrl);
  return <PageShell width="narrow">{order ? <GiftOrderView first={order} token={token} justPaid={one(search.paid) === "1"} /> : <Notice tone="error">{error}</Notice>}</PageShell>;
}
