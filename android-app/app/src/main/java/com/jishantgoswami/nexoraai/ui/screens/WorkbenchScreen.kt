package com.jishantgoswami.nexoraai.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.NoteAdd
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
import com.jishantgoswami.nexoraai.data.model.Assistant
import com.jishantgoswami.nexoraai.ui.components.EmptyStateCard
import com.jishantgoswami.nexoraai.ui.components.PatchReviewCard
import com.jishantgoswami.nexoraai.ui.components.StatusTag
import com.jishantgoswami.nexoraai.ui.theme.NexoraColors
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraUiState
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraViewModel
import com.jishantgoswami.nexoraai.ui.viewmodel.WorkbenchSection

@Composable
fun WorkbenchScreen(
    state: NexoraUiState,
    viewModel: NexoraViewModel,
    onImportFilesFromDevice: () -> Unit,
    onExportBundleToDevice: () -> Unit,
    onOpenUrl: (String) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        // Workbench Sub-Tab Strip
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            WorkbenchSection.entries.forEach { sec ->
                FilterChip(
                    selected = state.workbenchSection == sec,
                    onClick = { viewModel.selectWorkbenchSection(sec) },
                    label = { Text(sec.label, fontSize = 12.sp) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = NexoraColors.Neon.copy(alpha = 0.2f),
                        selectedLabelColor = NexoraColors.Neon
                    )
                )
            }
        }

        when (state.workbenchSection) {
            WorkbenchSection.GITHUB_CODE -> GitHubAndCodeSection(
                state = state,
                viewModel = viewModel,
                onImportFilesFromDevice = onImportFilesFromDevice,
                onExportBundleToDevice = onExportBundleToDevice,
                onOpenUrl = onOpenUrl
            )

            WorkbenchSection.ASSISTANTS_TEAMS -> AssistantsAndTeamsSection(
                state = state,
                viewModel = viewModel
            )

            WorkbenchSection.TASKS -> TasksSection(
                state = state,
                viewModel = viewModel
            )

            WorkbenchSection.MEMORY_NOTES -> MemoryAndNotesSection(
                state = state,
                viewModel = viewModel
            )
        }
    }
}

