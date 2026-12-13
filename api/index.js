let appPromise;

export default async (req, res) => {
  try {
    if (!appPromise) {
      appPromise = import('../build/app.js').then(({ default: createApp }) => createApp());
    }
    const app = await appPromise;
    return app(req, res);
  } catch {
    console.error(JSON.stringify({ event: 'server.initialization_failed' }));
    appPromise = undefined;
    if (!res.headersSent) {
      res.status(500).json({ error: 'Server initialization failed.', code: 'INITIALIZATION_FAILED' });
    }
  }
};
