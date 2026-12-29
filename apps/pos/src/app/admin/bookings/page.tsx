"use client";

import { useState } from "react";
import { Badge, Card, PageHeader, Table, Td, useAction, useApiData } from "@/components/admin/kit";
import { usePos } from "@/components/pos-provider";
import { Button, ErrorNote, Field, Input, Modal, Row } from "@/components/ui";
import { formatCents } from "@raceground/pricing";
import { centsToInput, parseDollars } from "@/lib/format";

/** "Assetto Corsa Competizione · Monza · Ferrari 296 GT3" (D80) */
const setupText = (s: { game: string; track?: string; car?: string }) => [s.game, s.track, s.car].filter(Boolean).join(" · ");

interface BookingRow {
  id: string;
  ref: string;
  status: string;
  resourceType: string;
  resource: string;
  /** What the customer asked to drive (D80): staff set the rig up before they arrive. */
  simSetup: { game: string; track?: string; car?: string } | null;
  venueDate: string;
  venueStartTime: string;
  venueEndTime: string;
  totalCents: number | null;
  freeMinutesUsed: number;
  refundCents: number | null;
  customer: { name: string; email: string | null; phone: string | null };
  memberNo: string | null;
  payment: { method: string; amountCents: number } | null;
  holdExpiresAt: string | null;
  cancelledAt: string | null;
  /** D106: people on the booking (the group's lead); 1 otherwise. Optional: an older API has none. */
  partySize?: number;
  /** D106: on one simulator of a group, the lead's code: that's the booking to change. */
  groupLeadRef?: string | null;
}

interface CancelQuote {
  allowed: boolean;
  rule?: string;
  reason?: string;
  refundCents?: number;
  paidCents?: number;
  returnMinutes?: number;
  hoursBefore: number;
}

const STATUS_TONE: Record<string, "green" | "red" | "amber" | "grey" | "blue"> = {
  confirmed: "green",
  arrived: "blue",
  completed: "grey",
  held: "amber",
  cancelled: "red",
  expired: "grey",
  no_show: "red",
};

/** Today in venue time, so the page opens on the day the staff are working. */
function useVenueToday(): string {
  const { config } = usePos();
  const tz = config?.timeZone ?? "Australia/Sydney";
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export default function BookingsPage() {
  const today = useVenueToday();
  const [date, setDate] = useState(today);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<BookingRow | null>(null);
  const path = `/admin/bookings?date=${date}${query ? `&q=${encodeURIComponent(query)}` : ""}`;
  const bookings = useApiData<{ bookings: BookingRow[] }>(path);

  const shiftDay = (days: number) => {
    const [y, m, d] = date.split("-").map(Number);
    setDate(new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10));
  };

  return (
    <>
      <PageHeader
        title="Bookings"
        description="Online bookings for a day. Move one to another time, or cancel with a refund."
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <Button size="sm" onClick={() => shiftDay(-1)} aria-label="Previous day">
              ←
            </Button>
            <Input type="date" aria-label="Day" value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
            <Button size="sm" onClick={() => shiftDay(1)} aria-label="Next day">
              →
            </Button>
            <Button size="sm" onClick={() => setDate(today)}>
              Today
            </Button>
          </div>
        }
      />

      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          <Input
            placeholder="Search code, name, email or phone"
            aria-label="Search bookings"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && setQuery(search.trim())}
            className="max-w-xs"
          />
          <Button onClick={() => setQuery(search.trim())}>Search</Button>
          {query ? (
            <Button
              variant="ghost"
              onClick={() => {
                setSearch("");
                setQuery("");
              }}
            >
              Clear
            </Button>
          ) : null}
        </div>
        <ErrorNote error={bookings.error} />
        <Table head={["Time", "What", "Customer", "Status", "Paid", ""]} empty={bookings.data?.bookings.length === 0}>
          {(bookings.data?.bookings ?? []).map((b) => (
            <tr key={b.id} className="cursor-pointer hover:bg-ink-850" onClick={() => setOpen(b)}>
              <Td className="tnum whitespace-nowrap">
                {b.venueStartTime}–{b.venueEndTime}
              </Td>
              <Td>
                <span className="block">{b.resourceType}</span>
                <span className="text-xs text-ink-400">{b.resource}</span>
                {b.partySize && b.partySize > 1 ? <span className="block text-xs text-flag">Group of {b.partySize} · pays for all</span> : null}
                {b.groupLeadRef ? <span className="block text-xs text-ink-400">With group {b.groupLeadRef}</span> : null}
                {b.simSetup ? <span className="block text-xs text-flag">{setupText(b.simSetup)}</span> : null}
              </Td>
              <Td>
                <span className="block">{b.customer.name}</span>
                <span className="text-xs text-ink-400">
                  {b.ref}
                  {b.memberNo ? ` · ${b.memberNo}` : ""}
                </span>
              </Td>
              <Td>
                <Badge tone={STATUS_TONE[b.status] ?? "grey"}>{b.status.replace("_", " ")}</Badge>
              </Td>
              <Td className="tnum">
                {formatCents(b.totalCents ?? 0)}
                {b.refundCents ? <span className="block text-xs text-red-300">−{formatCents(b.refundCents)} refunded</span> : null}
              </Td>
              <Td>
                <span className="text-ink-400">View</span>
              </Td>
            </tr>
          ))}
        </Table>
      </Card>

      {open ? (
        <BookingDialog
          booking={open}
          today={today}
          day={date}
          onClose={() => setOpen(null)}
          onMoved={(to) => {
            setOpen(null);
            // Follow the booking to its new day, where it now is.
            setDate(to);
            bookings.reload();
          }}
          onChanged={() => {
            setOpen(null);
            bookings.reload();
          }}
        />
      ) : null}
    </>
  );
}

