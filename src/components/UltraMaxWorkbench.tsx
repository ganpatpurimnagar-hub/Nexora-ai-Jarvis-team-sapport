import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Brain,
  CheckCircle2,
  Download,
  FileCode2,
  FilePlus2,
  FolderOpen,
  FolderTree,
  GitPullRequest,
  Plus,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { studioApi } from '../services/api';
import type {
  AndroidAuditReport,
  MemoryCategory,
  MemoryEntry,
  ProjectFile,
} from '../types/studio';

interface ProjectCodeWorkbenchProps {
  files: ProjectFile[];
  repoInput: string;
  branchInput: string;
  onRefreshAll: () => Promise<void>;
  onAskNexora: (prompt: string) => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

export function ProjectCodeWorkbench({
  files: rawFiles,
  repoInput,
  branchInput,
  onRefreshAll,
  onAskNexora,
  onNotify,
  onError,
}: ProjectCodeWorkbenchProps) {
  const files = Array.isArray(rawFiles) ? rawFiles : [];
  // Live GitHub Tree Browser
  const [treePath, setTreePath] = useState('');
  const [treeEntries, setTreeEntries] = useState<
    Array<{ name: string; path: string; type: string; size?: number }>
  >([]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [importingPath, setImportingPath] = useState<string | null>(null);

  // Android APK Readiness Audit
  const [androidAudit, setAndroidAudit] = useState<AndroidAuditReport | null>(null);
  const [runningAudit, setRunningAudit] = useState(false);

  // Interactive File Creator + Code Editor
  const [selectedFileId, setSelectedFileId] = useState<string | null>(files[0]?.id || null);
  const [editorContent, setEditorContent] = useState('');
  const [patchSummary, setPatchSummary] = useState('');
  const [showNewFileForm, setShowNewFileForm] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [newFileContent, setNewFileContent] = useState('');
  const [savingCode, setSavingCode] = useState(false);

  const selectedFile = files.find((f) => f.id === selectedFileId) || files[0] || null;

  useEffect(() => {
    if (selectedFile) {
      setSelectedFileId(selectedFile.id);
      setEditorContent(selectedFile.content);
    } else {
      setEditorContent('');
    }
  }, [selectedFile?.id, selectedFile?.content]);

  const handleBrowseTree = async (targetPath: string) => {
    setLoadingTree(true);
    try {
      const res = await studioApi.browseGitHubTree(
        repoInput.trim() || 'ganpatpurimnagar-hub/Jarvis-pro',
        branchInput.trim() || 'grok/team-studio',
        targetPath
      );
      setTreePath(res?.path || '');
      setTreeEntries(Array.isArray(res?.entries) ? res.entries : []);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'GitHub tree browse failed.');
    } finally {
      setLoadingTree(false);
    }
  };

  const handleImportSingle = async (filePath: string) => {
    setImportingPath(filePath);
    try {
      const res = await studioApi.importSingleGitHubFile({
        repo: repoInput.trim() || 'ganpatpurimnagar-hub/Jarvis-pro',
        branch: branchInput.trim() || 'grok/team-studio',
        path: filePath,
      });
      await onRefreshAll();
      if (res.file) setSelectedFileId(res.file.id);
      onNotify(`Imported ${filePath} into workbench.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImportingPath(null);
    }
  };

  const handleRunAndroidAudit = async () => {
    setRunningAudit(true);
    try {
      const report = await studioApi.runAndroidAudit();
      setAndroidAudit(report);
      const findingsCount = Array.isArray(report?.findings) ? report.findings.length : 0;
      onNotify(`Android APK audit finished: ${findingsCount} finding(s).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Android audit failed.');
    } finally {
      setRunningAudit(false);
    }
  };

  const handleCreateFile = async () => {
    if (!newFilePath.trim()) {
      onError('File path likhein (e.g. app/src/main/java/.../Helper.kt).');
      return;
    }
    setSavingCode(true);
    try {
      const res = await studioApi.uploadFiles([
        { path: newFilePath.trim(), content: newFileContent, source: 'upload' },
      ]);
      await onRefreshAll();
      const created = res.files.find((f) => f.path === newFilePath.trim());
      if (created) setSelectedFileId(created.id);
      setNewFilePath('');
      setNewFileContent('');
      setShowNewFileForm(false);
      onNotify('New file saved to project workspace.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create file.');
    } finally {
      setSavingCode(false);
    }
  };

  const handleSaveLocally = async () => {
    if (!selectedFile) return;
    setSavingCode(true);
    try {
      await studioApi.uploadFiles([
        { path: selectedFile.path, content: editorContent, source: selectedFile.source },
      ]);
      await onRefreshAll();
      onNotify(`Saved ${selectedFile.path} locally.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save file.');
    } finally {
      setSavingCode(false);
    }
  };

  const handleProposeDiff = async () => {
    if (!selectedFile) return;
    setSavingCode(true);
    try {
      await studioApi.proposeManualPatch({
        filePath: selectedFile.path,
        proposedContent: editorContent,
        summary: patchSummary.trim() || `Manual workbench edit to ${selectedFile.name}`,
      });
      setPatchSummary('');
      await onRefreshAll();
      onNotify(`Diff patch proposed for ${selectedFile.path}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to propose diff.');
    } finally {
      setSavingCode(false);
    }
  };

  const handleExportBundle = async () => {
    try {
      const bundle = await studioApi.exportFilesBundle();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `jarvis-workspace-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify(`Exported ${bundle.fileCount} file(s) bundle.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const parentPath = treePath.includes('/')
    ? treePath.split('/').slice(0, -1).join('/')
    : '';

  return (
    <div className="space-y-4">
      {/* Live GitHub Tree Browser */}
      <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-slate-100">
            <FolderTree className="h-4 w-4 text-[#10F5A0]" />
            Live GitHub File Browser
          </div>
          <div className="flex gap-1.5">
            {treePath && (
              <button
                type="button"
                onClick={() => handleBrowseTree(parentPath)}
                disabled={loadingTree}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-2.5 text-[11px] text-slate-200"
              >
                <ArrowUp className="h-3.5 w-3.5" />
                Up
              </button>
            )}
            <button
              type="button"
              onClick={() => handleBrowseTree(treePath)}
              disabled={loadingTree}
              className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#10F5A0] px-3 text-[11px] font-semibold text-[#060911] disabled:opacity-45"
            >
              {loadingTree ? 'Loading...' : treeEntries.length > 0 ? 'Reload Folder' : 'Browse Repo'}
            </button>
          </div>
        </div>

        <div className="font-mono text-[10px] text-slate-400">
          {repoInput}@{branchInput}/{treePath || ''}
        </div>

        {treeEntries.length > 0 && (
          <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
            {treeEntries.map((entry) => (
              <div
                key={entry.path}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 py-2 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() =>
                    entry.type === 'dir' ? handleBrowseTree(entry.path) : undefined
                  }
                  className={`flex min-w-0 flex-1 items-center gap-2 text-left ${
                    entry.type === 'dir'
                      ? 'cursor-pointer font-semibold text-[#10F5A0]'
                      : 'cursor-default text-slate-200'
                  }`}
                >
                  {entry.type === 'dir' ? (
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#10F5A0]" />
                  ) : (
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                  <span className="truncate font-mono">{entry.name}</span>
                </button>
                {entry.type === 'dir' ? (
                  <button
                    type="button"
                    onClick={() => handleBrowseTree(entry.path)}
                    className="rounded-lg border border-[#1E2D45] px-2.5 py-1 text-[10px] text-slate-300 hover:border-[#10F5A0]/50"
                  >
                    Open
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={importingPath === entry.path}
                    onClick={() => handleImportSingle(entry.path)}
                    className="rounded-lg border border-[#10F5A0]/40 bg-[#101829] px-2.5 py-1 text-[10px] font-semibold text-[#10F5A0] disabled:opacity-45"
                  >
                    {importingPath === entry.path ? 'Importing...' : 'Import'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Android APK & Manifest Readiness Audit */}
      <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-slate-100">
            <Smartphone className="h-4 w-4 text-[#10F5A0]" />
            Android APK Readiness Audit
          </div>
          <button
            type="button"
            onClick={handleRunAndroidAudit}
            disabled={runningAudit}
            className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#10F5A0] px-3.5 text-[11px] font-semibold text-[#060911] disabled:opacity-45"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {runningAudit ? 'Auditing...' : 'Run APK Audit'}
          </button>
        </div>

        {androidAudit && (
          <div className="space-y-2.5 border-t border-[#1E2D45] pt-3">
            <div className="text-[11px] text-slate-300">
              Scanned {androidAudit.scannedFiles} file(s) · minSdk{' '}
              <span className="font-mono text-[#10F5A0]">{androidAudit.minSdk || '—'}</span> ·
              targetSdk{' '}
              <span className="font-mono text-[#10F5A0]">{androidAudit.targetSdk || '—'}</span> ·
              compileSdk{' '}
              <span className="font-mono text-[#10F5A0]">{androidAudit.compileSdk || '—'}</span> ·
              APK CI:{' '}
              <span className={androidAudit.apkCiReady ? 'text-[#10F5A0]' : 'text-amber-300'}>
                {androidAudit.apkCiReady ? 'Configured' : 'Missing Workflow'}
              </span>
            </div>

            {Array.isArray(androidAudit.permissions) && androidAudit.permissions.length > 0 && (
              <div className="text-[10px] text-slate-400">
                Permissions: <span className="font-mono">{androidAudit.permissions.join(', ')}</span>
              </div>
            )}

            {androidAudit.note && (
              <div className="text-[11px] text-amber-200">{androidAudit.note}</div>
            )}

            {!Array.isArray(androidAudit.findings) || androidAudit.findings.length === 0 ? (
              <div className="flex items-center gap-2 rounded-xl border border-[#10F5A0]/35 bg-[#0B111E] p-2.5 text-[11px] text-[#10F5A0]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                No manifest, Gradle, or Kotlin blockers detected in synced project files.
              </div>
            ) : (
              <div className="space-y-2">
                {androidAudit.findings.map((f, idx) => (
                  <div
                    key={idx}
                    className="space-y-1.5 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-300">
                        [{f.severity.toUpperCase()}] {f.title}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {f.file}:{f.line}
                      </span>
                    </div>
                    <p className="text-slate-300">{f.recommendation}</p>
                    <button
                      type="button"
                      onClick={() =>
                        onAskNexora(
                          `Android APK Audit issue fix karo: [${f.severity.toUpperCase()}] ${f.title} in ${f.file}:${f.line}. Recommendation: ${f.recommendation}. Safe diff propose karo.`
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#10F5A0] hover:underline"
                    >
                      <Sparkles className="h-3 w-3" />
                      Ask Nexora to Fix
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Interactive Code Editor & File Creator */}
      <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-slate-100">
            <FileCode2 className="h-4 w-4 text-[#10F5A0]" />
            Code Editor Workbench ({files.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setShowNewFileForm((v) => !v)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-2.5 text-[11px] text-slate-200"
            >
              <FilePlus2 className="h-3.5 w-3.5 text-[#10F5A0]" />
              New File
            </button>
            <button
              type="button"
              onClick={handleExportBundle}
              disabled={files.length === 0}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-2.5 text-[11px] text-slate-200 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-[#10F5A0]" />
              Export Bundle
            </button>
          </div>
        </div>

        {showNewFileForm && (
          <div className="space-y-2 rounded-xl border border-[#10F5A0]/40 bg-[#0B111E] p-3">
            <input
              type="text"
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="File path (e.g. app/src/main/java/com/jarvis/Fix.kt)"
              className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#060911] px-3 font-mono text-xs text-slate-100"
            />
            <textarea
              rows={5}
              value={newFileContent}
              onChange={(e) => setNewFileContent(e.target.value)}
              placeholder="Starter code..."
              className="w-full rounded-xl border border-[#1E2D45] bg-[#060911] p-2.5 font-mono text-[11px] text-slate-100"
            />
            <button
              type="button"
              onClick={handleCreateFile}
              disabled={savingCode || !newFilePath.trim()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#10F5A0] px-3.5 text-[11px] font-semibold text-[#060911] disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              Create File
            </button>
          </div>
        )}

        {selectedFile ? (
          <div className="space-y-2.5">
            <select
              value={selectedFile.id}
              onChange={(e) => setSelectedFileId(e.target.value)}
              className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 font-mono text-xs text-slate-100"
            >
              {files.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.path} ({f.size} B)
                </option>
              ))}
            </select>
            <textarea
              rows={10}
              value={editorContent}
              onChange={(e) => setEditorContent(e.target.value)}
              className="w-full rounded-xl border border-[#1E2D45] bg-[#04070D] p-3 font-mono text-[11px] leading-relaxed text-slate-100 focus:border-[#10F5A0] focus:outline-none"
            />
            <input
              type="text"
              value={patchSummary}
              onChange={(e) => setPatchSummary(e.target.value)}
              placeholder="Patch summary for GitHub PR (optional)"
              className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-xs text-slate-100"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSaveLocally}
                disabled={savingCode}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3.5 text-xs font-medium text-slate-200"
              >
                <Save className="h-3.5 w-3.5 text-[#10F5A0]" />
                Save Locally
              </button>
              <button
                type="button"
                onClick={handleProposeDiff}
                disabled={savingCode || editorContent === selectedFile.content}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#10F5A0] px-3.5 text-xs font-semibold text-[#060911] disabled:opacity-45"
              >
                <GitPullRequest className="h-3.5 w-3.5" />
                Propose Diff Patch
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3 text-[11px] text-slate-400">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
            Sync repo files or import a file from GitHub Tree Browser above to start editing.
          </div>
        )}
      </div>
    </div>
  );
}

interface MemoryVaultPanelProps {
  memory: MemoryEntry[];
  activeConvId: string | null;
  onRefreshAll: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

export function MemoryVaultPanel({
  memory,
  activeConvId,
  onRefreshAll,
  onNotify,
  onError,
}: MemoryVaultPanelProps) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('architecture');
  const [busy, setBusy] = useState(false);

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setBusy(true);
    try {
      await studioApi.createMemory({
        scope: 'project',
        scopeId: 'global',
        category,
        title: title.trim(),
        content: content.trim(),
      });
      setTitle('');
      setContent('');
      await onRefreshAll();
      onNotify('Saved new entry to Nexora Memory Vault.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save memory.');
    } finally {
      setBusy(false);
    }
  };

  const handleSummarizeToMemory = async () => {
    if (!activeConvId) return;
    setBusy(true);
    try {
      await studioApi.summarizeConversation(activeConvId, true);
      await onRefreshAll();
      onNotify('Conversation summarized & saved to Memory Vault.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to summarize chat.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-slate-100">
          <Brain className="h-4 w-4 text-[#10F5A0]" />
          Memory Vault ({memory.length})
        </div>
        <button
          type="button"
          onClick={handleSummarizeToMemory}
          disabled={busy || !activeConvId}
          className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#10F5A0]/40 bg-[#101829] px-3 text-[11px] font-semibold text-[#10F5A0] disabled:opacity-45"
        >
          <Sparkles className="h-3 w-3" />
          Summarize Chat → Memory
        </button>
      </div>

      <form onSubmit={handleAddMemory} className="space-y-2 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Memory title..."
            className="min-h-[38px] rounded-xl border border-[#1E2D45] bg-[#060911] px-3 text-xs text-slate-100 sm:col-span-2"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as MemoryCategory)}
            className="min-h-[38px] rounded-xl border border-[#1E2D45] bg-[#060911] px-2.5 text-xs text-slate-100"
          >
            <option value="architecture">Architecture</option>
            <option value="goal">Goal</option>
            <option value="decision">Decision</option>
            <option value="known_bug">Known Bug</option>
            <option value="completed_work">Completed</option>
            <option value="pending_work">Pending</option>
            <option value="fact">Fact</option>
          </select>
        </div>
        <textarea
          rows={2}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Important project fact or instruction for Nexora AI..."
          className="w-full rounded-xl border border-[#1E2D45] bg-[#060911] p-2.5 text-xs text-slate-100"
        />
        <button
          type="submit"
          disabled={busy || !title.trim() || !content.trim()}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#10F5A0] px-3.5 text-[11px] font-semibold text-[#060911] disabled:opacity-45"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Memory
        </button>
      </form>

      {memory.length > 0 && (
        <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
          {memory.map((m) => (
            <div
              key={m.id}
              className="flex items-start justify-between gap-2 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-2.5 text-[11px]"
            >
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-[#10F5A0]">
                  {m.title}{' '}
                  <span className="font-normal text-slate-400">· {m.category}</span>
                </div>
                <div className="mt-0.5 text-slate-300">{m.content}</div>
              </div>
              <button
                type="button"
                onClick={() =>
                  studioApi
                    .deleteMemory(m.id)
                    .then(onRefreshAll)
                    .catch((err) =>
                      onError(err instanceof Error ? err.message : 'Failed to delete memory.')
                    )
                }
                className="p-1 text-slate-500 hover:text-red-400"
                aria-label="Delete memory"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
