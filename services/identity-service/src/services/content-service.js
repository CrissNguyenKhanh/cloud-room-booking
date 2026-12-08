import { ApiError } from '../utils/errors.js';

export const FAQ_CATEGORIES = Object.freeze([
  'BOOKING',
  'PAYMENT',
  'CHECKIN',
  'POLICY',
  'ACCOUNT',
  'GENERAL',
]);

export const CONTENT_TYPES = Object.freeze(['POLICY', 'GUIDE']);

export class ContentService {
  constructor(contentRepository) {
    this.contentRepository = contentRepository;
  }

  async listPublicFaqs(filters = {}) {
    return this.contentRepository.listFaqs({
      onlyPublished: true,
      category: filters.category ?? null,
      q: filters.q ?? null,
    });
  }

  async listAdminFaqs(filters = {}) {
    return this.contentRepository.listAdminFaqs({
      category: filters.category ?? null,
      published: filters.published ?? null,
      q: filters.q ?? null,
    });
  }

  async createFaq(payload, context = {}) {
    return this.contentRepository.createFaq(
      {
        category: payload.category,
        question: payload.question.trim(),
        answer: payload.answer.trim(),
        sortOrder: payload.sort_order ?? 0,
        isPublished: payload.is_published ?? true,
      },
      context,
    );
  }

  async updateFaq(id, patch, context = {}) {
    const cleanPatch = {};
    if (patch.category !== undefined) cleanPatch.category = patch.category;
    if (patch.question !== undefined) cleanPatch.question = patch.question.trim();
    if (patch.answer !== undefined) cleanPatch.answer = patch.answer.trim();
    if (patch.sort_order !== undefined) cleanPatch.sort_order = patch.sort_order;
    if (patch.is_published !== undefined) cleanPatch.is_published = patch.is_published;

    const updated = await this.contentRepository.updateFaq(id, cleanPatch, context);
    if (!updated) {
      throw new ApiError(404, 'FAQ_NOT_FOUND', 'Không tìm thấy mục FAQ');
    }
    return updated;
  }

  async deleteFaq(id, context = {}) {
    const deleted = await this.contentRepository.deleteFaq(id, context);
    if (!deleted) {
      throw new ApiError(404, 'FAQ_NOT_FOUND', 'Không tìm thấy mục FAQ');
    }
    return { id: deleted.id, deleted: true };
  }

  async listPublicContents(filters = {}) {
    return this.contentRepository.listContents({
      onlyPublished: true,
      contentType: filters.type ?? null,
    });
  }

  async listAdminContents(filters = {}) {
    return this.contentRepository.listContents({
      onlyPublished: false,
      contentType: filters.type ?? null,
    });
  }

  async createContent(payload, context = {}) {
    const result = await this.contentRepository.createContent(
      {
        slug: payload.slug.trim().toLowerCase(),
        contentType: payload.content_type ?? 'POLICY',
        title: payload.title.trim(),
        summary: payload.summary?.trim() ?? '',
        body: payload.body.trim(),
        sortOrder: payload.sort_order ?? 0,
        isPublished: payload.is_published ?? true,
      },
      context,
    );
    if (result.outcome === 'SLUG_EXISTS') {
      throw new ApiError(409, 'CONTENT_SLUG_EXISTS', 'Slug nội dung đã tồn tại');
    }
    return result.content;
  }

  async updateContent(id, patch, context = {}) {
    const cleanPatch = {};
    if (patch.content_type !== undefined) cleanPatch.content_type = patch.content_type;
    if (patch.title !== undefined) cleanPatch.title = patch.title.trim();
    if (patch.summary !== undefined) cleanPatch.summary = patch.summary.trim();
    if (patch.body !== undefined) cleanPatch.body = patch.body.trim();
    if (patch.sort_order !== undefined) cleanPatch.sort_order = patch.sort_order;
    if (patch.is_published !== undefined) cleanPatch.is_published = patch.is_published;

    const result = await this.contentRepository.updateContent(id, cleanPatch, context);
    if (result.outcome === 'NOT_FOUND') {
      throw new ApiError(404, 'CONTENT_NOT_FOUND', 'Không tìm thấy nội dung website');
    }
    return result.content;
  }
}
