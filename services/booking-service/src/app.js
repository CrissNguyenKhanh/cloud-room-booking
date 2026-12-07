import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { BookingRepository } from './repositories/booking-repository.js';
import { BookingService } from './services/booking-service.js';
import { createIdentityClient, createNotificationClient } from './services/service-clients.js';
import { OutboxDispatcher } from './services/outbox-dispatcher.js';
import { createMediaStorage } from './services/media-storage.js';
import { MediaService } from './services/media-service.js';
import { createMediaController } from './controllers/media-controller.js';
import { createBookingController } from './controllers/booking-controller.js';
import { OperationsRepository } from './repositories/operations-repository.js';
import { OperationsService } from './services/operations-service.js';
import { createOperationsController } from './controllers/operations-controller.js';
import { createRoutes } from './routes/index.js';
import { requestContext } from './middleware/request-context.js';
import { errorHandler, notFound } from './middleware/error-handler.js';

export function createApp({ pool, config, repository = new BookingRepository(pool),
  identityClient = createIdentityClient(config), notificationClient = createNotificationClient(config), dispatcher,
  mediaStorage = createMediaStorage(config) }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.frontendOrigin, credentials: true }));
  app.use(express.json({ limit: '32kb' }));
  app.use(requestContext(config.serviceName));
  const activeDispatcher = dispatcher || new OutboxDispatcher(repository, notificationClient, config);
  const bookingService = new BookingService(repository, identityClient);
  const controller = createBookingController({ bookingService, repository, dispatcher: activeDispatcher });
  const mediaController = createMediaController({ mediaService: new MediaService(repository, mediaStorage, config), config });
  const operationsController = createOperationsController({ service: new OperationsService(new OperationsRepository(pool), bookingService) });
  app.use(createRoutes({ controller, mediaController, operationsController, pool, config }));
  app.use(notFound);
  app.use(errorHandler(config));
  return app;
}