@Composable
private fun GitHubAndCodeSection(
    state: NexoraUiState,
    viewModel: NexoraViewModel,
    onImportFilesFromDevice: () -> Unit,
    onExportBundleToDevice: () -> Unit,
    onOpenUrl: (String) -> Unit
) {
    var repoText by remember(state.githubStatus.selectedRepo) {
        mutableStateOf(state.githubStatus.selectedRepo)
    }
    var baseBranch by remember(state.githubStatus.selectedBranch) {
        mutableStateOf(state.githubStatus.selectedBranch)
    }
    var workBranch by remember(state.githubStatus.workingBranch) {
        mutableStateOf(state.githubStatus.workingBranch)
    }
    var projectDir by remember(state.githubStatus.projectDir) {
        mutableStateOf(state.githubStatus.projectDir)
    }

    val selectedFile = remember(state.files, state.selectedFileId) {
        state.files.firstOrNull { it.id == state.selectedFileId } ?: state.files.firstOrNull()
    }
    var editorContent by remember(selectedFile?.id, selectedFile?.updatedAt) {
        mutableStateOf(selectedFile?.content.orEmpty())
    }
    var patchSummary by remember { mutableStateOf("Update via Nexora Android Workbench") }
    var newFilePath by remember { mutableStateOf("") }
    var showNewFileDialog by remember { mutableStateOf(false) }

    var commitMessage by remember { mutableStateOf("feat: apply approved Nexora Android changes") }
    var createPr by remember { mutableStateOf(true) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        // GitHub Connection & Config Card
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("GitHub Integration", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                            Text(
                                if (state.githubStatus.connected) {
                                    "Connected as @${state.githubStatus.username ?: "user"} (${state.githubStatus.authMethod})"
                                } else {
                                    "Not connected — use OAuth via browser"
                                },
                                color = if (state.githubStatus.connected) NexoraColors.Neon else NexoraColors.TextMuted,
                                fontSize = 12.sp
                            )
                        }
                        if (state.githubStatus.connected) {
                            OutlinedButton(
                                onClick = { viewModel.disconnectGitHub() },
                                border = BorderStroke(1.dp, NexoraColors.Danger.copy(alpha = 0.6f))
                            ) {
                                Text("Disconnect", color = NexoraColors.Danger, fontSize = 12.sp)
                            }
                        } else {
                            Button(
                                onClick = { viewModel.connectGitHubOAuth() },
                                enabled = state.backendUrl.isNotBlank(),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = NexoraColors.Neon,
                                    contentColor = NexoraColors.Canvas
                                )
                            ) {
                                Text("Connect OAuth", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }

                    OutlinedTextField(
                        value = repoText,
                        onValueChange = { repoText = it },
                        label = { Text("Repository (owner/repo)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = baseBranch,
                            onValueChange = { baseBranch = it },
                            label = { Text("Base Branch") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        OutlinedTextField(
                            value = workBranch,
                            onValueChange = { workBranch = it },
                            label = { Text("Feature Branch") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    OutlinedTextField(
                        value = projectDir,
                        onValueChange = { projectDir = it },
                        label = { Text("Optional Subfolder (e.g. android-app)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Button(
                            onClick = { viewModel.saveGitHubConfig(repoText, baseBranch, workBranch, projectDir) }
                        ) {
                            Text("Save Target", fontSize = 12.sp)
                        }
                        OutlinedButton(onClick = { viewModel.syncGitHubRepo() }) {
                            Icon(Icons.Filled.Sync, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Sync Repo", fontSize = 12.sp)
                        }
                        OutlinedButton(onClick = { viewModel.browseGitHubTree("") }) {
                            Icon(Icons.Filled.FolderOpen, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Browse Tree", fontSize = 12.sp)
                        }
                        OutlinedButton(onClick = { viewModel.loadGitHubMetadata() }) {
                            Text("Load Repos", fontSize = 12.sp)
                        }
                    }

                    if (state.githubRepos.isNotEmpty()) {
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            state.githubRepos.take(8).forEach { r ->
                                FilterChip(
                                    selected = r.fullName == repoText,
                                    onClick = {
                                        repoText = r.fullName
                                        baseBranch = r.defaultBranch
                                    },
                                    label = { Text(r.fullName, fontSize = 11.sp) }
                                )
                            }
                        }
                    }

                    if (state.githubTreeEntries.isNotEmpty()) {
                        Surface(
                            color = NexoraColors.Canvas,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, NexoraColors.Border),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        "Tree: /${state.githubTreePath}",
                                        color = NexoraColors.JarvisBlue,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 11.sp
                                    )
                                    if (state.githubTreePath.isNotEmpty()) {
                                        TextButton(
                                            onClick = {
                                                val parent = state.githubTreePath.substringBeforeLast('/', "")
                                                viewModel.browseGitHubTree(parent)
                                            },
                                            contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp)
                                        ) {
                                            Text("Up", fontSize = 11.sp)
                                        }
                                    }
                                }
                                state.githubTreeEntries.take(25).forEach { entry ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            modifier = Modifier.weight(1f)
                                        ) {
                                            Icon(
                                                imageVector = if (entry.type == "dir") Icons.Filled.Folder else Icons.Filled.Description,
                                                contentDescription = null,
                                                tint = if (entry.type == "dir") NexoraColors.Amber else NexoraColors.TextMuted,
                                                modifier = Modifier.size(15.dp)
                                            )
                                            Spacer(Modifier.width(6.dp))
                                            Text(
                                                entry.name,
                                                color = NexoraColors.TextPrimary,
                                                fontSize = 12.sp,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                        TextButton(
                                            onClick = {
                                                if (entry.type == "dir") {
                                                    viewModel.browseGitHubTree(entry.path)
                                                } else {
                                                    viewModel.importSingleGitHubFile(entry.path)
                                                }
                                            },
                                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                                            modifier = Modifier.height(26.dp)
                                        ) {
                                            Text(
                                                if (entry.type == "dir") "Open" else "Import",
                                                color = NexoraColors.Neon,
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
        }

        // Diagnostics & Android APK Audit Card
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Code Diagnostics & Android APK Audit", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Button(
                            onClick = { viewModel.runAndroidAudit() },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = NexoraColors.JarvisBlue,
                                contentColor = NexoraColors.Canvas
                            )
                        ) {
                            Text("Android APK Audit", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                        OutlinedButton(onClick = { viewModel.runStaticDiagnostics() }) {
                            Text("Static Bug Scan", fontSize = 12.sp)
                        }
                    }

                    state.androidAudit?.let { report ->
                        Surface(
                            color = NexoraColors.Canvas,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, NexoraColors.Border),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(
                                    "Files=${report.scannedFiles} | minSdk=${report.minSdk ?: "?"} | targetSdk=${report.targetSdk ?: "?"} | CI Ready=${report.apkCiReady}",
                                    color = NexoraColors.Neon,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 11.sp
                                )
                                report.findings.take(8).forEach { f ->
                                    Text(
                                        "[${f.severity}] ${f.file}:${f.line} — ${f.title}",
                                        color = if (f.severity == "high") NexoraColors.Danger else NexoraColors.Amber,
                                        fontSize = 12.sp
                                    )
                                }
                                if (report.findings.isNotEmpty()) {
                                    TextButton(onClick = { viewModel.askNexoraToFixAudit(report) }) {
                                        Text("Ask Nexora AI to Fix Findings", color = NexoraColors.Neon)
                                    }
                                }
                            }
                        }
                    }

                    state.staticDiagnostics?.let { diag ->
                        Text(
                            "Static Scan: ${diag.scannedFiles} file(s), ${diag.findings.size} issue(s)",
                            color = NexoraColors.TextMuted,
                            fontSize = 12.sp
                        )
                        diag.findings.take(8).forEach { f ->
                            Text(
                                "• [${f.severity}] ${f.file}:${f.line} — ${f.issue}",
                                color = NexoraColors.Amber,
                                fontSize = 11.sp
                            )
                        }
                    }
                }
            }
        }

        // Workspace Files & Code Editor Card
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            "Workspace Files (${state.files.size})",
                            color = NexoraColors.TextPrimary,
                            fontWeight = FontWeight.Bold
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            IconButton(onClick = onImportFilesFromDevice) {
                                Icon(Icons.Filled.UploadFile, contentDescription = "Import local files", tint = NexoraColors.Neon)
                            }
                            IconButton(onClick = { showNewFileDialog = true }) {
                                Icon(Icons.AutoMirrored.Filled.NoteAdd, contentDescription = "New file", tint = NexoraColors.JarvisBlue)
                            }
                            IconButton(
                                onClick = onExportBundleToDevice,
                                enabled = state.files.isNotEmpty()
                            ) {
                                Icon(Icons.Filled.Download, contentDescription = "Export JSON bundle", tint = NexoraColors.TextMuted)
                            }
                        }
                    }

                    if (state.files.isEmpty()) {
                        Text(
                            "No workspace files imported yet. Sync from GitHub or pick local files.",
                            color = NexoraColors.TextMuted,
                            fontSize = 12.sp
                        )
                    } else {
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            state.files.forEach { file ->
                                FilterChip(
                                    selected = file.id == selectedFile?.id,
                                    onClick = { viewModel.selectFile(file.id) },
                                    label = { Text(file.name, fontSize = 11.sp) }
                                )
                            }
                        }

                        if (selectedFile != null) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    selectedFile.path,
                                    color = NexoraColors.JarvisBlue,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 11.sp,
                                    modifier = Modifier.weight(1f)
                                )
                                IconButton(onClick = { viewModel.deleteFile(selectedFile.id) }) {
                                    Icon(Icons.Filled.Delete, contentDescription = "Delete file", tint = NexoraColors.Danger, modifier = Modifier.size(18.dp))
                                }
                            }
                            OutlinedTextField(
                                value = editorContent,
                                onValueChange = { editorContent = it },
                                minLines = 6,
                                maxLines = 14,
                                textStyle = LocalTextStyle.current.copy(
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 12.sp
                                ),
                                modifier = Modifier.fillMaxWidth()
                            )
                            OutlinedTextField(
                                value = patchSummary,
                                onValueChange = { patchSummary = it },
                                label = { Text("Change Summary") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = {
                                        viewModel.proposeManualPatch(selectedFile.path, editorContent, patchSummary)
                                    },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = NexoraColors.Neon,
                                        contentColor = NexoraColors.Canvas
                                    )
                                ) {
                                    Text("Stage Diff Patch", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                }
                                OutlinedButton(
                                    onClick = { viewModel.saveFileDirectly(selectedFile.path, editorContent) }
                                ) {
                                    Text("Save Copy", fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Patches Queue & Commit Card
        if (state.patches.isNotEmpty()) {
            item {
                Surface(
                    color = NexoraColors.Surface,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, NexoraColors.Border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Patch Queue (${state.patches.size})", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                        state.patches.take(8).forEach { patch ->
                            PatchReviewCard(
                                patch = patch,
                                onApprove = { viewModel.approvePatch(patch.id) },
                                onReject = { viewModel.rejectPatch(patch.id) }
                            )
                        }
                        val approvedCount = state.patches.count { it.status == "approved" && it.commitSha == null }
                        if (approvedCount > 0) {
                            OutlinedTextField(
                                value = commitMessage,
                                onValueChange = { commitMessage = it },
                                label = { Text("Commit Message") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(checked = createPr, onCheckedChange = { createPr = it })
                                Text("Create Pull Request", color = NexoraColors.TextPrimary, fontSize = 12.sp)
                            }
                            Button(
                                onClick = { viewModel.commitApprovedPatches(workBranch, commitMessage, createPr) },
                                enabled = state.githubStatus.connected,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = NexoraColors.JarvisBlue,
                                    contentColor = NexoraColors.Canvas
                                ),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("Commit $approvedCount Approved File(s) to $workBranch", fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }

        // GitHub Actions APK Builds Card
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("APK Builds (GitHub Actions)", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                        Button(onClick = { viewModel.checkGitHubBuilds() }) {
                            Text("Check Builds", fontSize = 12.sp)
                        }
                    }
                    state.githubBuilds?.let { info ->
                        if (!info.error.isNullOrBlank()) {
                            Text(info.error, color = NexoraColors.Amber, fontSize = 12.sp)
                        }
                        info.workflows.forEach { wf ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("${wf.name} (${wf.path})", color = NexoraColors.TextPrimary, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                OutlinedButton(onClick = { viewModel.dispatchGitHubBuild(wf.id.toString()) }) {
                                    Text("Run Build", fontSize = 11.sp)
                                }
                            }
                        }
                        if (info.runs.isEmpty()) {
                            Text("No workflow runs found for ${info.branch}.", color = NexoraColors.TextMuted, fontSize = 12.sp)
                        } else {
                            info.runs.take(5).forEach { run ->
                                Surface(
                                    color = NexoraColors.Canvas,
                                    shape = RoundedCornerShape(8.dp),
                                    border = BorderStroke(1.dp, NexoraColors.Border),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(
                                            "${run.name} [${run.conclusion ?: run.status}]",
                                            color = if (run.conclusion == "success") NexoraColors.Neon else NexoraColors.Amber,
                                            fontWeight = FontWeight.SemiBold,
                                            fontSize = 12.sp
                                        )
                                        Text(run.plainSummary, color = NexoraColors.TextMuted, fontSize = 11.sp)
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            if (run.htmlUrl.startsWith("https://")) {
                                                TextButton(onClick = { onOpenUrl(run.htmlUrl) }) {
                                                    Text("Open Run", color = NexoraColors.JarvisBlue, fontSize = 11.sp)
                                                }
                                            }
                                            run.artifacts.forEach { art ->
                                                if (art.downloadUrl.startsWith("https://")) {
                                                    TextButton(onClick = { onOpenUrl(art.downloadUrl) }) {
                                                        Text("APK: ${art.name}", color = NexoraColors.Neon, fontSize = 11.sp)
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showNewFileDialog) {
        AlertDialog(
            onDismissRequest = { showNewFileDialog = false },
            containerColor = NexoraColors.Surface,
            title = { Text("Create Workspace File", color = NexoraColors.TextPrimary) },
            text = {
                OutlinedTextField(
                    value = newFilePath,
                    onValueChange = { newFilePath = it },
                    label = { Text("Relative path (e.g. notes/plan.md)") },
                    singleLine = true
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (newFilePath.isNotBlank()) {
                            viewModel.saveFileDirectly(newFilePath.trim(), "// New file\n")
                            newFilePath = ""
                            showNewFileDialog = false
                        }
                    }
                ) {
                    Text("Create", color = NexoraColors.Neon)
                }
            },
            dismissButton = {
                TextButton(onClick = { showNewFileDialog = false }) {
                    Text("Cancel", color = NexoraColors.TextMuted)
                }
            }
        )
    }
}

@Composable
private fun AssistantsAndTeamsSection(
    state: NexoraUiState,
    viewModel: NexoraViewModel
) {
    var editingAssistant by remember { mutableStateOf<Assistant?>(null) }
    var isNewAssistant by remember { mutableStateOf(false) }

    var teamName by remember { mutableStateOf("") }
    var teamDesc by remember { mutableStateOf("") }
    var teamInstructions by remember { mutableStateOf("") }
    var teamMemberIds by remember { mutableStateOf<Set<String>>(emptySet()) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("AI Assistants (${state.assistants.size})", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Button(
                    onClick = {
                        isNewAssistant = true
                        editingAssistant = Assistant(
                            name = "Custom Specialist",
                            model = "gemini-4-hydrogen",
                            reasoningLevel = "HIGH",
                            languagePreference = "auto",
                            toolPermissions = listOf("code_search", "read_file", "propose_patch", "run_diagnostics")
                        )
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = NexoraColors.Neon, contentColor = NexoraColors.Canvas)
                ) {
                    Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("New Assistant", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }

        state.assistants.forEach { assistant ->
            item(key = "assist_${assistant.id}") {
                Surface(
                    color = NexoraColors.Surface,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, NexoraColors.Border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(assistant.name, color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                                Text(
                                    "${assistant.model} • Reasoning ${assistant.reasoningLevel ?: "HIGH"} • ${assistant.languagePreference}",
                                    color = NexoraColors.JarvisBlue,
                                    fontSize = 11.sp
                                )
                            }
                            Row {
                                IconButton(onClick = {
                                    isNewAssistant = false
                                    editingAssistant = assistant
                                }) {
                                    Icon(Icons.Filled.Edit, contentDescription = "Edit", tint = NexoraColors.Neon)
                                }
                                IconButton(onClick = { viewModel.duplicateAssistant(assistant.id) }) {
                                    Icon(Icons.Filled.ContentCopy, contentDescription = "Duplicate", tint = NexoraColors.TextMuted)
                                }
                                IconButton(onClick = { viewModel.deleteAssistant(assistant.id) }) {
                                    Icon(Icons.Filled.Delete, contentDescription = "Delete", tint = NexoraColors.Danger)
                                }
                            }
                        }
                        if (assistant.role.isNotBlank()) {
                            Text(assistant.role, color = NexoraColors.TextMuted, fontSize = 12.sp)
                        }
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            assistant.toolPermissions.forEach { perm ->
                                StatusTag(perm, NexoraColors.TextMuted)
                            }
                        }
                    }
                }
            }
        }

        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Teams (${state.teams.size})", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                    OutlinedTextField(
                        value = teamName,
                        onValueChange = { teamName = it },
                        label = { Text("Team Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = teamDesc,
                        onValueChange = { teamDesc = it },
                        label = { Text("Description") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = teamInstructions,
                        onValueChange = { teamInstructions = it },
                        label = { Text("Shared Team Instructions") },
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (state.assistants.isNotEmpty()) {
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            state.assistants.forEach { a ->
                                val selected = a.id in teamMemberIds
                                FilterChip(
                                    selected = selected,
                                    onClick = {
                                        teamMemberIds = if (selected) teamMemberIds - a.id else teamMemberIds + a.id
                                    },
                                    label = { Text(a.name, fontSize = 11.sp) }
                                )
                            }
                        }
                    }
                    Button(
                        onClick = {
                            viewModel.createTeam(teamName, teamDesc, teamMemberIds.toList(), teamInstructions)
                            teamName = ""
                            teamDesc = ""
                            teamInstructions = ""
                            teamMemberIds = emptySet()
                        },
                        enabled = teamName.isNotBlank() && teamMemberIds.isNotEmpty()
                    ) {
                        Text("Create Team")
                    }

                    state.teams.forEach { t ->
                        Surface(
                            color = NexoraColors.Canvas,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, NexoraColors.Border),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(t.name, color = NexoraColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                    Text("${t.members.size} member(s) — ${t.description}", color = NexoraColors.TextMuted, fontSize = 11.sp)
                                }
                                IconButton(onClick = { viewModel.deleteTeam(t.id) }) {
                                    Icon(Icons.Filled.Delete, contentDescription = "Delete team", tint = NexoraColors.Danger, modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    editingAssistant?.let { draft ->
        var name by remember(draft.id) { mutableStateOf(draft.name) }
        var model by remember(draft.id) { mutableStateOf(draft.model) }
        var reasoning by remember(draft.id) { mutableStateOf(draft.reasoningLevel ?: "HIGH") }
        var lang by remember(draft.id) { mutableStateOf(draft.languagePreference) }
        var role by remember(draft.id) { mutableStateOf(draft.role) }
        var prompt by remember(draft.id) { mutableStateOf(draft.systemPrompt) }
        var perms by remember(draft.id) { mutableStateOf(draft.toolPermissions.toSet()) }

        val allTools = listOf(
            "code_search", "read_file", "propose_patch", "run_diagnostics",
            "web_search", "wikipedia_search", "github_read", "github_prepare_commit"
        )

        AlertDialog(
            onDismissRequest = { editingAssistant = null },
            containerColor = NexoraColors.Surface,
            title = { Text(if (isNewAssistant) "New Assistant" else "Edit Assistant", color = NexoraColors.TextPrimary) },
            text = {
                LazyColumn(
                    modifier = Modifier.heightIn(max = 420.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    item {
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            AssistChip(
                                onClick = {
                                    name = "Nexora AI"
                                    model = "gemini-4-hydrogen"
                                    reasoning = "HIGH"
                                    role = "Lead AI Partner"
                                },
                                label = { Text("Nexora Core") }
                            )
                            AssistChip(
                                onClick = {
                                    name = "JARVIS Coder"
                                    model = "gemini-4-hydrogen"
                                    reasoning = "XHIGH"
                                    role = "Ultra Pro Max Coding Agent"
                                    perms = allTools.toSet()
                                },
                                label = { Text("Ultra Coder") }
                            )
                        }
                    }
                    item {
                        OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    }
                    item {
                        OutlinedTextField(value = model, onValueChange = { model = it }, label = { Text("Model") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            listOf("LOW", "MEDIUM", "HIGH", "XHIGH").forEach { lvl ->
                                FilterChip(
                                    selected = reasoning == lvl,
                                    onClick = { reasoning = lvl },
                                    label = { Text(lvl, fontSize = 10.sp) }
                                )
                            }
                        }
                    }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            listOf("auto", "hi", "hinglish", "en").forEach { l ->
                                FilterChip(
                                    selected = lang == l,
                                    onClick = { lang = l },
                                    label = { Text(l, fontSize = 10.sp) }
                                )
                            }
                        }
                    }
                    item {
                        OutlinedTextField(value = role, onValueChange = { role = it }, label = { Text("Role") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    }
                    item {
                        OutlinedTextField(value = prompt, onValueChange = { prompt = it }, label = { Text("System Prompt") }, minLines = 3, maxLines = 6, modifier = Modifier.fillMaxWidth())
                    }
                    item {
                        Text("Tool Permissions", color = NexoraColors.TextMuted, fontSize = 12.sp)
                        Row(
                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            allTools.forEach { t ->
                                val active = t in perms
                                FilterChip(
                                    selected = active,
                                    onClick = { perms = if (active) perms - t else perms + t },
                                    label = { Text(t, fontSize = 10.sp) }
                                )
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.saveAssistant(
                            draft.copy(
                                name = name.trim(),
                                model = model.trim(),
                                reasoningLevel = reasoning,
                                languagePreference = lang,
                                role = role.trim(),
                                systemPrompt = prompt,
                                toolPermissions = perms.toList()
                            ),
                            isNew = isNewAssistant
                        )
                        editingAssistant = null
                    }
                ) {
                    Text("Save", color = NexoraColors.Neon)
                }
            },
            dismissButton = {
                TextButton(onClick = { editingAssistant = null }) {
                    Text("Cancel", color = NexoraColors.TextMuted)
                }
            }
        )
    }
}

@Composable
private fun TasksSection(
    state: NexoraUiState,
    viewModel: NexoraViewModel
) {
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Multi-Step Autonomous Tasks", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                    OutlinedTextField(
                        value = title,
                        onValueChange = { title = it },
                        label = { Text("Task Title") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = description,
                        onValueChange = { description = it },
                        label = { Text("Task Objective") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            viewModel.createTask(title, description, state.selectedAssistantId, state.selectedTeamId)
                            title = ""
                            description = ""
                        },
                        enabled = title.isNotBlank() && description.isNotBlank(),
                        colors = ButtonDefaults.buttonColors(containerColor = NexoraColors.Neon, contentColor = NexoraColors.Canvas)
                    ) {
                        Text("Create Task", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }

        if (state.tasks.isEmpty()) {
            item {
                EmptyStateCard(
                    title = "No Studio Tasks",
                    subtitle = "Create a background task above and tap Execute to run multi-step analysis."
                )
            }
        } else {
            state.tasks.forEach { task ->
                item(key = "task_${task.id}") {
                    Surface(
                        color = NexoraColors.Surface,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, NexoraColors.Border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(task.title, color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                                StatusTag(
                                    "${task.status} (${task.progress}%)",
                                    when (task.status) {
                                        "Completed" -> NexoraColors.Neon
                                        "Failed" -> NexoraColors.Danger
                                        else -> NexoraColors.JarvisBlue
                                    }
                                )
                            }
                            LinearProgressIndicator(
                                progress = { (task.progress.coerceIn(0, 100)) / 100f },
                                modifier = Modifier.fillMaxWidth()
                            )
                            Text(task.description, color = NexoraColors.TextMuted, fontSize = 12.sp)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = { viewModel.executeTask(task.id) },
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                                    modifier = Modifier.height(34.dp)
                                ) {
                                    Icon(Icons.Filled.PlayArrow, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Execute", fontSize = 12.sp)
                                }
                                OutlinedButton(
                                    onClick = { viewModel.stopTask(task.id) },
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                                    modifier = Modifier.height(34.dp)
                                ) {
                                    Text("Stop", fontSize = 12.sp)
                                }
                                IconButton(onClick = { viewModel.deleteTask(task.id) }, modifier = Modifier.size(34.dp)) {
                                    Icon(Icons.Filled.Delete, contentDescription = "Delete", tint = NexoraColors.Danger, modifier = Modifier.size(18.dp))
                                }
                            }
                            if (task.result.isNotBlank()) {
                                Text(task.result, color = NexoraColors.TextPrimary, fontSize = 12.sp)
                            }
                            if (!task.errorInfo.isNullOrBlank()) {
                                Text(task.errorInfo, color = NexoraColors.Danger, fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MemoryAndNotesSection(
    state: NexoraUiState,
    viewModel: NexoraViewModel
) {
    var memTitle by remember { mutableStateOf("") }
    var memContent by remember { mutableStateOf("") }
    var noteTitle by remember { mutableStateOf("") }
    var noteContent by remember { mutableStateOf("") }
    var offlineTaskTitle by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        // Offline SQLite Notes & Local Checklist (always works offline)
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Neon.copy(alpha = 0.4f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("On-Device Offline Notes (SQLite)", color = NexoraColors.Neon, fontWeight = FontWeight.Bold)
                        StatusTag("Offline Ready", NexoraColors.Neon)
                    }
                    OutlinedTextField(
                        value = noteTitle,
                        onValueChange = { noteTitle = it },
                        label = { Text("Note Title") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = noteContent,
                        onValueChange = { noteContent = it },
                        label = { Text("Note Content") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            viewModel.addOfflineNote(noteTitle, noteContent)
                            noteTitle = ""
                            noteContent = ""
                        },
                        enabled = noteTitle.isNotBlank() && noteContent.isNotBlank()
                    ) {
                        Text("Save Offline Note")
                    }
                    state.offlineNotes.forEach { n ->
                        Surface(
                            color = NexoraColors.Canvas,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, NexoraColors.Border),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(n.title, color = NexoraColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                    Text(n.content, color = NexoraColors.TextMuted, fontSize = 12.sp)
                                }
                                IconButton(onClick = { viewModel.deleteOfflineNote(n.id) }) {
                                    Icon(Icons.Filled.Delete, contentDescription = "Delete note", tint = NexoraColors.Danger, modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }

                    HorizontalDivider(color = NexoraColors.Border)
                    Text("Offline Checklist", color = NexoraColors.JarvisBlue, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = offlineTaskTitle,
                            onValueChange = { offlineTaskTitle = it },
                            label = { Text("Local Task") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        Button(
                            onClick = {
                                viewModel.addOfflineTask(offlineTaskTitle)
                                offlineTaskTitle = ""
                            },
                            enabled = offlineTaskTitle.isNotBlank()
                        ) {
                            Text("Add")
                        }
                    }
                    state.offlineTasks.forEach { t ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Checkbox(checked = t.completed, onCheckedChange = { viewModel.toggleOfflineTask(t.id) })
                                Text(t.title, color = NexoraColors.TextPrimary, fontSize = 13.sp)
                            }
                            IconButton(onClick = { viewModel.deleteOfflineTask(t.id) }) {
                                Icon(Icons.Filled.Delete, contentDescription = "Delete", tint = NexoraColors.Danger, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
            }
        }

        // Server Memory Vault
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Server Memory Vault (${state.memoryEntries.size})", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                    OutlinedTextField(
                        value = memTitle,
                        onValueChange = { memTitle = it },
                        label = { Text("Memory Fact Title") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = memContent,
                        onValueChange = { memContent = it },
                        label = { Text("Details") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            viewModel.createMemory("fact", memTitle, memContent)
                            memTitle = ""
                            memContent = ""
                        },
                        enabled = memTitle.isNotBlank() && memContent.isNotBlank() && state.backendUrl.isNotBlank()
                    ) {
                        Text("Save to Server Memory")
                    }
                    state.memoryEntries.forEach { m ->
                        Surface(
                            color = NexoraColors.Canvas,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, NexoraColors.Border),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("[${m.category}] ${m.title}", color = NexoraColors.JarvisBlue, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                    Text(m.content, color = NexoraColors.TextMuted, fontSize = 12.sp)
                                }
                                IconButton(onClick = { viewModel.deleteMemory(m.id) }) {
                                    Icon(Icons.Filled.Delete, contentDescription = "Delete memory", tint = NexoraColors.Danger, modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
