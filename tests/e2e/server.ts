import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import express from 'express';
import createApp from '../../server/app.ts';
import { isolatedDb, mockGeminiBody, mockModelReport, testConfig } from '../fixtures/support.ts';

export async function startBrowserFixture() {
  const db = await isolatedDb();
  const request: typeof fetch = async (input) => {
    if (new URL(String(input)).hostname === 'generativelanguage.googleapis.com')
      return mockGeminiBody(mockModelReport('app.ts'));
    return new Response(null, { status: 404 });
  };
  const server = createServer().listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const app = createApp({ config: testConfig({ APP_URL: origin, NODE_ENV: 'production' }), db, request });
    app.use(express.static(fileURLToPath(new URL('../../dist/', import.meta.url))));
    server.on('request', app);
    return {
      origin,
      async close() {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await db.close();
      },
    };
  } catch (error) {
    server.close();
    await db.close();
    throw error;
  }
}
