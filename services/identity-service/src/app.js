import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { UserRepository } from './repositories/user-repository.js';
import { SupportRepository } from './repositories/support-repository.js';
import { ContentRepository } from './repositories/content-repository.js';
import { IdentityService } from './services/identity-service.js';
import { SupportService } from './services/support-service.js';
import { ContentService } from './services/content-service.js';
import { createPasswordResetMailer } from './services/mail-service.js';
import { createAvatarStorage } from './services/avatar-storage.js';
import { createGoogleOAuthAdapter } from './services/google-oauth.js';
import { createIdentityController } from './controllers/identity-controller.js';
import { createSupportController } from './controllers/support-controller.js';
import { createContentController } from './controllers/content-controller.js';
import { createRoutes } from './routes/index.js';
import { requestContext } from './middleware/request-context.js';
import { errorHandler, notFound } from './middleware/error-handler.js';

export function createApp({
  pool,
  config,
  repository = new UserRepository(pool),
  supportRepository = new SupportRepository(pool),
  contentRepository = new ContentRepository(pool),
  notificationClient,
  mailAdapter = createPasswordResetMailer(config),
  avatarStorage = createAvatarStorage(config),
  googleOAuth = createGoogleOAuthAdapter(config),
  realtimePublisher = null,
}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  const allowedOrigins = new Set(config.allowedOrigins ?? [config.frontendOrigin]);
  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  }));

  app.use(express.json({ limit: '32kb' }));
  app.use(requestContext(config.serviceName));

  const service = new IdentityService(repository, config, notificationClient, {
    mailAdapter,
    avatarStorage,
    googleOAuth,
  });
  const controller = createIdentityController(service, repository, config, { avatarStorage });
  const supportService = new SupportService(supportRepository, repository, {
    realtimePublisher,
    messageBurstMax: config.supportMessageBurstMax ?? 12,
  });
  const supportController = createSupportController(supportService);
  const contentService = new ContentService(contentRepository);
  const contentController = createContentController(contentService);

  app.locals.identityService = service;
  app.locals.supportService = supportService;
  app.locals.repository = repository;

  app.use(createRoutes({ controller, supportController, contentController, pool, config, repository }));
  app.use(notFound);
  app.use(errorHandler(config));
  return app;
}
