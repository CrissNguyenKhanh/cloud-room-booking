import { ApiError } from '../../utils/errors.js';

export class ServiceCatalogService {
  constructor(repository, approvedHosts = []) {
    this.repository = repository;
    this.approvedHosts = new Set(approvedHosts);
  }

  publicImage(value) {
    if (typeof value !== 'string' || !value) return null;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && this.approvedHosts.has(url.hostname) &&
          !url.username && !url.password && !url.port && !url.search && !url.hash) return url.href;
    } catch {
      return null;
    }
    return null;
  }

  async list() {
    try {
      const rows = await this.repository.list();
      return rows.map(({ id, name, image_url, description, price_amount, currency, availability_status }) =>
        ({ id, name, image_url: this.publicImage(image_url), description, price_amount, currency, availability_status }));
    } catch (error) {
      const driverCode = typeof error?.code === 'string' &&
        /^[A-Z0-9_]{1,32}$/.test(error.code) ? error.code : 'UNKNOWN';
      throw new ApiError(500, 'INTERNAL_ERROR', `Service catalog read failed (${driverCode})`);
    }
  }
}
