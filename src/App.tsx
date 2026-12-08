import { useCallback, useEffect, useState } from 'react';
import { KeyRound, WifiOff } from 'lucide-react';
import { NexoraChatView } from './components/NexoraChatView';
import {
  ApiError,
  clearApiToken,
  getApiToken,
  loadOfflineSnapshot,
  saveOfflineSnapshot,
  setApiToken,
  studioApi,
} from './services/api';
import type {
  Assistant,
  Conversation,
  GitHubStatus,
  MemoryEntry,
  PendingPatch,
  ProjectFile,
  ProviderConfig,
  Team,
} from './types/studio';

export default function App() {
  const [browserOnline, setBrowserOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [tokenInput, setTokenInput] = useState(() => getApiToken());
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [assistants, setAssistants] = useState<Assistant[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [patches, setPatches] = useState<PendingPatch[]>([]);
  const [memory, setMemory] = useState<MemoryEntry[]>([]);
  const [githubStatus, setGithubStatus] = useState<GitHubStatus | null>(null);

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [provRes, asstRes, teamRes, convRes, fileRes, memRes, ghRes] =
        await Promise.all([
          studioApi.getProviders(),
          studioApi.getAssistants(),
          studioApi.getTeams(),
          studioApi.getConversations(),
          studioApi.getFilesAndPatches(),
          studioApi.getMemory(),
          studioApi.getGitHubStatus(),
        ]);

      const nextProviders = Array.isArray(provRes?.providers) ? provRes.providers : [];
      const nextAssistants = Array.isArray(asstRes?.assistants) ? asstRes.assistants : [];
      const nextTeams = Array.isArray(teamRes?.teams) ? teamRes.teams : [];
      const nextConversations = Array.isArray(convRes?.conversations) ? convRes.conversations : [];
      const nextFiles = Array.isArray(fileRes?.files) ? fileRes.files : [];
      const nextPatches = Array.isArray(fileRes?.patches) ? fileRes.patches : [];
      const nextMemory = Array.isArray(memRes?.entries) ? memRes.entries : [];

      setProviders(nextProviders);
      setAssistants(nextAssistants);
      setTeams(nextTeams);
      setConversations(nextConversations);
      setFiles(nextFiles);
      setPatches(nextPatches);
      setMemory(nextMemory);
      setGithubStatus(ghRes || null);
      setLoadError(null);
      setAuthRequired(false);

      saveOfflineSnapshot({
        assistants: nextAssistants,
        teams: nextTeams,
        conversations: nextConversations,
        files: nextFiles,
        memory: nextMemory,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const needsAuth =
        (err instanceof ApiError && err.authRequired) ||
        /\b401\b|unauthorized|authentication required/i.test(msg);
      setAuthRequired(needsAuth);
      const snap = loadOfflineSnapshot();
      setAssistants(Array.isArray(snap.assistants) ? snap.assistants : []);
      setTeams(Array.isArray(snap.teams) ? snap.teams : []);
      setConversations(Array.isArray(snap.conversations) ? snap.conversations : []);
      setFiles(Array.isArray(snap.files) ? snap.files : []);
      setMemory(Array.isArray(snap.memory) ? snap.memory : []);
      setLoadError(
        needsAuth
          ? 'Server API token required. Enter your NEXORA_API_TOKEN to connect.'
          : msg
            ? `${msg}. Showing locally cached studio data.`
            : 'Backend unreachable. Showing cached offline data.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  if (loading) {
    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-[#060911] px-4 text-slate-300">
        <div className="w-full max-w-md space-y-3 rounded-2xl border border-[#1E2D45] bg-[#0B111E] p-6">
          <div className="h-4 w-40 animate-pulse rounded bg-[#101829]" />
          <div className="h-24 animate-pulse rounded-xl bg-[#101829]" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#060911] text-slate-100">
      {(!browserOnline || loadError) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/30 bg-amber-950/30 px-4 py-1.5 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>
              {!browserOnline
                ? 'Offline mode active: cached conversations & project files remain visible.'
                : loadError}
            </span>
          </div>
          {browserOnline && authRequired && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setApiToken(tokenInput);
                void refreshAll();
              }}
              className="flex items-center gap-1.5"
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-[#10F5A0]" />
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste NEXORA_API_TOKEN"
                className="rounded-lg border border-[#1E2D45] bg-[#060911] px-2 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#10F5A0] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#10F5A0] px-2.5 py-1 text-xs font-semibold text-[#060911]"
              >
                Connect
              </button>
              {getApiToken() && (
                <button
                  type="button"
                  onClick={() => {
                    clearApiToken();
                    setTokenInput('');
                    void refreshAll();
                  }}
                  className="rounded-lg border border-[#1E2D45] px-2 py-1 text-xs text-slate-300"
                >
                  Clear
                </button>
              )}
            </form>
          )}
        </div>
      )}

      <NexoraChatView
        providers={providers}
        assistants={assistants}
        teams={teams}
        conversations={conversations}
        files={files}
        patches={patches}
        memory={memory}
        githubStatus={githubStatus}
        isOnline={browserOnline}
        onRefreshAll={refreshAll}
      />
    </div>
  );
}
