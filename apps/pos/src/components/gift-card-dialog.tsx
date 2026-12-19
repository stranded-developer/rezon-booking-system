"use client";

import { useState } from "react";
import { money } from "@/lib/format";
import { useAction } from "./admin/kit";
import { usePos } from "./pos-provider";
import { Button, ErrorNote, Field, Input, Modal } from "./ui";

interface Referral {
  code: string;
  type: "percent" | "fixed";
  value: number;
  usesCount: number;
  maxUses: number;
  validUntil: string | null;
  usable: boolean;
  reason: "inactive" | "not_activated" | "expired" | "used_up" | null;
  giftCard: { minutes: number } | null;
}

const length = (minutes: number) => (minutes === 60 ? "1 hour" : `${minutes / 60} hours`);
const day = (iso: string) => new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" }).format(new Date(iso));

/**
 * D136: look a card up, and switch a blank gift card on by hand (sold at the counter, a prize).
 * No payment is taken here; the reason and who did it are logged.
 */
export function GiftCardDialog({ onClose }: { onClose: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const [scan, setScan] = useState("");
  const [card, setCard] = useState<Referral | null>(null);
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<string | null>(null);

  const look = () =>
    void action.run(async () => {
      setDone(null);
      setCard(null);
      const code = scan.trim().replace(/^rg:r:/i, "");
      if (!code) return;
      setCard((await api<{ referral: Referral }>(`/pos/referrals/${encodeURIComponent(code)}`)).referral);
    });

  const state = (c: Referral) => {
    if (!c.giftCard) return `A referral code: ${c.type === "percent" ? `${c.value / 100}% off` : `${money(c.value)} off`}. It already works as it is.`;
    if (c.reason === "not_activated") return `Blank ${length(c.giftCard.minutes)} gift card${c.validUntil ? `, valid until ${day(c.validUntil)}` : ""}. It doesn't work until it's switched on.`;
    if (c.reason === "used_up") return `${length(c.giftCard.minutes)} gift card, already used.`;
    if (c.reason === "expired") return `${length(c.giftCard.minutes)} gift card, expired.`;
    if (c.reason === "inactive") return `${length(c.giftCard.minutes)} gift card, turned off.`;
    return `${length(c.giftCard.minutes)} gift card, switched on${c.validUntil ? ` until ${day(c.validUntil)}` : ""}. Ready to use.`;
  };

  return (
    <Modal title="Gift card" onClose={onClose}>
      <div className="space-y-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            look();
          }}
        >
          <Input autoFocus aria-label="Card code" placeholder="Scan or type the card" value={scan} onChange={(e) => setScan(e.target.value)} className="flex-1" />
          <Button type="submit" disabled={action.busy || !scan.trim()}>
            Look up
          </Button>
        </form>

        {card ? (
          <div className="space-y-3 rounded-lg bg-ink-900 p-4 ring-1 ring-ink-800">
            <p className="text-lg font-semibold">{card.code}</p>
            <p className="text-sm text-ink-200" data-testid="card-state">
              {state(card)}
            </p>
            {card.giftCard && card.reason === "not_activated" && !done ? (
              <>
                <Field label="Why is it being switched on?" hint="Logged with your name. No payment is taken or recorded here: if the card is sold, take the money separately.">
                  <Input value={reason} maxLength={300} placeholder="e.g. Sold at counter, cash" onChange={(e) => setReason(e.target.value)} />
                </Field>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={action.busy || reason.trim().length < 3}
                  onClick={() =>
                    void action.run(async () => {
                      const r = await api<{ card: { code: string; validUntil: string | null } }>("/pos/gift-cards/switch-on", { body: { code: card.code, reason: reason.trim() } });
                      setDone(`${r.card.code} is switched on${r.card.validUntil ? ` until ${day(r.card.validUntil)}` : ""}.`);
                      setReason("");
                      setCard({ ...card, usable: true, reason: null, validUntil: r.card.validUntil });
                    })
                  }
                >
                  Switch on
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
        {done ? <p className="text-sm text-emerald-300">{done}</p> : null}
        <ErrorNote error={action.error} />
      </div>
    </Modal>
  );
}
