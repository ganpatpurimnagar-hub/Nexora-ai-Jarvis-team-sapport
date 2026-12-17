import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexora-audit-'));
process.env.NEXORA_SKIP_LISTEN = '1';
process.env.DB_PATH = path.join(tmpDir, 'audit-test.db');

const { app } = await import('../../server.ts');
const { db, hashAccessCode, updateAccessCode, verifyAccessCode } = await import('../db.ts');
const { createRateLimiter } = await import('../middleware.ts');
const {
  getConfiguredGeminiFallbackModel,
  getConfiguredGeminiModel,
  sanitizeGeminiModel,
} = await import('../providers.ts');
const {
  decryptSecretValue,
  encryptSecretValue,
  isValidGitHubRepo,
  redactSecrets,
  sanitizeSafeRepoPath,
} = await import('../security.ts');
const { validatePublicHttpUrl } = await import('../tools.ts');

let baseUrl = '';
let testServer: http.Server | null = null;

before(async () => {
  await new Promise<void>((resolve) => {
    testServer = app.listen(0, '127.0.0.1', () => {
      const addr = testServer?.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => {
    if (testServer) testServer.close(() => resolve());
    else resolve();
  });
  try {
    db.close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Gemini model helpers honor server env and reject deprecated models', () => {
  const prevModel = process.env.GEMINI_MODEL;
  const prevFallback = process.env.GEMINI_FALLBACK_MODEL;
  try {
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_FALLBACK_MODEL;
    assert.equal(getConfiguredGeminiModel(), 'gemini-4-hydrogen');
    assert.equal(getConfiguredGeminiFallbackModel(), 'gemini-3.1-flash-lite');
    assert.equal(sanitizeGeminiModel('gemini-1.5-pro'), 'gemini-4-hydrogen');

    process.env.GEMINI_MODEL = 'gemini-3.1-pro';
    assert.equal(getConfiguredGeminiModel(), 'gemini-3.1-pro');
    assert.equal(sanitizeGeminiModel('gemini-2.0-flash'), 'gemini-3.1-pro');
  } finally {
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
    if (prevFallback === undefined) delete process.env.GEMINI_FALLBACK_MODEL;
    else process.env.GEMINI_FALLBACK_MODEL = prevFallback;
  }
});

test('Secret redaction, repo validation, and path traversal checks', () => {
  const raw = 'AIzaSyDummySecret12345678901234567 and ghp_SecretTokenValue123456789012 and Bearer token-abc.123';
  const masked = redactSecrets(raw);
  assert.equal(masked.includes('AIzaSyDummySecret'), false);
  assert.equal(masked.includes('ghp_SecretTokenValue'), false);
  assert.equal(masked.includes('token-abc.123'), false);

  assert.equal(isValidGitHubRepo('ganpatpurimnagar-hub/Nexora-ai-Jarvis-team-sapport'), true);
  assert.equal(isValidGitHubRepo('owner/repo/extra'), false);
  assert.equal(isValidGitHubRepo('../evil'), false);

  assert.equal(sanitizeSafeRepoPath('src/App.tsx'), 'src/App.tsx');
  assert.equal(sanitizeSafeRepoPath('../etc/passwd'), null);
  assert.equal(sanitizeSafeRepoPath('a/../../b'), null);
  assert.equal(sanitizeSafeRepoPath('bad\0path'), null);
});

test('validatePublicHttpUrl blocks localhost and cloud metadata SSRF targets', async () => {
  for (const target of [
    'http://localhost:3000/api/health',
    'http://127.0.0.1:8080/',
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'file:///etc/passwd',
  ]) {
    await assert.rejects(() => validatePublicHttpUrl(target));
  }
});

test('AES-256-GCM token encryption roundtrip and scrypt access hashing', () => {
  const prevSecret = process.env.ENCRYPTION_SECRET;
  try {
    process.env.ENCRYPTION_SECRET = 'unit-test-32-char-encryption-key!!';
    const sealed = encryptSecretValue('ghp_RealLookingTokenForEncryptionTest123');
    assert.ok(sealed.startsWith('enc:v1:'));
    assert.equal(sealed.includes('ghp_RealLookingToken'), false);
    assert.equal(decryptSecretValue(sealed), 'ghp_RealLookingTokenForEncryptionTest123');
  } finally {
    if (prevSecret === undefined) delete process.env.ENCRYPTION_SECRET;
    else process.env.ENCRYPTION_SECRET = prevSecret;
  }

  const hash = hashAccessCode('9944');
  assert.ok(hash.startsWith('scrypt$'));
  updateAccessCode('9944');
  assert.equal(verifyAccessCode('9944'), true);
  assert.equal(verifyAccessCode('0000'), false);
});

test('Rate limiter middleware enforces max requests and emits HTTP 429', async () => {
  const limiter = createRateLimiter({ windowMs: 10_000, max: 2, keyPrefix: 'test' });
  const callLimiter = () => {
    let status = 200;
    let passed = false;
    const headers: Record<string, string> = {};
    const req = { ip: '10.10.10.1', socket: { remoteAddress: '10.10.10.1' } } as any;
    const res = {
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = v;
      },
      status(code: number) {
        status = code;
        return this;
      },
      json() {
        return this;
      },
    } as any;
    limiter(req, res, () => {
      passed = true;
    });
    return { status, passed, headers };
  };

  assert.equal(callLimiter().passed, true);
  assert.equal(callLimiter().passed, true);
  const blocked = callLimiter();
  assert.equal(blocked.passed, false);
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers['retry-after']) >= 1);
});

test('HTTP server health, CORS rejection, path traversal guard, and optional Bearer auth', async () => {
  const prevApiToken = process.env.NEXORA_API_TOKEN;
  try {
    delete process.env.NEXORA_API_TOKEN;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.status, 'healthy');
    assert.equal(healthJson.service, 'nexora-ai-studio-backend');
    assert.equal(healthJson.database, 'ok');
    assert.equal(typeof healthJson.cloudRun, 'boolean');
    assert.equal('geminiApiKey' in healthJson, false);
    assert.equal('GEMINI_API_KEY' in healthJson, false);

    // Propose & reject patch return both files and patches consistently
    const proposeRes = await fetch(`${baseUrl}/api/files/propose-patch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filePath: 'src/sample-check.ts',
        proposedContent: 'export const ok = true;\n',
        summary: 'Test patch contract',
      }),
    });
    assert.equal(proposeRes.status, 201);
    const proposeJson = (await proposeRes.json()) as {
      files: unknown[];
      patches: Array<{ id: string }>;
    };
    assert.equal(Array.isArray(proposeJson.files), true);
    assert.equal(Array.isArray(proposeJson.patches), true);
    assert.ok(proposeJson.patches[0]?.id);

    const rejectRes = await fetch(`${baseUrl}/api/patches/${proposeJson.patches[0].id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(rejectRes.status, 200);
    const rejectJson = (await rejectRes.json()) as { files: unknown[]; patches: unknown[] };
    assert.equal(Array.isArray(rejectJson.files), true);
    assert.equal(Array.isArray(rejectJson.patches), true);

    // Disallowed CORS origin rejected with 403
    const corsRes = await fetch(`${baseUrl}/api/providers`, {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(corsRes.status, 403);

    // Path traversal rejected cleanly
    const traversalRes = await fetch(`${baseUrl}/api/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: [{ path: '../../etc/passwd', content: 'x' }] }),
    });
    assert.equal(traversalRes.status, 400);

    // Enable NEXORA_API_TOKEN and verify auth enforcement
    process.env.NEXORA_API_TOKEN = 'nexora-test-bearer-secret';
    const unauthProviders = await fetch(`${baseUrl}/api/providers`);
    assert.equal(unauthProviders.status, 401);

    // /api/health remains accessible for Cloud Run liveness probes
    const healthWithTokenGate = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthWithTokenGate.status, 200);

    const authProviders = await fetch(`${baseUrl}/api/providers`, {
      headers: { Authorization: 'Bearer nexora-test-bearer-secret' },
    });
    assert.equal(authProviders.status, 200);
  } finally {
    if (prevApiToken === undefined) delete process.env.NEXORA_API_TOKEN;
    else process.env.NEXORA_API_TOKEN = prevApiToken;
  }
});
