"use client";

import { useState } from "react";
import { Badge, Card, PageHeader, Table, Td, useAction, useApiData } from "@/components/admin/kit";
import { usePos } from "@/components/pos-provider";
import { Button, ErrorNote, Field, Input, Modal } from "@/components/ui";
import { downloadCsv } from "@/lib/csv";
import { centsToInput, money, parseDollars } from "@/lib/format";

/** Tournaments and events, who has signed up or asked to hear more, and the winners (D68, D127, D128). */

interface Tournament {
  id: string;
  name: string;
  slug: string;
  kind: "tournament" | "event";
  label: string | null;
  tagline: string | null;
  blurb: string | null;
  location: string;
  race_format: string | null;
  about: string | null;
  format_detail: string | null;
  rules: string | null;
  image_url: string | null;
  featured: boolean;
  sign_up: "open" | "interest";
  /** Null = to be announced, for both. */
  starts_at: string | null;
  entry_fee_cents: number | null;
  spots: number;
  published: boolean;
  entries: number;
  spots_left: number;
  interested: number;
  winners: number;
}

interface Winner {
  id: string;
  place: number;
  first_name: string;
  prize: string | null;
  photo_url: string | null;
}

interface Entry {
  id: string;
  ref: string;
  status: string;
  free_entry: boolean;
  total_cents: number | null;
  created_at: string;
  customers: { name: string; email: string | null; phone: string | null };
}

const TZ = "Australia/Sydney";
/** An instant → what the clock says in the venue's own timezone. */
const venueWhen = (iso: string) =>
  new Intl.DateTimeFormat("en-AU", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true })
    .format(new Date(iso))
    .replace(/,/g, "");

