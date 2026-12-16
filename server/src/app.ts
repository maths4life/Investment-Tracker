import express from 'express';
import cors from 'cors';
import investmentsRouter from './routes/investments.js';
import transactionsRouter from './routes/transactions.js';
import txCrudRouter from './routes/txCrud.js';
import dashboardRouter from './routes/dashboard.js';
import expensesRouter from './routes/expenses.js';
import settingsRouter from './routes/settings.js';
import exportImportRouter from './routes/exportImport.js';
import { authMiddleware } from './middleware/auth.js';
import {
  formatDbErrorDetail,
  getReadySql,
  isDbConnectivityError,
  MissingDatabaseUrlError,
} from './neon.js';

if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile();
  } catch {}
}

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '10mb' }));

// Health check endpoints
app.get('/', (_req, res) => {
  res.json({ status: 'ok', message: 'Investment Tracker API is live and healthy (Neon PostgreSQL)' });
});

app.get('/api/health', async (_req, res) => {
  try {
    const sql = await getReadySql();
    await sql`SELECT key FROM settings LIMIT 1`;
    res.json({ status: 'ok', db: 'connected', provider: 'neon' });
  } catch (err) {
    if (isDbConnectivityError(err)) {
      const detail = formatDbErrorDetail(err);
      res.status(503).json({
        status: 'degraded',
        error: 'Database connection failed',
        message:
          err instanceof MissingDatabaseUrlError
            ? err.message
            : `Unable to reach Neon PostgreSQL (${detail}).`,
        detail,
      });
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ status: 'error', error: 'Health check failed', message: msg });
  }
});

app.use(authMiddleware);

// API routes
app.use('/api/investments', investmentsRouter);
app.use('/api/investments/:id/transactions', transactionsRouter);
app.use('/api/transactions', txCrudRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/portfolio', dashboardRouter);
app.use('/api/expenses', expensesRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/export', exportImportRouter);
app.use('/api/import', exportImportRouter);

// Global error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Invalid JSON request body' });
    return;
  }

  console.error('[API Error]:', err);

  if (isDbConnectivityError(err)) {
    const detail = formatDbErrorDetail(err);
    res.status(503).json({
      error: 'Database connection failed',
      message:
        err instanceof MissingDatabaseUrlError
          ? err.message
          : `Unable to reach Neon PostgreSQL (${detail}).`,
      detail,
    });
    return;
  }

  const msg =
    typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message: unknown }).message)
      : String(err);
  res.status(500).json({ error: 'Internal server error', message: msg });
});

export default app;
