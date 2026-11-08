"use client";

import { useState } from "react";
import { Badge, bpToInput, Card, PageHeader, parsePercent, useAction, useApiData } from "@/components/admin/kit";
import { usePos } from "@/components/pos-provider";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { centsToInput, money, parseDollars } from "@/lib/format";

interface Tier {
  stripe_price_id: string | null;
  id: string;
  name: string;
  discount_bp: number;
  monthly_price_cents: number;
  monthly_free_minutes: number;
  max_balance_minutes: number;
  active: boolean;
  activeMembers: number;
}

export default function TiersPage() {
  const { api } = usePos();
  const { data, error, reload } = useApiData<{ tiers: Tier[] }>("/admin/tiers");
  const settings = useApiData<{ settings: { session_minutes: number } }>("/admin/settings");
  const sessionMinutes = settings.data?.settings.session_minutes ?? 30;
  const sync = useAction();
  const [synced, setSynced] = useState<string | null>(null);
  const unsynced = (data?.tiers ?? []).filter((t) => t.active && !t.stripe_price_id).length;
  return (
    <>
      <PageHeader
        title="Membership tiers"
        description={`Discount, monthly price, free races and roll-over cap for each tier. A free race is one ${sessionMinutes}-minute session. Prices include GST. A price change moves billed members to the new price from their next renewal and emails them.`}
        actions={
          <Button
            disabled={sync.busy}
            onClick={async () => {
              const r = await sync.run(() => api<{ tiers: unknown[] }>("/admin/billing/sync-catalog", { body: {} }));
              if (r) {
                setSynced(`Synced ${r.tiers.length} tiers with Stripe.`);
                reload();
              }
            }}
          >
            {sync.busy ? "Syncing…" : "Sync with Stripe"}
          </Button>
        }
      />
      <ErrorNote error={error ?? sync.error} />
      {unsynced > 0 ? <p className="mb-4 text-sm text-amber-200">{unsynced} tier(s) aren&apos;t set up in Stripe yet, so they can&apos;t be sold at the counter. Press “Sync with Stripe”.</p> : null}
      {synced ? <p className="mb-4 text-sm text-emerald-300">{synced}</p> : null}
      <div className="grid gap-4 lg:grid-cols-3">
        {(data?.tiers ?? []).map((t) => (
          <TierCard key={`${t.id}-${sessionMinutes}`} tier={t} sessionMinutes={sessionMinutes} onSaved={reload} />
        ))}
      </div>
    </>
  );
}

function TierCard({ tier, sessionMinutes, onSaved }: { tier: Tier; sessionMinutes: number; onSaved: () => void }) {
  const { api } = usePos();
  const benefits = useAction();
  const price = useAction();
  const [discount, setDiscount] = useState(bpToInput(tier.discount_bp));
  // Free play is stored in minutes but set in races, one race being one session.
  const [free, setFree] = useState(String(tier.monthly_free_minutes / sessionMinutes));
  const [cap, setCap] = useState(String(tier.max_balance_minutes / sessionMinutes));
  const [newPrice, setNewPrice] = useState(centsToInput(tier.monthly_price_cents));
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const bp = parsePercent(discount);
  const priceCents = parseDollars(newPrice);

  return (
    <Card title={tier.name} actions={<Badge tone={tier.active ? "green" : "grey"}>{tier.activeMembers} members</Badge>}>
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          <Field label="% off">
            <Input inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </Field>
          <Field label="Free races/mo">
            <Input inputMode="numeric" value={free} onChange={(e) => setFree(e.target.value)} />
          </Field>
          <Field label="Roll-over cap (races)">
            <Input inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} />
          </Field>
        </div>
        <ErrorNote error={benefits.error} />
        <Button
          className="w-full"
          disabled={benefits.busy || bp === null || !/^\d+$/.test(free) || !/^\d+$/.test(cap)}
          onClick={() =>
            void benefits.run(async () => {
              await api(`/admin/tiers/${tier.id}`, { method: "PATCH", body: { discountBp: bp, monthlyFreeMinutes: Number(free) * sessionMinutes, maxBalanceMinutes: Number(cap) * sessionMinutes } });
              setSaved("Benefits saved");
              onSaved();
            })
          }
        >
          Save benefits
        </Button>

        <div className="space-y-2 border-t border-ink-800 pt-4">
          <Field label="Monthly price (incl. GST)" hint={priceCents !== null ? `Currently ${money(tier.monthly_price_cents)} · GST ${money(Math.floor((priceCents * 2 + 11) / 22))}` : "Enter an amount"}>
            <Input inputMode="decimal" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} />
          </Field>
          <Field label="Reason">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. annual review" />
          </Field>
          <ErrorNote error={price.error} />
          <Button
            variant="primary"
            className="w-full"
            disabled={price.busy || priceCents === null || priceCents === tier.monthly_price_cents || reason.trim().length < 3}
            onClick={() =>
              void price.run(async () => {
                await api(`/admin/tiers/${tier.id}/price`, { body: { amountCents: priceCents, reason: reason.trim() } });
                setSaved("Price changed. Billed members move to it at their next renewal and have been emailed.");
                setReason("");
                onSaved();
              })
            }
          >
            Change price
          </Button>
        </div>
        {saved ? <p className="text-sm text-emerald-300">{saved}</p> : null}
      </div>
    </Card>
  );
}
