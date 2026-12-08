import { WebSocket, WebSocketServer } from 'ws';
import { verifyJwtTokenAndSession } from '../middleware/auth.js';
import { hasPermission, PERMISSIONS } from '../config/rbac.js';

const POLICY_VIOLATION = 1008;
const MAX_PAYLOAD_BYTES = 32 * 1024;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function rejectUpgrade(socket, statusLine) {
  socket.write(`HTTP/1.1 ${statusLine}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

function canManageSupport(role) {
  return Boolean(role && hasPermission(role, PERMISSIONS.SUPPORT_MANAGE));
}

export function createSupportWebSocket({ server, config, supportService, repository = null, authTimeoutMs = 5000 }) {
  const webSocketServer = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: MAX_PAYLOAD_BYTES,
  });

  const allowedOrigins = new Set(config.allowedOrigins ?? [config.frontendOrigin]);
  const socketsByUser = new Map();
  const staffSockets = new Set();
  const roomSockets = new Map();
  const socketRooms = new Map();
  const identities = new Map();
  const authTimers = new Map();
  let closed = false;

  function sendJson(socket, payload) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(payload), (err) => {
        if (err) cleanup(socket);
      });
      return true;
    } catch {
      cleanup(socket);
      return false;
    }
  }

  function closePolicyViolation(socket, reason) {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close(POLICY_VIOLATION, reason);
    }
  }

  function leaveTicketRoom(socket, ticketId) {
    const rooms = socketRooms.get(socket);
    if (rooms) rooms.delete(ticketId);
    const members = roomSockets.get(ticketId);
    if (members) {
      members.delete(socket);
      if (members.size === 0) roomSockets.delete(ticketId);
    }
  }

  function cleanup(socket) {
    const timer = authTimers.get(socket);
    if (timer) clearTimeout(timer);
    authTimers.delete(socket);

    const rooms = socketRooms.get(socket);
    if (rooms) {
      for (const ticketId of [...rooms]) {
        leaveTicketRoom(socket, ticketId);
      }
      socketRooms.delete(socket);
    }

    const identity = identities.get(socket);
    if (!identity) return;
    identities.delete(socket);
    const userSet = socketsByUser.get(identity.id);
    if (userSet) {
      userSet.delete(socket);
      if (userSet.size === 0) socketsByUser.delete(identity.id);
    }
    staffSockets.delete(socket);
  }

  function registerAuthenticated(socket, identity) {
    identities.set(socket, identity);
    const userSet = socketsByUser.get(identity.id) ?? new Set();
    userSet.add(socket);
    socketsByUser.set(identity.id, userSet);
    if (canManageSupport(identity.role)) {
      staffSockets.add(socket);
    }
  }

  async function handleCommand(socket, message) {
    const identity = identities.get(socket);
    if (!identity) return;

    const type = message?.type;
    if (type === 'PING') {
      sendJson(socket, { type: 'PONG', timestamp: new Date().toISOString() });
      return;
    }

    if (type === 'JOIN_TICKET') {
      const ticketId = typeof message.ticket_id === 'string' ? message.ticket_id.trim() : '';
      if (!UUID_REGEX.test(ticketId)) {
        sendJson(socket, { type: 'ERROR', code: 'VALIDATION_ERROR', message: 'Mã hội thoại không hợp lệ' });
        return;
      }
      try {
        await supportService.getTicketDetail(ticketId, identity);
        const rooms = socketRooms.get(socket) ?? new Set();
        rooms.add(ticketId);
        socketRooms.set(socket, rooms);

        const members = roomSockets.get(ticketId) ?? new Set();
        members.add(socket);
        roomSockets.set(ticketId, members);

        sendJson(socket, { type: 'JOINED_TICKET', ticket_id: ticketId });

        if (typeof message.after === 'string' && message.after.trim()) {
          const missed = await supportService.listMessagesAfter(ticketId, identity, { after: message.after.trim() });
          if (missed.length > 0) {
            sendJson(socket, { type: 'MISSED_MESSAGES', ticket_id: ticketId, messages: missed });
          }
        }
      } catch (error) {
        sendJson(socket, {
          type: 'ERROR',
          ticket_id: ticketId,
          code: error?.code ?? 'FORBIDDEN',
          message: error?.message ?? 'Không có quyền tham gia hội thoại này',
        });
      }
      return;
    }

    if (type === 'LEAVE_TICKET') {
      const ticketId = typeof message.ticket_id === 'string' ? message.ticket_id.trim() : '';
      if (ticketId) leaveTicketRoom(socket, ticketId);
      return;
    }

    if (type === 'MARK_READ') {
      const ticketId = typeof message.ticket_id === 'string' ? message.ticket_id.trim() : '';
      if (!UUID_REGEX.test(ticketId)) return;
      try {
        const res = await supportService.markTicketRead(ticketId, identity);
        sendJson(socket, { type: 'READ_ACK', ticket_id: ticketId, unread_count: res.unread_count });
      } catch (error) {
        sendJson(socket, {
          type: 'ERROR',
          ticket_id: ticketId,
          code: error?.code ?? 'FORBIDDEN',
          message: error?.message ?? 'Không thể cập nhật trạng thái đã đọc',
        });
      }
      return;
    }

    if (type === 'SEND_MESSAGE') {
      const ticketId = typeof message.ticket_id === 'string' ? message.ticket_id.trim() : '';
      const clientMessageId = typeof message.client_message_id === 'string' ? message.client_message_id.trim() : null;
      if (!UUID_REGEX.test(ticketId) || typeof message.body !== 'string') {
        sendJson(socket, {
          type: 'ERROR',
          ticket_id: ticketId,
          client_message_id: clientMessageId,
          code: 'VALIDATION_ERROR',
          message: 'Dữ liệu tin nhắn không hợp lệ',
        });
        return;
      }

      try {
        const result = await supportService.replyTicket(
          ticketId,
          identity,
          { body: message.body, client_message_id: clientMessageId },
          { requestId: clientMessageId },
        );
        sendJson(socket, {
          type: 'MESSAGE_ACK',
          ticket_id: ticketId,
          client_message_id: clientMessageId,
          message: result.message,
          deduplicated: Boolean(result.deduplicated),
        });
      } catch (error) {
        sendJson(socket, {
          type: 'ERROR',
          ticket_id: ticketId,
          client_message_id: clientMessageId,
          code: error?.code ?? 'INTERNAL_ERROR',
          message: error?.message ?? 'Không thể gửi tin nhắn',
        });
      }
    }
  }

  function handleConnection(socket) {
    const timer = setTimeout(() => {
      if (!identities.has(socket)) closePolicyViolation(socket, 'Authentication required');
    }, authTimeoutMs);
    timer.unref?.();
    authTimers.set(socket, timer);

    socket.on('message', async (raw) => {
      let parsed;
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        if (!identities.has(socket)) closePolicyViolation(socket, 'Invalid authentication');
        else sendJson(socket, { type: 'ERROR', code: 'INVALID_JSON', message: 'JSON không hợp lệ' });
        return;
      }

      if (!identities.has(socket)) {
        if (parsed?.type !== 'AUTH' || typeof parsed.token !== 'string') {
          closePolicyViolation(socket, 'Invalid authentication');
          return;
        }
        try {
          const identity = await verifyJwtTokenAndSession(parsed.token, config, repository);
          clearTimeout(authTimers.get(socket));
          authTimers.delete(socket);
          registerAuthenticated(socket, identity);
          sendJson(socket, { type: 'AUTH_OK', user: { id: identity.id, role: identity.role } });
        } catch (error) {
          closePolicyViolation(
            socket,
            error?.code === 'ACCOUNT_LOCKED'
              ? 'Account locked'
              : error?.code === 'SESSION_REVOKED'
                ? 'Session revoked'
                : 'Invalid authentication',
          );
        }
        return;
      }

      await handleCommand(socket, parsed);
    });

    socket.on('close', () => cleanup(socket));
    socket.on('error', () => cleanup(socket));
  }

  function handleUpgrade(request, socket, head) {
    let pathname;
    try {
      pathname = new URL(request.url, 'http://localhost').pathname;
    } catch {
      rejectUpgrade(socket, '400 Bad Request');
      return;
    }
    if (pathname !== '/ws/support') {
      rejectUpgrade(socket, '404 Not Found');
      return;
    }
    if (closed) {
      rejectUpgrade(socket, '503 Service Unavailable');
      return;
    }
    const requestOrigin = request.headers.origin;
    if (requestOrigin && !allowedOrigins.has(requestOrigin)) {
      rejectUpgrade(socket, '403 Forbidden');
      return;
    }
    webSocketServer.handleUpgrade(request, socket, head, (client) => {
      webSocketServer.emit('connection', client, request);
    });
  }

  function collectAuthorizedRecipients(ticket) {
    const targets = new Set();
    if (!ticket) return targets;
    const ownerSockets = socketsByUser.get(ticket.customer_id);
    if (ownerSockets) {
      for (const s of ownerSockets) targets.add(s);
    }
    for (const s of staffSockets) targets.add(s);
    const roomMembers = roomSockets.get(ticket.id);
    if (roomMembers) {
      for (const s of roomMembers) {
        const memberIdentity = identities.get(s);
        if (
          memberIdentity &&
          (memberIdentity.id === ticket.customer_id || canManageSupport(memberIdentity.role))
        ) {
          targets.add(s);
        }
      }
    }
    return targets;
  }

  if (server) {
    server.on('upgrade', handleUpgrade);
  }
  webSocketServer.on('connection', handleConnection);

  return {
    publishMessageCreated({ ticket, message }) {
      if (!ticket || !message) return;
      const targets = collectAuthorizedRecipients(ticket);
      const payload = {
        type: 'MESSAGE_CREATED',
        ticket_id: ticket.id,
        message,
        ticket,
      };
      for (const s of targets) sendJson(s, payload);
    },
    publishTicketUpdated({ ticket }) {
      if (!ticket) return;
      const targets = collectAuthorizedRecipients(ticket);
      const payload = {
        type: 'TICKET_UPDATED',
        ticket_id: ticket.id,
        ticket,
      };
      for (const s of targets) sendJson(s, payload);
    },
    getConnectionCounts() {
      return {
        users: socketsByUser.size,
        staff: staffSockets.size,
        rooms: roomSockets.size,
      };
    },
    async close() {
      if (closed) return;
      closed = true;
      if (server) server.off('upgrade', handleUpgrade);
      for (const timer of authTimers.values()) clearTimeout(timer);
      authTimers.clear();
      for (const client of webSocketServer.clients) client.terminate();
      await new Promise((resolve) => webSocketServer.close(() => resolve()));
      socketsByUser.clear();
      staffSockets.clear();
      roomSockets.clear();
      socketRooms.clear();
      identities.clear();
    },
  };
}
