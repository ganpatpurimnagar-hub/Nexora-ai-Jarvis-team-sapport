import crypto from 'crypto';
import {
  db,
  getAssistantById,
  getTeamById,
  listAssistants,
  listMemoryEntries,
  listMessages,
  listTasks,
} from './db.ts';
import {
  buildAssistantSystemPrompt,
  formatProviderError,
  generateAssistantTurn,
  type ProviderMessageInput,
} from './providers.ts';
import type {
  Assistant,
  ChatMessage,
  StudioTask,
  SubtaskItem,
  TaskLogEntry,
  Team,
} from '../src/types/studio.ts';

const activeTaskControllers = new Map<string, AbortController>();

export function stopTaskExecution(taskId: string): boolean {
  const controller = activeTaskControllers.get(taskId);
  if (controller) {
    controller.abort();
    activeTaskControllers.delete(taskId);
    return true;
  }
  return false;
}

export function buildProjectMemoryBlock(team?: Team | null): string {
  const projectMemories = listMemoryEntries('project', 'global');
  const teamMemories = team ? listMemoryEntries('team', team.id) : [];

  const parts: string[] = [];
  if (projectMemories.length > 0) {
    parts.push(
      'Shared Project Memory (JARVIS AI Ultra Pro Max):\n' +
        projectMemories.map((m) => `- [${m.category}] ${m.title}: ${m.content}`).join('\n')
    );
  }
  if (team) {
    if (team.sharedInstructions) {
      parts.push(`Team Shared Instructions (${team.name}):\n${team.sharedInstructions}`);
    }
    if (team.sharedMemory) {
      parts.push(`Team Shared Memory:\n${team.sharedMemory}`);
    }
    if (teamMemories.length > 0) {
      parts.push(
        'Team Memory Entries:\n' +
          teamMemories.map((m) => `- [${m.category}] ${m.title}: ${m.content}`).join('\n')
      );
    }
  }
  return parts.join('\n\n');
}

export function formatConversationHistoryForAssistant(
  messages: ChatMessage[],
  targetAssistant: Assistant
): ProviderMessageInput[] {
  return messages.slice(-24).map((m) => {
    if (m.senderType === 'user') {
      const attachmentText =
        m.attachments && m.attachments.length > 0
          ? '\n\n[Attached Files]:\n' +
            m.attachments
              .map((a) => `--- ${a.path || a.name} ---\n${a.content.slice(0, 8000)}`)
              .join('\n\n')
          : '';
      return {
        role: 'user',
        content: m.content + attachmentText,
      };
    }
    if (m.assistantId === targetAssistant.id) {
      return {
        role: 'assistant',
        content: m.content,
      };
    }
    return {
      role: 'user',
      content: `[${m.assistantName || 'Teammate'}${m.roleLabel ? ` (${m.roleLabel})` : ''} said]:\n${m.content}`,
    };
  });
}

