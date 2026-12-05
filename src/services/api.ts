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

export function saveOfflineSnapshot(partial: Partial<OfflineSnapshot>): void {
  try {
    const existing = loadOfflineSnapshot();
    const next: OfflineSnapshot = {
      ...existing,
      ...partial,
      messagesByConv: {
        ...existing.messagesByConv,
        ...(partial.messagesByConv || {}),
      },
      syncedAt: new Date().toISOString(),
    };
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadOfflineSnapshot(): OfflineSnapshot {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (raw) {
      return JSON.parse(raw) as OfflineSnapshot;
    }
  } catch {
    // Ignore malformed cache
  }
  return {
    syncedAt: '',
    assistants: [],
    teams: [],
    conversations: [],
    messagesByConv: {},
    tasks: [],
    files: [],
    memory: [],
  };
}

export function loadOfflineNotes(): OfflineNote[] {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    return raw ? (JSON.parse(raw) as OfflineNote[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineNotes(notes: OfflineNote[]): void {
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
  } catch {
    // ignore
  }
}

export function loadOfflineLocalTasks(): OfflineLocalTask[] {
  try {
    const raw = localStorage.getItem(LOCAL_TASKS_KEY);
    return raw ? (JSON.parse(raw) as OfflineLocalTask[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineLocalTasks(tasks: OfflineLocalTask[]): void {
  try {
    localStorage.setItem(LOCAL_TASKS_KEY, JSON.stringify(tasks));
  } catch {
    // ignore
  }
}

const SESSION_TOKEN_KEY = 'nexora_session_token_v1';

export function getSessionToken(): string {
  try {
    return sessionStorage.getItem(SESSION_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setSessionToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    else sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // ignore
  }
}

/** Public backend origin for Capacitor/APK builds. Empty = same-origin (web). */
function getApiBase(): string {
  const raw =
    (import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_API_BASE_URL || '';
  return String(raw).trim().replace(/\/$/, '');
}

function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBase();
  if (!base) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getSessionToken();
  const res = await fetch(apiUrl(url), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'x-nexora-session': token } : {}),
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({} as Record<string, unknown>));
  if (!res.ok) {
    const errMsg =
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const studioApi = {
  // Access Gate
  getAccessStatus: () => apiJson<{ unlocked: boolean }>('/api/access/status'),
  unlockApp: async (code: string) => {
    const res = await apiJson<{ unlocked: boolean; sessionToken?: string }>('/api/access/unlock', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    if (res.sessionToken) setSessionToken(res.sessionToken);
    return res;
  },
  lockApp: async () => {
    setSessionToken(null);
    return apiJson<{ unlocked: boolean }>('/api/access/lock', { method: 'POST' });
  },
  changeAccessCode: (currentCode: string, newCode: string) =>
    apiJson<{ ok: boolean }>('/api/access/change-code', {
      method: 'POST',
      body: JSON.stringify({ currentCode, newCode }),
    }),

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
  approvePatch: (id: string) =>
    apiJson<{ files: ProjectFile[]; patches: PendingPatch[] }>(
      `/api/patches/${encodeURIComponent(id)}/approve`,
      { method: 'POST' }
    ),
  rejectPatch: (id: string) =>
    apiJson<{ patches: PendingPatch[] }>(`/api/patches/${encodeURIComponent(id)}/reject`, {
      method: 'POST' }
    ),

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
    respondToMessageId?: string | null;
  },
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const token = getSessionToken();
  const response = await fetch(apiUrl(`/api/conversations/${encodeURIComponent(conversationId)}/stream`), {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'x-nexora-session': token } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let message = `Stream failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody?.error) message = String(errBody.error);
    } catch {
      // ignore
    }
    callbacks.onError?.(message);
    callbacks.onDone?.();
    return;
  }

  if (!response.body) {
    callbacks.onError?.('No response body from stream');
    callbacks.onDone?.();
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n');
    buffer = parts.pop() || '';
    for (const line of parts) {
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        const raw = line.slice(5).trim();
        if (!raw) continue;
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
          else if (currentEvent === 'done') callbacks.onDone?.();
        } catch {
          // ignore partial JSON chunk
        }
      }
    }
  }
}
