import { Router } from 'express';
import type { Database } from '../../config/database.ts';
import type { Config } from '../../config/env.ts';
import { createGoogle, oauthLifetime } from '../../integrations/google/oauth.ts';
import { parse } from '../../middleware/http.ts';
import { log } from '../../utils/log.ts';
import type { Usage } from '../usage/usage.ts';
import { createAccounts, credentials, registration, uniqueViolation } from './accounts.ts';
import type { Sessions } from './sessions.ts';

export function authRoutes(
  db: Database,
  config: Config,
  sessions: Sessions,
  usage: Usage,
  request: typeof fetch,
) {
  const router = Router();
  const accounts = createAccounts(db);
  const google = createGoogle(config, request);
  const cookieName = 'debugr_oauth_state';
  const cookieOptions = { ...sessions.cookie, path: '/auth/callback', signed: true };
  const callback = Router();

  router.post('/register', async (req, res) => {
    await usage.consume('register-ip', req.ip ?? 'unknown', 12, 3600);
    const input = parse(registration, req.body);
    const user = await accounts.register(input);
    await sessions.start(req, res, user);
    res.json({ user });
  });
  router.post('/login', async (req, res) => {
    await usage.consume('login-ip', req.ip ?? 'unknown', 30, 900);
    const input = parse(credentials, req.body);
    await usage.consume('login-account', input.email.toLowerCase(), 12, 900);
    const user = await accounts.login(input);
    await sessions.start(req, res, user);
    res.json({ user });
  });
  router.post('/logout', async (req, res) => {
    await sessions.end(req, res);
    res.json({ message: 'Logged out' });
  });
  router.get('/me', async (req, res) => {
    res.json({ user: await sessions.current(req) });
  });
  router.get('/external/url', async (req, res) => {
    await usage.consume('oauth-ip', req.ip ?? 'unknown', 30, 900);
    const result = google.start();
    res.cookie(cookieName, result.cookie, { ...cookieOptions, maxAge: oauthLifetime });
    res.json({ url: result.url });
  });
  callback.get('/auth/callback', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.clearCookie(cookieName, cookieOptions);
    await usage.consume('oauth-callback-ip', req.ip ?? 'unknown', 30, 900);
    try {
      const profile = await google.finish(req.query.state, req.query.code, req.signedCookies[cookieName]);
      if (!profile) return res.redirect('/?google_login=failed');
      const user = await accounts.google(profile);
      await sessions.start(req, res, user);
      res.redirect('/');
    } catch (error) {
      if (uniqueViolation(error)) return res.redirect('/?google_login=account_exists');
      log('oauth.failed', { id: res.locals.requestId });
      res.redirect('/?google_login=failed');
    }
  });
  return { router, callback };
}
