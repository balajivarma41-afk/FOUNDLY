import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import compression from 'compression';
import express, { type ErrorRequestHandler, type NextFunction, type Request, type Response } from 'express';
import type { ZodType } from 'zod';
import firebaseConfig from './firebase-applet-config.json';
import {
  casePhotoSchema, caseSchema, chatSchema, handoffConfirmSchema, handoffReadSchema, handoffResolveSchema, intakeSchema, matchSchema,
  preventionTipsSchema, searchGroundingSchema, semanticSearchSchema, translateSchema, verifySubmitSchema,
} from './server/schemas.ts';
import { ApiError, chargeQuota, isAdmin, requireAuth, type AuthenticatedRequest } from './server/security.ts';
import * as ai from './server/ai.ts';
import {
  archiveReport, cancelHandoff, confirmHandoff, createReport, dismissMatch, loadAuditLogs, loadHandoffsForReview,
  rankMatches, readHandoff, readPrivatePhoto, readPrivateReport, resolveHandoff, startVerification, startWorkflowSweeper, submitVerification,
} from './server/workflow.ts';

const port = Number(process.env.PORT ?? 3000);
const production = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    if (production) {
      const authOrigin = 'https://' + firebaseConfig.authDomain;
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      res.setHeader('Content-Security-Policy', [
        "default-src 'self'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "object-src 'none'",
        "script-src 'self' https://apis.google.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://*.googleusercontent.com https://firebasestorage.googleapis.com",
        "connect-src 'self' https://*.googleapis.com " + authOrigin,
        'frame-src ' + authOrigin + ' https://accounts.google.com',
      ].join('; '));
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'foundly-detective' });
  });

  const api = express.Router();
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.use(requireAuth);
  api.use('/agent/intake', express.json({ limit: '6mb' }));
  api.use(express.json({ limit: '32kb' }));

  function post<T>(
    route: string,
    schema: ZodType<T>,
    handler: (input: T, uid: string) => Promise<unknown>,
    kind: 'workflow' | 'intake' | 'ai' = 'workflow',
  ) {
    api.post(route, async (req, res, next) => {
      try {
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid request. ' + parsed.error.issues[0]?.message });
          return;
        }
        const { account } = req as AuthenticatedRequest;
        await chargeQuota(account.uid, kind);
        res.json(await handler(parsed.data, account.uid));
      } catch (error) {
        next(error);
      }
    });
  }

  api.use('/admin', async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const { account } = req as AuthenticatedRequest;
      if (!await isAdmin(account)) throw new ApiError(403, 'Staff permission is required.');
      next();
    } catch (error) {
      next(error);
    }
  });

  function adminGet(route: string, handler: () => Promise<unknown>) {
    api.get('/admin' + route, async (req, res, next) => {
      try {
        await chargeQuota((req as AuthenticatedRequest).account.uid, 'workflow');
        res.json(await handler());
      } catch (error) {
        next(error);
      }
    });
  }

  adminGet('/audit-logs', async () => ({ auditLogs: await loadAuditLogs() }));
  adminGet('/handoffs/review', loadHandoffsForReview);
  post('/admin/handoffs/resolve', handoffResolveSchema, ({ handoffId, disposition }, uid) =>
    resolveHandoff(uid, handoffId, disposition));

  post('/admin/cases/archive', caseSchema, ({ caseId }, uid) => archiveReport(uid, caseId));
  post('/agent/intake', intakeSchema, (input, uid) => createReport(uid, input), 'intake');
  post('/agent/case/private', caseSchema, ({ caseId }, uid) => readPrivateReport(uid, caseId));
  post('/agent/case/photo', casePhotoSchema, ({ caseId, index }, uid) => readPrivatePhoto(uid, caseId, index));
  post('/agent/match', caseSchema, async ({ caseId }, uid) => ({ matches: await rankMatches(uid, caseId) }));
  post('/agent/match/dismiss', matchSchema, ({ matchId }, uid) => dismissMatch(uid, matchId));
  post('/agent/verify/start', matchSchema, ({ matchId }, uid) => startVerification(uid, matchId));
  post('/agent/verify/submit', verifySubmitSchema, ({ verificationId, answers, requestId }, uid) =>
    submitVerification(uid, verificationId, answers[0], requestId));
  post('/agent/handoff/read', handoffReadSchema, ({ handoffId }, uid) => readHandoff(uid, handoffId));
  post('/agent/handoff/confirm', handoffConfirmSchema, ({ handoffId, credential }, uid) =>
    confirmHandoff(uid, handoffId, credential));
  post('/agent/handoff/cancel', handoffReadSchema, ({ handoffId }, uid) => cancelHandoff(uid, handoffId));
  post('/agent/translate', translateSchema, ai.translate, 'ai');
  post('/agent/chat', chatSchema, ai.chat, 'ai');
  post('/agent/search-grounding', searchGroundingSchema, ai.searchGrounding, 'ai');
  post('/agent/prevention-tips', preventionTipsSchema, ({ statsSummary }) => ai.preventionTips(statsSummary), 'ai');
  post('/agent/semantic-search', semanticSearchSchema, ({ query }) => ai.semanticSearch(query));

  api.use((_req, res) => { res.status(404).json({ error: 'API endpoint not found.' }); });
  const handleApiError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ApiError) {
      res.status(error.status).json({ error: error.message });
    } else if (error?.type === 'entity.too.large') {
      res.status(413).json({ error: 'The request is too large.' });
    } else if (error?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request.' });
    } else {
      console.error('Foundly API request failed', String(error?.code ?? error?.name ?? 'unknown'));
      res.status(503).json({ error: 'The service could not finish that request. Please retry.' });
    }
  };
  api.use(handleApiError);
  app.use('/api', api);
  app.use(compression());

  const server = http.createServer({ headersTimeout: 10_000, requestTimeout: 45_000 }, app);
  if (production) {
    const { purgeAbandonedUploads } = await import('./server/reportCleanup.ts');
    server.once('close', startWorkflowSweeper(undefined, purgeAbandonedUploads));
    const dist = path.resolve(process.cwd(), 'dist');
    app.use(express.static(dist));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else if (process.env.NODE_ENV !== 'test') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: { server }, ws: { server } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const host = process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1');
  server.listen(port, host, () => console.log('Foundly listening on http://' + host + ':' + port));
}

startServer().catch((error) => {
  console.error('Failed to start the Foundly server:', error);
  process.exitCode = 1;
});
