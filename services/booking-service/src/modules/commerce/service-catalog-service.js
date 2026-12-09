import { ApiError } from '../../utils/errors.js';
import { approvedCatalogImage } from './service-catalog-image.js';

export class ServiceCatalogService {
  constructor(repository, approvedHosts = []) {
    this.repository = repository;
    this.approvedHosts = new Set(approvedHosts);
  }

  publicImage(value) {
    return approvedCatalogImage(value, this.approvedHosts);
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
