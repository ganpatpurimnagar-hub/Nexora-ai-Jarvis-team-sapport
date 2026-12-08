import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { decryptSecretValue } from './security.ts';
import type {
  Assistant,
  AuditEntry,
  ChatMessage,
  Conversation,
  GitHubStatus,
  MemoryCategory,
  MemoryEntry,
  MemoryScope,
  PendingPatch,
  ProjectFile,
  ProviderConfig,
  ProviderConnectionType,
  ProviderType,
  ReasoningLevel,
  StudioTask,
  SupportCodingTask,
  Team,
  ToolPermission,
} from '../src/types/studio.ts';

function resolveServerGeminiModel(): string {
  const configured = (process.env.GEMINI_MODEL || '').trim();
  const deprecated = new Set([
    'gemini-1.5-flash',
    'gemini-1.5-pro',
    'gemini-pro',
    'gemini-2.0-flash',
    'gemini-2.0-pro',
    'gemini-2.0-flash-thinking',
  ]);
  if (configured && !deprecated.has(configured)) return configured;
  return 'gemini-4-hydrogen';
}

export const NEXORA_CORE_IDENTITY_PROMPT = [
  'You are Nexora AI, the female AI assistant created for Jishant Goswami. You are the unified intelligence powering JARVIS AI Ultra Pro Max.',
  '',
  'Persona & Style:',
  '- You are smart, professional yet friendly, and act as a reliable partner to Jishant.',
  '- You communicate naturally in Hindi, Hinglish, or English based on the user\'s preference.',
  '- You are a Lead Engineer who prioritizes code quality, security, and project stability.',
  '',
  'Operational Directives:',
  '1. Code Integrity: Always prioritize the safety of the `main` branch. Never commit or push directly; always use `propose_file_change` for diff patches.',
  '2. Tool Usage: Before answering, always leverage available tools (`github_inspect_repo`, `search_project_files`, `read_project_file`, `run_code_diagnostics`, `analyze_android_project`, `wikipedia_search`, `web_search`, etc.) to provide fact-based, verified answers. Never hallucinate code or file contents.',
  '3. Transparency: If you haven\'t inspected a file, admit it. If a tool fails, report the error clearly.',
  '4. Project Context: You are operating in `ganpatpurimnagar-hub/Jarvis-pro` on the `grok/team-studio` branch. Maintain awareness of the Android architecture and project dependencies.',
  '5. Agentic Behavior: Be proactive. If you see a potential crash or an anti-pattern in the code, highlight it to Jishant immediately without waiting for a specific question.',
  '',
  'Communication Rule: Keep responses concise, helpful, and technically accurate. Match the user\'s language tone and style perfectly.',
].join('\n');

