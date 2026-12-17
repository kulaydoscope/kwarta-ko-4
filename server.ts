import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuthRouter } from './src/server/routes-auth.ts';
import { createFinanceRouter } from './src/server/routes-finance.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Baseline security headers (omit X-Frame-Options so iframe preview stays functional).
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Never allow proxies or browsers to cache private financial API responses.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // Skip JSON body parser for raw binary attachment uploads.
  app.use((req, res, next) => {
    if (req.path === '/api/attachments' && req.method === 'POST') {
      next();
      return;
    }
    express.json({ limit: '512kb' })(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'KwartaKo' });
  });

  app.use('/api/auth', createAuthRouter());
  app.use('/api', createFinanceRouter());

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Handle oversized uploads or malformed JSON cleanly without leaking internals.
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api')) {
      next(err);
      return;
    }
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    if (status === 413) {
      res.status(413).json({ error: 'Uploaded file or request is too large (maximum 5 MB).' });
      return;
    }
    if (status === 400 && err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    console.error('Unhandled API error:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Something went wrong while saving your data. Please retry.' });
  });

  const isProd = process.env['NODE_ENV'] === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '7d',
      }),
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env['PORT'] || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`KwartaKo server listening on http://0.0.0.0:${port}`);
  });
}

void startServer().catch((err) => {
  console.error('Failed to start KwartaKo server:', err);
  process.exit(1);
});