function saveTaskUpdate(task: StudioTask): void {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE tasks
    SET status = ?, progress = ?, subtasks = ?, logs = ?, result = ?, error_info = ?, updated_at = ?
    WHERE id = ?
  `).run(
    task.status,
    task.progress,
    JSON.stringify(task.subtasks),
    JSON.stringify(task.logs),
    task.result,
    task.errorInfo,
    now,
    task.id
  );
}

function appendTaskLog(
  task: StudioTask,
  actor: string,
  message: string,
  level: TaskLogEntry['level'] = 'info'
): void {
  task.logs.push({
    timestamp: new Date().toISOString(),
    actor,
    message,
    level,
  });
}

export async function runTaskExecution(taskId: string): Promise<StudioTask> {
  const task = listTasks().find((t) => t.id === taskId);
  if (!task) {
    throw new Error('Task not found.');
  }

  const controller = new AbortController();
  activeTaskControllers.set(taskId, controller);

  task.status = 'In Progress';
  task.progress = 5;
  task.errorInfo = null;
  task.result = '';
  task.subtasks = [];
  appendTaskLog(task, 'Studio Engine', 'Task execution started.', 'info');
  saveTaskUpdate(task);

  try {
    const team = task.assignedTeamId ? getTeamById(task.assignedTeamId) : null;
    const singleAssistant = task.assignedAssistantId
      ? getAssistantById(task.assignedAssistantId)
      : null;

    if (!team && !singleAssistant) {
      throw new Error('No AI assistant or team is assigned to this task.');
    }

    const memoryBlock = buildProjectMemoryBlock(team);

    // Single assistant task execution
    if (singleAssistant && !team) {
      appendTaskLog(
        task,
        singleAssistant.name,
        `Analyzing task using ${singleAssistant.provider} (${singleAssistant.model})...`,
        'info'
      );
      task.progress = 30;
      saveTaskUpdate(task);

      const sysPrompt = buildAssistantSystemPrompt(
        singleAssistant,
        `${memoryBlock}\n\nTask Execution Mode: Analyze the assigned task thoroughly, invoke authorized tools where helpful (such as inspecting project files, Android sources, GitHub, or web research), and provide a clear structured report with findings, root cause (if debugging), and recommended actions.`
      );

      const turn = await generateAssistantTurn({
        assistant: singleAssistant,
        systemInstruction: sysPrompt,
        history: [],
        userMessage: `Task Title: ${task.title}\n\nTask Description:\n${task.description}`,
        taskId: task.id,
        abortSignal: controller.signal,
        onToolEvent: (rec) => {
          appendTaskLog(
            task,
            singleAssistant.name,
            `Tool ${rec.tool}: ${rec.summary}`,
            rec.success ? 'success' : 'warning'
          );
          saveTaskUpdate(task);
        },
      });

      const hasPendingPatch = turn.toolInvocations.some(
        (t) => t.tool === 'propose_file_change' && t.success
      );
      task.result = turn.text;
      task.progress = 100;
      task.status = hasPendingPatch ? 'Waiting for Approval' : 'Completed';
      appendTaskLog(
        task,
        singleAssistant.name,
        hasPendingPatch
          ? 'Task produced proposed file changes awaiting your approval.'
          : 'Task completed.',
        'success'
      );
      saveTaskUpdate(task);
      return task;
    }

    // Team task execution with Coordinator decomposition + member subtasks
    const activeTeam = team!;
    const memberAssistants = activeTeam.members
      .map((m) => ({ role: m.role, assistant: m.assistant || getAssistantById(m.assistantId) }))
      .filter((x): x is { role: string; assistant: Assistant } => Boolean(x.assistant));

    if (memberAssistants.length === 0) {
      throw new Error(`Team "${activeTeam.name}" has no assigned AI members.`);
    }

    const coordinator =
      memberAssistants.find((m) => m.assistant.id === activeTeam.coordinatorId)?.assistant ||
      memberAssistants[0].assistant;

    appendTaskLog(
      task,
      coordinator.name,
      `Planning and breaking down task across ${memberAssistants.length} team member(s)...`,
      'info'
    );
    task.progress = 15;
    saveTaskUpdate(task);

    const rosterDesc = memberAssistants
      .map(
        (m) =>
          `- id: "${m.assistant.id}", name: "${m.assistant.name}", teamRole: "${m.role || m.assistant.role}", tools: [${m.assistant.toolPermissions.join(', ')}]`
      )
      .join('\n');

    const planningPrompt = `${buildAssistantSystemPrompt(coordinator, memoryBlock)}

You are acting as Team Coordinator for team "${activeTeam.name}".
Available team members:
${rosterDesc}

Break down the user's task into 2 to 4 concrete subtasks assigned to appropriate team members.
Respond strictly in valid JSON matching this schema:
{
  "subtasks": [
    {
      "title": "Short subtask title",
      "description": "Specific actionable instruction for the assigned AI",
      "assignedAssistantId": "id from the roster above"
    }
  ]
}`;

    const planTurn = await generateAssistantTurn({
      assistant: { ...coordinator, toolPermissions: [] }, // pure planning step
      systemInstruction: planningPrompt,
      history: [],
      userMessage: `Task Title: ${task.title}\n\nTask Description:\n${task.description}`,
      taskId: task.id,
      abortSignal: controller.signal,
    });

    let plannedSubtasks: Array<{ title: string; description: string; assignedAssistantId: string }> = [];
    try {
      const jsonMatch = planTurn.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          subtasks?: Array<{ title: string; description: string; assignedAssistantId: string }>;
        };
        if (Array.isArray(parsed.subtasks) && parsed.subtasks.length > 0) {
          plannedSubtasks = parsed.subtasks.slice(0, 5);
        }
      }
    } catch {
      plannedSubtasks = [];
    }

    if (plannedSubtasks.length === 0) {
      plannedSubtasks = memberAssistants.slice(0, 3).map((m) => ({
        title: `${m.role || m.assistant.name}: ${task.title}`,
        description: task.description,
        assignedAssistantId: m.assistant.id,
      }));
    }

    const allAssistantsMap = new Map(listAssistants().map((a) => [a.id, a]));
    task.subtasks = plannedSubtasks.map((st) => {
      const assignee =
        allAssistantsMap.get(st.assignedAssistantId) || memberAssistants[0].assistant;
      return {
        id: crypto.randomUUID(),
        title: st.title,
        description: st.description,
        assignedAssistantId: assignee.id,
        assignedAssistantName: assignee.name,
        status: 'Pending',
        result: '',
        error: null,
        toolInvocations: [],
      } satisfies SubtaskItem;
    });

    task.progress = 25;
    appendTaskLog(
      task,
      coordinator.name,
      `Created ${task.subtasks.length} subtask(s). Starting execution...`,
      'success'
    );
    saveTaskUpdate(task);

    const completedReports: string[] = [];
    let anyWaitingApproval = false;
    let anyFailed = false;

    for (let i = 0; i < task.subtasks.length; i++) {
      if (controller.signal.aborted) throw new Error('AbortError');
      const sub = task.subtasks[i];
      const assignee =
        (sub.assignedAssistantId && allAssistantsMap.get(sub.assignedAssistantId)) ||
        coordinator;

      sub.status = 'In Progress';
      appendTaskLog(task, assignee.name, `Starting subtask: ${sub.title}`, 'info');
      saveTaskUpdate(task);

      try {
        const subPrompt = buildAssistantSystemPrompt(
          assignee,
          `${memoryBlock}\n\nOverall Team Task: ${task.title}\nPrevious Subtask Findings:\n${
            completedReports.length > 0 ? completedReports.join('\n\n') : 'None yet.'
          }`
        );

        const subTurn = await generateAssistantTurn({
          assistant: assignee,
          systemInstruction: subPrompt,
          history: [],
          userMessage: `Assigned Subtask: ${sub.title}\n\nInstructions:\n${sub.description}`,
          taskId: task.id,
          abortSignal: controller.signal,
          onToolEvent: (rec) => {
            appendTaskLog(
              task,
              assignee.name,
              `[${sub.title}] Tool ${rec.tool}: ${rec.summary}`,
              rec.success ? 'success' : 'warning'
            );
            saveTaskUpdate(task);
          },
        });

        sub.result = subTurn.text;
        sub.toolInvocations = subTurn.toolInvocations;
        const proposedPatch = subTurn.toolInvocations.some(
          (t) => t.tool === 'propose_file_change' && t.success
        );
        if (proposedPatch) anyWaitingApproval = true;
        sub.status = proposedPatch ? 'Waiting for Approval' : 'Completed';
        completedReports.push(`### ${assignee.name} — ${sub.title}\n${subTurn.text}`);
        appendTaskLog(task, assignee.name, `Finished subtask: ${sub.title}`, 'success');
      } catch (err) {
        const errMsg = formatProviderError(assignee.provider, err);
        sub.status = 'Failed';
        sub.error = errMsg;
        anyFailed = true;
        appendTaskLog(task, assignee.name, `Subtask failed: ${errMsg}`, 'error');
        if (controller.signal.aborted) throw err;
      }

      task.progress = Math.min(85, 25 + Math.round(((i + 1) / task.subtasks.length) * 60));
      saveTaskUpdate(task);
    }

    // Coordinator synthesis
    appendTaskLog(task, coordinator.name, 'Synthesizing final team report...', 'info');
    saveTaskUpdate(task);

    const synthTurn = await generateAssistantTurn({
      assistant: { ...coordinator, toolPermissions: [] },
      systemInstruction: buildAssistantSystemPrompt(
        coordinator,
        `${memoryBlock}\n\nSynthesize all team member findings into an actionable, clear final report for the user.`
      ),
      history: [],
      userMessage: `Task: ${task.title}\nDescription: ${task.description}\n\nTeam Subtask Results:\n${completedReports.join('\n\n')}`,
      taskId: task.id,
      abortSignal: controller.signal,
    });

    task.result = synthTurn.text + '\n\n---\n\n' + completedReports.join('\n\n');
    task.progress = 100;
    task.status = anyWaitingApproval
      ? 'Waiting for Approval'
      : anyFailed && completedReports.length === 0
      ? 'Failed'
      : 'Completed';
    appendTaskLog(task, coordinator.name, `Final report ready (${task.status}).`, 'success');
    saveTaskUpdate(task);
    return task;
  } catch (err) {
    const errMsg = formatProviderError('Task Engine', err);
    task.status = 'Failed';
    task.errorInfo = errMsg;
    appendTaskLog(task, 'Studio Engine', errMsg, 'error');
    saveTaskUpdate(task);
    return task;
  } finally {
    activeTaskControllers.delete(taskId);
  }
}