/** D137: the same booking at another time. Same code and payment; the old time is free again. */
function MoveBooking({ booking, today, day, onMoved }: { booking: BookingRow; today: string; day: string; onMoved: (date: string) => void }) {
  const [date, setDate] = useState(day < today ? today : day);
  return (
    <div className="space-y-3 border-t border-ink-800 pt-4" data-testid="move-booking">
      <h3 className="font-semibold">Move to another time</h3>
      <p className="text-sm text-ink-400">Same booking code and same length. Nothing more to pay and nothing refunded; {booking.customer.email ? "the customer is emailed the new time." : "there is no email address, so tell the customer yourself."}</p>
      <Field label="New date">
        <Input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="max-w-44" />
      </Field>
      {/* Keyed by the day, so a time picked on one day is never sent with another. */}
      {date ? <MoveTimes key={date} booking={booking} date={date} onMoved={onMoved} /> : null}
    </div>
  );
}

function MoveTimes({ booking, date, onMoved }: { booking: BookingRow; date: string; onMoved: (date: string) => void }) {
  const { api } = usePos();
  const action = useAction();
  const [time, setTime] = useState<string | null>(null);
  const options = useApiData<{ options: { time: string; free: boolean; closedOnline: boolean }[] }>(`/admin/bookings/${booking.id}/move-options?date=${date}`);
  const times = options.data?.options;
  const picked = times?.find((o) => o.time === time);

  return (
    <>
      <ErrorNote error={options.error} />
      {times?.length === 0 ? <p className="text-sm text-ink-400">No times left on this day.</p> : null}
      <div role="group" aria-label="New start time" className="flex flex-wrap gap-2">
        {times?.map((o) => (
          <Button key={o.time} size="sm" variant={o.time === time ? "primary" : "secondary"} aria-pressed={o.time === time} disabled={!o.free || action.busy} title={o.free ? undefined : "Taken"} onClick={() => setTime(o.time)}>
            <span className={`tnum ${o.free ? "" : "line-through"}`}>{o.time}</span>
          </Button>
        ))}
      </div>
      {picked?.closedOnline ? <p className="text-sm text-amber-300">This time is closed to online booking. You can still move the booking here.</p> : null}
      <ErrorNote error={action.error} />
      <Button
        variant="primary"
        className="w-full"
        disabled={!picked || action.busy}
        onClick={() =>
          void action.run(async () => {
            try {
              await api(`/admin/bookings/${booking.id}/move`, { body: { date, startTime: time } });
            } catch (err) {
              // Someone may have just taken it: show what is free now.
              setTime(null);
              options.reload();
              throw err;
            }
            onMoved(date);
          })
        }
      >
        {action.busy ? "Moving…" : time ? `Move booking to ${date}, ${time}` : "Choose a new time"}
      </Button>
    </>
  );
}

