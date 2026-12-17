package com.jishantgoswami.nexoraai.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jishantgoswami.nexoraai.data.model.ProviderConfig
import com.jishantgoswami.nexoraai.ui.components.StatusTag
import com.jishantgoswami.nexoraai.ui.theme.NexoraColors
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraUiState
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraViewModel

@Composable
fun SettingsScreen(
    state: NexoraUiState,
    viewModel: NexoraViewModel,
    onOpenUrl: (String) -> Unit
) {
    var serverUrlInput by remember(state.backendUrl) { mutableStateOf(state.backendUrl) }
    var apiTokenInput by remember { mutableStateOf("") }
    var searchMode by remember { mutableStateOf("wikipedia") }
    var searchLang by remember { mutableStateOf("en") }
    var searchQuery by remember { mutableStateOf("") }
    var pinInput by remember { mutableStateOf("") }
    var editingProvider by remember { mutableStateOf<ProviderConfig?>(null) }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        // Backend Server HTTPS Connection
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
                        Text("Nexora HTTPS Backend", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                        StatusTag(
                            text = if (state.serverHealthy) "Online & Verified" else if (state.isOnline) "Disconnected" else "Offline",
                            color = if (state.serverHealthy) NexoraColors.Neon else NexoraColors.Amber
                        )
                    }
                    Text(
                        "Direct Google Cloud Run HTTPS connection. Cleartext HTTP and localhost are blocked; Gemini & GitHub OAuth secrets stay strictly on the server.",
                        color = NexoraColors.TextMuted,
                        fontSize = 12.sp
                    )
                    state.healthInfo?.let { info ->
                        Text(
                            "Service: ${info.cloudRunService ?: info.service} • Model: ${info.configuredModel} • DB: ${info.database}",
                            color = NexoraColors.Neon,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp
                        )
                    }
                    OutlinedTextField(
                        value = serverUrlInput,
                        onValueChange = { serverUrlInput = it },
                        label = { Text("https://your-nexora-backend.run.app") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = apiTokenInput,
                        onValueChange = { apiTokenInput = it },
                        label = {
                            Text(
                                if (state.apiTokenConfigured) {
                                    "Backend API Token (Configured — leave blank to keep)"
                                } else {
                                    "Backend API Token (Optional)"
                                }
                            )
                        },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text(
                        if (state.encryptedStorageActive) {
                            "Keystore AES-256 encrypted credential storage active."
                        } else {
                            "Encrypted Keystore unavailable on this device: API token stays in memory for this session only."
                        },
                        color = NexoraColors.TextMuted,
                        fontSize = 11.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                val nextToken = if (apiTokenInput.isNotBlank()) apiTokenInput else null
                                viewModel.saveBackendUrl(serverUrlInput, testFirst = true, apiToken = nextToken)
                                apiTokenInput = ""
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = NexoraColors.Neon, contentColor = NexoraColors.Canvas)
                        ) {
                            Text("Test & Save URL", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                        }
                        OutlinedButton(
                            onClick = { viewModel.refreshAll() },
                            enabled = state.backendUrl.isNotBlank()
                        ) {
                            Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Sync All", fontSize = 12.sp)
                        }
                        if (state.defaultCloudRunUrl.isNotBlank() &&
                            serverUrlInput.trim().trimEnd('/') != state.defaultCloudRunUrl
                        ) {
                            TextButton(onClick = { viewModel.resetBackendToDefaultCloudRun() }) {
                                Text("Default Cloud", color = NexoraColors.JarvisBlue, fontSize = 12.sp)
                            }
                        }
                        if (state.apiTokenConfigured) {
                            TextButton(onClick = { viewModel.saveApiToken("") }) {
                                Text("Clear Token", color = NexoraColors.Danger, fontSize = 12.sp)
                            }
                        }
                    }
                    if (!state.lastSyncedAt.isNullOrBlank()) {
                        Text(
                            "Last local cache sync: ${state.lastSyncedAt}",
                            color = NexoraColors.TextMuted,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp
                        )
                    }
                }
            }
        }

        // User-controlled local phone-hosted server (health endpoint only for now)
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
                        Text("Phone-Hosted Server", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                        StatusTag(
                            text = if (state.phoneServerRunning) "Running" else "Stopped",
                            color = if (state.phoneServerRunning) NexoraColors.Neon else NexoraColors.TextMuted
                        )
                    }
                    Text(
                        "Start a local listener on this phone. For now it exposes only a health check, not Nexora chat or backend APIs. Keep this feature off when you do not need it.",
                        color = NexoraColors.TextMuted,
                        fontSize = 12.sp
                    )
                    if (state.phoneServerRunning) {
                        if (state.phoneServerAddresses.isEmpty()) {
                            Text("Server started, but no private Wi-Fi IPv4 address was detected.", color = NexoraColors.Amber, fontSize = 12.sp)
                        } else {
                            Text("Open from another device on the same Wi-Fi:", color = NexoraColors.TextMuted, fontSize = 12.sp)
                            state.phoneServerAddresses.forEach { address ->
                                Text(
                                    "http://$address:${com.jishantgoswami.nexoraai.server.PhoneServerService.PORT}/api/phone/health",
                                    color = NexoraColors.Neon,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 11.sp
                                )
                            }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = { viewModel.startPhoneServer() },
                            enabled = !state.phoneServerRunning,
                            colors = ButtonDefaults.buttonColors(containerColor = NexoraColors.Neon, contentColor = NexoraColors.Canvas)
                        ) {
                            Text("Start Server", fontSize = 12.sp)
                        }
                        OutlinedButton(
                            onClick = { viewModel.stopPhoneServer() },
                            enabled = state.phoneServerRunning
                        ) {
                            Text("Stop Server", fontSize = 12.sp)
                        }
                    }
                }
            }
        }

        // Quick Search & Web Tools (Moved cleanly to Settings per spec)
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Quick Wikipedia & Web Search", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(
                            selected = searchMode == "wikipedia",
                            onClick = { searchMode = "wikipedia" },
                            label = { Text("Wikipedia", fontSize = 12.sp) }
                        )
                        FilterChip(
                            selected = searchMode == "web",
                            onClick = { searchMode = "web" },
                            label = { Text("Web Search", fontSize = 12.sp) }
                        )
                        FilterChip(
                            selected = searchLang == "en",
                            onClick = { searchLang = "en" },
                            label = { Text("EN", fontSize = 12.sp) }
                        )
                        FilterChip(
                            selected = searchLang == "hi",
                            onClick = { searchLang = "hi" },
                            label = { Text("HI", fontSize = 12.sp) }
                        )
                    }
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = { searchQuery = it },
                        label = { Text("Search query") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = { viewModel.runQuickSearch(searchMode, searchQuery, searchLang) },
                            enabled = searchQuery.isNotBlank() && state.backendUrl.isNotBlank()
                        ) {
                            Icon(Icons.Filled.Search, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Search", fontSize = 12.sp)
                        }
                        OutlinedButton(onClick = { onOpenUrl("https://chatgpt.com/") }) {
                            Text("Open ChatGPT Web", fontSize = 12.sp)
                        }
                    }
                    if (state.quickSearchLoading) {
                        LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    }
                    state.quickSearchResponse?.items?.forEach { item ->
                        Surface(
                            color = NexoraColors.Canvas,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, NexoraColors.Border),
                            onClick = {
                                if (item.url.startsWith("https://")) onOpenUrl(item.url)
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(item.title, color = NexoraColors.Neon, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                Text(item.snippet, color = NexoraColors.TextMuted, fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        }

        // Voice / Text-To-Speech
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Native Voice Output (Android TTS)", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Auto-speak AI replies", color = NexoraColors.TextPrimary, fontSize = 13.sp)
                        Switch(
                            checked = state.autoSpeak,
                            onCheckedChange = { viewModel.setAutoSpeak(it) }
                        )
                    }
                    Text(
                        "Speech Speed: ${"%.2f".format(state.speechRate)}x",
                        color = NexoraColors.TextMuted,
                        fontSize = 12.sp
                    )
                    Slider(
                        value = state.speechRate,
                        onValueChange = { viewModel.setSpeechRate(it) },
                        valueRange = 0.7f..1.4f
                    )
                    if (state.activeSpeechId != null) {
                        OutlinedButton(onClick = { viewModel.stopSpeaking() }) {
                            Text("Stop Current Speech", color = NexoraColors.Amber)
                        }
                    }
                }
            }
        }

        // AI Providers Management
        item {
            Surface(
                color = NexoraColors.Surface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, NexoraColors.Border),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("AI Providers (${state.providers.size})", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                    if (state.providers.isEmpty()) {
                        Text(
                            "Connect your backend server above to inspect active AI providers.",
                            color = NexoraColors.TextMuted,
                            fontSize = 12.sp
                        )
                    } else {
                        state.providers.forEach { p ->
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
                                        Text(p.name, color = NexoraColors.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                        Text(
                                            "${p.defaultModel} • ${p.status} (${p.keySource})",
                                            color = NexoraColors.TextMuted,
                                            fontSize = 11.sp
                                        )
                                    }
                                    Row {
                                        TextButton(onClick = { viewModel.testProvider(p) }) {
                                            Text("Test", color = NexoraColors.Neon, fontSize = 12.sp)
                                        }
                                        if (p.type != "gemini") {
                                            TextButton(onClick = { editingProvider = p }) {
                                                Text("Key", color = NexoraColors.JarvisBlue, fontSize = 12.sp)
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

        // Optional Local PIN Security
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
                        Text("Optional Device PIN Lock", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                        StatusTag(
                            if (state.pinEnabled) "Enabled" else "Off",
                            if (state.pinEnabled) NexoraColors.Neon else NexoraColors.TextMuted
                        )
                    }
                    Text(
                        "Off by default for fast access. If enabled, PIN hash is stored encrypted via Android Keystore.",
                        color = NexoraColors.TextMuted,
                        fontSize = 12.sp
                    )
                    if (!state.pinEnabled) {
                        OutlinedTextField(
                            value = pinInput,
                            onValueChange = { pinInput = it },
                            label = { Text("New PIN (min 4 chars)") },
                            visualTransformation = PasswordVisualTransformation(),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Button(
                            onClick = {
                                viewModel.enableLocalPin(pinInput)
                                pinInput = ""
                            },
                            enabled = pinInput.trim().length >= 4
                        ) {
                            Text("Enable Local PIN")
                        }
                    } else {
                        OutlinedButton(
                            onClick = { viewModel.disableLocalPin() },
                            border = BorderStroke(1.dp, NexoraColors.Danger.copy(alpha = 0.6f))
                        ) {
                            Text("Disable PIN Lock", color = NexoraColors.Danger)
                        }
                    }
                }
            }
        }

        // Audit Trail
        if (state.auditEntries.isNotEmpty()) {
            item {
                Surface(
                    color = NexoraColors.Surface,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, NexoraColors.Border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Security & Action Audit Trail", color = NexoraColors.TextPrimary, fontWeight = FontWeight.Bold)
                        state.auditEntries.take(10).forEach { entry ->
                            Text(
                                "[${entry.status}] ${entry.action} on ${entry.target} — ${entry.details}",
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

    editingProvider?.let { p ->
        var keyText by remember(p.id) { mutableStateOf("") }
        var modelText by remember(p.id) { mutableStateOf(p.defaultModel) }
        var endpointText by remember(p.id) { mutableStateOf(p.endpoint) }

        AlertDialog(
            onDismissRequest = { editingProvider = null },
            containerColor = NexoraColors.Surface,
            title = { Text("Configure ${p.name}", color = NexoraColors.TextPrimary) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = modelText,
                        onValueChange = { modelText = it },
                        label = { Text("Default Model") },
                        singleLine = true
                    )
                    OutlinedTextField(
                        value = endpointText,
                        onValueChange = { endpointText = it },
                        label = { Text("API Endpoint") },
                        singleLine = true
                    )
                    OutlinedTextField(
                        value = keyText,
                        onValueChange = { keyText = it },
                        label = { Text("API Key (sent to your HTTPS backend)") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.saveProviderKey(p, keyText, modelText, endpointText)
                        editingProvider = null
                    }
                ) {
                    Text("Save & Test", color = NexoraColors.Neon)
                }
            },
            dismissButton = {
                TextButton(onClick = { editingProvider = null }) {
                    Text("Cancel", color = NexoraColors.TextMuted)
                }
            }
        )
    }
}
