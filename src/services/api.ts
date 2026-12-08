import type {
  Assistant,
  ChatMessage,
  Conversation,
  GitHubStatus,
  MemoryEntry,
  MessageAttachment,
  PendingPatch,
  ProjectFile,
  ProviderConfig,
  StudioTask,
  Team,
  ToolInvocationRecord,
} from '../types/studio';

export interface OfflineNote {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

export interface OfflineLocalTask {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
}

export interface OfflineSnapshot {
  syncedAt: string;
  assistants: Assistant[];
  teams: Team[];
  conversations: Conversation[];
  messagesByConv: Record<string, ChatMessage[]>;
  tasks: StudioTask[];
  files: ProjectFile[];
  memory: MemoryEntry[];
}

const SNAPSHOT_KEY = 'jarvis_studio_offline_snapshot_v1';
const NOTES_KEY = 'jarvis_studio_offline_notes_v1';
const LOCAL_TASKS_KEY = 'jarvis_studio_offline_tasks_v1';
const API_TOKEN_SESSION_KEY = 'nexora_api_token_v1';
const BACKEND_URL_KEY = 'nexora_backend_url_v1';

export interface HealthStatus {
  ok: boolean;
  status: string;
  service: string;
  version: string;
  database: string;
  geminiConfigured: boolean;
  configuredModel: string;
  fallbackModel?: string;
  cloudRun?: boolean;
  cloudRunService?: string | null;
  publicUrl?: string | null;
}

export class ApiError extends Error {
  status: number;
  authRequired: boolean;

