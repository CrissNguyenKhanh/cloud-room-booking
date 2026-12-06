import { z } from 'zod';
import { todayInVietnam } from '../utils/stay.js';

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
  };
}
