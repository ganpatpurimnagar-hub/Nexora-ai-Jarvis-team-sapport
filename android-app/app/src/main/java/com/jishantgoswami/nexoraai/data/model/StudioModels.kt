package com.jishantgoswami.nexoraai.data.model

import kotlinx.serialization.Serializable

@Serializable
data class ProviderConfig(val id:String="", val name:String="", val type:String="custom", val connectionType:String="manual_handoff", val endpoint:String="", val defaultModel:String="", val hasKey:Boolean=false, val keySource:String="none", val maskedKey:String="", val capabilities:List<String> = emptyList(), val limitations:String="", val manualHandoffUrl:String?=null, val supportsApi:Boolean=false, val status:String="untested", val lastError:String?=null, val lastCheckedAt:String?=null, val updatedAt:String="")
@Serializable
data class Assistant(val id:String="", val name:String="", val provider:String="custom", val providerId:String="", val model:String="", val reasoningLevel:String?=null, val systemPrompt:String="", val personality:String="", val communicationStyle:String="", val languagePreference:String="auto", val role:String="", val projectContext:String="", val memoryEnabled:Boolean=false, val memorySummary:String="", val toolPermissions:List<String> = emptyList(), val canCollaborate:Boolean=true, val avatarColor:String="#10F5A0", val createdAt:String="", val updatedAt:String="")
@Serializable
data class TeamMember(val assistantId:String="", val role:String="", val sortOrder:Int=0, val assistant:Assistant?=null)
@Serializable
data class Team(val id:String="", val name:String="", val description:String="", val coordinatorId:String?=null, val sharedInstructions:String="", val sharedMemory:String="", val members:List<TeamMember> = emptyList(), val createdAt:String="", val updatedAt:String="")
@Serializable
data class Conversation(val id:String="", val title:String="", val mode:String="single", val assistantId:String?=null, val assistantIds:List<String> = emptyList(), val teamId:String?=null, val maxRounds:Int=1, val discussionPaused:Boolean=false, val createdAt:String="", val updatedAt:String="")
@Serializable
data class MessageAttachment(val id:String="", val name:String="", val path:String?=null, val language:String?=null, val content:String="", val size:Int=0)
@Serializable
data class ToolSource(val title:String="", val uri:String="")
@Serializable
data class ToolInvocationRecord(val tool:String="", val input:String="", val success:Boolean=false, val summary:String="", val sources:List<ToolSource> = emptyList(), val filesTouched:List<String> = emptyList(), val timestamp:String="")
@Serializable
data class ChatMessage(val id:String="", val conversationId:String="", val senderType:String="assistant", val assistantId:String?=null, val assistantName:String="", val roleLabel:String="", val content:String="", val attachments:List<MessageAttachment> = emptyList(), val toolInvocations:List<ToolInvocationRecord> = emptyList(), val sources:List<ToolSource> = emptyList(), val modelUsed:String="", val providerUsed:String="", val roundNumber:Int?=null, val replyToId:String?=null, val createdAt:String="", val updatedAt:String="")
@Serializable
data class SubtaskItem(val id:String="", val title:String="", val description:String="", val assignedAssistantId:String?=null, val assignedAssistantName:String="", val status:String="Pending", val result:String="", val error:String?=null, val toolInvocations:List<ToolInvocationRecord> = emptyList())
@Serializable
data class TaskLogEntry(val timestamp:String="", val actor:String="", val message:String="", val level:String="info")
@Serializable
data class StudioTask(val id:String="", val title:String="", val description:String="", val assignedAssistantId:String?=null, val assignedTeamId:String?=null, val status:String="Pending", val progress:Int=0, val subtasks:List<SubtaskItem> = emptyList(), val logs:List<TaskLogEntry> = emptyList(), val result:String="", val errorInfo:String?=null, val requiredPermissions:List<String> = emptyList(), val conversationId:String?=null, val createdAt:String="", val updatedAt:String="")
@Serializable
data class ProjectFile(val id:String="", val path:String="", val name:String="", val content:String="", val language:String="", val size:Int=0, val source:String="upload", val githubSha:String?=null, val branch:String?=null, val updatedAt:String="")
@Serializable
data class PendingPatch(val id:String="", val filePath:String="", val originalContent:String="", val proposedContent:String="", val summary:String="", val assistantId:String?=null, val assistantName:String="", val providerUsed:String?=null, val taskId:String?=null, val status:String="pending", val commitSha:String?=null, val approvedAt:String?=null, val createdAt:String="")
@Serializable
data class MemoryEntry(val id:String="", val scope:String="project", val scopeId:String="", val category:String="fact", val title:String="", val content:String="", val createdAt:String="", val updatedAt:String="")
@Serializable
data class OfflineNote(val id:String="", val title:String="", val content:String="", val createdAt:String="")
@Serializable
data class OfflineLocalTask(val id:String="", val title:String="", val completed:Boolean=false, val createdAt:String="") { val done:Boolean get() = completed }
@Serializable
data class GitHubStatus(val connected:Boolean=false, val oauthConfigured:Boolean=false, val authMethod:String="none", val username:String?=null, val avatarUrl:String?=null, val selectedRepo:String="", val selectedBranch:String="", val workingBranch:String="", val projectDir:String="", val updatedAt:String?=null)
@Serializable
data class GitHubRepoInfo(val fullName:String="", val name:String="", val private:Boolean=false, val defaultBranch:String="main", val description:String?=null, val htmlUrl:String="")
@Serializable
data class GitHubBranchInfo(val name:String="", val protected:Boolean=false, val sha:String="")
@Serializable
data class GitHubTreeEntry(val path:String="", val name:String="", val type:String="", val size:Int?=null, val sha:String?=null)
@Serializable
data class AuditEntry(val id:String="", val actor:String="", val provider:String="", val action:String="", val target:String="", val status:String="proposed", val details:String="", val commitSha:String?=null, val createdAt:String="")
@Serializable
data class BuildWorkflowInfo(val repo:String="", val branch:String="", val detectedBuildSystem:List<String> = emptyList(), val workflows:List<WorkflowInfo> = emptyList(), val runs:List<WorkflowRunInfo> = emptyList(), val error:String?=null)
@Serializable
data class WorkflowInfo(val id:Long=0, val name:String="", val path:String="", val state:String="")
@Serializable
data class WorkflowRunInfo(val id:Long=0, val name:String="", val status:String="", val conclusion:String?=null, val headBranch:String="", val headSha:String="", val htmlUrl:String="", val createdAt:String="", val plainSummary:String="", val artifacts:List<WorkflowArtifact> = emptyList())
@Serializable
data class WorkflowArtifact(val id:Long=0, val name:String="", val sizeInBytes:Long=0, val expired:Boolean=false, val downloadUrl:String="")
@Serializable
data class SupportCodingTask(val id:String="", val instruction:String="", val clarificationQuestion:String?=null, val clarificationAnswer:String?=null, val status:String="Planning", val repo:String="", val baseBranch:String="main", val featureBranch:String="", val providerId:String="", val providerName:String="", val modelUsed:String="", val costNote:String="", val planSummary:String="", val filesInspected:List<String> = emptyList(), val intendedFiles:List<SupportProposedFile> = emptyList(), val requiresSecurityApproval:Boolean=false, val planApproved:Boolean=false, val patchIds:List<String> = emptyList(), val testChecks:List<SupportTestCheck> = emptyList(), val commitShas:List<CommitSha> = emptyList(), val prUrl:String?=null, val errorMessage:String?=null, val limitations:List<String> = emptyList(), val logs:List<SupportTaskLog> = emptyList(), val createdAt:String="", val updatedAt:String="")
@Serializable
data class SupportProposedFile(val path:String="", val action:String="create", val reason:String="", val securitySensitive:Boolean=false, val patchId:String?=null)
@Serializable
data class SupportTestCheck(val name:String="", val passed:Boolean=false, val output:String="")
@Serializable
data class CommitSha(val path:String="", val sha:String="")
@Serializable
data class SupportTaskLog(val timestamp:String="", val stage:String="", val message:String="")
@Serializable
data class StaticDiagnosticsResponse(val passed:Boolean=false, val summary:String="", val scannedFiles:Int=0, val findings:List<StaticDiagnosticFinding> = emptyList(), val checks:List<SupportTestCheck> = emptyList())
@Serializable
data class StaticDiagnosticFinding(val file:String="", val line:Int=0, val severity:String="low", val issue:String="")
@Serializable
data class QuickSearchResponse(val query:String="", val mode:String="", val items:List<QuickSearchResult> = emptyList())
@Serializable
data class QuickSearchResult(val title:String="", val url:String="", val snippet:String="")

