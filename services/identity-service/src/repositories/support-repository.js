import { normalizeRole } from '../config/rbac.js';
import { sanitizeAuditMetadata } from '../utils/audit.js';

function escapeLike(value) {
  return value.replace(/[%_\\]/g, '\\$&');
}

function mapTicketRow(row) {
  if (!row) return null;
  const { total_count: _total, ...rest } = row;
  return {
    ...rest,
    channel: rest.channel ?? 'TICKET',
    message_count: rest.message_count !== undefined ? Number(rest.message_count) : undefined,
    unread_count: rest.unread_count !== undefined ? Number(rest.unread_count) : 0,
  };
}

function mapMessageRow(row) {
  if (!row) return null;
  return {
    ...row,
    sender_role: row.sender_role ? (normalizeRole(row.sender_role) ?? row.sender_role) : row.sender_role,
  };
}

function mapHistoryRow(row) {
  if (!row) return null;
  return {
    ...row,
    actor_role: row.actor_role ? (normalizeRole(row.actor_role) ?? row.actor_role) : null,
  };
}

export class SupportRepository {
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

  async createTicket({
    ticketCode,
    customerId,
    category,
    priority,
    bookingCode = null,
    channel = 'TICKET',
    subject,
    description,
    initialMessage = null,
    clientMessageId = null,
    requestId = null,
  }) {
    return this.transaction(async (db) => {
      const { rows: [inserted] } = await db.query(
        `INSERT INTO identity.support_tickets
           (ticket_code, customer_id, category, priority, booking_code, channel, subject, description, status, last_message_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'OPEN', now())
         RETURNING *`,
        [ticketCode, customerId, category, priority, bookingCode, channel, subject, description],
      );

      if (initialMessage) {
        const { rows: [msg] } = await db.query(
          `INSERT INTO identity.support_ticket_messages
             (ticket_id, sender_id, sender_role, body, client_message_id)
           VALUES ($1, $2, 'CUSTOMER', $3, $4)
           RETURNING created_at`,
          [inserted.id, customerId, initialMessage, clientMessageId],
        );
        await db.query(
          `INSERT INTO identity.support_ticket_reads (ticket_id, user_id, last_read_at)
           VALUES ($1, $2, $3)
           ON CONFLICT (ticket_id, user_id) DO UPDATE SET last_read_at = EXCLUDED.last_read_at`,
          [inserted.id, customerId, msg?.created_at ?? new Date().toISOString()],
        );
      } else {
        await db.query(
          `INSERT INTO identity.support_ticket_reads (ticket_id, user_id, last_read_at)
           VALUES ($1, $2, now())
           ON CONFLICT (ticket_id, user_id) DO NOTHING`,
          [inserted.id, customerId],
        );
      }

      await db.query(
        `INSERT INTO identity.support_ticket_history
           (ticket_id, actor_id, action, from_status, to_status, note)
         VALUES ($1, $2, 'TICKET_CREATED', NULL, 'OPEN', $3)`,
        [inserted.id, customerId, channel === 'LIVE_CHAT' ? 'Live Chat · ' + category : `Phân loại: ${category}`],
      );

      await this.insertAuditLog(db, {
        actorId: customerId,
        action: 'SUPPORT_TICKET_CREATED',
        targetType: 'support_ticket',
        targetId: inserted.id,
        requestId,
        metadata: { ticket_code: inserted.ticket_code, category, priority, channel },
      });

      return this.getTicketDetailInTx(inserted.id, db, customerId);
    });
  }

  async findByIdWithMeta(ticketId, db = this.pool, viewerId = null) {
    const { rows } = await db.query(
      `SELECT t.*,
              c.full_name AS customer_name,
              c.email AS customer_email,
              a.full_name AS assigned_to_name,
              a.email AS assigned_to_email,
              (SELECT count(*)::int FROM identity.support_ticket_messages m WHERE m.ticket_id = t.id) AS message_count,
              (SELECT m.body FROM identity.support_ticket_messages m WHERE m.ticket_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_preview,
              CASE
                WHEN $2::uuid IS NULL THEN 0
                ELSE (
                  SELECT count(*)::int
                  FROM identity.support_ticket_messages m
                  WHERE m.ticket_id = t.id
                    AND m.sender_id <> $2::uuid
                    AND m.created_at > COALESCE(
                      (SELECT r.last_read_at FROM identity.support_ticket_reads r WHERE r.ticket_id = t.id AND r.user_id = $2::uuid),
                      '-infinity'::timestamptz
                    )
                )
              END AS unread_count
       FROM identity.support_tickets t
       JOIN identity.users c ON c.id = t.customer_id
       LEFT JOIN identity.users a ON a.id = t.assigned_to
       WHERE t.id = $1`,
      [ticketId, viewerId],
    );
    return mapTicketRow(rows[0]);
  }

