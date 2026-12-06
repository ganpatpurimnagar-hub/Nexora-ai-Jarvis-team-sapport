export type ProviderType =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'grok'
  | 'perplexity'
  | 'copilot'
  | 'custom';

export type ProviderConnectionType =
  | 'server_sdk'
  | 'official_api_key'
  | 'oauth_or_pat'
  | 'manual_handoff';

export type LanguagePreference = 'auto' | 'english' | 'hindi' | 'hinglish';

export type StudioRole =
  | 'Planner'
  | 'Coder'
  | 'Reviewer'
  | 'Tester'
  | 'Researcher'
  | string;

export type ToolPermission =
  | 'internet_research'
  | 'wikipedia_search'
  | 'web_search'
  | 'website_reading'
  | 'document_analysis'
  | 'code_generation'
  | 'code_review'
  | 'file_reading'
  | 'file_creation'
  | 'project_search'
  | 'github_integration'
  | 'android_project_analysis'
  | 'task_management';

export interface ProviderConfig {
  id: string;
  name: string;
  type: ProviderType;
  connectionType: ProviderConnectionType;
  endpoint: string;
  defaultModel: string;
  hasKey: boolean;
  keySource: 'env' | 'saved' | 'none';
  maskedKey: string;
  capabilities: string[];
  limitations: string;
  manualHandoffUrl?: string;
  supportsApi: boolean;
  status: 'connected' | 'untested' | 'error' | 'manual_only';
  lastError: string | null;
  lastCheckedAt: string | null;
  updatedAt: string;
}

export type ReasoningLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';

export interface Assistant {
  id: string;
  name: string;
  provider: ProviderType;
  providerId: string;
  model: string;
  reasoningLevel?: ReasoningLevel;
  systemPrompt: string;
  personality: string;
  communicationStyle: string;
  languagePreference: LanguagePreference;
  role: string;
  projectContext: string;
  memoryEnabled: boolean;
  memorySummary: string;
  toolPermissions: ToolPermission[];
  canCollaborate: boolean;
  avatarColor: string;
  createdAt: string;
  updatedAt: string;
}

export interface AndroidAuditFinding {
  category: 'manifest' | 'gradle' | 'kotlin' | 'security' | 'ci_build';
  severity: 'high' | 'medium' | 'low';
  file: string;
  line: number;
  title: string;
  recommendation: string;
}

export interface AndroidAuditReport {
  scannedFiles: number;
  manifestCount: number;
  gradleCount: number;
  kotlinJavaCount: number;
  workflowCount: number;
  minSdk: string | null;
  targetSdk: string | null;
  compileSdk: string | null;
  permissions: string[];
  apkCiReady: boolean;
  findings: AndroidAuditFinding[];
  note?: string;
}

export interface TeamMember {
  assistantId: string;
  role: string;
  sortOrder: number;
  assistant?: Assistant;
}

export interface Team {
  id: string;
  name: string;
  description: string;
  coordinatorId: string | null;
  sharedInstructions: string;
  sharedMemory: string;
  members: TeamMember[];
  createdAt: string;
  updatedAt: string;
}

export type ChatMode = 'single' | 'multi' | 'team' | 'task';

