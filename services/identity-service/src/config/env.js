import { z } from "zod";
import "dotenv/config";

const optionalUrl = z
  .string()
  .trim()
  .transform((value) => (value === "" ? undefined : value))
  .pipe(z.string().url().optional())
  .optional();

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

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().max(65535).default(3000),
  FRONTEND_ORIGIN: z.string().url(),
  CORS_ALLOWED_ORIGINS: optionalCsvUrls,
  IDENTITY_DATABASE_URL: z.string().min(1),
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  JWT_SECRET: z.string().min(32),
  JWT_ISSUER: z.string().min(1),
  JWT_AUDIENCE: z.string().min(1),
  JWT_EXPIRES_IN: z.string().min(1).default("1h"),
  INTERNAL_SERVICE_KEY: z.string().min(24),
  NOTIFICATION_SERVICE_URL: optionalUrl,
  NOTIFICATION_TIMEOUT_MS: z.coerce.number().int().positive().default(1500),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
});

export function loadConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid identity-service environment: ${details}`);
  }
  const extraOrigins = result.data.CORS_ALLOWED_ORIGINS ?? [];
  const allowedOrigins = [...new Set([result.data.FRONTEND_ORIGIN, ...extraOrigins])];

  return {
    nodeEnv: result.data.NODE_ENV,
    port: result.data.PORT,
    frontendOrigin: result.data.FRONTEND_ORIGIN,
    allowedOrigins,
    databaseUrl: result.data.IDENTITY_DATABASE_URL,
    databaseConnectionTimeoutMs: result.data.DATABASE_CONNECTION_TIMEOUT_MS,
    jwtSecret: result.data.JWT_SECRET,
    jwtIssuer: result.data.JWT_ISSUER,
    jwtAudience: result.data.JWT_AUDIENCE,
    jwtExpiresIn: result.data.JWT_EXPIRES_IN,
    internalServiceKey: result.data.INTERNAL_SERVICE_KEY,
    notificationServiceUrl: result.data.NOTIFICATION_SERVICE_URL ?? null,
    notificationTimeoutMs: result.data.NOTIFICATION_TIMEOUT_MS,
    authRateLimitMax: result.data.AUTH_RATE_LIMIT_MAX,
    authRateLimitWindowMs: result.data.AUTH_RATE_LIMIT_WINDOW_MS,
    serviceName: "identity-service",
  };
}