  async getTicketDetail(ticketId, viewerId = null) {
    const ticket = await this.findByIdWithMeta(ticketId, this.pool, viewerId);
    if (!ticket) return null;

    const [messagesResult, historyResult] = await Promise.all([
      this.pool.query(
        `SELECT m.id, m.ticket_id, m.sender_id, m.sender_role, m.body, m.client_message_id, m.created_at,
                u.full_name AS sender_name, u.email AS sender_email
         FROM identity.support_ticket_messages m
         JOIN identity.users u ON u.id = m.sender_id
         WHERE m.ticket_id = $1
         ORDER BY m.created_at ASC, m.id ASC`,
        [ticketId],
      ),
      this.pool.query(
        `SELECT h.id, h.ticket_id, h.actor_id, h.action, h.from_status, h.to_status, h.note, h.created_at,
                u.full_name AS actor_name, u.email AS actor_email, u.role AS actor_role
         FROM identity.support_ticket_history h
         LEFT JOIN identity.users u ON u.id = h.actor_id
         WHERE h.ticket_id = $1
         ORDER BY h.created_at ASC, h.id ASC`,
        [ticketId],
      ),
    ]);

    return {
      ...ticket,
      messages: messagesResult.rows.map(mapMessageRow),
      history: historyResult.rows.map(mapHistoryRow),
    };
  }

  async listTickets({
    customerId = null,
    viewerId = null,
    channel = null,
    status = null,
    category = null,
    priority = null,
    assignedTo = null,
    unassignedOnly = false,
    unreadOnly = false,
    q = null,
    page = 1,
    limit = 20,
  } = {}) {
    const searchPattern = q ? `%${escapeLike(q)}%` : null;
    const effectiveViewerId = viewerId ?? customerId ?? null;
    const { rows } = await this.pool.query(
      `SELECT t.*,
              c.full_name AS customer_name,
              c.email AS customer_email,
              a.full_name AS assigned_to_name,
              a.email AS assigned_to_email,
              (SELECT count(*)::int FROM identity.support_ticket_messages m WHERE m.ticket_id = t.id) AS message_count,
              (SELECT m.body FROM identity.support_ticket_messages m WHERE m.ticket_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_preview,
              CASE
                WHEN $10::uuid IS NULL THEN 0
                ELSE (
                  SELECT count(*)::int
                  FROM identity.support_ticket_messages m
                  WHERE m.ticket_id = t.id
                    AND m.sender_id <> $10::uuid
                    AND m.created_at > COALESCE(
                      (SELECT r.last_read_at FROM identity.support_ticket_reads r WHERE r.ticket_id = t.id AND r.user_id = $10::uuid),
                      '-infinity'::timestamptz
                    )
                )
              END AS unread_count,
              count(*) OVER()::int AS total_count
       FROM identity.support_tickets t
       JOIN identity.users c ON c.id = t.customer_id
       LEFT JOIN identity.users a ON a.id = t.assigned_to
       WHERE ($1::uuid IS NULL OR t.customer_id = $1)
         AND ($2::text IS NULL OR t.status = $2)
         AND ($3::text IS NULL OR t.category = $3)
         AND ($4::text IS NULL OR t.priority = $4)
         AND ($5::uuid IS NULL OR t.assigned_to = $5)
         AND ($6::boolean = false OR t.assigned_to IS NULL)
         AND ($11::text IS NULL OR t.channel = $11)
         AND (
           $7::text IS NULL
           OR t.ticket_code ILIKE $7 ESCAPE '\\'
           OR t.subject ILIKE $7 ESCAPE '\\'
           OR COALESCE(t.booking_code, '') ILIKE $7 ESCAPE '\\'
           OR c.full_name ILIKE $7 ESCAPE '\\'
           OR c.email ILIKE $7 ESCAPE '\\'
         )
         AND (
           $12::boolean = false
           OR $10::uuid IS NULL
           OR EXISTS (
             SELECT 1 FROM identity.support_ticket_messages um
             WHERE um.ticket_id = t.id
               AND um.sender_id <> $10::uuid
               AND um.created_at > COALESCE(
                 (SELECT ur.last_read_at FROM identity.support_ticket_reads ur WHERE ur.ticket_id = t.id AND ur.user_id = $10::uuid),
                 '-infinity'::timestamptz
               )
           )
         )
       ORDER BY
         CASE t.status
           WHEN 'OPEN' THEN 1
           WHEN 'IN_PROGRESS' THEN 2
           WHEN 'RESOLVED' THEN 3
           ELSE 4
         END ASC,
         COALESCE(t.last_message_at, t.updated_at, t.created_at) DESC,
         t.created_at DESC
       LIMIT $8 OFFSET $9`,
      [
        customerId,
        status,
        category,
        priority,
        assignedTo,
        unassignedOnly,
        searchPattern,
        limit,
        (page - 1) * limit,
        effectiveViewerId,
        channel,
        unreadOnly,
      ],
    );

    return {
      tickets: rows.map(mapTicketRow),
      total: rows[0]?.total_count ?? 0,
    };
  }

