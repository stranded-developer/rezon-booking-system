import type { Metadata } from "next";
import { connection } from "next/server";
import { Questions, Slant } from "@/components/event-parts";
import { GiftCardFace, GiftCardShop } from "@/components/gift-card-shop";
import { Notice } from "@/components/ui";
import { api } from "@/lib/api";
import type { GiftCard } from "@/lib/types";

export const metadata: Metadata = {
  title: "Gift cards — Racegrounds",
  description: "Give a sim racing session at Racegrounds, Sydney. A printed gift card, posted to your door or straight to them.",
};

const FEATURES = [
  { title: "Posted to them", text: "A printed card, sent by Australia Post with tracking.", icon: "M3 7h11v10H3zM14 10h4l3 3v4h-7M7 19.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM17.5 19.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" },
  { title: "Flexible use", text: "They choose the day and time, online or at the counter.", icon: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" },
  { title: "A gift they'll love", text: "Perfect for birthdays, holidays, or any occasion.", icon: "M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-5 0-5-4-2.5-4S12 7 12 7zM12 7c5 0 5-4 2.5-4S12 7 12 7z" },
];

/** The owner's gift card design (D121). Cards are printed and posted, so the design's "instant delivery" line says that instead. */
export default async function GiftCardsPage(props: PageProps<"/gift-cards">) {
  await connection();
  const search = await props.searchParams;
  const cards = await api<{ products: GiftCard[] }>("/public/gift-cards").then((r) => r.products, () => null);
  const shown = cards?.[1] ?? cards?.[0];

  return (
    <div className="mx-auto w-full max-w-6xl px-4">
      <section className="grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-2">
        <div>
          <p className="kicker text-ink-800!">Racegrounds gift cards</p>
          <h1 className="display mt-4 text-4xl sm:text-5xl">
            The perfect gift for <Slant>racing fans</Slant>
          </h1>
          <p className="mt-5 max-w-md text-ink-800">Give the thrill of racing. Choose a Racegrounds session for the racing fan in your life.</p>
        </div>
        <GiftCardFace name={shown?.name ?? "Racing Session"} />
      </section>

      {cards === null ? (
        <Notice tone="warn">We couldn&apos;t load our gift cards just now. Please try again shortly.</Notice>
      ) : cards.length === 0 ? (
        <Notice>Gift cards aren&apos;t on sale right now. Please check back soon.</Notice>
      ) : (
        <GiftCardShop cards={cards} abandoned={search.abandoned === "1"} />
      )}

      <section aria-label="Why a gift card" className="grid gap-8 py-14 sm:grid-cols-3">
        {FEATURES.map((f) => (
          <div key={f.title} className="text-center">
            <svg aria-hidden viewBox="0 0 24 24" className="mx-auto size-8 text-flag" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
              <path d={f.icon} />
            </svg>
            <h2 className="display mt-3 text-base">{f.title}</h2>
            <p className="mx-auto mt-2 max-w-[16rem] text-sm text-ink-800">{f.text}</p>
          </div>
        ))}
      </section>
      <Questions>Have a question about gift cards?</Questions>
    </div>
  );
}
