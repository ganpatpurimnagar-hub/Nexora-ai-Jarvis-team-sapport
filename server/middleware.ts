import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '').toLowerCase();
}

export function getAllowedCorsOrigins(): string[] {
  const raw = (process.env.CORS_ORIGINS || '').trim();
  const list = raw
    .split(',')
    .map((s) => normalizeOrigin(s))
    .filter(Boolean);
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      list.push(normalizeOrigin(parsed.origin));
    } catch {
      // ignore invalid APP_URL
    }
  }
  return Array.from(new Set(list));
}

export function createCorsMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const originHeader = req.headers.origin;
    if (!originHeader) {
      next();
      return;
    }

    const reqOrigin = normalizeOrigin(String(originHeader));
    const hostHeader = req.get('host');
    const sameOriginHttp = hostHeader ? `http://${hostHeader.toLowerCase()}` : '';
    const sameOriginHttps = hostHeader ? `https://${hostHeader.toLowerCase()}` : '';
    const allowed = getAllowedCorsOrigins();

    const isSameOrigin = reqOrigin === sameOriginHttp || reqOrigin === sameOriginHttps;
    const isExplicitlyAllowed = allowed.includes(reqOrigin);

    if (isSameOrigin || isExplicitlyAllowed) {
      res.setHeader('Access-Control-Allow-Origin', String(originHeader));
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Nexora-Token');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
      return;
    }

    if (req.method === 'OPTIONS') {
      res.status(403).json({ error: 'CORS origin not permitted.' });
      return;
    }

    if (req.path.startsWith('/api/')) {
      res.status(403).json({ error: 'CORS origin not permitted.' });
      return;
    }

    next();
  };
}

function timingSafeTokenMatch(expected: string, candidate: string): boolean {
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const candidateDigest = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  return crypto.timingSafeEqual(expectedDigest, candidateDigest);
}

export function createOptionalApiAuthMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const requiredToken = (process.env.NEXORA_API_TOKEN || '').trim();
    if (!requiredToken) {
      next();
      return;
    }

    // Health check & OAuth callback must stay reachable without Bearer header
    if (req.path === '/health' || req.path === '/api/health') {
      next();
      return;
    }

    const authHeader = String(req.headers.authorization || '').trim();
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const altHeader = String(req.headers['x-nexora-token'] || '').trim();
    const candidate = bearerToken || altHeader;

    if (!candidate || !timingSafeTokenMatch(requiredToken, candidate)) {
      res.status(401).json({
        error: 'Authentication required. Provide a valid Bearer API token.',
        authRequired: true,
      });
      return;
    }

    next();
  };
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  keyPrefix?: string;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const prefix = options.keyPrefix || 'global';

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (hits.size > 2000) {
      for (const [k, v] of hits.entries()) {
        if (v.resetAt <= now) hits.delete(k);
      }
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${prefix}:${clientIp}`;
    const existing = hits.get(key);

    if (!existing || existing.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('X-RateLimit-Limit', String(options.max));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.max - 1)));
      next();
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, options.max - existing.count);
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Rate limit exceeded. Retry in ${retryAfterSec} second(s).`,
      });
      return;
    }

    next();
  };
}
