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
  getConfiguredGeminiFallbackModel,
  getConfiguredGeminiModel,
  sanitizeGeminiModel,
  testProviderConnection,
} from './server/providers.ts';
import {
  createCorsMiddleware,
  createOptionalApiAuthMiddleware,
  createRateLimiter,
} from './server/middleware.ts';
import {
  encryptSecretValue,
  isSensitiveFilePath,
  redactSecrets,
  sanitizeSafeRepoPath,
} from './server/security.ts';
import {
  runAndroidApkAuditReport,
  runProjectDiagnosticsScan,
  runWebSearchQuery,
  runWikipediaSearchQuery,
} from './server/tools.ts';
import { buildZipArchiveBuffer } from './server/zipDownload.ts';
import type {
  Assistant,
  ChatMode,
  MemoryCategory,
  MemoryScope,
  MessageAttachment,
  ProposedPlanStep,
  ProviderType,
  ReasoningLevel,
} from './src/types/studio.ts';

dotenv.config();
initDatabase();

export const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(createCorsMiddleware());
app.use(express.json({ limit: '10mb' }));

// Health check (always unauthenticated for Cloud Run probes)
app.get('/api/health', (_req: Request, res: Response) => {
  try {
    const row = db.prepare('SELECT 1 as ok').get() as { ok: number } | undefined;
    const healthy = Boolean(row?.ok === 1);
    const configuredModel = getConfiguredGeminiModel();
    res.json({
      ok: healthy,
      status: healthy ? 'healthy' : 'degraded',
      service: 'nexora-ai-studio-backend',
      database: healthy ? 'ok' : 'error',
      geminiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      model: configuredModel,
      configuredModel,
      fallbackModel: getConfiguredGeminiFallbackModel(),
      authRequired: Boolean((process.env.NEXORA_API_TOKEN || '').trim()),
      persistence: process.env.DB_PATH ? 'configured_path' : 'local_sqlite',
      cloudRun: Boolean(process.env.K_SERVICE),
      cloudRunService: process.env.K_SERVICE || null,
      publicUrl: (process.env.APP_URL || '').trim() || null,
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      ok: false,
      status: 'unavailable',
      service: 'nexora-ai-studio-backend',
      database: 'unavailable',
      timestamp: new Date().toISOString(),
    });
  }
});

// Enforce optional Bearer token authentication across /api/* when NEXORA_API_TOKEN is configured
app.use('/api', createOptionalApiAuthMiddleware());

const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'ai' });
const searchLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'search' });
const zipLimiter = createRateLimiter({ windowMs: 60_000, max: 10, keyPrefix: 'zip' });

app.get('/api/access/status', (_req: Request, res: Response) => {
  res.json({ unlocked: true });
});

// ========================
// Providers Configuration
// ========================
app.get('/api/providers', (_req: Request, res: Response) => {
  res.json({ providers: listProvidersSanitized() });
});

app.post('/api/providers', (req: Request, res: Response) => {
  const id = String(req.body?.id || '').trim() || `custom-${crypto.randomUUID().slice(0, 8)}`;
  const name = String(req.body?.name || '').trim();
  const type = String(req.body?.type || 'custom') as ProviderType;
  const endpoint = String(req.body?.endpoint || '').trim();
  const defaultModel = String(req.body?.defaultModel || '').trim();
  const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : undefined;

  if (!name || !defaultModel) {
    res.status(400).json({ error: 'Provider name and default model are required.' });
    return;
  }

  const now = new Date().toISOString();
  const existing = db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as
    | { api_key: string; type: ProviderType }
    | undefined;

  // Never store a user-submitted key for Gemini when server environment handles it
  const effectiveKey =
    type === 'gemini'
      ? ''
      : apiKey !== undefined
      ? encryptSecretValue(apiKey)
      : existing?.api_key || '';

  if (existing) {
    db.prepare(`
      UPDATE providers
      SET name = ?, type = ?, endpoint = ?, api_key = ?, default_model = ?, updated_at = ?
      WHERE id = ?
    `).run(name, type, endpoint, effectiveKey, defaultModel, now, id);
  } else {
    db.prepare(`
      INSERT INTO providers (id, name, type, endpoint, api_key, default_model, status, last_error, last_checked_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'untested', NULL, NULL, ?)
    `).run(id, name, type, endpoint, effectiveKey, defaultModel, now);
  }

  res.json({ providers: listProvidersSanitized(), updatedId: id });
});

app.delete('/api/providers/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (id === 'gemini-official' || id === 'grok-xai') {
    res.status(400).json({ error: 'Built-in provider entries cannot be deleted; you can clear their key or edit settings instead.' });
    return;
  }
  db.prepare('DELETE FROM providers WHERE id = ?').run(id);
  res.json({ providers: listProvidersSanitized() });
});

app.post('/api/providers/test', aiLimiter, async (req: Request, res: Response) => {
  const providerId = String(req.body?.providerId || '');
  const type = String(req.body?.type || 'gemini') as ProviderType;
  const endpoint = req.body?.endpoint ? String(req.body.endpoint) : undefined;
  const model = req.body?.model ? String(req.body.model) : undefined;
  const overrideApiKey =
    type !== 'gemini' && typeof req.body?.apiKey === 'string' && req.body.apiKey.trim()
      ? req.body.apiKey.trim()
      : undefined;

  const result = await testProviderConnection({
    providerId,
    type,
    endpoint,
    model,
    overrideApiKey,
  });

  const now = new Date().toISOString();
  if (providerId) {
    db.prepare(`
      UPDATE providers
      SET status = ?, last_error = ?, last_checked_at = ?, updated_at = ?
      WHERE id = ?
    `).run(result.ok ? 'connected' : 'error', result.ok ? null : result.message, now, now, providerId);
  }

  res.json({ ...result, providers: listProvidersSanitized() });
});

// ========================
// AI Assistants CRUD
// ========================
app.get('/api/assistants', (_req: Request, res: Response) => {
  res.json({ assistants: listAssistants() });
});

