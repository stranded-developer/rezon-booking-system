"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAccount } from "@/components/account-provider";
import { Badge, Button, Field, Input, Notice } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { formatCents } from "@/lib/format";
import type { Tournament, TournamentSignUpResult } from "@/lib/types";

/** D127: no date or fee yet, so people leave their name and hear when entries open. */
export function RegisterInterest({ tournament }: { tournament: Tournament }) {
  const { request } = useAccount();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (done) return <Notice tone="good">Thanks, {name.trim()}. We&apos;ll email you when entries open.</Notice>;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        request(`/tournaments/${tournament.id}/interest`, { body: { name: name.trim(), email: email.trim() } })
          .then(() => setDone(true))
          .catch((err: unknown) => setError(errorMessage(err)))
          .finally(() => setBusy(false));
      }}
    >
      <p className="text-ink-800">Register your interest and hear when entries open.</p>
      <Field label="Full name">
        <Input required maxLength={100} autoComplete="name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Email address">
        <Input required type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy || !name.trim() || !email.trim()}>
        {busy ? "One moment…" : "Register interest"}
      </Button>
      <p className="text-xs text-ink-600">
        <em>Interest only. This does not reserve a place.</em>
      </p>
    </form>
  );
}

/**
 * Signing up for a tournament or event (D68).
 *
 * A member with a free entry left is signed up on the spot; everyone else goes to payment. The API
 * decides which, so this never has to know a tier's allowance.
 */
export function SignUp({ tournament, feeCents }: { tournament: Tournament; feeCents: number }) {
  const router = useRouter();
  const { session, account, request } = useAccount();
  const member = account?.member?.eligible ? account.member : null;
  const [customer, setCustomer] = useState({ name: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** A member's percentage applies to the entry fee, exactly as it does to a booking. */
  const total = member ? Math.round((feeCents * (10_000 - member.tier.discountBp)) / 10_000) : feeCents;
  // A guest gives their full name and email, then goes straight to payment (or straight in, if free).
  const contactGiven = session ? true : customer.name.trim() !== "" && /^\S+@\S+\.\S+$/.test(customer.email.trim());

  async function signUp() {
    setBusy(true);
    setError(null);
    try {
      const result = await request<TournamentSignUpResult>("/tournaments/signup", {
        body: {
          tournamentId: tournament.id,
          ...(session
            ? {}
            : { customer: { name: customer.name.trim(), email: customer.email.trim() } }),
          expectedTotalCents: total,
          acceptTerms: true,
        },
      });
      if (result.status === "pending_payment") {
        window.location.assign(result.checkoutUrl);
        return;
      }
      router.push(`/tournaments/${result.ref}?token=${encodeURIComponent(result.token)}`);
    } catch (err) {
      setBusy(false);
      setError(errorMessage(err));
    }
  }

  const price = (
    <div className="flex items-end justify-between gap-4">
      <div>
        <p className="display tnum text-3xl text-flag">{total === 0 ? "Free" : formatCents(total)}</p>
        {member && total !== feeCents ? <p className="tnum text-xs text-ink-500 line-through">{formatCents(feeCents)}</p> : null}
      </div>
      {tournament.full ? (
        <Badge tone="quiet">Full</Badge>
      ) : (
        <Badge tone={tournament.spotsLeft <= 3 ? "flag" : "quiet"}>
          {tournament.spotsLeft} {tournament.spotsLeft === 1 ? "spot" : "spots"} left
        </Badge>
      )}
    </div>
  );
  if (tournament.full) {
    return (
      <div className="space-y-4">
        {price}
        <p className="text-sm text-ink-600">This one is full. Keep an eye out for the next.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {price}
      {member ? (
        <Notice tone="good">
          Signing up as {account!.customer.name}{member.hoursOnly ? "" : ` · ${member.tier.name} member`}
        </Notice>
      ) : session ? (
        <Notice>Signing up as {account?.customer.name}.</Notice>
      ) : (
        <>
          <Field label="Full name">
            <Input required maxLength={100} autoComplete="name" placeholder="Your name" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
          </Field>
          <Field label="Email address" hint="Your entry confirmation is sent here.">
            <Input required type="email" autoComplete="email" placeholder="you@example.com" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} />
          </Field>
          <p className="text-sm text-ink-500">
            Members:{" "}
            <Link href={`/login?next=/tournaments/${tournament.slug}`} className="underline">
              log in
            </Link>{" "}
            for your discount.
          </p>
        </>
      )}

      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button variant="primary" size="lg" className="w-full" disabled={!contactGiven || busy} onClick={() => void signUp()}>
        {busy ? "One moment…" : total === 0 ? "Register" : `Register & pay ${formatCents(total)}`}
      </Button>
      <p className="text-xs text-ink-500">
        {total > 0 ? "You'll go straight to Stripe to pay securely; we never see your card details. " : ""}
        By registering you accept the{" "}
        <a href="/terms" className="underline" target="_blank" rel="noreferrer">
          terms
        </a>
        . Entry fees are not refundable once the {tournament.kind} starts.
      </p>
    </div>
  );
}
