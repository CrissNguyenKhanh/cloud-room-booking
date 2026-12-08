import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import jwt from 'jsonwebtoken';

import { createApp } from '../src/app.js';
import { normalizeRole } from '../src/config/rbac.js';
import { SupportRepository } from '../src/repositories/support-repository.js';
import { ContentRepository } from '../src/repositories/content-repository.js';

const config = {
  nodeEnv: 'test',
  frontendOrigin: 'http://localhost:5173',
  allowedOrigins: ['http://localhost:5173'],
  serviceName: 'identity-service',
  jwtSecret: 'test-secret-that-is-at-least-thirty-two-characters',
  jwtIssuer: 'test-issuer',
  jwtAudience: 'test-audience',
  jwtExpiresIn: '1h',
  internalServiceKey: 'test-internal-key-long-enough',
  notificationServiceUrl: null,
  notificationTimeoutMs: 500,
  authRateLimitMax: 20,
  authRateLimitWindowMs: 60_000,
};

const readyPool = { query: async () => ({ rows: [{ '?column?': 1 }] }) };

function signToken({ id, role, status = 'ACTIVE', sv = 1 }) {
  return jwt.sign({ role, status, sv }, config.jwtSecret, {
    algorithm: 'HS256',
    subject: id,
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
    expiresIn: '1h',
  });
}

class InMemoryUserRepo {
  constructor() {
    this.users = new Map();
  }

  addUser({ id = randomUUID(), email, full_name = 'Test User', role = 'CUSTOMER', status = 'ACTIVE', session_version = 1 }) {
    const user = { id, email: email.toLowerCase(), full_name, role, status, session_version };
    this.users.set(id, user);
    return user;
  }

  async findAuthStateById(id) {
    const user = this.users.get(id);
    return user ? { id: user.id, role: user.role, status: user.status, session_version: user.session_version } : null;
  }

  async findPublicById(id) {
    const user = this.users.get(id);
    if (!user) return null;
    return { ...user, role: normalizeRole(user.role) ?? user.role };
  }
}

class InMemorySupportRepo {
  constructor(userRepo) {
    this.userRepo = userRepo;
    this.tickets = new Map();
    this.messages = new Map();
    this.history = new Map();
  }

  decorateTicket(ticket) {
    const customer = this.userRepo.users.get(ticket.customer_id);
    const assignee = ticket.assigned_to ? this.userRepo.users.get(ticket.assigned_to) : null;
    const msgs = this.messages.get(ticket.id) ?? [];
    return {
      ...ticket,
      customer_name: customer?.full_name ?? null,
      customer_email: customer?.email ?? null,
      assigned_to_name: assignee?.full_name ?? null,
      assigned_to_email: assignee?.email ?? null,
      message_count: msgs.length,
    };
  }

  async createTicket({ ticketCode, customerId, category, priority, bookingCode, subject, description }) {
    const now = new Date().toISOString();
    const id = randomUUID();
    const ticket = {
      id,
      ticket_code: ticketCode,
      customer_id: customerId,
      assigned_to: null,
      category,
      priority,
      booking_code: bookingCode ?? null,
      subject,
      description,
      status: 'OPEN',
      resolution_note: null,
      resolved_at: null,
      closed_at: null,
      created_at: now,
      updated_at: now,
    };
    this.tickets.set(id, ticket);
    this.messages.set(id, []);
    this.history.set(id, [
      {
        id: randomUUID(),
        ticket_id: id,
        actor_id: customerId,
        action: 'TICKET_CREATED',
        from_status: null,
        to_status: 'OPEN',
        note: `Phân loại: ${category}`,
        created_at: now,
      },
    ]);
    return this.decorateTicket(ticket);
  }

