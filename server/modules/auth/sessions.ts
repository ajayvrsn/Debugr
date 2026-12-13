import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { User } from '../../../shared/review.ts';
import type { Database } from '../../config/database.ts';
import type { Config } from '../../config/env.ts';
import { AppError } from '../../utils/errors.ts';

const lifetime = 7 * 24 * 60 * 60;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

export function createSessions(db: Database, config: Config) {
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, path: '/' };
  const name = config.secureCookies ? '__Host-token' : 'token';
  const claims = { issuer: 'debugr', audience: 'debugr-workspace' };

  function sessionId(req: Request) {
    const token: unknown = req.cookies[name];
    if (typeof token !== 'string') return;
    try {
      const payload = jwt.verify(token, config.JWT_SECRET, {
        ...claims,
        algorithms: ['HS256'],
        maxAge: lifetime,
      });
      if (typeof payload !== 'string' && typeof payload.jti === 'string' && /^[\w-]{43}$/.test(payload.jti)) {
        return hash(payload.jti);
      }
    } catch {
      return;
    }
  }

  async function current(req: Request) {
    const id = sessionId(req);
    if (!id) return null;
    return (
      (
        await db.query<User>(
          `
      SELECT users.id, users.name, users.email FROM auth_sessions
      JOIN users ON users.id = auth_sessions.user_id
      WHERE id_hash = $1 AND expires_at > NOW()
    `,
          [id],
        )
      ).rows[0] ?? null
    );
  }

  const requireUser: RequestHandler = async (req, res, next) => {
    const user = await current(req);
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to use the workspace.');
    res.locals.user = user;
    next();
  };

  return {
    cookie,
    current,
    requireUser,
    async start(req: Request, res: Response, user: User) {
      const id = randomBytes(32).toString('base64url');
      await db.query(
        `
        WITH removed AS (DELETE FROM auth_sessions WHERE id_hash = $4)
        INSERT INTO auth_sessions (id_hash, user_id, expires_at)
        VALUES ($1, $2, NOW() + $3::integer * INTERVAL '1 second')
      `,
        [hash(id), user.id, lifetime, sessionId(req) ?? null],
      );
      const token = jwt.sign({}, config.JWT_SECRET, {
        ...claims,
        jwtid: id,
        subject: String(user.id),
        algorithm: 'HS256',
        expiresIn: lifetime,
      });
      res.cookie(name, token, { ...cookie, maxAge: lifetime * 1000 });
    },
    async end(req: Request, res: Response) {
      const id = sessionId(req);
      if (id) await db.query('DELETE FROM auth_sessions WHERE id_hash = $1', [id]);
      res.clearCookie(name, cookie);
    },
  };
}

export type Sessions = ReturnType<typeof createSessions>;
export const authenticatedUser = (res: Response): User => res.locals.user;