@Serializable
data class HealthResponse(
    val ok:Boolean=false,
    val status:String="unknown",
    val service:String="",
    val version:String="",
    val database:String="",
    val geminiConfigured:Boolean=false,
    val configuredModel:String="",
    val fallbackModel:String?=null,
    val cloudRun:Boolean=false,
    val cloudRunService:String?=null,
    val publicUrl:String?=null
)
@Serializable
data class AndroidAuditReport(
    val scannedFiles:Int=0,
    val minSdk:String?=null,
    val targetSdk:String?=null,
    val compileSdk:String?=null,
    val apkCiReady:Boolean=false,
    val findings:List<AndroidAuditFinding> = emptyList()
)
@Serializable
data class AndroidAuditFinding(
    val category:String="",
    val severity:String="low",
    val file:String="",
    val line:Int=0,
    val title:String="",
    val recommendation:String=""
)


@Serializable
data class AssistantsResponse(val assistants: List<Assistant> = emptyList())

@Serializable
data class SupportTasksResponse(
    val tasks: List<SupportCodingTask> = emptyList(),
    val patches: List<PendingPatch> = emptyList(),
    val task: SupportCodingTask? = null
)

@Serializable
data class ProvidersResponse(val providers: List<ProviderConfig> = emptyList())

@Serializable
data class TeamsResponse(val teams: List<Team> = emptyList())