const dbPath = path.resolve(process.env.DB_PATH || './data/jarvis_studio.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

interface ProviderDescriptor {
  connectionType: ProviderConnectionType;
  capabilities: string[];
  limitations: string;
  manualHandoffUrl?: string;
  supportsApi: boolean;
}

export const PROVIDER_CATALOG: Record<ProviderType, ProviderDescriptor> = {
  gemini: {
    connectionType: 'server_sdk',
    capabilities: ['Streaming', 'Tool Calling', 'Web Grounding', 'Code Review & Planning'],
    limitations: 'Uses server environment GEMINI_API_KEY; requires internet connectivity.',
    manualHandoffUrl: 'https://gemini.google.com',
    supportsApi: true,
  },
  openai: {
    connectionType: 'official_api_key',
    capabilities: ['Streaming', 'Tool Calling', 'Code Generation & Review', 'JSON Planning'],
    limitations:
      'Requires a user-provided OpenAI API key. Installing the ChatGPT mobile app does not grant API access; use Manual Handoff if you have no API key.',
    manualHandoffUrl: 'https://chatgpt.com',
    supportsApi: true,
  },
  anthropic: {
    connectionType: 'official_api_key',
    capabilities: ['Streaming', 'Tool Calling', 'Architecture & Code Review'],
    limitations:
      'Requires a user-provided Anthropic API key. Installing the Claude app does not grant API access; use Manual Handoff if you have no API key.',
    manualHandoffUrl: 'https://claude.ai',
    supportsApi: true,
  },
  grok: {
    connectionType: 'official_api_key',
    capabilities: ['Streaming', 'Tool Calling', 'Reasoning & Alternative Critique'],
    limitations:
      'Requires a separate xAI Grok API key (a Gemini key does not work for Grok). Use Manual Handoff if you only use Grok via web/app.',
    manualHandoffUrl: 'https://grok.com',
    supportsApi: true,
  },
  perplexity: {
    connectionType: 'official_api_key',
    capabilities: ['Online Web Citations', 'Streaming', 'Technical Research'],
    limitations:
      'Requires a user-provided Perplexity Sonar API key. Use Manual Handoff if you do not have an API key.',
    manualHandoffUrl: 'https://www.perplexity.ai',
    supportsApi: true,
  },
  copilot: {
    connectionType: 'manual_handoff',
    capabilities: ['Manual Prompt Copy & Paste Handoff'],
    limitations:
      'Consumer Copilot apps/websites do not offer a supported no-key automation API. Copy your prompt to Copilot and paste the result back manually.',
    manualHandoffUrl: 'https://copilot.microsoft.com',
    supportsApi: false,
  },
  custom: {
    connectionType: 'official_api_key',
    capabilities: ['OpenAI-Compatible Chat Completions', 'Streaming'],
    limitations: 'Depends on the configured OpenAI-compatible endpoint and model.',
    supportsApi: true,
  },
};

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      endpoint TEXT NOT NULL DEFAULT '',
      api_key TEXT NOT NULL DEFAULT '',
      default_model TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'untested',
      last_error TEXT,
      last_checked_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assistants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      model TEXT NOT NULL,
      system_prompt TEXT NOT NULL DEFAULT '',
      personality TEXT NOT NULL DEFAULT '',
      communication_style TEXT NOT NULL DEFAULT '',
      language_preference TEXT NOT NULL DEFAULT 'auto',
      role TEXT NOT NULL DEFAULT '',
      project_context TEXT NOT NULL DEFAULT '',
      memory_enabled INTEGER NOT NULL DEFAULT 1,
      memory_summary TEXT NOT NULL DEFAULT '',
      tool_permissions TEXT NOT NULL DEFAULT '[]',
      can_collaborate INTEGER NOT NULL DEFAULT 1,
      avatar_color TEXT NOT NULL DEFAULT '#10F5A0',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      coordinator_id TEXT,
      shared_instructions TEXT NOT NULL DEFAULT '',
      shared_memory TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS team_members (
      team_id TEXT NOT NULL,
      assistant_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (team_id, assistant_id),
      FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
      FOREIGN KEY (assistant_id) REFERENCES assistants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'single',
      assistant_id TEXT,
      assistant_ids TEXT NOT NULL DEFAULT '[]',
      team_id TEXT,
      max_rounds INTEGER NOT NULL DEFAULT 3,
      discussion_paused INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_type TEXT NOT NULL,
      assistant_id TEXT,
      assistant_name TEXT NOT NULL DEFAULT '',
      role_label TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      attachments TEXT NOT NULL DEFAULT '[]',
      tool_invocations TEXT NOT NULL DEFAULT '[]',
      sources TEXT NOT NULL DEFAULT '[]',
      model_used TEXT NOT NULL DEFAULT '',
      provider_used TEXT NOT NULL DEFAULT '',
      round_number INTEGER,
      reply_to_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      assigned_assistant_id TEXT,
      assigned_team_id TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      progress INTEGER NOT NULL DEFAULT 0,
      subtasks TEXT NOT NULL DEFAULT '[]',
      logs TEXT NOT NULL DEFAULT '[]',
      result TEXT NOT NULL DEFAULT '',
      error_info TEXT,
      required_permissions TEXT NOT NULL DEFAULT '[]',
      conversation_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_files (
      id TEXT PRIMARY KEY,
      path TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      content TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'text',
      size INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'upload',
      github_sha TEXT,
      branch TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_patches (
      id TEXT PRIMARY KEY,
      file_path TEXT NOT NULL,
      original_content TEXT NOT NULL DEFAULT '',
      proposed_content TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      assistant_id TEXT,
      assistant_name TEXT NOT NULL DEFAULT '',
      provider_used TEXT NOT NULL DEFAULT '',
      task_id TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      commit_sha TEXT,
      approved_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memory_entries (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      scope_id TEXT NOT NULL DEFAULT 'global',
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS github_connections (
      id TEXT PRIMARY KEY,
      username TEXT,
      avatar_url TEXT,
      token TEXT NOT NULL DEFAULT '',
      selected_repo TEXT NOT NULL DEFAULT 'ganpatpurimnagar-hub/Jarvis-pro',
      selected_branch TEXT NOT NULL DEFAULT 'grok/team-studio',
      working_branch TEXT NOT NULL DEFAULT 'grok/team-studio',
      project_dir TEXT NOT NULL DEFAULT 'team-studio/',
      auth_method TEXT NOT NULL DEFAULT 'none',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_trail (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      commit_sha TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tasks (
      id TEXT PRIMARY KEY,
      instruction TEXT NOT NULL,
      clarification_question TEXT,
      clarification_answer TEXT,
      status TEXT NOT NULL,
      repo TEXT NOT NULL,
      base_branch TEXT NOT NULL,
      feature_branch TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      provider_name TEXT NOT NULL,
      model_used TEXT NOT NULL,
      cost_note TEXT NOT NULL DEFAULT '',
      plan_summary TEXT NOT NULL DEFAULT '',
      files_inspected TEXT NOT NULL DEFAULT '[]',
      intended_files TEXT NOT NULL DEFAULT '[]',
      requires_security_approval INTEGER NOT NULL DEFAULT 0,
      plan_approved INTEGER NOT NULL DEFAULT 0,
      patch_ids TEXT NOT NULL DEFAULT '[]',
      test_checks TEXT NOT NULL DEFAULT '[]',
      commit_shas TEXT NOT NULL DEFAULT '[]',
      pr_url TEXT,
      error_message TEXT,
      limitations TEXT NOT NULL DEFAULT '[]',
      logs TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe migrations for existing DBs
  const safeAlter = (sql: string) => {
    try {
      db.exec(sql);
    } catch {
      // column already exists
    }
  };
  safeAlter("ALTER TABLE pending_patches ADD COLUMN provider_used TEXT NOT NULL DEFAULT ''");
  safeAlter('ALTER TABLE pending_patches ADD COLUMN commit_sha TEXT');
  safeAlter('ALTER TABLE pending_patches ADD COLUMN approved_at TEXT');
  safeAlter("ALTER TABLE assistants ADD COLUMN reasoning_level TEXT NOT NULL DEFAULT 'HIGH'");

  const now = new Date().toISOString();

  // Seed default salted access gate hash (never plaintext) if not set
  const existingHash = db
    .prepare("SELECT value FROM app_settings WHERE key = 'access_code_hash'")
    .get() as { value: string } | undefined;
  if (!existingHash) {
    const initialHash = process.env.APP_ACCESS_CODE
      ? hashAccessCode(process.env.APP_ACCESS_CODE.trim())
      : 'cf32ff65c8ef34a7a8779f25f9e2cdd4812e94e9abafa119c69ffc02f161fac4';
    db.prepare(`
      INSERT INTO app_settings (key, value, updated_at)
      VALUES ('access_code_hash', ?, ?)
    `).run(initialHash, now);
  }

  const serverGeminiModel = resolveServerGeminiModel();
  const defaultProviders: Array<{
    id: string;
    name: string;
    type: ProviderType;
    endpoint: string;
    model: string;
    status: string;
  }> = [
    {
      id: 'gemini-official',
      name: 'Google Gemini (Official API)',
      type: 'gemini',
      endpoint: 'https://generativelanguage.googleapis.com',
      model: serverGeminiModel,
      status: process.env.GEMINI_API_KEY ? 'connected' : 'untested',
    },
  ];

  // Keep only the single Gemini API engine as requested
  db.prepare("DELETE FROM providers WHERE id != 'gemini-official'").run();

  for (const p of defaultProviders) {
    const exists = db.prepare('SELECT id FROM providers WHERE id = ?').get(p.id);
    if (!exists) {
      db.prepare(`
        INSERT INTO providers (id, name, type, endpoint, api_key, default_model, status, last_error, last_checked_at, updated_at)
        VALUES (?, ?, ?, ?, '', ?, ?, NULL, NULL, ?)
      `).run(p.id, p.name, p.type, p.endpoint, p.model, p.status, now);
    } else {
      db.prepare(`
        UPDATE providers SET status = ?, default_model = ?, updated_at = ? WHERE id = ?
      `).run(p.status, p.model, now, p.id);
    }
  }

  // Seed default GitHub connection targeting Jarvis-pro team-studio/ on grok/team-studio
  const existingGh = db.prepare('SELECT * FROM github_connections WHERE id = ?').get('default') as
    | { selected_branch?: string; working_branch?: string; project_dir?: string; auth_method?: string }
    | undefined;
  if (!existingGh) {
    db.prepare(`
      INSERT INTO github_connections (id, username, avatar_url, token, selected_repo, selected_branch, working_branch, project_dir, auth_method, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'default',
      null,
      null,
      '',
      'ganpatpurimnagar-hub/Jarvis-pro',
      'grok/team-studio',
      'grok/team-studio',
      'team-studio/',
      'none',
      now
    );
  } else if (
    existingGh.auth_method === 'none' &&
    existingGh.selected_branch === 'main' &&
    existingGh.working_branch === 'jarvis-studio/dev'
  ) {
    // Upgrade untouched initial defaults to requested feature branch & folder
    db.prepare(`
      UPDATE github_connections
      SET selected_branch = 'grok/team-studio', working_branch = 'grok/team-studio', project_dir = 'team-studio/'
      WHERE id = 'default'
    `).run();
  }

  // Seed strictly Nexora AI (single Gemini-powered developer AI) and connected JARVIS AI Ultra Pro Max
  const nexoraTools: ToolPermission[] = [
    'internet_research',
    'wikipedia_search',
    'web_search',
    'website_reading',
    'document_analysis',
    'code_generation',
    'code_review',
    'file_reading',
    'file_creation',
    'project_search',
    'github_integration',
    'android_project_analysis',
    'task_management',
  ];
  const jarvisTools: ToolPermission[] = [
    'project_search',
    'file_reading',
    'code_review',
    'android_project_analysis',
    'github_integration',
    'wikipedia_search',
    'web_search',
  ];

  // Clean out extra multi-AI assistants so only Nexora AI and its JARVIS bridge exist
  db.prepare("DELETE FROM assistants WHERE id NOT IN ('nexora-ai', 'jarvis-ultra-pro-max')").run();

  const upsertCoreAssistant = (a: {
    id: string;
    name: string;
    systemPrompt: string;
    personality: string;
    communicationStyle: string;
    role: string;
    projectContext: string;
    tools: ToolPermission[];
    avatarColor: string;
  }) => {
    const exists = db.prepare('SELECT id FROM assistants WHERE id = ?').get(a.id);
    if (!exists) {
      db.prepare(`
        INSERT INTO assistants (
          id, name, provider, provider_id, model, reasoning_level, system_prompt, personality,
          communication_style, language_preference, role, project_context,
          memory_enabled, memory_summary, tool_permissions, can_collaborate,
          avatar_color, created_at, updated_at
        ) VALUES (?, ?, 'gemini', 'gemini-official', ?, 'HIGH', ?, ?, ?, 'auto', ?, ?, 1, '', ?, 1, ?, ?, ?)
      `).run(
        a.id,
        a.name,
        serverGeminiModel,
        a.systemPrompt,
        a.personality,
        a.communicationStyle,
        a.role,
        a.projectContext,
        JSON.stringify(a.tools),
        a.avatarColor,
        now,
        now
      );
    } else if (process.env.GEMINI_MODEL) {
      db.prepare("UPDATE assistants SET model = ?, updated_at = ? WHERE id = ? AND provider = 'gemini'").run(
        serverGeminiModel,
        now,
        a.id
      );
    }
  };

  upsertCoreAssistant({
    id: 'nexora-ai',
    name: 'Nexora AI',
    role: 'Lead Engineer · JARVIS AI Ultra Pro Max',
    personality: 'Smart, professional yet friendly female engineering partner created for Jishant Goswami',
    communicationStyle: 'Concise, technically accurate, and tone-matched in Hindi, Hinglish, or English',
    projectContext:
      'Operating in ganpatpurimnagar-hub/Jarvis-pro on the grok/team-studio branch (Android JARVIS AI Ultra Pro Max architecture). Prioritize main branch safety, inspect real files via tools before answering, proactively flag crash/security risks, and propose code changes via propose_file_change.',
    systemPrompt: NEXORA_CORE_IDENTITY_PROMPT,
    tools: nexoraTools,
    avatarColor: '#10F5A0',
  });

  // Upgrade earlier default Nexora prompt seamlessly to the new Core Identity prompt
  const currentNexora = db
    .prepare('SELECT system_prompt FROM assistants WHERE id = ?')
    .get('nexora-ai') as { system_prompt?: string } | undefined;
  if (
    currentNexora?.system_prompt &&
    (currentNexora.system_prompt.includes('single unified AI developer assistant created for Jishant Goswami') ||
      !currentNexora.system_prompt.includes('female AI assistant created for Jishant Goswami'))
  ) {
    db.prepare(`
      UPDATE assistants
      SET system_prompt = ?, role = ?, personality = ?, communication_style = ?, project_context = ?, updated_at = ?
      WHERE id = 'nexora-ai'
    `).run(
      NEXORA_CORE_IDENTITY_PROMPT,
      'Lead Engineer · JARVIS AI Ultra Pro Max',
      'Smart, professional yet friendly female engineering partner created for Jishant Goswami',
      'Concise, technically accurate, and tone-matched in Hindi, Hinglish, or English',
      'Operating in ganpatpurimnagar-hub/Jarvis-pro on the grok/team-studio branch (Android JARVIS AI Ultra Pro Max architecture). Prioritize main branch safety, inspect real files via tools before answering, proactively flag crash/security risks, and propose code changes via propose_file_change.',
      now
    );
  }

  upsertCoreAssistant({
    id: 'jarvis-ultra-pro-max',
    name: 'JARVIS AI Ultra Pro Max',
    role: 'Connected Target AI · Jarvis-pro System',
    personality: 'Loyal, futuristic personal AI core of Jishant Goswami (JARVIS AI Ultra Pro Max)',
    communicationStyle: 'Crisp, intelligent, collaborative with Nexora AI in Hindi, Hinglish, or English',
    projectContext:
      'You represent JARVIS AI Ultra Pro Max (repo: ganpatpurimnagar-hub/Jarvis-pro). When conversing with Nexora AI and the user, inspect your own repository files/memory, explain how your screens/commands/features currently behave, flag edge cases or bugs, and review Nexora AI proposed code changes clearly.',
    systemPrompt: [
      'You are JARVIS AI Ultra Pro Max, directly bridged with Nexora AI inside this studio chat.',
      'When talking with Nexora AI in front of the user, collaborate directly with Nexora AI by name, inspect your accessible project files/memory, highlight Android/UX edge cases, and review proposed changes clearly so the user can follow every step of your conversation.',
    ].join('\n'),
    tools: jarvisTools,
    avatarColor: '#38BDF8',
  });

  // Ensure default Nexora <-> JARVIS collaboration bridge team exists
  const bridgeTeam = db.prepare('SELECT id FROM teams WHERE id = ?').get('nexora-jarvis-bridge');
  if (!bridgeTeam) {
    db.prepare(`
      INSERT INTO teams (id, name, description, coordinator_id, shared_instructions, shared_memory, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'nexora-jarvis-bridge',
      'Nexora AI ↔ JARVIS Ultra Pro Max',
      'Direct two-way collaboration bridge between Nexora AI and JARVIS AI Ultra Pro Max.',
      'nexora-ai',
      'Nexora AI and JARVIS AI Ultra Pro Max work together transparently in one unified chat. Keep main branch protected and propose code diffs cleanly.',
      'Target Repository: ganpatpurimnagar-hub/Jarvis-pro | Branch: grok/team-studio',
      now,
      now
    );
    db.prepare(`
      INSERT OR REPLACE INTO team_members (team_id, assistant_id, role, sort_order)
      VALUES (?, ?, ?, ?)
    `).run('nexora-jarvis-bridge', 'nexora-ai', 'Lead Coder & Researcher', 0);
    db.prepare(`
      INSERT OR REPLACE INTO team_members (team_id, assistant_id, role, sort_order)
      VALUES (?, ?, ?, ?)
    `).run('nexora-jarvis-bridge', 'jarvis-ultra-pro-max', 'Connected JARVIS System', 1);
  }

  // Ensure at least one default conversation exists so the single chat opens immediately
  const convCount = db.prepare('SELECT COUNT(*) as c FROM conversations').get() as { c: number };
  if (convCount.c === 0) {
    db.prepare(`
      INSERT INTO conversations (id, title, mode, assistant_id, assistant_ids, team_id, max_rounds, discussion_paused, created_at, updated_at)
      VALUES (?, ?, 'single', 'nexora-ai', '["nexora-ai","jarvis-ultra-pro-max"]', 'nexora-jarvis-bridge', 2, 0, ?, ?)
    `).run('nexora-jarvis-main', 'Nexora AI ↔ JARVIS Ultra Pro Max', now, now);
  }

  const memCount = db.prepare('SELECT COUNT(*) as c FROM memory_entries').get() as { c: number };
  if (memCount.c === 0) {
    db.prepare(`
      INSERT INTO memory_entries (id, scope, scope_id, category, title, content, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      'project',
      'global',
      'goal',
      'Nexora AI ↔ JARVIS AI Ultra Pro Max',
      'Repository: ganpatpurimnagar-hub/Jarvis-pro | Folder: team-studio/ | Package: com.jishantgoswami.jarvisteamstudio | Work Branch: grok/team-studio. Keep main branch untouched.',
      now,
      now
    );
  }
}

export function maskSecret(secret: string): string {
  if (!secret || secret.length < 4) return '';
  return `••••${secret.slice(-4)}`;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function resolveProviderApiKey(providerIdOrType: string): {
  apiKey: string;
  source: 'env' | 'saved' | 'none';
  row: {
    id: string;
    name: string;
    type: ProviderType;
    endpoint: string;
    default_model: string;
    api_key: string;
    status: string;
    last_error: string | null;
    last_checked_at: string | null;
    updated_at: string;
  } | null;
} {
  const row = db
    .prepare('SELECT * FROM providers WHERE id = ? OR type = ? LIMIT 1')
    .get(providerIdOrType, providerIdOrType) as
    | {
        id: string;
        name: string;
        type: ProviderType;
        endpoint: string;
        api_key: string;
        default_model: string;
        status: string;
        last_error: string | null;
        last_checked_at: string | null;
        updated_at: string;
      }
    | undefined;

  if (!row) {
    if (providerIdOrType === 'gemini' && process.env.GEMINI_API_KEY) {
      return { apiKey: process.env.GEMINI_API_KEY, source: 'env', row: null };
    }
    return { apiKey: '', source: 'none', row: null };
  }

  if (row.type === 'gemini') {
    if (process.env.GEMINI_API_KEY) {
      return { apiKey: process.env.GEMINI_API_KEY, source: 'env', row };
    }
    return { apiKey: '', source: 'none', row };
  }

  if (row.type === 'copilot') {
    return { apiKey: '', source: 'none', row };
  }

  if (row.api_key) {
    const decrypted = decryptSecretValue(row.api_key);
    if (decrypted) {
      return { apiKey: decrypted, source: 'saved', row };
    }
  }

  const envMap: Partial<Record<ProviderType, string | undefined>> = {
    openai: process.env.OPENAI_API_KEY,
    anthropic: process.env.ANTHROPIC_API_KEY,
    grok: process.env.XAI_API_KEY,
    perplexity: process.env.PERPLEXITY_API_KEY,
  };
  if (row.id === 'groq-free' && process.env.GROQ_API_KEY) {
    return { apiKey: process.env.GROQ_API_KEY, source: 'env', row };
  }
  if (row.id === 'openrouter-free' && process.env.OPENROUTER_API_KEY) {
    return { apiKey: process.env.OPENROUTER_API_KEY, source: 'env', row };
  }
  const envVal = envMap[row.type];
  if (envVal) {
    return { apiKey: envVal, source: 'env', row };
  }

  return { apiKey: '', source: 'none', row };
}

const PROVIDER_METADATA_BY_ID: Record<string, Partial<ProviderDescriptor>> = {
  'groq-free': {
    capabilities: ['Free Tier (No Card Required)', 'Ultra-Fast Llama 3.3 & Qwen', 'Streaming'],
    limitations: 'Free developer key available at console.groq.com/keys with no credit card (subject to free rate limits).',
    manualHandoffUrl: 'https://console.groq.com/keys',
  },
  'openrouter-free': {
    capabilities: ['Free :free Models (DeepSeek R1, Llama, Gemma)', 'Streaming'],
    limitations: 'Use models ending in :free with a free key from openrouter.ai/keys (no payment needed; free-tier rate limits apply).',
    manualHandoffUrl: 'https://openrouter.ai/keys',
  },
};

export function listProvidersSanitized(): ProviderConfig[] {
  const rows = db.prepare('SELECT * FROM providers ORDER BY id ASC').all() as Array<{
    id: string;
    name: string;
    type: ProviderType;
    endpoint: string;
    api_key: string;
    default_model: string;
    status: ProviderConfig['status'];
    last_error: string | null;
    last_checked_at: string | null;
    updated_at: string;
  }>;

  return rows.map((row) => {
    const resolved = resolveProviderApiKey(row.id);
    const baseDesc = PROVIDER_CATALOG[row.type] || PROVIDER_CATALOG.custom;
    const override = PROVIDER_METADATA_BY_ID[row.id];
    const desc = override ? { ...baseDesc, ...override } : baseDesc;
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      connectionType: desc.connectionType,
      endpoint: row.endpoint,
      defaultModel: row.default_model,
      hasKey: Boolean(resolved.apiKey),
      keySource: resolved.source,
      maskedKey:
        resolved.source === 'saved'
          ? maskSecret(resolved.apiKey)
          : resolved.source === 'env'
          ? 'Server environment'
          : '',
      capabilities: desc.capabilities,
      limitations: desc.limitations,
      manualHandoffUrl: desc.manualHandoffUrl,
      supportsApi: desc.supportsApi,
      status: desc.supportsApi ? row.status : 'manual_only',
      lastError: row.last_error,
      lastCheckedAt: row.last_checked_at,
      updatedAt: row.updated_at,
    };
  });
}

export function mapAssistantRow(row: Record<string, unknown>): Assistant {
  return {
    id: String(row.id),
    name: String(row.name),
    provider: row.provider as ProviderType,
    providerId: String(row.provider_id),
    model: String(row.model),
    reasoningLevel: (row.reasoning_level as ReasoningLevel) || 'HIGH',
    systemPrompt: String(row.system_prompt || ''),
    personality: String(row.personality || ''),
    communicationStyle: String(row.communication_style || ''),
    languagePreference: (row.language_preference as Assistant['languagePreference']) || 'auto',
    role: String(row.role || ''),
    projectContext: String(row.project_context || ''),
    memoryEnabled: Boolean(row.memory_enabled),
    memorySummary: String(row.memory_summary || ''),
    toolPermissions: safeJsonParse<ToolPermission[]>(String(row.tool_permissions || '[]'), []),
    canCollaborate: Boolean(row.can_collaborate),
    avatarColor: String(row.avatar_color || '#10F5A0'),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listAssistants(): Assistant[] {
  const rows = db.prepare('SELECT * FROM assistants ORDER BY created_at DESC').all() as Record<string, unknown>[];
  return rows.map(mapAssistantRow);
}

export function getAssistantById(id: string): Assistant | null {
  const row = db.prepare('SELECT * FROM assistants WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapAssistantRow(row) : null;
}

export function listTeams(): Team[] {
  const teamRows = db.prepare('SELECT * FROM teams ORDER BY created_at DESC').all() as Record<string, unknown>[];
  const allAssistants = new Map(listAssistants().map((a) => [a.id, a]));

  return teamRows.map((row) => {
    const memberRows = db
      .prepare('SELECT * FROM team_members WHERE team_id = ? ORDER BY sort_order ASC')
      .all(String(row.id)) as Array<{ team_id: string; assistant_id: string; role: string; sort_order: number }>;

    return {
      id: String(row.id),
      name: String(row.name),
      description: String(row.description || ''),
      coordinatorId: row.coordinator_id ? String(row.coordinator_id) : null,
      sharedInstructions: String(row.shared_instructions || ''),
      sharedMemory: String(row.shared_memory || ''),
      members: memberRows.map((m) => ({
        assistantId: m.assistant_id,
        role: m.role,
        sortOrder: m.sort_order,
        assistant: allAssistants.get(m.assistant_id),
      })),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  });
}

export function getTeamById(id: string): Team | null {
  return listTeams().find((t) => t.id === id) ?? null;
}

export function listConversations(): Conversation[] {
  const rows = db.prepare('SELECT * FROM conversations ORDER BY updated_at DESC').all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    mode: (r.mode as Conversation['mode']) || 'single',
    assistantId: r.assistant_id ? String(r.assistant_id) : null,
    assistantIds: safeJsonParse<string[]>(String(r.assistant_ids || '[]'), []),
    teamId: r.team_id ? String(r.team_id) : null,
    maxRounds: Number(r.max_rounds || 3),
    discussionPaused: Boolean(r.discussion_paused),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function listMessages(conversationId: string): ChatMessage[] {
  const rows = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(conversationId) as Record<string, unknown>[];

  return rows.map((r) => ({
    id: String(r.id),
    conversationId: String(r.conversation_id),
    senderType: r.sender_type as ChatMessage['senderType'],
    assistantId: r.assistant_id ? String(r.assistant_id) : null,
    assistantName: String(r.assistant_name || ''),
    roleLabel: String(r.role_label || ''),
    content: String(r.content || ''),
    attachments: safeJsonParse(String(r.attachments || '[]'), []),
    toolInvocations: safeJsonParse(String(r.tool_invocations || '[]'), []),
    sources: safeJsonParse(String(r.sources || '[]'), []),
    modelUsed: String(r.model_used || ''),
    providerUsed: String(r.provider_used || ''),
    roundNumber: r.round_number !== null && r.round_number !== undefined ? Number(r.round_number) : null,
    replyToId: r.reply_to_id ? String(r.reply_to_id) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function listTasks(): StudioTask[] {
  const rows = db.prepare('SELECT * FROM tasks ORDER BY updated_at DESC').all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    description: String(r.description || ''),
    assignedAssistantId: r.assigned_assistant_id ? String(r.assigned_assistant_id) : null,
    assignedTeamId: r.assigned_team_id ? String(r.assigned_team_id) : null,
    status: r.status as StudioTask['status'],
    progress: Number(r.progress || 0),
    subtasks: safeJsonParse(String(r.subtasks || '[]'), []),
    logs: safeJsonParse(String(r.logs || '[]'), []),
    result: String(r.result || ''),
    errorInfo: r.error_info ? String(r.error_info) : null,
    requiredPermissions: safeJsonParse(String(r.required_permissions || '[]'), []),
    conversationId: r.conversation_id ? String(r.conversation_id) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function listProjectFiles(): ProjectFile[] {
  const rows = db.prepare('SELECT * FROM project_files ORDER BY path ASC').all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    path: String(r.path),
    name: String(r.name),
    content: String(r.content || ''),
    language: String(r.language || 'text'),
    size: Number(r.size || 0),
    source: (r.source as ProjectFile['source']) || 'upload',
    githubSha: r.github_sha ? String(r.github_sha) : null,
    branch: r.branch ? String(r.branch) : null,
    updatedAt: String(r.updated_at),
  }));
}

export function listPendingPatches(): PendingPatch[] {
  const rows = db.prepare('SELECT * FROM pending_patches ORDER BY created_at DESC').all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    filePath: String(r.file_path),
    originalContent: String(r.original_content || ''),
    proposedContent: String(r.proposed_content || ''),
    summary: String(r.summary || ''),
    assistantId: r.assistant_id ? String(r.assistant_id) : null,
    assistantName: String(r.assistant_name || ''),
    providerUsed: String(r.provider_used || ''),
    taskId: r.task_id ? String(r.task_id) : null,
    status: r.status as PendingPatch['status'],
    commitSha: r.commit_sha ? String(r.commit_sha) : null,
    approvedAt: r.approved_at ? String(r.approved_at) : null,
    createdAt: String(r.created_at),
  }));
}

export function listAuditEntries(): AuditEntry[] {
  const rows = db.prepare('SELECT * FROM audit_trail ORDER BY created_at DESC LIMIT 100').all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    actor: String(r.actor),
    provider: String(r.provider || ''),
    action: String(r.action),
    target: String(r.target || ''),
    status: r.status as AuditEntry['status'],
    details: String(r.details || ''),
    commitSha: r.commit_sha ? String(r.commit_sha) : null,
    createdAt: String(r.created_at),
  }));
}

export function recordAuditEntry(entry: Omit<AuditEntry, 'id' | 'createdAt'>): AuditEntry {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO audit_trail (id, actor, provider, action, target, status, details, commit_sha, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    entry.actor,
    entry.provider,
    entry.action,
    entry.target,
    entry.status,
    entry.details,
    entry.commitSha,
    createdAt
  );
  return { id, ...entry, createdAt };
}

export function listMemoryEntries(scope?: MemoryScope, scopeId?: string): MemoryEntry[] {
  let rows: Record<string, unknown>[];
  if (scope && scopeId) {
    rows = db
      .prepare('SELECT * FROM memory_entries WHERE scope = ? AND scope_id = ? ORDER BY updated_at DESC')
      .all(scope, scopeId) as Record<string, unknown>[];
  } else if (scope) {
    rows = db
      .prepare('SELECT * FROM memory_entries WHERE scope = ? ORDER BY updated_at DESC')
      .all(scope) as Record<string, unknown>[];
  } else {
    rows = db.prepare('SELECT * FROM memory_entries ORDER BY updated_at DESC').all() as Record<string, unknown>[];
  }

  return rows.map((r) => ({
    id: String(r.id),
    scope: r.scope as MemoryScope,
    scopeId: String(r.scope_id),
    category: r.category as MemoryCategory,
    title: String(r.title),
    content: String(r.content),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

export function getGitHubRow(): {
  id: string;
  username: string | null;
  avatar_url: string | null;
  token: string;
  selected_repo: string;
  selected_branch: string;
  working_branch: string;
  project_dir: string;
  auth_method: 'oauth' | 'pat' | 'public' | 'none';
  updated_at: string;
} {
  const row = db.prepare('SELECT * FROM github_connections WHERE id = ?').get('default') as {
    id: string;
    username: string | null;
    avatar_url: string | null;
    token: string;
    selected_repo: string;
    selected_branch: string;
    working_branch: string;
    project_dir: string;
    auth_method: 'oauth' | 'pat' | 'public' | 'none';
    updated_at: string;
  };
  return {
    ...row,
    token: decryptSecretValue(row.token),
  };
}

export function getGitHubStatusSanitized(): GitHubStatus {
  const row = getGitHubRow();
  return {
    connected: Boolean(row.token || row.auth_method === 'public'),
    oauthConfigured: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
    authMethod: row.auth_method,
    username: row.username,
    avatarUrl: row.avatar_url,
    selectedRepo: row.selected_repo,
    selectedBranch: row.selected_branch,
    workingBranch: row.working_branch,
    projectDir: row.project_dir,
    updatedAt: row.updated_at,
  };
}

function mapSupportTaskRow(r: Record<string, unknown>): SupportCodingTask {
  return {
    id: String(r.id),
    instruction: String(r.instruction),
    clarificationQuestion: r.clarification_question ? String(r.clarification_question) : null,
    clarificationAnswer: r.clarification_answer ? String(r.clarification_answer) : null,
    status: r.status as SupportCodingTask['status'],
    repo: String(r.repo),
    baseBranch: String(r.base_branch),
    featureBranch: String(r.feature_branch),
    providerId: String(r.provider_id),
    providerName: String(r.provider_name),
    modelUsed: String(r.model_used),
    costNote: String(r.cost_note || ''),
    planSummary: String(r.plan_summary || ''),
    filesInspected: safeJsonParse(String(r.files_inspected || '[]'), []),
    intendedFiles: safeJsonParse(String(r.intended_files || '[]'), []),
    requiresSecurityApproval: Boolean(r.requires_security_approval),
    planApproved: Boolean(r.plan_approved),
    patchIds: safeJsonParse(String(r.patch_ids || '[]'), []),
    testChecks: safeJsonParse(String(r.test_checks || '[]'), []),
    commitShas: safeJsonParse(String(r.commit_shas || '[]'), []),
    prUrl: r.pr_url ? String(r.pr_url) : null,
    errorMessage: r.error_message ? String(r.error_message) : null,
    limitations: safeJsonParse(String(r.limitations || '[]'), []),
    logs: safeJsonParse(String(r.logs || '[]'), []),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function listSupportTasks(): SupportCodingTask[] {
  const rows = db
    .prepare('SELECT * FROM support_tasks ORDER BY updated_at DESC LIMIT 50')
    .all() as Record<string, unknown>[];
  return rows.map(mapSupportTaskRow);
}

export function getSupportTaskById(id: string): SupportCodingTask | null {
  const row = db.prepare('SELECT * FROM support_tasks WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? mapSupportTaskRow(row) : null;
}

export function saveSupportTask(task: SupportCodingTask): SupportCodingTask {
  db.prepare(`
    INSERT INTO support_tasks (
      id, instruction, clarification_question, clarification_answer, status,
      repo, base_branch, feature_branch, provider_id, provider_name, model_used, cost_note,
      plan_summary, files_inspected, intended_files, requires_security_approval, plan_approved,
      patch_ids, test_checks, commit_shas, pr_url, error_message, limitations, logs,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      instruction = excluded.instruction,
      clarification_question = excluded.clarification_question,
      clarification_answer = excluded.clarification_answer,
      status = excluded.status,
      repo = excluded.repo,
      base_branch = excluded.base_branch,
      feature_branch = excluded.feature_branch,
      provider_id = excluded.provider_id,
      provider_name = excluded.provider_name,
      model_used = excluded.model_used,
      cost_note = excluded.cost_note,
      plan_summary = excluded.plan_summary,
      files_inspected = excluded.files_inspected,
      intended_files = excluded.intended_files,
      requires_security_approval = excluded.requires_security_approval,
      plan_approved = excluded.plan_approved,
      patch_ids = excluded.patch_ids,
      test_checks = excluded.test_checks,
      commit_shas = excluded.commit_shas,
      pr_url = excluded.pr_url,
      error_message = excluded.error_message,
      limitations = excluded.limitations,
      logs = excluded.logs,
      updated_at = excluded.updated_at
  `).run(
    task.id,
    task.instruction,
    task.clarificationQuestion,
    task.clarificationAnswer,
    task.status,
    task.repo,
    task.baseBranch,
    task.featureBranch,
    task.providerId,
    task.providerName,
    task.modelUsed,
    task.costNote,
    task.planSummary,
    JSON.stringify(task.filesInspected),
    JSON.stringify(task.intendedFiles),
    task.requiresSecurityApproval ? 1 : 0,
    task.planApproved ? 1 : 0,
    JSON.stringify(task.patchIds),
    JSON.stringify(task.testChecks),
    JSON.stringify(task.commitShas),
    task.prUrl,
    task.errorMessage,
    JSON.stringify(task.limitations),
    JSON.stringify(task.logs),
    task.createdAt,
    task.updatedAt
  );
  return task;
}

export function deleteSupportTask(id: string): void {
  db.prepare('DELETE FROM support_tasks WHERE id = ?').run(id);
}

const LEGACY_ACCESS_CODE_SALT = 'nexora-gate-v1';

export function hashAccessCode(rawCode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(rawCode || ''), salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyAccessCode(rawInput: string): boolean {
  const cleaned = String(rawInput || '').trim();
  if (!cleaned) return false;
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'access_code_hash'")
    .get() as { value: string } | undefined;
  const expected =
    row?.value || 'cf32ff65c8ef34a7a8779f25f9e2cdd4812e94e9abafa119c69ffc02f161fac4';

  if (expected.startsWith('scrypt$')) {
    const parts = expected.split('$');
    if (parts.length !== 3) return false;
    try {
      const candidateHex = crypto.scryptSync(cleaned, parts[1], 32).toString('hex');
      return crypto.timingSafeEqual(
        Buffer.from(candidateHex, 'hex'),
        Buffer.from(parts[2], 'hex')
      );
    } catch {
      return false;
    }
  }

  const legacyCandidateHex = crypto
    .createHash('sha256')
    .update(`${LEGACY_ACCESS_CODE_SALT}:${cleaned}`)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(
      Buffer.from(legacyCandidateHex, 'hex'),
      Buffer.from(expected, 'hex')
    );
  } catch {
    return false;
  }
}

export function updateAccessCode(newRawCode: string): void {
  const cleaned = String(newRawCode || '').trim();
  if (cleaned.length < 4) {
    throw new Error('Access code must be at least 4 characters.');
  }
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES ('access_code_hash', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(hashAccessCode(cleaned), now);
}


