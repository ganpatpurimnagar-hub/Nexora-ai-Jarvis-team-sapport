import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  db,
  initDatabase,
  updateAccessCode,
  verifyAccessCode,
} from './server/db.ts';
import { corsMiddleware } from './server/cors.ts';
import { registerRestRoutesPart1 } from './server/restRoutesPart1.ts';
import { registerRestRoutesPart2 } from './server/restRoutesPart2.ts';

dotenv.config();
initDatabase();

const app = express();
// Behind reverse proxies so req.secure / client IP are correct.
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));
app.use(corsMiddleware);

// ========================
// Access Gate & Signed Session Protection
// ========================
function getOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'session_secret'")
    .get() as { value: string } | undefined;
  if (row?.value) return row.value;
  const generated = crypto.randomBytes(32).toString('hex');
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES ('session_secret', ?, ?)
  `).run(generated, new Date().toISOString());
  return generated;
}

const SESSION_SECRET = getOrCreateSessionSecret();
const failedUnlockAttempts = new Map<string, { count: number; resetAt: number }>();

function createSessionToken(): string {
  const payload = `${Date.now() + 7 * 24 * 60 * 60 * 1000}.${crypto.randomBytes(12).toString('hex')}`;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const payload = `${expStr}.${nonce}`;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expectedSig, 'hex'));
  } catch {
    return false;
  }
}

function extractSessionToken(req: Request): string | undefined {
  const headerToken = req.headers['x-nexora-session'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const cookieHeader = req.headers.cookie || '';
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === 'nexora_session') {
      return decodeURIComponent(rest.join('='));
    }
  }
  return undefined;
}

app.get('/api/health', (_req: Request, res: Response) => {
  let dbOk = false;
  try {
    db.prepare('SELECT 1 AS n').get();
    dbOk = true;
  } catch {
    dbOk = false;
  }
  res.status(dbOk ? 200 : 503).json({
    ok: dbOk,
    service: 'nexora-ai',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/access/status', (req: Request, res: Response) => {
  const unlocked = verifySessionToken(extractSessionToken(req));
  res.json({ unlocked });
});

app.post('/api/access/unlock', (req: Request, res: Response) => {
  const ip = req.ip || 'local';
  const now = Date.now();
  const rate = failedUnlockAttempts.get(ip);
  if (rate && rate.resetAt > now && rate.count >= 10) {
    res.status(429).json({
      error: 'Too many incorrect attempts. Please wait a minute and try again.',
    });
    return;
  }

  const code = String(req.body?.code || '').trim();
  if (!verifyAccessCode(code)) {
    const nextCount = rate && rate.resetAt > now ? rate.count + 1 : 1;
    failedUnlockAttempts.set(ip, { count: nextCount, resetAt: now + 60_000 });
    res.status(403).json({
      error: 'Galat code! Sahi access code daalen tabhi app chalega.',
    });
    return;
  }

  failedUnlockAttempts.delete(ip);
  const sessionToken = createSessionToken();
  const isHttps =
    req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  res.cookie('nexora_session', sessionToken, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: Boolean(isHttps),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.json({ unlocked: true, sessionToken });
});

app.post('/api/access/lock', (_req: Request, res: Response) => {
  res.clearCookie('nexora_session');
  res.json({ unlocked: false });
});

app.post('/api/access/change-code', (req: Request, res: Response) => {
  if (!verifySessionToken(extractSessionToken(req))) {
    res.status(401).json({ error: 'Unlock app before changing access code.' });
    return;
  }
  const currentCode = String(req.body?.currentCode || '');
  const newCode = String(req.body?.newCode || '');
  if (!verifyAccessCode(currentCode)) {
    res.status(403).json({ error: 'Current access code is incorrect.' });
    return;
  }
  try {
    updateAccessCode(newCode);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid new code.' });
  }
});

// Gate all remaining /api/* endpoints until unlocked with the access code
app.use('/api', (req: Request, res: Response, next) => {
  if (req.path === '/health' || req.path.startsWith('/access/')) {
    next();
    return;
  }
  if (!verifySessionToken(extractSessionToken(req))) {
    res.status(401).json({
      error: 'App is locked. Enter the access code first.',
      locked: true,
    });
    return;
  }
  next();
});

registerRestRoutesPart1(app);
registerRestRoutesPart2(app);

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Nexora AI server listening on 0.0.0.0:${PORT} (NODE_ENV=${process.env.NODE_ENV || 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
