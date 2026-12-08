import crypto from 'node:crypto';
import { mkdir, unlink, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import { ApiError } from '../utils/errors.js';

const AVATAR_TRANSFORMATION = [
  { width: 400, height: 400, crop: 'fill', gravity: 'face', quality: 'auto', fetch_format: 'auto' },
];

const LOCAL_PUBLIC_ID_PREFIX = 'local:';
const LOCAL_FILE_KEY_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

const EXT_BY_MIME = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
});

const MIME_BY_EXT = Object.freeze({
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
});

export function isValidLocalAvatarKey(fileKey) {
  return typeof fileKey === 'string' && LOCAL_FILE_KEY_REGEX.test(fileKey);
}

function createCloudinaryAvatarStorage(settings) {
  cloudinary.config({
    cloud_name: settings.cloudName,
    api_key: settings.apiKey,
    api_secret: settings.apiSecret,
    secure: true,
  });

  return {
    enabled: true,
    driver: 'cloudinary',
    uploadAvatar: ({ buffer, userId }) =>
      new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'image',
            folder: `${settings.folder}/avatars/${userId}`,
            unique_filename: true,
            overwrite: false,
            transformation: AVATAR_TRANSFORMATION,
            timeout: 30_000,
          },
          (error, result) => {
            if (error || !result) {
              console.error(
                JSON.stringify({
                  timestamp: new Date().toISOString(),
                  service: 'identity-service',
                  level: 'error',
                  event: 'avatar_upload_failed',
                  message: error?.message ?? 'Cloudinary upload failed',
                  http_code: error?.http_code,
                }),
              );
              return reject(
                new ApiError(502, 'AVATAR_UPLOAD_FAILED', 'Không thể tải ảnh đại diện lên dịch vụ lưu trữ'),
              );
            }
            return resolve({
              url: result.secure_url,
              publicId: result.public_id,
            });
          },
        );
        stream.end(buffer);
      }),
    destroyAvatar: async (publicId) => {
      if (!publicId || String(publicId).startsWith(LOCAL_PUBLIC_ID_PREFIX)) return;
      const result = await cloudinary.uploader.destroy(publicId, {
        resource_type: 'image',
        invalidate: true,
      });
      if (result.result !== 'ok' && result.result !== 'not found') {
        throw new Error(`Cloudinary destroy: ${result.result}`);
      }
    },
  };
}

function createLocalAvatarStorage(config) {
  const baseDir = path.resolve(config?.avatarLocalDir || './storage/avatars');
  const publicBase = config?.publicIdentityUrl ? String(config.publicIdentityUrl).replace(/\/+$/, '') : '';

  return {
    enabled: true,
    driver: 'local',
    baseDir,
    async uploadAvatar({ buffer, userId, mime, publicBaseUrl }) {
      const ext = EXT_BY_MIME[mime];
      if (!ext) {
        throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Định dạng ảnh đại diện không hợp lệ');
      }
      const safeUserId = String(userId ?? '').toLowerCase();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(safeUserId)) {
        throw new ApiError(400, 'INVALID_USER_ID', 'Định danh người dùng không hợp lệ');
      }

      const fileKey = `${safeUserId}_${crypto.randomUUID()}.${ext}`;
      const targetPath = path.join(baseDir, fileKey);
      if (!targetPath.startsWith(baseDir + path.sep)) {
        throw new ApiError(400, 'INVALID_AVATAR_PATH', 'Đường dẫn lưu ảnh đại diện không hợp lệ');
      }

      await mkdir(baseDir, { recursive: true });
      await writeFile(targetPath, buffer);

      const resolvedBase = (publicBaseUrl || publicBase).replace(/\/+$/, '');
      const url = resolvedBase ? `${resolvedBase}/api/v1/avatars/${fileKey}` : `/api/v1/avatars/${fileKey}`;

      return {
        url,
        publicId: `${LOCAL_PUBLIC_ID_PREFIX}${fileKey}`,
      };
    },
    async destroyAvatar(publicId) {
      if (typeof publicId !== 'string' || !publicId.startsWith(LOCAL_PUBLIC_ID_PREFIX)) return;
      const fileKey = publicId.slice(LOCAL_PUBLIC_ID_PREFIX.length);
      if (!isValidLocalAvatarKey(fileKey)) return;
      const targetPath = path.join(baseDir, fileKey);
      if (!targetPath.startsWith(baseDir + path.sep)) return;
      try {
        await unlink(targetPath);
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
    },
    async resolveLocalFile(fileKey) {
      if (!isValidLocalAvatarKey(fileKey)) return null;
      const ext = fileKey.split('.').pop();
      const mimeType = MIME_BY_EXT[ext];
      if (!mimeType) return null;
      const targetPath = path.join(baseDir, fileKey);
      if (!targetPath.startsWith(baseDir + path.sep)) return null;
      try {
        await access(targetPath);
        return { filePath: targetPath, mimeType };
      } catch {
        return null;
      }
    },
  };
}

/**
 * Creates the K05 avatar storage adapter.
 * Priority:
 * 1. Cloudinary when configured (unless driver explicitly 'local' or 'none')
 * 2. Local persistent storage when driver='local' or (driver='auto' in non-test, non-production dev)
 * 3. Disabled (`{ enabled: false }`) otherwise -> triggers honest 503 STORAGE_NOT_CONFIGURED.
 */
export function createAvatarStorage(config) {
  const driver = config?.avatarStorageDriver ?? 'auto';
  const cloudinarySettings = config?.cloudinary;

  if (driver === 'none') {
    return { enabled: false, driver: 'none' };
  }

  if (driver === 'cloudinary') {
    return cloudinarySettings?.cloudName && cloudinarySettings?.apiKey && cloudinarySettings?.apiSecret
      ? createCloudinaryAvatarStorage(cloudinarySettings)
      : { enabled: false, driver: 'cloudinary' };
  }

  if (driver === 'local') {
    return createLocalAvatarStorage(config);
  }

  if (cloudinarySettings?.cloudName && cloudinarySettings?.apiKey && cloudinarySettings?.apiSecret) {
    return createCloudinaryAvatarStorage(cloudinarySettings);
  }

  if (config?.nodeEnv && config.nodeEnv !== 'test' && config.nodeEnv !== 'production') {
    return createLocalAvatarStorage(config);
  }

  return { enabled: false, driver: 'none' };
}