export function resolveMentionedAssistants(
  text: string,
  candidates: Assistant[]
): Assistant[] {
  const lower = text.toLowerCase();
  return candidates.filter((a) => {
    const n = a.name.toLowerCase();
    return lower.includes(`@${n}`) || new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text);
  });
}

export function createSavedMessage(params: {
  conversationId: string;
  senderType: 'user' | 'assistant' | 'system';
  assistantId?: string | null;
  assistantName?: string;
  roleLabel?: string;
  content: string;
  attachments?: ChatMessage['attachments'];
  toolInvocations?: ChatMessage['toolInvocations'];
  sources?: ChatMessage['sources'];
  modelUsed?: string;
  providerUsed?: string;
  roundNumber?: number | null;
  replyToId?: string | null;
}): ChatMessage {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO messages (
      id, conversation_id, sender_type, assistant_id, assistant_name, role_label,
      content, attachments, tool_invocations, sources, model_used, provider_used,
      round_number, reply_to_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.conversationId,
    params.senderType,
    params.assistantId || null,
    params.assistantName || '',
    params.roleLabel || '',
    params.content,
    JSON.stringify(params.attachments || []),
    JSON.stringify(params.toolInvocations || []),
    JSON.stringify(params.sources || []),
    params.modelUsed || '',
    params.providerUsed || '',
    params.roundNumber ?? null,
    params.replyToId || null,
    now,
    now
  );

  db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, params.conversationId);

  return {
    id,
    conversationId: params.conversationId,
    senderType: params.senderType,
    assistantId: params.assistantId || null,
    assistantName: params.assistantName || '',
    roleLabel: params.roleLabel || '',
    content: params.content,
    attachments: params.attachments || [],
    toolInvocations: params.toolInvocations || [],
    sources: params.sources || [],
    modelUsed: params.modelUsed || '',
    providerUsed: params.providerUsed || '',
    roundNumber: params.roundNumber ?? null,
    replyToId: params.replyToId || null,
    createdAt: now,
    updatedAt: now,
  };
}

export function loadConversationMessages(conversationId: string): ChatMessage[] {
  return listMessages(conversationId);
}
