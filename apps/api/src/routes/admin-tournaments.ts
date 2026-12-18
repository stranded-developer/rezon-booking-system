import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Context } from "hono";
import type { TablesUpdate } from "@raceground/db";
import type { AppEnv } from "../context.js";
import { ApiError, mapDbError } from "../errors.js";
import { auditHeaders } from "../lib/audit-headers.js";
import { selectAll } from "../lib/select-all.js";
import { takenSpots } from "../services/tournaments.js";
import { MAX_PHOTO_BYTES, photoUrl, removeImage, storeImage } from "../services/venue-photos.js";
import { validate } from "../validate.js";

/** Tournaments and events, who signed up or asked to hear more, and the winners (D68, D127, D128). Mounted inside adminRoutes. */
export const adminTournamentRoutes = new Hono<AppEnv>();

const Id = z.object({ id: z.uuid() });
const Reason = z.string().trim().max(300).optional();
const OptionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

const limitImage = bodyLimit({
  maxSize: MAX_PHOTO_BYTES + 64 * 1024,
  onError: () => {
    throw new ApiError(413, "validation_failed", "Images can be at most 5 MB");
  },
});
async function uploadedFile(c: Context<AppEnv>): Promise<File> {
  const form = await c.req.parseBody().catch(() => {
    throw new ApiError(422, "validation_failed", "Send the image as a form upload");
  });
  if (!(form.file instanceof File)) throw new ApiError(422, "validation_failed", "Choose an image to upload");
  return form.file;
}

// ── Tournaments and events ───────────────────────────────────────────────────

adminTournamentRoutes.get("/tournaments", async (c) => {
  const { db, clock } = c.get("deps");
  const data = await selectAll((from, to) =>
    db
      .from("tournaments")
      .select("*, tournament_interest(count), tournament_results(count)")
      .order("starts_at", { ascending: false, nullsFirst: true })
      .order("sort")
      .order("id")
      .range(from, to),
  );
  const taken = await takenSpots(db, data.map((t) => t.id), clock.now());
  return c.json({
    tournaments: data.map(({ tournament_interest, tournament_results, ...t }) => ({
      ...t,
      image_url: t.image_path ? photoUrl(db, t.image_path) : null,
      entries: taken.get(t.id) ?? 0,
      spots_left: Math.max(0, t.spots - (taken.get(t.id) ?? 0)),
      interested: tournament_interest[0]?.count ?? 0,
      winners: tournament_results[0]?.count ?? 0,
    })),
  });
});

const Body = z.object({
  kind: z.enum(["tournament", "event"]).optional(),
  name: z.string().trim().min(1).max(80),
  label: OptionalText(40),
  tagline: OptionalText(120),
  blurb: OptionalText(300),
  location: z.string().trim().min(1).max(80).optional(),
  raceFormat: OptionalText(80),
  about: OptionalText(3000),
  formatDetail: OptionalText(3000),
  rules: OptionalText(3000),
  signUp: z.enum(["open", "interest"]).optional(),
  // Null = to be announced.
  startsAt: z.iso.datetime({ offset: true }).nullable(),
  entryFeeCents: z.number().int().min(0).max(10_000_000).nullable(),
  spots: z.number().int().min(1).max(500),
  featured: z.boolean().optional(),
  published: z.boolean().optional(),
  sort: z.number().int().min(0).max(1000).optional(),
  reason: Reason,
});

type Changes = { [K in keyof z.infer<typeof Body>]?: z.infer<typeof Body>[K] | undefined };
const columns = (b: Changes) =>
  Object.fromEntries(
    Object.entries({
      kind: b.kind,
      name: b.name,
      label: b.label,
      tagline: b.tagline,
      blurb: b.blurb,
      location: b.location,
      race_format: b.raceFormat,
      about: b.about,
      format_detail: b.formatDetail,
      rules: b.rules,
      sign_up: b.signUp,
      starts_at: b.startsAt,
      entry_fee_cents: b.entryFeeCents,
      spots: b.spots,
      featured: b.featured,
      published: b.published,
      sort: b.sort,
    } satisfies { [K in keyof TablesUpdate<"tournaments">]: TablesUpdate<"tournaments">[K] | undefined }).filter(([, v]) => v !== undefined),
  ) as TablesUpdate<"tournaments">;

