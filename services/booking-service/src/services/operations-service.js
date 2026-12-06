import { ApiError } from '../utils/errors.js';
import { todayInVietnam } from '../utils/stay.js';

const transitions = { PENDING: ['IN_PROGRESS', 'CANCELLED'], IN_PROGRESS: ['COMPLETED', 'CANCELLED'] };

export class OperationsService {
  constructor(repository) { this.repository = repository; }
  getReceptionOverview(date = todayInVietnam()) { return this.repository.getReceptionOverview(date); }
  listHousekeepingTasks(filters) { return this.repository.listHousekeepingTasks(filters); }
  async updateHousekeepingTaskStatus(taskId, status, user) {
    const result = await this.repository.updateHousekeepingTaskStatus(taskId, status, user);
    if (result.outcome === 'NOT_FOUND') throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy nhiệm vụ buồng phòng');
    if (result.outcome === 'FORBIDDEN') throw new ApiError(403, 'FORBIDDEN', 'Bạn không được giao nhiệm vụ này');
    if (result.outcome === 'INVALID_TRANSITION') throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Không thể chuyển từ ${result.status} sang ${status}`);
    return result.task;
  }
}

export { transitions as housekeepingTransitions };
