"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Arrow, BarHeading } from "@/components/event-parts";
import { Button, Field, Input, Notice, Row, Select, Wordmark } from "@/components/ui";
import { api, ApiRequestError, errorMessage } from "@/lib/api";
import { formatCents } from "@/lib/format";
import type { GiftCard, GiftQuote } from "@/lib/types";

/** As many as fit one parcel; the API says no to more (D123). */
const MAX_CARDS = 20;
const STATES = ["NSW", "VIC", "QLD", "WA", "SA", "TAS", "ACT", "NT"] as const;

/** The card in the owner's design: near-black, the logo, the session, and a chequered corner. */
export function GiftCardFace({ name }: { name: string }) {
  return (
    <div className="mx-auto w-full max-w-md [perspective:1200px]">
      <div className="relative aspect-[1.586/1] overflow-hidden rounded-2xl border border-violet/70 bg-gradient-to-br from-[#1b1a20] to-[#08070b] shadow-[0_0_90px_-10px_rgb(109_63_214/0.8),0_30px_40px_-20px_rgb(215_255_59/0.35)] [transform:rotateY(-14deg)_rotateX(4deg)]">
        <div
          aria-hidden
          className="absolute -bottom-4 -right-6 h-2/5 w-3/5 -skew-x-12 opacity-40 [background:conic-gradient(#77757f_25%,transparent_0_50%,#77757f_0_75%,transparent_0)_0_0/3.5rem_3.5rem] [mask-image:linear-gradient(to_left,black,transparent)]"
        />
        <div className="relative flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
          <Wordmark className="w-3/5" />
          <p className="max-w-[14ch] -skew-x-6 text-2xl font-semibold leading-tight sm:text-3xl">{name}</p>
          <p className="text-xs uppercase tracking-[0.4em] text-ink-800">Gift card</p>
        </div>
      </div>
    </div>
  );
}

interface Saved {
  cart: Record<string, number>;
  buyer: { name: string; email: string; phone: string };
  address: { recipient: string; line1: string; line2: string; suburb: string; state: string; postcode: string };
}
const EMPTY: Saved = {
  cart: {},
  buyer: { name: "", email: "", phone: "" },
  address: { recipient: "", line1: "", line2: "", suburb: "", state: "NSW", postcode: "" },
};

/** Kept for this tab only, so coming back from the payment page doesn't mean typing it all again. */
const KEY = "rg.gift-cart";
function readSaved(): Saved {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
    return saved ? { cart: saved.cart ?? {}, buyer: { ...EMPTY.buyer, ...saved.buyer }, address: { ...EMPTY.address, ...saved.address } } : EMPTY;
  } catch {
    return EMPTY;
  }
}
export function forgetCart() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was saved, then.
  }
}

const neverChanges = () => () => {};

export function GiftCardShop(props: { cards: GiftCard[]; abandoned: boolean }) {
  // The saved cart lives in the browser, so the form starts once we're there.
  const mounted = useSyncExternalStore(neverChanges, () => true, () => false);
  return <Shop key={mounted ? "browser" : "server"} {...props} saved={mounted ? readSaved() : EMPTY} />;
}

