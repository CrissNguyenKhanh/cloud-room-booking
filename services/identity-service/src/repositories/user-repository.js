import { normalizeRole, STAFF_ROLES } from '../config/rbac.js';
import { sanitizeAuditMetadata } from '../utils/audit.js';

const PUBLIC_USER_COLUMNS = `id, email, full_name, phone, avatar_url, preferred_language, role, status, created_at, updated_at`;

const SORT_SQL = Object.freeze({
  created_at_desc: 'created_at DESC, id DESC',
  created_at_asc: 'created_at ASC, id ASC',
  full_name_asc: 'lower(full_name) ASC, created_at DESC',
  email_asc: 'lower(email) ASC, created_at DESC',
});

function toPublicUser(row) {
  if (!row) return null;
  const {
    password_hash: _passwordHash,
    session_version: _sessionVersion,
    password_updated_at: _passwordUpdatedAt,
    last_login_at: _lastLoginAt,
    avatar_public_id: _avatarPublicId,
    total_count: _totalCount,
    ...rest
  } = row;
  return {
    ...rest,
    phone: rest.phone ?? null,
    avatar_url: rest.avatar_url ?? null,
    preferred_language: rest.preferred_language ?? 'vi',
    role: normalizeRole(rest.role) ?? rest.role,
  };
}

function escapeLike(value) {
  return value.replace(/[%_\\]/g, '\\$&');
}

