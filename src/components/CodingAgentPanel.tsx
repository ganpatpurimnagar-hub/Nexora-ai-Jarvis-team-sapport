import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ExternalLink,
  FileCode2,
  GitBranch,
  GitPullRequest,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { studioApi, toSafeExternalUrl } from '../services/api';
import type {
  GitHubStatus,
  PendingPatch,
  SupportCodingTask,
  SupportTaskStatus,
} from '../types/studio';

interface CodingAgentPanelProps {
  repoInput: string;
  branchInput: string;
  workingBranchInput: string;
  githubStatus: GitHubStatus | null;
  onRefreshAll: () => Promise<void>;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

const STAGE_TEXT_COLORS: Record<SupportTaskStatus, string> = {
  Planning: 'text-sky-300',
  'Reading Code': 'text-sky-300',
  'Waiting for Approval': 'text-amber-300',
  Editing: 'text-sky-300',
  Testing: 'text-sky-300',
  Completed: 'text-[#10F5A0]',
  Failed: 'text-red-300',
};

export function CodingAgentPanel({
  repoInput,
  branchInput,
  workingBranchInput,
  githubStatus,
  onRefreshAll,
  onNotify,
  onError,
}: CodingAgentPanelProps) {
  const [tasks, setTasks] = useState<SupportCodingTask[]>([]);
  const [taskPatches, setTaskPatches] = useState<PendingPatch[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [instruction, setInstruction] = useState('');
  const [featureBranch, setFeatureBranch] = useState(() =>
    workingBranchInput &&
    workingBranchInput !== 'main' &&
    workingBranchInput !== 'master'
      ? workingBranchInput
      : 'grok/team-studio'
  );
  const [clarifyInput, setClarifyInput] = useState('');
  const [securityAck, setSecurityAck] = useState(false);
  const [commitApproveAck, setCommitApproveAck] = useState(false);
  const [commitMessage, setCommitMessage] = useState('');
  const [createPr, setCreatePr] = useState(true);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await studioApi.getSupportTasks();
      const nextTasks = Array.isArray(res?.tasks) ? res.tasks : [];
      const nextPatches = Array.isArray(res?.patches) ? res.patches : [];
      setTasks(nextTasks);
      setTaskPatches(nextPatches);
      setSelectedTaskId((prev) =>
        prev && nextTasks.some((t) => t.id === prev) ? prev : nextTasks[0]?.id || null
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load coding tasks.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    if (
      workingBranchInput &&
      workingBranchInput !== 'main' &&
      workingBranchInput !== 'master'
    ) {
      setFeatureBranch(workingBranchInput);
    }
  }, [workingBranchInput]);

  const activeTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0] || null;
  const activeTaskPatchIds = Array.isArray(activeTask?.patchIds) ? activeTask.patchIds : [];
  const activeTaskPatches = activeTask
    ? taskPatches.filter((p) => activeTaskPatchIds.includes(p.id))
    : [];
  const approvedUncommittedCount = activeTaskPatches.filter(
    (p) => p.status === 'approved' && !p.commitSha
  ).length;

  const trimmedBranch = featureBranch.trim();
  const isBlockedMainBranch = trimmedBranch === 'main' || trimmedBranch === 'master';