app.post('/api/assistants', (req: Request, res: Response) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Assistant name is required.' });
    return;
  }
  const provider = (b.provider || 'gemini') as ProviderType;
  const providerId = String(b.providerId || (provider === 'gemini' ? 'gemini-official' : provider === 'grok' ? 'grok-xai' : 'custom'));
  const model =
    provider === 'gemini'
      ? sanitizeGeminiModel(String(b.model || getConfiguredGeminiModel()))
      : String(b.model || 'grok-3');

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const validReasoning = (val: unknown, fallback: ReasoningLevel = 'HIGH'): ReasoningLevel => {
    const s = String(val || '').toUpperCase();
    return s === 'LOW' || s === 'MEDIUM' || s === 'HIGH' || s === 'XHIGH' ? s : fallback;
  };
  const reasoningLevel = validReasoning(b.reasoningLevel, 'HIGH');

  db.prepare(`
    INSERT INTO assistants (
      id, name, provider, provider_id, model, reasoning_level, system_prompt, personality,
      communication_style, language_preference, role, project_context,
      memory_enabled, memory_summary, tool_permissions, can_collaborate,
      avatar_color, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    name,
    provider,
    providerId,
    model,
    reasoningLevel,
    String(b.systemPrompt || ''),
    String(b.personality || ''),
    String(b.communicationStyle || ''),
    String(b.languagePreference || 'auto'),
    String(b.role || ''),
    String(b.projectContext || ''),
    b.memoryEnabled === false ? 0 : 1,
    String(b.memorySummary || ''),
    JSON.stringify(Array.isArray(b.toolPermissions) ? b.toolPermissions : []),
    b.canCollaborate === false ? 0 : 1,
    String(b.avatarColor || '#10F5A0'),
    now,
    now
  );

  res.status(201).json({ assistant: getAssistantById(id), assistants: listAssistants() });
});

app.put('/api/assistants/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = getAssistantById(id);
  if (!existing) {
    res.status(404).json({ error: 'Assistant not found.' });
    return;
  }
  const b = req.body || {};
  const provider = (b.provider || existing.provider) as ProviderType;
  const model =
    provider === 'gemini'
      ? sanitizeGeminiModel(String(b.model ?? existing.model))
      : String(b.model ?? existing.model);
  const rawReasoning = String(b.reasoningLevel ?? existing.reasoningLevel ?? 'HIGH').toUpperCase();
  const reasoningLevel: ReasoningLevel =
    rawReasoning === 'LOW' || rawReasoning === 'MEDIUM' || rawReasoning === 'HIGH' || rawReasoning === 'XHIGH'
      ? rawReasoning
      : 'HIGH';

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE assistants SET
      name = ?, provider = ?, provider_id = ?, model = ?, reasoning_level = ?, system_prompt = ?,
      personality = ?, communication_style = ?, language_preference = ?, role = ?,
      project_context = ?, memory_enabled = ?, memory_summary = ?,
      tool_permissions = ?, can_collaborate = ?, avatar_color = ?, updated_at = ?
    WHERE id = ?
  `).run(
    String(b.name ?? existing.name).trim() || existing.name,
    provider,
    String(b.providerId ?? existing.providerId),
    model,
    reasoningLevel,
    String(b.systemPrompt ?? existing.systemPrompt),
    String(b.personality ?? existing.personality),
    String(b.communicationStyle ?? existing.communicationStyle),
    String(b.languagePreference ?? existing.languagePreference),
    String(b.role ?? existing.role),
    String(b.projectContext ?? existing.projectContext),
    (b.memoryEnabled ?? existing.memoryEnabled) ? 1 : 0,
    String(b.memorySummary ?? existing.memorySummary),
    JSON.stringify(Array.isArray(b.toolPermissions) ? b.toolPermissions : existing.toolPermissions),
    (b.canCollaborate ?? existing.canCollaborate) ? 1 : 0,
    String(b.avatarColor ?? existing.avatarColor),
    now,
    id
  );

  res.json({ assistant: getAssistantById(id), assistants: listAssistants() });
});