  async getUnreadSummary({ customerId = null, viewerId }) {
    const { rows: [row] } = await this.pool.query(
      `SELECT
         COALESCE(SUM(t_unread.cnt), 0)::int AS unread_messages,
         COUNT(*) FILTER (WHERE t_unread.cnt > 0)::int AS unread_tickets
       FROM (
         SELECT t.id,
                (
                  SELECT count(*)::int
                  FROM identity.support_ticket_messages m
                  WHERE m.ticket_id = t.id
                    AND m.sender_id <> $1::uuid
                    AND m.created_at > COALESCE(
                      (SELECT r.last_read_at FROM identity.support_ticket_reads r WHERE r.ticket_id = t.id AND r.user_id = $1::uuid),
                      '-infinity'::timestamptz
                    )
                ) AS cnt
         FROM identity.support_tickets t
         WHERE ($2::uuid IS NULL OR t.customer_id = $2::uuid)
           AND t.status <> 'CLOSED'
       ) t_unread`,
      [viewerId, customerId],
    );
    return {
      unread_messages: Number(row?.unread_messages ?? 0),
      unread_tickets: Number(row?.unread_tickets ?? 0),
    };
  }

  async markRead(ticketId, userId) {
    await this.pool.query(
      `INSERT INTO identity.support_ticket_reads (ticket_id, user_id, last_read_at)
       VALUES ($1, $2, now())
       ON CONFLICT (ticket_id, user_id) DO UPDATE
         SET last_read_at = GREATEST(identity.support_ticket_reads.last_read_at, EXCLUDED.last_read_at)`,
      [ticketId, userId],
    );
  }

  async listMessagesAfter(ticketId, { after = null } = {}) {
    const { rows } = await this.pool.query(
      `SELECT m.id, m.ticket_id, m.sender_id, m.sender_role, m.body, m.client_message_id, m.created_at,
              u.full_name AS sender_name, u.email AS sender_email
       FROM identity.support_ticket_messages m
       JOIN identity.users u ON u.id = m.sender_id
       WHERE m.ticket_id = $1
         AND ($2::timestamptz IS NULL OR m.created_at > $2::timestamptz)
       ORDER BY m.created_at ASC, m.id ASC
       LIMIT 200`,
      [ticketId, after],
    );
    return rows.map(mapMessageRow);
  }

  async claimTicket(ticketId, { assigneeId, actorId, note = null, requestId = null }) {
    return this.transaction(async (db) => {
      const { rows: [ticket] } = await db.query(
        `SELECT * FROM identity.support_tickets WHERE id = $1 FOR UPDATE`,
        [ticketId],
      );
      if (!ticket) return { outcome: 'NOT_FOUND' };
      if (ticket.status === 'CLOSED') return { outcome: 'TICKET_CLOSED' };

      const fromStatus = ticket.status;
      const toStatus = ticket.status === 'OPEN' ? 'IN_PROGRESS' : ticket.status;

      await db.query(
        `UPDATE identity.support_tickets
         SET assigned_to = $2,
             status = $3,
             updated_at = now()
         WHERE id = $1`,
        [ticketId, assigneeId, toStatus],
      );

      await db.query(
        `INSERT INTO identity.support_ticket_history
           (ticket_id, actor_id, action, from_status, to_status, note)
         VALUES ($1, $2, 'TICKET_CLAIMED', $3, $4, $5)`,
        [ticketId, actorId, fromStatus, toStatus, note || 'Nhân viên hỗ trợ đã tiếp nhận yêu cầu'],
      );

      await this.insertAuditLog(db, {
        actorId,
        action: 'SUPPORT_TICKET_CLAIMED',
        targetType: 'support_ticket',
        targetId: ticketId,
        requestId,
        metadata: { ticket_code: ticket.ticket_code, assignee_id: assigneeId, from_status: fromStatus, to_status: toStatus },
      });

      return { outcome: 'OK', ticket: await this.getTicketDetailInTx(ticketId, db) };
    });
  }