const NEEDS_DETAILS = "Set the date and the entry fee before opening sign-ups. Until then, people can register their interest.";

adminTournamentRoutes.post("/tournaments", validate("json", Body), async (c) => {
  const b = c.req.valid("json");
  if ((b.signUp ?? "open") === "open" && (b.startsAt === null || b.entryFeeCents === null)) throw new ApiError(422, "validation_failed", NEEDS_DETAILS);
  const { data, error } = await auditHeaders(
    c.get("deps").db.from("tournaments").insert({ sort: 100, ...columns(b), name: b.name, spots: b.spots }),
    c.get("operator").id,
    b.reason,
  )
    .select("*")
    .single();
  if (error) throw mapDbError(error);
  return c.json({ tournament: data }, 201);
});

adminTournamentRoutes.patch("/tournaments/:id", validate("param", Id), validate("json", Body.partial()), async (c) => {
  const { id } = c.req.valid("param");
  const { reason, ...b } = c.req.valid("json");
  const { db } = c.get("deps");
  const patch = columns(b);
  if (Object.keys(patch).length === 0) throw new ApiError(422, "validation_failed", "Nothing to change");

  const { data: current, error: readError } = await db.from("tournaments").select("sign_up, starts_at, entry_fee_cents").eq("id", id).maybeSingle();
  if (readError) throw mapDbError(readError);
  if (!current) throw new ApiError(404, "not_found", "Tournament not found");
  const next = { ...current, ...patch };
  if (next.sign_up === "open" && (next.starts_at === null || next.entry_fee_cents === null)) throw new ApiError(422, "validation_failed", NEEDS_DETAILS);

  // Never leave people holding a spot that no longer exists.
  if (b.spots !== undefined || b.signUp === "interest") {
    const { count, error: countError } = await db
      .from("tournament_entries")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", id)
      .in("status", ["held", "confirmed"]);
    if (countError) throw mapDbError(countError);
    if (b.spots !== undefined && (count ?? 0) > b.spots) {
      throw new ApiError(409, "spots_below_entries", `${count} people are already signed up, so there must be at least ${count} spots`);
    }
    if (b.signUp === "interest" && (count ?? 0) > 0) {
      throw new ApiError(409, "already_signed_up", `${count} people are already signed up, so sign-ups can't go back to "register interest"`);
    }
  }
  const { data, error } = await auditHeaders(db.from("tournaments").update(patch).eq("id", id), c.get("operator").id, reason).select("*").single();
  if (error) throw mapDbError(error);
  return c.json({ tournament: data });
});

/** Points the tournament at a new photo (or none); the old file goes only after that has worked. */
async function setImage(c: Context<AppEnv>, id: string, file: File | null) {
  const { db } = c.get("deps");
  const { data: current, error: readError } = await db.from("tournaments").select("image_path").eq("id", id).maybeSingle();
  if (readError) throw mapDbError(readError);
  if (!current) throw new ApiError(404, "not_found", "Tournament not found");
  const path = file ? await storeImage(db, "tournaments", file) : null;
  const { error } = await auditHeaders(db.from("tournaments").update({ image_path: path }).eq("id", id), c.get("operator").id, path ? "Photo changed" : "Photo removed");
  if (error) {
    if (path) await removeImage(db, path);
    throw mapDbError(error);
  }
  if (current.image_path) await removeImage(db, current.image_path);
  return { imageUrl: path ? photoUrl(db, path) : null };
}
adminTournamentRoutes.post("/tournaments/:id/image", validate("param", Id), limitImage, async (c) => c.json(await setImage(c, c.req.valid("param").id, await uploadedFile(c))));
adminTournamentRoutes.delete("/tournaments/:id/image", validate("param", Id), async (c) => c.json(await setImage(c, c.req.valid("param").id, null)));

// ── Who is in, and who wants to hear more ────────────────────────────────────

adminTournamentRoutes.get("/tournaments/:id/entries", validate("param", Id), async (c) => {
  const { data, error } = await c
    .get("deps")
    .db.from("tournament_entries")
    .select("id, ref, status, free_entry, total_cents, created_at, customers!inner(name, email, phone)")
    .eq("tournament_id", c.req.valid("param").id)
    .order("created_at");
  if (error) throw mapDbError(error);
  return c.json({ entries: data });
});