app.post('/api/assistants/:id/duplicate', (req: Request, res: Response) => {
  const source = getAssistantById(String(req.params.id));
  if (!source) {
    res.status(404).json({ error: 'Assistant not found.' });
    return;
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO assistants (
      id, name, provider, provider_id, model, reasoning_level, system_prompt, personality,
      communication_style, language_preference, role, project_context,
      memory_enabled, memory_summary, tool_permissions, can_collaborate,
      avatar_color, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    `${source.name} (Copy)`,
    source.provider,
    source.providerId,
    source.model,
    source.reasoningLevel || 'HIGH',
    source.systemPrompt,
    source.personality,
    source.communicationStyle,
    source.languagePreference,
    source.role,
    source.projectContext,
    source.memoryEnabled ? 1 : 0,
    source.memorySummary,
    JSON.stringify(source.toolPermissions),
    source.canCollaborate ? 1 : 0,
    source.avatarColor,
    now,
    now
  );
  res.status(201).json({ assistant: getAssistantById(id), assistants: listAssistants() });
});

app.delete('/api/assistants/:id', (req: Request, res: Response) => {
  db.prepare('DELETE FROM assistants WHERE id = ?').run(String(req.params.id));
  res.json({ assistants: listAssistants() });
});

// ========================
// Teams Workspace CRUD
// ========================
app.get('/api/teams', (_req: Request, res: Response) => {
  res.json({ teams: listTeams() });
});

app.post('/api/teams', (req: Request, res: Response) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Team name is required.' });
    return;
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const insertTeam = db.transaction(() => {
    db.prepare(`
      INSERT INTO teams (id, name, description, coordinator_id, shared_instructions, shared_memory, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      name,
      String(b.description || ''),
      b.coordinatorId ? String(b.coordinatorId) : null,
      String(b.sharedInstructions || ''),
      String(b.sharedMemory || ''),
      now,
      now
    );

    const members = Array.isArray(b.members) ? b.members : [];
    members.forEach((m: { assistantId: string; role?: string }, idx: number) => {
      if (m.assistantId) {
        db.prepare(`
          INSERT OR REPLACE INTO team_members (team_id, assistant_id, role, sort_order)
          VALUES (?, ?, ?, ?)
        `).run(id, String(m.assistantId), String(m.role || 'Member'), idx);
      }
    });
  });

  insertTeam();
  res.status(201).json({ team: getTeamById(id), teams: listTeams() });
});

app.put('/api/teams/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = getTeamById(id);
  if (!existing) {
    res.status(404).json({ error: 'Team not found.' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();

  const updateTeam = db.transaction(() => {
    db.prepare(`
      UPDATE teams
      SET name = ?, description = ?, coordinator_id = ?, shared_instructions = ?, shared_memory = ?, updated_at = ?
      WHERE id = ?
    `).run(
      String(b.name ?? existing.name).trim() || existing.name,
      String(b.description ?? existing.description),
      b.coordinatorId !== undefined ? (b.coordinatorId ? String(b.coordinatorId) : null) : existing.coordinatorId,
      String(b.sharedInstructions ?? existing.sharedInstructions),
      String(b.sharedMemory ?? existing.sharedMemory),
      now,
      id
    );

    if (Array.isArray(b.members)) {
      db.prepare('DELETE FROM team_members WHERE team_id = ?').run(id);
      b.members.forEach((m: { assistantId: string; role?: string }, idx: number) => {
        if (m.assistantId) {
          db.prepare(`
            INSERT OR REPLACE INTO team_members (team_id, assistant_id, role, sort_order)
            VALUES (?, ?, ?, ?)
          `).run(id, String(m.assistantId), String(m.role || 'Member'), idx);
        }
      });
    }
  });

  updateTeam();
  res.json({ team: getTeamById(id), teams: listTeams() });
});

app.delete('/api/teams/:id', (req: Request, res: Response) => {
  db.prepare('DELETE FROM teams WHERE id = ?').run(String(req.params.id));
  res.json({ teams: listTeams() });
});

// ========================
// Conversations & Messages
// ========================
app.get('/api/conversations', (_req: Request, res: Response) => {
  res.json({ conversations: listConversations() });
});

app.post('/api/conversations', (req: Request, res: Response) => {
  const b = req.body || {};
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const mode = (b.mode || 'single') as ChatMode;
  const title = String(b.title || 'New Studio Session').trim() || 'New Studio Session';

  db.prepare(`
    INSERT INTO conversations (id, title, mode, assistant_id, assistant_ids, team_id, max_rounds, discussion_paused, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(
    id,
    title,
    mode,
    b.assistantId ? String(b.assistantId) : null,
    JSON.stringify(Array.isArray(b.assistantIds) ? b.assistantIds : []),
    b.teamId ? String(b.teamId) : null,
    Number(b.maxRounds || 3),
    now,
    now
  );

  const conv = listConversations().find((c) => c.id === id);
  res.status(201).json({ conversation: conv, conversations: listConversations() });
});

app.put('/api/conversations/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = listConversations().find((c) => c.id === id);
  if (!existing) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE conversations
    SET title = ?, mode = ?, assistant_id = ?, assistant_ids = ?, team_id = ?, max_rounds = ?, discussion_paused = ?, updated_at = ?
    WHERE id = ?
  `).run(
    String(b.title ?? existing.title),
    String(b.mode ?? existing.mode),
    b.assistantId !== undefined ? (b.assistantId ? String(b.assistantId) : null) : existing.assistantId,
    JSON.stringify(Array.isArray(b.assistantIds) ? b.assistantIds : existing.assistantIds),
    b.teamId !== undefined ? (b.teamId ? String(b.teamId) : null) : existing.teamId,
    Number(b.maxRounds ?? existing.maxRounds),
    (b.discussionPaused ?? existing.discussionPaused) ? 1 : 0,
    now,
    id
  );
  res.json({ conversation: listConversations().find((c) => c.id === id), conversations: listConversations() });
});

app.delete('/api/conversations/:id', (req: Request, res: Response) => {
  db.prepare('DELETE FROM conversations WHERE id = ?').run(String(req.params.id));
  res.json({ conversations: listConversations() });
});

app.get('/api/conversations/:id/messages', (req: Request, res: Response) => {
  res.json({ messages: listMessages(String(req.params.id)) });
});

app.post('/api/conversations/:id/clear', (req: Request, res: Response) => {
  const id = String(req.params.id);
  db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
  res.json({ ok: true, messages: [] });
});

app.post('/api/tools/quick-search', searchLimiter, async (req: Request, res: Response) => {
  const mode = req.body?.mode === 'wikipedia' ? 'wikipedia' : 'web';
  const query = String(req.body?.query || '').trim();
  const language = req.body?.language === 'hi' ? 'hi' : 'en';
  if (!query) {
    res.status(400).json({ error: 'Search query is required.' });
    return;
  }
  try {
    if (mode === 'wikipedia') {
      const data = await runWikipediaSearchQuery(query, language);
      res.json({
        mode: 'wikipedia',
        items: data.articles.map((a) => ({ title: a.title, snippet: a.summary, url: a.url })),
      });
    } else {
      const data = await runWebSearchQuery(query);
      res.json({
        mode: 'web',
        items: data.results,
      });
    }
  } catch (err) {
    res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'Quick search failed.') });
  }
});

app.post('/api/files/diagnostics', (req: Request, res: Response) => {
  const targetPath = typeof req.body?.path === 'string' ? req.body.path : undefined;
  const scan = runProjectDiagnosticsScan(targetPath);
  res.json(scan);
});

app.put('/api/messages/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const content = String(req.body?.content || '');
  const now = new Date().toISOString();
  db.prepare('UPDATE messages SET content = ?, updated_at = ? WHERE id = ?').run(content, now, id);
  const row = db.prepare('SELECT conversation_id FROM messages WHERE id = ?').get(id) as
    | { conversation_id: string }
    | undefined;
  res.json({ messages: row ? listMessages(row.conversation_id) : [] });
});

app.delete('/api/messages/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const row = db.prepare('SELECT conversation_id FROM messages WHERE id = ?').get(id) as
    | { conversation_id: string }
    | undefined;
  db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  res.json({ messages: row ? listMessages(row.conversation_id) : [] });
});

// ========================
// Streaming Chat & Multi-AI Discussion Endpoint (SSE)
// ========================
app.post('/api/conversations/:id/stream', aiLimiter, async (req: Request, res: Response) => {
  const conversationId = String(req.params.id);
  const conv = listConversations().find((c) => c.id === conversationId);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }

  const b = req.body || {};
  const userText = String(b.message || '').trim();
  const skipUserSave = Boolean(b.skipUserSave);
  const mode = (b.mode || conv.mode || 'single') as ChatMode;
  const attachments = (Array.isArray(b.attachments) ? b.attachments : []) as MessageAttachment[];
  const explicitNextSpeakerId = b.nextSpeakerId ? String(b.nextSpeakerId) : null;
  const respondToMessageId = b.respondToMessageId ? String(b.respondToMessageId) : null;
  const maxRounds = Math.min(Math.max(Number(b.maxRounds || conv.maxRounds || 2), 1), 6);

  if (!userText && !explicitNextSpeakerId && !respondToMessageId) {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (event: string, payload: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  // Send periodic SSE comments to prevent Cloud Run / proxy idle timeouts during tool calls
  const keepaliveTimer = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': keepalive\n\n');
    }
  }, 8000);

  const abortController = new AbortController();
  res.on('close', () => {
    clearInterval(keepaliveTimer);
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    // Save user message unless regenerating or manually advancing speaker
    let savedUserMsgId: string | null = null;
    if (!skipUserSave && userText) {
      const savedUser = createSavedMessage({
        conversationId,
        senderType: 'user',
        assistantName: 'You',
        content: userText,
        attachments,
      });
      savedUserMsgId = savedUser.id;
      sendEvent('user_message', savedUser);

      // Auto-title conversation on first user message
      if (
        conv.title === 'New Studio Session' ||
        conv.title === 'New Chat' ||
        conv.title === 'New Nexora Chat' ||
        conv.title === 'Nexora AI Chat'
      ) {
        const autoTitle = userText.slice(0, 48) + (userText.length > 48 ? '...' : '');
        db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(autoTitle, conversationId);
        sendEvent('conversation_updated', { id: conversationId, title: autoTitle });
      }
    }

    const team = (b.teamId || conv.teamId) ? getTeamById(String(b.teamId || conv.teamId)) : null;
    const allAssistants = listAssistants();
    const memoryBlock = buildProjectMemoryBlock(team);

    // Mode 4: Task Execution directly from chat
    if (mode === 'task') {
      const taskId = crypto.randomUUID();
      const now = new Date().toISOString();
      const title = userText.slice(0, 80) || 'Chat Task';
      const assignedAssistantId = b.assistantId || conv.assistantId || null;
      const assignedTeamId = team?.id || null;

      db.prepare(`
        INSERT INTO tasks (id, title, description, assigned_assistant_id, assigned_team_id, status, progress, subtasks, logs, result, error_info, required_permissions, conversation_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'Pending', 0, '[]', '[]', '', NULL, '[]', ?, ?, ?)
      `).run(taskId, title, userText, assignedAssistantId, assignedTeamId, conversationId, now, now);

      sendEvent('task_started', { taskId, title });
      const completedTask = await runTaskExecution(taskId);

      const savedMsg = createSavedMessage({
        conversationId,
        senderType: 'assistant',
        assistantId: assignedAssistantId,
        assistantName: team ? `${team.name} (Task Engine)` : 'Task Engine',
        roleLabel: `Task · ${completedTask.status}`,
        content: completedTask.errorInfo
          ? `Task failed: ${completedTask.errorInfo}`
          : completedTask.result || 'Task completed.',
        replyToId: savedUserMsgId,
      });

      sendEvent('assistant_done', savedMsg);
      sendEvent('task_completed', completedTask);
      sendEvent('done', { ok: true });
      res.end();
      return;
    }

    // Resolve participating assistants
    let targetAssistants: Assistant[] = [];
    const requestedIds: string[] = Array.isArray(b.assistantIds)
      ? b.assistantIds
      : conv.assistantIds || [];

    if (explicitNextSpeakerId) {
      const sp = getAssistantById(explicitNextSpeakerId);
      if (sp) targetAssistants = [sp];
    } else if (mode === 'single') {
      const singleId = String(b.assistantId || conv.assistantId || '');
      const single = singleId ? getAssistantById(singleId) : allAssistants[0] || null;
      if (single) targetAssistants = [single];
    } else if (mode === 'multi') {
      targetAssistants = requestedIds
        .map((id) => getAssistantById(id))
        .filter((a): a is Assistant => Boolean(a));
      if (targetAssistants.length === 0 && team) {
        targetAssistants = team.members
          .map((m) => m.assistant)
          .filter((a): a is Assistant => Boolean(a));
      }
    } else if (mode === 'team') {
      if (team) {
        targetAssistants = team.members
          .map((m) => m.assistant)
          .filter((a): a is Assistant => Boolean(a))
          .filter((a) => a.canCollaborate);
      } else {
        targetAssistants = requestedIds
          .map((id) => getAssistantById(id))
          .filter((a): a is Assistant => Boolean(a))
          .filter((a) => a.canCollaborate);
      }

      // If user explicitly mentioned specific AI(s) by name, prioritize/filter if directed
      if (userText && targetAssistants.length > 1) {
        const mentioned = resolveMentionedAssistants(userText, targetAssistants);
        if (mentioned.length > 0 && userText.trim().startsWith('@')) {
          targetAssistants = mentioned;
        }
      }
    }

    if (targetAssistants.length === 0) {
      sendEvent('error', {
        message: 'No AI assistant selected or available. Create an AI assistant first or select one in the chat header.',
      });
      res.end();
      return;
    }

    // Determine rounds: 1 for single/multi/explicit speaker, or multi-round for team discussion
    const roundsToRun =
      mode === 'team' && !explicitNextSpeakerId && !respondToMessageId && targetAssistants.length > 1
        ? maxRounds
        : 1;

    // For team discussion, order coordinator first on round 1 and last on final round if present
    let orderedAssistants = [...targetAssistants];
    if (mode === 'team' && team?.coordinatorId) {
      const coord = orderedAssistants.find((a) => a.id === team.coordinatorId);
      const others = orderedAssistants.filter((a) => a.id !== team.coordinatorId);
      if (coord) {
        orderedAssistants = [coord, ...others];
      }
    }

    for (let round = 1; round <= roundsToRun; round++) {
      if (abortController.signal.aborted) break;

      // Re-check if discussion was paused in DB between rounds
      const freshConv = listConversations().find((c) => c.id === conversationId);
      if (freshConv?.discussionPaused && round > 1) {
        sendEvent('discussion_paused', { round });
        break;
      }

      const speakersThisRound =
        mode === 'team' && roundsToRun > 1 && round === roundsToRun && team?.coordinatorId
          ? [...orderedAssistants.filter((a) => a.id !== team.coordinatorId), ...orderedAssistants.filter((a) => a.id === team.coordinatorId)]
          : orderedAssistants;

      for (const assistant of speakersThisRound) {
        if (abortController.signal.aborted) break;

        const teamMemberRole =
          team?.members.find((m) => m.assistantId === assistant.id)?.role || assistant.role;

        sendEvent('assistant_start', {
          assistantId: assistant.id,
          assistantName: assistant.name,
          roleLabel: teamMemberRole,
          provider: assistant.provider,
          model: assistant.model,
          roundNumber: mode === 'team' ? round : null,
        });

        const currentMessages = loadConversationMessages(conversationId);
        const history = formatConversationHistoryForAssistant(currentMessages, assistant);

        let turnPrompt = userText;
        if (mode === 'team') {
          const peers = orderedAssistants
            .filter((p) => p.id !== assistant.id)
            .map((p) => `${p.name} (${team?.members.find((m) => m.assistantId === p.id)?.role || p.role || 'Member'})`)
            .join(', ');

          const isCoordinator = team?.coordinatorId === assistant.id;
          if (respondToMessageId) {
            const targetMsg = currentMessages.find((m) => m.id === respondToMessageId);
            turnPrompt = targetMsg
              ? `Please respond directly to ${targetMsg.assistantName || 'the previous message'}:\n"${targetMsg.content}"`
              : 'Please respond to the ongoing discussion.';
          } else if (explicitNextSpeakerId) {
            turnPrompt =
              userText ||
              `It is your turn to contribute to the team discussion (${peers}). Respond directly to the points raised so far based on your role.`;
          } else if (round === 1) {
            turnPrompt = isCoordinator
              ? `Round ${round}/${roundsToRun} — You are coordinating this team (${peers}). Frame the problem, share your initial coordination angle, and invite specific input from teammates for: "${userText}"`
              : `Round ${round}/${roundsToRun} — Respond to the team discussion on: "${userText}". Build on, critique, or add technical depth to what teammates said above from your unique role.`;
          } else if (round === roundsToRun && isCoordinator) {
            turnPrompt = `Final Round ${round}/${roundsToRun} — As Coordinator, review all teammates' points above, resolve trade-offs, and synthesize a clear, actionable final recommendation for the user.`;
          } else {
            turnPrompt = `Round ${round}/${roundsToRun} — Continue the team discussion. Directly address, refine, or challenge the points made by your teammates above without repeating what was already agreed.`;
          }
        } else if (mode === 'multi') {
          // Independent response: only include history prior to the current batch of multi-AI replies
          turnPrompt = userText;
        }

        const extraSysContext = [
          memoryBlock,
          mode === 'team'
            ? `Active Team Collaboration Mode: You are conversing in a shared workspace with teammates. Speak concisely, address teammates by name when agreeing/challenging, and stay true to your own distinct personality and expertise.`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n');

        try {
          const turnResult = await generateAssistantTurn({
            assistant,
            systemInstruction: buildAssistantSystemPrompt(assistant, extraSysContext),
            history: mode === 'multi'
              ? formatConversationHistoryForAssistant(
                  currentMessages.filter((m) => m.replyToId !== savedUserMsgId),
                  assistant
                )
              : history,
            userMessage: turnPrompt,
            abortSignal: abortController.signal,
            onTextDelta: (delta) => {
              sendEvent('assistant_delta', {
                assistantId: assistant.id,
                delta,
              });
            },
            onToolEvent: (rec) => {
              sendEvent('tool_event', {
                assistantId: assistant.id,
                record: rec,
              });
            },
          });

          const savedAssistantMsg = createSavedMessage({
            conversationId,
            senderType: 'assistant',
            assistantId: assistant.id,
            assistantName: assistant.name,
            roleLabel: teamMemberRole,
            content: turnResult.text || '(No text returned)',
            toolInvocations: turnResult.toolInvocations,
            sources: turnResult.sources,
            modelUsed: turnResult.modelUsed,
            providerUsed: turnResult.providerUsed,
            roundNumber: mode === 'team' ? round : null,
            replyToId: savedUserMsgId,
          });

          sendEvent('assistant_done', savedAssistantMsg);
        } catch (err) {
          const errMsg = formatProviderError(assistant.provider, err);
          sendEvent('assistant_error', {
            assistantId: assistant.id,
            assistantName: assistant.name,
            error: errMsg,
          });
          if (abortController.signal.aborted) break;
        }
      }
    }

    sendEvent('done', { ok: true });
    res.end();
  } catch (err) {
    const errMsg = redactSecrets(err instanceof Error ? err.message : 'Streaming failed');
    sendEvent('error', { message: errMsg });
    res.end();
  } finally {
    clearInterval(keepaliveTimer);
  }
});

