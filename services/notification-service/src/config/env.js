import "dotenv/config";
import { z } from "zod";

const optionalCsvUrls = z
  .string()
  .trim()
  .transform((value) =>
    value === ""
      ? []
      : value
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
  )
  .pipe(z.array(z.string().url()))
  .optional();

const optionalUrl = z
  .string()
  .trim()
  .transform((value) => (value === "" ? undefined : value))
  .pipe(z.string().url().optional())
  .optional();

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  FRONTEND_ORIGIN: z.string().url(),
  CORS_ALLOWED_ORIGINS: optionalCsvUrls,
  NOTIFICATION_DATABASE_URL: z.string().min(1),
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(10000),
  JWT_SECRET: z.string().min(32),
  JWT_ISSUER: z.string().min(1),
  JWT_AUDIENCE: z.string().min(1),
  INTERNAL_SERVICE_KEY: z.string().min(24),
  IDENTITY_SERVICE_URL: optionalUrl,
  IDENTITY_TIMEOUT_MS: z.coerce.number().int().positive().default(1500),
});

export function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success)
    throw new Error(
      `Invalid notification-service environment: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
    );
  const value = parsed.data;
  const extraOrigins = value.CORS_ALLOWED_ORIGINS ?? [];
  const allowedOrigins = [...new Set([value.FRONTEND_ORIGIN, ...extraOrigins])];

  return {
    nodeEnv: value.NODE_ENV,
    port: value.PORT,
    frontendOrigin: value.FRONTEND_ORIGIN,
    allowedOrigins,
    databaseUrl: value.NOTIFICATION_DATABASE_URL,
    databaseConnectionTimeoutMs: value.DATABASE_CONNECTION_TIMEOUT_MS,
    jwtSecret: value.JWT_SECRET,
    jwtIssuer: value.JWT_ISSUER,
    jwtAudience: value.JWT_AUDIENCE,
    internalServiceKey: value.INTERNAL_SERVICE_KEY,
    identityServiceUrl: value.IDENTITY_SERVICE_URL ?? null,
    identityTimeoutMs: value.IDENTITY_TIMEOUT_MS,
    serviceName: "notification-service",
  };
}
