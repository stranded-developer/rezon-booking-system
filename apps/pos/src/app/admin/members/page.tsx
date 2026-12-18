"use client";

import { useState } from "react";
import { MemberCard } from "@/components/admin/member-card";
import { Badge, Card, PageHeader, Table, Td, useAction, useApiData } from "@/components/admin/kit";
import { usePos } from "@/components/pos-provider";
import { Button, ErrorNote, Field, Input, Modal } from "@/components/ui";
import { percent } from "@/lib/format";
import type { MemberSummary } from "@/lib/types";

interface MemberRow {
  id: string;
  memberNo: string;
  status: string;
  currentPeriodEnd: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  tierName: string;
  balanceMinutes: number;
}

interface LedgerEntry {
  id: string;
  delta_minutes: number;
  kind: string;
  reason: string | null;
  created_at: string;
  actor: string | null;
}

const STATUS_TONE: Record<string, "green" | "red" | "amber" | "grey" | "blue"> = {
  active: "green",
  cancelling: "amber",
  past_due: "red",
  ended: "grey",
  pending: "blue",
};

export default function MembersPage() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const { data, error, reload } = useApiData<{ members: MemberRow[] }>(`/admin/members${search ? `?q=${encodeURIComponent(search)}` : ""}`);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <>
      <PageHeader
        title="Members"
        description="Look up members, adjust free-play balances and reissue cards. Memberships sold online or at the till appear here; you can also add complimentary ones, or someone with free hours and no membership."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            Add complimentary member
          </Button>
        }
      />
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(query.trim());
        }}
      >
        <Input className="flex-1" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email or phone" />
        <Button type="submit">Search</Button>
      </form>
      <ErrorNote error={error} />
      <Card>
        <Table head={["Member", "Name", "Contact", "Tier", "Status", "Balance"]} empty={data !== null && data.members.length === 0}>
          {(data?.members ?? []).map((m) => (
            <tr key={m.id} className="cursor-pointer hover:bg-ink-850" onClick={() => setOpen(m.id)}>
              <Td className="tnum">{m.memberNo}</Td>
              <Td className="font-medium">{m.name}</Td>
              <Td className="text-ink-400">{m.email ?? m.phone}</Td>
              <Td>{m.tierName}</Td>
              <Td>
                <Badge tone={STATUS_TONE[m.status] ?? "grey"}>{m.status.replace("_", " ")}</Badge>
              </Td>
              <Td className="tnum">{m.balanceMinutes} min</Td>
            </tr>
          ))}
        </Table>
      </Card>
      {creating ? (
        <CreateMemberDialog
          onClose={() => setCreating(false)}
          onCreated={() => {
            reload();
          }}
        />
      ) : null}
      {open ? <MemberDialog memberId={open} onClose={() => setOpen(null)} onChanged={reload} /> : null}
    </>
  );
}

function CreateMemberDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { api, config } = usePos();
  const action = useAction();
  const [form, setForm] = useState({ name: "", email: "", phone: "", tierId: "", validUntil: "", hours: "", reason: "" });
  const [created, setCreated] = useState<{ member: MemberSummary; card: { qr: string } } | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const hoursOnly = form.tierId !== "" && form.tierId === config?.hoursOnlyTierId;
  // Quarter hours, so 1.5 is fine; empty gives none.
  const minutes = form.hours.trim() === "" ? 0 : /^\d+(\.\d+)?$/.test(form.hours.trim()) ? Number(form.hours.trim()) * 60 : NaN;
  const minutesOk = Number.isInteger(minutes / 15) && minutes <= 6000;

  if (created) {
    return (
      <Modal title="Member created" onClose={onClose}>
        <MemberCard qr={created.card.qr} name={created.member.name} memberNo={created.member.memberNo} />
      </Modal>
    );
  }

  return (
    <Modal title="Add complimentary member" onClose={onClose}>
      <div className="space-y-4">
        <Field label="Name">
          <Input value={form.name} onChange={set("name")} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Email">
            <Input type="email" value={form.email} onChange={set("email")} />
          </Field>
          <Field label="Phone">
            <Input value={form.phone} onChange={set("phone")} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tier">
            <select value={form.tierId} onChange={set("tierId")} className="h-11 rounded-lg bg-ink-900 px-3 ring-1 ring-ink-700">
              <option value="">Choose…</option>
              {config?.hoursOnlyTierId ? <option value={config.hoursOnlyTierId}>No membership (hours only)</option> : null}
              {config?.tiers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {percent(t.discount_bp)} off
                </option>
              ))}
            </select>
          </Field>
          <Field label="Valid until (optional)">
            <Input type="date" value={form.validUntil} onChange={set("validUntil")} />
          </Field>
        </div>
        <Field
          label="Hours to give (optional)"
          hint={!minutesOk ? "Use quarter hours, like 1.5, up to 100." : "Free time on simulators or billiards. 1.5 is an hour and a half."}
        >
          <Input inputMode="decimal" value={form.hours} onChange={set("hours")} placeholder="2" />
        </Field>
        {hoursOnly ? <p className="text-sm text-ink-400">No discount and no monthly free time: they pay the normal price once the hours are used. They can still buy a membership later and keep the hours.</p> : null}
        <Field label="Reason">
          <Input value={form.reason} onChange={set("reason")} placeholder="e.g. staff perk, sponsor" />
        </Field>
        <ErrorNote error={action.error} />
        <Button
          variant="primary"
          className="w-full"
          disabled={action.busy || !form.name.trim() || !form.tierId || !minutesOk || (!form.email.trim() && !form.phone.trim()) || form.reason.trim().length < 3}
          onClick={async () => {
            const r = await action.run(() =>
              api<{ member: MemberSummary; card: { qr: string } }>("/admin/members", {
                body: {
                  name: form.name.trim(),
                  ...(form.email.trim() ? { email: form.email.trim() } : {}),
                  ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
                  tierId: form.tierId,
                  ...(minutes > 0 ? { minutes } : {}),
                  ...(form.validUntil ? { validUntil: new Date(`${form.validUntil}T23:59:59+10:00`).toISOString() } : {}),
                  reason: form.reason.trim(),
                },
              }),
            );
            if (r) {
              setCreated(r);
              onCreated();
            }
          }}
        >
          Create member
        </Button>
      </div>
    </Modal>
  );
}