// Summarize discussion using coordinator & optionally save to memory
app.post('/api/conversations/:id/summarize', aiLimiter, async (req: Request, res: Response) => {
  const conversationId = String(req.params.id);
  const conv = listConversations().find((c) => c.id === conversationId);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }

  const team = conv.teamId ? getTeamById(conv.teamId) : null;
  const allAssistants = listAssistants();
  const coordinator =
    (team?.coordinatorId && getAssistantById(team.coordinatorId)) ||
    (conv.assistantId && getAssistantById(conv.assistantId)) ||
    allAssistants[0];

  if (!coordinator) {
    res.status(400).json({ error: 'No AI assistant available to summarize.' });
    return;
  }

  const msgs = loadConversationMessages(conversationId);
  if (msgs.length === 0) {
    res.status(400).json({ error: 'Conversation has no messages to summarize.' });
    return;
  }

  try {
    const transcript = msgs
      .map((m) => `[${m.senderType === 'user' ? 'User' : m.assistantName}]: ${m.content}`)
      .join('\n\n');

    const turn = await generateAssistantTurn({
      assistant: { ...coordinator, toolPermissions: [] },
      systemInstruction: buildAssistantSystemPrompt(
        coordinator,
        'Create a clear, structured project summary covering: Key Decisions, Technical Findings, Action Items, and Open Questions.'
      ),
      history: [],
      userMessage: `Summarize this team discussion as a concise project record:\n\n${transcript.slice(-24000)}`,
    });

    const savedMsg = createSavedMessage({
      conversationId,
      senderType: 'assistant',
      assistantId: coordinator.id,
      assistantName: coordinator.name,
      roleLabel: 'Discussion Summary',
      content: turn.text,
      modelUsed: turn.modelUsed,
      providerUsed: turn.providerUsed,
    });

    if (req.body?.saveToMemory) {
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO memory_entries (id, scope, scope_id, category, title, content, created_at, updated_at)
        VALUES (?, 'project', 'global', 'decision', ?, ?, ?, ?)
      `).run(crypto.randomUUID(), `Summary: ${conv.title}`, turn.text, now, now);
    }

    res.json({ message: savedMsg });
  } catch (err) {
    res.status(500).json({ error: formatProviderError(coordinator.provider, err) });
  }
});

// ========================
// Tasks Management & Execution
// ========================
app.get('/api/tasks', (_req: Request, res: Response) => {
  res.json({ tasks: listTasks() });
});

app.post('/api/tasks', (req: Request, res: Response) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  if (!title) {
    res.status(400).json({ error: 'Task title is required.' });
    return;
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO tasks (
      id, title, description, assigned_assistant_id, assigned_team_id,
      status, progress, subtasks, logs, result, error_info, required_permissions,
      conversation_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'Pending', 0, '[]', '[]', '', NULL, ?, ?, ?, ?)
  `).run(
    id,
    title,
    String(b.description || ''),
    b.assignedAssistantId ? String(b.assignedAssistantId) : null,
    b.assignedTeamId ? String(b.assignedTeamId) : null,
    JSON.stringify(Array.isArray(b.requiredPermissions) ? b.requiredPermissions : []),
    b.conversationId ? String(b.conversationId) : null,
    now,
    now
  );

  const created = listTasks().find((t) => t.id === id);
  res.status(201).json({ task: created, tasks: listTasks() });
});

