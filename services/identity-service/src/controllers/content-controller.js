import { z } from 'zod';
import { CONTENT_TYPES, FAQ_CATEGORIES } from '../services/content-service.js';

const uuid = z.uuid();

const publicFaqsQuerySchema = z.object({
  category: z.string().trim().toUpperCase().pipe(z.enum(FAQ_CATEGORIES)).optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

const adminFaqsQuerySchema = z.object({
  category: z.string().trim().toUpperCase().pipe(z.enum(FAQ_CATEGORIES)).optional(),
  published: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

const createFaqSchema = z.object({
  category: z.string().trim().toUpperCase().pipe(z.enum(FAQ_CATEGORIES)).default('GENERAL'),
  question: z.string().trim().min(5, 'Câu hỏi cần ít nhất 5 ký tự').max(240),
  answer: z.string().trim().min(5, 'Câu trả lời cần ít nhất 5 ký tự').max(3000),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
  is_published: z.boolean().default(true),
}).strict();

const updateFaqSchema = z.object({
  category: z.string().trim().toUpperCase().pipe(z.enum(FAQ_CATEGORIES)).optional(),
  question: z.string().trim().min(5).max(240).optional(),
  answer: z.string().trim().min(5).max(3000).optional(),
  sort_order: z.coerce.number().int().min(0).max(9999).optional(),
  is_published: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'Cần cung cấp ít nhất một trường để cập nhật FAQ',
});

const contentQuerySchema = z.object({
  type: z.string().trim().toUpperCase().pipe(z.enum(CONTENT_TYPES)).optional(),
});

const createContentSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/, 'Slug chỉ gồm chữ thường, số và dấu gạch ngang').min(3).max(80),
  content_type: z.string().trim().toUpperCase().pipe(z.enum(CONTENT_TYPES)).default('POLICY'),
  title: z.string().trim().min(3).max(160),
  summary: z.string().trim().max(300).default(''),
  body: z.string().trim().min(10).max(5000),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
  is_published: z.boolean().default(true),
}).strict();

const updateContentSchema = z.object({
  content_type: z.string().trim().toUpperCase().pipe(z.enum(CONTENT_TYPES)).optional(),
  title: z.string().trim().min(3).max(160).optional(),
  summary: z.string().trim().max(300).optional(),
  body: z.string().trim().min(10).max(5000).optional(),
  sort_order: z.coerce.number().int().min(0).max(9999).optional(),
  is_published: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'Cần cung cấp ít nhất một trường để cập nhật nội dung',
});

export function createContentController(contentService) {
  return {
    listPublicFaqs: async (req, res) => {
      const filters = publicFaqsQuerySchema.parse(req.query);
      res.json({ data: await contentService.listPublicFaqs(filters) });
    },
    listAdminFaqs: async (req, res) => {
      const filters = adminFaqsQuerySchema.parse(req.query);
      res.json({ data: await contentService.listAdminFaqs(filters) });
    },
    createFaq: async (req, res) => {
      const faq = await contentService.createFaq(
        createFaqSchema.parse(req.body),
        { actorId: req.user.id, requestId: req.requestId },
      );
      res.status(201).json({ data: faq });
    },
    updateFaq: async (req, res) => {
      const faq = await contentService.updateFaq(
        uuid.parse(req.params.id),
        updateFaqSchema.parse(req.body),
        { actorId: req.user.id, requestId: req.requestId },
      );
      res.json({ data: faq });
    },
    deleteFaq: async (req, res) => {
      const result = await contentService.deleteFaq(
        uuid.parse(req.params.id),
        { actorId: req.user.id, requestId: req.requestId },
      );
      res.json({ data: result });
    },
    listPublicContents: async (req, res) => {
      const filters = contentQuerySchema.parse(req.query);
      res.json({ data: await contentService.listPublicContents(filters) });
    },
    listAdminContents: async (req, res) => {
      const filters = contentQuerySchema.parse(req.query);
      res.json({ data: await contentService.listAdminContents(filters) });
    },
    createContent: async (req, res) => {
      const content = await contentService.createContent(
        createContentSchema.parse(req.body),
        { actorId: req.user.id, requestId: req.requestId },
      );
      res.status(201).json({ data: content });
    },
    updateContent: async (req, res) => {
      const content = await contentService.updateContent(
        uuid.parse(req.params.id),
        updateContentSchema.parse(req.body),
        { actorId: req.user.id, requestId: req.requestId },
      );
      res.json({ data: content });
    },
  };
}
