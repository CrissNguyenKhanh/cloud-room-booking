import { z } from 'zod';

const overviewQuery = z.object({ date: z.iso.date().optional() }).strict();
const taskQuery = z.object({
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  mine: z.enum(['true', 'false']).optional()
}).strict();
const taskId = z.uuid();
const statusBody = z.object({ status: z.enum(['IN_PROGRESS', 'COMPLETED', 'CANCELLED']) }).strict();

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
    }
  };
}
