"use client";

import { useState } from "react";
import { Badge, Card, PageHeader, Table, Td, parsePercent, useAction, useApiData } from "@/components/admin/kit";
import { usePos } from "@/components/pos-provider";
import { Button, ErrorNote, Field, Input, Modal } from "@/components/ui";
import { downloadCsv } from "@/lib/csv";
import { money, parseDollars, percent } from "@/lib/format";

interface Code {
  id: string;
  code: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  max_uses: number;
  uses_count: number;
  valid_until: string | null;
  active: boolean;
  usable: boolean;
  kind: "referral" | "gift_card";
  gift_minutes: number | null;
  activated_at: string | null;
  gift_order_id: string | null;
  /** Not on a code that was only just made. */
  gift_order?: string | null;
  creator: string | null;
  created_at: string;
}

type Show = "all" | "referral" | "gift_card";
const MAX_BATCH = 1000;
/** Enough to look through on screen; the CSV always has all of them. */
const ROWS = 200;

const worth = (c: Pick<Code, "kind" | "gift_minutes" | "discount_type" | "discount_value">) =>
  c.kind === "gift_card" ? `${c.gift_minutes} min gift card` : c.discount_type === "percent" ? `${percent(c.discount_value)} off` : `${money(c.discount_value)} off`;

function statusOf(c: Code): { label: string; tone: "green" | "grey" | "amber" | "red" | "blue" } {
  if (c.usable) return { label: "Usable", tone: "green" };
  if (!c.active) return { label: "Off", tone: "grey" };
  if (c.uses_count >= c.max_uses) return { label: c.kind === "gift_card" ? "Used" : "Used up", tone: "amber" };
  if (c.kind === "gift_card" && !c.activated_at) return { label: "Blank", tone: "blue" };
  return { label: "Expired", tone: "red" };
}

/** For the printer: the code to print, and the text to put in the barcode or QR so a scanner at the till reads it. */
function exportCodes(codes: Code[], name: string) {
  downloadCsv(
    `${name}-${new Date().toISOString().slice(0, 10)}.csv`,
    ["Code", "Worth", "Barcode / QR text", "Uses", "Used", "Status", "Expires", "Gift card order"],
    codes.map((c) => [c.code, worth(c), `rg:r:${c.code}`, c.max_uses, c.uses_count, statusOf(c).label, c.valid_until?.slice(0, 10) ?? null, c.gift_order ?? null]),
  );
}

