import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Config } from '../../config/env.ts';
import { AppError } from '../../utils/errors.ts';

const profileSchema = z.object({
  id: z.string().min(1).max(255),
  name: z.string().trim().max(255).optional(),
  email: z.email().max(255),
  verified_email: z.literal(true),
});

const tokenSchema = z.object({ access_token: z.string().min(1) });
export const oauthLifetime = 600_000;

export function createGoogle(config: Config, request: typeof fetch) {
  const redirect = `${config.origin}/auth/callback`;
  return {
    start() {
      if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) {
        throw new AppError(503, 'GOOGLE_DISABLED', 'Google sign-in is not configured.');
      }
      const state = randomBytes(32).toString('base64url');
      const verifier = randomBytes(48).toString('base64url');
      const params = new URLSearchParams({
        client_id: config.GOOGLE_CLIENT_ID,
        redirect_uri: redirect,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      });
      return {
        cookie: `${state}.${verifier}.${Date.now()}`,
        url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`,
      };
    },
    async finish(state: unknown, code: unknown, cookie: unknown) {
      const clientId = config.GOOGLE_CLIENT_ID;
      const clientSecret = config.GOOGLE_CLIENT_SECRET;
      if (
        typeof state !== 'string' ||
        typeof code !== 'string' ||
        !code ||
        code.length > 2048 ||
        typeof cookie !== 'string' ||
        !clientId ||
        !clientSecret ||
        !/^[\w-]{43}$/.test(state)
      )
        return;
      const [expected, verifier, timestamp] = cookie.split('.');
      const age = Date.now() - Number(timestamp);
      if (
        !/^[\w-]{43}$/.test(expected) ||
        !/^[\w-]{64}$/.test(verifier ?? '') ||
        !Number.isFinite(age) ||
        age < 0 ||
        age > oauthLifetime ||
        !timingSafeEqual(Buffer.from(expected), Buffer.from(state))
      )
        return;
      const signal = AbortSignal.timeout(10_000);
      const token = await request('https://oauth2.googleapis.com/token', {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirect,
          grant_type: 'authorization_code',
          code_verifier: verifier,
        }),
      });
      if (!token.ok) return;
      const { access_token: accessToken } = tokenSchema.parse(await token.json());
      const response = await request('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal,
        redirect: 'error',
      });
      if (!response.ok) return;
      const profile = profileSchema.parse(await response.json());
      return { id: profile.id, email: profile.email, name: profile.name || profile.email };
    },
  };
}
