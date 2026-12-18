import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { EntryView } from "@/components/entry-view";
import { Arrow, BarHeading, EventPhoto, OtherPlaces, Podium, Questions, SlantedName } from "@/components/event-parts";
import { RegisterInterest, SignUp } from "@/components/tournament-signup";
import { ButtonLink, Notice, PageShell } from "@/components/ui";
import { api, ApiRequestError } from "@/lib/api";
import { formatCents, formatWallTime } from "@/lib/format";
import type { TournamentDetail } from "@/lib/types";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** "missing" = no such event; "away" = the API didn't answer. */
const loadEvent = cache(async (slug: string): Promise<TournamentDetail | "missing" | "away"> => {
  try {
    return (await api<{ tournament: TournamentDetail }>(`/public/tournaments/${encodeURIComponent(slug.toLowerCase())}`)).tournament;
  } catch (err) {
    return err instanceof ApiRequestError && (err.status === 404 || err.status === 422) ? "missing" : "away";
  }
});

export async function generateMetadata(props: PageProps<"/tournaments/[ref]">): Promise<Metadata> {
  const [{ ref }, search] = await Promise.all([props.params, props.searchParams]);
  if (one(search.token)) return { title: "Your tournament entry — Racegrounds", robots: { index: false, follow: false } };
  const t = await loadEvent(ref);
  if (typeof t === "string") return { title: "Events & Tournaments — Racegrounds", robots: { index: false } };
  return { title: `${t.name} — Racegrounds`, description: t.tagline ?? t.blurb ?? undefined, ...(t.imageUrl ? { openGraph: { images: [t.imageUrl] } } : {}) };
}

/** Two pages share this address: an event by its name, and someone's own entry by its code and token. */
export default async function TournamentPage(props: PageProps<"/tournaments/[ref]">) {
  const { ref } = await props.params;
  const search = await props.searchParams;
  const token = one(search.token);
  if (token) {
    return (
      <PageShell width="narrow">
        <EntryView entryRef={ref} token={token} justPaid={one(search.paid) === "1"} />
      </PageShell>
    );
  }
  const t = await loadEvent(ref);
  if (typeof t === "string") {
    return (
      <PageShell width="narrow">
        <Notice tone="warn">
          {t === "away" ? "We couldn't load this page just now. Please try again shortly." : "We couldn't find that event. If you're looking for your own entry, use the link in your email."}
        </Notice>
        <ButtonLink href="/tournaments" className="mt-6">
          See all events
        </ButtonLink>
      </PageShell>
    );
  }
  return <EventDetail event={t} />;
}

const ICONS = {
  date: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  venue: "M12 21s7-6.2 7-11.5a7 7 0 10-14 0C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  format: "M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5",
  fee: "M3 8h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4zM14 8v2M14 12v2M14 16v2",
};

function Fact({ icon, label, value }: { icon: keyof typeof ICONS; label: string; value: string | null }) {
  return (
    <div className="flex items-start gap-4">
      <svg aria-hidden viewBox="0 0 24 24" className="mt-0.5 size-7 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
        <path d={ICONS[icon]} />
      </svg>
      <div>
        <dt className="kicker text-ink-950!">{label}</dt>
        <dd className="mt-1.5 text-sm text-ink-800">{value ?? "To be announced"}</dd>
      </div>
    </div>
  );
}

function Details({ title, text }: { title: string; text: string | null }) {
  if (!text) {
    return (
      <div className="border-b border-line py-5">
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="mt-1 text-sm text-ink-600">
          <em>Coming soon</em>
        </p>
      </div>
    );
  }
  return (
    <details className="group border-b border-line py-5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
        {title}
        <span aria-hidden className="text-2xl font-light transition-transform group-open:rotate-45">
          +
        </span>
      </summary>
      <p className="mt-3 whitespace-pre-line text-ink-800">{text}</p>
    </details>
  );
}

/** The owner's tournament design (D127). */
function EventDetail({ event: t }: { event: TournamentDetail }) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-8">
      <Link href="/tournaments" className="inline-flex items-center gap-2 text-sm text-ink-800 hover:text-flag">
        <span aria-hidden className="rotate-180">
          <Arrow />
        </span>
        Back to events
      </Link>

      <section className="grid items-center gap-8 py-8 lg:grid-cols-[1fr_1.35fr]">
        <div>
          <p className="kicker text-ink-800!">{t.label ?? `Racegrounds ${t.kind}`}</p>
          <h1 className="display mt-4 text-4xl sm:text-5xl">
            <SlantedName name={t.name} />
          </h1>
          {t.tagline ? <p className="mt-5 text-lg">{t.tagline}</p> : null}
          {t.blurb ? <p className="mt-3 max-w-sm text-ink-800">{t.blurb}</p> : null}
          {t.signUp === "interest" && !t.venueDate && !t.started ? (
            <p className="mt-4 text-ink-600">
              <em>Details coming soon</em>
            </p>
          ) : null}
        </div>
        <EventPhoto event={t} priority sizes="(max-width: 1024px) 100vw, 640px" className="aspect-[16/9] rounded-xl border border-line shadow-[0_0_80px_-10px_rgb(109_63_214/0.6)]" />
      </section>

      <dl className="grid gap-6 border-y border-line py-8 sm:grid-cols-2 lg:grid-cols-4">
        <Fact icon="date" label="Date" value={t.venueDate && t.venueTime ? `${t.venueDate}, ${formatWallTime(t.venueTime)}` : null} />
        <Fact icon="venue" label="Venue" value={t.location} />
        <Fact icon="format" label="Race format" value={t.raceFormat} />
        <Fact icon="fee" label="Entry fee" value={t.entryFeeCents === null ? null : t.entryFeeCents === 0 ? "Free" : formatCents(t.entryFeeCents)} />
      </dl>

      {t.winners.length > 0 ? (
        <section className="pt-12">
          <BarHeading>Winners</BarHeading>
          <div className="mt-6">
            <Podium winners={t.winners} />
            <OtherPlaces winners={t.winners} />
          </div>
        </section>
      ) : null}

      <div className="grid items-start gap-10 py-12 lg:grid-cols-[1.25fr_1fr]">
        <div className="space-y-12">
          <section>
            <BarHeading>About the {t.kind}</BarHeading>
            <p className="mt-5 whitespace-pre-line text-ink-800">{t.about ?? t.blurb ?? "Full details will be announced soon."}</p>
          </section>
          <section>
            <BarHeading>Format &amp; rules</BarHeading>
            <div className="mt-6 border-t border-line">
              <Details title="Race format" text={t.formatDetail} />
              <Details title="Rules & eligibility" text={t.rules} />
            </div>
          </section>
        </div>
        <section id="enter" className="scroll-mt-24 rounded-xl border border-ink-600/60 bg-paper/60 p-6">
          <BarHeading>{t.started ? "That's a wrap" : "Get on the grid"}</BarHeading>
          <div className="mt-5">
            {t.started ? (
              <>
                <p className="text-ink-800">This one has been run. See what&apos;s coming up next.</p>
                <ButtonLink href="/tournaments" variant="primary" className="mt-5">
                  See all events
                </ButtonLink>
              </>
            ) : t.signUp === "interest" || t.entryFeeCents === null ? (
              <RegisterInterest tournament={t} />
            ) : (
              <SignUp tournament={t} feeCents={t.entryFeeCents} />
            )}
          </div>
        </section>
      </div>
      <Questions>Questions about this {t.kind}?</Questions>
    </div>
  );
}