adminTournamentRoutes.get("/tournaments/:id/interest", validate("param", Id), async (c) => {
  const { id } = c.req.valid("param");
  const people = await selectAll((from, to) =>
    c.get("deps").db.from("tournament_interest").select("id, name, email, created_at").eq("tournament_id", id).order("created_at").order("id").range(from, to),
  );
  return c.json({ people });
});

// ── Winners (D128) ───────────────────────────────────────────────────────────

adminTournamentRoutes.get("/tournaments/:id/winners", validate("param", Id), async (c) => {
  const { db } = c.get("deps");
  const { data, error } = await db.from("tournament_results").select("id, place, first_name, prize, photo_path").eq("tournament_id", c.req.valid("param").id).order("place");
  if (error) throw mapDbError(error);
  return c.json({ winners: data.map(({ photo_path, ...w }) => ({ ...w, photo_url: photo_path ? photoUrl(db, photo_path) : null })) });
});

const Winner = z.object({
  place: z.number().int().min(1).max(100),
  // The website shows this to everyone, so a surname is never accepted.
  firstName: z.string().trim().min(1, "Enter a first name").max(30).regex(/^\S+$/, "First name only, without a surname or spaces"),
  prize: OptionalText(80),
});
const placeTaken = (error: { code?: string }, place: number | undefined) =>
  error.code === "23505" ? new ApiError(409, "place_taken", `Someone is already in place ${place}. Change or remove them first.`) : null;

adminTournamentRoutes.post("/tournaments/:id/winners", validate("param", Id), validate("json", Winner), async (c) => {
  const b = c.req.valid("json");
  const { data, error } = await auditHeaders(
    c.get("deps").db.from("tournament_results").insert({ tournament_id: c.req.valid("param").id, place: b.place, first_name: b.firstName, prize: b.prize ?? null }),
    c.get("operator").id,
  )
    .select("id")
    .single();
  if (error) throw placeTaken(error, b.place) ?? mapDbError(error);
  return c.json({ winner: data }, 201);
});

adminTournamentRoutes.patch("/winners/:id", validate("param", Id), validate("json", Winner.partial().refine((b) => Object.keys(b).length > 0, "Nothing to change")), async (c) => {
  const b = c.req.valid("json");
  const patch = { ...(b.place !== undefined ? { place: b.place } : {}), ...(b.firstName !== undefined ? { first_name: b.firstName } : {}), ...(b.prize !== undefined ? { prize: b.prize } : {}) };
  const { data, error } = await auditHeaders(c.get("deps").db.from("tournament_results").update(patch).eq("id", c.req.valid("param").id), c.get("operator").id).select("id").maybeSingle();
  if (error) throw placeTaken(error, b.place) ?? mapDbError(error);
  if (!data) throw new ApiError(404, "not_found", "Winner not found");
  return c.json({ winner: data });
});

adminTournamentRoutes.delete("/winners/:id", validate("param", Id), async (c) => {
  const { db } = c.get("deps");
  const { data, error } = await auditHeaders(db.from("tournament_results").delete().eq("id", c.req.valid("param").id), c.get("operator").id).select("photo_path").maybeSingle();
  if (error) throw mapDbError(error);
  if (!data) throw new ApiError(404, "not_found", "Winner not found");
  if (data.photo_path) await removeImage(db, data.photo_path);
  return c.json({ deleted: true });
});

adminTournamentRoutes.post("/winners/:id/photo", validate("param", Id), limitImage, async (c) => {
  const { db } = c.get("deps");
  const { id } = c.req.valid("param");
  const { data: current, error: readError } = await db.from("tournament_results").select("photo_path").eq("id", id).maybeSingle();
  if (readError) throw mapDbError(readError);
  if (!current) throw new ApiError(404, "not_found", "Winner not found");
  const path = await storeImage(db, "winners", await uploadedFile(c));
  const { error } = await auditHeaders(db.from("tournament_results").update({ photo_path: path }).eq("id", id), c.get("operator").id, "Photo changed");
  if (error) {
    await removeImage(db, path);
    throw mapDbError(error);
  }
  if (current.photo_path) await removeImage(db, current.photo_path);
  return c.json({ photoUrl: photoUrl(db, path) });
});
