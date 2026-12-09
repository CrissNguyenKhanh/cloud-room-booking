import { ApiError } from '../../utils/errors.js';
import { approvedCatalogImage } from './service-catalog-image.js';

function internal(error) {
  if (error instanceof ApiError) throw error;
  throw new ApiError(500, 'INTERNAL_ERROR', 'Không thể truy cập danh mục quản trị');
}

export class ServiceCatalogAdminService {
  constructor(repository, approvedHosts = []) {
    this.repository = repository;
    this.hosts = new Set(approvedHosts);
  }

  project(item) {
    const { id, name, description, image_url, price_amount, currency, availability_status,
      version, updated_at, updated_by } = item;
    return { id, name, description, image_url: approvedCatalogImage(image_url, this.hosts),
      price_amount, currency, availability_status, version: Number(version), updated_at, updated_by };
  }

  validateImage(payload) {
    if (payload.image_url === undefined || payload.image_url === null) return payload;
    const image_url = approvedCatalogImage(payload.image_url, this.hosts);
    if (!image_url) throw new ApiError(400, 'INVALID_SERVICE_IMAGE', 'Ảnh cần là URL HTTPS công khai từ host đã duyệt');
    return { ...payload, image_url };
  }

  async list(filters) {
    const { data, meta } = await this.repository.list(filters).catch(internal);
    return { data: data.map((item) => this.project(item)), meta };
  }

  async create(payload, actor) {
    const item = await this.repository.create(this.validateImage(payload), actor).catch(internal);
    return this.project(item);
  }

  async update(id, payload, actor) {
    const item = await this.repository.update(id, this.validateImage(payload), actor).catch(internal);
    if (item) return this.project(item);
    if (!(await this.repository.exists(id).catch(internal))) {
      throw new ApiError(404, 'SERVICE_NOT_FOUND', 'Không tìm thấy dịch vụ');
    }
    throw new ApiError(409, 'SERVICE_VERSION_CONFLICT', 'Dịch vụ đã thay đổi. Hãy tải lại danh mục.');
  }
}
