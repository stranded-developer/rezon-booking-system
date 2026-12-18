import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatCents, formatWallTime } from "@/lib/format";
import type { Tournament, Winner } from "@/lib/types";

/** Pieces shared by the home page, the Events & Tournaments page and each event's own page (D127, D128). */

export const eventHref = (event: { slug: string }) => `/tournaments/${event.slug}`;

/** "Sat 7 Mar 2026 · 7:00 pm", or what the owner's designs say while there is no date. */
export const eventWhen = (t: Pick<Tournament, "venueDate" | "venueTime">) => (t.venueDate && t.venueTime ? `${t.venueDate} · ${formatWallTime(t.venueTime)}` : "Details coming soon");

export function Arrow() {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 10h13M11 5l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The designs' section headings: heavy capitals with a short lime bar under them. */
export function BarHeading({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <h2 className="display text-2xl sm:text-4xl">{children}</h2>
      <span aria-hidden className="mt-3 block h-1 w-14 rounded-full bg-flag" />
    </div>
  );
}

/** A name in the designs' style: its last word slanted, in lime. */
export function SlantedName({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  const last = words.pop()!;
  return (
    <>
      {words.length > 0 ? `${words.join(" ")} ` : null}
      <Slant>{last}</Slant>
    </>
  );
}
export const Slant = ({ children }: { children: ReactNode }) => <span className="inline-block -skew-x-12 text-flag">{children}</span>;

/** The event's photo; until one is uploaded, one of the site's own rigs on the violet glow. */
export function EventPhoto({ event, sizes, className = "", priority = false }: { event: Pick<Tournament, "imageUrl" | "slug">; sizes: string; className?: string; priority?: boolean }) {
  const rig = ([...event.slug].reduce((n, c) => n + c.charCodeAt(0), 0) % 7) + 1;
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br from-violet/60 via-violet-deep to-night ${className}`}>
      {event.imageUrl ? (
        <Image src={event.imageUrl} alt="" fill sizes={sizes} preload={priority} className="object-cover transition-transform duration-700 group-hover:scale-105" />
      ) : (
        <Image src={`/rigs/rig-${rig}.webp`} alt="" fill sizes={sizes} preload={priority} className="object-contain p-4" />
      )}
    </div>
  );
}

/** One event: photo, small line, name, tagline, date, "View details". `wide` puts the photo beside the words. */
export function EventCard({ event, wide = false }: { event: Tournament; wide?: boolean }) {
  return (
    <article className="h-full">
      <Link
        href={eventHref(event)}
        className={`group flex h-full flex-col overflow-hidden rounded-xl border border-line bg-paper/70 transition hover:border-flag ${wide ? "sm:grid sm:grid-cols-2" : ""}`}
      >
        <EventPhoto event={event} sizes="(max-width: 1024px) 100vw, 560px" className={wide ? "aspect-[16/8] sm:aspect-auto sm:min-h-56" : "aspect-[16/8]"} />
        <div className="flex flex-1 flex-col items-start justify-center p-5 sm:p-6">
          <p className="kicker text-ink-600!">{event.label ?? (event.kind === "event" ? "Event" : "Tournament")}</p>
          <h3 className="display mt-2 text-xl sm:text-2xl">{event.name}</h3>
          {event.tagline ?? event.blurb ? <p className="mt-2 text-sm text-ink-800">{event.tagline ?? event.blurb}</p> : null}
          <p className="mt-2 text-sm text-ink-600">
            {event.venueDate ? eventWhen(event) : <em>{eventWhen(event)}</em>}
            {event.signUp === "open" && event.entryFeeCents !== null ? ` · ${event.entryFeeCents === 0 ? "Free" : formatCents(event.entryFeeCents)}` : ""}
            {event.full ? " · Full" : event.signUp === "open" ? ` · ${event.spotsLeft} ${event.spotsLeft === 1 ? "spot" : "spots"} left` : ""}
          </p>
          <span className="kicker mt-4 flex items-center gap-2 text-[0.7rem]!">
            View details <Arrow />
          </span>
        </div>
      </Link>
    </article>
  );
}

const ORDINALS = ["1st", "2nd", "3rd"];
export const ordinal = (place: number) => {
  const teen = place % 100 >= 11 && place % 100 <= 13;
  return ORDINALS[place - 1] ?? `${place}${teen ? "th" : (["th", "st", "nd", "rd"][place % 10] ?? "th")}`;
};

/** First, second and third, large (D128). First name only. */
export function Podium({ winners }: { winners: Winner[] }) {
  const top = winners.filter((w) => w.place <= 3);
  return (
    <ol className="grid gap-3 sm:grid-cols-3">
      {top.map((w) => (
        <li key={w.place} className={`overflow-hidden rounded-xl border bg-paper/70 ${w.place === 1 ? "border-flag" : "border-line"}`}>
          {w.photoUrl ? (
            <div className="relative aspect-[4/3]">
              <Image src={w.photoUrl} alt={w.firstName} fill sizes="(max-width: 640px) 100vw, 360px" className="object-cover" />
            </div>
          ) : null}
          <div className="p-5">
            <p className={`display text-sm ${w.place === 1 ? "text-flag" : "text-ink-600"}`}>{ordinal(w.place)}</p>
            <p className="display mt-1 text-2xl">{w.firstName}</p>
            {w.prize ? <p className="mt-2 text-sm text-ink-800">{w.prize}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Fourth place and below. */
export function OtherPlaces({ winners }: { winners: Winner[] }) {
  const rest = winners.filter((w) => w.place > 3);
  if (rest.length === 0) return null;
  return (
    <ol className="mt-3 divide-y divide-line rounded-xl border border-line bg-paper/50 px-5">
      {rest.map((w) => (
        <li key={w.place} className="flex items-baseline gap-4 py-3 text-sm">
          <span className="display w-10 text-ink-600">{ordinal(w.place)}</span>
          <span className="flex-1 font-semibold">{w.firstName}</span>
          <span className="text-ink-600">{w.prize}</span>
        </li>
      ))}
    </ol>
  );
}

export function Questions({ children }: { children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-line py-8 text-sm text-ink-800">
      <span aria-hidden className="grid size-6 place-items-center rounded-full border border-ink-600 text-xs">
        ?
      </span>
      {children}
      <Link href="/contact" className="flex items-center gap-2 text-flag hover:text-flag-bright">
        Get in touch <Arrow />
      </Link>
    </p>
  );
}
