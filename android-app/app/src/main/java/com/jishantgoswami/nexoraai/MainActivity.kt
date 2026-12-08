package com.jishantgoswami.nexoraai

import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.jishantgoswami.nexoraai.data.model.MessageAttachment
import com.jishantgoswami.nexoraai.ui.components.StatusTag
import com.jishantgoswami.nexoraai.ui.screens.ChatScreen
import com.jishantgoswami.nexoraai.ui.screens.SettingsScreen
import com.jishantgoswami.nexoraai.ui.screens.SupportAgentScreen
import com.jishantgoswami.nexoraai.ui.screens.WorkbenchScreen
import com.jishantgoswami.nexoraai.ui.theme.NexoraColors
import com.jishantgoswami.nexoraai.ui.theme.NexoraTheme
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraTab
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraUiState
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraViewModel
import kotlinx.coroutines.launch
import java.util.UUID

class MainActivity : ComponentActivity() {

    private val viewModel: NexoraViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        setContent {
            NexoraTheme {
                val state by viewModel.uiState.collectAsStateWithLifecycle()
                val scope = rememberCoroutineScope()

                LaunchedEffect(state.externalUrlToOpen) {
                    val url = state.externalUrlToOpen
                    if (!url.isNullOrBlank()) {
                        openExternalHttpsUrl(url)
                        viewModel.consumeExternalUrl()
                    }
                }

                val chatFilePicker = rememberLauncherForActivityResult(
                    contract = ActivityResultContracts.OpenMultipleDocuments()
                ) { uris ->
                    val loaded = uris.mapNotNull { readTextAttachment(it) }
                    if (loaded.isNotEmpty()) {
                        viewModel.addPendingAttachments(loaded)
                    }
                }

                val workspaceFilePicker = rememberLauncherForActivityResult(
                    contract = ActivityResultContracts.OpenMultipleDocuments()
                ) { uris ->
                    val loaded = uris.mapNotNull { readTextAttachment(it) }
                        .map { Triple(it.name, it.content, "upload") }
                    if (loaded.isNotEmpty()) {
                        viewModel.uploadTextFiles(loaded)
                    }
                }

                val exportBundleLauncher = rememberLauncherForActivityResult(
                    contract = ActivityResultContracts.CreateDocument("application/json")
                ) { uri ->
                    if (uri != null) {
                        scope.launch {
                            runCatching {
                                val json = viewModel.getExportBundleJson()
                                contentResolver.openOutputStream(uri)?.use { out ->
                                    out.write(json.toByteArray(Charsets.UTF_8))
                                }
                            }
                        }
                    }
                }

                when {
                    state.pinLocked -> PinUnlockScreen(
                        errorMessage = state.errorBanner,
                        onUnlock = { pin -> viewModel.verifyPin(pin) }
                    )

                    state.backendUrl.isBlank() && !state.offlineBypassSetup -> FirstRunSetupScreen(
                        defaultUrl = state.defaultCloudRunUrl,
                        busyAction = state.busyAction,
                        errorMessage = state.errorBanner,
                        onConnect = { url, token ->
                            viewModel.saveBackendUrl(url, testFirst = true, apiToken = token.ifBlank { null })
                        },
                        onContinueOffline = { viewModel.continueOfflineMode() }
                    )

                    else -> MainStudioScaffold(
                        state = state,
                        viewModel = viewModel,
                        onPickChatFiles = { chatFilePicker.launch(arrayOf("text/*", "application/json", "*/*")) },
                        onImportWorkspaceFiles = { workspaceFilePicker.launch(arrayOf("text/*", "application/json", "*/*")) },
                        onExportBundle = { exportBundleLauncher.launch("nexora-workspace-bundle.json") },
                        onOpenUrl = { url -> openExternalHttpsUrl(url) },
                        onExitApp = { finish() }
                    )
                }
            }
        }
    }

    private fun openExternalHttpsUrl(rawUrl: String) {
        if (!rawUrl.startsWith("https://", ignoreCase = true)) return
        runCatching {
            val intent = CustomTabsIntent.Builder().setShowTitle(true).build()
            intent.launchUrl(this, Uri.parse(rawUrl))
        }
    }

    private fun readTextAttachment(uri: Uri): MessageAttachment? {
        val name = queryDisplayName(uri) ?: "file.txt"
        return runCatching {
            val bytes = contentResolver.openInputStream(uri)?.use { stream ->
                stream.readBytes().take(180_000).toByteArray()
            } ?: return null
            val content = bytes.toString(Charsets.UTF_8)
            MessageAttachment(
                id = UUID.randomUUID().toString(),
                name = name,
                path = name,
                content = content,
                size = bytes.size.toLong()
            )
        }.getOrNull()
    }

    private fun queryDisplayName(uri: Uri): String? {
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) return c.getString(idx)
            }
        }
        return uri.lastPathSegment
    }
}

