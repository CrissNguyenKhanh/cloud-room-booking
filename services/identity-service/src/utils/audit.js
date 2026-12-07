const SENSITIVE_KEY_PATTERN = /(pass(word)?|secret|token|jwt|auth(orization)?|key|cookie|credential|hash)/i;

function sanitizeValue(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 4) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
  if (typeof value === 'object') {
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) continue;
      output[key] = sanitizeValue(item, depth + 1);
    }
    return output;
  }
  if (typeof value === 'string' && value.length > 500) {
    return `${value.slice(0, 500)}...`;
  }
  return value;
}

/**
 * Strips credential/secret/token keys before persisting audit metadata to PostgreSQL.
 */
export function sanitizeAuditMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {};
  }
  return sanitizeValue(metadata, 0);
}
