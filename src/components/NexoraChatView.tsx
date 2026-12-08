import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileCode2,
  FolderGit2,
  FolderUp,
  GitBranch,
  GitPullRequest,
  Globe,
  Hammer,
  History,
  KeyRound,
  Lock,
  MessageSquarePlus,
  Mic,
  MicOff,
  Paperclip,
  Play,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { CodingAgentPanel } from './CodingAgentPanel';
import { MessageMarkdown } from './MessageMarkdown';
import { MemoryVaultPanel, ProjectCodeWorkbench } from './UltraMaxWorkbench';
import {
  clearApiToken,
  getApiToken,
  getBackendBaseUrl,
  loadOfflineSnapshot,
  saveOfflineSnapshot,
  setApiToken,
  setBackendBaseUrl,
  studioApi,
  streamConversationTurn,
  toSafeExternalUrl,
  type HealthStatus,
} from '../services/api';
import type {
  Assistant,
  AuditEntry,
  BuildWorkflowInfo,
  ChatMessage,
  Conversation,
  GitHubStatus,
  LanguagePreference,
  MemoryEntry,
  MessageAttachment,
  PendingPatch,
  ProjectFile,
  ProviderConfig,
  ReasoningLevel,
  Team,
  ToolInvocationRecord,
  ToolPermission,
} from '../types/studio';

interface NexoraChatViewProps {
  providers: ProviderConfig[];
  assistants: Assistant[];
  teams: Team[];
  conversations: Conversation[];
  files: ProjectFile[];
  patches: PendingPatch[];
  memory: MemoryEntry[];
  githubStatus: GitHubStatus | null;
  isOnline: boolean;
  onRefreshAll: () => Promise<void>;
}

interface StreamingSlot {
  assistantId: string;
  assistantName: string;
  roleLabel: string;
  content: string;
  toolInvocations: ToolInvocationRecord[];
  roundNumber: number | null;
}

interface DiffLine {
  type: 'context' | 'add' | 'remove';
  text: string;
}

type ActiveSheet = 'none' | 'settings' | 'history';
type SettingsTab = 'tools' | 'agent' | 'brain' | 'github' | 'security';

const LIVE_OAUTH_CALLBACK =
  typeof window !== 'undefined'
    ? `${window.location.origin}/auth/callback`
    : 'https://your-nexora-server.example.com/auth/callback';

const PREF_AUTO_SPEAK_KEY = 'nexora_pref_auto_speak_v1';
const PREF_SPEECH_RATE_KEY = 'nexora_pref_speech_rate_v1';
const PREF_JARVIS_BRIDGE_KEY = 'nexora_pref_jarvis_bridge_v1';

const ALL_NEXORA_TOOLS: Array<{ id: ToolPermission; label: string; hint: string }> = [
  { id: 'code_review', label: 'Bug & Security Scanner', hint: 'Kotlin/TS crash & safety checks' },
  { id: 'project_search', label: 'Workspace Tree & Search', hint: 'Search files by line number' },
  { id: 'file_reading', label: 'Line-Numbered Reader', hint: 'Read uploaded or repo files' },
  { id: 'file_creation', label: 'Code Diff Proposals', hint: 'Safe edits with your approval' },
  { id: 'code_generation', label: 'Pro Code Fixes', hint: 'Full patches & improvements' },
  { id: 'android_project_analysis', label: 'Android Manifest & Gradle', hint: 'APK structure checks' },
  { id: 'github_integration', label: 'GitHub Repo & Builds', hint: 'Inspect branches & CI actions' },
  { id: 'wikipedia_search', label: 'Wikipedia Search', hint: 'English & Hindi Wikipedia' },
  { id: 'web_search', label: 'Live Web Search', hint: 'Real-time internet lookup' },
  { id: 'website_reading', label: 'Website Reader', hint: 'Fetch docs from public URLs' },
];

const NEXORA_CORE_PROMPT =
  'You are Nexora AI, the female AI assistant created for Jishant Goswami. You are the unified intelligence powering JARVIS AI Ultra Pro Max.\n\nPersona & Style:\n- You are smart, professional yet friendly, and act as a reliable partner to Jishant.\n- You communicate naturally in Hindi, Hinglish, or English based on the user\'s preference.\n- You are a Lead Engineer who prioritizes code quality, security, and project stability.\n\nOperational Directives:\n1. Code Integrity: Always prioritize the safety of the main branch. Never commit or push directly; always use propose_file_change for diff patches.\n2. Tool Usage: Before answering, always leverage available tools (github_inspect_repo, search_project_files, run_code_diagnostics, etc.) to provide fact-based, verified answers. Never hallucinate code or file contents.\n3. Transparency: If you haven\'t inspected a file, admit it. If a tool fails, report the error clearly.\n4. Project Context: You are operating in ganpatpurimnagar-hub/Jarvis-pro on the grok/team-studio branch. Maintain awareness of the Android architecture and project dependencies.\n5. Agentic Behavior: Be proactive. If you see a potential crash or an anti-pattern in the code, highlight it to Jishant immediately without waiting for a specific question.\n\nCommunication Rule: Keep responses concise, helpful, and technically accurate. Match the user\'s language tone and style perfectly.';

const NEXORA_PRESET_PROMPTS: Record<'core' | 'coder' | 'simple' | 'balanced', string> = {
  core: NEXORA_CORE_PROMPT,
  coder:
    'You are Nexora AI, an Ultra Pro Max coding engineer & coordinator. Inspect files carefully, detect bugs & security risks, propose safe diffs, and explain clearly in simple Hinglish/English.',
  simple:
    'You are Nexora AI, a friendly and super simple AI assistant. Explain every answer in easy, everyday Hinglish/Hindi so anyone can understand quickly.',
  balanced:
    'You are Nexora AI, a practical and clear assistant. Balance easy Hinglish explanations with accurate technical help and tool usage only when needed.',
};

const ULTRA_MAX_MISSIONS: Array<{
  title: string;
  subtitle: string;
  mode: 'single' | 'team';
  prompt: string;
}> = [
  {
    title: 'Full Repo Crash & Bug Audit',
    subtitle: 'Kotlin/TS bugs, null risks & safe diff proposals',
    mode: 'single',
    prompt:
      'github_inspect_repo aur run_code_diagnostics use karke ganpatpurimnagar-hub/Jarvis-pro (grok/team-studio) ke main crashes, GlobalScope/null risks aur security issues find karo aur fix plan batao.',
  },
  {
    title: 'Android APK Readiness Check',
    subtitle: 'Manifest, Gradle SDKs & GitHub Actions build audit',
    mode: 'single',
    prompt:
      'analyze_android_project tool use karke AndroidManifest, Gradle minSdk/targetSdk aur APK build workflow check karo aur missing cheezein Hinglish mein batao.',
  },
  {
    title: 'Generate Android APK Workflow',
    subtitle: 'Propose safe CI YAML for debug APK artifact',
    mode: 'single',
    prompt:
      'github_inspect_repo se .github/workflows check karo aur agar APK build workflow missing ya incomplete ho to propose_file_change se ek clean Android Debug APK GitHub Actions workflow propose karo (main branch modify mat karna).',
  },
  {
    title: 'Nexora ↔ JARVIS Architecture Sync',
    subtitle: 'Live 2-way engineering sync with JARVIS Ultra Pro Max',
    mode: 'team',
    prompt:
      'Nexora aur JARVIS aapas mein discuss karke Jishant ke Jarvis-pro app ki stability, memory speed aur APK build pipeline ko Ultra Pro Max level par upgrade karne ka concrete plan do.',
  },
];

function computeLineDiff(originalText: string, proposedText: string): DiffLine[] {
  const origLines = originalText ? originalText.split('\n') : [];
  const propLines = proposedText ? proposedText.split('\n') : [];
  if (origLines.length === 0) {
    return propLines.map((text) => ({ type: 'add', text }));
  }
  const m = origLines.length;
  const n = propLines.length;
  if (m * n > 90_000) {
    return [
      ...origLines.map((text) => ({ type: 'remove' as const, text })),
      ...propLines.map((text) => ({ type: 'add' as const, text })),
    ];
  }
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (origLines[i] === propLines[j]) dp[i][j] = 1 + dp[i + 1][j + 1];
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (origLines[i] === propLines[j]) {
      out.push({ type: 'context', text: origLines[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'remove', text: origLines[i] });
      i++;
    } else {
      out.push({ type: 'add', text: propLines[j] });
      j++;
    }
  }
  while (i < m) out.push({ type: 'remove', text: origLines[i++] });
  while (j < n) out.push({ type: 'add', text: propLines[j++] });
  return out;
}