  async listTickets({ customerId = null, status = null, category = null, priority = null, assignedTo = null, unassignedOnly = false, q = null, page = 1, limit = 20 } = {}) {
    const needle = q ? q.toLowerCase() : null;
    const filtered = [...this.tickets.values()]
      .map((t) => this.decorateTicket(t))
      .filter((t) => {
        if (customerId && t.customer_id !== customerId) return false;
        if (status && t.status !== status) return false;
        if (category && t.category !== category) return false;
        if (priority && t.priority !== priority) return false;
        if (assignedTo && t.assigned_to !== assignedTo) return false;
        if (unassignedOnly && t.assigned_to !== null) return false;
        if (needle && !`${t.ticket_code} ${t.subject} ${t.customer_email || ''} ${t.booking_code || ''}`.toLowerCase().includes(needle)) {
          return false;
        }
        return true;
      });
    return {
      tickets: filtered.slice((page - 1) * limit, page * limit),
      total: filtered.length,
    };
  }

  async getTicketDetail(ticketId) {
    const ticket = this.tickets.get(ticketId);
    if (!ticket) return null;
    return {
      ...this.decorateTicket(ticket),
      messages: [...(this.messages.get(ticketId) ?? [])],
      history: [...(this.history.get(ticketId) ?? [])],
    };
  }

  async claimTicket(ticketId, { assigneeId, actorId, note = null }) {
    const ticket = this.tickets.get(ticketId);
    if (!ticket) return { outcome: 'NOT_FOUND' };
    if (ticket.status === 'CLOSED') return { outcome: 'TICKET_CLOSED' };
    const fromStatus = ticket.status;
    if (ticket.status === 'OPEN') ticket.status = 'IN_PROGRESS';
    ticket.assigned_to = assigneeId;
    ticket.updated_at = new Date().toISOString();
    this.history.get(ticketId).push({
      id: randomUUID(),
      ticket_id: ticketId,
      actor_id: actorId,
      action: 'TICKET_CLAIMED',
      from_status: fromStatus,
      to_status: ticket.status,
      note: note || 'Nhân viên hỗ trợ đã tiếp nhận yêu cầu',
      created_at: ticket.updated_at,
    });
    return { outcome: 'OK', ticket: await this.getTicketDetail(ticketId) };
  }

  async addMessage(ticketId, { senderId, senderRole, body, autoClaimIfOpen = false }) {
    const ticket = this.tickets.get(ticketId);
    if (!ticket) return { outcome: 'NOT_FOUND' };
    if (ticket.status === 'CLOSED') return { outcome: 'TICKET_CLOSED' };
    const now = new Date().toISOString();
    const sender = this.userRepo.users.get(senderId);
    const msg = {
      id: randomUUID(),
      ticket_id: ticketId,
      sender_id: senderId,
      sender_role: senderRole,
      sender_name: sender?.full_name ?? null,
      sender_email: sender?.email ?? null,
      body,
      created_at: now,
    };
    this.messages.get(ticketId).push(msg);

    const prevStatus = ticket.status;
    if (senderRole !== 'CUSTOMER' && autoClaimIfOpen && ticket.status === 'OPEN') {
      ticket.status = 'IN_PROGRESS';
      ticket.assigned_to = ticket.assigned_to ?? senderId;
    }
    ticket.updated_at = now;
    this.history.get(ticketId).push({
      id: randomUUID(),
      ticket_id: ticketId,
      actor_id: senderId,
      action: senderRole !== 'CUSTOMER' ? 'STAFF_REPLIED' : 'CUSTOMER_REPLIED',
      from_status: prevStatus,
      to_status: ticket.status,
      note: body.slice(0, 140),
      created_at: now,
    });
    return { outcome: 'OK', message: msg, ticket: await this.getTicketDetail(ticketId) };
  }

