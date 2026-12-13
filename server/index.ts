import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import createApp from './app.ts';
import { loadConfig } from './config/env.ts';
import { log } from './utils/log.ts';

const built = path.extname(fileURLToPath(import.meta.url)) === '.js';

async function start() {
  const config = loadConfig(
    built && !process.env.NODE_ENV ? { ...process.env, NODE_ENV: 'production' } : process.env,
  );
  const app = createApp({ config });
  if (built) {
    const dist = fileURLToPath(new URL('../dist/', import.meta.url));
    app.use(express.static(dist));
    app.get('/{*path}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }
  const server = app.listen(config.PORT, config.production ? '0.0.0.0' : 'localhost', () =>
    log('server.listening', { port: config.PORT }),
  );
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.on('error', () => {
    log('server.listen_failed');
    process.exitCode = 1;
  });
}

start().catch((error) => {
  log('server.start_failed', {
    reason:
      error instanceof Error &&
      /^(?:Invalid environment|Production requires|Configure both|APP_URL)/.test(error.message)
        ? error.message
        : 'Initialization failed',
  });
  process.exitCode = 1;
});
