import { useCallback, useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { AccessGate } from './components/AccessGate';
import { NexoraChatView } from './components/NexoraChatView';
import {
  loadOfflineSnapshot,
  saveOfflineSnapshot,
  setSessionToken,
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

  const [accessChecked, setAccessChecked] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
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

      setProviders(provRes.providers);
      setAssistants(asstRes.assistants);
      setTeams(teamRes.teams);
      setConversations(convRes.conversations);
      setFiles(fileRes.files);
      setPatches(fileRes.patches);
      setMemory(memRes.entries);
      setGithubStatus(ghRes);
      setLoadError(null);

      saveOfflineSnapshot({
        assistants: asstRes.assistants,
        teams: teamRes.teams,
        conversations: convRes.conversations,
        files: fileRes.files,
        memory: memRes.entries,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('locked') || msg.includes('401')) {
        setSessionToken(null);
        setUnlocked(false);
        return;
      }
      const snap = loadOfflineSnapshot();
      setAssistants(snap.assistants);
      setTeams(snap.teams);
      setConversations(snap.conversations);
      setFiles(snap.files);
      setMemory(snap.memory);
      setLoadError(
        msg
          ? `${msg}. Showing locally cached studio data.`
          : 'Backend unreachable. Showing cached offline data.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    studioApi
      .getAccessStatus()
      .then((res) => {
        if (!active) return;
        setUnlocked(Boolean(res.unlocked));
        setAccessChecked(true);
        if (res.unlocked) {
          setLoading(true);
          refreshAll();
        }
      })
      .catch(() => {
        if (!active) return;
        setUnlocked(false);
        setAccessChecked(true);
      });
    return () => {
      active = false;
    };
  }, [refreshAll]);

  const handleUnlocked = useCallback(async () => {
    setUnlocked(true);
    setLoading(true);
    await refreshAll();
  }, [refreshAll]);

  const handleLockApp = useCallback(async () => {
    try {
      await studioApi.lockApp();
    } catch {
      setSessionToken(null);
    }
    setUnlocked(false);
    setProviders([]);
    setAssistants([]);
    setTeams([]);
    setConversations([]);
    setFiles([]);
    setPatches([]);
    setMemory([]);
    setGithubStatus(null);
  }, []);

  if (!accessChecked || loading) {
    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-[#060911] px-4 text-slate-300">
        <div className="w-full max-w-md space-y-3 rounded-2xl border border-[#1E2D45] bg-[#0B111E] p-6">
          <div className="h-4 w-40 animate-pulse rounded bg-[#101829]" />
          <div className="h-24 animate-pulse rounded-xl bg-[#101829]" />
        </div>
      </div>
    );
  }

  if (!unlocked) {
    return <AccessGate onUnlocked={handleUnlocked} />;
  }

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#060911] text-slate-100">
      {(!browserOnline || loadError) && (
        <div className="flex items-center gap-2 border-b border-amber-400/30 bg-amber-950/30 px-4 py-1.5 text-xs text-amber-200">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>
            {!browserOnline
              ? 'Offline mode active: cached conversations & project files remain visible.'
              : loadError}
          </span>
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
        onLockApp={handleLockApp}
      />
    </div>
  );
}