@Composable
private fun MainStudioScaffold(
    state: NexoraUiState,
    viewModel: NexoraViewModel,
    onPickChatFiles: () -> Unit,
    onImportWorkspaceFiles: () -> Unit,
    onExportBundle: () -> Unit,
    onOpenUrl: (String) -> Unit,
    onExitApp: () -> Unit
) {
    BackHandler {
        if (state.currentTab != NexoraTab.CHAT) {
            viewModel.selectTab(NexoraTab.CHAT)
        } else {
            onExitApp()
        }
    }

    Scaffold(
        containerColor = NexoraColors.Canvas,
        topBar = {
            Surface(
                color = NexoraColors.Surface,
                border = BorderStroke(1.dp, NexoraColors.Border)
            ) {
                Column(modifier = Modifier.statusBarsPadding()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                "Nexora AI",
                                color = NexoraColors.Neon,
                                fontWeight = FontWeight.Bold,
                                fontSize = 17.sp
                            )
                            Text(
                                "JARVIS AI Team Studio",
                                color = NexoraColors.TextMuted,
                                fontSize = 11.sp
                            )
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            StatusTag(
                                text = when {
                                    !state.isOnline -> "Offline"
                                    state.serverHealthy -> "Connected"
                                    state.backendUrl.isBlank() -> "Local Mode"
                                    else -> "Server Check"
                                },
                                color = when {
                                    !state.isOnline -> NexoraColors.Danger
                                    state.serverHealthy -> NexoraColors.Neon
                                    else -> NexoraColors.Amber
                                }
                            )
                            IconButton(
                                onClick = { viewModel.refreshAll() },
                                enabled = state.backendUrl.isNotBlank() && state.isOnline,
                                modifier = Modifier.size(32.dp)
                            ) {
                                Icon(
                                    Icons.Filled.Refresh,
                                    contentDescription = "Sync studio",
                                    tint = NexoraColors.TextPrimary,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }

                    if (state.isLoading || state.busyAction != null) {
                        LinearProgressIndicator(
                            color = NexoraColors.Neon,
                            modifier = Modifier.fillMaxWidth()
                        )
                        state.busyAction?.let { msg ->
                            Text(
                                msg,
                                color = NexoraColors.JarvisBlue,
                                fontSize = 11.sp,
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp)
                            )
                        }
                    }

                    state.errorBanner?.let { err ->
                        Surface(
                            color = NexoraColors.Danger.copy(alpha = 0.14f),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(err, color = NexoraColors.Danger, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                IconButton(onClick = { viewModel.clearBanners() }, modifier = Modifier.size(24.dp)) {
                                    Icon(Icons.Filled.Close, contentDescription = "Dismiss", tint = NexoraColors.Danger, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }

                    state.statusBanner?.let { note ->
                        Surface(
                            color = NexoraColors.Neon.copy(alpha = 0.12f),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(note, color = NexoraColors.Neon, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                IconButton(onClick = { viewModel.clearBanners() }, modifier = Modifier.size(24.dp)) {
                                    Icon(Icons.Filled.Close, contentDescription = "Dismiss", tint = NexoraColors.Neon, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }
        },
        bottomBar = {
            NavigationBar(
                containerColor = NexoraColors.Surface,
                contentColor = NexoraColors.TextPrimary
            ) {
                NavigationBarItem(
                    selected = state.currentTab == NexoraTab.CHAT,
                    onClick = { viewModel.selectTab(NexoraTab.CHAT) },
                    icon = { Icon(Icons.AutoMirrored.Filled.Chat, contentDescription = "Chat") },
                    label = { Text(NexoraTab.CHAT.label, fontSize = 11.sp) }
                )
                NavigationBarItem(
                    selected = state.currentTab == NexoraTab.AGENT,
                    onClick = { viewModel.selectTab(NexoraTab.AGENT) },
                    icon = { Icon(Icons.Filled.Code, contentDescription = "Coding Agent") },
                    label = { Text(NexoraTab.AGENT.label, fontSize = 11.sp) }
                )
                NavigationBarItem(
                    selected = state.currentTab == NexoraTab.WORKBENCH,
                    onClick = { viewModel.selectTab(NexoraTab.WORKBENCH) },
                    icon = { Icon(Icons.Filled.Build, contentDescription = "Workbench") },
                    label = { Text(NexoraTab.WORKBENCH.label, fontSize = 11.sp) }
                )
                NavigationBarItem(
                    selected = state.currentTab == NexoraTab.SETTINGS,
                    onClick = { viewModel.selectTab(NexoraTab.SETTINGS) },
                    icon = { Icon(Icons.Filled.Settings, contentDescription = "Settings") },
                    label = { Text(NexoraTab.SETTINGS.label, fontSize = 11.sp) }
                )
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            when (state.currentTab) {
                NexoraTab.CHAT -> ChatScreen(
                    state = state,
                    viewModel = viewModel,
                    onPickFiles = onPickChatFiles,
                    onOpenUrl = onOpenUrl
                )

                NexoraTab.AGENT -> SupportAgentScreen(
                    state = state,
                    viewModel = viewModel,
                    onOpenUrl = onOpenUrl
                )

                NexoraTab.WORKBENCH -> WorkbenchScreen(
                    state = state,
                    viewModel = viewModel,
                    onImportFilesFromDevice = onImportWorkspaceFiles,
                    onExportBundleToDevice = onExportBundle,
                    onOpenUrl = onOpenUrl
                )

                NexoraTab.SETTINGS -> SettingsScreen(
                    state = state,
                    viewModel = viewModel,
                    onOpenUrl = onOpenUrl
                )
            }
        }
    }
}

@Composable
private fun FirstRunSetupScreen(
    defaultUrl: String,
    busyAction: String?,
    errorMessage: String?,
    onConnect: (String, String) -> Unit,
    onContinueOffline: () -> Unit
) {
    var urlInput by remember(defaultUrl) { mutableStateOf(defaultUrl) }
    var apiTokenInput by remember { mutableStateOf("") }

    Surface(
        color = NexoraColors.Canvas,
        modifier = Modifier.fillMaxSize()
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(20.dp),
            contentAlignment = Alignment.Center
        ) {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text("Nexora AI", color = NexoraColors.Neon, fontWeight = FontWeight.Bold, fontSize = 22.sp)
                    Text(
                        "Connect your HTTPS Nexora Studio backend to unlock streaming AI chats, JARVIS Ultra Pro Max collaboration, GitHub Coding Agent, and CI builds.",
                        color = NexoraColors.TextMuted,
                        fontSize = 13.sp,
                        lineHeight = 19.sp
                    )
                    OutlinedTextField(
                        value = urlInput,
                        onValueChange = { urlInput = it },
                        label = { Text("HTTPS Backend URL") },
                        placeholder = { Text("https://nexora-server.example.com") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = apiTokenInput,
                        onValueChange = { apiTokenInput = it },
                        label = { Text("Backend API Token (Optional)") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (!errorMessage.isNullOrBlank()) {
                        Text(errorMessage, color = NexoraColors.Danger, fontSize = 12.sp)
                    }
                    if (!busyAction.isNullOrBlank()) {
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    }
                    Button(
                        onClick = { onConnect(urlInput, apiTokenInput) },
                        enabled = urlInput.isNotBlank() && busyAction == null,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = NexoraColors.Neon,
                            contentColor = NexoraColors.Canvas
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Connect HTTPS Server", fontWeight = FontWeight.SemiBold)
                    }
                    OutlinedButton(
                        onClick = onContinueOffline,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Continue in Offline Cache & Notes Mode")
                    }
                }
            }
        }
    }
}

@Composable
private fun PinUnlockScreen(
    errorMessage: String?,
    onUnlock: (String) -> Boolean
) {
    var pinInput by remember { mutableStateOf("") }

    Surface(
        color = NexoraColors.Canvas,
        modifier = Modifier.fillMaxSize()
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(24.dp),
            contentAlignment = Alignment.Center
        ) {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Icon(Icons.Filled.Security, contentDescription = null, tint = NexoraColors.Neon, modifier = Modifier.size(32.dp))
                    Text("Nexora AI Locked", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    OutlinedTextField(
                        value = pinInput,
                        onValueChange = { pinInput = it },
                        label = { Text("Enter Device PIN") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (!errorMessage.isNullOrBlank()) {
                        Text(errorMessage, color = NexoraColors.Danger, fontSize = 12.sp)
                    }
                    Button(
                        onClick = { onUnlock(pinInput) },
                        enabled = pinInput.isNotBlank(),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = NexoraColors.Neon,
                            contentColor = NexoraColors.Canvas
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("Unlock", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}
