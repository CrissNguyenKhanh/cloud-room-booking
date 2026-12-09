import { ApiError } from '../utils/errors.js';
import { MAX_NIGHTS, addDays, nightsBetween, todayInVietnam } from '../utils/stay.js';

const transitions = { PENDING: ['IN_PROGRESS', 'CANCELLED'], IN_PROGRESS: ['COMPLETED', 'CANCELLED'] };

export class OperationsService {
  constructor(repository, bookingService, identityClient = null) {
    this.repository = repository;
    this.bookingService = bookingService;
    this.identityClient = identityClient;
  }
  async listHousekeepingStaff(requestId) {
    if (!this.identityClient?.listHousekeepingStaff) return [];
    const staff = await this.identityClient.listHousekeepingStaff(requestId);
    return staff
      .filter((member) => member?.id && String(member.role ?? '').toUpperCase() === 'HOUSEKEEPING')
      .map((member) => ({
        id: member.id,
        full_name: member.full_name ?? '',
        role: 'HOUSEKEEPING',
      }));
  }
  listMaintenanceRequests(filters) { return this.repository.listMaintenanceRequests(filters); }
  async createMaintenanceRequest(payload, user) {
    const today = todayInVietnam();
    const warningStartDate = payload.blockStartDate ?? today;
    const result = await this.repository.createMaintenanceRequest(payload, { ...user, today,
      warningStartDate, warningEndDate: payload.blockEndDate ?? addDays(warningStartDate, 1) });
    if (result.outcome === 'ROOM_NOT_FOUND') throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng');
    return { ...result.request, warnings: result.warnings ?? [] };
  }
  async updateMaintenanceRequest(id, changes, user) {
    const result = await this.repository.updateMaintenanceRequest(id, changes, user);
    if (result.outcome === 'NOT_FOUND') throw new ApiError(404, 'MAINTENANCE_NOT_FOUND', 'Không tìm thấy yêu cầu bảo trì');
    if (result.outcome === 'INVALID_DATES') throw new ApiError(400, 'VALIDATION_ERROR', 'Ngày kết thúc phải sau ngày bắt đầu');
    return result.request;
  }
  listStayRequests(filters, _user) { return this.repository.listStayRequests(filters); }
  async updateStayRequestStatus(id, status, user) {
    const result = await this.repository.updateStayRequestStatus(id, status, user);
    if (result.outcome === 'NOT_FOUND') throw new ApiError(404, 'STAY_REQUEST_NOT_FOUND', 'Không tìm thấy yêu cầu lưu trú');
    if (result.outcome === 'INVALID_TRANSITION') throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Không thể chuyển từ ${result.currentStatus} sang ${status}`);
    return result.request;
  }
  async getRoomUsageAnalytics(query) {
    const today = todayInVietnam();
    const startDate = query.startDate ?? today;
    const endDate = query.endDate ?? addDays(startDate, 30);
    const days = nightsBetween(startDate, endDate);
    if (days < 1 || days > 90) throw new ApiError(400, 'VALIDATION_ERROR', 'Khoảng thống kê phải từ 1 đến 90 ngày');
    return this.repository.getRoomUsageAnalytics({ startDate, endDate });
  }
  listOperationLogs(filters) { return this.repository.listOperationLogs(filters); }
  async createWalkInBooking(payload, user, idempotencyKey) {
    if (payload.check_in_date < todayInVietnam()) throw new ApiError(400, 'VALIDATION_ERROR', 'Ngày nhận phòng không được ở quá khứ');
    const nights = nightsBetween(payload.check_in_date, payload.check_out_date);
    if (nights < 1 || nights > MAX_NIGHTS) throw new ApiError(400, 'VALIDATION_ERROR', `Khoảng lưu trú phải từ 1 đến ${MAX_NIGHTS} đêm`);
    if (payload.check_in_now && payload.check_in_date !== todayInVietnam()) throw new ApiError(400, 'CHECK_IN_DATE_MUST_BE_TODAY', 'Check-in ngay chỉ áp dụng cho booking nhận phòng hôm nay');
    const result = await this.bookingService.createWalkIn(user, payload, idempotencyKey);
    return result;
  }
  async transferStayRoom(payload, user) {
    const result = await this.repository.transferStayRoom({ ...payload, userId: user.id, userRole: user.role });
    const errors = {
      STAY_NOT_FOUND: [404, 'STAY_NOT_FOUND', 'Không tìm thấy kỳ lưu trú'],
      STAY_NOT_CHECKED_IN: [409, 'STAY_NOT_CHECKED_IN', 'Kỳ lưu trú không ở trạng thái CHECKED_IN'],
      SAME_ROOM: [400, 'SAME_ROOM', 'Phòng đích phải khác phòng hiện tại'],
      ROOM_CATEGORY_CHANGE_REQUIRES_APPROVAL: [409, 'ROOM_CATEGORY_CHANGE_REQUIRES_APPROVAL', 'Booking có ưu đãi chỉ được chuyển sang phòng cùng hạng; đổi hạng cần chính sách được phê duyệt'],
      ROOM_NOT_FOUND: [404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng đích'],
      ROOM_UNAVAILABLE: [409, 'ROOM_UNAVAILABLE', 'Phòng đích không sẵn sàng hoặc bị trùng lịch'],
    };
    if (errors[result.outcome]) throw new ApiError(...errors[result.outcome]);
    return result;
  }
  getReceptionOverview(date = todayInVietnam()) { return this.repository.getReceptionOverview(date); }
  listHousekeepingTasks(filters) { return this.repository.listHousekeepingTasks(filters); }
  async createHousekeepingTask(payload, user) {
    const today = todayInVietnam();
    const warningStartDate = payload.dueAt
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(payload.dueAt))
      : today;
    const result = await this.repository.createHousekeepingTask({ ...payload, warningStartDate,
      warningEndDate: addDays(warningStartDate, 1), user: { ...user, today } });
    if (result.outcome === 'ROOM_NOT_FOUND') throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng');
    return { ...result.task, warnings: result.warnings ?? [] };
  }
  async assignHousekeepingTask(taskId, changes, user) {
    const result = await this.repository.assignHousekeepingTask(taskId, changes, user);
    if (result.outcome === 'NOT_FOUND') throw new ApiError(404, 'TASK_NOT_FOUND', 'Không tìm thấy nhiệm vụ buồng phòng');
    if (result.outcome === 'TASK_CLOSED') throw new ApiError(409, 'TASK_CLOSED', 'Không thể phân công lại nhiệm vụ đã đóng');
    return result.task;
  }
  async getOperationRooms(filters, role) {
    const result = await this.repository.getOperationRooms(filters);
    if (role === 'HOUSEKEEPING') {
      return { ...result, rooms: result.rooms.map(({ booking_code: _bookingCode, ...room }) => room) };
    }
    return result;
  }
  getOperationsCalendar(filters) { return this.repository.getOperationsCalendar(filters); }
  getOperationsArrivals(filters) { return this.repository.getOperationsArrivals(filters); }
  getOperationsDepartures(filters) { return this.repository.getOperationsDepartures(filters); }
  async checkInStay({ bookingId, bookingCode, notes }, user) {
    const result = await this.repository.checkInStay({ bookingId, bookingCode, notes, userId: user.id, userRole: user.role, date: todayInVietnam() });
    const errors = {
      BOOKING_NOT_FOUND: [404, 'BOOKING_NOT_FOUND', 'Không tìm thấy booking'],
      BOOKING_NOT_CONFIRMED: [409, 'BOOKING_NOT_CONFIRMED', 'Booking không ở trạng thái CONFIRMED'],
      ALREADY_CHECKED_IN: [409, 'STAY_ALREADY_EXISTS', 'Booking này đã có kỳ lưu trú'],
      CHECK_IN_NOT_STARTED: [409, 'CHECK_IN_NOT_STARTED', 'Chưa đến ngày nhận phòng của booking'],
      CHECK_IN_EXPIRED: [409, 'CHECK_IN_EXPIRED', 'Đã quá ngày trả phòng của booking'],
      ROOM_MAINTENANCE: [409, 'ROOM_UNAVAILABLE', 'Phòng đang được bảo trì'],
      ROOM_NOT_READY: [409, 'ROOM_NOT_READY', 'Phòng chưa sẵn sàng hoặc đang được dọn'],
    };
    if (errors[result.outcome]) throw new ApiError(...errors[result.outcome]);
    return result;
  }
  async checkOutStay(stayId, { notes }, user) {
    const result = await this.repository.checkOutStay({ stayId, userId: user.id, userRole: user.role, notes });
    if (result.outcome === 'STAY_NOT_FOUND') throw new ApiError(404, 'STAY_NOT_FOUND', 'Không tìm thấy kỳ lưu trú');
    if (result.outcome === 'STAY_NOT_CHECKED_IN') throw new ApiError(409, 'STAY_NOT_CHECKED_IN', 'Kỳ lưu trú không ở trạng thái CHECKED_IN');
    return result;
  }
  getOperationsStays(filters) { return this.repository.getOperationsStays(filters); }
  async updateRoomOperationStatus(roomId, payload, user) {
    if (user.role === 'HOUSEKEEPING' && payload.maintenanceStatus) {
      throw new ApiError(403, 'FORBIDDEN', 'Buồng phòng không có quyền báo bảo trì');
    }
    const result = await this.repository.updateRoomOperationStatus(roomId, payload, user);
    if (result.outcome === 'NOT_FOUND') throw new ApiError(404, 'ROOM_NOT_FOUND', 'Không tìm thấy phòng');
    return result.status;
  }
  async updateHousekeepingTaskStatus(taskId, status, user) {
    const result = await this.repository.updateHousekeepingTaskStatus(taskId, status, user);
    if (result.outcome === 'NOT_FOUND') throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy nhiệm vụ buồng phòng');
    if (result.outcome === 'FORBIDDEN') throw new ApiError(403, 'FORBIDDEN', 'Bạn không được giao nhiệm vụ này');
    if (result.outcome === 'INVALID_TRANSITION') throw new ApiError(409, 'INVALID_STATUS_TRANSITION', `Không thể chuyển từ ${result.status} sang ${status}`);
    return result.task;
  }
}

export { transitions as housekeepingTransitions };