export class UserRepository {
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
    const { rows } = await db.query(
      `INSERT INTO identity.audit_logs (actor_id, action, target_type, target_id, request_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, actor_id, action, target_type, target_id, request_id, metadata, created_at`,
      [actorId, action, targetType, targetId ? String(targetId) : null, requestId, JSON.stringify(safeMetadata)],
    );
    return rows[0];
  }

  async create({ email, passwordHash, fullName, role = 'CUSTOMER', phone = null, preferredLanguage = 'vi' }) {
    try {
      const { rows } = await this.pool.query(
        `INSERT INTO identity.users (email, password_hash, full_name, role, phone, preferred_language)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${PUBLIC_USER_COLUMNS}`,
        [email, passwordHash, fullName, role, phone, preferredLanguage],
      );
      return toPublicUser(rows[0]);
    } catch (error) {
      if (error.code === '23505') return null;
      throw error;
    }
  }

  async findByEmail(email) {
    const { rows } = await this.pool.query(
      `SELECT id, email, password_hash, full_name, phone, avatar_url, preferred_language,
              role, status, session_version, password_updated_at, last_login_at, created_at, updated_at
       FROM identity.users WHERE email = $1`,
      [email],
    );
    return rows[0] || null;
  }

  async findPublicById(id) {
    const { rows } = await this.pool.query(
      `SELECT ${PUBLIC_USER_COLUMNS} FROM identity.users WHERE id = $1`,
      [id],
    );
    return toPublicUser(rows[0]);
  }

  async findAuthStateById(id) {
    const { rows } = await this.pool.query(
      `SELECT id, role, status, session_version FROM identity.users WHERE id = $1`,
      [id],
    );
    return rows[0] || null;
  }

  async listActiveStaffByRoles(roles = ['HOUSEKEEPING']) {
    const allowed = [...new Set(roles.map((r) => normalizeRole(r)).filter(Boolean))];
    if (allowed.length === 0) return [];
    const { rows } = await this.pool.query(
      `SELECT id, full_name, role
       FROM identity.users
       WHERE status = 'ACTIVE' AND UPPER(role) = ANY($1::text[])
       ORDER BY lower(full_name) ASC, id ASC`,
      [allowed],
    );
    return rows.map((row) => ({
      id: row.id,
      full_name: row.full_name,
      role: normalizeRole(row.role) ?? row.role,
    }));
  }

  async findCredentialsById(id) {
    const { rows } = await this.pool.query(
      `SELECT id, email, password_hash, role, status, session_version, avatar_url, avatar_public_id
       FROM identity.users WHERE id = $1`,
      [id],
    );
    return rows[0] || null;
  }

  async touchLastLogin(id) {
    await this.pool.query('UPDATE identity.users SET last_login_at = now() WHERE id = $1', [id]);
  }

  async updateProfile(id, patch) {
    const assignments = [];
    const values = [id];
    const allowedColumns = {
      full_name: 'full_name',
      phone: 'phone',
      avatar_url: 'avatar_url',
      preferred_language: 'preferred_language',
    };

    for (const [field, column] of Object.entries(allowedColumns)) {
      if (Object.prototype.hasOwnProperty.call(patch, field) && patch[field] !== undefined) {
        values.push(patch[field]);
        assignments.push(`${column} = $${values.length}`);
        if (field === 'avatar_url') {
          assignments.push('avatar_public_id = NULL');
        }
      }
    }

    if (assignments.length === 0) {
      return this.findPublicById(id);
    }

    assignments.push('updated_at = now()');
    const { rows } = await this.pool.query(
      `UPDATE identity.users SET ${assignments.join(', ')}
       WHERE id = $1
       RETURNING ${PUBLIC_USER_COLUMNS}`,
      values,
    );
    return toPublicUser(rows[0]);
  }

  async updateAvatar(id, { avatarUrl, avatarPublicId = null }, { actorId = id, requestId = null } = {}) {
    return this.transaction(async (db) => {
      const { rows: [current] } = await db.query(
        `SELECT id, avatar_public_id FROM identity.users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!current) return null;

      const { rows: [updated] } = await db.query(
        `UPDATE identity.users
         SET avatar_url = $2,
             avatar_public_id = $3,
             updated_at = now()
         WHERE id = $1
         RETURNING ${PUBLIC_USER_COLUMNS}`,
        [id, avatarUrl, avatarPublicId],
      );

      await this.insertAuditLog(db, {
        actorId,
        action: avatarUrl ? 'USER_AVATAR_UPDATED' : 'USER_AVATAR_REMOVED',
        targetType: 'user',
        targetId: id,
        requestId,
        metadata: { has_avatar: Boolean(avatarUrl) },
      });

    return {
      user: toPublicUser(updated),
      previousAvatarPublicId: current.avatar_public_id ?? null,
    };
  });
}

  async authenticateGoogleIdentity({ sub, email, emailVerified = true, fullName, avatarUrl = null, requestId = null }) {
    if (!emailVerified) {
      return { outcome: 'EMAIL_NOT_VERIFIED' };
    }
    const normalizedEmail = email.trim().toLowerCase();

    return this.transaction(async (db) => {
      const { rows: [linkedIdentity] } = await db.query(
        `SELECT oi.id AS oauth_id, oi.user_id, u.id, u.email, u.full_name, u.phone, u.avatar_url,
                u.preferred_language, u.role, u.status, u.session_version, u.created_at, u.updated_at
         FROM identity.oauth_identities oi
         JOIN identity.users u ON u.id = oi.user_id
         WHERE oi.provider = 'google' AND oi.provider_user_id = $1
         FOR UPDATE OF u`,
        [sub],
      );

      if (linkedIdentity) {
        if (linkedIdentity.status !== 'ACTIVE') {
          return { outcome: 'ACCOUNT_LOCKED' };
        }
        await db.query(
          `UPDATE identity.oauth_identities
           SET email = $2,
               email_verified = true,
               last_login_at = now(),
               updated_at = now()
           WHERE id = $1`,
          [linkedIdentity.oauth_id, normalizedEmail],
        );
        await db.query(`UPDATE identity.users SET last_login_at = now() WHERE id = $1`, [linkedIdentity.user_id]);
        await this.insertAuditLog(db, {
          actorId: linkedIdentity.user_id,
          action: 'USER_GOOGLE_LOGIN',
          targetType: 'user',
          targetId: linkedIdentity.user_id,
          requestId,
          metadata: { provider: 'google', linked: true },
        });
        return {
          outcome: 'OK',
          isNewUser: false,
          user: {
            ...toPublicUser(linkedIdentity),
            session_version: Number(linkedIdentity.session_version ?? 1),
          },
        };
      }

      const { rows: [existingUser] } = await db.query(
        `SELECT id, email, full_name, phone, avatar_url, preferred_language,
                role, status, session_version, created_at, updated_at
         FROM identity.users
         WHERE email = $1
         FOR UPDATE`,
        [normalizedEmail],
      );

      if (existingUser) {
        if (existingUser.status !== 'ACTIVE') {
          return { outcome: 'ACCOUNT_LOCKED' };
        }
        const normalizedRole = normalizeRole(existingUser.role) ?? existingUser.role;
        if (normalizedRole !== 'CUSTOMER') {
          return { outcome: 'OAUTH_STAFF_LINK_FORBIDDEN' };
        }

        const { rows: existingOAuthRows } = await db.query(
          `SELECT id, provider_user_id FROM identity.oauth_identities
           WHERE user_id = $1 AND provider = 'google'`,
          [existingUser.id],
        );
        if (existingOAuthRows.length > 0 && existingOAuthRows[0].provider_user_id !== sub) {
          return { outcome: 'OAUTH_ACCOUNT_CONFLICT' };
        }

        await db.query(
          `INSERT INTO identity.oauth_identities
             (user_id, provider, provider_user_id, email, email_verified, last_login_at)
           VALUES ($1, 'google', $2, $3, true, now())`,
          [existingUser.id, sub, normalizedEmail],
        );

        const nextAvatarUrl = existingUser.avatar_url || avatarUrl || null;
        const { rows: [updated] } = await db.query(
          `UPDATE identity.users
           SET avatar_url = COALESCE(avatar_url, $2),
               last_login_at = now(),
               updated_at = now()
           WHERE id = $1
           RETURNING ${PUBLIC_USER_COLUMNS}, session_version`,
          [existingUser.id, nextAvatarUrl],
        );

        await this.insertAuditLog(db, {
          actorId: existingUser.id,
          action: 'USER_GOOGLE_LINKED',
          targetType: 'user',
          targetId: existingUser.id,
          requestId,
          metadata: { provider: 'google' },
        });

        return {
          outcome: 'OK',
          isNewUser: false,
          user: {
            ...toPublicUser(updated),
            session_version: Number(updated.session_version ?? 1),
          },
        };
      }

      const { rows: [created] } = await db.query(
        `INSERT INTO identity.users
           (email, password_hash, full_name, avatar_url, auth_provider, role, status, last_login_at)
         VALUES ($1, NULL, $2, $3, 'google', 'CUSTOMER', 'ACTIVE', now())
         RETURNING ${PUBLIC_USER_COLUMNS}, session_version`,
        [normalizedEmail, fullName.trim().slice(0, 100), avatarUrl],
      );

      await db.query(
        `INSERT INTO identity.oauth_identities
           (user_id, provider, provider_user_id, email, email_verified, last_login_at)
         VALUES ($1, 'google', $2, $3, true, now())`,
        [created.id, sub, normalizedEmail],
      );

      await this.insertAuditLog(db, {
        actorId: created.id,
        action: 'USER_GOOGLE_REGISTERED',
        targetType: 'user',
        targetId: created.id,
        requestId,
        metadata: { provider: 'google', role: 'CUSTOMER' },
      });

      return {
        outcome: 'OK',
        isNewUser: true,
        user: {
          ...toPublicUser(created),
          session_version: Number(created.session_version ?? 1),
        },
      };
    });
  }

  async createPasswordResetToken(userId, { tokenHash, expiresAt, requestedIp = null, requestId = null } = {}) {
    return this.transaction(async (db) => {
      await db.query(
        `UPDATE identity.password_reset_tokens
         SET used_at = now()
         WHERE user_id = $1 AND used_at IS NULL`,
        [userId],
      );

      await db.query(
        `INSERT INTO identity.password_reset_tokens (user_id, token_hash, expires_at, requested_ip)
         VALUES ($1, $2, $3, $4)`,
        [userId, tokenHash, expiresAt, requestedIp],
      );

      await this.insertAuditLog(db, {
        actorId: userId,
        action: 'PASSWORD_RESET_REQUESTED',
        targetType: 'user',
        targetId: userId,
        requestId,
        metadata: { ttl_expires_at: expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt },
      });
    });
  }

  async resetPasswordWithToken(tokenHash, passwordHash, { requestId = null } = {}) {
    return this.transaction(async (db) => {
      const { rows: [record] } = await db.query(
        `SELECT t.id AS token_id, t.user_id, t.expires_at, t.used_at, u.status
         FROM identity.password_reset_tokens t
         JOIN identity.users u ON u.id = t.user_id
         WHERE t.token_hash = $1
         FOR UPDATE OF t, u`,
        [tokenHash],
      );
      if (!record || record.used_at) {
        return { outcome: 'INVALID_RESET_TOKEN' };
      }
      if (new Date(record.expires_at).getTime() <= Date.now()) {
        return { outcome: 'INVALID_RESET_TOKEN' };
      }
      if (record.status !== 'ACTIVE') {
        return { outcome: 'ACCOUNT_LOCKED' };
      }

      const { rows: [updatedUser] } = await db.query(
        `UPDATE identity.users
         SET password_hash = $2,
             password_updated_at = now(),
             session_version = session_version + 1,
             updated_at = now()
         WHERE id = $1
         RETURNING id, session_version, password_updated_at`,
        [record.user_id, passwordHash],
      );

      await db.query(
        `UPDATE identity.password_reset_tokens
         SET used_at = now()
         WHERE user_id = $1 AND used_at IS NULL`,
        [record.user_id],
      );

      await this.insertAuditLog(db, {
        actorId: record.user_id,
        action: 'PASSWORD_RESET_COMPLETED',
        targetType: 'user',
        targetId: record.user_id,
        requestId,
        metadata: { session_version: updatedUser.session_version },
      });

      return { outcome: 'OK', user: updatedUser };
    });
  }

  async updatePassword(id, passwordHash, { actorId = id, requestId = null } = {}) {
    return this.transaction(async (db) => {
      const { rows } = await db.query(
        `UPDATE identity.users
         SET password_hash = $2,
             password_updated_at = now(),
             session_version = session_version + 1,
             updated_at = now()
         WHERE id = $1
         RETURNING id, session_version, password_updated_at`,
        [id, passwordHash],
      );
      if (!rows[0]) return null;
      await this.insertAuditLog(db, {
        actorId,
        action: 'USER_PASSWORD_CHANGED',
        targetType: 'user',
        targetId: id,
        requestId,
        metadata: { session_version: rows[0].session_version },
      });
      return rows[0];
    });
  }

  async list() {
    const { rows } = await this.pool.query(
      `SELECT ${PUBLIC_USER_COLUMNS} FROM identity.users ORDER BY created_at DESC, id DESC`,
    );
    return rows.map(toPublicUser);
  }

  async listUsers({ q = null, role = null, status = null, page = 1, limit = 20, sort = 'created_at_desc' } = {}) {
    const searchPattern = q ? `%${escapeLike(q)}%` : null;
    const orderSql = SORT_SQL[sort] ?? SORT_SQL.created_at_desc;
    const { rows } = await this.pool.query(
      `SELECT ${PUBLIC_USER_COLUMNS}, count(*) OVER()::int AS total_count
       FROM identity.users
       WHERE ($1::text IS NULL OR full_name ILIKE $1 ESCAPE '\\' OR email ILIKE $1 ESCAPE '\\')
         AND ($2::text IS NULL OR role = $2)
         AND ($3::text IS NULL OR status = $3)
       ORDER BY ${orderSql}
       LIMIT $4 OFFSET $5`,
      [searchPattern, role, status, limit, (page - 1) * limit],
    );
    return {
      users: rows.map(toPublicUser),
      total: rows[0]?.total_count ?? 0,
    };
  }

  async hasOtherActiveAdmin(db, excludeUserId) {
    const { rows } = await db.query(
      `SELECT id FROM identity.users WHERE role = 'ADMIN' AND status = 'ACTIVE' FOR UPDATE`,
    );
    return rows.some((row) => row.id !== excludeUserId);
  }

  async updateStatus(id, nextStatus, { actorId = null, requestId = null } = {}) {
    return this.transaction(async (db) => {
      const { rows: [target] } = await db.query(
        `SELECT ${PUBLIC_USER_COLUMNS}, session_version FROM identity.users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!target) return { outcome: 'NOT_FOUND' };

      if (actorId && actorId === id && nextStatus === 'LOCKED') {
        return { outcome: 'SELF_LOCK_FORBIDDEN' };
      }

      const currentRole = normalizeRole(target.role) ?? target.role;
      if (currentRole === 'ADMIN' && target.status === 'ACTIVE' && nextStatus === 'LOCKED') {
        if (!(await this.hasOtherActiveAdmin(db, id))) {
          return { outcome: 'LAST_ADMIN_PROTECTED' };
        }
      }

      const shouldBumpSession = nextStatus === 'LOCKED' && target.status !== 'LOCKED';
      const { rows: [updated] } = await db.query(
        `UPDATE identity.users
         SET status = $2,
             session_version = session_version + $3,
             updated_at = now()
         WHERE id = $1
         RETURNING ${PUBLIC_USER_COLUMNS}`,
        [id, nextStatus, shouldBumpSession ? 1 : 0],
      );

      if (target.status !== nextStatus) {
        await this.insertAuditLog(db, {
          actorId,
          action: nextStatus === 'LOCKED' ? 'USER_LOCKED' : 'USER_UNLOCKED',
          targetType: 'user',
          targetId: id,
          requestId,
          metadata: { previous_status: target.status, new_status: nextStatus },
        });
      }

      return { outcome: 'OK', user: toPublicUser(updated) };
    });
  }

  async updateRole(id, nextRole, { actorId = null, requestId = null } = {}) {
    return this.transaction(async (db) => {
      const { rows: [target] } = await db.query(
        `SELECT ${PUBLIC_USER_COLUMNS}, session_version FROM identity.users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!target) return { outcome: 'NOT_FOUND' };

      const previousRole = normalizeRole(target.role) ?? target.role;
      if (actorId && actorId === id && nextRole !== 'ADMIN') {
        return { outcome: 'SELF_ROLE_CHANGE_FORBIDDEN' };
      }

      if (previousRole === 'ADMIN' && target.status === 'ACTIVE' && nextRole !== 'ADMIN') {
        if (!(await this.hasOtherActiveAdmin(db, id))) {
          return { outcome: 'LAST_ADMIN_PROTECTED' };
        }
      }

      const roleChanged = previousRole !== nextRole;
      const { rows: [updated] } = await db.query(
        `UPDATE identity.users
         SET role = $2,
             session_version = session_version + $3,
             updated_at = now()
         WHERE id = $1
         RETURNING ${PUBLIC_USER_COLUMNS}`,
        [id, nextRole, roleChanged ? 1 : 0],
      );

      if (roleChanged) {
        await this.insertAuditLog(db, {
          actorId,
          action: 'USER_ROLE_CHANGED',
          targetType: 'user',
          targetId: id,
          requestId,
          metadata: { previous_role: previousRole, new_role: nextRole },
        });
      }

      return { outcome: 'OK', user: toPublicUser(updated) };
    });
  }

  async createStaff(data, { actorId = null, requestId = null } = {}) {
    return this.transaction(async (db) => {
      let inserted;
      try {
        const result = await db.query(
          `INSERT INTO identity.users (email, password_hash, full_name, role, phone, preferred_language)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING ${PUBLIC_USER_COLUMNS}`,
          [
            data.email,
            data.passwordHash,
            data.fullName,
            data.role,
            data.phone ?? null,
            data.preferredLanguage ?? 'vi',
          ],
        );
        inserted = result.rows[0];
      } catch (error) {
        if (error.code === '23505') return { outcome: 'EMAIL_EXISTS' };
        throw error;
      }

      await this.insertAuditLog(db, {
        actorId,
        action: 'STAFF_CREATED',
        targetType: 'user',
        targetId: inserted.id,
        requestId,
        metadata: { role: inserted.role },
      });

      return { outcome: 'OK', user: toPublicUser(inserted) };
    });
  }

  async updateStaff(id, patch, { actorId = null, requestId = null } = {}) {
    return this.transaction(async (db) => {
      const { rows: [target] } = await db.query(
        `SELECT ${PUBLIC_USER_COLUMNS}, session_version FROM identity.users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!target) return { outcome: 'NOT_FOUND' };

      const currentRole = normalizeRole(target.role) ?? target.role;
      if (currentRole === 'ADMIN') {
        return { outcome: 'ADMIN_PROTECTED' };
      }
      if (!STAFF_ROLES.includes(currentRole) && !patch.role) {
        return { outcome: 'NOT_STAFF' };
      }
      if (actorId && actorId === id && patch.status === 'LOCKED') {
        return { outcome: 'SELF_LOCK_FORBIDDEN' };
      }

      const nextRole = patch.role ?? currentRole;
      const nextStatus = patch.status ?? target.status;
      const shouldBumpSession = nextRole !== currentRole || (nextStatus === 'LOCKED' && target.status !== 'LOCKED');

      const assignments = ['updated_at = now()'];
      const values = [id];
      const mapping = {
        full_name: 'full_name',
        phone: 'phone',
        preferred_language: 'preferred_language',
        role: 'role',
        status: 'status',
      };
      const changedFields = [];
      for (const [field, column] of Object.entries(mapping)) {
        if (Object.prototype.hasOwnProperty.call(patch, field) && patch[field] !== undefined) {
          values.push(patch[field]);
          assignments.push(`${column} = $${values.length}`);
          changedFields.push(field);
        }
      }
      if (shouldBumpSession) {
        assignments.push('session_version = session_version + 1');
      }

      const { rows: [updated] } = await db.query(
        `UPDATE identity.users SET ${assignments.join(', ')}
         WHERE id = $1
         RETURNING ${PUBLIC_USER_COLUMNS}`,
        values,
      );

      await this.insertAuditLog(db, {
        actorId,
        action: 'STAFF_UPDATED',
        targetType: 'user',
        targetId: id,
        requestId,
        metadata: {
          changed_fields: changedFields,
          ...(nextRole !== currentRole ? { previous_role: currentRole, new_role: nextRole } : {}),
          ...(nextStatus !== target.status ? { previous_status: target.status, new_status: nextStatus } : {}),
        },
      });

      return { outcome: 'OK', user: toPublicUser(updated) };
    });
  }

  async listAuditLogs({
    action = null,
    actorId = null,
    targetType = null,
    targetId = null,
    from = null,
    to = null,
    page = 1,
    limit = 20,
  } = {}) {
    const { rows } = await this.pool.query(
      `SELECT l.id, l.actor_id, u.email AS actor_email, u.full_name AS actor_name, u.role AS actor_role,
              l.action, l.target_type, l.target_id, l.request_id, l.metadata, l.created_at,
              count(*) OVER()::int AS total_count
       FROM identity.audit_logs l
       LEFT JOIN identity.users u ON u.id = l.actor_id
       WHERE ($1::text IS NULL OR l.action = $1)
         AND ($2::uuid IS NULL OR l.actor_id = $2)
         AND ($3::text IS NULL OR l.target_type = $3)
         AND ($4::text IS NULL OR l.target_id = $4)
         AND ($5::timestamptz IS NULL OR l.created_at >= $5::timestamptz)
         AND ($6::timestamptz IS NULL OR l.created_at <= $6::timestamptz)
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT $7 OFFSET $8`,
      [action, actorId, targetType, targetId, from, to, limit, (page - 1) * limit],
    );
    return {
      logs: rows.map(({ total_count: _total, ...row }) => ({
        ...row,
        actor_role: row.actor_role ? (normalizeRole(row.actor_role) ?? row.actor_role) : null,
      })),
      total: rows[0]?.total_count ?? 0,
    };
  }

  async getDashboardStats({ days = 30 } = {}) {
    const [summaryResult, rolesResult, registrationsResult, recentUsersResult, recentLogsResult] = await Promise.all([
      this.pool.query(`
        SELECT
          count(*)::int AS total_users,
          count(*) FILTER (WHERE role IN ('CUSTOMER', 'USER'))::int AS total_customers,
          count(*) FILTER (WHERE role IN ('RECEPTIONIST', 'HOUSEKEEPING', 'SUPPORT', 'MANAGER'))::int AS total_staff,
          count(*) FILTER (WHERE role = 'ADMIN')::int AS total_admins,
          count(*) FILTER (WHERE status = 'ACTIVE')::int AS active_users,
          count(*) FILTER (WHERE status = 'LOCKED')::int AS locked_users
        FROM identity.users
      `),
      this.pool.query(`SELECT role, count(*)::int AS count FROM identity.users GROUP BY role`),
      this.pool.query(
        `SELECT to_char((created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS date,
                count(*)::int AS count
         FROM identity.users
         WHERE created_at >= now() - ($1::int * interval '1 day')
         GROUP BY 1
         ORDER BY 1 ASC`,
        [days],
      ),
      this.pool.query(
        `SELECT ${PUBLIC_USER_COLUMNS} FROM identity.users ORDER BY created_at DESC, id DESC LIMIT 5`,
      ),
      this.pool.query(
        `SELECT l.id, l.actor_id, u.email AS actor_email, u.full_name AS actor_name,
                l.action, l.target_type, l.target_id, l.request_id, l.metadata, l.created_at
         FROM identity.audit_logs l
         LEFT JOIN identity.users u ON u.id = l.actor_id
         ORDER BY l.created_at DESC, l.id DESC
         LIMIT 10`,
      ),
    ]);

    const roleBreakdown = {
      CUSTOMER: 0,
      RECEPTIONIST: 0,
      HOUSEKEEPING: 0,
      SUPPORT: 0,
      MANAGER: 0,
      ADMIN: 0,
    };
    for (const row of rolesResult.rows) {
      const normalized = normalizeRole(row.role);
      if (normalized && Object.prototype.hasOwnProperty.call(roleBreakdown, normalized)) {
        roleBreakdown[normalized] += Number(row.count);
      }
    }

    return {
      summary: summaryResult.rows[0],
      role_breakdown: roleBreakdown,
      registrations_by_day: registrationsResult.rows,
      recent_users: recentUsersResult.rows.map(toPublicUser),
      recent_audit_logs: recentLogsResult.rows,
    };
  }

  async getPublicSettings() {
    const { rows } = await this.pool.query(
      `SELECT key, value, updated_at
       FROM identity.system_settings
       WHERE is_public = true
       ORDER BY key ASC`,
    );
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  }

  async listAllSettings() {
    const { rows } = await this.pool.query(
      `SELECT key, value, is_public, description, updated_by, updated_at
       FROM identity.system_settings
       ORDER BY key ASC`,
    );
    return rows;
  }

  async updateSettings(updates, { actorId = null, requestId = null } = {}) {
    return this.transaction(async (db) => {
      const updatedKeys = [];
      for (const [key, value] of Object.entries(updates)) {
        await db.query(
          `INSERT INTO identity.system_settings (key, value, is_public, updated_by, updated_at)
           VALUES ($1, $2::jsonb, true, $3, now())
           ON CONFLICT (key) DO UPDATE
             SET value = EXCLUDED.value,
                 updated_by = EXCLUDED.updated_by,
                 updated_at = now()`,
          [key, JSON.stringify(value), actorId],
        );
        updatedKeys.push(key);
      }

      if (updatedKeys.length > 0) {
        await this.insertAuditLog(db, {
          actorId,
          action: 'SETTING_UPDATED',
          targetType: 'system_settings',
          targetId: 'global',
          requestId,
          metadata: { updated_keys: updatedKeys },
        });
      }

      const { rows } = await db.query(
        `SELECT key, value, is_public, description, updated_by, updated_at
         FROM identity.system_settings
         ORDER BY key ASC`,
      );
      return rows;
    });
  }
}
