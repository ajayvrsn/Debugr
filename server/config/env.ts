import { z } from 'zod';

const optional = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() || undefined : value),
  z.string().optional(),
);
const integer = (fallback: number, maximum: number) =>
  z.coerce.number().int().min(1).max(maximum).default(fallback);
const schema = z.object({
  DATABASE_URL: z
    .string()
    .url()
    .regex(/^postgres(?:ql)?:\/\//),
  JWT_SECRET: z.string().trim().min(1),
  APP_URL: optional,
  PORT: integer(3000, 65535),
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  GEMINI_API_KEY: optional,
  GEMINI_MODEL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .string()
      .trim()
      .regex(/^[\w.-]{1,100}$/)
      .optional(),
  ),
  GEMINI_TIMEOUT_MS: integer(9000, 15000),
  GEMINI_CONTEXT_BUDGET: integer(20000, 45000).refine((value) => value >= 4000),
  REVIEW_DAILY_LIMIT: integer(30, 1000),
  REVIEW_RETENTION_DAYS: integer(30, 365),
  DB_POOL_MAX: integer(3, 20),
  GITHUB_PUBLIC_TOKEN: optional,
  ENABLE_GITHUB_AUTHORIZATION: z.enum(['true', 'false']).default('false'),
  NODE_ENV: z.string().optional(),
  VERCEL: z.string().optional(),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(
      `Invalid environment settings: ${[...new Set(result.error.issues.map((issue) => issue.path[0]))].join(', ')}`,
    );
  }
  const values = result.data;
  const vercel = values.VERCEL === '1';
  const production = vercel || values.NODE_ENV === 'production';
  if (production && (!values.APP_URL || Buffer.byteLength(values.JWT_SECRET) < 32)) {
    throw new Error('Production requires APP_URL and a JWT_SECRET of at least 32 bytes');
  }
  const origin = new URL(values.APP_URL ?? `http://localhost:${values.PORT}`);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (
    !['https:', 'http:'].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    (origin.protocol !== 'https:' && (vercel || (production && !loopback)))
  ) {
    throw new Error('APP_URL must be a valid application origin with HTTPS in production');
  }
  if (!!values.GOOGLE_CLIENT_ID !== !!values.GOOGLE_CLIENT_SECRET)
    throw new Error('Configure both Google OAuth settings');
  if (!!values.GEMINI_API_KEY !== !!values.GEMINI_MODEL)
    throw new Error('Configure both GEMINI_API_KEY and GEMINI_MODEL');
  return {
    ...values,
    origin: origin.origin,
    secureCookies: origin.protocol === 'https:',
    production,
    vercel,
  };
}

export type Config = ReturnType<typeof loadConfig>;
