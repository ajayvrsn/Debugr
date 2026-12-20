import { Router } from 'express';
import { z } from 'zod';
import type { ReviewMode } from '../../../shared/review.ts';
import { reviewSchema } from '../../../shared/schemas/review.ts';
import type { Database } from '../../config/database.ts';
import type { Config } from '../../config/env.ts';
import type { Gemini } from '../../integrations/gemini/client.ts';
import { disconnectSignal, parse } from '../../middleware/http.ts';
import { AppError } from '../../utils/errors.ts';
import { log } from '../../utils/log.ts';
import { authenticatedUser } from '../auth/sessions.ts';
import type { Usage } from '../usage/usage.ts';
import { createHistory } from './history.ts';
import { prepareFiles, runPipeline } from './pipeline.ts';

const idSchema = z.coerce.number().int().min(1).max(2147483647);
const pageSchema = z.object({
  before: idSchema.optional(),
  q: z.string().trim().max(120).default(''),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
const missing = () => new AppError(404, 'REVIEW_NOT_FOUND', 'Review not found.');

export function reviewRoutes(db: Database, config: Config, usage: Usage, gemini?: Gemini) {
  const router = Router();
  const history = createHistory(db);
  for (const mode of ['analyze', 'debug'] as ReviewMode[]) {
    router.post(`/${mode}`, async (req, res) => {
      const input = parse(reviewSchema, req.body);
      const files = input.files ?? [{ path: input.fileName!, content: input.code! }];
      const prepared = prepareFiles(files, input.targets ?? [files[0].path], input.focusRanges);
      const user = authenticatedUser(res);
      const signal = disconnectSignal(res);
      const release = await usage.acquireReview(user.id);
      let result: Awaited<ReturnType<typeof runPipeline>>;
      try {
        signal.throwIfAborted();
        await usage.consume('daily-review', String(user.id), config.REVIEW_DAILY_LIMIT, 86400);
        result = await runPipeline(
          prepared,
          mode,
          input.options,
          config.GEMINI_CONTEXT_BUDGET,
          signal,
          res.locals.requestId,
          gemini,
        );
        signal.throwIfAborted();
        if (input.options.saveHistory) {
          try {
            result.historyId = await history.save(user.id, mode, result, config.REVIEW_RETENTION_DAYS);
          } catch {
            result.historyWarning = 'The review finished, but history could not be saved.';
            log('review.history_unavailable', { id: res.locals.requestId });
          }
        }
      } catch (error) {
        if (signal.aborted) return;
        throw error;
      } finally {
        await release().catch(() => log('review.release_failed', { id: res.locals.requestId }));
      }
      if (!signal.aborted) res.json(result);
    });
  }
  router.get('/reviews', async (req, res) => {
    const { before, limit, q } = parse(pageSchema, req.query);
    res.json(await history.list(authenticatedUser(res).id, before ?? null, limit, q));
  });
  router.get('/reviews/:id', async (req, res) => {
    const result = await history.get(authenticatedUser(res).id, parse(idSchema, req.params.id));
    if (!result) throw missing();
    res.json(result);
  });
  router.delete('/reviews/:id', async (req, res) => {
    if (!(await history.delete(authenticatedUser(res).id, parse(idSchema, req.params.id)))) throw missing();
    res.sendStatus(204);
  });
  return router;
}
