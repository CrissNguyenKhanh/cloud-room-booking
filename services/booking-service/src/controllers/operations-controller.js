import { z } from 'zod';
import { addDays, nightsBetween, todayInVietnam } from '../utils/stay.js';
import { ApiError } from '../utils/errors.js';

const overviewQuery = z.object({ date: z.iso.date().optional() }).strict();
const taskQuery = z.object({
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  mine: z.enum(['true', 'false']).optional(),
  assignedTo: z.string().trim().min(1).max(200).optional(),
  taskType: z.enum(['CHECKOUT_CLEAN', 'STAY_OVER', 'DEEP_CLEAN', 'INSPECTION']).optional(),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
  roomId: z.uuid().optional(),
}).strict();
const taskId = z.uuid();
const statusBody = z.object({ status: z.enum(['IN_PROGRESS', 'COMPLETED', 'CANCELLED']) }).strict();
const taskBody = z.object({
  roomId: z.uuid(), taskType: z.enum(['CHECKOUT_CLEAN', 'STAY_OVER', 'DEEP_CLEAN', 'INSPECTION']).default('STAY_OVER'),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
  // Empty string remains a create-form shorthand for unassigned; whitespace-only input is invalid.
  assignedTo: z.string().max(200).refine((value) => value === '' || value.trim().length > 0)
    .transform((value) => value.trim()).nullable().optional(),
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(), notes: z.string().max(2000).nullable().optional(),
}).strict();
const assignBody = z.object({
  assignedTo: z.string().trim().min(1).max(200).nullable().optional(),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(), notes: z.string().max(2000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Cần ít nhất một trường để cập nhật');
const roomsQuery = z.object({
  floor: z.coerce.number().int().min(-10).max(200).optional(),
  housekeepingStatus: z.enum(['CLEAN', 'DIRTY', 'CLEANING', 'INSPECTED']).optional(),
  maintenanceStatus: z.enum(['NONE', 'NEEDED', 'IN_PROGRESS']).optional(),
  occupancyStatus: z.enum(['VACANT', 'OCCUPIED', 'ARRIVING_TODAY']).optional(),
}).strict();
const roomIdSchema = z.uuid();
const roomStatusBody = z.object({
  housekeepingStatus: z.enum(['CLEAN', 'DIRTY', 'CLEANING', 'INSPECTED']).optional(),
  maintenanceStatus: z.enum(['NONE', 'NEEDED', 'IN_PROGRESS']).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Cần cập nhật ít nhất một trạng thái');
const calendarQuery = z.object({
  startDate: z.iso.date().optional(), endDate: z.iso.date().optional(),
  floor: z.coerce.number().int().min(-10).max(200).optional(),
  roomType: z.string().trim().min(1).max(50).optional(),
}).strict();
const arrivalsQuery = z.object({
  date: z.iso.date().optional(), search: z.string().trim().max(100).optional(),
  status: z.enum(['ALL', 'PENDING_CHECKIN', 'CHECKED_IN']).default('ALL'),
}).strict();
const departuresQuery = z.object({
  date: z.iso.date().optional(), search: z.string().trim().max(100).optional(),
  overdueOnly: z.enum(['true', 'false']).default('false'),
}).strict();
const checkInBody = z.object({
  bookingId: z.uuid().optional(), bookingCode: z.string().trim().min(1).max(100).optional(),
  qrCode: z.string().trim().min(1).max(150).optional(), notes: z.string().max(2000).optional(),
}).strict().refine((value) => value.bookingId || value.bookingCode || value.qrCode,
  { message: 'Cần bookingId, bookingCode hoặc qrCode' });
const checkOutBody = z.object({ notes: z.string().max(2000).optional() }).strict();
const staysQuery = z.object({ status: z.enum(['CHECKED_IN', 'CHECKED_OUT', 'ALL']).default('CHECKED_IN'),
  search: z.string().trim().max(100).optional(), floor: z.coerce.number().int().min(-10).max(200).optional() }).strict();
const walkInBody = z.object({ roomId: z.uuid(), checkInDate: z.iso.date(), checkOutDate: z.iso.date(),
  guests: z.number().int().min(1).max(20), notes: z.string().max(2000).optional(), checkInNow: z.boolean().default(false) }).strict();
const transferBody = z.object({ targetRoomId: z.uuid(), reason: z.string().trim().min(1).max(2000) }).strict();
const maintenanceQuery = z.object({ status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED']).optional(),
  roomId: z.uuid().optional(), priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional() }).strict();
const maintenanceBody = z.object({ roomId: z.uuid(), title: z.string().trim().min(2).max(160),
  description: z.string().max(4000).optional(), priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
  blockStartDate: z.iso.date().optional(), blockEndDate: z.iso.date().optional() }).strict()
  .refine((value) => !value.blockStartDate || !value.blockEndDate || value.blockEndDate > value.blockStartDate,
    { path: ['blockEndDate'], message: 'blockEndDate must be after blockStartDate' });
const maintenanceStatusBody = z.object({ status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED']),
  blockStartDate: z.iso.date().nullable().optional(), blockEndDate: z.iso.date().nullable().optional() }).strict()
  .refine((value) => !value.blockStartDate || !value.blockEndDate || value.blockEndDate > value.blockStartDate,
    { path: ['blockEndDate'], message: 'blockEndDate must be after blockStartDate' });
const stayRequestQuery = z.object({ status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  category: z.enum(['AMENITIES', 'CLEANING', 'MAINTENANCE', 'LATE_CHECKOUT', 'OTHER']).optional(), roomId: z.uuid().optional() }).strict();
const stayRequestStatusBody = z.object({ status: z.enum(['IN_PROGRESS', 'COMPLETED', 'CANCELLED']) }).strict();
const analyticsQuery = z.object({ startDate: z.iso.date().optional(), endDate: z.iso.date().optional() }).strict();
const logsQuery = z.object({ action: z.string().trim().min(1).max(100).optional(), entityType: z.string().trim().min(1).max(100).optional(),
  roomId: z.uuid().optional(), startDate: z.iso.date().optional(), endDate: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) }).strict()
  .refine((value) => !value.startDate || !value.endDate || value.endDate >= value.startDate,
    { path: ['endDate'], message: 'endDate must not precede startDate' });

export function createOperationsController({ service, dispatcher = null }) {
  async function dispatchAfterCommit(eventId, requestId) {
    if (!eventId || !dispatcher?.dispatchById) return;
    try {
      await dispatcher.dispatchById(eventId, requestId);
    } catch (error) {
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        service: 'booking-service',
        request_id: requestId,
        level: 'error',
        event: 'outbox_immediate_dispatch_failed',
        message: error.message,
      }));
    }
  }

  return {
    receptionOverview: async (req, res) => res.json({ data: await service.getReceptionOverview(overviewQuery.parse(req.query).date) }),
    housekeepingTasks: async (req, res) => {
      const query = taskQuery.parse(req.query);
      const mine = req.user.role === 'HOUSEKEEPING' && query.mine === 'true';
      res.json({ data: await service.listHousekeepingTasks({ ...query, mine,
        userId: mine ? req.user.id : undefined }) });
    },
    housekeepingStaff: async (req, res) => {
      res.json({ data: await service.listHousekeepingStaff(req.requestId) });
    },
    createHousekeepingTask: async (req, res) => {
      const payload = taskBody.parse(req.body);
      const data = await service.createHousekeepingTask({ ...payload,
        assignedTo: payload.assignedTo?.trim() || null }, req.user);
      res.status(201).json({ data });
    },
    assignHousekeepingTask: async (req, res) => {
      const payload = assignBody.parse(req.body);
      const changes = { ...payload };
      if (Object.hasOwn(changes, 'assignedTo')) changes.assignedTo = changes.assignedTo?.trim() || null;
      res.json({ data: await service.assignHousekeepingTask(taskId.parse(req.params.taskId), changes, req.user) });
    },
    updateHousekeepingTaskStatus: async (req, res) => {
      const data = await service.updateHousekeepingTaskStatus(taskId.parse(req.params.taskId), statusBody.parse(req.body).status, req.user);
      res.json({ data });
    },
    operationRooms: async (req, res) => {
      const filters = roomsQuery.parse(req.query);
      res.json({ data: await service.getOperationRooms({ date: todayInVietnam(), ...filters }, req.user.role) });
    },
    updateRoomOperationStatus: async (req, res) => {
      const roomId = roomIdSchema.parse(req.params.roomId);
      const payload = roomStatusBody.parse(req.body);
      res.json({ data: await service.updateRoomOperationStatus(roomId, payload, req.user) });
    },
    operationsCalendar: async (req, res) => {
      const query = calendarQuery.parse(req.query);
      const startDate = query.startDate ?? todayInVietnam();
      const endDate = query.endDate ?? addDays(startDate, 7);
      const range = nightsBetween(startDate, endDate);
      if (range < 1 || range > 31) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Khoảng ngày phải từ 1 đến 31 ngày');
      }
      res.json({ data: await service.getOperationsCalendar({ ...query, startDate, endDate }) });
    },
    operationsArrivals: async (req, res) => {
      const query = arrivalsQuery.parse(req.query);
      res.json({ data: await service.getOperationsArrivals({ ...query, date: query.date ?? todayInVietnam() }) });
    },
    operationsDepartures: async (req, res) => {
      const query = departuresQuery.parse(req.query);
      res.json({ data: await service.getOperationsDepartures({ ...query, date: query.date ?? todayInVietnam(), overdueOnly: query.overdueOnly === 'true' }) });
    },
    checkInStay: async (req, res) => {
      const input = checkInBody.parse(req.body);
      const qrValue = input.qrCode?.replace(/^CLOUDSTAY:/i, '').trim();
      const bookingCode = input.bookingCode ?? qrValue;
      const result = await service.checkInStay({ bookingId: input.bookingId, bookingCode, notes: input.notes }, req.user);
      const { outcome: _outcome, ...data } = result;
      res.status(201).json({ data });
    },
    checkOutStay: async (req, res) => {
      const stayId = z.uuid().parse(req.params.stayId);
      const result = await service.checkOutStay(stayId, checkOutBody.parse(req.body), req.user);
      await dispatchAfterCommit(result.eventId, req.requestId);
      const { outcome: _outcome, eventId: _eventId, ...data } = result;
      res.json({ data });
    },
    operationsStays: async (req, res) => {
      const query = staysQuery.parse(req.query);
      res.json({ data: await service.getOperationsStays(query) });
    },
    createWalkInBooking: async (req, res) => {
      const input = walkInBody.parse(req.body);
      const result = await service.createWalkInBooking({ room_id: input.roomId,
        check_in_date: input.checkInDate, check_out_date: input.checkOutDate, guests: input.guests,
        notes: input.notes, check_in_now: input.checkInNow }, req.user, req.get('Idempotency-Key'));
      await dispatchAfterCommit(result.eventId, req.requestId);
      const { eventId: _eventId, stay, ...data } = result;
      res.status(201).json({ data: { ...data, ...(stay ? { stay } : {}) } });
    },
    transferStayRoom: async (req, res) => {
      const stayId = z.uuid().parse(req.params.stayId);
      const input = transferBody.parse(req.body);
      res.json({ data: await service.transferStayRoom({ stayId, targetRoomId: input.targetRoomId, reason: input.reason }, req.user) });
    },
    listMaintenanceRequests: async (req, res) => res.json({ data: await service.listMaintenanceRequests(maintenanceQuery.parse(req.query)) }),
    createMaintenanceRequest: async (req, res) => {
      const input = maintenanceBody.parse(req.body);
      if (req.user.role === 'HOUSEKEEPING' && (input.blockStartDate || input.blockEndDate)) {
        throw new ApiError(403, 'FORBIDDEN', 'Housekeeping cannot block room availability');
      }
      const result = await service.createMaintenanceRequest(input, req.user);
      res.status(201).json({ data: result });
    },
    updateMaintenanceRequestStatus: async (req, res) => {
      const id = z.uuid().parse(req.params.id);
      res.json({ data: await service.updateMaintenanceRequest(id, maintenanceStatusBody.parse(req.body), req.user) });
    },
    listStayRequests: async (req, res) => res.json({ data: await service.listStayRequests(stayRequestQuery.parse(req.query), req.user) }),
    updateStayRequestStatus: async (req, res) => {
      const id = z.uuid().parse(req.params.id);
      res.json({ data: await service.updateStayRequestStatus(id, stayRequestStatusBody.parse(req.body).status, req.user) });
    },
    roomUsageAnalytics: async (req, res) => res.json({ data: await service.getRoomUsageAnalytics(analyticsQuery.parse(req.query)) }),
    operationLogs: async (req, res) => res.json(await service.listOperationLogs(logsQuery.parse(req.query))),
  };
}
