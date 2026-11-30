import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import type { Config } from './config.js';
import { mongoConnector } from './database/initMongoDb.js';
import { authHandlers, googleVerifier, type VerifyGoogle } from './services/auth.js';
import { familiesRouter } from './controllers/families.js';
import { resourcesRouter } from './controllers/resources.js';
import { Joi, validate } from './validations/index.js';
import { ApiError, wrap } from './utils/http.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { swaggerSpec } from './docs/swagger.js';

export function createApp(config: Config, dependencies: { verifyGoogle?: VerifyGoogle; connect?: () => Promise<unknown> } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: config.allowedOrigins, credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Requested-With'] }));
  app.use(express.json({ limit: '32kb' }));
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }); next();
  });
  app.get('/health', validate(), (_req, res) => res.json({ data: { status: 'ok' } }));
  app.get('/docs.json', validate(), (_req, res) => res.json(swaggerSpec));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, { swaggerOptions: { withCredentials: true } }));
  const api = express.Router();
  const connect = dependencies.connect || mongoConnector(config.mongoUri);
  api.use(wrap(async (_req, res, next) => { res.set('Cache-Control', 'no-store'); await connect(); next(); }));
  const auth = authHandlers(config, dependencies.verifyGoogle || googleVerifier(config));
  api.post('/auth/google', auth.browserGuard, validate({ body: { credential: Joi.string().max(16384).required() } }), auth.login);
  api.use(auth.authenticate);
  api.get('/auth/me', validate(), auth.me);
  api.get('/auth/csrf', validate(), auth.csrf);
  api.post('/auth/logout', validate(), auth.logout);
  api.use(familiesRouter(config));
  api.use(resourcesRouter());
  app.use('/api', api);
  app.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'Endpoint not found')));
  app.use(errorHandler);
  return app;
}
