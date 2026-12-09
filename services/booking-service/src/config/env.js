import 'dotenv/config';
import { z } from 'zod';
import { loadPaymentDemo } from './payment-demo.js';

// Biến môi trường có thể để trống (docker compose truyền chuỗi rỗng khi .env chưa điền).
const optionalText = z
  .string()
  .trim()
  .transform((value) => (value === '' ? undefined : value))
  .optional();

const schema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(3000),
  FRONTEND_ORIGIN: z.string().url(),
  BOOKING_DATABASE_URL: z.string().min(1),
  SERVICE_CATALOG_IMAGE_HOSTS: optionalText,
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(10000),
  JWT_SECRET: z.string().min(32),
  JWT_ISSUER: z.string().min(1),
  JWT_AUDIENCE: z.string().min(1),
  INTERNAL_SERVICE_KEY: z.string().min(24),
  IDENTITY_SERVICE_URL: z.string().url(),
  NOTIFICATION_SERVICE_URL: z.string().url(),
  IDENTITY_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
  NOTIFICATION_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().positive().max(20).default(5),
  OUTBOX_BATCH_SIZE: z.coerce.number().int().positive().max(100).default(20),
  CLOUDINARY_CLOUD_NAME: optionalText,
  CLOUDINARY_API_KEY: optionalText,
  CLOUDINARY_API_SECRET: optionalText,
  CLOUDINARY_FOLDER: optionalText,
  MEDIA_MAX_IMAGE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(5 * 1024 * 1024),
  MEDIA_MAX_VIDEO_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(30 * 1024 * 1024),
  MEDIA_MAX_PER_ROOM: z.coerce
    .number()
    .int()
    .positive()
    .max(100)
    .default(20),
});

export function loadConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid booking-service environment: ${details}`);
  }
  const data = result.data;
  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    frontendOrigin: data.FRONTEND_ORIGIN,
    databaseUrl: data.BOOKING_DATABASE_URL,
    catalogImageHosts: data.SERVICE_CATALOG_IMAGE_HOSTS?.split(',')
      .map((host) => host.trim().toLowerCase()).filter(Boolean) ?? [],
    paymentDemo: loadPaymentDemo({ ...env, NODE_ENV: data.NODE_ENV }),
    databaseConnectionTimeoutMs: data.DATABASE_CONNECTION_TIMEOUT_MS,
    jwtSecret: data.JWT_SECRET,
    jwtIssuer: data.JWT_ISSUER,
    jwtAudience: data.JWT_AUDIENCE,
    internalServiceKey: data.INTERNAL_SERVICE_KEY,
    identityServiceUrl: data.IDENTITY_SERVICE_URL,
    notificationServiceUrl: data.NOTIFICATION_SERVICE_URL,
    identityTimeoutMs: data.IDENTITY_TIMEOUT_MS,
    notificationTimeoutMs: data.NOTIFICATION_TIMEOUT_MS,
    outboxMaxAttempts: data.OUTBOX_MAX_ATTEMPTS,
    outboxBatchSize: data.OUTBOX_BATCH_SIZE,
    // null khi thiếu khóa Cloudinary: API upload trả 503, các API khác vẫn chạy.
    cloudinary:
      data.CLOUDINARY_CLOUD_NAME &&
      data.CLOUDINARY_API_KEY &&
      data.CLOUDINARY_API_SECRET
        ? {
            cloudName: data.CLOUDINARY_CLOUD_NAME,
            apiKey: data.CLOUDINARY_API_KEY,
            apiSecret: data.CLOUDINARY_API_SECRET,
            folder: data.CLOUDINARY_FOLDER ?? 'cloud-room-booking',
          }
        : null,
    mediaMaxImageBytes: data.MEDIA_MAX_IMAGE_BYTES,
    mediaMaxVideoBytes: data.MEDIA_MAX_VIDEO_BYTES,
    mediaMaxPerRoom: data.MEDIA_MAX_PER_ROOM,
    serviceName: 'booking-service',
  };
}