  constructor(message: string, status: number, authRequired = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.authRequired = authRequired;
  }
}

export function getApiToken(): string {
  try {
    return typeof sessionStorage !== 'undefined'
      ? (sessionStorage.getItem(API_TOKEN_SESSION_KEY) || '').trim()
      : '';
  } catch {
    return '';
  }
}

export function setApiToken(token: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const clean = token.trim();
    if (clean) {
      sessionStorage.setItem(API_TOKEN_SESSION_KEY, clean);
    } else {
      sessionStorage.removeItem(API_TOKEN_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearApiToken(): void {
  setApiToken('');
}

function getEnvBackendUrl(): string {
  try {
    const envObj = (import.meta as { env?: Record<string, string | undefined> }).env;
    return (envObj?.VITE_BACKEND_URL || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function validateBackendBaseUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { ok: true, url: '' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Only HTTPS Cloud Run URLs are allowed for remote backend override.' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: 'Embedded credentials in URL are not allowed.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.startsWith('127.')
    ) {
      return { ok: false, error: 'Localhost and private network addresses cannot be used as remote backend URLs.' };
    }
    const portSuffix = parsed.port && parsed.port !== '443' ? `:${parsed.port}` : '';
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return { ok: true, url: `https://${host}${portSuffix}${cleanPath}` };
  } catch {
    return { ok: false, error: 'Invalid HTTPS URL format.' };
  }
}

export function getBackendBaseUrl(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = (localStorage.getItem(BACKEND_URL_KEY) || '').trim();
      if (saved) {
        const validated = validateBackendBaseUrl(saved);
        if (validated.ok && validated.url) return validated.url;
      }
    }
  } catch {
    // ignore storage errors
  }
  const envUrl = getEnvBackendUrl();
  if (envUrl) {
    const validated = validateBackendBaseUrl(envUrl);
    if (validated.ok) return validated.url;
  }
  return '';
}

export function setBackendBaseUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const result = validateBackendBaseUrl(raw);
  if (!result.ok) return result;
  try {
    if (typeof localStorage !== 'undefined') {
      if (result.url) localStorage.setItem(BACKEND_URL_KEY, result.url);
      else localStorage.removeItem(BACKEND_URL_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return result;
}

export function resolveApiUrl(path: string): string {
  const base = getBackendBaseUrl();
  if (!base) return path;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

export function toSafeExternalUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildAuthHeaders(extra?: HeadersInit): HeadersInit {
  const token = getApiToken();
  const base: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    base.Authorization = `Bearer ${token}`;
  }
  if (!extra) return base;
  if (extra instanceof Headers) {
    extra.forEach((value, key) => {
      base[key] = value;
    });
    return base;
  }
  if (Array.isArray(extra)) {
    for (const [k, v] of extra) {
      base[k] = v;
    }
    return base;
  }
  return {
    ...base,
    ...extra,
  };
}

export function saveOfflineSnapshot(partial: Partial<OfflineSnapshot>): void {
  try {
    const existing = loadOfflineSnapshot();
    const incomingMessages =
      partial.messagesByConv && typeof partial.messagesByConv === 'object'
        ? Object.fromEntries(
            Object.entries(partial.messagesByConv).map(([k, v]) => [
              k,
              Array.isArray(v) ? v : [],
            ])
          )
        : {};
    const next: OfflineSnapshot = {
      syncedAt: new Date().toISOString(),
      assistants: Array.isArray(partial.assistants) ? partial.assistants : existing.assistants,
      teams: Array.isArray(partial.teams) ? partial.teams : existing.teams,
      conversations: Array.isArray(partial.conversations)
        ? partial.conversations
        : existing.conversations,
      messagesByConv: {
        ...existing.messagesByConv,
        ...incomingMessages,
      },
      tasks: Array.isArray(partial.tasks) ? partial.tasks : existing.tasks,
      files: Array.isArray(partial.files) ? partial.files : existing.files,
      memory: Array.isArray(partial.memory) ? partial.memory : existing.memory,
    };
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadOfflineSnapshot(): OfflineSnapshot {
  const empty: OfflineSnapshot = {
    syncedAt: '',
    assistants: [],
    teams: [],
    conversations: [],
    messagesByConv: {},
    tasks: [],
    files: [],
    memory: [],
  };
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OfflineSnapshot> | null;
      if (!parsed || typeof parsed !== 'object') return empty;
      const rawMsgs =
        parsed.messagesByConv && typeof parsed.messagesByConv === 'object'
          ? parsed.messagesByConv
          : {};
      const safeMsgs = Object.fromEntries(
        Object.entries(rawMsgs).map(([k, v]) => [k, Array.isArray(v) ? v : []])
      );
      return {
        syncedAt: typeof parsed.syncedAt === 'string' ? parsed.syncedAt : '',
        assistants: Array.isArray(parsed.assistants) ? parsed.assistants : [],
        teams: Array.isArray(parsed.teams) ? parsed.teams : [],
        conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
        messagesByConv: safeMsgs,
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
        files: Array.isArray(parsed.files) ? parsed.files : [],
        memory: Array.isArray(parsed.memory) ? parsed.memory : [],
      };
    }
  } catch {
    // Ignore malformed cache
  }
  return empty;
}

export function loadOfflineNotes(): OfflineNote[] {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as OfflineNote[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineNotes(notes: OfflineNote[]): void {
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(Array.isArray(notes) ? notes : []));
  } catch {
    // ignore
  }
}

export function loadOfflineLocalTasks(): OfflineLocalTask[] {
  try {
    const raw = localStorage.getItem(LOCAL_TASKS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as OfflineLocalTask[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineLocalTasks(tasks: OfflineLocalTask[]): void {
  try {
    localStorage.setItem(LOCAL_TASKS_KEY, JSON.stringify(Array.isArray(tasks) ? tasks : []));
  } catch {
    // ignore
  }
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(resolveApiUrl(url), {
    ...init,
    headers: buildAuthHeaders(init?.headers),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const authRequired = res.status === 401;
    throw new ApiError(
      data.error || (authRequired ? 'Authentication required (HTTP 401)' : `Request failed (${res.status})`),
      res.status,
      authRequired
    );
  }
  return data as T;
}

export const studioApi = {
  // Health & Cloud Run Status
  getHealth: () => apiJson<HealthStatus>('/api/health'),

  // Providers
  getProviders: () => apiJson<{ providers: ProviderConfig[] }>('/api/providers'),
  saveProvider: (payload: {
    id?: string;
    name: string;
    type: string;
    endpoint: string;
    defaultModel: string;
    apiKey?: string;
  }) => apiJson<{ providers: ProviderConfig[]; updatedId: string }>('/api/providers', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  deleteProvider: (id: string) =>
    apiJson<{ providers: ProviderConfig[] }>(`/api/providers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  testProvider: (payload: {
    providerId: string;
    type: string;
    endpoint?: string;
    model?: string;
    apiKey?: string;
  }) =>
    apiJson<{ ok: boolean; message: string; modelUsed: string; providers: ProviderConfig[] }>(
      '/api/providers/test',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  // Assistants
  getAssistants: () => apiJson<{ assistants: Assistant[] }>('/api/assistants'),
  createAssistant: (payload: Partial<Assistant>) =>
    apiJson<{ assistant: Assistant; assistants: Assistant[] }>('/api/assistants', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAssistant: (id: string, payload: Partial<Assistant>) =>
    apiJson<{ assistant: Assistant; assistants: Assistant[] }>(
      `/api/assistants/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
  duplicateAssistant: (id: string) =>
    apiJson<{ assistant: Assistant; assistants: Assistant[] }>(
      `/api/assistants/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST' }
    ),
  deleteAssistant: (id: string) =>
    apiJson<{ assistants: Assistant[] }>(`/api/assistants/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Teams
  getTeams: () => apiJson<{ teams: Team[] }>('/api/teams'),
  createTeam: (payload: {
    name: string;
    description: string;
    coordinatorId: string | null;
    sharedInstructions: string;
    sharedMemory: string;
    members: Array<{ assistantId: string; role: string }>;
  }) =>
    apiJson<{ team: Team; teams: Team[] }>('/api/teams', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTeam: (
    id: string,
    payload: {
      name?: string;
      description?: string;
      coordinatorId?: string | null;
      sharedInstructions?: string;
      sharedMemory?: string;
      members?: Array<{ assistantId: string; role: string }>;
    }
  ) =>
    apiJson<{ team: Team; teams: Team[] }>(`/api/teams/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteTeam: (id: string) =>
    apiJson<{ teams: Team[] }>(`/api/teams/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Conversations & Messages
  getConversations: () => apiJson<{ conversations: Conversation[] }>('/api/conversations'),
  createConversation: (payload: Partial<Conversation>) =>
    apiJson<{ conversation: Conversation; conversations: Conversation[] }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateConversation: (id: string, payload: Partial<Conversation>) =>
    apiJson<{ conversation: Conversation; conversations: Conversation[] }>(
      `/api/conversations/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
  deleteConversation: (id: string) =>
    apiJson<{ conversations: Conversation[] }>(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getMessages: (conversationId: string) =>
    apiJson<{ messages: ChatMessage[] }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/messages`
    ),
  clearConversationMessages: (conversationId: string) =>
    apiJson<{ ok: boolean; messages: ChatMessage[] }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/clear`,
      { method: 'POST' }
    ),
  quickSearch: (payload: { mode: 'wikipedia' | 'web'; query: string; language?: 'en' | 'hi' }) =>
    apiJson<{
      mode: 'wikipedia' | 'web';
      items: Array<{ title: string; snippet: string; url: string }>;
    }>('/api/tools/quick-search', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  runStaticDiagnostics: (path?: string) =>
    apiJson<{
      scannedFiles: number;
      findings: Array<{ file: string; line: number; severity: 'high' | 'medium' | 'low'; issue: string }>;
      note?: string;
    }>('/api/files/diagnostics', {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),
  editMessage: (messageId: string, content: string) =>
    apiJson<{ messages: ChatMessage[] }>(`/api/messages/${encodeURIComponent(messageId)}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),
  deleteMessage: (messageId: string) =>
    apiJson<{ messages: ChatMessage[] }>(`/api/messages/${encodeURIComponent(messageId)}`, {
      method: 'DELETE',
    }),
  summarizeConversation: (conversationId: string, saveToMemory: boolean) =>
    apiJson<{ message: ChatMessage }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/summarize`,
      {
        method: 'POST',
        body: JSON.stringify({ saveToMemory }),
      }
    ),

  // Tasks
  getTasks: () => apiJson<{ tasks: StudioTask[] }>('/api/tasks'),
  createTask: (payload: {
    title: string;
    description: string;
    assignedAssistantId?: string | null;
    assignedTeamId?: string | null;
    requiredPermissions?: string[];
  }) =>
    apiJson<{ task: StudioTask; tasks: StudioTask[] }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTask: (id: string, payload: Partial<StudioTask>) =>
    apiJson<{ task: StudioTask; tasks: StudioTask[] }>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  executeTask: (id: string) =>
    apiJson<{ started: boolean; taskId: string }>(`/api/tasks/${encodeURIComponent(id)}/execute`, {
      method: 'POST',
    }),
  stopTask: (id: string) =>
    apiJson<{ stopped: boolean; tasks: StudioTask[] }>(`/api/tasks/${encodeURIComponent(id)}/stop`, {
      method: 'POST',
    }),
  deleteTask: (id: string) =>
    apiJson<{ tasks: StudioTask[] }>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Project Files & Patches
  getFilesAndPatches: () =>
    apiJson<{ files: ProjectFile[]; patches: PendingPatch[] }>('/api/files'),
  uploadFiles: (files: Array<{ path: string; content: string; source?: string }>) =>
    apiJson<{ files: ProjectFile[] }>('/api/files', {
      method: 'POST',
      body: JSON.stringify({ files }),
    }),
  deleteFile: (id: string) =>
    apiJson<{ files: ProjectFile[] }>(`/api/files/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  runAndroidAudit: () =>
    apiJson<import('../types/studio').AndroidAuditReport>('/api/files/android-audit', {
      method: 'POST',
      body: '{}',
    }),
  exportFilesBundle: () =>
    apiJson<{
      exportedAt: string;
      project: string;
      fileCount: number;
      files: Array<{ path: string; language: string; source: string; content: string }>;
    }>('/api/files/export'),
  proposeManualPatch: (payload: { filePath: string; proposedContent: string; summary: string }) =>
    apiJson<{ patches: PendingPatch[] }>('/api/files/propose-patch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approvePatch: (id: string) =>
    apiJson<{ files: ProjectFile[]; patches: PendingPatch[] }>(
      `/api/patches/${encodeURIComponent(id)}/approve`,
      { method: 'POST' }
    ),
  rejectPatch: (id: string) =>
    apiJson<{ patches: PendingPatch[] }>(`/api/patches/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
    }),

  // Memory
  getMemory: () => apiJson<{ entries: MemoryEntry[] }>('/api/memory'),
  createMemory: (payload: Partial<MemoryEntry>) =>
    apiJson<{ entries: MemoryEntry[] }>('/api/memory', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMemory: (id: string, payload: Partial<MemoryEntry>) =>
    apiJson<{ entries: MemoryEntry[] }>(`/api/memory/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteMemory: (id: string) =>
    apiJson<{ entries: MemoryEntry[] }>(`/api/memory/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // GitHub
  getGitHubStatus: () => apiJson<GitHubStatus>('/api/github/status'),
  getGitHubAuthUrl: () =>
    apiJson<{ configured: boolean; redirectUri: string; url: string | null; message?: string }>(
      '/api/github/auth/url'
    ),
  connectGitHubPat: (payload: { token: string; repo: string; branch: string }) =>
    apiJson<GitHubStatus>('/api/github/connect-pat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  disconnectGitHub: () =>
    apiJson<GitHubStatus>('/api/github/disconnect', { method: 'POST' }),
  updateGitHubConfig: (payload: Partial<GitHubStatus>) =>
    apiJson<GitHubStatus>('/api/github/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getGitHubRepos: () =>
    apiJson<{ repos: Array<{ fullName: string; defaultBranch: string; private: boolean }> }>(
      '/api/github/repos'
    ),
  getGitHubBranches: (repo: string) =>
    apiJson<{ branches: Array<{ name: string; protected: boolean }> }>(
      `/api/github/branches?repo=${encodeURIComponent(repo)}`
    ),
  browseGitHubTree: (repo: string, branch: string, path: string) =>
    apiJson<{
      repo: string;
      branch: string;
      path: string;
      entries: Array<{ name: string; path: string; type: string; size?: number }>;
    }>(
      `/api/github/tree?repo=${encodeURIComponent(repo)}&branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}`
    ),
  importSingleGitHubFile: (payload: { repo: string; branch: string; path: string }) =>
    apiJson<{ file: ProjectFile | null; files: ProjectFile[] }>('/api/github/import-file', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  importGitHubFiles: (payload: { repo: string; branch: string; dir: string }) =>
    apiJson<{ importedCount: number; scannedCount: number; repo: string; branch: string }>(
      '/api/github/import',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  prepareGitHubCommit: (payload: {
    workingBranch: string;
    commitMessage: string;
    createPr: boolean;
  }) =>
    apiJson<{
      ok: boolean;
      repo: string;
      baseBranch: string;
      workingBranch: string;
      committedFiles: string[];
      commitShas?: Array<{ path: string; sha: string }>;
      prUrl: string | null;
    }>('/api/github/prepare-commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getGitHubBuilds: (repo?: string, branch?: string) =>
    apiJson<import('../types/studio').BuildWorkflowInfo>(
      `/api/github/builds?repo=${encodeURIComponent(repo || '')}&branch=${encodeURIComponent(branch || '')}`
    ),
  dispatchGitHubBuild: (payload: {
    repo: string;
    branch: string;
    workflowId: string;
    userApproved: boolean;
  }) =>
    apiJson<{ ok: boolean; repo: string; branch: string; workflowId: string }>(
      '/api/github/builds/dispatch',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  getAuditTrail: () =>
    apiJson<{ entries: import('../types/studio').AuditEntry[] }>('/api/audit'),

  // Unified Multi-AI Workspace
  generateWorkspacePlan: (payload: {
    prompt: string;
    targets: Array<{ targetId: string; targetName: string; providerId: string; role: string }>;
  }) =>
    apiJson<{ plan: import('../types/studio').ProposedPlanStep[]; plannedBy: string }>(
      '/api/workspace/plan',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  runWorkspaceStep: (payload: {
    runId: string;
    targetId: string;
    providerId: string;
    role: string;
    prompt: string;
    previousResult?: string;
    attachedFilePaths?: string[];
    maxConcurrency: number;
  }) =>
    apiJson<{
      runId: string;
      status: string;
      output: string;
      modelUsed: string;
      providerUsed: string;
      sources: Array<{ title: string; uri: string }>;
      durationMs: number;
    }>('/api/workspace/run-step', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancelWorkspaceRun: (runId: string) =>
    apiJson<{ cancelled: boolean; activeCount: number }>(
      `/api/workspace/cancel/${encodeURIComponent(runId)}`,
      { method: 'POST' }
    ),

  // JARVIS AI Support Team
  getSupportTasks: () =>
    apiJson<{
      tasks: import('../types/studio').SupportCodingTask[];
      patches: PendingPatch[];
    }>('/api/support-team/tasks'),
  createSupportTask: (payload: {
    instruction: string;
    providerId?: string;
    repo?: string;
    baseBranch?: string;
    featureBranch?: string;
  }) =>
    apiJson<{
      task: import('../types/studio').SupportCodingTask;
      tasks: import('../types/studio').SupportCodingTask[];
    }>('/api/support-team/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  clarifySupportTask: (taskId: string, answer: string) =>
    apiJson<{
      task: import('../types/studio').SupportCodingTask;
      tasks: import('../types/studio').SupportCodingTask[];
    }>(`/api/support-team/tasks/${encodeURIComponent(taskId)}/clarify`, {
      method: 'POST',
      body: JSON.stringify({ answer }),
    }),
  approveSupportPlan: (taskId: string, explicitSecurityApproved: boolean) =>
    apiJson<{
      task: import('../types/studio').SupportCodingTask;
      tasks: import('../types/studio').SupportCodingTask[];
      patches: PendingPatch[];
    }>(`/api/support-team/tasks/${encodeURIComponent(taskId)}/approve-plan`, {
      method: 'POST',
      body: JSON.stringify({ explicitSecurityApproved }),
    }),
  commitSupportTask: (
    taskId: string,
    payload: { explicitApproveCommit: boolean; commitMessage?: string; createPr?: boolean }
  ) =>
    apiJson<{
      task: import('../types/studio').SupportCodingTask;
      tasks: import('../types/studio').SupportCodingTask[];
      patches: PendingPatch[];
    }>(`/api/support-team/tasks/${encodeURIComponent(taskId)}/commit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteSupportTask: (taskId: string) =>
    apiJson<{ tasks: import('../types/studio').SupportCodingTask[] }>(
      `/api/support-team/tasks/${encodeURIComponent(taskId)}`,
      { method: 'DELETE' }
    ),
};

export interface StreamCallbacks {
  onUserMessage?: (msg: ChatMessage) => void;
  onConversationUpdated?: (patch: { id: string; title: string }) => void;
  onAssistantStart?: (info: {
    assistantId: string;
    assistantName: string;
    roleLabel: string;
    provider: string;
    model: string;
    roundNumber: number | null;
  }) => void;
  onAssistantDelta?: (info: { assistantId: string; delta: string }) => void;
  onToolEvent?: (info: { assistantId: string; record: ToolInvocationRecord }) => void;
  onAssistantDone?: (msg: ChatMessage) => void;
  onAssistantError?: (info: { assistantId: string; assistantName: string; error: string }) => void;
  onTaskCompleted?: (task: StudioTask) => void;
  onError?: (message: string) => void;
  onDone?: () => void;
}

export async function streamConversationTurn(
  conversationId: string,
  payload: {
    message: string;
    mode: string;
    assistantId?: string | null;
    assistantIds?: string[];
    teamId?: string | null;
    maxRounds?: number;
    attachments?: MessageAttachment[];
    skipUserSave?: boolean;
    nextSpeakerId?: string | null;
    respondToMessageId?: string | null;
  },
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch(
    resolveApiUrl(`/api/conversations/${encodeURIComponent(conversationId)}/stream`),
    {
      method: 'POST',
      signal,
      headers: buildAuthHeaders(),
      body: JSON.stringify(payload),
    }
  );

  if (!response.ok || !response.body) {
    const err = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
    const authRequired = response.status === 401;
    throw new ApiError(
      err.error || (authRequired ? 'Authentication required (HTTP 401)' : 'Failed to start stream'),
      response.status,
      authRequired
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = 'message';
  let doneCalled = false;

  const processLine = (line: string) => {
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      const raw = line.slice(5).trim();
      if (!raw) return;
      try {
        const data = JSON.parse(raw);
        if (currentEvent === 'user_message') callbacks.onUserMessage?.(data);
        else if (currentEvent === 'conversation_updated') callbacks.onConversationUpdated?.(data);
        else if (currentEvent === 'assistant_start') callbacks.onAssistantStart?.(data);
        else if (currentEvent === 'assistant_delta') callbacks.onAssistantDelta?.(data);
        else if (currentEvent === 'tool_event') callbacks.onToolEvent?.(data);
        else if (currentEvent === 'assistant_done') callbacks.onAssistantDone?.(data);
        else if (currentEvent === 'assistant_error') callbacks.onAssistantError?.(data);
        else if (currentEvent === 'task_completed') callbacks.onTaskCompleted?.(data);
        else if (currentEvent === 'error') callbacks.onError?.(data.message || 'Unknown error');
        else if (currentEvent === 'done') {
          doneCalled = true;
          callbacks.onDone?.();
        }
      } catch {
        // ignore partial JSON chunk
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      processLine(line);
    }
  }

  if (buffer.trim()) {
    for (const line of buffer.split('\n')) {
      processLine(line);
    }
  }
  if (!doneCalled) {
    callbacks.onDone?.();
  }
}
