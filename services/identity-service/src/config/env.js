import { z } from "zod";
import "dotenv/config";

const optionalUrl = z
  .string()
  .trim()
  .transform((value) => (value === "" ? undefined : value))
  .pipe(z.string().url().optional())
  .optional();

const optionalText = z
  .string()
  .trim()
  .transform((value) => (value === "" ? undefined : value))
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

const optionalBoolean = z
  .union([z.boolean(), z.string().trim()])
  .transform((value) => {
    if (typeof value === "boolean") return value;
    if (value === "" || value === undefined) return undefined;
    if (value.toLowerCase() === "true") return true;
    if (value.toLowerCase() === "false") return false;
    return undefined;
  })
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
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
  PUBLIC_IDENTITY_URL: optionalUrl,
  GOOGLE_CLIENT_ID: optionalText,
  GOOGLE_CLIENT_SECRET: optionalText,
  GOOGLE_REDIRECT_URI: optionalUrl,
  SMTP_HOST: optionalText,
  SMTP_PORT: z.coerce.number().int().positive().max(65535).default(587),
  SMTP_SECURE: optionalBoolean,
  SMTP_USER: optionalText,
  SMTP_PASS: optionalText,
  SMTP_FROM: optionalText,
  AVATAR_STORAGE_DRIVER: z
    .enum(["auto", "cloudinary", "local", "none"])
    .default("auto"),
  AVATAR_LOCAL_DIR: z.string().trim().min(1).default("./storage/avatars"),
  CLOUDINARY_CLOUD_NAME: optionalText,
  CLOUDINARY_API_KEY: optionalText,
  CLOUDINARY_API_SECRET: optionalText,
  CLOUDINARY_FOLDER: optionalText,
  AVATAR_MAX_BYTES: z.coerce.number().int().positive().max(5 * 1024 * 1024).default(2 * 1024 * 1024),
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

  const smtp =
    result.data.SMTP_HOST && result.data.SMTP_FROM
      ? {
          host: result.data.SMTP_HOST,
          port: result.data.SMTP_PORT,
          secure: result.data.SMTP_SECURE ?? result.data.SMTP_PORT === 465,
          auth:
            result.data.SMTP_USER && result.data.SMTP_PASS
              ? { user: result.data.SMTP_USER, pass: result.data.SMTP_PASS }
              : undefined,
          from: result.data.SMTP_FROM,
        }
      : null;

  const cloudinary =
    result.data.CLOUDINARY_CLOUD_NAME &&
    result.data.CLOUDINARY_API_KEY &&
    result.data.CLOUDINARY_API_SECRET
      ? {
          cloudName: result.data.CLOUDINARY_CLOUD_NAME,
          apiKey: result.data.CLOUDINARY_API_KEY,
          apiSecret: result.data.CLOUDINARY_API_SECRET,
          folder: result.data.CLOUDINARY_FOLDER ?? "cloudstay",
        }
      : null;

  const googleClientId = result.data.GOOGLE_CLIENT_ID ?? null;
  const googleClientSecret = result.data.GOOGLE_CLIENT_SECRET ?? null;
  const defaultRedirectUri = `${result.data.FRONTEND_ORIGIN.replace(/\/+$/, "")}/auth/google/callback`;

  return {
    nodeEnv: result.data.NODE_ENV,
    port: result.data.PORT,
    frontendOrigin: result.data.FRONTEND_ORIGIN,
    allowedOrigins,
    publicIdentityUrl: result.data.PUBLIC_IDENTITY_URL ?? null,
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
    passwordResetTtlMinutes: result.data.PASSWORD_RESET_TTL_MINUTES,
    smtp,
    cloudinary,
    avatarStorageDriver: result.data.AVATAR_STORAGE_DRIVER,
    avatarLocalDir: result.data.AVATAR_LOCAL_DIR,
    avatarMaxBytes: result.data.AVATAR_MAX_BYTES,
    google: {
      enabled: Boolean(googleClientId),
      mode: googleClientId && googleClientSecret ? "redirect" : googleClientId ? "id_token" : null,
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      redirectUri: result.data.GOOGLE_REDIRECT_URI ?? defaultRedirectUri,
    },
    serviceName: "identity-service",
  };
}