function BookingDialog({ booking, today, day, onClose, onMoved, onChanged }: { booking: BookingRow; today: string; day: string; onClose: () => void; onMoved: (date: string) => void; onChanged: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const [venueFault, setVenueFault] = useState(false);
  const [override, setOverride] = useState(false);
  const [amount, setAmount] = useState(centsToInput(0));
  const [returnMinutes, setReturnMinutes] = useState(false);
  const [reason, setReason] = useState("");
  const quote = useApiData<{ quote: CancelQuote }>(`/admin/bookings/${booking.id}/cancel-quote?venueFault=${venueFault}`);
  const policy = quote.data?.quote;
  const overrideCents = parseDollars(amount);
  const paidCents = policy?.paidCents ?? booking.payment?.amountCents ?? booking.totalCents ?? 0;
  // D106: one simulator of a group is changed through the group's lead booking.
  const cancellable = (booking.status === "confirmed" || booking.status === "arrived") && !booking.groupLeadRef;
  const refundCents = (override ? overrideCents : policy?.refundCents) ?? 0;

  return (
    <Modal title={`Booking ${booking.ref}`} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="space-y-1">
          <Row label="What" value={`${booking.resourceType} · ${booking.resource}`} />
          {booking.partySize && booking.partySize > 1 ? <Row label="Group" value={`${booking.partySize} people, a simulator each; moving or cancelling this does it for all of them`} /> : null}
          {booking.simSetup ? <Row label="Setup" value={setupText(booking.simSetup)} /> : null}
          <Row label="When" value={`${booking.venueDate}, ${booking.venueStartTime}–${booking.venueEndTime}`} />
          <Row label="Customer" value={booking.customer.name} />
          {booking.customer.email ? <Row label="Email" value={booking.customer.email} /> : null}
          {booking.customer.phone ? <Row label="Phone" value={booking.customer.phone} /> : null}
          {booking.memberNo ? <Row label="Member" value={booking.memberNo} /> : null}
          <Row label="Status" value={booking.status.replace("_", " ")} />
          {booking.freeMinutesUsed > 0 ? <Row label="Free play used" value={`${booking.freeMinutesUsed} min`} /> : null}
          <Row label="Paid" value={`${formatCents(paidCents)}${booking.payment ? ` (${booking.payment.method})` : ""}`} strong />
          {booking.refundCents ? <Row label="Refunded" value={formatCents(booking.refundCents)} /> : null}
        </div>

        {booking.status === "confirmed" && !booking.groupLeadRef ? <MoveBooking booking={booking} today={today} day={day} onMoved={onMoved} /> : null}

        {!cancellable ? (
          <p className="rounded-lg bg-ink-850 px-3 py-2 text-sm text-ink-400">
            {booking.groupLeadRef
              ? `This simulator is part of group booking ${booking.groupLeadRef}. Open that booking to move or cancel the group.`
              : booking.status === "cancelled"
                ? "This booking is already cancelled."
                : "Only confirmed bookings can be cancelled here."}
          </p>
        ) : (
          <div className="space-y-3 border-t border-ink-800 pt-4">
            <h3 className="font-semibold">Cancel this booking</h3>
            <ErrorNote error={quote.error} />
            <p className="text-sm text-ink-400" data-testid="policy-refund">
              {policy?.allowed
                ? `The policy refund right now is ${formatCents(policy.refundCents ?? 0)} of ${formatCents(paidCents)} (${policy.rule}, ${Math.floor(policy.hoursBefore)} h before the start).`
                : `Less than 24 hours before the start: no refund applies unless it's the venue's fault or you set an amount.`}
            </p>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={venueFault}
                onChange={(e) => {
                  setVenueFault(e.target.checked);
                  if (e.target.checked) setOverride(false);
                }}
              />
              Our fault (full refund and free minutes back, whenever it is)
            </label>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={override}
                onChange={(e) => {
                  setOverride(e.target.checked);
                  if (e.target.checked) setVenueFault(false);
                }}
              />
              Set the refund myself
            </label>

            {override ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Refund amount" hint={`At most ${formatCents(paidCents)}`}>
                  <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </Field>
                <label className="flex items-center gap-2 self-end pb-3 text-sm">
                  <input type="checkbox" checked={returnMinutes} onChange={(e) => setReturnMinutes(e.target.checked)} />
                  Give the free minutes back
                </label>
              </div>
            ) : null}

            <Field label="Reason" hint="Saved in the audit log and emailed to the customer.">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Table out of order" />
            </Field>

            <ErrorNote error={action.error} />
            <Button
              variant="danger"
              className="w-full"
              disabled={action.busy || reason.trim().length < 3 || (override && (overrideCents === null || overrideCents > paidCents))}
              onClick={() =>
                void action.run(async () => {
                  await api(`/admin/bookings/${booking.id}/cancel`, {
                    body: {
                      reason: reason.trim(),
                      venueFault,
                      ...(override ? { overrideRefundCents: overrideCents, returnMinutes } : { expectedRefundCents: policy?.refundCents ?? 0 }),
                    },
                  });
                  onChanged();
                })
              }
            >
              {action.busy ? "Cancelling…" : `Cancel booking and refund ${formatCents(refundCents)}`}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
