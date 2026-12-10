package com.jishantgoswami.nexoraai.data.model

data class ProviderConfig(val id:String="", val name:String="", val type:String="custom", val connectionType:String="manual_handoff", val endpoint:String="", val defaultModel:String="", val hasKey:Boolean=false, val keySource:String="none", val maskedKey:String="", val capabilities:List<String> = emptyList(), val limitations:String="", val manualHandoffUrl:String?=null, val supportsApi:Boolean=false, val status:String="untested", val lastError:String?=null, val lastCheckedAt:String?=null, val updatedAt:String="")
data class Assistant(val id:String="", val name:String="", val provider:String="custom", val providerId:String="", val model:String="", val reasoningLevel:String?=null, val systemPrompt:String="", val personality:String="", val communicationStyle:String="", val languagePreference:String="auto", val role:String="", val projectContext:String="", val memoryEnabled:Boolean=false, val memorySummary:String="", val toolPermissions:List<String> = emptyList(), val canCollaborate:Boolean=true, val avatarColor:String="#10F5A0", val createdAt:String="", val updatedAt:String="")
data class TeamMember(val assistantId:String="", val role:String="", val sortOrder:Int=0, val assistant:Assistant?=null)
data class Team(val id:String="", val name:String="", val description:String="", val coordinatorId:String?=null, val sharedInstructions:String="", val sharedMemory:String="", val members:List<TeamMember> = emptyList(), val createdAt:String="", val updatedAt:String="")
data class Conversation(val id:String="", val title:String="", val mode:String="single", val assistantId:String?=null, val assistantIds:List<String> = emptyList(), val teamId:String?=null, val maxRounds:Int=1, val discussionPaused:Boolean=false, val createdAt:String="", val updatedAt:String="")
data class MessageAttachment(val id:String="", val name:String="", val path:String?=null, val language:String?=null, val content:String="", val size:Int=0)
data class ToolSource(val title:String="", val uri:String="")
data class ToolInvocationRecord(val tool:String="", val input:String="", val success:Boolean=false, val summary:String="", val sources:List<ToolSource> = emptyList(), val filesTouched:List<String> = emptyList(), val timestamp:String="")
data class ChatMessage(val id:String="", val conversationId:String="", val senderType:String="assistant", val assistantId:String?=null, val assistantName:String="", val roleLabel:String="", val content:String="", val attachments:List<MessageAttachment> = emptyList(), val toolInvocations:List<ToolInvocationRecord> = emptyList(), val sources:List<ToolSource> = emptyList(), val modelUsed:String="", val providerUsed:String="", val roundNumber:Int?=null, val replyToId:String?=null, val createdAt:String="", val updatedAt:String="")
data class SubtaskItem(val id:String="", val title:String="", val description:String="", val assignedAssistantId:String?=null, val assignedAssistantName:String="", val status:String="Pending", val result:String="", val error:String?=null, val toolInvocations:List<ToolInvocationRecord> = emptyList())
data class TaskLogEntry(val timestamp:String="", val actor:String="", val message:String="", val level:String="info")
data class StudioTask(val id:String="", val title:String="", val description:String="", val assignedAssistantId:String?=null, val assignedTeamId:String?=null, val status:String="Pending", val progress:Int=0, val subtasks:List<SubtaskItem> = emptyList(), val logs:List<TaskLogEntry> = emptyList(), val result:String="", val errorInfo:String?=null, val requiredPermissions:List<String> = emptyList(), val conversationId:String?=null, val createdAt:String="", val updatedAt:String="")
data class ProjectFile(val id:String="", val path:String="", val name:String="", val content:String="", val language:String="", val size:Int=0, val source:String="upload", val githubSha:String?=null, val branch:String?=null, val updatedAt:String="")
data class PendingPatch(val id:String="", val filePath:String="", val originalContent:String="", val proposedContent:String="", val summary:String="", val assistantId:String?=null, val assistantName:String="", val providerUsed:String?=null, val taskId:String?=null, val status:String="pending", val commitSha:String?=null, val approvedAt:String?=null, val createdAt:String="")
data class MemoryEntry(val id:String="", val scope:String="project", val scopeId:String="", val category:String="fact", val title:String="", val content:String="", val createdAt:String="", val updatedAt:String="")
data class OfflineNote(val id:String="", val title:String="", val content:String="", val createdAt:String="")
data class OfflineLocalTask(val id:String="", val title:String="", val completed:Boolean=false, val createdAt:String="") { val done:Boolean get() = completed }
data class GitHubStatus(val connected:Boolean=false, val oauthConfigured:Boolean=false, val authMethod:String="none", val username:String?=null, val avatarUrl:String?=null, val selectedRepo:String="", val selectedBranch:String="", val workingBranch:String="", val projectDir:String="", val updatedAt:String?=null)
data class GitHubRepoInfo(val fullName:String="", val name:String="", val private:Boolean=false, val defaultBranch:String="main", val description:String?=null, val htmlUrl:String="")
data class GitHubBranchInfo(val name:String="", val protected:Boolean=false, val sha:String="")
data class GitHubTreeEntry(val path:String="", val name:String="", val type:String="", val size:Int?=null, val sha:String?=null)
data class AuditEntry(val id:String="", val actor:String="", val provider:String="", val action:String="", val target:String="", val status:String="proposed", val details:String="", val commitSha:String?=null, val createdAt:String="")
data class BuildWorkflowInfo(val repo:String="", val branch:String="", val detectedBuildSystem:List<String> = emptyList(), val workflows:List<WorkflowInfo> = emptyList(), val runs:List<WorkflowRunInfo> = emptyList(), val error:String?=null)
data class WorkflowInfo(val id:Long=0, val name:String="", val path:String="", val state:String="")
data class WorkflowRunInfo(val id:Long=0, val name:String="", val status:String="", val conclusion:String?=null, val headBranch:String="", val headSha:String="", val htmlUrl:String="", val createdAt:String="", val plainSummary:String="", val artifacts:List<WorkflowArtifact> = emptyList())
data class WorkflowArtifact(val id:Long=0, val name:String="", val sizeInBytes:Long=0, val expired:Boolean=false, val downloadUrl:String="")
data class SupportCodingTask(val id:String="", val instruction:String="", val clarificationQuestion:String?=null, val clarificationAnswer:String?=null, val status:String="Planning", val repo:String="", val baseBranch:String="main", val featureBranch:String="", val providerId:String="", val providerName:String="", val modelUsed:String="", val costNote:String="", val planSummary:String="", val filesInspected:List<String> = emptyList(), val intendedFiles:List<SupportProposedFile> = emptyList(), val requiresSecurityApproval:Boolean=false, val planApproved:Boolean=false, val patchIds:List<String> = emptyList(), val testChecks:List<SupportTestCheck> = emptyList(), val commitShas:List<CommitSha> = emptyList(), val prUrl:String?=null, val errorMessage:String?=null, val limitations:List<String> = emptyList(), val logs:List<SupportTaskLog> = emptyList(), val createdAt:String="", val updatedAt:String="")
data class SupportProposedFile(val path:String="", val action:String="create", val reason:String="", val securitySensitive:Boolean=false, val patchId:String?=null)
data class SupportTestCheck(val name:String="", val passed:Boolean=false, val output:String="")
data class CommitSha(val path:String="", val sha:String="")
data class SupportTaskLog(val timestamp:String="", val stage:String="", val message:String="")
data class StaticDiagnosticsResponse(val passed:Boolean=false, val summary:String="", val scannedFiles:Int=0, val findings:List<StaticDiagnosticFinding> = emptyList(), val checks:List<SupportTestCheck> = emptyList())
data class StaticDiagnosticFinding(val file:String="", val line:Int=0, val severity:String="low", val issue:String="")
data class QuickSearchResponse(val query:String="", val mode:String="", val items:List<QuickSearchResult> = emptyList())
data class QuickSearchResult(val title:String="", val url:String="", val snippet:String="")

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
data class AndroidAuditReport(
    val scannedFiles:Int=0,
    val minSdk:String?=null,
    val targetSdk:String?=null,
    val compileSdk:String?=null,
    val apkCiReady:Boolean=false,
    val findings:List<AndroidAuditFinding> = emptyList()
)
data class AndroidAuditFinding(
    val category:String="",
    val severity:String="low",
    val file:String="",
    val line:Int=0,
    val title:String="",
    val recommendation:String=""
)
