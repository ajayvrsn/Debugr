import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { limits } from '../shared/review.ts';
import { createPool, type Database } from './config/database.ts';
import { loadConfig, type Config } from './config/env.ts';
import { createGemini } from './integrations/gemini/client.ts';
import { handleError, requestId, sameOrigin } from './middleware/http.ts';
import { AppError } from './utils/errors.ts';
import { authRoutes } from './modules/auth/routes.ts';
import { authenticatedUser, createSessions } from './modules/auth/sessions.ts';
import { repositoryRoutes } from './modules/repository/routes.ts';
import { reviewRoutes } from './modules/review/routes.ts';
import { createUsage } from './modules/usage/usage.ts';

export default function createApp(
  dependencies: { config?: Config; db?: Database; request?: typeof fetch } = {},
) {
  const config = dependencies.config ?? loadConfig();
  const db = dependencies.db ?? createPool(config);
  const request = dependencies.request ?? fetch;
  const app = express();
  const usage = createUsage(db, config.JWT_SECRET);
  const sessions = createSessions(db, config);
  const auth = authRoutes(db, config, sessions, usage, request);
  const api = express.Router();

  app.set('trust proxy', config.TRUST_PROXY_HOPS ?? (config.vercel ? 1 : false));
  app.use(
    helmet({
      contentSecurityPolicy: config.production
        ? {
            directives: {
              'connect-src': ["'self'"],
              'upgrade-insecure-requests': config.secureCookies ? [] : null,
            },
          }
        : false,
      strictTransportSecurity: config.secureCookies ? { maxAge: 31536000 } : false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use(['/api', '/auth/callback'], requestId, cookieParser(config.JWT_SECRET));
  app.use(auth.callback);
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(sameOrigin(config));
  api.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  api.get(['/health/ready', '/debug/health'], async (_req, res) => {
    try {
      await db.query(`SELECT (SELECT id FROM reviews LIMIT 1), (SELECT hits FROM usage_records LIMIT 1),
        (SELECT user_id FROM auth_sessions LIMIT 1), (SELECT user_id FROM review_leases LIMIT 1)`);
      res.json({ database: 'connected' });
    } catch {
      res.status(503).json({ database: 'unavailable' });
    }
  });
  api.use('/auth', express.json({ limit: '16kb', inflate: false }), auth.router);
  api.use(sessions.requireUser);
  api.use(async (_req, res, next) => {
    await usage.consume('workspace', String(authenticatedUser(res).id), 120, 60);
    next();
  });
  api.use(express.json({ limit: limits.jsonBytes, inflate: false }));
  api.use('/repository', repositoryRoutes(config, usage, request));
  api.use(reviewRoutes(db, config, usage, createGemini(config, request)));
  api.use((_req, _res) => {
    throw new AppError(404, 'NOT_FOUND', 'API endpoint not found.');
  });
  app.use('/api', api);
  app.use(handleError);
  return app;
}
