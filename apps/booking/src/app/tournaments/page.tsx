import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Arrow, BarHeading, EventCard, EventPhoto, eventHref, eventWhen, Podium, Questions, Slant } from "@/components/event-parts";
import { Reveal } from "@/components/reveal";
import { ButtonLink, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import type { Tournament, TournamentWinners } from "@/lib/types";

export const metadata: Metadata = {
  title: "Events & Tournaments — Racegrounds",
  description: "Race nights, lap challenges and sim racing tournaments in Alexandria, Sydney.",
};

/** The owner's Events & Tournaments design (D127). Everything on it is edited in the back office. */
export default async function EventsPage() {
  await connection();
  const [events, winners] = await Promise.all([
    api<{ tournaments: Tournament[] }>("/public/tournaments").then((r) => r.tournaments, () => null),
    api<{ tournaments: TournamentWinners[] }>("/public/winners").then((r) => r.tournaments, () => []),
  ]);
  const featured = events?.find((e) => e.featured) ?? null;
  const current = events?.filter((e) => e.kind === "event") ?? [];
  const tournaments = events?.filter((e) => e.kind === "tournament") ?? [];
  const latest = winners[0];

  return (
    <div className="mx-auto w-full max-w-6xl px-4">
      <section className={`grid items-center gap-8 py-12 sm:py-16 ${featured ? "lg:grid-cols-[1fr_1.4fr]" : ""}`}>
        <div>
          <p className="kicker text-ink-800!">Racegrounds Sydney</p>
          <h1 className="display mt-4 text-4xl sm:text-5xl">
            Events &amp; <Slant>Tournaments</Slant>
          </h1>
          <p className="mt-5 max-w-sm text-ink-800">Race nights, lap challenges and tournaments. Find your next reason to get on track.</p>
          <ButtonLink href="#events" variant="primary" size="lg" className="mt-6">
            Explore events <Arrow />
          </ButtonLink>
        </div>
        {featured ? (
          <Link href={eventHref(featured)} className="group block overflow-hidden rounded-xl border border-line shadow-[0_0_80px_-10px_rgb(109_63_214/0.6)] transition hover:border-flag">
            <EventPhoto event={featured} priority sizes="(max-width: 1024px) 100vw, 660px" className="aspect-[16/9]" />
            <div className="flex flex-wrap items-end justify-between gap-4 bg-night/80 p-5">
              <div>
                <p className="kicker text-ink-800!">Featured {featured.kind}</p>
                <p className="display mt-2 -skew-x-12 text-2xl">{featured.name}</p>
                <p className="mt-2 text-sm text-ink-800">{eventWhen(featured)}</p>
              </div>
              <span className="kicker flex items-center gap-2 rounded-lg border border-ink-950 px-4 py-3 text-ink-950! group-hover:border-flag group-hover:text-flag!">
                {featured.signUp === "interest" ? "Register interest" : featured.full ? "View details" : "Sign up"} <Arrow />
              </span>
            </div>
          </Link>
        ) : null}
      </section>

      <div id="events" className="scroll-mt-24">
        {events === null ? (
          <div className="pb-12">
            <Notice tone="warn">We couldn&apos;t load what&apos;s on just now. Please try again shortly.</Notice>
          </div>
        ) : null}
        {events?.length === 0 ? (
          <div className="mb-14 rounded-2xl border border-line bg-paper/70 p-10 text-center">
            <h2 className="display text-2xl">No tournament available</h2>
            <p className="mx-auto mt-3 max-w-md text-ink-600">There&apos;s nothing on the calendar right now. Check back soon, or book a session in the meantime.</p>
            <ButtonLink href="/book" variant="primary" className="mt-6">
              Book a session
            </ButtonLink>
          </div>
        ) : null}
        {current.length > 0 ? (
          <section className="border-t border-line py-12">
            <BarHeading>Current events</BarHeading>
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {current.map((e, i) => (
                <Reveal key={e.id} delayMs={i * 60}>
                  <EventCard event={e} />
                </Reveal>
              ))}
            </div>
          </section>
        ) : null}
        {tournaments.length > 0 ? (
          <section className="border-t border-line py-12">
            <BarHeading>Tournaments</BarHeading>
            <div className="mt-8 space-y-4">
              {tournaments.map((t, i) => (
                <Reveal key={t.id} delayMs={i * 60}>
                  <EventCard event={t} wide />
                </Reveal>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      {latest ? (
        <section aria-label="Winners" className="border-t border-line py-12">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <BarHeading>Winners</BarHeading>
            <Link href="/tournaments/winners" className="kicker flex items-center gap-2 text-[0.7rem]!">
              Full winners list <Arrow />
            </Link>
          </div>
          <p className="mb-5 mt-6 text-ink-800">
            <Link href={eventHref(latest)} className="font-semibold hover:text-flag">
              {latest.name}
            </Link>
            {latest.venueDate ? ` · ${latest.venueDate}` : ""}
          </p>
          <Podium winners={latest.winners} />
        </section>
      ) : null}

      <section className="flex flex-wrap items-center justify-between gap-6 border-t border-line py-10">
        <div>
          <h2 className="display text-2xl sm:text-4xl">Make it your event.</h2>
          <p className="mt-2 text-ink-800">Private races, team nights and celebrations.</p>
        </div>
        <ButtonLink href="/contact" variant="primary" size="lg">
          Enquire now <Arrow />
        </ButtonLink>
      </section>
      <Questions>Questions about events?</Questions>
    </div>
  );
}
