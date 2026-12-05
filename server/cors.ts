import type { NextFunction, Request, Response } from 'express';

/**
 * CORS for same-origin web, cross-origin web, and Capacitor Android WebViews.
 * Auth for the APK uses the x-nexora-session header (cookies are unreliable cross-origin).
 */
function parseAllowedOrigins(): string[] {
  const fromEnv = String(process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const appUrl = String(process.env.APP_URL || '').trim().replace(/\/$/, '');
  const defaults = [
    'http://localhost:3000',
    'http://localhost:5173',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:5173',
    'capacitor://localhost',
    'http://localhost',
    'https://localhost',
    'ionic://localhost',
  ];
  const set = new Set<string>([...defaults, ...fromEnv]);
  if (appUrl) set.add(appUrl);
  return [...set];
}

const ALLOWED_ORIGINS = parseAllowedOrigins();
const ALLOW_ANY_ORIGIN = String(process.env.CORS_ALLOW_ANY || '').toLowerCase() === 'true';

export function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  let allowOrigin: string | undefined;

  if (ALLOW_ANY_ORIGIN) {
    allowOrigin = origin || '*';
  } else if (origin && ALLOWED_ORIGINS.includes(origin)) {
    allowOrigin = origin;
  }

  if (allowOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowOrigin);
    if (allowOrigin !== '*') {
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    res.setHeader('Vary', 'Origin');
  }

  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, x-nexora-session'
  );
  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, PATCH, DELETE, OPTIONS'
  );
  res.setHeader('Access-Control-Expose-Headers', 'x-nexora-session');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}
