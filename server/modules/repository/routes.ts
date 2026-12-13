import express from 'express';
import { limits } from '../../../shared/review.ts';
import type { Config } from '../../config/env.ts';
import { disconnectSignal, parse } from '../../middleware/http.ts';
import { AppError } from '../../utils/errors.ts';
import { authenticatedUser } from '../auth/sessions.ts';
import type { Usage } from '../usage/usage.ts';
import { createGitHub, githubInput } from './github.ts';
import { importZip } from './zip.ts';

export function repositoryRoutes(config: Config, usage: Usage, request: typeof fetch) {
  const router = express.Router();
  const gitHub = createGitHub(config, request);
  router.get('/capabilities', (_req, res) => {
    res.json(gitHub.capabilities);
  });
  router.use(async (_req, res, next) => {
    await usage.consume('repository-import', String(authenticatedUser(res).id), 12, 3600);
    next();
  });
  router.post('/github', async (req, res) => {
    res.json(await gitHub.import(parse(githubInput, req.body), disconnectSignal(res)));
  });
  router.post('/pulls', async (req, res) => {
    res.json(await gitHub.pulls(parse(githubInput, req.body), disconnectSignal(res)));
  });
  router.post(
    '/zip',
    express.raw({ type: 'application/zip', limit: limits.archiveBytes, inflate: false }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body)) throw new AppError(415, 'ZIP_REQUIRED', 'Upload a ZIP archive.');
      res.json(await importZip(req.body, disconnectSignal(res)));
    },
  );
  return router;
}