/** An instant → the value a `datetime-local` input wants, read in venue time. */
function toLocalInput(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(new Date(iso))
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`;
}

/**
 * A `datetime-local` value is venue wall-clock time, so it is turned into an instant using the
 * venue's own offset for that date — never the browser's. A manager on holiday overseas must not
 * be able to move a tournament by an accident of where they are sitting.
 */
function fromLocalInput(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  const asUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
  // Two probes are enough to land on the right side of a daylight-saving change.
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(new Date(guess))
      .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
    const shown = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute));
    guess += asUtc - shown;
  }
  return new Date(guess).toISOString();
}

export default function TournamentsPage() {
  const tournaments = useApiData<{ tournaments: Tournament[] }>("/admin/tournaments");
  const [dialog, setDialog] = useState<{ kind: "edit" | "people" | "winners" | "counter"; t: Tournament } | { kind: "add" } | null>(null);
  const { api } = usePos();
  const action = useAction();
  const rows = tournaments.data?.tournaments ?? [];
  const close = () => setDialog(null);
  const saved = () => {
    setDialog(null);
    tournaments.reload();
  };

  return (
    <>
      <PageHeader
        title="Events & tournaments"
        description="Everything on the website's Events / Tournaments page. Nothing shows there until it is published. Once it has started it moves off the page, and its winners appear on the winners list."
        actions={<Button onClick={() => setDialog({ kind: "add" })}>Add event or tournament</Button>}
      />
      <ErrorNote error={tournaments.error ?? action.error} />

      <Card>
        <Table head={["Name", "When", "Entry", "People", "", ""]} empty={tournaments.data !== null && rows.length === 0}>
          {rows.map((t) => (
            <tr key={t.id}>
              <Td className="font-medium">
                {t.name}
                <div className="text-xs font-normal text-ink-400">
                  {t.kind === "event" ? "Event" : "Tournament"}
                  {t.featured ? " · featured" : ""}
                </div>
              </Td>
              <Td>{t.starts_at ? venueWhen(t.starts_at) : <span className="text-ink-400">To be announced</span>}</Td>
              <Td className="tnum">{t.entry_fee_cents === null ? <span className="text-ink-400">To be announced</span> : t.entry_fee_cents === 0 ? "Free" : money(t.entry_fee_cents)}</Td>
              <Td className="tnum">
                {t.sign_up === "open" ? (
                  <>
                    {t.entries} of {t.spots} {t.spots_left === 0 ? <Badge tone="amber">Full</Badge> : null}
                  </>
                ) : (
                  `${t.interested} interested`
                )}
              </Td>
              <Td>{t.published ? <Badge tone="green">Published</Badge> : <Badge tone="grey">Draft</Badge>}</Td>
              <Td>
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "people", t })}>
                    Who&apos;s in
                  </Button>
                  {t.sign_up === "open" ? (
                    <Button size="sm" variant="ghost" disabled={t.spots_left === 0} onClick={() => setDialog({ kind: "counter", t })}>
                      Add someone
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "winners", t })}>
                    Winners{t.winners > 0 ? ` (${t.winners})` : ""}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "edit", t })}>
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={action.busy}
                    onClick={() => void action.run(async () => (await api(`/admin/tournaments/${t.id}`, { method: "PATCH", body: { published: !t.published } }), tournaments.reload()))}
                  >
                    {t.published ? "Unpublish" : "Publish"}
                  </Button>
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      </Card>

      {dialog?.kind === "add" ? <TournamentDialog onClose={close} onSaved={saved} /> : null}
      {dialog?.kind === "edit" ? <TournamentDialog tournament={dialog.t} onClose={close} onSaved={saved} onPhoto={tournaments.reload} /> : null}
      {dialog?.kind === "people" ? <EntriesDialog tournament={dialog.t} onClose={close} /> : null}
      {dialog?.kind === "winners" ? <WinnersDialog tournament={dialog.t} onClose={saved} /> : null}
      {dialog?.kind === "counter" ? <CounterEntryDialog tournament={dialog.t} onClose={close} onSaved={saved} /> : null}
    </>
  );
}

function TextArea({ value, onChange, rows = 3 }: { value: string; onChange: (v: string) => void; rows?: number }) {
  return <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={rows} className="w-full rounded-lg bg-ink-900 p-3 text-sm ring-1 ring-ink-700" />;
}

function Upload({ label, disabled, onFile }: { label: string; disabled: boolean; onFile: (file: File) => void }) {
  return (
    <label className={`inline-flex h-9 cursor-pointer items-center rounded-lg px-3 text-sm font-semibold ring-1 ring-ink-700 hover:bg-ink-800 ${disabled ? "pointer-events-none opacity-50" : ""}`}>
      {label}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </label>
  );
}
const asForm = (file: File) => {
  const form = new FormData();
  form.set("file", file);
  return form;
};

function TournamentDialog({ tournament: t, onClose, onSaved, onPhoto }: { tournament?: Tournament; onClose: () => void; onSaved: () => void; onPhoto?: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const [f, setF] = useState({
    name: t?.name ?? "",
    label: t?.label ?? "",
    tagline: t?.tagline ?? "",
    blurb: t?.blurb ?? "",
    location: t?.location ?? "Alexandria, Sydney",
    raceFormat: t?.race_format ?? "",
    about: t?.about ?? "",
    formatDetail: t?.format_detail ?? "",
    rules: t?.rules ?? "",
    when: t?.starts_at ? toLocalInput(t.starts_at) : "",
    spots: String(t?.spots ?? 16),
    fee: t && t.entry_fee_cents !== null ? centsToInput(t.entry_fee_cents) : "",
    reason: "",
  });
  const [kind, setKind] = useState(t?.kind ?? "tournament");
  const [signUp, setSignUp] = useState(t?.sign_up ?? "open");
  const [featured, setFeatured] = useState(t?.featured ?? false);
  const [image, setImage] = useState(t?.image_url ?? null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const input = (k: keyof typeof f) => (e: { target: { value: string } }) => set(k)(e.target.value);

  const feeCents = f.fee.trim() === "" ? null : parseDollars(f.fee);
  const feeTyped = f.fee.trim() === "" || feeCents !== null;
  const spots = /^\d+$/.test(f.spots) ? Number(f.spots) : null;
  const startsAt = fromLocalInput(f.when);
  const ready = signUp === "interest" || (startsAt !== null && feeCents !== null);

  return (
    <Modal wide title={t ? `Edit ${t.name}` : "Add event or tournament"} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex gap-2">
          {(["tournament", "event"] as const).map((k) => (
            <Button key={k} variant={kind === k ? "primary" : "secondary"} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === "tournament" ? "Tournament" : "Event"}
            </Button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <Input value={f.name} onChange={input("name")} placeholder="Weekly Race Night" />
          </Field>
          <Field label="Small line above the name (optional)">
            <Input value={f.label} maxLength={40} onChange={input("label")} placeholder="Race night" />
          </Field>
        </div>
        <Field label="Tagline (optional)">
          <Input value={f.tagline} maxLength={120} onChange={input("tagline")} placeholder="Take your place on the grid." />
        </Field>
        <Field label="Description (optional)" hint="A sentence or two, under the name.">
          <TextArea value={f.blurb} onChange={set("blurb")} rows={2} />
        </Field>

        <fieldset className="space-y-2 rounded-xl bg-ink-850 p-4 text-sm">
          <legend className="sr-only">Sign-ups</legend>
          <label className="flex items-start gap-2">
            <input type="radio" className="mt-1" checked={signUp === "open"} onChange={() => setSignUp("open")} />
            <span>
              Sign-ups are open
              <span className="block text-ink-400">People take a spot and pay the entry fee. Needs a date and a fee.</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" className="mt-1" checked={signUp === "interest"} onChange={() => setSignUp("interest")} />
            <span>
              Register interest only
              <span className="block text-ink-400">People leave their name and email. A date or fee left empty shows as &quot;To be announced&quot;.</span>
            </span>
          </label>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Starts" hint="Sydney time.">
            <Input type="datetime-local" value={f.when} onChange={input("when")} />
          </Field>
          <Field label="Entry fee (incl. GST)" hint="0 for free.">
            <Input inputMode="decimal" value={f.fee} onChange={input("fee")} placeholder="25.00" />
          </Field>
          <Field label="Spots" hint={t && t.entries > 0 ? `${t.entries} already signed up` : undefined}>
            <Input inputMode="numeric" value={f.spots} onChange={input("spots")} />
          </Field>
          <Field label="Venue">
            <Input value={f.location} maxLength={80} onChange={input("location")} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Race format, in a few words (optional)">
              <Input className="w-full" value={f.raceFormat} maxLength={80} onChange={input("raceFormat")} placeholder="Qualifying, then a 20-lap final" />
            </Field>
          </div>
        </div>

        <Field label={`About the ${kind} (optional)`}>
          <TextArea value={f.about} onChange={set("about")} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Race format, in full (optional)">
            <TextArea value={f.formatDetail} onChange={set("formatDetail")} />
          </Field>
          <Field label="Rules & eligibility (optional)">
            <TextArea value={f.rules} onChange={set("rules")} />
          </Field>
        </div>

        {t ? (
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="grid h-20 w-36 shrink-0 place-items-center rounded-lg bg-ink-800 bg-cover bg-center text-xs text-ink-400"
              style={image ? { backgroundImage: `url(${image})` } : undefined}
            >
              {image ? null : "No photo"}
            </div>
            <Upload
              label={image ? "Change photo" : "Upload photo"}
              disabled={action.busy}
              onFile={(file) =>
                void action.run(async () => {
                  setImage((await api<{ imageUrl: string }>(`/admin/tournaments/${t.id}/image`, { body: asForm(file) })).imageUrl);
                  onPhoto?.();
                })
              }
            />
            {image ? (
              <Button size="sm" variant="ghost" disabled={action.busy} onClick={() => void action.run(async () => (await api(`/admin/tournaments/${t.id}/image`, { method: "DELETE" }), setImage(null), onPhoto?.()))}>
                Remove photo
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-ink-400">You can add a photo after saving, from Edit.</p>
        )}

        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" className="size-4" checked={featured} onChange={(e) => setFeatured(e.target.checked)} />
          Feature it at the top of the page
        </label>
        <Field label="Reason (optional)">
          <Input value={f.reason} onChange={input("reason")} />
        </Field>

        <ErrorNote error={action.error} />
        <p className="text-sm text-ink-400">
          {!ready ? "Open sign-ups need a date and an entry fee." : t ? "Changes show on the website straight away if it is published." : "It is saved as a draft. Publish it when you're ready."}
        </p>
        <Button
          variant="primary"
          className="w-full"
          disabled={action.busy || !f.name.trim() || !f.location.trim() || !feeTyped || spots === null || spots < 1 || !ready}
          onClick={() =>
            void action.run(async () => {
              const body = {
                kind,
                name: f.name.trim(),
                label: f.label.trim(),
                tagline: f.tagline.trim(),
                blurb: f.blurb.trim(),
                location: f.location.trim(),
                raceFormat: f.raceFormat.trim(),
                about: f.about.trim(),
                formatDetail: f.formatDetail.trim(),
                rules: f.rules.trim(),
                signUp,
                featured,
                startsAt,
                spots,
                entryFeeCents: feeCents,
                ...(f.reason.trim() ? { reason: f.reason.trim() } : {}),
              };
              if (t) await api(`/admin/tournaments/${t.id}`, { method: "PATCH", body });
              else await api("/admin/tournaments", { body });
              onSaved();
            })
          }
        >
          {t ? "Save" : "Add"}
        </Button>
      </div>
    </Modal>
  );
}

/** The winners (D128): the website shows the top three large and the rest in a list. */
function WinnersDialog({ tournament: t, onClose }: { tournament: Tournament; onClose: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const { data, error, reload } = useApiData<{ winners: Winner[] }>(`/admin/tournaments/${t.id}/winners`);
  const winners = data?.winners ?? [];
  const next = winners.reduce((n, w) => Math.max(n, w.place), 0) + 1;
  const [place, setPlace] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [prize, setPrize] = useState("");
  const placeText = place ?? String(next);
  const run = (fn: () => Promise<unknown>) => void action.run(async () => (await fn(), reload()));

  return (
    <Modal wide title={`Winners of ${t.name}`} onClose={onClose}>
      <div className="space-y-5">
        <p className="text-sm text-ink-400">
          First names only: this is public. {t.published ? "Winners show on the website as soon as you add them." : "They show on the website once this is published."}
        </p>
        <ErrorNote error={action.error ?? error} />
        <ul className="divide-y divide-ink-800">
          {winners.map((w) => (
            <li key={w.id} data-testid="winner" className="flex flex-wrap items-center gap-3 py-3">
              <span className="w-8 text-lg font-bold">{w.place}</span>
              <div className="size-12 rounded-lg bg-ink-800 bg-cover bg-center" style={w.photo_url ? { backgroundImage: `url(${w.photo_url})` } : undefined} />
              <div className="min-w-32 flex-1">
                <p className="font-semibold">{w.first_name}</p>
                <p className="text-sm text-ink-400">{w.prize ?? "No prize listed"}</p>
              </div>
              <Upload label={w.photo_url ? "Change photo" : "Add photo"} disabled={action.busy} onFile={(file) => run(() => api(`/admin/winners/${w.id}/photo`, { body: asForm(file) }))} />
              <Button
                size="sm"
                variant="ghost"
                disabled={action.busy}
                onClick={() => {
                  if (window.confirm(`Remove ${w.first_name} from the winners?`)) run(() => api(`/admin/winners/${w.id}`, { method: "DELETE" }));
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="grid gap-3 sm:grid-cols-[5rem_1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api(`/admin/tournaments/${t.id}/winners`, { body: { place: Number(placeText), firstName: name.trim(), prize: prize.trim() } });
              setPlace(null);
              setName("");
              setPrize("");
            });
          }}
        >
          <Field label="Place">
            <Input inputMode="numeric" value={placeText} onChange={(e) => setPlace(e.target.value)} />
          </Field>
          <Field label="First name">
            <Input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Prize (optional)">
            <Input value={prize} maxLength={80} onChange={(e) => setPrize(e.target.value)} placeholder="$500 cash" />
          </Field>
          <Button type="submit" variant="primary" disabled={action.busy || !name.trim() || !/^[1-9]\d?$/.test(placeText)}>
            Add winner
          </Button>
        </form>
      </div>
    </Modal>
  );
}

/** People who asked to hear more (D127). They have no spot; the list is for emailing them when details are set. */
function InterestList({ tournament }: { tournament: Tournament }) {
  const { data, error } = useApiData<{ people: { id: string; name: string; email: string; created_at: string }[] }>(`/admin/tournaments/${tournament.id}/interest`);
  const people = data?.people ?? [];
  if (data && people.length === 0 && tournament.sign_up === "open") return null;
  return (
    <section className="mt-6 border-t border-ink-800 pt-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="font-semibold">Registered their interest ({people.length})</h3>
        <Button
          size="sm"
          disabled={people.length === 0}
          onClick={() => downloadCsv(`${tournament.slug}-interest.csv`, ["Name", "Email", "Registered"], people.map((p) => [p.name, p.email, p.created_at.slice(0, 10)]))}
        >
          Export CSV
        </Button>
      </div>
      <ErrorNote error={error} />
      <Table head={["Name", "Email", "When"]} empty={data !== null && people.length === 0}>
        {people.map((p) => (
          <tr key={p.id}>
            <Td>{p.name}</Td>
            <Td className="text-ink-400">{p.email}</Td>
            <Td className="text-ink-400">{venueWhen(p.created_at)}</Td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

function EntriesDialog({ tournament, onClose }: { tournament: Tournament; onClose: () => void }) {
  const entries = useApiData<{ entries: Entry[] }>(`/admin/tournaments/${tournament.id}/entries`);
  const rows = entries.data?.entries ?? [];
  const live = rows.filter((e) => e.status === "confirmed" || e.status === "held");

  return (
    <Modal title={`${tournament.name} — who's in`} onClose={onClose}>
      <ErrorNote error={entries.error} />
      <p className="mb-3 text-sm text-ink-400">
        {live.length} of {tournament.spots} spots taken. An entry waiting for payment holds its spot until the hold runs out.
      </p>
      <Table head={["Code", "Name", "Contact", "Paid", ""]} empty={entries.data !== null && rows.length === 0}>
        {rows.map((e) => (
          <tr key={e.id}>
            <Td className="tnum font-medium">{e.ref}</Td>
            <Td>{e.customers.name}</Td>
            <Td className="text-ink-400">{e.customers.email ?? e.customers.phone ?? "—"}</Td>
            <Td className="tnum">{e.free_entry ? "Membership" : e.total_cents === 0 ? "Free" : money(e.total_cents ?? 0)}</Td>
            <Td>
              {e.status === "confirmed" ? (
                <Badge tone="green">In</Badge>
              ) : e.status === "held" ? (
                <Badge tone="amber">Paying</Badge>
              ) : (
                <Badge tone="grey">{e.status}</Badge>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      <InterestList tournament={tournament} />
    </Modal>
  );
}

/**
 * Adding someone at the counter (D75).
 *
 * The amount is worked out by the server from the tournament's own entry fee, so the till never
 * decides what anything costs. Staff choose how it was paid, or that nothing was taken.
 */
function CounterEntryDialog({ tournament, onClose, onSaved }: { tournament: Tournament; onClose: () => void; onSaved: () => void }) {
  const { api } = usePos();
  const action = useAction();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [method, setMethod] = useState<"cash" | "card_terminal" | "free">(tournament.entry_fee_cents === 0 ? "free" : "cash");
  const [externalRef, setExternalRef] = useState("");
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<{ ref: string; amountCents: number; spotsLeft: number } | null>(null);

  const contactGiven = name.trim() !== "" && (email.trim() !== "" || phone.trim() !== "");

  if (done) {
    return (
      <Modal title={`Added to ${tournament.name}`} onClose={onSaved}>
        <div className="space-y-4">
          <p className="text-lg">
            <span className="font-semibold">{name.trim()}</span> is in.
          </p>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-400">Entry code</dt>
              <dd className="tnum font-semibold">{done.ref}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-400">Taken</dt>
              <dd className="tnum">{done.amountCents === 0 ? "Nothing" : money(done.amountCents)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-400">Spots left</dt>
              <dd className="tnum">{done.spotsLeft}</dd>
            </div>
          </dl>
          <Button variant="primary" className="w-full" onClick={onSaved}>
            Done
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`Add someone to ${tournament.name}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-ink-400">
          {tournament.spots_left} {tournament.spots_left === 1 ? "spot" : "spots"} left. Entry is{" "}
          {tournament.entry_fee_cents === 0 ? "free" : money(tournament.entry_fee_cents)}; a member&apos;s discount is taken off automatically.
        </p>
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Email">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Phone" hint="Either one is enough.">
            <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </div>
        <Field label="How it was paid">
          <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className="h-11 rounded-lg bg-ink-900 px-3 ring-1 ring-ink-700">
            <option value="cash">Cash</option>
            <option value="card_terminal">Card terminal</option>
            <option value="free">No charge</option>
          </select>
        </Field>
        {method === "card_terminal" ? (
          <Field label="Terminal reference (optional)">
            <Input value={externalRef} onChange={(e) => setExternalRef(e.target.value)} />
          </Field>
        ) : null}
        {method === "free" ? (
          <Field label="Why no charge? (optional)">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. prize winner" />
          </Field>
        ) : null}

        <ErrorNote error={action.error} />
        <p className="text-sm text-ink-400">
          {method === "free"
            ? "Nothing is taken and nothing goes on the till. The entry is still recorded and audited."
            : "This goes on the open till and into today's takings, so a till has to be open."}
        </p>
        <Button
          variant="primary"
          className="w-full"
          disabled={action.busy || !contactGiven}
          onClick={() =>
            void action.run(async () => {
              const r = await api<{ ref: string; amountCents: number; spotsLeft: number }>("/pos/tournaments/counter-entry", {
                body: {
                  tournamentId: tournament.id,
                  name: name.trim(),
                  ...(email.trim() ? { email: email.trim() } : {}),
                  ...(phone.trim() ? { phone: phone.trim() } : {}),
                  method,
                  ...(externalRef.trim() ? { externalRef: externalRef.trim() } : {}),
                  ...(reason.trim() ? { reason: reason.trim() } : {}),
                },
              });
              setDone({ ref: r.ref, amountCents: r.amountCents, spotsLeft: r.spotsLeft });
            })
          }
        >
          {method === "free" ? "Add with no charge" : "Take payment and add"}
        </Button>
      </div>
    </Modal>
  );
}