  async addMessage(
    ticketId,
    { senderId, senderRole, body, clientMessageId = null, autoClaimIfOpen = false, requestId = null },
  ) {
    return this.transaction(async (db) => {
      const { rows: [ticket] } = await db.query(
        `SELECT * FROM identity.support_tickets WHERE id = $1 FOR UPDATE`,
        [ticketId],
      );
      if (!ticket) return { outcome: 'NOT_FOUND' };
      if (ticket.status === 'CLOSED') return { outcome: 'TICKET_CLOSED' };

      if (clientMessageId) {
        const { rows: [existingMessage] } = await db.query(
          `SELECT m.id, m.ticket_id, m.sender_id, m.sender_role, m.body, m.client_message_id, m.created_at,
                  u.full_name AS sender_name, u.email AS sender_email
           FROM identity.support_ticket_messages m
           JOIN identity.users u ON u.id = m.sender_id
           WHERE m.ticket_id = $1 AND m.sender_id = $2 AND m.client_message_id = $3`,
          [ticketId, senderId, clientMessageId],
        );
        if (existingMessage) {
          return {
            outcome: 'OK',
            deduplicated: true,
            message: mapMessageRow(existingMessage),
            ticket: await this.getTicketDetailInTx(ticketId, db, senderId),
          };
        }
      }

      const { rows: [message] } = await db.query(
        `INSERT INTO identity.support_ticket_messages (ticket_id, sender_id, sender_role, body, client_message_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, ticket_id, sender_id, sender_role, body, client_message_id, created_at`,
        [ticketId, senderId, senderRole, body, clientMessageId],
      );

      const isStaffSender = senderRole !== 'CUSTOMER';
      let nextStatus = ticket.status;
      let nextAssignedTo = ticket.assigned_to;

      if (isStaffSender && autoClaimIfOpen && ticket.status === 'OPEN') {
        nextStatus = 'IN_PROGRESS';
        nextAssignedTo = ticket.assigned_to ?? senderId;
      }

      await db.query(
        `UPDATE identity.support_tickets
         SET status = $2,
             assigned_to = $3,
             last_message_at = now(),
             updated_at = now()
         WHERE id = $1`,
        [ticketId, nextStatus, nextAssignedTo],
      );

      await db.query(
        `INSERT INTO identity.support_ticket_reads (ticket_id, user_id, last_read_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (ticket_id, user_id) DO UPDATE
           SET last_read_at = GREATEST(identity.support_ticket_reads.last_read_at, EXCLUDED.last_read_at)`,
        [ticketId, senderId, message.created_at],
      );

      await db.query(
        `INSERT INTO identity.support_ticket_history
           (ticket_id, actor_id, action, from_status, to_status, note)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          ticketId,
          senderId,
          isStaffSender ? 'STAFF_REPLIED' : 'CUSTOMER_REPLIED',
          ticket.status,
          nextStatus,
          body.slice(0, 140),
        ],
      );

      if (isStaffSender && ticket.status !== nextStatus) {
        await this.insertAuditLog(db, {
          actorId: senderId,
          action: 'SUPPORT_TICKET_STATUS_UPDATED',
          targetType: 'support_ticket',
          targetId: ticketId,
          requestId,
          metadata: { ticket_code: ticket.ticket_code, from_status: ticket.status, to_status: nextStatus },
        });
      }

      const { rows: [sender] } = await db.query(
        `SELECT full_name, email FROM identity.users WHERE id = $1`,
        [senderId],
      );

      return {
        outcome: 'OK',
        deduplicated: false,
        message: mapMessageRow({
          ...message,
          sender_name: sender?.full_name ?? null,
          sender_email: sender?.email ?? null,
        }),
        ticket: await this.getTicketDetailInTx(ticketId, db, senderId),
      };
    });
  }

  async updateStatus(ticketId, { actorId, status, category = null, priority = null, resolutionNote = null, note = null, requestId = null }) {
    return this.transaction(async (db) => {
      const { rows: [ticket] } = await db.query(
        `SELECT * FROM identity.support_tickets WHERE id = $1 FOR UPDATE`,
        [ticketId],
      );
      if (!ticket) return { outcome: 'NOT_FOUND' };

      const statusChanged = status && status !== ticket.status;
      const categoryChanged = category && category !== ticket.category;
      const priorityChanged = priority && priority !== ticket.priority;

      if (!statusChanged && !categoryChanged && !priorityChanged && resolutionNote === null) {
        return { outcome: 'NO_CHANGES', ticket: await this.getTicketDetailInTx(ticketId, db) };
      }

      const nextStatus = status ?? ticket.status;
      const nextCategory = category ?? ticket.category;
      const nextPriority = priority ?? ticket.priority;
      const nextResolutionNote = resolutionNote !== null ? resolutionNote : ticket.resolution_note;

      await db.query(
        `UPDATE identity.support_tickets
         SET status = $2,
             category = $3,
             priority = $4,
             resolution_note = $5,
             resolved_at = CASE WHEN $2 = 'RESOLVED' AND resolved_at IS NULL THEN now() ELSE resolved_at END,
             closed_at = CASE WHEN $2 = 'CLOSED' THEN now() WHEN $2 <> 'CLOSED' THEN NULL ELSE closed_at END,
             updated_at = now()
         WHERE id = $1`,
        [ticketId, nextStatus, nextCategory, nextPriority, nextResolutionNote],
      );

      const historyNoteParts = [];
      if (categoryChanged) historyNoteParts.push(`Phân loại: ${ticket.category} → ${nextCategory}`);
      if (priorityChanged) historyNoteParts.push(`Mức độ: ${ticket.priority} → ${nextPriority}`);
      if (note) historyNoteParts.push(note);
      else if (resolutionNote && nextStatus === 'RESOLVED') historyNoteParts.push(resolutionNote);

      await db.query(
        `INSERT INTO identity.support_ticket_history
           (ticket_id, actor_id, action, from_status, to_status, note)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          ticketId,
          actorId,
          statusChanged ? 'STATUS_CHANGED' : 'TICKET_UPDATED',
          ticket.status,
          nextStatus,
          historyNoteParts.join(' · ') || null,
        ],
      );

      await this.insertAuditLog(db, {
        actorId,
        action: statusChanged ? 'SUPPORT_TICKET_STATUS_UPDATED' : 'SUPPORT_TICKET_UPDATED',
        targetType: 'support_ticket',
        targetId: ticketId,
        requestId,
        metadata: {
          ticket_code: ticket.ticket_code,
          from_status: ticket.status,
          to_status: nextStatus,
          category: nextCategory,
          priority: nextPriority,
        },
      });

      return { outcome: 'OK', ticket: await this.getTicketDetailInTx(ticketId, db) };
    });
  }

  async getTicketDetailInTx(ticketId, db, viewerId = null) {
    const ticket = await this.findByIdWithMeta(ticketId, db, viewerId);
    if (!ticket) return null;
    const [messagesResult, historyResult] = await Promise.all([
      db.query(
        `SELECT m.id, m.ticket_id, m.sender_id, m.sender_role, m.body, m.client_message_id, m.created_at,
                u.full_name AS sender_name, u.email AS sender_email
         FROM identity.support_ticket_messages m
         JOIN identity.users u ON u.id = m.sender_id
         WHERE m.ticket_id = $1
         ORDER BY m.created_at ASC, m.id ASC`,
        [ticketId],
      ),
      db.query(
        `SELECT h.id, h.ticket_id, h.actor_id, h.action, h.from_status, h.to_status, h.note, h.created_at,
                u.full_name AS actor_name, u.email AS actor_email, u.role AS actor_role
         FROM identity.support_ticket_history h
         LEFT JOIN identity.users u ON u.id = h.actor_id
         WHERE h.ticket_id = $1
         ORDER BY h.created_at ASC, h.id ASC`,
        [ticketId],
      ),
    ]);
    return {
      ...ticket,
      messages: messagesResult.rows.map(mapMessageRow),
      history: historyResult.rows.map(mapHistoryRow),
    };
  }
}
