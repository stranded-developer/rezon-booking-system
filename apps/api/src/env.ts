import { z } from "zod";

const BaseEnvSchema = z.object({
  SUPABASE_URL: z.url(),
  /** Secret / service-role key. Server only. */
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  /** HMAC secret for POS operator tokens. */
  OPERATOR_TOKEN_SECRET: z.string().min(32, "OPERATOR_TOKEN_SECRET must be at least 32 characters"),
  /** Operator token lifetime; each authenticated request slides it forward (idle lock). */
  OPERATOR_IDLE_SECONDS: z.coerce.number().int().positive().default(3600),
  PIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  PIN_LOCK_MINUTES: z.coerce.number().int().positive().default(5),
  /** HMAC secret member QR tokens are derived from. Changing it invalidates every member QR. */
  QR_TOKEN_SECRET: z.string().min(32, "QR_TOKEN_SECRET must be at least 32 characters"),
  /** Stripe secret key (sk_test_… / sk_live_…). Billing routes return 503 without it. */
  STRIPE_SECRET_KEY: z.string().startsWith("sk_").optional(),
  /** Signing secret of the webhook endpoint (whsec_…); `stripe listen` prints one for local development. */
  STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_").optional(),
  /** Where Stripe Checkout sends the customer afterwards. */
  CHECKOUT_SUCCESS_URL: z.url().default("http://localhost:8787/checkout/complete"),
  CHECKOUT_CANCEL_URL: z.url().default("http://localhost:8787/checkout/cancelled"),
  /** Public booking website, for links in emails and where Stripe Checkout returns customers. */
  BOOKING_SITE_URL: z.url().default("http://localhost:3000").transform((v) => v.replace(/\/+$/, "")),
  /** Bearer secret for scheduled job endpoints (/cron/*). */
  CRON_SECRET: z.string().min(32).optional(),
  /** "console" logs emails (development); "resend" actually sends them. */
  EMAIL_TRANSPORT: z.enum(["console", "resend"]).default("console"),
  /** Required when EMAIL_TRANSPORT is "resend". */
  RESEND_API_KEY: z.string().startsWith("re_").optional(),
  EMAIL_FROM: z.string().default("Racegrounds <hello@raceground.local>"),
  /** Australia Post Postage Assessment Calculator key. Without it gift cards are posted at the fallback price (D123). */
  AUSPOST_API_KEY: z.string().min(10).optional(),
  /** Comma-separated browser origins allowed to call the API. */
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://localhost:3001")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean)),
});

export type Env = z.infer<typeof BaseEnvSchema>;

/** Every setting the API reads. `.env.example` must list them all (checked by a test). */
export const ENV_KEYS = Object.keys(BaseEnvSchema.shape) as (keyof Env)[];

/** Sending email for real needs a key; saying "resend" without one would fail silently at the first email. */
const EnvSchema = BaseEnvSchema.superRefine((env, ctx) => {
  if (env.EMAIL_TRANSPORT === "resend" && !env.RESEND_API_KEY) {
    ctx.addIssue({ code: "custom", path: ["RESEND_API_KEY"], message: "RESEND_API_KEY is required when EMAIL_TRANSPORT is \"resend\"" });
  }
});

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  // Hosting dashboards happily store an empty value for a setting that was never filled in.
  // Empty means "not set", so defaults apply and optional settings stay optional.
  const given = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined && value.trim() !== ""));
  const parsed = EnvSchema.safeParse(given);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid API environment:\n${problems}`);
  }
  return parsed.data;
}
