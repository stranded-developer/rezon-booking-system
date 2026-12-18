import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Arrow, eventHref, OtherPlaces, Podium, Slant } from "@/components/event-parts";
import { Notice } from "@/components/ui";
import { api } from "@/lib/api";
import type { TournamentWinners } from "@/lib/types";

export const metadata: Metadata = { title: "Winners — Racegrounds", description: "Everyone who has finished on top at a Racegrounds tournament." };

/** The full winners list (D128): first names only. */
export default async function WinnersPage() {
  await connection();
  const list = await api<{ tournaments: TournamentWinners[] }>("/public/winners").then((r) => r.tournaments, () => null);
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10">
      <Link href="/tournaments" className="flex items-center gap-2 text-sm text-ink-800 hover:text-flag">
        <span aria-hidden className="rotate-180">
          <Arrow />
        </span>
        Back to events
      </Link>
      <p className="kicker mt-10 text-ink-800!">Racegrounds tournaments</p>
      <h1 className="display mt-4 text-4xl sm:text-5xl">
        The <Slant>Winners</Slant>
      </h1>
      <div className="mt-10 space-y-12">
        {list === null ? <Notice tone="warn">We couldn&apos;t load the winners just now. Please try again shortly.</Notice> : null}
        {list?.length === 0 ? <p className="text-ink-600">No winners yet. The first name up here could be yours.</p> : null}
        {list?.map((t) => (
          <section key={t.id} aria-label={t.name}>
            <h2 className="display text-2xl">
              <Link href={eventHref(t)} className="hover:text-flag">
                {t.name}
              </Link>
            </h2>
            {t.venueDate ? <p className="mt-1 text-sm text-ink-600">{t.venueDate}</p> : null}
            <div className="mt-5">
              <Podium winners={t.winners} />
              <OtherPlaces winners={t.winners} />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
