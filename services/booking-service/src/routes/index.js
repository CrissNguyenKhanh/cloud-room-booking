import { Router } from "express";
import { asyncHandler } from "../utils/errors.js";
import { requireAnyRole, requirePermission, requireRole } from "../middleware/auth.js";
import { requireOwnServiceOrdering, requireServiceOrderManagement } from "../modules/commerce/service-order-controller.js";
import { createBookingBillingController } from "../modules/commerce/booking-billing.js";
import { requireServiceCatalogAdmin } from "../modules/commerce/service-catalog-admin-controller.js";

import { createRevenueController } from "../modules/commerce/revenue.js";

import { PERMISSIONS } from "../config/rbac.js";

export function createRoutes({ authenticate: auth, controller, mediaController, operationsController, reviewController, serviceCatalogController,
  serviceCatalogAdmin, serviceOrderController, serviceOrderManagement, membership, refunds, invoices, promotions, pool, config }) {
  const router = Router();
  const admin = [auth, requireRole("ADMIN")];
  const receptionRoles = [auth, requireAnyRole(["RECEPTIONIST", "MANAGER", "ADMIN"])];
  const housekeepingRoles = [auth, requireAnyRole(["HOUSEKEEPING", "MANAGER", "ADMIN"])];
  const operationsRoomReaders = [auth, requireAnyRole(["RECEPTIONIST", "HOUSEKEEPING", "MANAGER", "ADMIN"])];
  const billing = createBookingBillingController(pool);
  const revenuePath = "/api/v1/reports/revenue";
  router.use(revenuePath, (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.get(revenuePath, auth, requirePermission(PERMISSIONS.REPORTS_READ), asyncHandler(createRevenueController(pool)));
  for (const base of ["/api/v1/promotions", "/api/v1/vouchers"]) {
    router.use(base, (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  }
  router.get("/api/v1/promotions", asyncHandler(promotions.publicList));
  router.post("/api/v1/promotions/quote", auth, asyncHandler(promotions.quote));
  router.get("/api/v1/promotions/manage", auth, requirePermission(PERMISSIONS.PROMOTIONS_MANAGE), asyncHandler(promotions.staffList));
  router.post("/api/v1/promotions/manage", auth, requirePermission(PERMISSIONS.PROMOTIONS_MANAGE), asyncHandler(promotions.createPromotion));
  router.patch("/api/v1/promotions/manage/:id", auth, requirePermission(PERMISSIONS.PROMOTIONS_MANAGE), asyncHandler(promotions.updatePromotion));
  router.get("/api/v1/vouchers/manage", auth, requirePermission(PERMISSIONS.PROMOTIONS_MANAGE), asyncHandler(promotions.voucherList));
  router.post("/api/v1/vouchers/manage", auth, requirePermission(PERMISSIONS.PROMOTIONS_MANAGE), asyncHandler(promotions.createVoucher));
  router.patch("/api/v1/vouchers/manage/:id", auth, requirePermission(PERMISSIONS.PROMOTIONS_MANAGE), asyncHandler(promotions.updateVoucher));
  router.use("/api/v1/invoices", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.get("/api/v1/invoices/me", auth, asyncHandler(invoices.ownList));
  router.get("/api/v1/invoices/me/:id", auth, asyncHandler(invoices.ownDetail));
  router.get("/api/v1/invoices/staff/payments", auth, requirePermission(PERMISSIONS.PAYMENTS_READ), asyncHandler(invoices.staffPayments));
  router.get("/api/v1/invoices/staff/:id", auth, requirePermission(PERMISSIONS.PAYMENTS_READ), asyncHandler(invoices.staffDetail));
  router.post("/api/v1/invoices/staff/payments/:id", auth, requirePermission(PERMISSIONS.PAYMENTS_MANAGE), asyncHandler(invoices.issue));
  router.use("/api/v1/refunds", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.get("/api/v1/refunds/me/bookings/:id", auth, asyncHandler(refunds.own));
  router.get("/api/v1/refunds/staff/payments", auth, requirePermission(PERMISSIONS.PAYMENTS_READ), asyncHandler(refunds.list));
  router.post("/api/v1/refunds/staff/payments/:id", auth, requirePermission(PERMISSIONS.PAYMENTS_MANAGE), asyncHandler(refunds.create));
  router.get("/api/v1/payments/bookings/:id/summary", auth, asyncHandler(billing.own));
  router.get("/api/v1/payments/staff/bookings/:id/summary", auth, requirePermission(PERMISSIONS.PAYMENTS_READ), asyncHandler(billing.staff));
  router.get("/health", (_req, res) =>
    res.json({ status: "ok", service: config.serviceName }),
  );
  router.get(
    "/ready",
    asyncHandler(async (_req, res) => {
      await pool.query("SELECT 1");
      res.json({ status: "ready", service: config.serviceName });
    }),
  );
  router.use("/api/v1/membership", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.get("/api/v1/membership/me", auth, requirePermission(PERMISSIONS.MEMBERSHIP_READ_OWN), asyncHandler(membership.own));
  router.get("/api/v1/membership/me/loyalty", auth, requirePermission(PERMISSIONS.MEMBERSHIP_READ_OWN), asyncHandler(membership.ownLoyalty));
  router.post("/api/v1/membership/me/enrollment", auth, asyncHandler(membership.enroll));
  router.patch("/api/v1/membership/me/status", auth, asyncHandler(membership.updateStatus));
  router.get("/api/v1/membership/manage", auth, requirePermission(PERMISSIONS.MEMBERSHIP_MANAGE), asyncHandler(membership.list));
  router.get("/api/v1/membership/manage/:id", auth, requirePermission(PERMISSIONS.MEMBERSHIP_MANAGE), asyncHandler(membership.detail));
  router.get("/api/v1/membership/manage/:id/loyalty", auth, requirePermission(PERMISSIONS.MEMBERSHIP_MANAGE), asyncHandler(membership.staffLoyalty));
  router.get("/api/v1/rooms", asyncHandler(controller.listRooms));
  router.get("/api/v1/services", asyncHandler(serviceCatalogController.list));
  router.get("/api/v1/services/admin", auth, requireServiceCatalogAdmin, asyncHandler(serviceCatalogAdmin.list));
  router.post("/api/v1/services/admin", auth, requireServiceCatalogAdmin, asyncHandler(serviceCatalogAdmin.create));
  router.patch("/api/v1/services/admin/:id", auth, requireServiceCatalogAdmin, asyncHandler(serviceCatalogAdmin.update));
  router.post("/api/v1/services/orders", auth, requirePermission(PERMISSIONS.SERVICES_ORDER_OWN), requireOwnServiceOrdering, asyncHandler(serviceOrderController.create));
  router.get("/api/v1/services/orders", auth, requirePermission(PERMISSIONS.SERVICES_ORDER_OWN), requireOwnServiceOrdering, asyncHandler(serviceOrderManagement.ownList));
  router.get("/api/v1/services/orders/manage", auth, requirePermission(PERMISSIONS.SERVICES_MANAGE), requireServiceOrderManagement, asyncHandler(serviceOrderManagement.staffList));
  router.get("/api/v1/services/orders/manage/:id", auth, requirePermission(PERMISSIONS.SERVICES_MANAGE), requireServiceOrderManagement, asyncHandler(serviceOrderManagement.detail));
  router.post("/api/v1/services/orders/manage/:id/transitions", auth, requirePermission(PERMISSIONS.SERVICES_MANAGE), requireServiceOrderManagement,
    asyncHandler(serviceOrderManagement.transition));
  router.get("/api/v1/services/orders/:id", auth, requirePermission(PERMISSIONS.SERVICES_ORDER_OWN), requireOwnServiceOrdering, asyncHandler(serviceOrderController.getOwn));
  router.get("/api/v1/rooms/search", asyncHandler(controller.searchRooms));
  router.get(
    "/api/v1/rooms/:id/media",
    asyncHandler(mediaController.listPublicMedia),
  );
  router.get(
    "/api/v1/rooms/:id/reviews",
    asyncHandler(reviewController.roomReviews),
  );
  router.get("/api/v1/rooms/:id", asyncHandler(controller.getRoom));
  router.get(
    "/api/v1/rooms/:id/unavailable-dates",
    asyncHandler(controller.unavailableDates),
  );
  router.get(
    "/api/v1/rooms/:id/alternatives",
    asyncHandler(controller.alternatives),
  );
  router.post("/api/v1/bookings", auth, asyncHandler(controller.createBooking));
  router.get("/api/v1/bookings/me", auth, asyncHandler(controller.myBookings));
  router.get(
    "/api/v1/bookings/:id",
    auth,
    asyncHandler(controller.getMyBooking),
  );
  router.post(
    "/api/v1/bookings/:id/payments",
    auth,
    requirePermission(PERMISSIONS.PAYMENTS_CREATE),
    asyncHandler(controller.createPayment),
  );
  router.get(
    "/api/v1/bookings/:id/payment",
    auth,
    asyncHandler(controller.getPayment),
  );
  router.post(
    "/api/v1/bookings/:id/review",
    auth,
    asyncHandler(reviewController.createReview),
  );
  router.get(
    "/api/v1/bookings/:id/review",
    auth,
    asyncHandler(reviewController.getBookingReview),
  );
  router.post(
    "/api/v1/bookings/:id/cancel",
    auth,
    asyncHandler(controller.cancelMine),
  );
  router.get(
    "/api/v1/reviews/me",
    auth,
    asyncHandler(reviewController.myReviews),
  );
  router.patch(
    "/api/v1/reviews/:id",
    auth,
    asyncHandler(reviewController.updateReview),
  );
  router.delete(
    "/api/v1/reviews/:id",
    auth,
    asyncHandler(reviewController.deleteReview),
  );
  router.post(
    "/api/v1/admin/rooms",
    ...admin,
    asyncHandler(controller.createRoom),
  );
  router.get(
    "/api/v1/admin/rooms",
    ...admin,
    asyncHandler(controller.listAdminRooms),
  );
  router.patch(
    "/api/v1/admin/rooms/:id",
    ...admin,
    asyncHandler(controller.updateRoom),
  );
  router.post(
    "/api/v1/admin/rooms/:id/media",
    ...admin,
    asyncHandler(mediaController.uploadMedia),
  );
  router.get(
    "/api/v1/admin/rooms/:id/media",
    ...admin,
    asyncHandler(mediaController.listMedia),
  );
  router.put(
    "/api/v1/admin/rooms/:id/media/:mediaId/file",
    ...admin,
    asyncHandler(mediaController.replaceMediaFile),
  );
  router.patch(
    "/api/v1/admin/rooms/:id/media/:mediaId",
    ...admin,
    asyncHandler(mediaController.updateMedia),
  );
  router.delete(
    "/api/v1/admin/rooms/:id/media/:mediaId",
    ...admin,
    asyncHandler(mediaController.deleteMedia),
  );
  router.get(
    "/api/v1/admin/bookings",
    ...admin,
    asyncHandler(controller.listBookings),
  );
  router.post(
    "/api/v1/admin/bookings/:id/cancel",
    ...admin,
    asyncHandler(controller.cancelAdmin),
  );
  router.get(
    "/api/v1/admin/reviews",
    ...admin,
    asyncHandler(reviewController.listReviewsAdmin),
  );
  router.patch(
    "/api/v1/admin/reviews/:id/status",
    ...admin,
    asyncHandler(reviewController.setReviewStatus),
  );
  router.get(
    "/api/v1/admin/outbox",
    ...admin,
    asyncHandler(controller.listOutbox),
  );
  router.post(
    "/api/v1/admin/outbox/retry",
    ...admin,
    asyncHandler(controller.retryOutbox),
  );
  router.get('/api/v1/operations/reception/overview', ...receptionRoles, asyncHandler(operationsController.receptionOverview));
  router.get('/api/v1/operations/housekeeping/tasks', ...housekeepingRoles, asyncHandler(operationsController.housekeepingTasks));
  router.patch('/api/v1/operations/housekeeping/tasks/:taskId/status', ...housekeepingRoles, asyncHandler(operationsController.updateHousekeepingTaskStatus));
  router.get('/api/v1/operations/rooms', ...operationsRoomReaders, asyncHandler(operationsController.operationRooms));
  router.patch('/api/v1/operations/rooms/:roomId/status', ...housekeepingRoles, asyncHandler(operationsController.updateRoomOperationStatus));
  router.get('/api/v1/operations/calendar', ...receptionRoles, asyncHandler(operationsController.operationsCalendar));
  router.get('/api/v1/operations/arrivals', ...receptionRoles, asyncHandler(operationsController.operationsArrivals));
  router.get('/api/v1/operations/departures', ...receptionRoles, asyncHandler(operationsController.operationsDepartures));
  return router;
}
