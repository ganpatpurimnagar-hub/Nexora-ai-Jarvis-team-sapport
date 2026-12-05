import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  db,
  deleteSupportTask,
  getAssistantById,
  getSupportTaskById,
  getTeamById,
  initDatabase,
  listAssistants,
  listConversations,
  listMemoryEntries,
  listMessages,
  listPendingPatches,
  listProjectFiles,
  listProvidersSanitized,
  listSupportTasks,
  listTasks,
  listTeams,
  PROVIDER_CATALOG,
  recordAuditEntry,
  updateAccessCode,
  verifyAccessCode,
} from './server/db.ts';
import { registerGitHubRoutes } from './server/github.ts';
import {
  approvePlanAndGenerateEdits,
  commitSupportTaskToGitHub,
  startSupportCodingTask,
} from './server/supportAgent.ts';
import {
  buildProjectMemoryBlock,
  createSavedMessage,
  formatConversationHistoryForAssistant,
  loadConversationMessages,
  resolveMentionedAssistants,
  runTaskExecution,
  stopTaskExecution,
} from './server/orchestrator.ts';
import {
  buildAssistantSystemPrompt,
  formatProviderError,
  generateAssistantTurn,
  sanitizeGeminiModel,
  testProviderConnection,
} from './server/providers.ts';
import { isSensitiveFilePath, redactSecrets } from './server/security.ts';
import { corsMiddleware } from './server/cors.ts';
import {
  runProjectDiagnosticsScan,
  runWebSearchQuery,
  runWikipediaSearchQuery,
} from './server/tools.ts';
import type {
  Assistant,
  ChatMode,
  MemoryCategory,
  MemoryScope,
  MessageAttachment,
  ProposedPlanStep,
  ProviderType,
} from './src/types/studio.ts';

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

// Health check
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