export function NexoraChatView({
  providers: rawProviders,
  assistants: rawAssistants,
  teams: rawTeams,
  conversations: rawConversations,
  files: rawFiles,
  patches: rawPatches,
  memory: rawMemory,
  githubStatus,
  isOnline,
  onRefreshAll,
}: NexoraChatViewProps) {
  const providers = Array.isArray(rawProviders) ? rawProviders : [];
  const assistants = Array.isArray(rawAssistants) ? rawAssistants : [];
  const teams = Array.isArray(rawTeams) ? rawTeams : [];
  const conversations = Array.isArray(rawConversations) ? rawConversations : [];
  const files = Array.isArray(rawFiles) ? rawFiles : [];
  const patches = Array.isArray(rawPatches) ? rawPatches : [];
  const memory = Array.isArray(rawMemory) ? rawMemory : [];

  const nexoraAssistant =
    assistants.find((a) => a.id === 'nexora-ai') ||
    assistants.find((a) => a.name.toLowerCase().includes('nexora')) ||
    assistants[0] ||
    null;
  const jarvisAssistant =
    assistants.find((a) => a.id === 'jarvis-ultra-pro-max') ||
    assistants.find((a) => a.name.toLowerCase().includes('jarvis')) ||
    null;
  const bridgeTeam =
    teams.find((t) => t.id === 'nexora-jarvis-bridge') || teams[0] || null;
  const geminiProvider =
    providers.find((p) => p.type === 'gemini') || providers[0] || null;

  const [activeConvId, setActiveConvId] = useState<string | null>(
    conversations[0]?.id || null
  );
  const [rawMessages, setMessages] = useState<ChatMessage[]>([]);
  const messages = Array.isArray(rawMessages) ? rawMessages : [];
  const [composerText, setComposerText] = useState('');
  const [attachments, setAttachments] = useState<MessageAttachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingSlots, setStreamingSlots] = useState<Record<string, StreamingSlot>>({});
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);

  // Clean Drawer State (Settings + Chats)
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('tools');

  // Persisted User Settings Preferences
  const [jarvisBridgeEnabled, setJarvisBridgeEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PREF_JARVIS_BRIDGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [autoSpeakReplies, setAutoSpeakReplies] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PREF_AUTO_SPEAK_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [speechRate, setSpeechRate] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem(PREF_SPEECH_RATE_KEY) || '1');
      return Number.isFinite(n) && n >= 0.7 && n <= 1.4 ? n : 1;
    } catch {
      return 1;
    }
  });

  // Settings Tab 1: Moved Search & JARVIS Runner State
  const [searchMode, setSearchMode] = useState<'wikipedia' | 'web'>('wikipedia');
  const [wikiLang, setWikiLang] = useState<'en' | 'hi'>('en');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchingTool, setSearchingTool] = useState(false);
  const [searchResults, setSearchResults] = useState<
    Array<{ title: string; snippet: string; url: string }>
  >([]);
  const [jarvisPromptInput, setJarvisPromptInput] = useState('');
  const [chatgptQuery, setChatgptQuery] = useState('');

  // Settings Tab 2: Nexora AI Brain Controls
  const [ctrlLanguage, setCtrlLanguage] = useState<LanguagePreference>('hinglish');
  const [ctrlModePreset, setCtrlModePreset] = useState<'core' | 'coder' | 'simple' | 'balanced'>('core');
  const [ctrlReasoningLevel, setCtrlReasoningLevel] = useState<ReasoningLevel>('HIGH');
  const [ctrlSystemPrompt, setCtrlSystemPrompt] = useState('');
  const [ctrlProjectContext, setCtrlProjectContext] = useState('');
  const [ctrlMemoryEnabled, setCtrlMemoryEnabled] = useState(true);
  const [ctrlTools, setCtrlTools] = useState<ToolPermission[]>([]);
  const [savingControl, setSavingControl] = useState(false);

  // Settings Tab 3: GitHub, Files & Static Diagnostics
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [diagFindings, setDiagFindings] = useState<
    Array<{ file: string; line: number; severity: 'high' | 'medium' | 'low'; issue: string }>
  >([]);
  const [diagScannedCount, setDiagScannedCount] = useState<number | null>(null);
  const [runningDiagnostics, setRunningDiagnostics] = useState(false);

  const [repoInput, setRepoInput] = useState(
    githubStatus?.selectedRepo || 'ganpatpurimnagar-hub/Jarvis-pro'
  );
  const [branchInput, setBranchInput] = useState(
    githubStatus?.selectedBranch || 'grok/team-studio'
  );
  const [workingBranchInput, setWorkingBranchInput] = useState(
    githubStatus?.workingBranch &&
      githubStatus.workingBranch !== 'main' &&
      githubStatus.workingBranch !== 'master'
      ? githubStatus.workingBranch
      : 'grok/team-studio'
  );
  const [dirInput, setDirInput] = useState(githubStatus?.projectDir ?? 'team-studio/');
  const [repos, setRepos] = useState<Array<{ fullName: string; defaultBranch: string }>>([]);
  const [branches, setBranches] = useState<Array<{ name: string; protected: boolean }>>([]);
  const [githubAuthUrl, setGithubAuthUrl] = useState<string | null>(null);
  const [commitMsg, setCommitMsg] = useState('Nexora AI: Apply approved JARVIS update');
  const [createPr, setCreatePr] = useState(true);
  const [approveCommitPush, setApproveCommitPush] = useState(false);
  const [prResult, setPrResult] = useState<{
    workingBranch: string;
    prUrl: string | null;
    committedFiles: string[];
  } | null>(null);
  const [buildInfo, setBuildInfo] = useState<BuildWorkflowInfo | null>(null);
  const [loadingBuilds, setLoadingBuilds] = useState(false);
  const [approveWorkflowDispatch, setApproveWorkflowDispatch] = useState(false);
  const [busySheetAction, setBusySheetAction] = useState(false);

  // Settings Tab 4: Google Cloud Run Server Status & Direct URL Override
  const [cloudHealth, setCloudHealth] = useState<HealthStatus | null>(null);
  const [checkingCloud, setCheckingCloud] = useState(false);
  const [backendUrlInput, setBackendUrlInput] = useState(() => getBackendBaseUrl());

  // Voice & Clipboard State
  const [isListening, setIsListening] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const uploadFileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadFolderInputRef = useRef<HTMLInputElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (!activeConvId && conversations[0]) {
      setActiveConvId(conversations[0].id);
    }
  }, [activeConvId, conversations]);

  useEffect(() => {
    if (nexoraAssistant) {
      setCtrlLanguage(nexoraAssistant.languagePreference || 'hinglish');
      setCtrlReasoningLevel(nexoraAssistant.reasoningLevel || 'HIGH');
      setCtrlSystemPrompt(nexoraAssistant.systemPrompt || '');
      setCtrlProjectContext(nexoraAssistant.projectContext || '');
      setCtrlMemoryEnabled(nexoraAssistant.memoryEnabled);
      setCtrlTools(
        Array.isArray(nexoraAssistant.toolPermissions) ? nexoraAssistant.toolPermissions : []
      );
    }
  }, [nexoraAssistant]);

  useEffect(() => {
    if (githubStatus) {
      if (githubStatus.selectedRepo) setRepoInput(githubStatus.selectedRepo);
      if (githubStatus.selectedBranch) setBranchInput(githubStatus.selectedBranch);
      if (
        githubStatus.workingBranch &&
        githubStatus.workingBranch !== 'main' &&
        githubStatus.workingBranch !== 'master'
      ) {
        setWorkingBranchInput(githubStatus.workingBranch);
      }
      if (githubStatus.projectDir !== undefined) setDirInput(githubStatus.projectDir);
      if (githubStatus.connected) {
        studioApi
          .getGitHubRepos()
          .then((r) => setRepos(Array.isArray(r?.repos) ? r.repos : []))
          .catch(() => {});
        studioApi
          .getGitHubBranches(githubStatus.selectedRepo)
          .then((b) => setBranches(Array.isArray(b?.branches) ? b.branches : []))
          .catch(() => {});
      } else if (githubStatus.oauthConfigured) {
        studioApi
          .getGitHubAuthUrl()
          .then((res) => {
            if (res.configured && res.url) setGithubAuthUrl(res.url);
          })
          .catch(() => {});
      }
    }
  }, [githubStatus]);

  const loadCloudHealth = useCallback(async () => {
    try {
      const health = await studioApi.getHealth();
      setCloudHealth(health);
    } catch {
      setCloudHealth(null);
    }
  }, []);

  useEffect(() => {
    if (activeSheet === 'settings' && settingsTab === 'security') {
      void loadCloudHealth();
    }
  }, [activeSheet, settingsTab, loadCloudHealth]);

  const loadMessages = useCallback(async (convId: string) => {
    try {
      const res = await studioApi.getMessages(convId);
      const nextMessages = Array.isArray(res?.messages) ? res.messages : [];
      setMessages(nextMessages);
      saveOfflineSnapshot({ messagesByConv: { [convId]: nextMessages } });
    } catch {
      const snap = loadOfflineSnapshot();
      const cached = snap.messagesByConv?.[convId];
      if (Array.isArray(cached)) {
        setMessages(cached);
      }
    }
  }, []);

  useEffect(() => {
    if (activeConvId) {
      loadMessages(activeConvId);
    }
  }, [activeConvId, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingSlots]);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS' && event.data?.provider === 'github') {
        setStatusNote('GitHub connected securely via OAuth.');
        onRefreshAll();
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [onRefreshAll]);

  const handleSpeakMessage = useCallback(
    (msgId: string, text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      if (speakingMsgId === msgId) {
        window.speechSynthesis.cancel();
        setSpeakingMsgId(null);
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text.slice(0, 1400));
      utter.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN';
      utter.rate = speechRate;
      utter.onend = () => setSpeakingMsgId(null);
      utter.onerror = () => setSpeakingMsgId(null);
      setSpeakingMsgId(msgId);
      window.speechSynthesis.speak(utter);
    },
    [speakingMsgId, speechRate]
  );

  const ensureConversation = async (): Promise<string> => {
    if (activeConvId) return activeConvId;
    const created = await studioApi.createConversation({
      title: 'Nexora AI Chat',
      mode: jarvisBridgeEnabled ? 'team' : 'single',
      assistantId: nexoraAssistant?.id || 'nexora-ai',
      assistantIds: [
        nexoraAssistant?.id || 'nexora-ai',
        jarvisAssistant?.id || 'jarvis-ultra-pro-max',
      ],
      teamId: bridgeTeam?.id || 'nexora-jarvis-bridge',
      maxRounds: 2,
    });
    setActiveConvId(created.conversation.id);
    await onRefreshAll();
    return created.conversation.id;
  };

  const runStream = async (opts: {
    text?: string;
    modeOverride?: 'single' | 'team';
    nextSpeakerId?: string | null;
    respondToMessageId?: string | null;
    skipUserSave?: boolean;
  }) => {
    if (isStreaming) return;
    if (!isOnline) {
      setErrorNote('You appear offline. Reconnect to chat with Nexora AI.');
      return;
    }

    const msgText = (opts.text ?? composerText).trim();
    if (!msgText && !opts.nextSpeakerId && !opts.respondToMessageId) return;

    setErrorNote(null);
    setStatusNote(null);
    setIsStreaming(true);
    setStreamingSlots({});

    const controller = new AbortController();
    abortRef.current = controller;
    const modeToUse = opts.modeOverride || (jarvisBridgeEnabled ? 'team' : 'single');

    try {
      const convId = await ensureConversation();
      const outgoingAttachments = opts.skipUserSave ? [] : attachments;
      if (!opts.skipUserSave && opts.text === undefined) {
        setComposerText('');
        setAttachments([]);
      }

      await streamConversationTurn(
        convId,
        {
          message: msgText,
          mode: modeToUse,
          assistantId: nexoraAssistant?.id || 'nexora-ai',
          assistantIds: [
            nexoraAssistant?.id || 'nexora-ai',
            jarvisAssistant?.id || 'jarvis-ultra-pro-max',
          ],
          teamId: bridgeTeam?.id || 'nexora-jarvis-bridge',
          maxRounds: 2,
          attachments: outgoingAttachments,
          skipUserSave: opts.skipUserSave,
          nextSpeakerId: opts.nextSpeakerId,
          respondToMessageId: opts.respondToMessageId,
        },
        {
          onUserMessage: (msg) => {
            setMessages((prev) => [...(Array.isArray(prev) ? prev : []), msg]);
          },
          onConversationUpdated: () => {
            onRefreshAll();
          },
          onAssistantStart: (info) => {
            setStreamingSlots((prev) => ({
              ...prev,
              [info.assistantId]: {
                assistantId: info.assistantId,
                assistantName: info.assistantName,
                roleLabel: info.roleLabel,
                content: '',
                toolInvocations: [],
                roundNumber: info.roundNumber,
              },
            }));
          },
          onAssistantDelta: ({ assistantId, delta }) => {
            setStreamingSlots((prev) => {
              const cur = prev[assistantId];
              if (!cur) return prev;
              return {
                ...prev,
                [assistantId]: { ...cur, content: cur.content + delta },
              };
            });
          },
          onToolEvent: ({ assistantId, record }) => {
            setStreamingSlots((prev) => {
              const cur = prev[assistantId];
              if (!cur) return prev;
              return {
                ...prev,
                [assistantId]: {
                  ...cur,
                  toolInvocations: [...(Array.isArray(cur.toolInvocations) ? cur.toolInvocations : []), record],
                },
              };
            });
          },
          onAssistantDone: (savedMsg) => {
            setStreamingSlots((prev) => {
              const copy = { ...prev };
              if (savedMsg.assistantId) delete copy[savedMsg.assistantId];
              return copy;
            });
            setMessages((prev) => [...(Array.isArray(prev) ? prev : []), savedMsg]);
            if (autoSpeakReplies && savedMsg.content) {
              handleSpeakMessage(savedMsg.id, savedMsg.content);
            }
            if (
              savedMsg.toolInvocations?.some(
                (t) => t.tool === 'propose_file_change' && t.success
              )
            ) {
              onRefreshAll();
            }
          },
          onAssistantError: ({ assistantName, error }) => {
            setErrorNote(`${assistantName}: ${error}`);
          },
          onError: (message) => {
            setErrorNote(message);
          },
          onDone: async () => {
            await loadMessages(convId);
            await onRefreshAll();
          },
        },
        controller.signal
      );
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        setErrorNote(err instanceof Error ? err.message : 'Streaming interrupted.');
      }
    } finally {
      setIsStreaming(false);
      setStreamingSlots({});
      abortRef.current = null;
    }
  };

  const handleStopStream = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setStreamingSlots({});
  };

  const handleNewChat = async () => {
    setErrorNote(null);
    try {
      const created = await studioApi.createConversation({
        title: 'New Nexora Chat',
        mode: jarvisBridgeEnabled ? 'team' : 'single',
        assistantId: nexoraAssistant?.id || 'nexora-ai',
        assistantIds: [
          nexoraAssistant?.id || 'nexora-ai',
          jarvisAssistant?.id || 'jarvis-ultra-pro-max',
        ],
        teamId: bridgeTeam?.id || 'nexora-jarvis-bridge',
        maxRounds: 2,
      });
      setActiveConvId(created.conversation.id);
      setMessages([]);
      setActiveSheet('none');
      await onRefreshAll();
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Failed to start new chat.');
    }
  };

  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    const next: MessageAttachment[] = [];
    for (const f of selected.slice(0, 4)) {
      if (f.size > 150_000) continue;
      const content = await f.text();
      next.push({
        id: crypto.randomUUID(),
        name: f.name,
        content,
        size: f.size,
      });
    }
    setAttachments((prev) => [...prev, ...next]);
    e.target.value = '';
  };

  const handleProjectFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []);
    if (list.length === 0) return;
    setBusySheetAction(true);
    setErrorNote(null);
    try {
      const batch: Array<{ path: string; content: string; source: string }> = [];
      for (const f of list.slice(0, 60)) {
        if (f.size > 300_000) continue;
        const text = await f.text();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rel = (f as any).webkitRelativePath || f.name;
        batch.push({ path: rel, content: text, source: 'upload' });
      }
      await studioApi.uploadFiles(batch);
      setStatusNote(`Uploaded ${batch.length} project file(s).`);
      await onRefreshAll();
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setBusySheetAction(false);
      e.target.value = '';
    }
  };

  const handleToggleVoice = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorNote('Voice input is not supported in this browser.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (evt: any) => {
      const transcript = evt.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setComposerText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    setIsListening(true);
    try {
      rec.start();
    } catch {
      setIsListening(false);
      setErrorNote('Could not start microphone. Check browser mic permissions.');
    }
  };

  const handleCopyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const handleToggleJarvisBridge = (enabled: boolean) => {
    setJarvisBridgeEnabled(enabled);
    try {
      localStorage.setItem(PREF_JARVIS_BRIDGE_KEY, String(enabled));
    } catch {
      // ignore
    }
    setStatusNote(
      enabled
        ? 'JARVIS Ultra Pro Max 2-way talk enabled for chat.'
        : 'Single Nexora AI chat mode active.'
    );
  };

  const handleToggleAutoSpeak = (enabled: boolean) => {
    setAutoSpeakReplies(enabled);
    try {
      localStorage.setItem(PREF_AUTO_SPEAK_KEY, String(enabled));
    } catch {
      // ignore
    }
    if (!enabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
    }
  };

  const handleSpeechRateChange = (rate: number) => {
    setSpeechRate(rate);
    try {
      localStorage.setItem(PREF_SPEECH_RATE_KEY, String(rate));
    } catch {
      // ignore
    }
  };

  const handleQuickSearchRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim() || searchingTool) return;
    setSearchingTool(true);
    setErrorNote(null);
    try {
      const res = await studioApi.quickSearch({
        mode: searchMode,
        query: searchQuery.trim(),
        language: wikiLang,
      });
      const items = Array.isArray(res?.items) ? res.items : [];
      setSearchResults(items);
      if (items.length === 0) {
        setStatusNote('No results found for this query.');
      }
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearchingTool(false);
    }
  };

  const handleRunStaticScan = async () => {
    setRunningDiagnostics(true);
    setErrorNote(null);
    try {
      const res = await studioApi.runStaticDiagnostics();
      setDiagFindings(Array.isArray(res?.findings) ? res.findings : []);
      setDiagScannedCount(res?.scannedFiles ?? 0);
      if (res.note) setStatusNote(res.note);
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Diagnostics scan failed.');
    } finally {
      setRunningDiagnostics(false);
    }
  };

  const handleStartJarvisDialogue = () => {
    const prompt =
      jarvisPromptInput.trim() ||
      'Nexora aur JARVIS aapas mein baat karke batao ki JARVIS AI Ultra Pro Max app ko aur fast aur bug-free kaise banaya jaaye.';
    handleToggleJarvisBridge(true);
    setActiveSheet('none');
    runStream({ text: prompt, modeOverride: 'team' });
  };

  const handleApplyModePreset = (preset: 'core' | 'coder' | 'simple' | 'balanced') => {
    setCtrlModePreset(preset);
    setCtrlSystemPrompt(NEXORA_PRESET_PROMPTS[preset]);
    if (preset === 'core' || preset === 'coder') {
      setCtrlReasoningLevel(preset === 'coder' ? 'XHIGH' : 'HIGH');
      setCtrlTools([
        'code_review',
        'project_search',
        'file_reading',
        'file_creation',
        'code_generation',
        'android_project_analysis',
        'github_integration',
        'wikipedia_search',
        'web_search',
        'website_reading',
      ]);
    } else if (preset === 'simple') {
      setCtrlLanguage('hinglish');
      setCtrlReasoningLevel('MEDIUM');
      setCtrlTools(['wikipedia_search', 'web_search', 'website_reading', 'code_review']);
    } else {
      setCtrlReasoningLevel('HIGH');
    }
  };

  const handleToggleControlTool = (toolId: ToolPermission) => {
    setCtrlTools((prev) =>
      prev.includes(toolId) ? prev.filter((t) => t !== toolId) : [...prev, toolId]
    );
  };

  const handleSaveNexoraControl = async () => {
    if (!nexoraAssistant) return;
    setSavingControl(true);
    setErrorNote(null);
    try {
      await studioApi.updateAssistant(nexoraAssistant.id, {
        languagePreference: ctrlLanguage,
        reasoningLevel: ctrlReasoningLevel,
        systemPrompt: ctrlSystemPrompt.trim() || nexoraAssistant.systemPrompt,
        projectContext: ctrlProjectContext.trim(),
        memoryEnabled: ctrlMemoryEnabled,
        toolPermissions: ctrlTools,
      });
      setStatusNote('Nexora AI brain, reasoning power & tool settings saved.');
      await onRefreshAll();
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Failed to save Nexora settings.');
    } finally {
      setSavingControl(false);
    }
  };

  const handleExportChat = (format: 'txt' | 'json') => {
    if (messages.length === 0) {
      setErrorNote('Current chat has no messages to export.');
      return;
    }
    const content =
      format === 'json'
        ? JSON.stringify({ exportedAt: new Date().toISOString(), messages }, null, 2)
        : messages
            .map(
              (m) =>
                `[${new Date(m.createdAt).toLocaleString()}] ${
                  m.senderType === 'user' ? 'You' : m.assistantName || 'Nexora AI'
                }:\n${m.content}\n`
            )
            .join('\n---\n\n');
    const blob = new Blob([content], {
      type: format === 'json' ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexora-chat-${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusNote(`Exported chat transcript as .${format}.`);
  };

  const handleClearCurrentChat = async () => {
    if (!activeConvId) return;
    try {
      await studioApi.clearConversationMessages(activeConvId);
      setMessages([]);
      setStatusNote('Current chat messages cleared.');
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Failed to clear chat.');
    }
  };

  const handleDownloadEnvTemplate = () => {
    const content = [
      '# JARVIS AI Team Studio - Nexora AI Server Setup',
      '# Place this file as .env in your project root after downloading',
      'GEMINI_API_KEY="MY_GEMINI_API_KEY"',
      '',
      '# Optional: GitHub OAuth credentials for private repo commits',
      'GITHUB_CLIENT_ID=""',
      'GITHUB_CLIENT_SECRET=""',
      'APP_URL="http://localhost:3000"',
      '',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexora-env-template.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusNote('Downloaded .env setup template for post-download deployment.');
  };

  const handleVerifyCloudAndGemini = async () => {
    setCheckingCloud(true);
    setErrorNote(null);
    try {
      const health = await studioApi.getHealth();
      setCloudHealth(health);
      const testRes = await studioApi.testProvider({
        providerId: geminiProvider?.id || 'gemini-official',
        type: 'gemini',
        model: geminiProvider?.defaultModel || health.configuredModel || '',
      });
      setStatusNote(
        `Cloud Server OK (${health.cloudRunService || health.service}) · ${testRes.message}`
      );
      await onRefreshAll();
    } catch (err) {
      setErrorNote(
        err instanceof Error ? err.message : 'Google Cloud server verification failed.'
      );
    } finally {
      setCheckingCloud(false);
    }
  };

  const handleSaveBackendUrlOverride = async (nextUrl: string) => {
    setErrorNote(null);
    const saved = setBackendBaseUrl(nextUrl);
    if (!saved.ok || 'error' in saved) {
      setErrorNote('error' in saved ? saved.error : 'Invalid Cloud Run URL.');
      return;
    }
    setBackendUrlInput(saved.url);
    await handleVerifyCloudAndGemini();
  };

  const handleSyncGitHub = async () => {
    setBusySheetAction(true);
    setErrorNote(null);
    try {
      await studioApi.updateGitHubConfig({
        selectedRepo: repoInput.trim(),
        selectedBranch: branchInput.trim(),
        workingBranch: isMainBranchTarget ? 'grok/team-studio' : workingBranchInput.trim(),
        projectDir: dirInput.trim(),
      });
      const res = await studioApi.importGitHubFiles({
        repo: repoInput.trim(),
        branch: branchInput.trim(),
        dir: dirInput.trim(),
      });
      setStatusNote(`Synced ${res.importedCount} file(s) from ${res.repo} (${res.branch}).`);
      await onRefreshAll();
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'GitHub sync failed.');
    } finally {
      setBusySheetAction(false);
    }
  };

  const handleCommitPatches = async () => {
    if (!approveCommitPush) {
      setErrorNote('Check explicit approval before committing & pushing to GitHub.');
      return;
    }
    setBusySheetAction(true);
    setErrorNote(null);
    setPrResult(null);
    try {
      const res = await studioApi.prepareGitHubCommit({
        workingBranch: workingBranchInput.trim(),
        commitMessage: commitMsg.trim() || 'Nexora AI: Apply approved JARVIS changes',
        createPr,
      });
      setPrResult(res);
      setApproveCommitPush(false);
      const committed = Array.isArray(res?.committedFiles) ? res.committedFiles : [];
      setStatusNote(`Committed ${committed.length} file(s) to ${res.workingBranch}.`);
      await onRefreshAll();
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'GitHub commit failed.');
    } finally {
      setBusySheetAction(false);
    }
  };

  const handleCheckBuilds = async () => {
    setLoadingBuilds(true);
    setErrorNote(null);
    try {
      const info = await studioApi.getGitHubBuilds(repoInput.trim(), workingBranchInput.trim());
      setBuildInfo(info);
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Failed to inspect builds.');
    } finally {
      setLoadingBuilds(false);
    }
  };

  const handleDispatchBuild = async (workflowId: string) => {
    if (!approveWorkflowDispatch) return;
    setBusySheetAction(true);
    try {
      await studioApi.dispatchGitHubBuild({
        repo: repoInput.trim(),
        branch: workingBranchInput.trim(),
        workflowId,
        userApproved: true,
      });
      setApproveWorkflowDispatch(false);
      setStatusNote(`Workflow triggered on ${workingBranchInput}.`);
      await handleCheckBuilds();
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Failed to trigger workflow.');
    } finally {
      setBusySheetAction(false);
    }
  };

  const pendingPatches = patches.filter((p) => p.status === 'pending');
  const approvedUnpushed = patches.filter((p) => p.status === 'approved' && !p.commitSha);
  const isMainBranchTarget =
    workingBranchInput.trim() === 'main' || workingBranchInput.trim() === 'master';

  return (
    <div className="relative flex h-dvh w-full flex-col bg-[#060911] text-slate-100">
      {/* Ultra-Clean Minimal Header */}
      <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#1E2D45] bg-[#0B111E]/95 px-3 backdrop-blur-md sm:px-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#10F5A0]/40 bg-[#10F5A0]/10 text-[#10F5A0]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate font-display text-sm font-bold text-[#10F5A0]">
                Nexora AI
              </div>
              <div className="truncate text-[10px] text-slate-400">
                {jarvisBridgeEnabled
                  ? `JARVIS Bridge Active · ${ctrlReasoningLevel} Power`
                  : geminiProvider?.hasKey
                  ? `Ultra Pro Max · ${ctrlReasoningLevel} Reasoning`
                  : 'Server Key Missing (Check Settings)'}
              </div>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = activeSheet === 'settings' ? 'none' : 'settings';
              setActiveSheet(next);
              if (next === 'settings') {
                studioApi
                  .getAuditTrail()
                  .then((r) => setAuditEntries(Array.isArray(r?.entries) ? r.entries : []))
                  .catch(() => {});
              }
            }}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${
              activeSheet === 'settings'
                ? 'border-[#10F5A0] bg-[#10F5A0]/15 text-[#10F5A0]'
                : 'border-[#1E2D45] bg-[#101829] text-slate-200 hover:border-[#10F5A0]/50'
            }`}
          >
            <Settings className="h-3.5 w-3.5 text-[#10F5A0]" />
            <span>
              Settings{pendingPatches.length > 0 ? ` (${pendingPatches.length})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSheet(activeSheet === 'history' ? 'none' : 'history')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors ${
              activeSheet === 'history'
                ? 'border-[#10F5A0] bg-[#10F5A0]/15 text-[#10F5A0]'
                : 'border-[#1E2D45] bg-[#101829] text-slate-200 hover:border-[#10F5A0]/50'
            }`}
          >
            <History className="h-3.5 w-3.5 text-[#10F5A0]" />
            <span className="hidden sm:inline">Chats</span>
          </button>
        </div>
      </header>

      {/* Status & Error Strips */}
      {(statusNote || errorNote) && (
        <div className="z-10 space-y-1 border-b border-[#1E2D45] bg-[#0B111E] px-4 py-2 text-xs">
          {statusNote && (
            <div className="flex items-center justify-between gap-2 text-[#10F5A0]">
              <span>{statusNote}</span>
              <button onClick={() => setStatusNote(null)} className="underline">
                Dismiss
              </button>
            </div>
          )}
          {errorNote && (
            <div className="flex items-center justify-between gap-2 text-red-300">
              <span>{errorNote}</span>
              <button onClick={() => setErrorNote(null)} className="underline">
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Clean Chat Stream */}
      <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-4">
          {messages.length === 0 && Object.keys(streamingSlots).length === 0 ? (
            <div className="mt-10 rounded-2xl border border-[#1E2D45] bg-[#0B111E] p-6 text-center sm:p-8">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#10F5A0]/40 bg-[#10F5A0]/10 text-[#10F5A0]">
                <Sparkles className="h-6 w-6" />
              </div>
              <h1 className="mt-4 font-display text-xl font-bold text-slate-100">
                Namaste! Main Nexora AI hoon
              </h1>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-400 sm:text-sm">
                Hindi, Hinglish, ya English mein seedha baat karein. Wikipedia, Web Search, JARVIS Talk, GitHub aur extra tools ab{' '}
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab('tools');
                    setActiveSheet('settings');
                  }}
                  className="font-semibold text-[#10F5A0] underline"
                >
                  Settings
                </button>{' '}
                mein safely rakhe gaye hain.
              </p>
            </div>
          ) : (
            <>
              {messages.map((m) => {
                const isUser = m.senderType === 'user';
                const isJarvis =
                  m.assistantId === 'jarvis-ultra-pro-max' ||
                  m.assistantName.toLowerCase().includes('jarvis');
                const touchedFiles = new Set(
                  (m.toolInvocations || []).flatMap((t) => t.filesTouched || [])
                );
                const messagePatches = patches.filter(
                  (p) =>
                    !isUser &&
                    (touchedFiles.has(p.filePath) ||
                      (m.toolInvocations || []).some(
                        (t) => t.tool === 'propose_file_change' && t.input === p.filePath
                      ))
                );

                return (
                  <div
                    key={m.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[92%] rounded-2xl border p-3.5 sm:max-w-[82%] sm:p-4 ${
                        isUser
                          ? 'border-[#10F5A0]/40 bg-[#101829] text-slate-100'
                          : isJarvis
                          ? 'border-sky-400/40 bg-[#0B111E] text-slate-100'
                          : 'border-[#1E2D45] bg-[#0B111E] text-slate-100'
                      }`}
                    >
                      {/* Speaker Header */}
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-semibold ${
                              isUser
                                ? 'text-[#10F5A0]'
                                : isJarvis
                                ? 'text-sky-300'
                                : 'text-[#10F5A0]'
                            }`}
                          >
                            {isUser ? 'You' : m.assistantName || 'Nexora AI'}
                          </span>
                          {m.roundNumber && (
                            <span className="font-mono text-[10px] text-sky-300">
                              · Round {m.roundNumber}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-slate-500">
                          {new Date(m.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      {/* Tool Invocations Used */}
                      {m.toolInvocations && m.toolInvocations.length > 0 && (
                        <div className="mb-2.5 space-y-1">
                          {m.toolInvocations.map((t, idx) => (
                            <div
                              key={idx}
                              className="flex items-start gap-2 rounded-lg border border-[#1E2D45] bg-[#060911] px-2.5 py-1.5 text-[11px]"
                            >
                              <Wrench className="mt-0.5 h-3 w-3 shrink-0 text-[#10F5A0]" />
                              <div className="min-w-0 flex-1">
                                <span className="font-mono font-semibold text-slate-200">
                                  {t.tool}
                                </span>
                                <span className="text-slate-400"> — {t.summary}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Attachments */}
                      {m.attachments && m.attachments.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {m.attachments.map((att) => (
                            <span
                              key={att.id}
                              className="rounded-md border border-[#1E2D45] bg-[#060911] px-2 py-0.5 font-mono text-[11px] text-slate-300"
                            >
                              {att.name}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Message Content */}
                      <MessageMarkdown content={m.content} />

                      {/* Inline Code Diffs Generated During This Message */}
                      {messagePatches.length > 0 && (
                        <div className="mt-3 space-y-2.5 border-t border-[#1E2D45] pt-3">
                          {messagePatches.map((p) => {
                            const diffLines = computeLineDiff(
                              p.originalContent,
                              p.proposedContent
                            );
                            return (
                              <div
                                key={p.id}
                                className="space-y-2 rounded-xl border border-[#10F5A0]/35 bg-[#060911] p-3"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="truncate font-mono text-xs font-semibold text-[#10F5A0]">
                                      {p.filePath}
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      {p.summary} · {p.status}
                                      {p.commitSha ? ` · SHA ${p.commitSha.slice(0, 7)}` : ''}
                                    </div>
                                  </div>
                                  {p.status === 'pending' && (
                                    <div className="flex gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          studioApi
                                            .approvePatch(p.id)
                                            .then(onRefreshAll)
                                            .catch((err) =>
                                              setErrorNote(
                                                err instanceof Error ? err.message : 'Approve failed.'
                                              )
                                            )
                                        }
                                        className="rounded-lg bg-[#10F5A0] px-2.5 py-1 text-[11px] font-semibold text-[#060911]"
                                      >
                                        Approve Diff
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          studioApi
                                            .rejectPatch(p.id)
                                            .then(onRefreshAll)
                                            .catch((err) =>
                                              setErrorNote(
                                                err instanceof Error ? err.message : 'Reject failed.'
                                              )
                                            )
                                        }
                                        className="rounded-lg border border-[#1E2D45] px-2.5 py-1 text-[11px] text-red-300"
                                      >
                                        Reject
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <div className="max-h-48 overflow-auto rounded-lg border border-[#1E2D45] bg-[#04070D] p-2 font-mono text-[10px] leading-relaxed">
                                  {diffLines.map((line, idx) => (
                                    <div
                                      key={idx}
                                      className={`whitespace-pre px-1 ${
                                        line.type === 'add'
                                          ? 'bg-[#10F5A0]/10 text-[#10F5A0]'
                                          : line.type === 'remove'
                                          ? 'bg-red-500/15 text-red-300'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      <span className="mr-1.5 select-none opacity-60">
                                        {line.type === 'add'
                                          ? '+'
                                          : line.type === 'remove'
                                          ? '-'
                                          : ' '}
                                      </span>
                                      {line.text}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Verified Sources */}
                      {m.sources && m.sources.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#1E2D45] pt-2">
                          {m.sources.map((s, idx) => {
                            const safeUri = toSafeExternalUrl(s.uri);
                            if (!safeUri) return null;
                            return (
                              <a
                                key={`${safeUri}-${idx}`}
                                href={safeUri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-md border border-[#1E2D45] bg-[#060911] px-2 py-1 text-[11px] text-[#10F5A0] hover:border-[#10F5A0]"
                              >
                                <Globe className="h-3 w-3 shrink-0" />
                                <span className="max-w-[180px] truncate">{s.title || safeUri}</span>
                                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                              </a>
                            );
                          })}
                        </div>
                      )}

                      {/* Clean Message Actions */}
                      <div className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-[#1E2D45]/70 pt-2 text-[11px] text-slate-400">
                        <button
                          type="button"
                          onClick={() => handleCopyText(m.id, m.content)}
                          className="inline-flex items-center gap-1 hover:text-slate-200"
                        >
                          {copiedId === m.id ? (
                            <Check className="h-3 w-3 text-[#10F5A0]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedId === m.id ? 'Copied' : 'Copy'}
                        </button>

                        {!isUser && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSpeakMessage(m.id, m.content)}
                              className="inline-flex items-center gap-1 hover:text-slate-200"
                            >
                              {speakingMsgId === m.id ? (
                                <VolumeX className="h-3 w-3 text-[#10F5A0]" />
                              ) : (
                                <Volume2 className="h-3 w-3" />
                              )}
                              {speakingMsgId === m.id ? 'Stop' : 'Listen'}
                            </button>

                            {jarvisBridgeEnabled && (
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() =>
                                  runStream({
                                    modeOverride: 'team',
                                    nextSpeakerId: isJarvis
                                      ? nexoraAssistant?.id || 'nexora-ai'
                                      : jarvisAssistant?.id || 'jarvis-ultra-pro-max',
                                    respondToMessageId: m.id,
                                    skipUserSave: true,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 disabled:opacity-40"
                              >
                                <Bot className="h-3 w-3" />
                                {isJarvis ? 'Ask Nexora to Reply' : 'Ask JARVIS to Reply'}
                              </button>
                            )}
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            studioApi
                              .deleteMessage(m.id)
                              .then((r) =>
                                setMessages(Array.isArray(r?.messages) ? r.messages : [])
                              )
                              .catch((err) =>
                                setErrorNote(
                                  err instanceof Error ? err.message : 'Failed to delete message.'
                                )
                              )
                          }
                          className="ml-auto hover:text-red-400"
                          aria-label="Delete message"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Live Streaming Bubbles */}
              {Object.values(streamingSlots).map((slot) => {
                const isJarvisSlot = slot.assistantId === 'jarvis-ultra-pro-max';
                return (
                  <div key={slot.assistantId} className="flex justify-start">
                    <div
                      className={`max-w-[92%] rounded-2xl border p-3.5 sm:max-w-[82%] sm:p-4 ${
                        isJarvisSlot
                          ? 'border-sky-400/50 bg-[#0B111E]'
                          : 'border-[#10F5A0]/50 bg-[#0B111E]'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center gap-2 text-[11px]">
                        <RefreshCw className="h-3 w-3 animate-spin text-[#10F5A0]" />
                        <span
                          className={`font-semibold ${
                            isJarvisSlot ? 'text-sky-300' : 'text-[#10F5A0]'
                          }`}
                        >
                          {slot.assistantName}
                        </span>
                      </div>

                      {Array.isArray(slot.toolInvocations) && slot.toolInvocations.length > 0 && (
                        <div className="mb-2 space-y-1">
                          {slot.toolInvocations.map((t, i) => (
                            <div
                              key={i}
                              className="rounded-lg border border-[#1E2D45] bg-[#060911] px-2.5 py-1 text-[11px] text-slate-300"
                            >
                              <span className="font-mono text-[#10F5A0]">{t.tool}</span>: {t.summary}
                            </div>
                          ))}
                        </div>
                      )}

                      {slot.content ? (
                        <MessageMarkdown content={slot.content} />
                      ) : (
                        <div className="text-xs leading-relaxed text-slate-300 sm:text-sm">
                          Soch rahi hoon...
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Inline Banner Only When Approved Code Diffs Ready */}
      {approvedUnpushed.length > 0 && (
        <div className="border-t border-[#10F5A0]/30 bg-[#0B111E] px-4 py-2 text-xs">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
            <span className="text-[#10F5A0]">
              {approvedUnpushed.length} approved diff(s) ready in Settings.
            </span>
            <button
              type="button"
              onClick={() => {
                setSettingsTab('github');
                setActiveSheet('settings');
              }}
              className="rounded-lg bg-[#10F5A0] px-3 py-1 text-[11px] font-semibold text-[#060911]"
            >
              Open GitHub in Settings
            </button>
          </div>
        </div>
      )}

      {/* Simple, Pure Chat Composer */}
      <div className="shrink-0 border-t border-[#1E2D45] bg-[#0B111E] px-3 py-3 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-2">
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2D45] bg-[#060911] px-2.5 py-1 font-mono text-[11px] text-slate-200"
                >
                  {att.name}
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                    }
                    className="text-slate-400 hover:text-red-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={handleToggleVoice}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                isListening
                  ? 'border-[#10F5A0] bg-[#10F5A0]/20 text-[#10F5A0]'
                  : 'border-[#1E2D45] bg-[#060911] text-slate-300 hover:text-white'
              }`}
              aria-label="Voice input"
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => attachInputRef.current?.click()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#1E2D45] bg-[#060911] text-slate-300 hover:text-white"
              aria-label="Attach file"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <input
              ref={attachInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handleAttachFiles}
            />

            <textarea
              rows={1}
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  runStream({});
                }
              }}
              placeholder="Nexora AI se kuch bhi poochho..."
              className="max-h-36 min-h-[44px] flex-1 resize-none rounded-xl border border-[#1E2D45] bg-[#060911] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-[#10F5A0] focus:outline-none"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={handleStopStream}
                className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-red-500/50 bg-red-500/20 px-4 text-xs font-semibold text-red-200"
              >
                <Square className="h-3.5 w-3.5" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => runStream({})}
                disabled={!composerText.trim() && attachments.length === 0}
                className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#10F5A0] px-4 text-xs font-semibold text-[#060911] hover:bg-[#0AD48A] disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* UNIFIED SETTINGS DRAWER (ALL MOVED TOOLS + NEW WORKING FEATURES) */}
      {activeSheet === 'settings' && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-2xl flex-col border-l border-[#1E2D45] bg-[#0B111E]">
            {/* Settings Header */}
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#1E2D45] px-5">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-100">
                <Settings className="h-4 w-4 text-[#10F5A0]" />
                Settings &amp; All Features
              </div>
              <button
                onClick={() => setActiveSheet('none')}
                className="p-2 text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Settings Tabs */}
            <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#1E2D45] bg-[#060911] p-2 text-[11px] font-semibold">
              {(
                [
                  { id: 'tools', label: 'Tools & Search' },
                  { id: 'agent', label: 'Coding Agent' },
                  { id: 'brain', label: 'AI Brain' },
                  { id: 'github', label: 'GitHub & Code' },
                  { id: 'security', label: 'Backup & Key' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSettingsTab(tab.id)}
                  className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-xl px-3 py-1.5 transition-colors ${
                    settingsTab === tab.id
                      ? 'bg-[#10F5A0] text-[#060911]'
                      : 'text-slate-300 hover:bg-[#101829]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Settings Tab Body */}
            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
              {/* TAB 1: MOVED TOOLS & SEARCH (Wikipedia, Web Search, JARVIS Bridge, ChatGPT) */}
              {settingsTab === 'tools' && (
                <>
                  {/* Instant Live Wikipedia & Web Search */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-slate-100">
                        <Search className="h-4 w-4 text-[#10F5A0]" />
                        Wikipedia &amp; Live Web Search
                      </div>
                      <div className="inline-flex rounded-lg border border-[#1E2D45] bg-[#0B111E] p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setSearchMode('wikipedia')}
                          className={`rounded-md px-2.5 py-1 ${
                            searchMode === 'wikipedia'
                              ? 'bg-[#10F5A0] font-semibold text-[#060911]'
                              : 'text-slate-300'
                          }`}
                        >
                          Wikipedia
                        </button>
                        <button
                          type="button"
                          onClick={() => setSearchMode('web')}
                          className={`rounded-md px-2.5 py-1 ${
                            searchMode === 'web'
                              ? 'bg-[#10F5A0] font-semibold text-[#060911]'
                              : 'text-slate-300'
                          }`}
                        >
                          Web Search
                        </button>
                      </div>
                    </div>

                    {searchMode === 'wikipedia' && (
                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span>Language:</span>
                        <button
                          type="button"
                          onClick={() => setWikiLang('en')}
                          className={`rounded-md border px-2 py-0.5 ${
                            wikiLang === 'en'
                              ? 'border-[#10F5A0] text-[#10F5A0]'
                              : 'border-[#1E2D45]'
                          }`}
                        >
                          English
                        </button>
                        <button
                          type="button"
                          onClick={() => setWikiLang('hi')}
                          className={`rounded-md border px-2 py-0.5 ${
                            wikiLang === 'hi'
                              ? 'border-[#10F5A0] text-[#10F5A0]'
                              : 'border-[#1E2D45]'
                          }`}
                        >
                          Hindi
                        </button>
                      </div>
                    )}

                    <form onSubmit={handleQuickSearchRun} className="flex gap-2">
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={
                          searchMode === 'wikipedia'
                            ? 'Search Wikipedia topic...'
                            : 'Search anything on the live web...'
                        }
                        className="min-h-[40px] flex-1 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-slate-100 focus:border-[#10F5A0] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={searchingTool || !searchQuery.trim()}
                        className="min-h-[40px] rounded-xl bg-[#10F5A0] px-4 font-semibold text-[#060911] disabled:opacity-45"
                      >
                        {searchingTool ? 'Searching...' : 'Search'}
                      </button>
                    </form>

                    {searchResults.length > 0 && (
                      <div className="space-y-2 border-t border-[#1E2D45] pt-3">
                        {searchResults.map((item, idx) => {
                          const safeUrl = toSafeExternalUrl(item.url);
                          return (
                            <div
                              key={idx}
                              className="space-y-1 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3"
                            >
                              {safeUrl ? (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-[#10F5A0] hover:underline"
                                >
                                  {item.title}
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                              ) : (
                                <div className="font-semibold text-slate-200">{item.title}</div>
                              )}
                              <p className="text-[11px] leading-relaxed text-slate-300">
                                {item.snippet}
                              </p>
                            </div>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => {
                            const q = searchResults
                              .map((r) => `- ${r.title}: ${r.snippet} (${r.url})`)
                              .join('\n');
                            setActiveSheet('none');
                            runStream({
                              text: `Explain these ${searchMode} results in simple Hinglish:\n${q}`,
                              modeOverride: 'single',
                            });
                          }}
                          className="rounded-xl border border-[#10F5A0]/40 bg-[#101829] px-3 py-1.5 text-[11px] font-semibold text-[#10F5A0]"
                        >
                          Send Results to Nexora Chat
                        </button>
                      </div>
                    )}
                  </div>

                  {/* JARVIS Ultra Pro Max 2-Way Bridge */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-slate-100">
                        <Bot className="h-4 w-4 text-sky-300" />
                        JARVIS Ultra Pro Max Bridge
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-[11px]">
                        <input
                          type="checkbox"
                          checked={jarvisBridgeEnabled}
                          onChange={(e) => handleToggleJarvisBridge(e.target.checked)}
                          className="h-4 w-4 accent-[#10F5A0]"
                        />
                        <span className={jarvisBridgeEnabled ? 'text-[#10F5A0]' : 'text-slate-400'}>
                          {jarvisBridgeEnabled ? 'Enabled' : 'Off'}
                        </span>
                      </label>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Jab chahein tabhi Nexora AI aur JARVIS Ultra Pro Max ko aapas mein baat karwayein.
                    </p>
                    <input
                      type="text"
                      value={jarvisPromptInput}
                      onChange={(e) => setJarvisPromptInput(e.target.value)}
                      placeholder="Topic for Nexora ↔ JARVIS (optional)..."
                      className="min-h-[40px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleStartJarvisDialogue}
                      className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/15 px-4 font-semibold text-sky-200"
                    >
                      <Bot className="h-4 w-4" />
                      Start Nexora ↔ JARVIS Talk
                    </button>
                  </div>

                  {/* ChatGPT External Search Handoff */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center gap-2 font-semibold text-slate-100">
                      <Globe className="h-4 w-4 text-sky-300" />
                      ChatGPT Search Shortcut
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={chatgptQuery}
                        onChange={(e) => setChatgptQuery(e.target.value)}
                        placeholder="Ask or search on ChatGPT..."
                        className="min-h-[40px] flex-1 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-slate-100"
                      />
                      <a
                        href={`https://chatgpt.com/?q=${encodeURIComponent(
                          chatgptQuery.trim() || 'Help me improve my JARVIS AI Android app'
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#1E2D45] bg-[#101829] px-3.5 font-semibold text-sky-300"
                      >
                        Open
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                  {/* Ultra Pro Max Quick Power Missions */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center gap-2 font-semibold text-slate-100">
                      <Zap className="h-4 w-4 text-[#10F5A0]" />
                      Ultra Pro Max Quick Missions
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {ULTRA_MAX_MISSIONS.map((mission) => (
                        <button
                          key={mission.title}
                          type="button"
                          onClick={() => {
                            if (mission.mode === 'team') handleToggleJarvisBridge(true);
                            setActiveSheet('none');
                            runStream({
                              text: mission.prompt,
                              modeOverride: mission.mode,
                            });
                          }}
                          className="rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3 text-left transition-colors hover:border-[#10F5A0]/50 hover:bg-[#101829]"
                        >
                          <div className="text-xs font-semibold text-[#10F5A0]">
                            {mission.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {mission.subtitle}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* TAB 2: JARVIS AI SUPPORT CODING AGENT */}
              {settingsTab === 'agent' && (
                <CodingAgentPanel
                  repoInput={repoInput}
                  branchInput={branchInput}
                  workingBranchInput={workingBranchInput}
                  githubStatus={githubStatus}
                  onRefreshAll={onRefreshAll}
                  onNotify={(msg) => setStatusNote(msg)}
                  onError={(msg) => setErrorNote(msg)}
                />
              )}

              {/* TAB 3: AI BRAIN, REASONING, VOICE TTS & MEMORY VAULT */}
              {settingsTab === 'brain' && (
                <>
                  {/* Working Voice Auto-Speak & Speed */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-slate-100">
                        <Volume2 className="h-4 w-4 text-[#10F5A0]" />
                        Voice Mode (Auto-Speak AI Replies)
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-[11px]">
                        <input
                          type="checkbox"
                          checked={autoSpeakReplies}
                          onChange={(e) => handleToggleAutoSpeak(e.target.checked)}
                          className="h-4 w-4 accent-[#10F5A0]"
                        />
                        <span className={autoSpeakReplies ? 'text-[#10F5A0]' : 'text-slate-400'}>
                          {autoSpeakReplies ? 'On' : 'Off'}
                        </span>
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="text-slate-400">Speed:</span>
                        {[
                          { rate: 0.9, label: 'Slow' },
                          { rate: 1, label: 'Normal' },
                          { rate: 1.2, label: 'Fast' },
                        ].map((opt) => (
                          <button
                            key={opt.rate}
                            type="button"
                            onClick={() => handleSpeechRateChange(opt.rate)}
                            className={`rounded-lg border px-2.5 py-1 ${
                              speechRate === opt.rate
                                ? 'border-[#10F5A0] bg-[#10F5A0]/15 text-[#10F5A0]'
                                : 'border-[#1E2D45] bg-[#0B111E] text-slate-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleSpeakMessage(
                            'voice-test',
                            'Namaste! Nexora AI voice assistant ab ready hai.'
                          )
                        }
                        className="rounded-lg border border-[#1E2D45] bg-[#101829] px-3 py-1 text-[11px] text-slate-200"
                      >
                        Test Voice
                      </button>
                    </div>
                  </div>

                  {/* Nexora AI Personality, Memory & Tool Permissions */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100">
                        Nexora AI Behavior &amp; Memory
                      </span>
                      <label className="flex cursor-pointer items-center gap-2 text-[11px]">
                        <input
                          type="checkbox"
                          checked={ctrlMemoryEnabled}
                          onChange={(e) => setCtrlMemoryEnabled(e.target.checked)}
                          className="h-4 w-4 accent-[#10F5A0]"
                        />
                        <span className="text-slate-300">Remember Memory</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(
                        [
                          { id: 'core', label: 'Core Identity' },
                          { id: 'coder', label: 'Ultra Pro Coder' },
                          { id: 'simple', label: 'Simple Hinglish' },
                          { id: 'balanced', label: 'Balanced' },
                        ] as const
                      ).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleApplyModePreset(p.id)}
                          className={`min-h-[40px] rounded-xl border px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                            ctrlModePreset === p.id
                              ? 'border-[#10F5A0] bg-[#10F5A0]/15 text-[#10F5A0]'
                              : 'border-[#1E2D45] bg-[#0B111E] text-slate-300'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-slate-400">
                        <Cpu className="h-3.5 w-3.5 text-[#10F5A0]" />
                        <span>Reasoning Power Level</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {(
                          [
                            { id: 'LOW', label: 'Fast' },
                            { id: 'MEDIUM', label: 'Balanced' },
                            { id: 'HIGH', label: 'Pro' },
                            { id: 'XHIGH', label: 'Ultra Max' },
                          ] as const
                        ).map((lvl) => (
                          <button
                            key={lvl.id}
                            type="button"
                            onClick={() => setCtrlReasoningLevel(lvl.id)}
                            className={`min-h-[38px] rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                              ctrlReasoningLevel === lvl.id
                                ? 'border-[#10F5A0] bg-[#10F5A0]/15 text-[#10F5A0]'
                                : 'border-[#1E2D45] bg-[#0B111E] text-slate-300'
                            }`}
                          >
                            {lvl.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-slate-400">Language Style</span>
                      <select
                        value={ctrlLanguage}
                        onChange={(e) => setCtrlLanguage(e.target.value as LanguagePreference)}
                        className="min-h-[40px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-slate-100"
                      >
                        <option value="hinglish">Hinglish (Easy Mix)</option>
                        <option value="hindi">Hindi (Devanagari)</option>
                        <option value="english">English</option>
                        <option value="auto">Auto (Match My Message)</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-slate-400">System Instructions</span>
                      <textarea
                        rows={3}
                        value={ctrlSystemPrompt}
                        onChange={(e) => setCtrlSystemPrompt(e.target.value)}
                        className="w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3 text-slate-100 focus:border-[#10F5A0] focus:outline-none"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-slate-400">Project Context Notes</span>
                      <textarea
                        rows={2}
                        value={ctrlProjectContext}
                        onChange={(e) => setCtrlProjectContext(e.target.value)}
                        className="w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3 text-slate-100 focus:border-[#10F5A0] focus:outline-none"
                      />
                    </label>

                    <div className="space-y-1.5">
                      <div className="text-slate-400">Enabled AI Tools</div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {ALL_NEXORA_TOOLS.map((t) => {
                          const active = ctrlTools.includes(t.id);
                          return (
                            <label
                              key={t.id}
                              className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 ${
                                active
                                  ? 'border-[#10F5A0]/40 bg-[#101829]'
                                  : 'border-[#1E2D45] bg-[#0B111E]'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={active}
                                onChange={() => handleToggleControlTool(t.id)}
                                className="mt-0.5 h-3.5 w-3.5 accent-[#10F5A0]"
                              />
                              <div className="min-w-0">
                                <div className="font-medium text-slate-100">{t.label}</div>
                                <div className="text-[10px] text-slate-400">{t.hint}</div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleSaveNexoraControl}
                      disabled={savingControl || !nexoraAssistant}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#10F5A0] px-4 font-semibold text-[#060911] disabled:opacity-45"
                    >
                      <Check className="h-4 w-4" />
                      {savingControl ? 'Saving...' : 'Save AI Settings'}
                    </button>
                  </div>

                  {/* Interactive Memory Vault & Chat Summarizer */}
                  <MemoryVaultPanel
                    memory={memory}
                    activeConvId={activeConvId}
                    onRefreshAll={onRefreshAll}
                    onNotify={(msg) => setStatusNote(msg)}
                    onError={(msg) => setErrorNote(msg)}
                  />
                </>
              )}

              {/* TAB 3: GITHUB, PROJECT FILES & INSTANT DIAGNOSTICS */}
              {settingsTab === 'github' && (
                <>
                  {/* GitHub Connection */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 font-semibold text-slate-100">
                          <FolderGit2 className="h-4 w-4 text-[#10F5A0]" />
                          GitHub OAuth Connection
                        </div>
                        <div className="text-slate-400">
                          {githubStatus?.connected
                            ? `Connected as @${githubStatus.username || 'authorized'} (${githubStatus.authMethod.toUpperCase()})`
                            : 'Not connected yet.'}
                        </div>
                      </div>
                      {githubStatus?.connected ? (
                        <button
                          onClick={() =>
                            studioApi
                              .disconnectGitHub()
                              .then(onRefreshAll)
                              .catch((err) =>
                                setErrorNote(
                                  err instanceof Error ? err.message : 'Failed to disconnect GitHub.'
                                )
                              )
                          }
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-950/30 px-3 text-red-200"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          Disconnect
                        </button>
                      ) : toSafeExternalUrl(githubAuthUrl) ? (
                        <a
                          href={toSafeExternalUrl(githubAuthUrl) || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#10F5A0] px-3.5 font-semibold text-[#060911]"
                        >
                          Connect GitHub
                        </a>
                      ) : (
                        <span className="rounded-lg border border-amber-400/40 bg-amber-950/30 px-2.5 py-1 text-[11px] font-medium text-amber-200">
                          OAuth Setup Needed
                        </span>
                      )}
                    </div>

                    {!githubStatus?.oauthConfigured && !githubStatus?.connected && (
                      <div className="space-y-1.5 rounded-xl border border-amber-400/40 bg-amber-950/25 p-3 text-amber-100">
                        <div className="font-semibold text-amber-200">
                          GitHub OAuth Callback URL
                        </div>
                        <div className="text-[11px] text-amber-100/90">
                          Private repos &amp; push ke liye server environment mein{' '}
                          <span className="font-mono">GITHUB_CLIENT_ID</span> aur{' '}
                          <span className="font-mono">GITHUB_CLIENT_SECRET</span> add karein. Public repo sync bina OAuth ke bhi neeche chalega.
                        </div>
                        <div className="break-all font-mono text-[10px] text-amber-200">
                          {LIVE_OAUTH_CALLBACK}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="space-y-1">
                        <span className="text-slate-400">Repository</span>
                        {repos.length > 0 ? (
                          <select
                            value={repoInput}
                            onChange={(e) => setRepoInput(e.target.value)}
                            className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 font-mono text-slate-100"
                          >
                            <option value="ganpatpurimnagar-hub/Jarvis-pro">
                              ganpatpurimnagar-hub/Jarvis-pro
                            </option>
                            {repos.map((r) => (
                              <option key={r.fullName} value={r.fullName}>
                                {r.fullName}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={repoInput}
                            onChange={(e) => setRepoInput(e.target.value)}
                            className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 font-mono text-slate-100"
                          />
                        )}
                      </label>

                      <label className="space-y-1">
                        <span className="text-slate-400">Base Branch</span>
                        {branches.length > 0 ? (
                          <select
                            value={branchInput}
                            onChange={(e) => setBranchInput(e.target.value)}
                            className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 font-mono text-slate-100"
                          >
                            {branches.map((b) => (
                              <option key={b.name} value={b.name}>
                                {b.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={branchInput}
                            onChange={(e) => setBranchInput(e.target.value)}
                            className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 font-mono text-slate-100"
                          />
                        )}
                      </label>

                      <label className="space-y-1">
                        <span className="text-slate-400">Work Branch (main blocked)</span>
                        <input
                          type="text"
                          value={workingBranchInput}
                          onChange={(e) => setWorkingBranchInput(e.target.value)}
                          className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 font-mono text-slate-100"
                        />
                      </label>

                      <label className="space-y-1">
                        <span className="text-slate-400">Folder Scope</span>
                        <input
                          type="text"
                          value={dirInput}
                          onChange={(e) => setDirInput(e.target.value)}
                          className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 font-mono text-slate-100"
                        />
                      </label>
                    </div>

                    {isMainBranchTarget && (
                      <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-950/30 p-2.5 text-red-200">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
                        Direct commits to main/master are blocked.
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleSyncGitHub}
                        disabled={busySheetAction}
                        className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-[#10F5A0] px-4 font-semibold text-[#060911]"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${busySheetAction ? 'animate-spin' : ''}`}
                        />
                        Sync Repo Files
                      </button>
                      <button
                        type="button"
                        onClick={handleCheckBuilds}
                        disabled={loadingBuilds}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#1E2D45] bg-[#101829] px-3.5 text-slate-200"
                      >
                        <Hammer className="h-3.5 w-3.5 text-[#10F5A0]" />
                        {loadingBuilds ? 'Checking...' : 'Check APK Builds'}
                      </button>
                    </div>

                    {buildInfo && (
                      <div className="space-y-2 border-t border-[#1E2D45] pt-3">
                        {buildInfo.error && (
                          <div className="text-amber-200">{buildInfo.error}</div>
                        )}
                        {Array.isArray(buildInfo.workflows) && buildInfo.workflows.length > 0 && (
                          <div className="space-y-2">
                            <label className="flex items-center gap-2 text-slate-200">
                              <input
                                type="checkbox"
                                checked={approveWorkflowDispatch}
                                onChange={(e) => setApproveWorkflowDispatch(e.target.checked)}
                                className="h-4 w-4 accent-[#10F5A0]"
                              />
                              Approve triggering workflow on {workingBranchInput}
                            </label>
                            {buildInfo.workflows.map((wf) => (
                              <div
                                key={wf.id}
                                className="flex items-center justify-between gap-2 rounded-lg bg-[#0B111E] p-2.5"
                              >
                                <span className="truncate text-slate-200">{wf.name}</span>
                                <button
                                  type="button"
                                  onClick={() => handleDispatchBuild(String(wf.id))}
                                  disabled={!approveWorkflowDispatch || isMainBranchTarget}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#10F5A0] px-2.5 py-1 font-semibold text-[#060911] disabled:opacity-40"
                                >
                                  <Play className="h-3 w-3" />
                                  Run
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        {(Array.isArray(buildInfo.runs) ? buildInfo.runs : []).map((run) => {
                          const safeRunUrl = toSafeExternalUrl(run.htmlUrl);
                          return (
                            <div key={run.id} className="space-y-1 rounded-lg bg-[#0B111E] p-2.5">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-slate-100">
                                  {run.name} · {run.conclusion || run.status}
                                </span>
                                {safeRunUrl && (
                                  <a
                                    href={safeRunUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#10F5A0] underline"
                                  >
                                    Logs
                                  </a>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400">{run.plainSummary}</div>
                              {run.conclusion === 'success' &&
                                (Array.isArray(run.artifacts) ? run.artifacts : []).map((art) => {
                                  const safeArtUrl = toSafeExternalUrl(art.downloadUrl);
                                  if (!safeArtUrl) return null;
                                  return (
                                    <a
                                      key={art.id}
                                      href={safeArtUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[#10F5A0] underline"
                                    >
                                      <Download className="h-3 w-3" />
                                      {art.name}
                                    </a>
                                  );
                                })}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Commit Approved Diffs */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-100">
                        Commit Approved Diffs ({approvedUnpushed.length} ready)
                      </span>
                      <GitBranch className="h-4 w-4 text-[#10F5A0]" />
                    </div>
                    <input
                      type="text"
                      value={commitMsg}
                      onChange={(e) => setCommitMsg(e.target.value)}
                      placeholder="Commit message"
                      className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-slate-100"
                    />
                    <label className="flex items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={createPr}
                        onChange={(e) => setCreatePr(e.target.checked)}
                        className="h-4 w-4 accent-[#10F5A0]"
                      />
                      Open Pull Request against {branchInput}
                    </label>
                    <label className="flex items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={approveCommitPush}
                        onChange={(e) => setApproveCommitPush(e.target.checked)}
                        className="h-4 w-4 accent-[#10F5A0]"
                      />
                      I approve committing to feature branch {workingBranchInput}
                    </label>
                    <button
                      type="button"
                      onClick={handleCommitPatches}
                      disabled={
                        busySheetAction ||
                        approvedUnpushed.length === 0 ||
                        !approveCommitPush ||
                        isMainBranchTarget
                      }
                      className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-[#10F5A0]/50 bg-[#10F5A0]/15 px-4 font-semibold text-[#10F5A0] disabled:opacity-40"
                    >
                      <GitPullRequest className="h-4 w-4" />
                      Commit &amp; Push Changes
                    </button>
                    {prResult && (
                      <div className="space-y-1 rounded-xl border border-[#10F5A0]/40 bg-[#0B111E] p-3 text-slate-200">
                        <div>Committed to {prResult.workingBranch}</div>
                        {toSafeExternalUrl(prResult.prUrl) && (
                          <a
                            href={toSafeExternalUrl(prResult.prUrl) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#10F5A0] underline"
                          >
                            Open Pull Request <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Project Files, Static Bug Scanner & Diffs */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-slate-100">
                        <FileCode2 className="h-4 w-4 text-[#10F5A0]" />
                        Project Files &amp; Instant Bug Scan ({files.length})
                      </div>
                      <button
                        type="button"
                        onClick={handleRunStaticScan}
                        disabled={runningDiagnostics}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#10F5A0] px-3 py-1.5 text-[11px] font-semibold text-[#060911]"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {runningDiagnostics ? 'Scanning...' : 'Scan Code Now'}
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => uploadFileInputRef.current?.click()}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-slate-200"
                      >
                        <Upload className="h-3.5 w-3.5 text-[#10F5A0]" />
                        Upload Files
                      </button>
                      <button
                        type="button"
                        onClick={() => uploadFolderInputRef.current?.click()}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-slate-200"
                      >
                        <FolderUp className="h-3.5 w-3.5 text-[#10F5A0]" />
                        Upload Folder
                      </button>
                      <input
                        ref={uploadFileInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={handleProjectFilesUpload}
                      />
                      <input
                        ref={uploadFolderInputRef}
                        type="file"
                        multiple
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        {...({ webkitdirectory: '' } as any)}
                        className="hidden"
                        onChange={handleProjectFilesUpload}
                      />
                    </div>

                    {diagScannedCount !== null && (
                      <div className="space-y-1.5 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3">
                        <div className="font-semibold text-[#10F5A0]">
                          Static Scan Complete: {diagScannedCount} file(s), {diagFindings.length} issue(s)
                        </div>
                        {diagFindings.slice(0, 10).map((f, idx) => (
                          <div key={idx} className="text-[11px] text-slate-300">
                            <span className="font-mono text-amber-300">
                              [{f.severity.toUpperCase()}] {f.file}:{f.line}
                            </span>{' '}
                            — {f.issue}
                          </div>
                        ))}
                      </div>
                    )}

                    {patches.length > 0 && (
                      <div className="space-y-2">
                        <div className="font-semibold text-slate-100">
                          Code Diffs ({patches.length})
                        </div>
                        {patches.map((p) => (
                          <div
                            key={p.id}
                            className="space-y-1.5 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-[#10F5A0]">{p.filePath}</span>
                              <span className="text-[11px] text-slate-400">{p.status}</span>
                            </div>
                            <p className="text-[11px] text-slate-300">{p.summary}</p>
                            {p.status === 'pending' && (
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => studioApi.approvePatch(p.id).then(onRefreshAll)}
                                  className="rounded-lg bg-[#10F5A0] px-3 py-1 font-semibold text-[#060911]"
                                >
                                  Approve &amp; Apply
                                </button>
                                <button
                                  type="button"
                                  onClick={() => studioApi.rejectPatch(p.id).then(onRefreshAll)}
                                  className="rounded-lg border border-[#1E2D45] px-3 py-1 text-red-300"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {files.length > 0 && (
                      <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                        {files.map((f) => (
                          <div
                            key={f.id}
                            className="flex items-center justify-between rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-mono text-slate-200">{f.path}</div>
                              <div className="text-[10px] text-slate-500">
                                {f.language} · {f.size} bytes
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => studioApi.deleteFile(f.id).then(onRefreshAll)}
                              className="p-1 text-slate-500 hover:text-red-400"
                              aria-label="Delete project file"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {auditEntries.length > 0 && (
                      <div className="space-y-1 border-t border-[#1E2D45] pt-3">
                        <div className="font-semibold text-slate-100">Audit Trail</div>
                        {auditEntries.slice(0, 8).map((a) => (
                          <div
                            key={a.id}
                            className="rounded-lg border border-[#1E2D45] bg-[#0B111E] p-2 text-[11px]"
                          >
                            <span className="font-mono text-[#10F5A0]">{a.action}</span> · {a.target}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Interactive GitHub Tree Browser, Android APK Audit & Code Editor */}
                  <ProjectCodeWorkbench
                    files={files}
                    repoInput={repoInput}
                    branchInput={branchInput}
                    onRefreshAll={onRefreshAll}
                    onAskNexora={(prompt) => {
                      setActiveSheet('none');
                      runStream({ text: prompt, modeOverride: 'single' });
                    }}
                    onNotify={(msg) => setStatusNote(msg)}
                    onError={(msg) => setErrorNote(msg)}
                  />
                </>
              )}

              {/* TAB 4: BACKUP, CLEANUP & SERVER SETUP */}
              {settingsTab === 'security' && (
                <>
                  {/* Export & Clear Current Chat */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="font-semibold text-slate-100">
                      Chat Backup &amp; Cleanup
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleExportChat('txt')}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#10F5A0]/40 bg-[#101829] px-3.5 font-semibold text-[#10F5A0]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export Chat (.txt)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportChat('json')}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3.5 text-slate-200"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Backup (.json)
                      </button>
                      <button
                        type="button"
                        onClick={handleClearCurrentChat}
                        disabled={!activeConvId || messages.length === 0}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-950/30 px-3.5 text-red-200 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear Chat
                      </button>
                    </div>
                  </div>

                  {/* Google Cloud Run Server & Direct Connection */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-slate-100">
                        <Globe className="h-4 w-4 text-[#10F5A0]" />
                        Google Cloud Run Server
                      </div>
                      <span
                        className={`rounded-lg px-2 py-0.5 font-mono text-[10px] ${
                          cloudHealth?.ok
                            ? 'bg-[#10F5A0]/15 text-[#10F5A0]'
                            : 'bg-amber-950/50 text-amber-300'
                        }`}
                      >
                        {cloudHealth?.ok
                          ? cloudHealth.cloudRun
                            ? 'CLOUD RUN LIVE'
                            : 'SERVER LIVE'
                          : 'CHECK NEEDED'}
                      </span>
                    </div>
                    <div className="space-y-1 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3 font-mono text-[11px] text-slate-300">
                      <div>
                        Active Target:{' '}
                        <span className="text-[#10F5A0]">
                          {getBackendBaseUrl() ||
                            (typeof window !== 'undefined'
                              ? `${window.location.origin} (Same-Origin)`
                              : 'Same-Origin')}
                        </span>
                      </div>
                      {cloudHealth && (
                        <>
                          <div>
                            Service: {cloudHealth.cloudRunService || cloudHealth.service} · DB:{' '}
                            {cloudHealth.database}
                          </div>
                          <div>
                            Gemini Model: {cloudHealth.configuredModel} (Key:{' '}
                            {cloudHealth.geminiConfigured ? 'Configured' : 'Missing'})
                          </div>
                        </>
                      )}
                    </div>
                    <div className="space-y-2">
                      <input
                        type="url"
                        value={backendUrlInput}
                        onChange={(e) => setBackendUrlInput(e.target.value)}
                        placeholder="Optional custom https://...run.app URL (blank = same-origin Cloud Run)"
                        className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-slate-100 focus:border-[#10F5A0] focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleVerifyCloudAndGemini}
                          disabled={checkingCloud}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#10F5A0] px-3.5 font-semibold text-[#060911] disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${checkingCloud ? 'animate-spin' : ''}`} />
                          {checkingCloud ? 'Checking...' : 'Verify Cloud Server & Gemini'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveBackendUrlOverride(backendUrlInput)}
                          disabled={checkingCloud}
                          className="min-h-[38px] rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3.5 text-slate-200"
                        >
                          Save Server URL
                        </button>
                        {getBackendBaseUrl() && (
                          <button
                            type="button"
                            onClick={() => handleSaveBackendUrlOverride('')}
                            disabled={checkingCloud}
                            className="min-h-[38px] rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3.5 text-slate-300"
                          >
                            Use Same-Origin Cloud Server
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Gemini Server Key & Download Setup */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-slate-100">
                        <KeyRound className="h-4 w-4 text-[#10F5A0]" />
                        Gemini Server API Setup
                      </div>
                      <span
                        className={`rounded-lg px-2 py-0.5 font-mono text-[10px] ${
                          geminiProvider?.hasKey
                            ? 'bg-[#10F5A0]/15 text-[#10F5A0]'
                            : 'bg-amber-950/50 text-amber-300'
                        }`}
                      >
                        {geminiProvider?.hasKey ? 'KEY ACTIVE' : 'KEY NEEDED'}
                      </span>
                    </div>
                    <p className="leading-relaxed text-slate-300">
                      API key browser ke bajay server-side <span className="font-mono text-[#10F5A0]">GEMINI_API_KEY</span> mein safe rehti hai. Download karne ke baad <span className="font-mono">.env</span> file mein key daalein.
                    </p>
                    {geminiProvider?.maskedKey && (
                      <div className="rounded-lg border border-[#1E2D45] bg-[#0B111E] px-3 py-2 font-mono text-[11px] text-slate-300">
                        Active Server Key: {geminiProvider.maskedKey}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleDownloadEnvTemplate}
                      className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-[#10F5A0]/40 bg-[#101829] px-3.5 font-semibold text-[#10F5A0]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download .env Setup Template
                    </button>
                  </div>

                  {/* Optional Cloud Run API Access Token */}
                  <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-slate-100">
                        <ShieldCheck className="h-4 w-4 text-sky-300" />
                        Backend API Access Token (Optional)
                      </div>
                      <span className="rounded-lg bg-[#101829] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                        {getApiToken() ? 'TOKEN SET' : 'NONE'}
                      </span>
                    </div>
                    <p className="leading-relaxed text-slate-300">
                      Agar Cloud Run backend par <span className="font-mono text-[#10F5A0]">NEXORA_API_TOKEN</span> enabled hai, toh session token yahan save karein.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="password"
                        defaultValue={getApiToken()}
                        id="nexora-api-token-input"
                        placeholder="Optional NEXORA_API_TOKEN"
                        className="min-h-[38px] flex-1 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-slate-100 focus:border-[#10F5A0] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById('nexora-api-token-input') as HTMLInputElement | null;
                          setApiToken(el?.value || '');
                          setStatusNote('Session API token updated.');
                          void onRefreshAll();
                        }}
                        className="min-h-[38px] rounded-xl bg-[#10F5A0] px-3.5 font-semibold text-[#060911]"
                      >
                        Save Token
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearApiToken();
                          const el = document.getElementById('nexora-api-token-input') as HTMLInputElement | null;
                          if (el) el.value = '';
                          setStatusNote('Session API token cleared.');
                          void onRefreshAll();
                        }}
                        className="min-h-[38px] rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-slate-300"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CHAT HISTORY DRAWER */}
      {activeSheet === 'history' && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-sm flex-col border-l border-[#1E2D45] bg-[#0B111E]">
            <div className="flex h-14 items-center justify-between border-b border-[#1E2D45] px-5">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-100">
                <History className="h-4 w-4 text-[#10F5A0]" />
                Chat History
              </div>
              <button
                onClick={() => setActiveSheet('none')}
                className="p-2 text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4">
              <button
                type="button"
                onClick={handleNewChat}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#10F5A0] text-xs font-semibold text-[#060911]"
              >
                <MessageSquarePlus className="h-4 w-4" />
                New Chat
              </button>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto px-4 pb-6">
              {conversations.map((c) => {
                const active = c.id === activeConvId;
                return (
                  <div
                    key={c.id}
                    onClick={() => {
                      setActiveConvId(c.id);
                      setActiveSheet('none');
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-3 text-xs ${
                      active
                        ? 'border-[#10F5A0]/50 bg-[#101829]'
                        : 'border-[#1E2D45] bg-[#060911] hover:border-slate-600'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-100">{c.title}</div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        {new Date(c.updatedAt).toLocaleDateString()}
                      </div>
                    </div>
                    {conversations.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          studioApi
                            .deleteConversation(c.id)
                            .then((r) => {
                              if (activeConvId === c.id) {
                                const remaining = Array.isArray(r?.conversations) ? r.conversations : [];
                                const nextId = remaining[0]?.id || null;
                                setActiveConvId(nextId);
                                if (!nextId) setMessages([]);
                              }
                              onRefreshAll();
                            })
                            .catch((err) =>
                              setErrorNote(
                                err instanceof Error ? err.message : 'Failed to delete chat.'
                              )
                            );
                        }}
                        className="p-1 text-slate-500 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
