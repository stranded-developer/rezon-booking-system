"use client";

import { useEffect, useState } from "react";
import { forgetCart } from "@/components/gift-card-shop";
import { ButtonLink, Card, Notice, Row } from "@/components/ui";
import { api } from "@/lib/api";
import { formatCents } from "@/lib/format";
import type { GiftOrder } from "@/lib/types";

/** Stripe tells the API about a payment a moment after the customer lands here, so ask a few times. */
const TRIES = 20;

export function GiftOrderView({ first, token, justPaid }: { first: GiftOrder; token: string; justPaid: boolean }) {
  const [order, setOrder] = useState(first);
  const [tries, setTries] = useState(0);
  const waiting = justPaid && order.status === "held";

  useEffect(() => {
    if (justPaid) forgetCart();
  }, [justPaid]);

  useEffect(() => {
    if (!waiting || tries >= TRIES) return;
    const timer = setTimeout(() => {
      api<{ order: GiftOrder }>(`/gift-cards/orders/${first.ref}?token=${encodeURIComponent(token)}`)
        .then((r) => setOrder(r.order))
        .catch(() => undefined)
        .finally(() => setTries((n) => n + 1));
    }, 1500);
    return () => clearTimeout(timer);
  }, [waiting, tries, first.ref, token]);

  return (
    <div className="space-y-6">
      <h1 className="display text-3xl">Order {order.ref}</h1>
      {order.status === "paid" ? (
        <Notice tone="good">Order confirmed. Your gift card is on the way.</Notice>
      ) : waiting ? (
        <Notice>{tries < TRIES ? "Confirming your payment… this usually takes a few seconds." : "Your payment is taking longer than usual to confirm. We'll email you as soon as it does."}</Notice>
      ) : order.status === "held" ? (
        <Notice tone="warn">This order hasn&apos;t been paid for yet.</Notice>
      ) : order.status === "cancelled" ? (
        <Notice tone="warn">This order was cancelled and refunded.</Notice>
      ) : order.status === "expired" ? (
        <Notice tone="warn">This order wasn&apos;t paid for, so nothing was charged and nothing will be sent.</Notice>
      ) : (
        <Notice tone="good">Your gift card has been posted.</Notice>
      )}

      {order.status === "paid" ? (
        <Card title="What happens next">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-ink-800">
            <li>We pack your gift card and post it with Australia Post.</li>
            <li>You get an email as soon as it&apos;s posted.</li>
            <li>From then on, this same link opens Australia Post&apos;s live tracking. Keep it handy.</li>
          </ol>
        </Card>
      ) : null}

      <Card title="Your order">
        <div className="space-y-2">
          {order.items.map((i) => (
            <Row key={i.name} label={`${i.quantity} × ${i.name}`} value={formatCents(i.totalCents)} />
          ))}
          <Row label="Australia Post" value={formatCents(order.shippingCents)} />
          <div className="border-t border-line pt-2">
            <Row strong label="Total" value={formatCents(order.totalCents)} />
          </div>
          <p className="text-xs text-ink-500">Includes GST of {formatCents(order.gstCents)}.</p>
          <p className="pt-2 text-sm text-ink-600">
            Going to {order.recipientName}, {order.suburb} {order.state}.
          </p>
        </div>
      </Card>
      <ButtonLink href="/gift-cards">Back to gift cards</ButtonLink>
    </div>
  );
}
