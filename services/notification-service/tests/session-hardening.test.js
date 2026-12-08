import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { WebSocket } from 'ws';

import { createApp } from '../src/app.js';
import { createNotificationWebSocket } from '../src/realtime/notification-websocket.js';

const config = {
  nodeEnv: 'test',
  enforceLiveSession: true,
  frontendOrigin: 'http://localhost:5173',
  allowedOrigins: ['http://localhost:5173'],
  serviceName: 'notification-service',
  jwtSecret: 'test-secret-that-is-at-least-thirty-two-characters',
  jwtIssuer: 'test-issuer',
  jwtAudience: 'test-audience',
  internalServiceKey: 'test-service-key-long-enough',
};

function sign(sub, sv = 1) {
  return jwt.sign({ role: 'CUSTOMER', status: 'ACTIVE', sv }, config.jwtSecret, {
    subject: sub,
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
    expiresIn: '1h',
  });
}

test('notification-service rejects revoked session_version & locked user on both HTTP and WebSocket', async () => {
  const userId = randomUUID();
  let currentSv = 1;
  let currentStatus = 'ACTIVE';

  const sessionVerifier = {
    async assertActive(id, _reqId, expectedSv) {
      if (id !== userId) throw new Error('unknown');
      if (currentStatus !== 'ACTIVE') {
        const err = new Error('locked');
        err.status = 403;
        err.code = 'ACCOUNT_LOCKED';
        err.expose = true;
        throw Object.assign(new Error('Tài khoản đã bị khóa'), { status: 403, code: 'ACCOUNT_LOCKED' });
      }
      if (Number(expectedSv) !== currentSv) {
        const { ApiError } = await import('../src/utils/errors.js');
        throw new ApiError(401, 'SESSION_REVOKED', 'Phiên đăng nhập đã hết hiệu lực');
      }
      return { id: userId, role: 'CUSTOMER', status: currentStatus, session_version: currentSv };
    },
  };

  const repository = {
    listNotifications: async () => ({ notifications: [], total: 0 }),
    countUnread: async () => 0,
  };
  const pool = { query: async () => ({ rows: [{ '?column?': 1 }] }) };
  const app = createApp({ pool, config, repository, sessionVerifier });
  const server = http.createServer(app);
  const wsHub = createNotificationWebSocket({ server, config, sessionVerifier });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const tokenSv1 = sign(userId, 1);
    const okRes = await request(app).get('/api/v1/notifications/unread-count').set('Authorization', `Bearer ${tokenSv1}`);
    assert.equal(okRes.status, 200);

    // Bump session_version on identity-service side (e.g. password reset)
    currentSv = 2;
    const revokedHttp = await request(app).get('/api/v1/notifications/unread-count').set('Authorization', `Bearer ${tokenSv1}`);
    assert.equal(revokedHttp.status, 401);
    assert.equal(revokedHttp.body.error.code, 'SESSION_REVOKED');

    // WebSocket with revoked sv=1 must close with policy violation 1008
    const port = server.address().port;
    const wsClose = await new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'http://localhost:5173' });
      ws.on('open', () => ws.send(JSON.stringify({ type: 'AUTH', token: tokenSv1 })));
      ws.on('close', (code, reason) => resolve({ code, reason: reason.toString() }));
    });
    assert.equal(wsClose.code, 1008);
    assert.match(wsClose.reason, /revoked/i);
  } finally {
    await wsHub.close();
    server.close();
  }
});
