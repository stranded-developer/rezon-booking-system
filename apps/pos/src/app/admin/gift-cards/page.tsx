"use client";

import { useState } from "react";
import Link from "next/link";
import { Badge, Card, PageHeader, Table, Td, useAction, useApiData } from "@/components/admin/kit";
import { usePos } from "@/components/pos-provider";
import { Button, ErrorNote, Field, Input, Modal } from "@/components/ui";
import { centsToInput, money, parseDollars } from "@/lib/format";

/** Gift cards sold on the website (D121–D125): orders to pack and post, and what is on sale. */

interface Order {
  id: string;
  ref: string;
  status: "paid" | "posted" | "cancelled";
  buyer_name: string;
  buyer_email: string;
  buyer_phone: string | null;
  recipient_name: string;
  address_line1: string;
  address_line2: string | null;
  suburb: string;
  state: string;
  postcode: string;
  shipping_cents: number;
  shipping_source: "auspost" | "fallback";
  total_cents: number;
  paid_at: string | null;
  posted_at: string | null;
  posted_by_name: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  items: { name: string; minutes: number; quantity: number }[];
  cards: { code: string; minutes: number; used: boolean }[];
}

interface Product {
  id: string;
  name: string;
  minutes: number;
  priceCents: number | null;
  sessionPriceCents: number | null;
  followSessionPrice: boolean;
  manualPriceCents: number;
  active: boolean;
}

const address = (o: Order) => [o.recipient_name, o.address_line1, o.address_line2, `${o.suburb} ${o.state} ${o.postcode}`].filter(Boolean) as string[];
const cardsIn = (o: Order) => o.items.reduce((n, i) => n + i.quantity, 0);

export default function GiftCardsPage() {
  const [tab, setTab] = useState<"to_post" | "all" | "products">("to_post");
  return (
    <>
      <PageHeader
        title="Gift cards"
        description={
          <>
            Orders from the website, and what each card sells for. Print new cards from{" "}
            <Link href="/admin/referrals" className="underline">
              Referral codes
            </Link>
            .
          </>
        }
        actions={(
          [
            ["to_post", "To post"],
            ["all", "All orders"],
            ["products", "Prices & postage"],
          ] as const
        ).map(([id, label]) => (
          <Button key={id} variant={tab === id ? "primary" : "secondary"} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label}
          </Button>
        ))}
      />
      {tab === "products" ? <Products /> : <Orders key={tab} show={tab} />}
    </>
  );
}

