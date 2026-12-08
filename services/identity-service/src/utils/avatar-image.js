const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ALLOWED_DECLARED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

/**
 * Detects supported avatar image format strictly from binary magic bytes.
 * Explicitly rejects SVG, HTML, executables, and arbitrary files regardless of Content-Type.
 */
export function detectAvatarImage(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', format: 'jpeg' };
  }
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { mime: 'image/png', format: 'png' };
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { mime: 'image/webp', format: 'webp' };
  }
  return null;
}

export function isAllowedDeclaredAvatarMime(mimetype) {
  if (!mimetype) return true;
  const normalized = String(mimetype).trim().toLowerCase();
  if (!normalized || normalized === 'application/octet-stream') return true;
  return ALLOWED_DECLARED_MIMES.has(normalized);
}