function Stepper({ value, max, min = 1, label, onChange }: { value: number; min?: number; max: number; label: string; onChange: (n: number) => void }) {
  const button = "grid h-11 w-12 place-items-center text-xl transition hover:bg-mist disabled:text-ink-500";
  return (
    <div role="group" aria-label={label} className="inline-flex items-center overflow-hidden rounded-xl border border-ink-600/60">
      <button type="button" aria-label="Fewer" className={button} disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <output className="tnum grid h-11 w-12 place-items-center bg-night font-semibold">{value}</output>
      <button type="button" aria-label="More" className={button} disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

function Shop({ cards, abandoned, saved }: { cards: GiftCard[]; abandoned: boolean; saved: Saved }) {
  const [chosenId, setChosenId] = useState((cards[1] ?? cards[0])!.id);
  const [quantity, setQuantity] = useState(1);
  const [form, setForm] = useState(saved);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [quoteState, setQuoteState] = useState<{ key: string; quote?: GiftQuote; error?: string } | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [added, setAdded] = useState(0);
  const detailsRef = useRef<HTMLFieldSetElement>(null);

  // Adding a card goes on to the form. After the render: the first card is what makes the form appear.
  useEffect(() => {
    if (added === 0) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    detailsRef.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  }, [added]);

  useEffect(() => {
    // Nothing typed yet: saving now would wipe the cart we're about to bring back.
    if (form === saved) return;
    try {
      window.sessionStorage.setItem(KEY, JSON.stringify(form));
    } catch {
      // Private windows can refuse; the form still works.
    }
  }, [form, saved]);

  const chosen = cards.find((c) => c.id === chosenId) ?? cards[0]!;
  // A card taken off sale since the cart was saved simply drops out.
  const items = useMemo(() => cards.flatMap((c) => ((form.cart[c.id] ?? 0) > 0 ? [{ card: c, quantity: form.cart[c.id]! }] : [])), [cards, form.cart]);
  const count = items.reduce((n, i) => n + i.quantity, 0);
  const room = MAX_CARDS - count;
  const itemsCents = items.reduce((n, i) => n + i.card.priceCents * i.quantity, 0);
  const setInCart = (id: string, n: number) => setForm((f) => ({ ...f, cart: { ...f.cart, [id]: n } }));
  const { buyer, address } = form;
  const setBuyer = (k: keyof Saved["buyer"]) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, buyer: { ...f.buyer, [k]: e.target.value } }));
  const setAddress = (k: keyof Saved["address"]) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, address: { ...f.address, [k]: e.target.value } }));

  const order = items.map((i) => ({ productId: i.card.id, quantity: i.quantity }));
  const quoteKey = count > 0 && /^\d{4}$/.test(address.postcode.trim()) ? JSON.stringify({ items: order, postcode: address.postcode.trim(), state: address.state }) : null;
  useEffect(() => {
    if (!quoteKey) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api<{ quote: GiftQuote }>("/gift-cards/quote", { body: JSON.parse(quoteKey) as unknown, signal: controller.signal })
        .then((r) => setQuoteState({ key: quoteKey, quote: r.quote }))
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setQuoteState({ key: quoteKey, error: errorMessage(err) });
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [quoteKey]);
  const current = quoteKey && quoteState?.key === quoteKey ? quoteState : null;
  const quote = current?.quote ?? null;

  const filled = [buyer.name, buyer.email, address.recipient, address.line1, address.suburb].every((v) => v.trim() !== "");

  async function pay() {
    if (!quote) return;
    setPaying(true);
    setPayError(null);
    try {
      const r = await api<{ checkoutUrl: string }>("/gift-cards/orders", {
        body: {
          items: order,
          buyer: { name: buyer.name.trim(), email: buyer.email.trim(), ...(buyer.phone.trim() ? { phone: buyer.phone.trim() } : {}) },
          address: {
            recipient: address.recipient.trim(),
            line1: address.line1.trim(),
            ...(address.line2.trim() ? { line2: address.line2.trim() } : {}),
            suburb: address.suburb.trim(),
            state: address.state,
            postcode: address.postcode.trim(),
          },
          expectedTotalCents: quote.totalCents,
          acceptTerms: true,
        },
      });
      window.location.assign(r.checkoutUrl);
    } catch (err) {
      setPaying(false);
      setPayError(errorMessage(err));
      const fresh = err instanceof ApiRequestError && err.code === "quote_changed" ? (err.details as { quote?: GiftQuote } | undefined)?.quote : undefined;
      if (fresh && quoteKey) setQuoteState({ key: quoteKey, quote: fresh });
    }
  }

  return (
    <div className="space-y-12">
      {abandoned ? <Notice tone="warn">Your payment wasn&apos;t finished and nothing was charged. Your cart is still here.</Notice> : null}

      <section className="grid gap-8 border-t border-line pt-12 lg:grid-cols-[1fr_1.7fr]">
        <div className="lg:border-r lg:border-line lg:pr-8">
          <BarHeading>Buy a gift card</BarHeading>
          <p className="mt-5 max-w-xs text-ink-800">Choose a session, select a quantity, and give them a Racegrounds experience.</p>
        </div>
        <div className="space-y-6">
          <fieldset>
            <legend className="kicker mb-3 text-ink-950!">Choose your session</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {cards.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={c.id === chosen.id}
                  onClick={() => setChosenId(c.id)}
                  className={`flex min-h-24 flex-col items-center justify-center rounded-xl border-2 px-3 py-4 text-center transition ${c.id === chosen.id ? "border-flag text-flag" : "border-line hover:border-ink-600"}`}
                >
                  <span className="font-semibold">{c.name}</span>
                  <span className="display tnum mt-2 text-xl">{formatCents(c.priceCents)}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <p className="kicker mb-3 text-ink-950!">Quantity</p>
            <div className="flex flex-wrap items-center gap-4">
              <Stepper label="Quantity" value={Math.max(1, Math.min(quantity, room))} max={room} onChange={setQuantity} />
              <Button
                variant="primary"
                size="lg"
                className="min-w-56 flex-1"
                disabled={room < 1}
                onClick={() => {
                  setInCart(chosen.id, (form.cart[chosen.id] ?? 0) + Math.min(quantity, room));
                  setQuantity(1);
                  setAdded((n) => n + 1);
                }}
              >
                Add to cart <Arrow />
              </Button>
            </div>
            {room < 1 ? <p className="mt-3 text-sm text-ink-600">That&apos;s {MAX_CARDS} cards, the most in one order. Contact us for more.</p> : null}
          </div>
        </div>
      </section>

      {items.length > 0 ? (
        <section aria-label="Your cart" className="grid items-start gap-6 border-t border-line pt-12 lg:grid-cols-[1.5fr_1fr]">
          <div className="space-y-8">
            <div>
              <BarHeading>Your cart</BarHeading>
              <ul className="mt-6 divide-y divide-line border-y border-line">
                {items.map(({ card, quantity: n }) => (
                  <li key={card.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                    <div>
                      <p className="font-semibold">{card.name}</p>
                      <p className="tnum text-sm text-ink-600">{formatCents(card.priceCents)} each</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Stepper label={`${card.name} quantity`} value={n} max={n + room} onChange={(v) => setInCart(card.id, v)} />
                      <Button variant="ghost" size="sm" aria-label={`Remove ${card.name}`} onClick={() => setInCart(card.id, 0)}>
                        Remove
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <fieldset ref={detailsRef} className="grid scroll-mt-28 gap-4 sm:grid-cols-2">
              <legend className="display mb-4 text-lg">Post it to</legend>
              <div className="sm:col-span-2">
                <Field label="Name on the parcel">
                  <Input autoComplete="shipping name" maxLength={100} value={address.recipient} onChange={setAddress("recipient")} />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Street address">
                  <Input autoComplete="shipping address-line1" maxLength={100} value={address.line1} onChange={setAddress("line1")} />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Unit, level or company (optional)">
                  <Input autoComplete="shipping address-line2" maxLength={100} value={address.line2} onChange={setAddress("line2")} />
                </Field>
              </div>
              <Field label="Suburb">
                <Input autoComplete="shipping address-level2" maxLength={60} value={address.suburb} onChange={setAddress("suburb")} />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="State">
                  <Select autoComplete="shipping address-level1" value={address.state} onChange={setAddress("state")}>
                    {STATES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Postcode">
                  <Input autoComplete="shipping postal-code" inputMode="numeric" maxLength={4} value={address.postcode} onChange={setAddress("postcode")} />
                </Field>
              </div>
            </fieldset>

            <fieldset className="grid gap-4 sm:grid-cols-2">
              <legend className="display mb-4 text-lg">Your details</legend>
              <div className="sm:col-span-2">
                <Field label="Your name">
                  <Input autoComplete="name" maxLength={100} value={buyer.name} onChange={setBuyer("name")} />
                </Field>
              </div>
              <Field label="Your email" hint="For your confirmation and tracking link.">
                <Input type="email" autoComplete="email" value={buyer.email} onChange={setBuyer("email")} />
              </Field>
              <Field label="Your phone (optional)">
                <Input type="tel" autoComplete="tel" value={buyer.phone} onChange={setBuyer("phone")} />
              </Field>
            </fieldset>
          </div>

          <div className="space-y-4 rounded-xl border border-ink-600/60 bg-paper/60 p-6 lg:sticky lg:top-24" data-testid="gift-summary">
            <h2 className="display text-lg">Order summary</h2>
            <div className="space-y-2">
              {items.map((i) => (
                <Row key={i.card.id} label={`${i.quantity} × ${i.card.name}`} value={formatCents(i.card.priceCents * i.quantity)} />
              ))}
              <Row label="Australia Post, tracked" value={quote ? formatCents(quote.shippingCents) : current?.error ? "—" : quoteKey ? "Checking…" : "Enter a postcode"} />
              <div className="border-t border-line pt-3">
                <Row strong label="Total" value={formatCents(quote?.totalCents ?? itemsCents)} />
              </div>
              {quote ? <p className="text-xs text-ink-500">Includes GST of {formatCents(quote.gstCents)}.</p> : <p className="text-xs text-ink-500">Plus postage.</p>}
            </div>
            <p className="rounded-lg bg-mist/60 p-3 text-xs text-ink-800">
              Each card is good for one simulator session for one person, used in one visit, for three years from the day we post it. It can&apos;t be swapped for cash.
            </p>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 size-4 accent-[var(--color-flag)]" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} />
              <span>
                I accept the{" "}
                <a href="/terms" className="underline" target="_blank" rel="noreferrer">
                  terms
                </a>
                .
              </span>
            </label>
            {current?.error ? <Notice tone="error">{current.error}</Notice> : null}
            {payError ? <Notice tone="error">{payError}</Notice> : null}
            {!filled ? <p className="text-sm text-ink-500">Fill in the address and your details to continue.</p> : null}
            <Button variant="primary" size="lg" className="w-full" disabled={!quote || !filled || !acceptTerms || paying} onClick={() => void pay()}>
              {paying ? "One moment…" : quote ? `Pay ${formatCents(quote.totalCents)}` : "Pay"}
            </Button>
            <p className="text-xs text-ink-500">You&apos;ll pay securely on Stripe. We never see your card details.</p>
          </div>
        </section>
      ) : null}
    </div>
  );
}
