import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { authMiddleware, requireRole, requireRoles } from '../middleware/auth.js';

export function createRoutes({
  controller,
  mediaController,
  reviewController,
  operationsController,
  pool,
  config,
  identityClient = null,
}) {
  const router = Router();
  const auth = authMiddleware(config, identityClient);
  const admin = [auth, requireRole('ADMIN')];
  const roomManagers = [auth, requireRoles('MANAGER', 'ADMIN')];
  const receptionRoles = [auth, requireRoles('RECEPTIONIST', 'MANAGER', 'ADMIN')];
  const housekeepingRoles = [auth, requireRoles('HOUSEKEEPING', 'MANAGER', 'ADMIN')];
  const housekeepingManagers = [auth, requireRoles('MANAGER', 'ADMIN')];
  const operationsRoomReaders = [auth, requireRoles('RECEPTIONIST', 'HOUSEKEEPING', 'MANAGER', 'ADMIN')];

  router.get('/health', (_req, res) =>
    res.json({ status: 'ok', service: config.serviceName }),
  );

  router.get(
    '/ready',
    asyncHandler(async (_req, res) => {
      await pool.query('SELECT 1');
      res.json({ status: 'ready', service: config.serviceName });
    }),
  );

  // ----- Public: phòng, media và đánh giá -----
  router.get('/api/v1/rooms', asyncHandler(controller.listRooms));
  router.get('/api/v1/amenities', asyncHandler(controller.listAmenities));
  router.get('/api/v1/rooms/search', asyncHandler(controller.searchRooms));
  router.get('/api/v1/rooms/:id/media', asyncHandler(mediaController.listPublicMedia));
  router.get('/api/v1/rooms/:id/reviews', asyncHandler(reviewController.roomReviews));
  router.get('/api/v1/rooms/:id', asyncHandler(controller.getRoom));
  router.get('/api/v1/rooms/:id/unavailable-dates', asyncHandler(controller.unavailableDates));
  router.get('/api/v1/rooms/:id/alternatives', asyncHandler(controller.alternatives));
  router.get('/api/v1/rooms/:id/similar', asyncHandler(controller.similar));

  // ----- Booking, Payment, Review & Stay Requests (khách đã đăng nhập) -----
  router.get('/api/v1/me/wishlist', auth, asyncHandler(controller.myWishlist));
  router.post('/api/v1/me/wishlist', auth, asyncHandler(controller.addToWishlist));
  router.delete('/api/v1/me/wishlist/:roomId', auth, asyncHandler(controller.removeFromWishlist));
  router.get('/api/v1/me/recently-viewed', auth, asyncHandler(controller.myRecentlyViewed));
  router.post('/api/v1/me/recently-viewed', auth, asyncHandler(controller.recordRecentlyViewed));
  router.post('/api/v1/bookings', auth, asyncHandler(controller.createBooking));
  router.get('/api/v1/bookings/me', auth, asyncHandler(controller.myBookings));
  router.post('/api/v1/bookings/:bookingId/stay-requests', auth, asyncHandler(controller.createStayRequest));
  router.get('/api/v1/bookings/:bookingId/stay-requests', auth, asyncHandler(controller.myStayRequests));
  router.get('/api/v1/bookings/:id', auth, asyncHandler(controller.getMyBooking));
  router.post('/api/v1/bookings/:id/payments', auth, asyncHandler(controller.createPayment));
  router.get('/api/v1/bookings/:id/payment', auth, asyncHandler(controller.getPayment));
  router.post('/api/v1/bookings/:id/review', auth, asyncHandler(reviewController.createReview));
  router.get('/api/v1/bookings/:id/review', auth, asyncHandler(reviewController.getBookingReview));
  router.post('/api/v1/bookings/:id/cancel', auth, asyncHandler(controller.cancelMine));
  router.post('/api/v1/bookings/:id/reschedule', auth, asyncHandler(controller.rescheduleMine));

  router.get('/api/v1/reviews/me', auth, asyncHandler(reviewController.myReviews));
  router.patch('/api/v1/reviews/:id', auth, asyncHandler(reviewController.updateReview));
  router.delete('/api/v1/reviews/:id', auth, asyncHandler(reviewController.deleteReview));

  // ----- Operations (Lễ tân, Buồng phòng, Quản lý, Admin) -----
  router.get('/api/v1/operations/reception/overview', ...receptionRoles, asyncHandler(operationsController.receptionOverview));
  router.get('/api/v1/operations/housekeeping/staff', ...housekeepingManagers, asyncHandler(operationsController.housekeepingStaff));
  router.get('/api/v1/operations/housekeeping/tasks', ...housekeepingRoles, asyncHandler(operationsController.housekeepingTasks));
  router.post('/api/v1/operations/housekeeping/tasks', ...housekeepingManagers, asyncHandler(operationsController.createHousekeepingTask));
  router.patch('/api/v1/operations/housekeeping/tasks/:taskId/assign', ...housekeepingManagers, asyncHandler(operationsController.assignHousekeepingTask));
  router.patch('/api/v1/operations/housekeeping/tasks/:taskId/status', ...housekeepingRoles, asyncHandler(operationsController.updateHousekeepingTaskStatus));
  router.get('/api/v1/operations/rooms', ...operationsRoomReaders, asyncHandler(operationsController.operationRooms));
  router.patch('/api/v1/operations/rooms/:roomId/status', ...housekeepingRoles, asyncHandler(operationsController.updateRoomOperationStatus));
  router.get('/api/v1/operations/calendar', ...receptionRoles, asyncHandler(operationsController.operationsCalendar));
  router.get('/api/v1/operations/arrivals', ...receptionRoles, asyncHandler(operationsController.operationsArrivals));
  router.get('/api/v1/operations/departures', ...receptionRoles, asyncHandler(operationsController.operationsDepartures));
  router.post('/api/v1/operations/check-in', ...receptionRoles, asyncHandler(operationsController.checkInStay));
  router.post('/api/v1/operations/stays/:stayId/check-out', ...receptionRoles, asyncHandler(operationsController.checkOutStay));
  router.get('/api/v1/operations/stays', ...receptionRoles, asyncHandler(operationsController.operationsStays));
  router.post('/api/v1/operations/walk-in-bookings', ...receptionRoles, asyncHandler(operationsController.createWalkInBooking));
  router.post('/api/v1/operations/stays/:stayId/transfer', ...receptionRoles, asyncHandler(operationsController.transferStayRoom));
  router.get('/api/v1/operations/maintenance', ...operationsRoomReaders, asyncHandler(operationsController.listMaintenanceRequests));
  router.post('/api/v1/operations/maintenance', ...housekeepingManagers, asyncHandler(operationsController.createMaintenanceRequest));
  router.patch('/api/v1/operations/maintenance/:id/status', ...housekeepingManagers, asyncHandler(operationsController.updateMaintenanceRequestStatus));
  router.get('/api/v1/operations/stay-requests', ...operationsRoomReaders, asyncHandler(operationsController.listStayRequests));
  router.patch('/api/v1/operations/stay-requests/:id/status', ...operationsRoomReaders, asyncHandler(operationsController.updateStayRequestStatus));
  router.get('/api/v1/operations/analytics/room-usage', ...receptionRoles, asyncHandler(operationsController.roomUsageAnalytics));
  router.get('/api/v1/operations/logs', ...housekeepingManagers, asyncHandler(operationsController.operationLogs));

  // ----- Admin: quản lý phòng, media, booking, đánh giá và outbox -----
  router.post('/api/v1/admin/rooms', ...roomManagers, asyncHandler(controller.createRoom));
  router.get('/api/v1/admin/rooms', ...roomManagers, asyncHandler(controller.listAdminRooms));
  router.get('/api/v1/admin/rooms/:id/future-bookings', ...roomManagers, asyncHandler(controller.listFutureRoomBookings));
  router.patch('/api/v1/admin/rooms/:id', ...roomManagers, asyncHandler(controller.updateRoom));
  router.post('/api/v1/admin/rooms/:id/media', ...roomManagers, asyncHandler(mediaController.uploadMedia));
  router.get('/api/v1/admin/rooms/:id/media', ...roomManagers, asyncHandler(mediaController.listMedia));
  router.put('/api/v1/admin/rooms/:id/media/:mediaId/file', ...roomManagers, asyncHandler(mediaController.replaceMediaFile));
  router.patch('/api/v1/admin/rooms/:id/media/:mediaId', ...roomManagers, asyncHandler(mediaController.updateMedia));
  router.delete('/api/v1/admin/rooms/:id/media/:mediaId', ...roomManagers, asyncHandler(mediaController.deleteMedia));
  router.get('/api/v1/admin/bookings', ...admin, asyncHandler(controller.listBookings));
  router.post('/api/v1/admin/bookings/:id/cancel', ...admin, asyncHandler(controller.cancelAdmin));
  router.get('/api/v1/admin/reviews', ...admin, asyncHandler(reviewController.listReviewsAdmin));
  router.patch('/api/v1/admin/reviews/:id/status', ...admin, asyncHandler(reviewController.setReviewStatus));
  router.get('/api/v1/admin/outbox', ...admin, asyncHandler(controller.listOutbox));
  router.post('/api/v1/admin/outbox/retry', ...admin, asyncHandler(controller.retryOutbox));

  return router;
}
