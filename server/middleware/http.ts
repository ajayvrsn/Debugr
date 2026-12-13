import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import type { Config } from '../config/env.ts';
import { AppError } from '../utils/errors.ts';
import { log } from '../utils/log.ts';

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new AppError(400, 'INVALID_REQUEST', 'Check the submitted fields and file limits.');
  return result.data;
}

export const requestId: RequestHandler = (_req, res, next) => {
  const id = randomUUID();
  const started = performance.now();
  res.locals.requestId = id;
  res.set('X-Request-Id', id);
  res.once('finish', () => {
    log('http.request', { id, status: res.statusCode, durationMs: Math.round(performance.now() - started) });
  });
  next();
};

export function sameOrigin(config: Config): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get('Origin');
    if (
      (origin && origin !== config.origin) ||
      req.get('Sec-Fetch-Site') === 'cross-site' ||
      (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Debugr-Request') !== '1')
    ) {
      throw new AppError(403, 'ORIGIN_DENIED', 'This request must come from the Debugr workspace.');
    }
    next();
  };
}

export function disconnectSignal(res: Response) {
  const controller = new AbortController();
  res.once('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  return controller.signal;
}

export const handleError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const type = error && typeof error === 'object' && 'type' in error ? error.type : undefined;
  let failure = error instanceof AppError ? error : undefined;
  if (type === 'entity.too.large')
    failure = new AppError(413, 'BODY_TOO_LARGE', 'The upload exceeds the request size limit.');
  if (type === 'entity.parse.failed') failure = new AppError(400, 'INVALID_JSON', 'Invalid JSON request.');
  if (type === 'encoding.unsupported' || type === 'charset.unsupported') {
    failure = new AppError(415, 'ENCODING_UNSUPPORTED', 'Unsupported request encoding.');
  }
  const status = failure?.status ?? 500;
  const code = failure?.code ?? 'INTERNAL_ERROR';
  if (status >= 429) log('http.failure', { id: res.locals.requestId, status, code });
  res.status(status).json({
    error: failure?.message ?? 'The request could not be completed.',
    code,
    requestId: res.locals.requestId,
  });
};
