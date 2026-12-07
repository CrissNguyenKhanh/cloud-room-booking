import { z } from 'zod';
import { addDays, nightsBetween, todayInVietnam } from '../utils/stay.js';
import { ApiError } from '../utils/errors.js';

const overviewQuery = z.object({ date: z.iso.date().optional() }).strict();
const taskQuery = z.object({
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  mine: z.enum(['true', 'false']).optional()
}).strict();
const taskId = z.uuid();
const statusBody = z.object({ status: z.enum(['IN_PROGRESS', 'COMPLETED', 'CANCELLED']) }).strict();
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

export function createOperationsController({ service }) {
  return {
    receptionOverview: async (req, res) => res.json({ data: await service.getReceptionOverview(overviewQuery.parse(req.query).date) }),
    housekeepingTasks: async (req, res) => {
      const query = taskQuery.parse(req.query);
      res.json({ data: await service.listHousekeepingTasks({ status: query.status, mine: query.mine === 'true',
        userId: req.user.role === 'HOUSEKEEPING' ? req.user.id : undefined }) });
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
      const { outcome: _outcome, ...data } = result;
      res.json({ data });
    },
    operationsStays: async (req, res) => {
      const query = staysQuery.parse(req.query);
      res.json({ data: await service.getOperationsStays(query) });
    },
  };
}