export default function ReferralsPage() {
  const { config } = usePos();
  const tz = config?.timeZone ?? "Australia/Sydney";
  const { data, error, reload } = useApiData<{ codes: Code[] }>("/admin/referral-codes?include=all");
  const [creating, setCreating] = useState<"referral" | "gift_card" | null>(null);
  const [editing, setEditing] = useState<Code | null>(null);
  const [show, setShow] = useState<Show>("all");
  const [search, setSearch] = useState("");
  const date = (iso: string) => new Intl.DateTimeFormat("en-AU", { timeZone: tz, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
  const find = search.trim().replace(/^rg:r:/i, "").toUpperCase();
  const shown = (data?.codes ?? []).filter((c) => (show === "all" || c.kind === show) && (!find || c.code.toUpperCase().includes(find)));

  return (
    <>
      <PageHeader
        title="Referral codes"
        description="Discount codes customers enter online or at the counter, and the single-use codes printed on gift cards. A membership and a discount code can't be used together."
        actions={
          <>
            <Button onClick={() => setCreating("gift_card")}>Generate gift cards</Button>
            <Button variant="primary" onClick={() => setCreating("referral")}>
              Generate codes
            </Button>
          </>
        }
      />
      <ErrorNote error={error} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(
          [
            ["all", "All"],
            ["referral", "Discount codes"],
            ["gift_card", "Gift cards"],
          ] as const
        ).map(([id, label]) => (
          <Button key={id} size="sm" variant={show === id ? "primary" : "secondary"} aria-pressed={show === id} onClick={() => setShow(id)}>
            {label}
          </Button>
        ))}
        <Input aria-label="Find a code" placeholder="Find or scan a code" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9! text-sm" />
        <Button size="sm" className="ml-auto" disabled={shown.length === 0} onClick={() => exportCodes(shown, show === "gift_card" ? "gift-cards" : "codes")}>
          Export {shown.length} to CSV
        </Button>
      </div>
      <Card>
        <Table head={["Code", "Worth", "Used", "Expires", "Status", "Created by", ""]} empty={data !== null && shown.length === 0}>
          {shown.slice(0, ROWS).map((c) => {
            const status = statusOf(c);
            return (
              <tr key={c.id}>
                <Td className="font-mono text-base font-semibold tracking-widest">{c.code}</Td>
                <Td>{worth(c)}</Td>
                <Td className="tnum">
                  {c.uses_count} / {c.max_uses}
                </Td>
                <Td>{c.valid_until ? date(c.valid_until) : "Never"}</Td>
                <Td>
                  <Badge tone={status.tone}>{status.label}</Badge>
                  {c.gift_order ? <span className="ml-2 text-xs text-ink-400">order {c.gift_order}</span> : null}
                </Td>
                <Td className="text-ink-400">{c.creator ?? "—"}</Td>
                <Td>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>
                    Edit
                  </Button>
                </Td>
              </tr>
            );
          })}
        </Table>
        {shown.length > ROWS ? <p className="mt-3 text-sm text-ink-400">Showing the newest {ROWS} of {shown.length}. Search for a code, or export them all.</p> : null}
      </Card>
      {creating === "referral" ? <GenerateDialog onClose={() => setCreating(null)} onCreated={reload} /> : null}
      {creating === "gift_card" ? <GenerateGiftCardsDialog onClose={() => setCreating(null)} onCreated={reload} /> : null}
      {editing ? (
        <EditDialog
          code={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

function CreatedCodes({ codes, name, onClose }: { codes: Code[]; name: string; onClose: () => void }) {
  return (
    <Modal title={`${codes.length} code${codes.length === 1 ? "" : "s"} created`} onClose={onClose}>
      <div className="space-y-4">
        <div className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto" data-testid="created-codes">
          {codes.map((c) => (
            <div key={c.id} className="rounded-lg bg-ink-850 py-3 text-center font-mono text-lg font-bold tracking-widest">
              {c.code}
            </div>
          ))}
        </div>
        <Button variant="primary" className="w-full" onClick={() => exportCodes(codes, name)}>
          Download CSV
        </Button>
        <p className="text-xs text-ink-400">Every code is different and has been checked against all the codes you already have.</p>
      </div>
    </Modal>
  );
}

/** Codes to print on gift cards (D121). They do nothing until they are scanned into a paid order. */
function GenerateGiftCardsDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const products = useApiData<{ products: { id: string; name: string; minutes: number }[] }>("/admin/gift-cards");
  const [productId, setProductId] = useState<string | null>(null);
  const [count, setCount] = useState("100");
  const [ownCode, setOwnCode] = useState("");
  const [created, setCreated] = useState<Code[] | null>(null);
  // D134: a code of your own makes exactly one card.
  const custom = ownCode.trim().toUpperCase();
  const customOk = /^[A-Z0-9][A-Z0-9-]{2,18}[A-Z0-9]$/.test(custom);
  const n = custom ? 1 : /^\d+$/.test(count) ? Number(count) : 0;

  if (created) return <CreatedCodes codes={created} name="gift-cards" onClose={onClose} />;
  return (
    <Modal title="Generate gift cards" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-ink-400">Print one code on each card. A card is blank until you scan it into a paid order, so a lost or stolen card is worth nothing.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {(products.data?.products ?? []).map((p) => (
            <Button key={p.id} variant={productId === p.id ? "primary" : "secondary"} aria-pressed={productId === p.id} onClick={() => setProductId(p.id)}>
              {p.minutes} minutes
            </Button>
          ))}
        </div>
        <Field label="Your own code (optional)" hint="For one special card, e.g. XMAS2026: 4 to 20 letters, numbers or dashes. Leave empty for random codes.">
          <Input value={ownCode} maxLength={20} placeholder="e.g. XMAS2026" onChange={(e) => setOwnCode(e.target.value.toUpperCase())} />
        </Field>
        {custom ? null : (
          <Field label="How many cards" hint={`Up to ${MAX_BATCH} at a time. Each works once.`}>
            <Input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
          </Field>
        )}
        <ErrorNote error={action.error ?? products.error ?? (custom && !customOk ? "Use 4 to 20 letters, numbers or dashes" : null)} />
        <Button
          variant="primary"
          className="w-full"
          disabled={action.busy || !productId || n < 1 || n > MAX_BATCH || (custom !== "" && !customOk)}
          onClick={() =>
            void action.run(async () => {
              setCreated((await api<{ codes: Code[] }>("/admin/referral-codes/gift-cards", { body: { productId, count: n, ...(custom ? { code: custom } : {}) } })).codes);
              onCreated();
            })
          }
        >
          {custom ? `Make gift card ${custom}` : `Generate ${n > 0 ? n : ""} gift card${n === 1 ? "" : "s"}`}
        </Button>
      </div>
    </Modal>
  );
}

function GenerateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const [type, setType] = useState<"percent" | "fixed">("percent");
  const [value, setValue] = useState("10");
  const [maxUses, setMaxUses] = useState("10");
  const [expires, setExpires] = useState("");
  const [count, setCount] = useState("1");
  const [created, setCreated] = useState<Code[] | null>(null);

  const discount = type === "percent" ? parsePercent(value) : parseDollars(value);
  const uses = /^\d+$/.test(maxUses) ? Number(maxUses) : 0;
  const n = /^\d+$/.test(count) ? Number(count) : 0;
  const valid = discount !== null && discount > 0 && (type === "fixed" || discount <= 10_000) && uses >= 1 && n >= 1 && n <= MAX_BATCH;

  if (created) return <CreatedCodes codes={created} name="codes" onClose={onClose} />;

  return (
    <Modal title="Generate referral codes" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {(["percent", "fixed"] as const).map((t) => (
            <Button key={t} variant={type === t ? "primary" : "secondary"} onClick={() => setType(t)}>
              {t === "percent" ? "Percentage off" : "Dollar amount off"}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label={type === "percent" ? "Percent off" : "Dollars off"}>
            <Input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          <Field label="Max uses (each)">
            <Input inputMode="numeric" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
          </Field>
          <Field label="How many codes" hint={`Up to ${MAX_BATCH}`}>
            <Input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
          </Field>
        </div>
        <Field label="Expires (optional)" hint="Codes stop working at the end of this day, Sydney time.">
          <Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
        </Field>
        <ErrorNote error={action.error} />
        <Button
          variant="primary"
          className="w-full"
          disabled={!valid || action.busy}
          onClick={async () => {
            const r = await action.run(() =>
              api<{ codes: Code[] }>("/admin/referral-codes", {
                body: {
                  type,
                  value: discount,
                  maxUses: uses,
                  count: n,
                  ...(expires ? { validUntil: new Date(`${expires}T23:59:59+10:00`).toISOString() } : {}),
                },
              }),
            );
            if (r) {
              setCreated(r.codes);
              onCreated();
            }
          }}
        >
          Generate {n > 1 ? `${n} codes` : "code"}
        </Button>
      </div>
    </Modal>
  );
}

function EditDialog({ code, onClose, onSaved }: { code: Code; onClose: () => void; onSaved: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const [maxUses, setMaxUses] = useState(String(code.max_uses));
  const [reason, setReason] = useState("");

  const save = (body: Record<string, unknown>) =>
    action.run(async () => {
      await api(`/admin/referral-codes/${code.id}`, { method: "PATCH", body: { ...body, ...(reason.trim() ? { reason: reason.trim() } : {}) } });
      onSaved();
    });

  return (
    <Modal title={`Code ${code.code}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-ink-400">
          {code.kind === "gift_card"
            ? `${code.gift_minutes} minute gift card. ${code.uses_count > 0 ? "It has been used." : code.activated_at ? (code.gift_order_id ? "Posted and not used yet." : "Switched on by hand, not used yet.") : "Blank: it works once it's packed into an order, or switched on here with a reason (logged). Turn on / Turn off only blocks or unblocks it."}`
            : `Used ${code.uses_count} of ${code.max_uses} times.`}
        </p>
        {code.kind === "referral" ? (
          <Field label="Max uses">
            <Input inputMode="numeric" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
          </Field>
        ) : null}
        <Field label="Reason (optional)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <ErrorNote error={action.error} />
        <div className="flex flex-wrap gap-2">
          {code.kind === "referral" ? (
            <>
              <Button variant="primary" disabled={action.busy || !/^\d+$/.test(maxUses)} onClick={() => void save({ maxUses: Number(maxUses) })}>
                Save limit
              </Button>
              <Button disabled={action.busy} onClick={() => void save({ validUntil: null })}>
                Remove expiry
              </Button>
            </>
          ) : null}
          {code.kind === "gift_card" && code.active && !code.activated_at && code.uses_count === 0 ? (
            <Button
              variant="primary"
              disabled={action.busy || reason.trim().length < 3}
              title="Write a reason first"
              onClick={() =>
                void action.run(async () => {
                  await api("/admin/gift-cards/switch-on", { body: { code: code.code, reason: reason.trim() } });
                  onSaved();
                })
              }
            >
              Switch on
            </Button>
          ) : null}
          <Button variant={code.active ? "danger" : "secondary"} disabled={action.busy} onClick={() => void save({ active: !code.active })}>
            {code.active ? "Turn off" : "Turn on"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