@Serializable
data class ConversationsResponse(val conversations: List<Conversation> = emptyList())

@Serializable
data class MessagesResponse(val messages: List<ChatMessage> = emptyList())

@Serializable
data class TasksResponse(val tasks: List<StudioTask> = emptyList())

@Serializable
data class FilesAndPatchesResponse(
    val files: List<ProjectFile> = emptyList(),
    val patches: List<PendingPatch> = emptyList()
)

@Serializable
data class MemoryResponse(val entries: List<MemoryEntry> = emptyList())

@Serializable
data class AuditTrailResponse(val entries: List<AuditEntry> = emptyList())

@Serializable
data class StreamConversationUpdated(val id: String = "", val title: String = "")

@Serializable
data class StreamAssistantStart(
    val assistantId: String = "",
    val assistantName: String = "",
    val roleLabel: String = "",
    val provider: String = "",
    val model: String = "",
    val roundNumber: Int? = null
)

@Serializable
data class StreamAssistantDelta(val assistantId: String = "", val delta: String = "")

@Serializable
data class StreamToolEvent(val assistantId: String = "", val record: ToolInvocationRecord = ToolInvocationRecord())

@Serializable
data class StreamAssistantError(
    val assistantId: String = "",
    val assistantName: String = "",
    val error: String = ""
)

