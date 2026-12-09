import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { BookingRepository } from './repositories/booking-repository.js';
import { ReviewRepository } from './repositories/review-repository.js';
import { OperationsRepository } from './repositories/operations-repository.js';
import { BookingService } from './services/booking-service.js';
import { ReviewService } from './services/review-service.js';
import { PaymentService } from './services/payment-service.js';
import { MockPaymentProvider } from './services/payment-provider.js';
import { OperationsService } from './services/operations-service.js';
import { createIdentityClient, createNotificationClient } from './services/service-clients.js';
import { OutboxDispatcher } from './services/outbox-dispatcher.js';
import { createMediaStorage } from './services/media-storage.js';
import { MediaService } from './services/media-service.js';
import { createMediaController } from './controllers/media-controller.js';
import { createBookingController } from './controllers/booking-controller.js';
import { createReviewController } from './controllers/review-controller.js';
import { createOperationsController } from './controllers/operations-controller.js';
import { createRoutes } from './routes/index.js';
import { ServiceCatalogRepository } from './modules/commerce/service-catalog-repository.js';
import { ServiceCatalogService } from './modules/commerce/service-catalog-service.js';
import { createServiceCatalogController } from './modules/commerce/service-catalog-controller.js';
import { ServiceCatalogAdminRepository } from './modules/commerce/service-catalog-admin-repository.js';
import { ServiceCatalogAdminService } from './modules/commerce/service-catalog-admin-service.js';
import { createServiceCatalogAdminController } from './modules/commerce/service-catalog-admin-controller.js';
import { ServiceOrderRepository } from './modules/commerce/service-order-repository.js';
import { ServiceOrderService } from './modules/commerce/service-order-service.js';
import { createServiceOrderController } from './modules/commerce/service-order-controller.js';
import { ServiceOrderManagementRepository } from './modules/commerce/service-order-management-repository.js';
import { ServiceOrderManagementService } from './modules/commerce/service-order-management-service.js';
import { createServiceOrderManagementController } from './modules/commerce/service-order-management-controller.js';
import { LoyaltyRepository } from './modules/commerce/loyalty-repository.js';
import { MembershipRepository } from './modules/commerce/membership-repository.js';
import { createMembershipController } from './modules/commerce/membership-controller.js';
import { createInvoiceController } from './modules/commerce/invoices.js';
import { createPromotionsController } from './modules/commerce/promotions-controller.js';
import { PromotionPricing } from './modules/commerce/promotion-pricing.js';
import { createRefundController } from './modules/commerce/refunds.js';
import { requestContext } from './middleware/request-context.js';
import { errorHandler, notFound } from './middleware/error-handler.js';

export function createApp({
  pool,
  config,
  repository = new BookingRepository(pool),
  reviewRepository = new ReviewRepository(pool),
  operationsRepository = new OperationsRepository(pool),
  reviewService,
  reviewController,
  operationsService,
  operationsController,
  identityClient = createIdentityClient(config),
  notificationClient = createNotificationClient(config),
  dispatcher,
  paymentProvider = new MockPaymentProvider(config.paymentDemo),
  mediaStorage = createMediaStorage(config),
  serviceCatalogRepository = new ServiceCatalogRepository(pool),
  serviceOrderRepository = new ServiceOrderRepository(pool),
  serviceOrderManagementRepository = new ServiceOrderManagementRepository(pool),
  serviceCatalogAdminRepository = new ServiceCatalogAdminRepository(pool),
  membershipRepository = new MembershipRepository(pool),
  loyaltyRepository = new LoyaltyRepository(pool),
}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.frontendOrigin, credentials: true }));
  app.use(express.json({ limit: '32kb' }));
  app.use(requestContext(config.serviceName));

  const activeDispatcher = dispatcher || new OutboxDispatcher(repository, notificationClient, config);
  const bookingService = new BookingService(repository, identityClient, undefined, new PromotionPricing(config.jwtSecret));
  const paymentService = new PaymentService(repository, paymentProvider);
  const activeReviewService = reviewService || new ReviewService(reviewRepository, repository);
  const activeOperationsService = operationsService || new OperationsService(operationsRepository, bookingService, identityClient);

  const controller = createBookingController({
    bookingService,
    paymentService,
    reviewService: activeReviewService,
    repository,
    dispatcher: activeDispatcher,
  });
  const mediaService = new MediaService(repository, mediaStorage, config);
  const mediaController = createMediaController({ mediaService });
  const activeReviewController = reviewController || createReviewController({ reviewService: activeReviewService });
  const activeOperationsController = operationsController || createOperationsController({
    service: activeOperationsService,
    dispatcher: activeDispatcher,
  });
  const serviceCatalogController = createServiceCatalogController(
    new ServiceCatalogService(serviceCatalogRepository, config.catalogImageHosts),
  );
  const serviceCatalogAdmin = createServiceCatalogAdminController(
    new ServiceCatalogAdminService(serviceCatalogAdminRepository, config.catalogImageHosts),
  );
  const serviceOrderController = createServiceOrderController(
    new ServiceOrderService(serviceOrderRepository, repository),
  );
  const serviceOrderManagement = createServiceOrderManagementController(
    new ServiceOrderManagementService(serviceOrderManagementRepository, repository),
  );
  const membership = createMembershipController(membershipRepository, identityClient, loyaltyRepository);
  const invoices = createInvoiceController(repository);
  const promotions = createPromotionsController({ pool, bookingService });
  const refunds = createRefundController({
    repository,
    bookingService,
    dispatchAfterCommit: controller.dispatchAfterCommit,
  });

  app.use(createRoutes({
    controller,
    mediaController,
    reviewController: activeReviewController,
    operationsController: activeOperationsController,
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
    identityClient,
  }));
  app.use(notFound);
  app.use(errorHandler(config));
  return app;
}
