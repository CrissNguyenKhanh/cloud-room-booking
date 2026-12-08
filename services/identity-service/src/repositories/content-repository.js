import { sanitizeAuditMetadata } from '../utils/audit.js';

function escapeLike(value) {
  return value.replace(/[%_\\]/g, '\\$&');
}

export class ContentRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async transaction(work) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async insertAuditLog(db, { actorId = null, action, targetType, targetId = null, requestId = null, metadata = {} }) {
    const safeMetadata = sanitizeAuditMetadata(metadata);
    await db.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, request_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [actorId, action, targetType, targetId ? String(targetId) : null, requestId, JSON.stringify(safeMetadata)],
    );
  }

  async listFaqs({ onlyPublished = true, category = null, q = null } = {}) {
    const searchPattern = q ? `%${escapeLike(q)}%` : null;
    const { rows } = await this.pool.query(
      `SELECT id, category, question, answer, sort_order, is_published, created_by, updated_by, created_at, updated_at
       FROM identity.faqs
       WHERE ($1::boolean = false OR is_published = true)
         AND ($2::text IS NULL OR category = $2)
         AND ($3::text IS NULL OR question ILIKE $3 ESCAPE '\\' OR answer ILIKE $3 ESCAPE '\\')
       ORDER BY sort_order ASC, created_at ASC, id ASC`,
      [onlyPublished, category, searchPattern],
    );
    return rows;
  }

  async listAdminFaqs({ category = null, published = null, q = null } = {}) {
    const searchPattern = q ? `%${escapeLike(q)}%` : null;
    const { rows } = await this.pool.query(
      `SELECT id, category, question, answer, sort_order, is_published, created_by, updated_by, created_at, updated_at
       FROM identity.faqs
       WHERE ($1::text IS NULL OR category = $1)
         AND ($2::boolean IS NULL OR is_published = $2)
         AND ($3::text IS NULL OR question ILIKE $3 ESCAPE '\\' OR answer ILIKE $3 ESCAPE '\\')
       ORDER BY sort_order ASC, created_at ASC, id ASC`,
      [category, published, searchPattern],
    );
    return rows;
  }

  async createFaq({ category, question, answer, sortOrder = 0, isPublished = true }, { actorId = null, requestId = null } = {}) {
    return this.transaction(async (db) => {
      const { rows: [created] } = await db.query(
        `INSERT INTO identity.faqs (category, question, answer, sort_order, is_published, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $6)
         RETURNING id, category, question, answer, sort_order, is_published, created_by, updated_by, created_at, updated_at`,
        [category, question, answer, sortOrder, isPublished, actorId],
      );

      await this.insertAuditLog(db, {
        actorId,
        action: 'FAQ_CREATED',
        targetType: 'faq',
        targetId: created.id,
        requestId,
        metadata: { category, is_published: isPublished },
      });

      return created;
    });
  }

  async updateFaq(id, patch, { actorId = null, requestId = null } = {}) {
    return this.transaction(async (db) => {
      const { rows: [existing] } = await db.query(
        `SELECT * FROM identity.faqs WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!existing) return null;

      const assignments = ['updated_at = now()', 'updated_by = $2'];
      const values = [id, actorId];
      const mapping = {
        category: 'category',
        question: 'question',
        answer: 'answer',
        sort_order: 'sort_order',
        is_published: 'is_published',
      };
      const changedFields = [];
      for (const [field, column] of Object.entries(mapping)) {
        if (Object.prototype.hasOwnProperty.call(patch, field) && patch[field] !== undefined) {
          values.push(patch[field]);
          assignments.push(`${column} = $${values.length}`);
          changedFields.push(field);
        }
      }

      const { rows: [updated] } = await db.query(
        `UPDATE identity.faqs SET ${assignments.join(', ')}
         WHERE id = $1
         RETURNING id, category, question, answer, sort_order, is_published, created_by, updated_by, created_at, updated_at`,
        values,
      );

      await this.insertAuditLog(db, {
        actorId,
        action: 'FAQ_UPDATED',
        targetType: 'faq',
        targetId: id,
        requestId,
        metadata: { changed_fields: changedFields, is_published: updated.is_published },
      });

      return updated;
    });
  }

  async deleteFaq(id, { actorId = null, requestId = null } = {}) {
    return this.transaction(async (db) => {
      const { rows: [deleted] } = await db.query(
        `DELETE FROM identity.faqs WHERE id = $1 RETURNING id, category`,
        [id],
      );
      if (!deleted) return null;

      await this.insertAuditLog(db, {
        actorId,
        action: 'FAQ_DELETED',
        targetType: 'faq',
        targetId: id,
        requestId,
        metadata: { category: deleted.category },
      });

      return deleted;
    });
  }

  async listContents({ onlyPublished = true, contentType = null } = {}) {
    const { rows } = await this.pool.query(
      `SELECT id, slug, content_type, title, summary, body, sort_order, is_published, updated_by, created_at, updated_at
       FROM identity.website_contents
       WHERE ($1::boolean = false OR is_published = true)
         AND ($2::text IS NULL OR content_type = $2)
       ORDER BY sort_order ASC, created_at ASC, id ASC`,
      [onlyPublished, contentType],
    );
    return rows;
  }

  async createContent(
    { slug, contentType = 'POLICY', title, summary = '', body, sortOrder = 0, isPublished = true },
    { actorId = null, requestId = null } = {},
  ) {
    return this.transaction(async (db) => {
      let inserted;
      try {
        const result = await db.query(
          `INSERT INTO identity.website_contents
             (slug, content_type, title, summary, body, sort_order, is_published, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, slug, content_type, title, summary, body, sort_order, is_published, updated_by, created_at, updated_at`,
          [slug, contentType, title, summary, body, sortOrder, isPublished, actorId],
        );
        inserted = result.rows[0];
      } catch (error) {
        if (error.code === '23505') return { outcome: 'SLUG_EXISTS' };
        throw error;
      }

      await this.insertAuditLog(db, {
        actorId,
        action: 'CONTENT_CREATED',
        targetType: 'website_content',
        targetId: inserted.id,
        requestId,
        metadata: { slug: inserted.slug, content_type: inserted.content_type, is_published: inserted.is_published },
      });

      return { outcome: 'OK', content: inserted };
    });
  }

  async updateContent(id, patch, { actorId = null, requestId = null } = {}) {
    return this.transaction(async (db) => {
      const { rows: [existing] } = await db.query(
        `SELECT * FROM identity.website_contents WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!existing) return { outcome: 'NOT_FOUND' };

      const assignments = ['updated_at = now()', 'updated_by = $2'];
      const values = [id, actorId];
      const mapping = {
        content_type: 'content_type',
        title: 'title',
        summary: 'summary',
        body: 'body',
        sort_order: 'sort_order',
        is_published: 'is_published',
      };
      const changedFields = [];
      for (const [field, column] of Object.entries(mapping)) {
        if (Object.prototype.hasOwnProperty.call(patch, field) && patch[field] !== undefined) {
          values.push(patch[field]);
          assignments.push(`${column} = $${values.length}`);
          changedFields.push(field);
        }
      }

      const { rows: [updated] } = await db.query(
        `UPDATE identity.website_contents SET ${assignments.join(', ')}
         WHERE id = $1
         RETURNING id, slug, content_type, title, summary, body, sort_order, is_published, updated_by, created_at, updated_at`,
        values,
      );

      await this.insertAuditLog(db, {
        actorId,
        action: 'CONTENT_UPDATED',
        targetType: 'website_content',
        targetId: id,
        requestId,
        metadata: { slug: updated.slug, changed_fields: changedFields, is_published: updated.is_published },
      });

      return { outcome: 'OK', content: updated };
    });
  }
}