  const handleStartTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instruction.trim()) return;
    if (isBlockedMainBranch) {
      onError('Main/master branch protected hai — feature branch use karein.');
      return;
    }
    setBusy(true);
    try {
      const res = await studioApi.createSupportTask({
        instruction: instruction.trim(),
        repo: repoInput.trim() || 'ganpatpurimnagar-hub/Jarvis-pro',
        baseBranch: branchInput.trim() || 'grok/team-studio',
        featureBranch: trimmedBranch || 'grok/team-studio',
      });
      const nextTasks = Array.isArray(res?.tasks) ? res.tasks : [];
      setTasks(nextTasks);
      if (res?.task?.id) setSelectedTaskId(res.task.id);
      setInstruction('');
      setSecurityAck(false);
      setCommitApproveAck(false);
      onNotify(`Coding task started · Stage: ${res.task.status}`);
      await loadTasks();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Coding task creation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleClarify = async () => {
    if (!activeTask || !clarifyInput.trim()) return;
    setBusy(true);
    try {
      const res = await studioApi.clarifySupportTask(activeTask.id, clarifyInput.trim());
      setTasks(res.tasks);
      setClarifyInput('');
      onNotify('Clarification saved & plan updated.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to submit clarification.');
    } finally {
      setBusy(false);
    }
  };

  const handleApprovePlan = async () => {
    if (!activeTask) return;
    if (activeTask.requiresSecurityApproval && !securityAck) {
      onError('Security-sensitive files detect hui hain — approval checkbox tick karein.');
      return;
    }
    setBusy(true);
    try {
      const res = await studioApi.approveSupportPlan(activeTask.id, securityAck);
      setTasks(res.tasks);
      setTaskPatches(res.patches);
      setSecurityAck(false);
      onNotify(`Plan executed · Stage: ${res.task.status}`);
      await onRefreshAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to execute approved plan.');
    } finally {
      setBusy(false);
    }
  };

  const handleCommitTask = async () => {
    if (!activeTask || !commitApproveAck) return;
    setBusy(true);
    try {
      const res = await studioApi.commitSupportTask(activeTask.id, {
        explicitApproveCommit: true,
        commitMessage:
          commitMessage.trim() || `Nexora AI: ${activeTask.instruction.slice(0, 64)}`,
        createPr,
      });
      setTasks(res.tasks);
      setTaskPatches(res.patches);
      setCommitApproveAck(false);
      setCommitMessage('');
      onNotify(
        res.task.prUrl
          ? `Committed & PR created on ${res.task.featureBranch}`
          : `Committed to ${res.task.featureBranch}`
      );
      await onRefreshAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Commit failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Task Composer */}
      <form
        onSubmit={handleStartTask}
        className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-slate-100">
            <Bot className="h-4 w-4 text-[#10F5A0]" />
            Nexora AI Support Coding Agent
          </div>
          <button
            type="button"
            onClick={loadTasks}
            disabled={loading}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#1E2D45] bg-[#0B111E] px-2.5 text-[11px] text-slate-300 hover:border-[#10F5A0]/50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <p className="text-[11px] leading-relaxed text-slate-400">
          Hindi, Hinglish, ya English mein coding instruction dein — Nexora pehle files inspect karegi, safe plan banayegi, aur aapke approval ke baad hi feature branch par diff &amp; tests chalayegi.
        </p>

        <div className="text-[11px] text-slate-400">
          Repo: <span className="font-mono text-slate-200">{repoInput}</span> · Base:{' '}
          <span className="font-mono text-slate-200">{branchInput}</span> · Auth:{' '}
          <span className={githubStatus?.connected ? 'text-[#10F5A0]' : 'text-amber-300'}>
            {githubStatus?.connected
              ? `@${githubStatus.username || 'connected'}`
              : 'Public Read Only (OAuth needed for PR)'}
          </span>
        </div>

        <textarea
          rows={3}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          placeholder='e.g. "JARVIS ka chat screen bug fix karo" ya "Settings mein naya export option add karo"'
          className="w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#10F5A0] focus:outline-none"
        />

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[11px] text-slate-400">Feature Branch (main blocked)</span>
            <input
              type="text"
              value={featureBranch}
              onChange={(e) => setFeatureBranch(e.target.value)}
              className="min-h-[40px] w-full rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 font-mono text-xs text-slate-100 focus:border-[#10F5A0] focus:outline-none"
            />
          </label>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={busy || !instruction.trim() || isBlockedMainBranch}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#10F5A0] px-4 text-xs font-semibold text-[#060911] hover:bg-[#0AD48A] disabled:opacity-45"
            >
              <Play className="h-3.5 w-3.5" />
              {busy ? 'Inspecting Repo...' : 'Create Plan'}
            </button>
          </div>
        </div>

        {isBlockedMainBranch && (
          <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-950/30 p-2.5 text-[11px] text-red-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
            Direct edits to main/master are blocked. Use a feature branch like grok/team-studio.
          </div>
        )}
      </form>

      {/* Active Task Inspector */}
      {activeTask && (
        <div className="space-y-3 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-100">{activeTask.instruction}</div>
              <div className="mt-1 text-[11px] text-slate-400">
                Stage:{' '}
                <span className={`font-semibold ${STAGE_TEXT_COLORS[activeTask.status]}`}>
                  {activeTask.status}
                </span>{' '}
                · Branch: <span className="font-mono text-slate-200">{activeTask.featureBranch}</span>
              </div>
              <div className="mt-0.5 text-[10px] text-slate-400">
                {activeTask.providerName} ({activeTask.modelUsed || 'server model'}) ·{' '}
                {activeTask.costNote}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                studioApi
                  .deleteSupportTask(activeTask.id)
                  .then((r) => {
                    setTasks(r.tasks);
                    if (selectedTaskId === activeTask.id) {
                      setSelectedTaskId(r.tasks[0]?.id || null);
                    }
                  })
                  .catch((err) =>
                    onError(err instanceof Error ? err.message : 'Failed to delete task.')
                  )
              }
              className="p-1.5 text-slate-500 hover:text-red-400"
              aria-label="Delete coding task"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          {activeTask.errorMessage && (
            <div className="rounded-xl border border-red-500/40 bg-red-950/30 p-3 text-[11px] text-red-200">
              {activeTask.errorMessage}
            </div>
          )}

          {/* Clarification Box */}
          {activeTask.clarificationQuestion && !activeTask.clarificationAnswer && (
            <div className="space-y-2 rounded-xl border border-amber-400/40 bg-amber-950/20 p-3">
              <div className="text-[11px] font-semibold text-amber-200">
                Clarification Needed: {activeTask.clarificationQuestion}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={clarifyInput}
                  onChange={(e) => setClarifyInput(e.target.value)}
                  placeholder="Short answer likhein..."
                  className="min-h-[38px] flex-1 rounded-xl border border-[#1E2D45] bg-[#0B111E] px-3 text-xs text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleClarify}
                  disabled={busy || !clarifyInput.trim()}
                  className="min-h-[38px] whitespace-nowrap rounded-xl bg-[#10F5A0] px-3 text-xs font-semibold text-[#060911] disabled:opacity-45"
                >
                  Reply
                </button>
              </div>
            </div>
          )}

          {/* Plan Summary */}
          {activeTask.planSummary && (
            <div className="space-y-2 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3">
              <div className="text-[11px] font-semibold text-[#10F5A0]">Plan Summary</div>
              <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-slate-200">
                {activeTask.planSummary}
              </p>
              {activeTask.filesInspected.length > 0 && (
                <div className="text-[10px] text-slate-400">
                  Inspected ({activeTask.filesInspected.length}):{' '}
                  <span className="font-mono text-slate-300">
                    {activeTask.filesInspected.slice(0, 6).join(', ')}
                    {activeTask.filesInspected.length > 6 ? '…' : ''}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Intended Files */}
          {activeTask.intendedFiles.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-200">
                Intended Files ({activeTask.intendedFiles.length})
              </div>
              {activeTask.intendedFiles.map((f) => (
                <div
                  key={f.path}
                  className="flex items-start justify-between gap-2 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-2.5 text-[11px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-mono text-slate-100">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#10F5A0]" />
                      <span className="truncate">{f.path}</span>
                      <span className="text-[10px] text-slate-400">· {f.action}</span>
                    </div>
                    <div className="mt-0.5 text-slate-400">{f.reason}</div>
                  </div>
                  {f.securitySensitive && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-amber-300">
                      <ShieldAlert className="h-3 w-3" />
                      Security
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Approval Step before Editing */}
          {!activeTask.planApproved && activeTask.status === 'Waiting for Approval' && (
            <div className="space-y-2.5 rounded-xl border border-[#10F5A0]/35 bg-[#0B111E] p-3">
              {activeTask.requiresSecurityApproval && (
                <label className="flex cursor-pointer items-start gap-2 text-[11px] text-amber-200">
                  <input
                    type="checkbox"
                    checked={securityAck}
                    onChange={(e) => setSecurityAck(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#10F5A0]"
                  />
                  <span>
                    I explicitly approve editing security/auth/workflow files listed above.
                  </span>
                </label>
              )}
              <button
                type="button"
                onClick={handleApprovePlan}
                disabled={busy || (activeTask.requiresSecurityApproval && !securityAck)}
                className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl bg-[#10F5A0] px-4 text-xs font-semibold text-[#060911] disabled:opacity-45"
              >
                <Check className="h-4 w-4" />
                {busy ? 'Generating Diffs & Running Checks...' : 'Approve Plan & Generate Code'}
              </button>
            </div>
          )}

          {/* Generated Diffs & Approve Buttons */}
          {activeTaskPatches.length > 0 && (
            <div className="space-y-2 border-t border-[#1E2D45] pt-3">
              <div className="text-[11px] font-semibold text-slate-100">
                Generated Diffs ({activeTaskPatches.length})
              </div>
              {activeTaskPatches.map((p) => (
                <div
                  key={p.id}
                  className="space-y-2 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs text-[#10F5A0]">{p.filePath}</div>
                      <div className="text-[11px] text-slate-400">
                        {p.summary} · {p.status}
                        {p.commitSha ? ` · SHA ${p.commitSha.slice(0, 7)}` : ''}
                      </div>
                    </div>
                    {p.status === 'pending' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            studioApi
                              .approvePatch(p.id)
                              .then(async () => {
                                await loadTasks();
                                await onRefreshAll();
                              })
                              .catch((err) =>
                                onError(err instanceof Error ? err.message : 'Approve failed.')
                              )
                          }
                          className="min-h-[34px] rounded-lg bg-[#10F5A0] px-3 text-[11px] font-semibold text-[#060911]"
                        >
                          Approve Diff
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            studioApi
                              .rejectPatch(p.id)
                              .then(async () => {
                                await loadTasks();
                                await onRefreshAll();
                              })
                              .catch((err) =>
                                onError(err instanceof Error ? err.message : 'Reject failed.')
                              )
                          }
                          className="min-h-[34px] rounded-lg border border-[#1E2D45] px-3 text-[11px] text-red-300"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Test & Verification Results */}
          {activeTask.testChecks.length > 0 && (
            <div className="space-y-1.5 border-t border-[#1E2D45] pt-3">
              <div className="text-[11px] font-semibold text-slate-100">
                Verification &amp; Checks
              </div>
              {activeTask.testChecks.map((tc, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 rounded-xl border border-[#1E2D45] bg-[#0B111E] p-2.5 text-[11px]"
                >
                  {tc.passed ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#10F5A0]" />
                  ) : (
                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-200">{tc.name}</div>
                    <div className="text-slate-400">{tc.output}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Commit to Feature Branch + PR */}
          {activeTask.planApproved && approvedUncommittedCount > 0 && (
            <div className="space-y-2.5 rounded-xl border border-[#10F5A0]/35 bg-[#0B111E] p-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-[#10F5A0]">
                <GitBranch className="h-3.5 w-3.5" />
                {approvedUncommittedCount} approved patch(es) ready to commit to{' '}
                {activeTask.featureBranch}
              </div>
              <input
                type="text"
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                placeholder="Commit message (optional)"
                className="min-h-[38px] w-full rounded-xl border border-[#1E2D45] bg-[#060911] px-3 text-xs text-slate-100"
              />
              <label className="flex items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={createPr}
                  onChange={(e) => setCreatePr(e.target.checked)}
                  className="h-4 w-4 accent-[#10F5A0]"
                />
                Open Pull Request into {activeTask.baseBranch}
              </label>
              <label className="flex items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={commitApproveAck}
                  onChange={(e) => setCommitApproveAck(e.target.checked)}
                  className="h-4 w-4 accent-[#10F5A0]"
                />
                I approve committing these diffs to {activeTask.featureBranch}
              </label>
              <button
                type="button"
                onClick={handleCommitTask}
                disabled={busy || !commitApproveAck}
                className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl bg-[#10F5A0] px-4 text-xs font-semibold text-[#060911] disabled:opacity-45"
              >
                <GitPullRequest className="h-4 w-4" />
                {busy ? 'Pushing to GitHub...' : 'Commit to Feature Branch'}
              </button>
            </div>
          )}

          {toSafeExternalUrl(activeTask.prUrl) && (
            <a
              href={toSafeExternalUrl(activeTask.prUrl) || '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold text-[#10F5A0] underline"
            >
              View Created Pull Request
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          {/* Limitations & Audit Logs */}
          {activeTask.limitations.length > 0 && (
            <div className="rounded-xl border border-[#1E2D45] bg-[#0B111E] p-2.5 text-[10px] text-slate-400">
              {activeTask.limitations.join(' · ')}
            </div>
          )}
          {activeTask.logs.length > 0 && (
            <details className="rounded-xl border border-[#1E2D45] bg-[#0B111E] p-2.5 text-[11px]">
              <summary className="cursor-pointer font-semibold text-slate-300">
                Execution Logs ({activeTask.logs.length})
              </summary>
              <div className="mt-2 space-y-1 font-mono text-[10px] text-slate-400">
                {activeTask.logs.map((l, idx) => (
                  <div key={idx}>
                    [{l.stage}] {l.message}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {/* Previous Coding Tasks History */}
      {tasks.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-[#1E2D45] bg-[#060911] p-4">
          <div className="text-xs font-semibold text-slate-100">
            Coding Task History ({tasks.length})
          </div>
          <div className="space-y-1.5">
            {tasks.map((t) => {
              const selected = activeTask?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTaskId(t.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition-colors ${
                    selected
                      ? 'border-[#10F5A0]/50 bg-[#101829]'
                      : 'border-[#1E2D45] bg-[#0B111E] hover:border-slate-600'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-slate-100">
                      {t.instruction}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      <span className={STAGE_TEXT_COLORS[t.status]}>{t.status}</span> ·{' '}
                      {t.featureBranch} · {new Date(t.updatedAt).toLocaleDateString()}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
