export function approvedCatalogImage(value, hosts) {
  if (typeof value !== 'string' || !value || /[\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && hosts.has(url.hostname) &&
        !url.username && !url.password && !url.port && !/[?#]/.test(url.href)) return url.href;
  } catch {
    return null;
  }
  return null;
}