export interface Conversation {
  id: string;
  title: string;
  mode: ChatMode;
  assistantId: string | null;
  assistantIds: string[];
  teamId: string | null;
  maxRounds: number;
  discussionPaused: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ToolInvocationRecord {
  tool: string;
  input: string;
  success: boolean;
  summary: string;
  sources?: Array<{ title: string; uri: string }>;
  filesTouched?: string[];
  timestamp: string;
}

export interface MessageAttachment {
  id: string;
  name: string;
  path?: string;
  language?: string;
  content: string;
  size: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderType: 'user' | 'assistant' | 'system';
  assistantId: string | null;
  assistantName: string;
  roleLabel: string;
  content: string;
  attachments: MessageAttachment[];
  toolInvocations: ToolInvocationRecord[];
  sources: Array<{ title: string; uri: string }>;
  modelUsed: string;
  providerUsed: string;
  roundNumber: number | null;
  replyToId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type TaskStatus =
  | 'Pending'
  | 'In Progress'
  | 'Waiting for Approval'
  | 'Completed'
  | 'Failed';

export interface SubtaskItem {
  id: string;
  title: string;
  description: string;
  assignedAssistantId: string | null;
  assignedAssistantName: string;
  status: TaskStatus;
  result: string;
  error: string | null;
  toolInvocations: ToolInvocationRecord[];
}

export interface TaskLogEntry {
  timestamp: string;
  actor: string;
  message: string;
  level: 'info' | 'success' | 'warning' | 'error';
}

export interface StudioTask {
  id: string;
  title: string;
  description: string;
  assignedAssistantId: string | null;
  assignedTeamId: string | null;
  status: TaskStatus;
  progress: number;
  subtasks: SubtaskItem[];
  logs: TaskLogEntry[];
  result: string;
  errorInfo: string | null;
  requiredPermissions: string[];
  conversationId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectFile {
  id: string;
  path: string;
  name: string;
  content: string;
  language: string;
  size: number;
  source: 'upload' | 'github' | 'ai_created';
  githubSha: string | null;
  branch: string | null;
  updatedAt: string;
}

export interface PendingPatch {
  id: string;
  filePath: string;
  originalContent: string;
  proposedContent: string;
  summary: string;
  assistantId: string | null;
  assistantName: string;
  providerUsed?: string;
  taskId: string | null;
  status: 'pending' | 'approved' | 'rejected';
  commitSha?: string | null;
  approvedAt?: string | null;
  createdAt: string;
}

export type MemoryScope = 'project' | 'team' | 'assistant';
export type MemoryCategory =
  | 'goal'
  | 'decision'
  | 'architecture'
  | 'known_bug'
  | 'completed_work'
  | 'pending_work'
  | 'fact';

export interface MemoryEntry {
  id: string;
  scope: MemoryScope;
  scopeId: string;
  category: MemoryCategory;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubStatus {
  connected: boolean;
  oauthConfigured: boolean;
  authMethod: 'oauth' | 'pat' | 'public' | 'none';
  username: string | null;
  avatarUrl: string | null;
  selectedRepo: string;
  selectedBranch: string;
  workingBranch: string;
  projectDir: string;
  updatedAt: string | null;
}

export interface AuditEntry {
  id: string;
  actor: string;
  provider: string;
  action: string;
  target: string;
  status: 'proposed' | 'approved' | 'rejected' | 'committed' | 'failed';
  details: string;
  commitSha: string | null;
  createdAt: string;
}

export interface ProposedPlanStep {
  id: string;
  role: string;
  targetId: string;
  targetName: string;
  providerId: string;
  instruction: string;
  expectedOutput: string;
  requiresApproval: boolean;
}

export interface WorkspaceRunStep {
  id: string;
  targetId: string;
  targetName: string;
  providerId: string;
  providerType: ProviderType;
  role: string;
  connectionMode: 'api' | 'manual_handoff';
  status: 'queued' | 'running' | 'waiting_for_approval' | 'completed' | 'failed' | 'cancelled';
  output: string;
  error: string | null;
  modelUsed: string;
  sources: Array<{ title: string; uri: string }>;
  durationMs: number | null;
}

export interface BuildWorkflowInfo {
  repo: string;
  branch: string;
  detectedBuildSystem: string[];
  workflows: Array<{ id: number; name: string; path: string; state: string }>;
  runs: Array<{
    id: number;
    name: string;
    status: string;
    conclusion: string | null;
    headBranch: string;
    headSha: string;
    htmlUrl: string;
    createdAt: string;
    plainSummary: string;
    artifacts: Array<{
      id: number;
      name: string;
      sizeInBytes: number;
      expired: boolean;
      downloadUrl: string;
    }>;
  }>;
  error?: string;
}

export type SupportTaskStatus =
  | 'Planning'
  | 'Reading Code'
  | 'Waiting for Approval'
  | 'Editing'
  | 'Testing'
  | 'Completed'
  | 'Failed';

export interface SupportProposedFile {
  path: string;
  action: 'modify' | 'create';
  reason: string;
  securitySensitive: boolean;
  patchId?: string;
}

export interface SupportTestCheck {
  name: string;
  passed: boolean;
  output: string;
}

export interface SupportCodingTask {
  id: string;
  instruction: string;
  clarificationQuestion: string | null;
  clarificationAnswer: string | null;
  status: SupportTaskStatus;
  repo: string;
  baseBranch: string;
  featureBranch: string;
  providerId: string;
  providerName: string;
  modelUsed: string;
  costNote: string;
  planSummary: string;
  filesInspected: string[];
  intendedFiles: SupportProposedFile[];
  requiresSecurityApproval: boolean;
  planApproved: boolean;
  patchIds: string[];
  testChecks: SupportTestCheck[];
  commitShas: Array<{ path: string; sha: string }>;
  prUrl: string | null;
  errorMessage: string | null;
  limitations: string[];
  logs: Array<{ timestamp: string; stage: SupportTaskStatus; message: string }>;
  createdAt: string;
  updatedAt: string;
}