function MemberDialog({ memberId, onClose, onChanged }: { memberId: string; onClose: () => void; onChanged: () => void }) {
  const { api, config } = usePos();
  const tz = config?.timeZone ?? "Australia/Sydney";
  const { data, error, reload } = useApiData<{
    member: MemberSummary & { billing: string; currentPeriodEnd: string | null; termEndsAt: string | null; pendingTierId: string | null };
    ledger: LedgerEntry[];
  }>(`/admin/members/${memberId}`);
  const balance = useAction();
  const card = useAction();
  const [minutes, setMinutes] = useState("");
  const [reason, setReason] = useState("");
  const [newCard, setNewCard] = useState<string | null>(null);
  const delta = /^-?\d+$/.test(minutes.trim()) ? Number(minutes.trim()) : null;
  const when = (iso: string) => new Intl.DateTimeFormat("en-AU", { timeZone: tz, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

  if (!data) {
    return (
      <Modal title="Member" onClose={onClose}>
        <ErrorNote error={error} />
        {!error ? <p className="text-ink-400">Loading…</p> : null}
      </Modal>
    );
  }
  const m = data.member;

  return (
    <Modal title={`${m.name} · ${m.memberNo}`} onClose={onClose} wide>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-4">
          <div className="rounded-xl bg-ink-850 p-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge tone={STATUS_TONE[m.status] ?? "grey"}>{m.status.replace("_", " ")}</Badge>
              <Badge tone="blue">
                {m.hoursOnly ? "No membership (hours only)" : `${m.tierName} · ${percent(m.discountBp)} off`}
              </Badge>
              {m.hoursOnly ? null : (<Badge tone="grey">
                {m.billing === "stripe" ? (m.termEndsAt ? "12-month plan" : "Monthly, until cancelled") : m.billing === "counter" ? "Paid at the counter" : "Complimentary"}
              </Badge>)}
            </div>
            <div className="mt-3 text-ink-200">{m.email ?? m.phone}</div>
            {m.currentPeriodEnd ? <div className="text-ink-400">Valid until {when(m.currentPeriodEnd)}</div> : null}
            {m.termEndsAt && m.status !== "ended" ? (
              <div className="text-ink-400" data-testid="member-term">
                12-month plan, paid monthly · last payment covers until {when(m.termEndsAt)}
              </div>
            ) : null}
            <div className="tnum mt-3 text-3xl font-bold" data-testid="member-balance">
              {m.balanceMinutes} min
            </div>
            <div className="text-xs uppercase tracking-wide text-ink-400">Free-play balance</div>
          </div>

          <div className="space-y-3 rounded-xl bg-ink-850 p-4">
            <h3 className="font-semibold">Adjust balance</h3>
            <div className="grid grid-cols-[7rem_1fr] gap-2">
              <Field label="Minutes (+/−)">
                <Input inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="30 or -15" />
              </Field>
              <Field label="Reason">
                <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. goodwill" />
              </Field>
            </div>
            <ErrorNote error={balance.error} />
            <Button
              className="w-full"
              disabled={balance.busy || !delta || reason.trim().length < 3}
              onClick={async () => {
                const ok = await balance.run(() => api(`/admin/members/${memberId}/balance`, { body: { deltaMinutes: delta, reason: reason.trim() } }));
                if (ok) {
                  setMinutes("");
                  setReason("");
                  reload();
                  onChanged();
                }
              }}
            >
              {delta && delta < 0 ? `Remove ${-delta} min` : delta ? `Add ${delta} min` : "Adjust"}
            </Button>
          </div>

          {m.status !== "ended" ? (
            <BillingSection
              memberId={memberId}
              billing={m.billing}
              fixedTerm={m.termEndsAt !== null}
              status={m.status}
              tierName={m.tierName}
              hoursOnly={m.hoursOnly}
              pendingTierId={m.pendingTierId}
              periodEnd={m.currentPeriodEnd ? when(m.currentPeriodEnd) : null}
              onChanged={() => {
                reload();
                onChanged();
              }}
            />
          ) : null}

          <div className="space-y-3 rounded-xl bg-ink-850 p-4">
            <h3 className="font-semibold">Member card</h3>
            {newCard ? (
              <MemberCard qr={newCard} name={m.name} memberNo={m.memberNo} />
            ) : (
              <>
                <p className="text-sm text-ink-400">Reissuing makes the old card stop working immediately.</p>
                <ErrorNote error={card.error} />
                <Button
                  disabled={card.busy}
                  onClick={async () => {
                    const r = await card.run(() => api<{ card: { qr: string } }>(`/admin/members/${memberId}/card`, { body: { reason: "Reissued in back office" } }));
                    if (r) setNewCard(r.card.qr);
                  }}
                >
                  Reissue card
                </Button>
              </>
            )}
          </div>
        </div>

        <div>
          <h3 className="mb-2 font-semibold">Balance history</h3>
          <ul className="divide-y divide-ink-800 text-sm">
            {data.ledger.length === 0 ? <li className="py-3 text-ink-400">No entries yet.</li> : null}
            {data.ledger.map((l) => (
              <li key={l.id} className="flex items-start justify-between gap-3 py-2.5">
                <div>
                  <div className="capitalize">{l.kind}</div>
                  <div className="text-xs text-ink-400">
                    {when(l.created_at)}
                    {l.actor ? ` · ${l.actor}` : ""}
                    {l.reason ? ` · ${l.reason}` : ""}
                  </div>
                </div>
                <span className={`tnum font-semibold ${l.delta_minutes > 0 ? "text-emerald-300" : "text-red-300"}`}>
                  {l.delta_minutes > 0 ? "+" : ""}
                  {l.delta_minutes} min
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  );
}

function BillingSection({
  memberId,
  billing,
  fixedTerm,
  status,
  tierName,
  hoursOnly,
  pendingTierId,
  periodEnd,
  onChanged,
}: {
  memberId: string;
  billing: string;
  fixedTerm: boolean;
  status: string;
  tierName: string;
  hoursOnly: boolean;
  pendingTierId: string | null;
  periodEnd: string | null;
  onChanged: () => void;
}) {
  const { api, config } = usePos();
  const action = useAction();
  const [tierId, setTierId] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const tiers = config?.tiers ?? [];
  const pendingName = tiers.find((t) => t.id === pendingTierId)?.name;
  const paid = billing === "stripe";

  return (
    <div className="space-y-3 rounded-xl bg-ink-850 p-4">
      <h3 className="font-semibold">Membership</h3>
      <p className="text-sm text-ink-400">
        {hoursOnly
          ? "No membership: just the free hours on their account. Pick a tier below to give them a complimentary membership, or sell them one at the till."
          : paid
          ? fixedTerm
            ? `12-month plan, billed monthly through Stripe — the payments stop by themselves after the 12th${periodEnd ? ` · next payment ${periodEnd}` : ""}.`
            : `Monthly through Stripe with no end date — renews every month until it's cancelled${periodEnd ? ` · next renewal ${periodEnd}` : ""}.`
          : billing === "counter"
            ? `Paid at the counter — runs${periodEnd ? ` until ${periodEnd}` : " to its end date"} and doesn't renew. Sell more months at the till to extend it.`
            : "Complimentary — no billing."}
        {pendingName ? ` Moves to ${pendingName} at renewal.` : ""}
      </p>
      <div className="flex gap-2">
        <select aria-label="New tier" value={tierId} onChange={(e) => setTierId(e.target.value)} className="h-11 flex-1 rounded-lg bg-ink-900 px-3 ring-1 ring-ink-700">
          <option value="">Change tier from {tierName}…</option>
          {!paid && !hoursOnly && config?.hoursOnlyTierId ? <option value={config.hoursOnlyTierId}>No membership (hours only)</option> : null}
          {tiers
            .filter((t) => (paid ? t.sellable : true))
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </select>
        <Button
          disabled={action.busy || !tierId}
          onClick={async () => {
            const r = await action.run(() => api<{ mode: string }>(`/admin/members/${memberId}/tier`, { body: { tierId } }));
            if (r) {
              setNotice(r.mode === "next_renewal" ? "Tier changes at the next renewal; the new price is charged then." : r.mode === "immediate" ? "Tier changed." : "Pending tier change removed.");
              setTierId("");
              onChanged();
            }
          }}
        >
          Change
        </Button>
      </div>
      {paid ? (
        status === "cancelling" ? (
          <Button
            disabled={action.busy}
            onClick={async () => {
              if (await action.run(() => api(`/admin/members/${memberId}/resume`, { body: {} }))) {
                setNotice("Cancellation withdrawn. The membership will keep renewing.");
                onChanged();
              }
            }}
          >
            Keep membership (undo cancel)
          </Button>
        ) : (
          <Button
            variant="danger"
            disabled={action.busy}
            onClick={async () => {
              if (await action.run(() => api(`/admin/members/${memberId}/cancel`, { body: {} }))) {
                setNotice("Cancelled at the end of the paid month. Benefits continue until then.");
                onChanged();
              }
            }}
          >
            Cancel at end of paid month
          </Button>
        )
      ) : null}
      {notice ? <p className="text-sm text-emerald-300">{notice}</p> : null}
      <ErrorNote error={action.error} />
    </div>
  );
}