@Serializable
sealed interface StreamEvent {
    @Serializable data class UserMessage(val message: ChatMessage) : StreamEvent
    @Serializable data class ConversationUpdated(val id: String, val title: String) : StreamEvent
    @Serializable data class AssistantStart(
        val assistantId: String, val assistantName: String, val roleLabel: String,
        val roundNumber: Int?
    ) : StreamEvent
    @Serializable data class AssistantDelta(val assistantId: String, val delta: String) : StreamEvent
    @Serializable data class ToolEvent(val assistantId: String, val record: ToolInvocationRecord) : StreamEvent
    @Serializable data class AssistantDone(val message: ChatMessage) : StreamEvent
    @Serializable data class AssistantError(val assistantId: String, val assistantName: String, val error: String) : StreamEvent
    @Serializable data class TaskCompleted(val task: StudioTask) : StreamEvent
    @Serializable data class Error(val message: String) : StreamEvent
    @Serializable data object Done : StreamEvent
}


@Serializable
data class AssistantMutationResponse(val assistant: Assistant = Assistant(), val assistants: List<Assistant> = emptyList())
@Serializable
data class TeamMutationResponse(val team: Team = Team(), val teams: List<Team> = emptyList())
@Serializable
data class ConversationMutationResponse(val conversation: Conversation = Conversation(), val conversations: List<Conversation> = emptyList())
@Serializable
data class TaskMutationResponse(val task: StudioTask = StudioTask(), val tasks: List<StudioTask> = emptyList())
@Serializable
data class GitHubReposResponse(val repos: List<GitHubRepoInfo> = emptyList())
@Serializable
data class GitHubBranchesResponse(val branches: List<GitHubBranchInfo> = emptyList())
@Serializable
data class GitHubTreeResponse(val repo: String = "", val branch: String = "", val path: String = "", val entries: List<GitHubTreeEntry> = emptyList())
@Serializable
data class GitHubAuthUrlResponse(val configured: Boolean = false, val redirectUri: String = "", val url: String? = null, val message: String? = null)
@Serializable
data class GitHubCommitResponse(val ok: Boolean = false, val repo: String = "", val baseBranch: String = "", val workingBranch: String = "", val committedFiles: List<String> = emptyList(), val commitShas: List<CommitSha> = emptyList(), val prUrl: String? = null)
@Serializable
data class GitHubDispatchResponse(val ok: Boolean = false, val repo: String = "", val branch: String = "", val workflowId: String = "")
@Serializable
data class ProviderTestResponse(val ok: Boolean = false, val message: String = "", val modelUsed: String = "", val providers: List<ProviderConfig> = emptyList())
@Serializable
data class ProviderSaveResponse(val providers: List<ProviderConfig> = emptyList(), val updatedId: String = "")
@Serializable
data class QuickSearchResponseCompat(val mode: String = "", val items: List<QuickSearchResult> = emptyList())
@Serializable
data class TaskExecutionResponse(val started: Boolean = false, val taskId: String = "")
@Serializable
data class TaskStopResponse(val stopped: Boolean = false, val tasks: List<StudioTask> = emptyList())
@Serializable
data class GitHubImportResponse(val importedCount: Int = 0, val scannedCount: Int = 0, val repo: String = "", val branch: String = "")
@Serializable
data class GitHubImportFileResponse(val file: ProjectFile? = null, val files: List<ProjectFile> = emptyList(), val patches: List<PendingPatch> = emptyList())
@Serializable
data class ExportBundleResponse(val exportedAt: String = "", val project: String = "", val fileCount: Int = 0, val files: List<ExportedProjectFile> = emptyList())
@Serializable
data class ExportedProjectFile(val path: String = "", val language: String = "", val source: String = "", val content: String = "")
@Serializable
data class WorkspacePlanResponse(val plan: List<ProposedPlanStep> = emptyList(), val plannedBy: String = "")
@Serializable
data class ProposedPlanStep(val id: String = "", val role: String = "", val targetId: String = "", val targetName: String = "", val providerId: String = "", val instruction: String = "", val expectedOutput: String = "", val requiresApproval: Boolean = false)


@Serializable
data class SummarizeResponse(val message: ChatMessage? = null)