app.put('/api/tasks/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = listTasks().find((t) => t.id === id);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE tasks
    SET title = ?, description = ?, assigned_assistant_id = ?, assigned_team_id = ?, updated_at = ?
    WHERE id = ?
  `).run(
    String(b.title ?? existing.title),
    String(b.description ?? existing.description),
    b.assignedAssistantId !== undefined
      ? b.assignedAssistantId
        ? String(b.assignedAssistantId)
        : null
      : existing.assignedAssistantId,
    b.assignedTeamId !== undefined
      ? b.assignedTeamId
        ? String(b.assignedTeamId)
        : null
      : existing.assignedTeamId,
    now,
    id
  );
  res.json({ task: listTasks().find((t) => t.id === id), tasks: listTasks() });
});

app.post('/api/tasks/:id/execute', aiLimiter, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = listTasks().find((t) => t.id === id);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }

  // Trigger real async execution; client polls /api/tasks for live real progress & logs
  runTaskExecution(id).catch((err) => {
    console.error('Task execution failure:', err);
  });

  res.json({ started: true, taskId: id });
});

app.post('/api/tasks/:id/stop', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const stopped = stopTaskExecution(id);
  if (!stopped) {
    db.prepare("UPDATE tasks SET status = 'Failed', error_info = 'Stopped by user.', updated_at = ? WHERE id = ? AND status = 'In Progress'").run(
      new Date().toISOString(),
      id
    );
  }
  res.json({ stopped: true, tasks: listTasks() });
});

app.delete('/api/tasks/:id', (req: Request, res: Response) => {
  stopTaskExecution(String(req.params.id));
  db.prepare('DELETE FROM tasks WHERE id = ?').run(String(req.params.id));
  res.json({ tasks: listTasks() });
});

// ========================
// Unified Multi-AI Workspace (Plan, Run Step, Concurrency & Cancel)
// ========================
const activeWorkspaceRuns = new Map<string, AbortController>();

app.get('/api/workspace/active', (_req: Request, res: Response) => {
  res.json({ activeCount: activeWorkspaceRuns.size, runIds: Array.from(activeWorkspaceRuns.keys()) });
});

app.post('/api/workspace/cancel/:runId', (req: Request, res: Response) => {
  const runId = String(req.params.runId);
  const controller = activeWorkspaceRuns.get(runId);
  if (controller) {
    controller.abort();
    activeWorkspaceRuns.delete(runId);
  }
  res.json({ cancelled: true, activeCount: activeWorkspaceRuns.size });
});

app.post('/api/workspace/plan', aiLimiter, async (req: Request, res: Response) => {
  const b = req.body || {};
  const prompt = redactSecrets(String(b.prompt || '').trim());
  const targets = (Array.isArray(b.targets) ? b.targets : []) as Array<{
    targetId: string;
    targetName: string;
    providerId: string;
    role: string;
  }>;

  if (!prompt || targets.length === 0) {
    res.status(400).json({ error: 'Prompt and at least one AI target are required.' });
    return;
  }

  const providers = listProvidersSanitized();
  const plannerProvider =
    providers.find((p) => p.type === 'gemini' && p.hasKey) ||
    providers.find((p) => p.supportsApi && p.hasKey);

  // Fallback structured plan if no API-enabled planner is configured yet
  const buildFallbackPlan = (): ProposedPlanStep[] =>
    targets.map((t, idx) => ({
      id: `step-${idx + 1}`,
      role: t.role || 'Specialist',
      targetId: t.targetId,
      targetName: t.targetName,
      providerId: t.providerId,
      instruction: prompt,
      expectedOutput: `Analysis and recommendation from ${t.targetName} (${t.role || 'Specialist'})`,
      requiresApproval: /commit|push|delete|modify|patch|write/i.test(prompt),
    }));

  if (!plannerProvider) {
    res.json({ plan: buildFallbackPlan(), plannedBy: 'Studio Structured Planner' });
    return;
  }

  try {
    const plannerAssistant: Assistant = {
      id: 'workspace-planner',
      name: 'Studio Planner',
      provider: plannerProvider.type,
      providerId: plannerProvider.id,
      model: plannerProvider.defaultModel,
      systemPrompt: 'Create concise execution plans for multi-AI collaboration.',
      personality: 'Clear, practical',
      communicationStyle: 'Structured JSON',
      languagePreference: 'auto',
      role: 'Planner',
      projectContext: 'JARVIS AI Team Studio (team-studio/ on grok/team-studio)',
      memoryEnabled: false,
      memorySummary: '',
      toolPermissions: [],
      canCollaborate: true,
      avatarColor: '#10F5A0',
      createdAt: '',
      updatedAt: '',
    };

    const rosterText = targets
      .map((t) => `- targetId: "${t.targetId}", targetName: "${t.targetName}", providerId: "${t.providerId}", role: "${t.role || 'Specialist'}"`)
      .join('\n');

    const turn = await generateAssistantTurn({
      assistant: plannerAssistant,
      systemInstruction: `Convert the user's task into an explicit execution plan across the selected AI targets BEFORE any file edits or repository actions happen.
Respond ONLY in valid JSON:
{
  "steps": [
    {
      "targetId": "exact targetId",
      "role": "assigned role",
      "instruction": "specific clear task prompt for this AI",
      "expectedOutput": "what this AI should produce",
      "requiresApproval": true
    }
  ]
}`,
      history: [],
      userMessage: `User Request:\n${prompt}\n\nSelected Targets:\n${rosterText}`,
    });

    const match = turn.text.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]) as {
        steps?: Array<{
          targetId: string;
          role: string;
          instruction: string;
          expectedOutput: string;
          requiresApproval?: boolean;
        }>;
      };
      if (Array.isArray(parsed.steps) && parsed.steps.length > 0) {
        const plan: ProposedPlanStep[] = parsed.steps.map((s, idx) => {
          const t = targets.find((x) => x.targetId === s.targetId) || targets[idx % targets.length];
          return {
            id: `step-${idx + 1}`,
            role: s.role || t.role || 'Specialist',
            targetId: t.targetId,
            targetName: t.targetName,
            providerId: t.providerId,
            instruction: s.instruction || prompt,
            expectedOutput: s.expectedOutput || 'Detailed response',
            requiresApproval: Boolean(s.requiresApproval),
          };
        });
        res.json({ plan, plannedBy: plannerProvider.name });
        return;
      }
    }
    res.json({ plan: buildFallbackPlan(), plannedBy: plannerProvider.name });
  } catch {
    res.json({ plan: buildFallbackPlan(), plannedBy: 'Studio Structured Planner' });
  }
});

app.post('/api/workspace/run-step', aiLimiter, async (req: Request, res: Response) => {
  const b = req.body || {};
  const runId = String(b.runId || crypto.randomUUID());
  const maxConcurrency = Math.min(Math.max(Number(b.maxConcurrency || 3), 1), 6);

  if (activeWorkspaceRuns.size >= maxConcurrency) {
    res.status(429).json({
      error: `Concurrency limit reached (${activeWorkspaceRuns.size}/${maxConcurrency} active agents). Wait for a running agent to finish or increase the limit.`,
    });
    return;
  }

  const targetId = String(b.targetId || '');
  const providerId = String(b.providerId || '');
  const role = String(b.role || 'Specialist');
  const prompt = redactSecrets(String(b.prompt || '').trim());
  const previousResult = b.previousResult ? redactSecrets(String(b.previousResult)) : '';
  const attachedPaths = Array.isArray(b.attachedFilePaths) ? (b.attachedFilePaths as string[]) : [];

  if (!prompt) {
    res.status(400).json({ error: 'Prompt is required.' });
    return;
  }

  const providers = listProvidersSanitized();
  const assistant = getAssistantById(targetId);
  const provider =
    providers.find((p) => p.id === (assistant?.providerId || providerId)) ||
    providers.find((p) => p.type === assistant?.provider);

  if (!provider) {
    res.status(404).json({ error: 'Selected provider was not found.' });
    return;
  }

  const desc = PROVIDER_CATALOG[provider.type] || PROVIDER_CATALOG.custom;
  if (!desc.supportsApi || !provider.supportsApi) {
    res.status(400).json({
      error: `${provider.name} only supports Manual Handoff (copy/paste). It cannot be executed automatically via API.`,
      manualHandoffOnly: true,
    });
    return;
  }

  if (!provider.hasKey) {
    res.status(400).json({
      error: `${provider.name} does not have an API key configured. Configure an official key in Settings or use Manual Handoff.`,
      missingKey: true,
    });
    return;
  }

  // Filter out any sensitive files before attaching to prompt context
  const projectFiles = listProjectFiles();
  const safeAttachedContext = attachedPaths
    .filter((p) => !isSensitiveFilePath(p))
    .map((p) => projectFiles.find((f) => f.path === p))
    .filter((f): f is NonNullable<typeof f> => Boolean(f))
    .map((f) => `--- File: ${f.path} ---\n${redactSecrets(f.content.slice(0, 10000))}`)
    .join('\n\n');

  const effectiveAssistant: Assistant = assistant || {
    id: `provider-${provider.id}`,
    name: provider.name,
    provider: provider.type,
    providerId: provider.id,
    model: provider.defaultModel,
    systemPrompt: `Act as ${role} collaborating inside JARVIS AI Team Studio.`,
    personality: 'Clear, accurate, pragmatic',
    communicationStyle: 'Direct and helpful, matching English/Hindi/Hinglish as used',
    languagePreference: 'auto',
    role,
    projectContext: 'JARVIS AI Team Studio (ganpatpurimnagar-hub/Jarvis-pro, team-studio/)',
    memoryEnabled: false,
    memorySummary: '',
    toolPermissions: ['project_search', 'file_reading', 'code_review'],
    canCollaborate: true,
    avatarColor: '#10F5A0',
    createdAt: '',
    updatedAt: '',
  };

  const controller = new AbortController();
  activeWorkspaceRuns.set(runId, controller);
  const startedAt = Date.now();

  try {
    const fullUserMessage = [
      `Assigned Role: ${role}`,
      prompt,
      previousResult
        ? `\nPrevious AI Output Provided for Your Review/Continuation:\n${previousResult.slice(0, 14000)}`
        : '',
      safeAttachedContext ? `\nAuthorized Attached Files:\n${safeAttachedContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const result = await generateAssistantTurn({
      assistant: { ...effectiveAssistant, role },
      systemInstruction: buildAssistantSystemPrompt(effectiveAssistant),
      history: [],
      userMessage: fullUserMessage,
      abortSignal: controller.signal,
    });

    res.json({
      runId,
      status: 'completed',
      output: result.text,
      modelUsed: result.modelUsed,
      providerUsed: result.providerUsed,
      sources: result.sources,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    const cancelled = controller.signal.aborted;
    res.status(cancelled ? 499 : 500).json({
      runId,
      status: cancelled ? 'cancelled' : 'failed',
      error: cancelled ? 'Cancelled by user.' : formatProviderError(provider.name, err),
      durationMs: Date.now() - startedAt,
    });
  } finally {
    activeWorkspaceRuns.delete(runId);
  }
});

// ========================
// Project Files & Pending Patches
// ========================
app.get('/api/files', (_req: Request, res: Response) => {
  res.json({ files: listProjectFiles(), patches: listPendingPatches() });
});

app.post('/api/files', (req: Request, res: Response) => {
  const items = Array.isArray(req.body?.files) ? req.body.files : [req.body];
  const now = new Date().toISOString();
  let skippedSensitive = 0;
  let insertedCount = 0;

  const insert = db.transaction(() => {
    for (const item of items) {
      const filePath = sanitizeSafeRepoPath(String(item?.path || item?.name || ''));
      if (!filePath) {
        skippedSensitive++;
        continue;
      }
      if (isSensitiveFilePath(filePath)) {
        skippedSensitive++;
        continue;
      }
      const content = String(item?.content || '');
      const name = filePath.split('/').pop() || filePath;
      const ext = name.split('.').pop()?.toLowerCase() || 'text';
      const langMap: Record<string, string> = {
        kt: 'kotlin',
        kts: 'kotlin',
        java: 'java',
        xml: 'xml',
        gradle: 'groovy',
        json: 'json',
        md: 'markdown',
        ts: 'typescript',
        tsx: 'typescript',
        js: 'javascript',
      };

      db.prepare(`
        INSERT INTO project_files (id, path, name, content, language, size, source, github_sha, branch, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
        ON CONFLICT(path) DO UPDATE SET
          content = excluded.content,
          language = excluded.language,
          size = excluded.size,
          source = excluded.source,
          updated_at = excluded.updated_at
      `).run(
        crypto.randomUUID(),
        filePath,
        name,
        content,
        langMap[ext] || ext || 'text',
        Buffer.byteLength(content, 'utf8'),
        String(item?.source || 'upload'),
        now
      );
      insertedCount++;
    }
  });

  insert();
  if (insertedCount === 0 && skippedSensitive > 0) {
    res.status(400).json({
      error: 'Unsafe, sensitive, or traversal file paths are rejected.',
      skippedSensitive,
    });
    return;
  }
  res.status(201).json({ files: listProjectFiles(), patches: listPendingPatches(), skippedSensitive });
});

app.delete('/api/files/:id', (req: Request, res: Response) => {
  db.prepare('DELETE FROM project_files WHERE id = ?').run(String(req.params.id));
  res.json({ files: listProjectFiles(), patches: listPendingPatches() });
});

app.post('/api/files/android-audit', (_req: Request, res: Response) => {
  try {
    const report = runAndroidApkAuditReport();
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'Android audit failed') });
  }
});

