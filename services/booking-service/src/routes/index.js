import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { PERMISSIONS } from '../config/rbac.js';
import { authMiddleware, requirePermission, requireRole, requireRoles } from '../middleware/auth.js';
import { createBookingBillingController } from '../modules/commerce/booking-billing.js';
import { createRevenueController } from '../modules/commerce/revenue.js';

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

export function createRoutes({
  controller,
  mediaController,
  reviewController,
  operationsController,
  serviceCatalogController,
  serviceCatalogAdmin,
  serviceOrderController,
  serviceOrderManagement,
  membership,
  refunds,
  invoices,
  promotions,
  pool,
  config,
  identityClient = null,
}) {
  const router = Router();
  const auth = authMiddleware(config, identityClient);
  const admin = [auth, requireRole('ADMIN')];
  const roomManagers = [auth, requirePermission(PERMISSIONS.ROOMS_MANAGE), requireRoles('MANAGER', 'ADMIN')];
  const receptionRoles = [auth, requireRoles('RECEPTIONIST', 'MANAGER', 'ADMIN')];
  const housekeepingRoles = [auth, requireRoles('HOUSEKEEPING', 'MANAGER', 'ADMIN')];
  const housekeepingManagers = [auth, requireRoles('MANAGER', 'ADMIN')];
  const operationsRoomReaders = [auth, requireRoles('RECEPTIONIST', 'HOUSEKEEPING', 'MANAGER', 'ADMIN')];

  const ownBookingsPerm = [auth, requirePermission(PERMISSIONS.BOOKINGS_READ_OWN)];
  const ownOrderPerm = [auth, requirePermission(PERMISSIONS.SERVICES_ORDER_OWN)];
  const serviceManagePerm = [auth, requirePermission(PERMISSIONS.SERVICES_MANAGE)];
  const catalogAdminPerm = [auth, requirePermission(PERMISSIONS.SERVICES_MANAGE), requireRoles('MANAGER', 'ADMIN')];
  const paymentsReadPerm = [auth, requirePermission(PERMISSIONS.PAYMENTS_READ)];
  const paymentsManagePerm = [auth, requirePermission(PERMISSIONS.PAYMENTS_MANAGE)];
  const promotionsManagePerm = [auth, requirePermission(PERMISSIONS.PROMOTIONS_MANAGE)];
  const membershipOwnPerm = [auth, requirePermission(PERMISSIONS.MEMBERSHIP_READ_OWN)];
  const membershipSelfServePerm = [auth, requirePermission(PERMISSIONS.MEMBERSHIP_READ_OWN), requireRole('CUSTOMER')];
  const membershipManagePerm = [auth, requirePermission(PERMISSIONS.MEMBERSHIP_MANAGE)];
  const revenueReadPerm = [auth, requirePermission(PERMISSIONS.REPORTS_READ)];
  const billing = createBookingBillingController(pool);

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

  // ----- Public: phòng, dịch vụ, ưu đãi công khai, media và đánh giá -----
  router.get('/api/v1/rooms', asyncHandler(controller.listRooms));
  router.get('/api/v1/amenities', asyncHandler(controller.listAmenities));
  router.get('/api/v1/rooms/search', asyncHandler(controller.searchRooms));
  router.get('/api/v1/rooms/:id/media', asyncHandler(mediaController.listPublicMedia));
  router.get('/api/v1/rooms/:id/reviews', asyncHandler(reviewController.roomReviews));
  router.get('/api/v1/rooms/:id', asyncHandler(controller.getRoom));
  router.get('/api/v1/rooms/:id/unavailable-dates', asyncHandler(controller.unavailableDates));
  router.get('/api/v1/rooms/:id/alternatives', asyncHandler(controller.alternatives));
  router.get('/api/v1/rooms/:id/similar', asyncHandler(controller.similar));
  router.get('/api/v1/services', asyncHandler(serviceCatalogController.list));

  // ----- Booking, Payment, Review, Stay Requests, Membership, Commerce (khách đã đăng nhập) -----
  router.get('/api/v1/me/wishlist', auth, requirePermission(PERMISSIONS.ROOMS_READ), asyncHandler(controller.myWishlist));
  router.post('/api/v1/me/wishlist', auth, requirePermission(PERMISSIONS.ROOMS_READ), asyncHandler(controller.addToWishlist));
  router.delete('/api/v1/me/wishlist/:roomId', auth, requirePermission(PERMISSIONS.ROOMS_READ), asyncHandler(controller.removeFromWishlist));
  router.get('/api/v1/me/recently-viewed', auth, requirePermission(PERMISSIONS.ROOMS_READ), asyncHandler(controller.myRecentlyViewed));
  router.post('/api/v1/me/recently-viewed', auth, requirePermission(PERMISSIONS.ROOMS_READ), asyncHandler(controller.recordRecentlyViewed));
  router.post('/api/v1/bookings', auth, requirePermission(PERMISSIONS.BOOKINGS_CREATE), asyncHandler(controller.createBooking));
  router.get('/api/v1/bookings/me', ...ownBookingsPerm, asyncHandler(controller.myBookings));
  router.post('/api/v1/bookings/:bookingId/stay-requests', ...ownBookingsPerm, asyncHandler(controller.createStayRequest));
  router.get('/api/v1/bookings/:bookingId/stay-requests', ...ownBookingsPerm, asyncHandler(controller.myStayRequests));
  router.get('/api/v1/bookings/:id', ...ownBookingsPerm, asyncHandler(controller.getMyBooking));
  router.post('/api/v1/bookings/:id/payments', auth, requirePermission(PERMISSIONS.PAYMENTS_CREATE), asyncHandler(controller.createPayment));
  router.get('/api/v1/bookings/:id/payment', ...ownBookingsPerm, asyncHandler(controller.getPayment));
  router.post('/api/v1/bookings/:id/review', auth, asyncHandler(reviewController.createReview));
  router.get('/api/v1/bookings/:id/review', auth, asyncHandler(reviewController.getBookingReview));
  router.post('/api/v1/bookings/:id/cancel', ...ownBookingsPerm, asyncHandler(controller.cancelMine));
  router.post('/api/v1/bookings/:id/reschedule', ...ownBookingsPerm, asyncHandler(controller.rescheduleMine));

  router.get('/api/v1/reviews/me', auth, asyncHandler(reviewController.myReviews));
  router.patch('/api/v1/reviews/:id', auth, asyncHandler(reviewController.updateReview));
  router.delete('/api/v1/reviews/:id', auth, asyncHandler(reviewController.deleteReview));

  // ----- Commerce: Billing summary, Revenue, Promotions, Invoices, Refunds, Membership, Services -----
  router.use('/api/v1/reports/revenue', noStore);
  router.get('/api/v1/reports/revenue', ...revenueReadPerm, asyncHandler(createRevenueController(pool)));

  for (const base of ['/api/v1/promotions', '/api/v1/vouchers']) {
    router.use(base, noStore);
  }
  router.get('/api/v1/promotions', asyncHandler(promotions.publicList));
  router.post('/api/v1/promotions/quote', auth, requirePermission(PERMISSIONS.BOOKINGS_CREATE), asyncHandler(promotions.quote));
  router.get('/api/v1/promotions/manage', ...promotionsManagePerm, asyncHandler(promotions.staffList));
  router.post('/api/v1/promotions/manage', ...promotionsManagePerm, asyncHandler(promotions.createPromotion));
  router.patch('/api/v1/promotions/manage/:id', ...promotionsManagePerm, asyncHandler(promotions.updatePromotion));
  router.get('/api/v1/vouchers/manage', ...promotionsManagePerm, asyncHandler(promotions.voucherList));
  router.post('/api/v1/vouchers/manage', ...promotionsManagePerm, asyncHandler(promotions.createVoucher));
  router.patch('/api/v1/vouchers/manage/:id', ...promotionsManagePerm, asyncHandler(promotions.updateVoucher));

  router.use('/api/v1/invoices', noStore);
  router.get('/api/v1/invoices/me', ...ownBookingsPerm, asyncHandler(invoices.ownList));
  router.get('/api/v1/invoices/me/:id', ...ownBookingsPerm, asyncHandler(invoices.ownDetail));
  router.get('/api/v1/invoices/staff/payments', ...paymentsReadPerm, asyncHandler(invoices.staffPayments));
  router.get('/api/v1/invoices/staff/:id', ...paymentsReadPerm, asyncHandler(invoices.staffDetail));
  router.post('/api/v1/invoices/staff/payments/:id', ...paymentsManagePerm, asyncHandler(invoices.issue));

  router.use('/api/v1/refunds', noStore);
  router.get('/api/v1/refunds/me/bookings/:id', ...ownBookingsPerm, asyncHandler(refunds.own));
  router.get('/api/v1/refunds/staff/payments', ...paymentsReadPerm, asyncHandler(refunds.list));
  router.post('/api/v1/refunds/staff/payments/:id', ...paymentsManagePerm, asyncHandler(refunds.create));

  router.get('/api/v1/payments/bookings/:id/summary', ...ownBookingsPerm, asyncHandler(billing.own));
  router.get('/api/v1/payments/staff/bookings/:id/summary', ...paymentsReadPerm, asyncHandler(billing.staff));

  router.use('/api/v1/membership', noStore);
  router.get('/api/v1/membership/me', ...membershipOwnPerm, asyncHandler(membership.own));
  router.get('/api/v1/membership/me/loyalty', ...membershipOwnPerm, asyncHandler(membership.ownLoyalty));
  router.post('/api/v1/membership/me/enrollment', ...membershipSelfServePerm, asyncHandler(membership.enroll));
  router.patch('/api/v1/membership/me/status', ...membershipSelfServePerm, asyncHandler(membership.updateStatus));
  router.get('/api/v1/membership/manage', ...membershipManagePerm, asyncHandler(membership.list));
  router.get('/api/v1/membership/manage/:id', ...membershipManagePerm, asyncHandler(membership.detail));
  router.get('/api/v1/membership/manage/:id/loyalty', ...membershipManagePerm, asyncHandler(membership.staffLoyalty));

  router.get('/api/v1/services/admin', ...catalogAdminPerm, asyncHandler(serviceCatalogAdmin.list));
  router.post('/api/v1/services/admin', ...catalogAdminPerm, asyncHandler(serviceCatalogAdmin.create));
  router.patch('/api/v1/services/admin/:id', ...catalogAdminPerm, asyncHandler(serviceCatalogAdmin.update));
  router.post('/api/v1/services/orders', ...ownOrderPerm, asyncHandler(serviceOrderController.create));
  router.get('/api/v1/services/orders', ...ownOrderPerm, asyncHandler(serviceOrderManagement.ownList));
  router.get('/api/v1/services/orders/manage', ...serviceManagePerm, asyncHandler(serviceOrderManagement.staffList));
  router.get('/api/v1/services/orders/manage/:id', ...serviceManagePerm, asyncHandler(serviceOrderManagement.detail));
  router.post('/api/v1/services/orders/manage/:id/transitions', ...serviceManagePerm, asyncHandler(serviceOrderManagement.transition));
  router.get('/api/v1/services/orders/:id', ...ownOrderPerm, asyncHandler(serviceOrderController.getOwn));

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