  async updateStatus(ticketId, { actorId, status, category = null, priority = null, resolutionNote = null, note = null }) {
    const ticket = this.tickets.get(ticketId);
    if (!ticket) return { outcome: 'NOT_FOUND' };
    const prevStatus = ticket.status;
    if (status) ticket.status = status;
    if (category) ticket.category = category;
    if (priority) ticket.priority = priority;
    if (resolutionNote !== null) ticket.resolution_note = resolutionNote;
    const now = new Date().toISOString();
    if (ticket.status === 'RESOLVED' && !ticket.resolved_at) ticket.resolved_at = now;
    if (ticket.status === 'CLOSED') ticket.closed_at = now;
    ticket.updated_at = now;
    this.history.get(ticketId).push({
      id: randomUUID(),
      ticket_id: ticketId,
      actor_id: actorId,
      action: 'STATUS_CHANGED',
      from_status: prevStatus,
      to_status: ticket.status,
      note: note ?? resolutionNote ?? null,
      created_at: now,
    });
    return { outcome: 'OK', ticket: await this.getTicketDetail(ticketId) };
  }
}

class InMemoryContentRepo {
  constructor() {
    this.faqs = new Map();
    this.contents = new Map();
  }

  async listFaqs({ onlyPublished = true, category = null, q = null } = {}) {
    const needle = q ? q.toLowerCase() : null;
    return [...this.faqs.values()].filter((f) => {
      if (onlyPublished && !f.is_published) return false;
      if (category && f.category !== category) return false;
      if (needle && !`${f.question} ${f.answer}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }

  async listAdminFaqs({ category = null, published = null, q = null } = {}) {
    const needle = q ? q.toLowerCase() : null;
    return [...this.faqs.values()].filter((f) => {
      if (category && f.category !== category) return false;
      if (published !== null && f.is_published !== published) return false;
      if (needle && !`${f.question} ${f.answer}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }

  async createFaq({ category, question, answer, sortOrder = 0, isPublished = true }, { actorId = null } = {}) {
    const now = new Date().toISOString();
    const faq = {
      id: randomUUID(),
      category,
      question,
      answer,
      sort_order: sortOrder,
      is_published: isPublished,
      created_by: actorId,
      updated_by: actorId,
      created_at: now,
      updated_at: now,
    };
    this.faqs.set(faq.id, faq);
    return faq;
  }

  async updateFaq(id, patch, { actorId = null } = {}) {
    const faq = this.faqs.get(id);
    if (!faq) return null;
    Object.assign(faq, patch, { updated_by: actorId, updated_at: new Date().toISOString() });
    return faq;
  }

  async deleteFaq(id) {
    const faq = this.faqs.get(id);
    if (!faq) return null;
    this.faqs.delete(id);
    return faq;
  }

  async listContents({ onlyPublished = true, contentType = null } = {}) {
    return [...this.contents.values()].filter((c) => {
      if (onlyPublished && !c.is_published) return false;
      if (contentType && c.content_type !== contentType) return false;
      return true;
    });
  }

  async createContent({ slug, contentType = 'POLICY', title, summary = '', body, sortOrder = 0, isPublished = true }, { actorId = null } = {}) {
    if ([...this.contents.values()].some((c) => c.slug === slug)) return { outcome: 'SLUG_EXISTS' };
    const now = new Date().toISOString();
    const content = {
      id: randomUUID(),
      slug,
      content_type: contentType,
      title,
      summary,
      body,
      sort_order: sortOrder,
      is_published: isPublished,
      updated_by: actorId,
      created_at: now,
      updated_at: now,
    };
    this.contents.set(content.id, content);
    return { outcome: 'OK', content };
  }

  async updateContent(id, patch, { actorId = null } = {}) {
    const content = this.contents.get(id);
    if (!content) return { outcome: 'NOT_FOUND' };
    Object.assign(content, patch, { updated_by: actorId, updated_at: new Date().toISOString() });
    return { outcome: 'OK', content };
  }
}

test('K13 & K14: full support ticket lifecycle, categorization, history, RBAC and ownership isolation', async () => {
  const userRepo = new InMemoryUserRepo();
  const supportRepo = new InMemorySupportRepo(userRepo);
  const contentRepo = new InMemoryContentRepo();

  const cust1 = userRepo.addUser({ email: 'cust1@example.com', full_name: 'Khách 1', role: 'CUSTOMER' });
  const cust2 = userRepo.addUser({ email: 'cust2@example.com', full_name: 'Khách 2', role: 'CUSTOMER' });
  const support = userRepo.addUser({ email: 'support@example.com', full_name: 'CSKH', role: 'SUPPORT' });
  const admin = userRepo.addUser({ email: 'admin@example.com', full_name: 'Admin', role: 'ADMIN' });
  const house = userRepo.addUser({ email: 'house@example.com', full_name: 'Housekeeping', role: 'HOUSEKEEPING' });

  const app = createApp({ pool: readyPool, config, repository: userRepo, supportRepository: supportRepo, contentRepository: contentRepo });
  const cust1Token = signToken(cust1);
  const cust2Token = signToken(cust2);
  const supportToken = signToken(support);
  const adminToken = signToken(admin);
  const houseToken = signToken(house);

  // Guest rejected
  await request(app).post('/api/v1/support/tickets').send({
    category: 'BOOKING',
    subject: 'Cần hỗ trợ',
    description: 'Chi tiết yêu cầu dài hơn 10 ký tự',
  }).expect(401);

  // Customer creates COMPLAINT ticket (defaults HIGH priority)
  const createRes = await request(app)
    .post('/api/v1/support/tickets')
    .set('Authorization', `Bearer ${cust1Token}`)
    .send({
      category: 'COMPLAINT',
      booking_code: 'CS-1001',
      subject: 'Phòng chưa được dọn sạch khi nhận phòng',
      description: 'Tôi vừa nhận phòng lúc 14:30 nhưng khăn tắm vẫn chưa thay mới.',
    })
    .expect(201);

  const ticket = createRes.body.data;
  assert.equal(ticket.status, 'OPEN');
  assert.equal(ticket.category, 'COMPLAINT');
  assert.equal(ticket.priority, 'HIGH');
  assert.equal(ticket.booking_code, 'CS-1001');
  assert.match(ticket.ticket_code, /^SUP-/);

  // Support cannot pretend to be customer creating a customer ticket
  await request(app)
    .post('/api/v1/support/tickets')
    .set('Authorization', `Bearer ${supportToken}`)
    .send({ category: 'OTHER', subject: 'Test invalid role', description: 'Should fail for staff role' })
    .expect(403);

  // Customer 1 sees own ticket; Customer 2 gets empty list and 403 on Customer 1's ticket
  const cust1List = await request(app)
    .get('/api/v1/support/tickets/mine')
    .set('Authorization', `Bearer ${cust1Token}`)
    .expect(200);
  assert.equal(cust1List.body.data.length, 1);

  const cust2List = await request(app)
    .get('/api/v1/support/tickets/mine')
    .set('Authorization', `Bearer ${cust2Token}`)
    .expect(200);
  assert.equal(cust2List.body.data.length, 0);

  await request(app)
    .get(`/api/v1/support/tickets/${ticket.id}`)
    .set('Authorization', `Bearer ${cust2Token}`)
    .expect(403);

  await request(app)
    .post(`/api/v1/support/tickets/${ticket.id}/messages`)
    .set('Authorization', `Bearer ${cust2Token}`)
    .send({ body: 'Không phải chủ sở hữu' })
    .expect(403);

  // Non-support staff (Housekeeping) forbidden from staff queue and actions
  await request(app)
    .get('/api/v1/support/tickets')
    .set('Authorization', `Bearer ${houseToken}`)
    .expect(403);
  await request(app)
    .post(`/api/v1/support/tickets/${ticket.id}/claim`)
    .set('Authorization', `Bearer ${houseToken}`)
    .expect(403);

  // SUPPORT lists queue, claims ticket (OPEN -> IN_PROGRESS)
  const queueRes = await request(app)
    .get('/api/v1/support/tickets?category=COMPLAINT&status=OPEN')
    .set('Authorization', `Bearer ${supportToken}`)
    .expect(200);
  assert.equal(queueRes.body.data.length, 1);

  const claimRes = await request(app)
    .post(`/api/v1/support/tickets/${ticket.id}/claim`)
    .set('Authorization', `Bearer ${supportToken}`)
    .send({})
    .expect(200);
  assert.equal(claimRes.body.data.status, 'IN_PROGRESS');
  assert.equal(claimRes.body.data.assigned_to, support.id);

  // SUPPORT replies to customer
  const staffReply = await request(app)
    .post(`/api/v1/support/tickets/${ticket.id}/messages`)
    .set('Authorization', `Bearer ${supportToken}`)
    .send({ body: 'Xin lỗi quý khách, bộ phận buồng phòng đã lên xử lý ngay trong 10 phút.' })
    .expect(201);
  assert.equal(staffReply.body.data.message.sender_role, 'SUPPORT');

  // Customer sees reply and replies back
  const custDetail = await request(app)
    .get(`/api/v1/support/tickets/${ticket.id}`)
    .set('Authorization', `Bearer ${cust1Token}`)
    .expect(200);
  assert.equal(custDetail.body.data.messages.length, 1);

  await request(app)
    .post(`/api/v1/support/tickets/${ticket.id}/messages`)
    .set('Authorization', `Bearer ${cust1Token}`)
    .send({ body: 'Cảm ơn, nhân viên đã lên thay giúp tôi rồi.' })
    .expect(201);

  // SUPPORT resolves ticket
  const resolved = await request(app)
    .patch(`/api/v1/support/tickets/${ticket.id}/status`)
    .set('Authorization', `Bearer ${supportToken}`)
    .send({ status: 'RESOLVED', resolution_note: 'Đã thay khăn mới và gửi voucher nước uống.' })
    .expect(200);
  assert.equal(resolved.body.data.status, 'RESOLVED');
  assert.equal(resolved.body.data.resolution_note, 'Đã thay khăn mới và gửi voucher nước uống.');

  // ADMIN monitors and closes ticket
  const adminQueue = await request(app)
    .get('/api/v1/support/tickets?status=RESOLVED')
    .set('Authorization', `Bearer ${adminToken}`)
    .expect(200);
  assert.equal(adminQueue.body.data.length, 1);

  const closed = await request(app)
    .patch(`/api/v1/support/tickets/${ticket.id}/status`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ status: 'CLOSED', note: 'Hoàn tất đối soát' })
    .expect(200);
  assert.equal(closed.body.data.status, 'CLOSED');
  assert.ok(closed.body.data.history.length >= 5);

  // Replying to closed ticket is blocked with 409
  await request(app)
    .post(`/api/v1/support/tickets/${ticket.id}/messages`)
    .set('Authorization', `Bearer ${cust1Token}`)
    .send({ body: 'Nhắn thêm sau khi đóng' })
    .expect(409);
});

test('K17: Admin manages FAQ & policies while public API exposes only published content', async () => {
  const userRepo = new InMemoryUserRepo();
  const supportRepo = new InMemorySupportRepo(userRepo);
  const contentRepo = new InMemoryContentRepo();

  const cust = userRepo.addUser({ email: 'cust@example.com', full_name: 'Customer', role: 'CUSTOMER' });
  const admin = userRepo.addUser({ email: 'admin@example.com', full_name: 'Admin', role: 'ADMIN' });

  const app = createApp({ pool: readyPool, config, repository: userRepo, supportRepository: supportRepo, contentRepository: contentRepo });
  const custToken = signToken(cust);
  const adminToken = signToken(admin);

  // Non-admin blocked from CMS admin routes
  await request(app).get('/api/v1/admin/faqs').set('Authorization', `Bearer ${custToken}`).expect(403);
  await request(app).post('/api/v1/admin/faqs').set('Authorization', `Bearer ${custToken}`).send({
    category: 'GENERAL',
    question: 'Không được phép',
    answer: 'Customer cannot create FAQ',
  }).expect(403);

  // Admin creates 2 FAQs: 1 published, 1 hidden
  const pubFaq = await request(app)
    .post('/api/v1/admin/faqs')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      category: 'CHECKIN',
      question: 'Có hỗ trợ gửi hành lý trước giờ nhận phòng không?',
      answer: 'Có, quầy lễ tân giữ hành lý miễn phí cho khách đặt phòng trong ngày.',
      sort_order: 1,
      is_published: true,
    })
    .expect(201);

  const hiddenFaq = await request(app)
    .post('/api/v1/admin/faqs')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      category: 'POLICY',
      question: 'Bản nháp nội bộ chưa công bố',
      answer: 'Nội dung nháp không được hiển thị công khai.',
      sort_order: 2,
      is_published: false,
    })
    .expect(201);

  // Guest reads public FAQs -> sees only published FAQ
  const publicFaqs = await request(app).get('/api/v1/faqs').expect(200);
  assert.equal(publicFaqs.body.data.length, 1);
  assert.equal(publicFaqs.body.data[0].id, pubFaq.body.data.id);

  // Admin sees both FAQs
  const adminFaqs = await request(app)
    .get('/api/v1/admin/faqs')
    .set('Authorization', `Bearer ${adminToken}`)
    .expect(200);
  assert.equal(adminFaqs.body.data.length, 2);

  // Admin hides the published FAQ -> public API immediately stops returning it
  await request(app)
    .patch(`/api/v1/admin/faqs/${pubFaq.body.data.id}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ is_published: false, answer: 'Đã cập nhật câu trả lời trước khi ẩn.' })
    .expect(200);

  const afterHide = await request(app).get('/api/v1/faqs').expect(200);
  assert.equal(afterHide.body.data.length, 0);

  // Admin publishes the second FAQ -> public API returns it
  await request(app)
    .patch(`/api/v1/admin/faqs/${hiddenFaq.body.data.id}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ is_published: true })
    .expect(200);

  const afterShow = await request(app).get('/api/v1/faqs').expect(200);
  assert.equal(afterShow.body.data.length, 1);
  assert.equal(afterShow.body.data[0].id, hiddenFaq.body.data.id);

  // Admin creates published and hidden policy contents
  const policy1 = await request(app)
    .post('/api/v1/admin/contents')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      slug: 'pet-policy',
      content_type: 'POLICY',
      title: 'Chính sách thú cưng',
      summary: 'Quy định mang theo thú cưng tại khách sạn.',
      body: 'Khách sạn hiện chưa hỗ trợ mang theo thú cưng vào khu vực phòng nghỉ.',
      is_published: true,
    })
    .expect(201);

  await request(app)
    .post('/api/v1/admin/contents')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      slug: 'draft-promo-policy',
      content_type: 'GUIDE',
      title: 'Hướng dẫn nháp',
      body: 'Nội dung nháp chưa công khai cho khách hàng.',
      is_published: false,
    })
    .expect(201);

  const publicContents = await request(app).get('/api/v1/contents').expect(200);
  assert.equal(publicContents.body.data.length, 1);
  assert.equal(publicContents.body.data[0].id, policy1.body.data.id);

  await request(app)
    .delete(`/api/v1/admin/faqs/${pubFaq.body.data.id}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .expect(200);
});

test('SupportRepository & ContentRepository SQL parameterize queries and migration 003 defines tables', async () => {
  const migrationSql = await readFile(
    new URL('../db/migrations/003_support_and_cms.sql', import.meta.url),
    'utf8',
  );
  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS identity\.support_tickets/);
  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS identity\.support_ticket_messages/);
  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS identity\.support_ticket_history/);
  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS identity\.faqs/);
  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS identity\.website_contents/);

  const calls = [];
  const fakePool = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      return { rows: [] };
    },
    connect: async () => ({
      query: async () => ({ rows: [] }),
      release: () => {},
    }),
  };

  const sRepo = new SupportRepository(fakePool);
  await sRepo.listTickets({ q: "100%_test'--" });
  const cRepo = new ContentRepository(fakePool);
  await cRepo.listFaqs({ onlyPublished: true, q: "abc%" });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].params[6], "%100\\%\\_test'--%");
  assert.equal(calls[1].params[2], '%abc\\%%');
});