app.get('/api/files/export', (_req: Request, res: Response) => {
  const safeFiles = listProjectFiles().filter((f) => !isSensitiveFilePath(f.path));
  res.json({
    exportedAt: new Date().toISOString(),
    project: 'JARVIS AI Ultra Pro Max',
    fileCount: safeFiles.length,
    files: safeFiles.map((f) => ({
      path: f.path,
      language: f.language,
      source: f.source,
      content: redactSecrets(f.content),
    })),
  });
});

app.post('/api/files/propose-patch', (req: Request, res: Response) => {
  const filePath = sanitizeSafeRepoPath(String(req.body?.filePath || ''));
  const proposedContent = redactSecrets(String(req.body?.proposedContent || ''));
  const summary = redactSecrets(String(req.body?.summary || 'Manual editor patch')).trim();
  if (!filePath || !proposedContent) {
    res.status(400).json({ error: 'Valid safe filePath and proposedContent are required.' });
    return;
  }
  if (isSensitiveFilePath(filePath)) {
    res.status(403).json({ error: 'Modifying sensitive secret or keystore files is blocked.' });
    return;
  }
  const existing = listProjectFiles().find((f) => f.path === filePath);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO pending_patches (id, file_path, original_content, proposed_content, summary, assistant_id, assistant_name, provider_used, task_id, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'manual-editor', 'Jishant (Workbench Editor)', 'local', NULL, 'pending', ?)
  `).run(id, filePath, existing ? existing.content : '', proposedContent, summary, now);

  recordAuditEntry({
    actor: 'Workbench Editor',
    provider: 'local',
    action: 'propose_patch',
    target: filePath,
    status: 'proposed',
    details: summary,
    commitSha: null,
  });

  res.status(201).json({ files: listProjectFiles(), patches: listPendingPatches() });
});

app.post('/api/patches/:id/approve', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const patch = listPendingPatches().find((p) => p.id === id);
  if (!patch) {
    res.status(404).json({ error: 'Patch not found.' });
    return;
  }
  const now = new Date().toISOString();
  const name = patch.filePath.split('/').pop() || patch.filePath;
  const ext = name.split('.').pop()?.toLowerCase() || 'text';

  const applyTx = db.transaction(() => {
    db.prepare(`
      INSERT INTO project_files (id, path, name, content, language, size, source, github_sha, branch, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'ai_created', NULL, NULL, ?)
      ON CONFLICT(path) DO UPDATE SET
        content = excluded.content,
        size = excluded.size,
        source = 'ai_created',
        updated_at = excluded.updated_at
    `).run(
      crypto.randomUUID(),
      patch.filePath,
      name,
      patch.proposedContent,
      ext,
      Buffer.byteLength(patch.proposedContent, 'utf8'),
      now
    );

    db.prepare("UPDATE pending_patches SET status = 'approved', approved_at = ? WHERE id = ?").run(now, id);
  });

  applyTx();
  recordAuditEntry({
    actor: patch.assistantName || 'Studio User',
    provider: patch.providerUsed || '',
    action: 'approve_patch',
    target: patch.filePath,
    status: 'approved',
    details: patch.summary,
    commitSha: null,
  });

  res.json({ files: listProjectFiles(), patches: listPendingPatches() });
});

app.post('/api/patches/:id/reject', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const patch = listPendingPatches().find((p) => p.id === id);
  db.prepare("UPDATE pending_patches SET status = 'rejected' WHERE id = ?").run(id);
  if (patch) {
    recordAuditEntry({
      actor: patch.assistantName || 'Studio User',
      provider: patch.providerUsed || '',
      action: 'reject_patch',
      target: patch.filePath,
      status: 'rejected',
      details: patch.summary,
      commitSha: null,
    });
  }
  res.json({ files: listProjectFiles(), patches: listPendingPatches() });
});

// ========================
// Memory Management
// ========================
app.get('/api/memory', (req: Request, res: Response) => {
  const scope = req.query.scope ? (String(req.query.scope) as MemoryScope) : undefined;
  const scopeId = req.query.scopeId ? String(req.query.scopeId) : undefined;
  res.json({ entries: listMemoryEntries(scope, scopeId) });
});

app.post('/api/memory', (req: Request, res: Response) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  const content = String(b.content || '').trim();
  if (!title || !content) {
    res.status(400).json({ error: 'Title and content are required.' });
    return;
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  db.prepare(`
    INSERT INTO memory_entries (id, scope, scope_id, category, title, content, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    (b.scope || 'project') as MemoryScope,
    String(b.scopeId || 'global'),
    (b.category || 'fact') as MemoryCategory,
    title,
    content,
    now,
    now
  );
  res.status(201).json({ entries: listMemoryEntries() });
});

