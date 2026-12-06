package com.jishantgoswami.nexoraai.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jishantgoswami.nexoraai.ui.components.EmptyStateCard
import com.jishantgoswami.nexoraai.ui.components.PatchReviewCard
import com.jishantgoswami.nexoraai.ui.components.StatusTag
import com.jishantgoswami.nexoraai.ui.theme.NexoraColors
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraUiState
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraViewModel

@Composable
fun SupportAgentScreen(
    state: NexoraUiState,
    viewModel: NexoraViewModel,
    onOpenUrl: (String) -> Unit
) {
    var instruction by remember { mutableStateOf("") }
    var featureBranch by remember(state.githubStatus.workingBranch) {
        mutableStateOf(
            state.githubStatus.workingBranch
                .takeIf { it.isNotBlank() && it != "main" && it != "master" }
                ?: "feature/nexora-support-task"
        )
    }
    var clarificationAnswer by remember { mutableStateOf("") }
    var securityApproved by remember { mutableStateOf(false) }
    var commitMessage by remember { mutableStateOf("") }
    var createPr by remember { mutableStateOf(true) }

    val selectedTask = remember(state.supportTasks, state.selectedSupportTaskId) {
        state.supportTasks.firstOrNull { it.id == state.selectedSupportTaskId }
            ?: state.supportTasks.firstOrNull()
    }

    LaunchedEffect(selectedTask?.id) {
        securityApproved = false
        commitMessage = selectedTask?.let { "feat: ${it.instruction.take(48)}" }.orEmpty()
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                "JARVIS AI Support Team",
                                color = NexoraColors.TextPrimary,
                                fontWeight = FontWeight.Bold,
                                fontSize = 16.sp
                            )
                            Text(
                                "${state.githubStatus.selectedRepo} (${if (state.githubStatus.connected) "GitHub Connected" else "OAuth Optional / Workspace"})",
                                color = NexoraColors.TextMuted,
                                fontSize = 11.sp
                            )
                        }
                        StatusTag("Safe Feature Branch", NexoraColors.Neon)
                    }

                    OutlinedTextField(
                        value = instruction,
                        onValueChange = { instruction = it },
                        label = { Text("Instruction (Hindi / Hinglish / English)") },
                        placeholder = { Text("e.g. JARVIS ka chat screen bug fix karo") },
                        minLines = 2,
                        maxLines = 4,
                        modifier = Modifier.fillMaxWidth()
                    )

                    OutlinedTextField(
                        value = featureBranch,
                        onValueChange = { featureBranch = it },
                        label = { Text("Target Feature Branch (never main)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )

                    Button(
                        onClick = {
                            val req = instruction
                            instruction = ""
                            viewModel.createSupportTask(req, featureBranch)
                        },
                        enabled = instruction.isNotBlank() && state.backendUrl.isNotBlank(),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = NexoraColors.Neon,
                            contentColor = NexoraColors.Canvas
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Filled.AutoFixHigh, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Inspect Repo & Create Plan", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }

        if (state.supportTasks.isNotEmpty()) {
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    state.supportTasks.forEach { task ->
                        FilterChip(
                            selected = task.id == selectedTask?.id,
                            onClick = { viewModel.selectSupportTask(task.id) },
                            label = {
                                Text(
                                    "${task.status}: ${task.instruction.take(22)}",
                                    fontSize = 11.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        )
                    }
                }
            }
        }

        if (selectedTask == null) {
            item {
                EmptyStateCard(
                    title = "No Coding Agent Tasks Yet",
                    subtitle = "Describe a bug fix or feature above in Hindi, Hinglish, or English. The agent inspects files, drafts a plan, waits for your approval, runs checks, and only commits to your feature branch when approved."
                )
            }
        } else {
            item {
                val stageColor = when (selectedTask.status) {
                    "Completed" -> NexoraColors.Neon
                    "Failed" -> NexoraColors.Danger
                    "Waiting for Approval" -> NexoraColors.Amber
                    else -> NexoraColors.JarvisBlue
                }
                Surface(
                    color = NexoraColors.Surface,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, NexoraColors.Border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            StatusTag(selectedTask.status, stageColor)
                            IconButton(
                                onClick = { viewModel.deleteSupportTask(selectedTask.id) },
                                modifier = Modifier.size(28.dp)
                            ) {
                                Icon(
                                    Icons.Filled.Delete,
                                    contentDescription = "Delete task",
                                    tint = NexoraColors.Danger,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }

                        Text(
                            selectedTask.instruction,
                            color = NexoraColors.TextPrimary,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 14.sp
                        )

                        Text(
                            "Branch: ${selectedTask.featureBranch} <- ${selectedTask.baseBranch}",
                            color = NexoraColors.TextMuted,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp
                        )

                        if (!selectedTask.errorMessage.isNullOrBlank()) {
                            Surface(
                                color = NexoraColors.Danger.copy(alpha = 0.12f),
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, NexoraColors.Danger.copy(alpha = 0.4f))
                            ) {
                                Text(
                                    selectedTask.errorMessage,
                                    color = NexoraColors.Danger,
                                    fontSize = 12.sp,
                                    modifier = Modifier.padding(10.dp)
                                )
                            }
                        }

                        if (!selectedTask.clarificationQuestion.isNullOrBlank() &&
                            selectedTask.clarificationAnswer.isNullOrBlank()
                        ) {
                            Text(
                                "Clarification Needed: ${selectedTask.clarificationQuestion}",
                                color = NexoraColors.Amber,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium
                            )
                            OutlinedTextField(
                                value = clarificationAnswer,
                                onValueChange = { clarificationAnswer = it },
                                label = { Text("Your answer") },
                                modifier = Modifier.fillMaxWidth()
                            )
                            Button(
                                onClick = {
                                    val ans = clarificationAnswer
                                    clarificationAnswer = ""
                                    viewModel.clarifySupportTask(selectedTask.id, ans)
                                },
                                enabled = clarificationAnswer.isNotBlank()
                            ) {
                                Text("Submit Clarification")
                            }
                        }

                        if (selectedTask.planSummary.isNotBlank()) {
                            Text("Plan Summary", color = NexoraColors.Neon, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                            Text(selectedTask.planSummary, color = NexoraColors.TextPrimary, fontSize = 13.sp)
                        }

                        if (selectedTask.intendedFiles.isNotEmpty()) {
                            Text("Intended Files", color = NexoraColors.JarvisBlue, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                            selectedTask.intendedFiles.forEach { file ->
                                Surface(
                                    color = NexoraColors.Elevated,
                                    shape = RoundedCornerShape(8.dp),
                                    border = BorderStroke(1.dp, NexoraColors.Border),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(8.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween
                                        ) {
                                            Text(
                                                file.path,
                                                color = NexoraColors.TextPrimary,
                                                fontFamily = FontFamily.Monospace,
                                                fontSize = 12.sp,
                                                modifier = Modifier.weight(1f)
                                            )
                                            StatusTag(file.action.uppercase(), NexoraColors.JarvisBlue)
                                        }
                                        if (file.reason.isNotBlank()) {
                                            Text(file.reason, color = NexoraColors.TextMuted, fontSize = 11.sp)
                                        }
                                        if (file.securitySensitive) {
                                            Text(
                                                "Security-sensitive file — explicit approval required",
                                                color = NexoraColors.Amber,
                                                fontSize = 11.sp
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        if (!selectedTask.planApproved && selectedTask.status == "Waiting for Approval") {
                            if (selectedTask.requiresSecurityApproval) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(
                                        checked = securityApproved,
                                        onCheckedChange = { securityApproved = it }
                                    )
                                    Text(
                                        "I explicitly approve modifying security-sensitive files listed above.",
                                        color = NexoraColors.Amber,
                                        fontSize = 12.sp
                                    )
                                }
                            }
                            Button(
                                onClick = { viewModel.approveSupportPlan(selectedTask.id, securityApproved) },
                                enabled = !selectedTask.requiresSecurityApproval || securityApproved,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = NexoraColors.Neon,
                                    contentColor = NexoraColors.Canvas
                                ),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("Approve Plan & Generate Diffs", fontWeight = FontWeight.SemiBold)
                            }
                        }

                        // Linked Patches
                        val taskPatches = state.patches.filter { it.id in selectedTask.patchIds }
                        if (taskPatches.isNotEmpty()) {
                            Text("Generated Diffs", color = NexoraColors.Neon, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                            taskPatches.forEach { patch ->
                                PatchReviewCard(
                                    patch = patch,
                                    onApprove = { viewModel.approvePatch(patch.id) },
                                    onReject = { viewModel.rejectPatch(patch.id) }
                                )
                            }
                        }

                        // Test Checks
                        if (selectedTask.testChecks.isNotEmpty()) {
                            Text("Verification Checks", color = NexoraColors.JarvisBlue, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                            selectedTask.testChecks.forEach { chk ->
                                Surface(
                                    color = NexoraColors.Canvas,
                                    shape = RoundedCornerShape(8.dp),
                                    border = BorderStroke(
                                        1.dp,
                                        if (chk.passed) NexoraColors.Neon.copy(alpha = 0.4f) else NexoraColors.Danger.copy(alpha = 0.4f)
                                    ),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(8.dp)) {
                                        Text(
                                            "${if (chk.passed) "PASS" else "FAIL"}: ${chk.name}",
                                            color = if (chk.passed) NexoraColors.Neon else NexoraColors.Danger,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                        Text(chk.output, color = NexoraColors.TextMuted, fontSize = 11.sp)
                                    }
                                }
                            }
                        }

                        // Commit to Feature Branch
                        if (selectedTask.planApproved && selectedTask.commitShas.isEmpty() && taskPatches.isNotEmpty()) {
                            OutlinedTextField(
                                value = commitMessage,
                                onValueChange = { commitMessage = it },
                                label = { Text("Commit Message") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(checked = createPr, onCheckedChange = { createPr = it })
                                Text("Create GitHub Pull Request after commit", color = NexoraColors.TextPrimary, fontSize = 12.sp)
                            }
                            Button(
                                onClick = { viewModel.commitSupportTask(selectedTask.id, commitMessage, createPr) },
                                enabled = state.githubStatus.connected,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = NexoraColors.JarvisBlue,
                                    contentColor = NexoraColors.Canvas
                                ),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Icon(Icons.Filled.CloudUpload, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    if (state.githubStatus.connected) "Commit to ${selectedTask.featureBranch}" else "Connect GitHub in Workbench to Commit",
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                        }

                        if (!selectedTask.prUrl.isNullOrBlank()) {
                            Button(
                                onClick = { onOpenUrl(selectedTask.prUrl) },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = NexoraColors.Neon,
                                    contentColor = NexoraColors.Canvas
                                )
                            ) {
                                Text("Open Pull Request on GitHub", fontWeight = FontWeight.SemiBold)
                            }
                        }

                        if (selectedTask.limitations.isNotEmpty()) {
                            Text("Limitations", color = NexoraColors.Amber, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                            selectedTask.limitations.forEach { lim ->
                                Text("• $lim", color = NexoraColors.TextMuted, fontSize = 11.sp)
                            }
                        }

                        if (selectedTask.logs.isNotEmpty()) {
                            Text("Agent Logs", color = NexoraColors.TextMuted, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                            selectedTask.logs.takeLast(8).forEach { log ->
                                Text(
                                    "[${log.stage}] ${log.message}",
                                    color = NexoraColors.TextMuted,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 11.sp
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