function Orders({ show }: { show: "to_post" | "all" }) {
  const { config } = usePos();
  const tz = config?.timeZone ?? "Australia/Sydney";
  const { data, error, reload } = useApiData<{ orders: Order[] }>(`/admin/gift-orders?show=${show}`);
  const [posting, setPosting] = useState<Order | null>(null);
  const [viewing, setViewing] = useState<Order | null>(null);
  const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-AU", { timeZone: tz, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso)) : "—");
  const orders = data?.orders ?? [];

  return (
    <>
      <ErrorNote error={error} />
      <Card>
        <Table head={["Order", "Paid", "Cards", "Send to", "Total", "Status", ""]} empty={data !== null && orders.length === 0}>
          {orders.map((o) => (
            <tr key={o.id}>
              <Td className="font-mono font-semibold tracking-widest">{o.ref}</Td>
              <Td>{when(o.paid_at)}</Td>
              <Td>
                {o.items.map((i) => (
                  <div key={i.name}>
                    {i.quantity} × {i.name}
                  </div>
                ))}
              </Td>
              <Td>
                {o.recipient_name}
                <div className="text-xs text-ink-400">
                  {o.suburb} {o.state} {o.postcode}
                </div>
              </Td>
              <Td className="tnum">{money(o.total_cents)}</Td>
              <Td>{o.status === "paid" ? <Badge tone="amber">To post</Badge> : o.status === "posted" ? <Badge tone="green">Posted</Badge> : <Badge tone="grey">Refunded</Badge>}</Td>
              <Td>
                <div className="flex gap-1">
                  {o.status === "paid" ? (
                    <Button size="sm" variant="primary" onClick={() => setPosting(o)}>
                      Pack &amp; post
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" onClick={() => setViewing(o)}>
                    Details
                  </Button>
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
      {posting ? (
        <PostDialog
          order={posting}
          onClose={() => setPosting(null)}
          onPosted={() => {
            setPosting(null);
            reload();
          }}
        />
      ) : null}
      {viewing ? (
        <OrderDialog
          order={viewing}
          when={when}
          onClose={() => setViewing(null)}
          onChanged={() => {
            setViewing(null);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

function CopyAddress({ order }: { order: Order }) {
  const [copied, setCopied] = useState(false);
  const lines = address(order);
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg bg-ink-850 p-3 text-sm">
      <address className="not-italic">
        {lines.map((l, i) => (
          <div key={i}>{l}</div>
        ))}
      </address>
      <Button
        size="sm"
        variant="ghost"
        onClick={() =>
          void navigator.clipboard.writeText(lines.join("\n")).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

/** Scan each printed card, then the Australia Post label. The cards start working and the buyer is emailed. */
function PostDialog({ order, onClose, onPosted }: { order: Order; onClose: () => void; onPosted: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const needed = cardsIn(order);
  const [codes, setCodes] = useState<string[]>([]);
  const [scan, setScan] = useState("");
  const [label, setLabel] = useState("");
  const full = codes.length === needed;

  const addCard = () => {
    const code = scan.trim().replace(/^rg:r:/i, "").toUpperCase();
    setScan("");
    if (!code || full) return;
    if (codes.includes(code)) return action.setError(`${code} is already scanned for this order`);
    action.setError(null);
    setCodes([...codes, code]);
  };

  return (
    <Modal title={`Pack & post ${order.ref}`} onClose={onClose}>
      <div className="space-y-5">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">1. Make the label</h3>
          <p className="text-sm text-ink-400">On the MyPost Business website, make a parcel label to this address and print it.</p>
          <CopyAddress order={order} />
          <a
            href="https://auspost.com.au/mypost-business/orders/add/retail"
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center rounded-lg bg-ink-800 px-3 text-sm font-semibold ring-1 ring-ink-700 hover:bg-ink-700"
          >
            Make the label on Australia Post ↗
          </a>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">
            2. Scan the gift cards ({codes.length} of {needed})
          </h3>
          <p className="text-sm text-ink-400">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addCard();
            }}
            className="flex gap-2"
          >
            <Input autoFocus aria-label="Gift card code" placeholder="Scan or type the code on the card" value={scan} disabled={full} onChange={(e) => setScan(e.target.value)} className="flex-1" />
            <Button type="submit" disabled={full || !scan.trim()}>
              Add
            </Button>
          </form>
          <ul className="flex flex-wrap gap-2" data-testid="scanned-cards">
            {codes.map((c) => (
              <li key={c} className="flex items-center gap-2 rounded-lg bg-ink-850 py-1 pl-3 pr-1 font-mono text-sm font-semibold tracking-widest">
                {c}
                <button type="button" aria-label={`Remove ${c}`} className="rounded px-2 py-1 text-ink-400 hover:text-ink-50" onClick={() => setCodes(codes.filter((x) => x !== c))}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">3. Scan the postage label</h3>
          <Field label="Tracking number" hint="Scan the label's barcode, or type the number printed under it.">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} />
          </Field>
        </section>

        <ErrorNote error={action.error} />
        <Button
          variant="primary"
          className="w-full"
          disabled={action.busy || !full || label.trim().length < 8}
          onClick={() =>
            void action.run(async () => {
              await api(`/admin/gift-orders/${order.id}/post`, { body: { codes, trackingNumber: label.trim() } });
              onPosted();
            })
          }
        >
          Mark as posted
        </Button>
        <p className="text-xs text-ink-400">Blank cards start working now; a card already switched on stays as it is. {order.buyer_name} is emailed the card codes, and their order link opens Australia Post&apos;s tracking.</p>
      </div>
    </Modal>
  );
}

function OrderDialog({ order: o, when, onClose, onChanged }: { order: Order; when: (iso: string | null) => string; onClose: () => void; onChanged: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const [tracking, setTracking] = useState(o.tracking_number ?? "");
  const [reason, setReason] = useState("");

  return (
    <Modal title={`Order ${o.ref}`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div>
          <p>
            {o.buyer_name} · {o.buyer_email}
            {o.buyer_phone ? ` · ${o.buyer_phone}` : ""}
          </p>
          <p className="text-ink-400">
            Paid {when(o.paid_at)} · {money(o.total_cents)} including {money(o.shipping_cents)} postage
            {o.shipping_source === "fallback" ? " (Australia Post didn't answer, so the set postage was charged)" : ""}
          </p>
        </div>
        <CopyAddress order={o} />
        {o.cards.length > 0 ? (
          <div>
            <p className="mb-1 font-semibold">Cards sent</p>
            <ul className="space-y-1">
              {o.cards.map((c) => (
                <li key={c.code} className="flex items-center justify-between gap-3">
                  <span className="font-mono font-semibold tracking-widest">{c.code}</span>
                  <span className="text-ink-400">{c.minutes} min</span>
                  {c.used ? <Badge tone="grey">Used</Badge> : <Badge tone="green">Not used yet</Badge>}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {o.status === "posted" ? (
          <p className="text-ink-400">
            Posted {when(o.posted_at)}
            {o.posted_by_name ? ` by ${o.posted_by_name}` : ""}.{" "}
            {o.tracking_url ? (
              <a href={o.tracking_url} target="_blank" rel="noreferrer" className="text-ink-50 underline">
                Track {o.tracking_number}
              </a>
            ) : null}
          </p>
        ) : null}

        {o.status !== "cancelled" ? (
          <div className="space-y-3 border-t border-ink-800 pt-4">
            {o.status === "posted" ? (
              <Field label="Correct the tracking number">
                <Input value={tracking} onChange={(e) => setTracking(e.target.value)} />
              </Field>
            ) : null}
            <Field label="Reason">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={o.status === "posted" ? "e.g. label was reprinted" : "e.g. customer changed their mind"} />
            </Field>
            <ErrorNote error={action.error} />
            {o.status === "posted" ? (
              <Button
                disabled={action.busy || reason.trim().length < 3 || tracking.trim().length < 8 || tracking.trim() === o.tracking_number}
                onClick={() => void action.run(async () => (await api(`/admin/gift-orders/${o.id}/tracking`, { method: "PATCH", body: { trackingNumber: tracking.trim(), reason: reason.trim() } }), onChanged()))}
              >
                Save tracking number
              </Button>
            ) : (
              <Button
                variant="danger"
                disabled={action.busy || reason.trim().length < 3}
                onClick={() => {
                  if (!window.confirm(`Refund ${money(o.total_cents)} to ${o.buyer_name} and cancel this order?`)) return;
                  void action.run(async () => (await api(`/admin/gift-orders/${o.id}/refund`, { body: { reason: reason.trim() } }), onChanged()));
                }}
              >
                Cancel and refund {money(o.total_cents)}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function Products() {
  const { data, error, reload } = useApiData<{ products: Product[] }>("/admin/gift-cards");
  const settings = useApiData<{ settings: { gift_sender_postcode: string; gift_fallback_shipping_cents: number } }>("/admin/settings");
  return (
    <div className="space-y-6">
      <ErrorNote error={error ?? settings.error} />
      <div className="grid gap-6 lg:grid-cols-3">
        {(data?.products ?? []).map((p) => (
          <ProductCard key={p.id} product={p} onSaved={reload} />
        ))}
      </div>
      {settings.data ? <PostageForm settings={settings.data.settings} /> : null}
    </div>
  );
}

function ProductCard({ product: p, onSaved }: { product: Product; onSaved: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const [follow, setFollow] = useState(p.followSessionPrice);
  const [price, setPrice] = useState(centsToInput(p.manualPriceCents));
  const [name, setName] = useState(p.name);
  const cents = parseDollars(price);
  const changed = follow !== p.followSessionPrice || cents !== p.manualPriceCents || name.trim() !== p.name;
  const save = (body: Record<string, unknown>) => void action.run(async () => (await api(`/admin/gift-cards/${p.id}`, { method: "PATCH", body }), onSaved()));

  return (
    <Card title={`${p.minutes} minutes`} actions={p.active ? <Badge tone="green">On sale</Badge> : <Badge tone="grey">Off</Badge>}>
      <div className="space-y-4">
        <p className="text-3xl font-bold" data-testid="gift-price">
          {p.priceCents === null ? "No price" : money(p.priceCents)}
        </p>
        <Field label="Name on the website">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <fieldset className="space-y-2 text-sm">
          <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-ink-400">Price</legend>
          <label className="flex items-start gap-2">
            <input type="radio" className="mt-1" checked={!follow} onChange={() => setFollow(false)} />
            <span>Set it myself</span>
          </label>
          <Input aria-label="Price" inputMode="decimal" value={price} disabled={follow} onChange={(e) => setPrice(e.target.value)} className="w-full disabled:opacity-50" />
          <label className="flex items-start gap-2">
            <input type="radio" className="mt-1" checked={follow} disabled={p.sessionPriceCents === null} onChange={() => setFollow(true)} />
            <span>
              Follow the race session price
              <span className="block text-ink-400">
                {p.sessionPriceCents === null ? "No sessions add up to this length" : `${money(p.sessionPriceCents)} today, and it changes when you change the session price`}
              </span>
            </span>
          </label>
        </fieldset>
        <ErrorNote error={action.error} />
        <div className="flex gap-2">
          <Button
            variant="primary"
            disabled={action.busy || !changed || !name.trim() || (!follow && (cents === null || cents < 100))}
            onClick={() => save({ name: name.trim(), followSessionPrice: follow, ...(!follow && cents !== null ? { priceCents: cents } : {}) })}
          >
            Save
          </Button>
          <Button disabled={action.busy} onClick={() => save({ active: !p.active })}>
            {p.active ? "Take off sale" : "Put on sale"}
          </Button>
        </div>
        <p className="text-xs text-ink-400">Cards already sold keep working whatever the price becomes.</p>
      </div>
    </Card>
  );
}

function PostageForm({ settings }: { settings: { gift_sender_postcode: string; gift_fallback_shipping_cents: number } }) {
  const { api } = usePos();
  const action = useAction();
  const [postcode, setPostcode] = useState(settings.gift_sender_postcode);
  const [fallback, setFallback] = useState(centsToInput(settings.gift_fallback_shipping_cents));
  const [done, setDone] = useState(false);
  const cents = parseDollars(fallback);
  return (
    <Card title="Postage">
      <div className="space-y-4">
        <p className="text-sm text-ink-400">The customer pays what Australia Post&apos;s calculator says for their postcode, added at checkout.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="You post from (postcode)">
            <Input inputMode="numeric" value={postcode} onChange={(e) => (setDone(false), setPostcode(e.target.value))} />
          </Field>
          <Field label="Postage if Australia Post doesn't answer" hint="So a customer can still pay when their calculator is down.">
            <Input inputMode="decimal" value={fallback} onChange={(e) => (setDone(false), setFallback(e.target.value))} />
          </Field>
        </div>
        <ErrorNote error={action.error} />
        <Button
          variant="primary"
          disabled={action.busy || !/^\d{4}$/.test(postcode.trim()) || cents === null}
          onClick={() => void action.run(async () => (await api("/admin/settings", { method: "PATCH", body: { giftSenderPostcode: postcode.trim(), giftFallbackShippingCents: cents } }), setDone(true)))}
        >
          Save postage
        </Button>
        {done ? <p className="text-sm text-emerald-300">Saved.</p> : null}
      </div>
    </Card>
  );
}