app.put('/api/memory/:id', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const b = req.body || {};
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE memory_entries
    SET category = ?, title = ?, content = ?, updated_at = ?
    WHERE id = ?
  `).run(String(b.category || 'fact'), String(b.title || ''), String(b.content || ''), now, id);
  res.json({ entries: listMemoryEntries() });
});

app.delete('/api/memory/:id', (req: Request, res: Response) => {
  db.prepare('DELETE FROM memory_entries WHERE id = ?').run(String(req.params.id));
  res.json({ entries: listMemoryEntries() });
});

app.get('/api/memory/export', (_req: Request, res: Response) => {
  const entries = listMemoryEntries();
  res.json({
    exportedAt: new Date().toISOString(),
    project: 'JARVIS AI Ultra Pro Max',
    entries,
  });
});

// GitHub integration routes
registerGitHubRoutes(app);

// ========================
// JARVIS AI Support Team Coding Agent
// ========================
app.get('/api/support-team/tasks', (_req: Request, res: Response) => {
  res.json({ tasks: listSupportTasks(), patches: listPendingPatches() });
});

app.post('/api/support-team/tasks', aiLimiter, async (req: Request, res: Response) => {
  try {
    const task = await startSupportCodingTask({
      instruction: String(req.body?.instruction || ''),
      providerId: req.body?.providerId ? String(req.body.providerId) : undefined,
      repo: req.body?.repo ? String(req.body.repo) : undefined,
      baseBranch: req.body?.baseBranch ? String(req.body.baseBranch) : undefined,
      featureBranch: req.body?.featureBranch ? String(req.body.featureBranch) : undefined,
    });
    res.status(201).json({ task, tasks: listSupportTasks() });
  } catch (err) {
    res.status(400).json({ error: redactSecrets(err instanceof Error ? err.message : 'Unable to start support task') });
  }
});

app.post('/api/support-team/tasks/:id/clarify', aiLimiter, async (req: Request, res: Response) => {
  const existing = getSupportTaskById(String(req.params.id));
  if (!existing) {
    res.status(404).json({ error: 'Support task not found.' });
    return;
  }
  try {
    const task = await startSupportCodingTask({
      instruction: existing.instruction,
      providerId: existing.providerId,
      repo: existing.repo,
      baseBranch: existing.baseBranch,
      featureBranch: existing.featureBranch,
      clarificationAnswer: String(req.body?.answer || ''),
      existingTaskId: existing.id,
    });
    res.json({ task, tasks: listSupportTasks() });
  } catch (err) {
    res.status(400).json({ error: redactSecrets(err instanceof Error ? err.message : 'Re-planning failed') });
  }
});

app.post('/api/support-team/tasks/:id/approve-plan', aiLimiter, async (req: Request, res: Response) => {
  try {
    const task = await approvePlanAndGenerateEdits(
      String(req.params.id),
      Boolean(req.body?.explicitSecurityApproved)
    );
    res.json({ task, tasks: listSupportTasks(), patches: listPendingPatches() });
  } catch (err) {
    res.status(400).json({ error: redactSecrets(err instanceof Error ? err.message : 'Failed to generate edits') });
  }
});

app.post('/api/support-team/tasks/:id/commit', aiLimiter, async (req: Request, res: Response) => {
  try {
    const task = await commitSupportTaskToGitHub({
      taskId: String(req.params.id),
      explicitApproveCommit: Boolean(req.body?.explicitApproveCommit),
      commitMessage: req.body?.commitMessage ? String(req.body.commitMessage) : undefined,
      createPr: Boolean(req.body?.createPr),
    });
    res.json({ task, tasks: listSupportTasks(), patches: listPendingPatches() });
  } catch (err) {
    res.status(400).json({ error: redactSecrets(err instanceof Error ? err.message : 'Commit failed') });
  }
});

app.delete('/api/support-team/tasks/:id', (req: Request, res: Response) => {
  deleteSupportTask(String(req.params.id));
  res.json({ tasks: listSupportTasks() });
});

app.get('/api/download/android-app.zip', zipLimiter, (_req: Request, res: Response) => {
  try {
    const rootDir = process.cwd();
    const { buffer } = buildZipArchiveBuffer(rootDir, [
      'android-app',
      '.github/workflows/android-apk.yml',
      'docs/ANDROID_ARCHITECTURE_AND_AUDIT.md',
    ]);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="nexora-native-android-app.zip"');
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'ZIP build failed') });
  }
});

app.get('/api/download/project.zip', zipLimiter, (_req: Request, res: Response) => {
  try {
    const rootDir = process.cwd();
    const { buffer } = buildZipArchiveBuffer(rootDir, [
      'android-app',
      '.github',
      'docs',
      'src',
      'server',
      'server.ts',
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'index.html',
      'metadata.json',
      '.env.example',
      'Dockerfile',
      '.dockerignore',
      'README.md',
    ]);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="nexora-ai-studio-full.zip"');
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : 'ZIP build failed') });
  }
});

app.use('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
  if (err && typeof err === 'object' && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({ error: 'Invalid JSON request payload.' });
    return;
  }
  next(err);
});

// ========================
// Vite / Static Frontend Serving
// ========================
export async function startServer() {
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

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`JARVIS AI Team Studio running on http://0.0.0.0:${PORT}`);
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down cleanly...`);
    server.close(() => {
      try {
        db.close();
      } catch {
        // ignore already closed
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 8000).unref();
  };

  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
  return server;
}

if (process.env.NEXORA_SKIP_LISTEN !== '1') {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
