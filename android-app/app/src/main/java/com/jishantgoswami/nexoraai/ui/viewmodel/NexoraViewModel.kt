package com.jishantgoswami.nexoraai.ui.viewmodel

import android.app.Application
import android.content.Context
import android.content.BroadcastReceiver
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.jishantgoswami.nexoraai.NexoraApp
import com.jishantgoswami.nexoraai.data.local.SecurityStore
import com.jishantgoswami.nexoraai.server.LanAddressProvider
import com.jishantgoswami.nexoraai.server.PhoneServerService
import com.jishantgoswami.nexoraai.data.model.*
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.Locale
import java.util.UUID

enum class NexoraTab(val label: String) {
    CHAT("Chat"),
    AGENT("Coding Agent"),
    WORKBENCH("Workbench"),
    SETTINGS("Settings")
}

enum class ChatMode(val apiValue: String, val label: String) {
    SINGLE("single", "Nexora"),
    JARVIS("jarvis", "JARVIS Bridge"),
    MULTI("multi", "Multi-AI"),
    TASK("task", "Task Mode")
}

enum class WorkbenchSection(val label: String) {
    GITHUB_CODE("GitHub & Code"),
    ASSISTANTS_TEAMS("Assistants & Teams"),
    TASKS("Tasks"),
    MEMORY_NOTES("Memory & Notes")
}

data class StreamingSlot(
    val assistantId: String,
    val assistantName: String,
    val roleLabel: String,
    val roundNumber: Int?,
    val content: String,
    val toolInvocations: List<ToolInvocationRecord> = emptyList()
)

data class NexoraUiState(
    val currentTab: NexoraTab = NexoraTab.CHAT,
    val workbenchSection: WorkbenchSection = WorkbenchSection.GITHUB_CODE,
    val isOnline: Boolean = true,
    val backendUrl: String = "",
    val defaultCloudRunUrl: String = "",
    val apiTokenConfigured: Boolean = false,
    val encryptedStorageActive: Boolean = false,
    val serverHealthy: Boolean = false,
    val healthInfo: HealthResponse? = null,
    val phoneServerRunning: Boolean = false,
    val phoneServerAddresses: List<String> = emptyList(),
    val lastSyncedAt: String? = null,
    val offlineBypassSetup: Boolean = false,
    val pinEnabled: Boolean = false,
    val pinLocked: Boolean = false,
    val isLoading: Boolean = false,
    val isStreaming: Boolean = false,
    val busyAction: String? = null,
    val statusBanner: String? = null,
    val errorBanner: String? = null,
    val activeSpeechId: String? = null,
    val autoSpeak: Boolean = false,
    val speechRate: Float = 1.0f,

    // Core Studio Data
    val assistants: List<Assistant> = emptyList(),
    val teams: List<Team> = emptyList(),
    val providers: List<ProviderConfig> = emptyList(),
    val conversations: List<Conversation> = emptyList(),
    val activeConversationId: String? = null,
    val chatMode: ChatMode = ChatMode.SINGLE,
    val selectedAssistantId: String? = null,
    val selectedTeamId: String? = null,
    val selectedMultiIds: Set<String> = emptySet(),
    val messages: List<ChatMessage> = emptyList(),
    val streamingSlots: List<StreamingSlot> = emptyList(),
    val pendingAttachments: List<MessageAttachment> = emptyList(),

    // Support Agent
    val supportTasks: List<SupportCodingTask> = emptyList(),
    val selectedSupportTaskId: String? = null,

    // Studio Tasks
    val tasks: List<StudioTask> = emptyList(),
    val selectedTaskId: String? = null,

    // Files, Patches, Diagnostics & Android Audit
    val files: List<ProjectFile> = emptyList(),
    val patches: List<PendingPatch> = emptyList(),
    val selectedFileId: String? = null,
    val staticDiagnostics: StaticDiagnosticsResponse? = null,
    val androidAudit: AndroidAuditReport? = null,

    // GitHub
    val githubStatus: GitHubStatus = GitHubStatus(),
    val githubRepos: List<GitHubRepoInfo> = emptyList(),
    val githubBranches: List<GitHubBranchInfo> = emptyList(),
    val githubTreePath: String = "",
    val githubTreeEntries: List<GitHubTreeEntry> = emptyList(),
    val githubBuilds: BuildWorkflowInfo? = null,
    val auditEntries: List<AuditEntry> = emptyList(),

    // Memory & Offline SQLite
    val memoryEntries: List<MemoryEntry> = emptyList(),
    val offlineNotes: List<OfflineNote> = emptyList(),
    val offlineTasks: List<OfflineLocalTask> = emptyList(),

    // Quick Search
    val quickSearchLoading: Boolean = false,
    val quickSearchResponse: QuickSearchResponse? = null,

    // Pending External URL launch (OAuth / PR / Build / Sources)
    val externalUrlToOpen: String? = null,
    val prefillChatPrompt: String? = null
)

class NexoraViewModel(application: Application) : AndroidViewModel(application) {

    private val app = application as NexoraApp
    private val store = app.securityStore
    private val db = app.offlineDb
    private val api = app.apiClient

    private val _uiState = MutableStateFlow(
        NexoraUiState(
            backendUrl = store.getBackendUrl(),
            defaultCloudRunUrl = store.getDefaultCloudRunUrl(),
            apiTokenConfigured = store.getApiToken().isNotBlank(),
            encryptedStorageActive = store.isEncryptedStorageActive(),
            pinEnabled = store.isLocalPinEnabled(),
            // Keep the app's main screen accessible; PIN remains an optional local setting,
            // but it must not block startup or require a separate unlock screen.
            pinLocked = false,
            autoSpeak = store.isAutoSpeakEnabled(),
            speechRate = store.getSpeechRate(),
            chatMode = if (store.isJarvisBridgeEnabled()) ChatMode.JARVIS else ChatMode.SINGLE,
            lastSyncedAt = db.getLastSyncedAt()
        )
    )
    val uiState: StateFlow<NexoraUiState> = _uiState.asStateFlow()

    private var streamJob: Job? = null
    private var taskPollJob: Job? = null
    private var tts: TextToSpeech? = null
    private var ttsReady: Boolean = false

    private val connectivityManager =
        application.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val phoneServerReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != PhoneServerService.ACTION_STATUS) return
            val running = intent.getBooleanExtra(PhoneServerService.EXTRA_RUNNING, false)
            val error = intent.getStringExtra(PhoneServerService.EXTRA_ERROR).orEmpty()
            val addresses = if (running) LanAddressProvider.privateIpv4Addresses() else emptyList()
            _uiState.update {
                it.copy(
                    phoneServerRunning = running,
                    phoneServerAddresses = addresses,
                    statusBanner = if (running) "Nexora phone server is running on this Wi-Fi network." else null,
                    errorBanner = error.ifBlank { null }
                )
            }
        }
    }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            _uiState.update { it.copy(isOnline = true) }
        }

        override fun onLost(network: Network) {
            _uiState.update { it.copy(isOnline = checkCurrentConnectivity()) }
        }
    }

    init {
        _uiState.update { it.copy(isOnline = checkCurrentConnectivity()) }
        registerNetworkMonitor()
        registerPhoneServerReceiver()
        // Ask the running service for its real listener state after the receiver is ready.
        runCatching { PhoneServerService.queryStatus(app) }
        initTextToSpeech()
        loadOfflineCache()
        if (store.getBackendUrl().isNotBlank() && _uiState.value.isOnline) {
            refreshAll()
        }
    }

    private fun checkCurrentConnectivity(): Boolean {
        val active = connectivityManager.activeNetwork ?: return false
        val caps = connectivityManager.getNetworkCapabilities(active) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun registerNetworkMonitor() {
        runCatching {
            val req = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            connectivityManager.registerNetworkCallback(req, networkCallback)
        }
    }

    private fun initTextToSpeech() {
        tts = TextToSpeech(app.applicationContext) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            if (ttsReady) {
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onDone(utteranceId: String?) {
                        _uiState.update { it.copy(activeSpeechId = null) }
                    }

                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        _uiState.update { it.copy(activeSpeechId = null) }
                    }
                })
            }
        }
    }

    private fun loadOfflineCache() {
        val cachedAssistants = db.loadAssistants()
        val cachedConvs = db.loadConversations()
        val activeId = cachedConvs.firstOrNull()?.id
        val cachedMsgs = activeId?.let { db.loadMessages(it) }.orEmpty()
        val cachedFiles = db.loadFiles()
        val cachedSupport = db.loadSupportTasks()
        val cachedTasks = db.loadTasks()
        _uiState.update {
            it.copy(
                assistants = cachedAssistants,
                selectedAssistantId = cachedAssistants.firstOrNull()?.id,
                teams = db.loadTeams(),
                conversations = cachedConvs,
                activeConversationId = activeId,
                messages = cachedMsgs,
                files = cachedFiles,
                selectedFileId = cachedFiles.firstOrNull()?.id,
                memoryEntries = db.loadMemory(),
                tasks = cachedTasks,
                selectedTaskId = cachedTasks.firstOrNull()?.id,
                supportTasks = cachedSupport,
                selectedSupportTaskId = cachedSupport.firstOrNull()?.id,
                offlineNotes = db.listOfflineNotes(),
                offlineTasks = db.listOfflineTasks(),
                lastSyncedAt = db.getLastSyncedAt()
            )
        }
    }

    private fun registerPhoneServerReceiver() {
        val filter = IntentFilter(PhoneServerService.ACTION_STATUS)
        runCatching {
            androidx.core.content.ContextCompat.registerReceiver(
                app,
                phoneServerReceiver,
                filter,
                androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED
            )
        }
    }

    fun startPhoneServer() {
        runCatching { PhoneServerService.start(app) }
            .onSuccess {
                _uiState.update { it.copy(errorBanner = null, statusBanner = "Starting Nexora phone server…") }
            }
            .onFailure { error ->
                _uiState.update { it.copy(errorBanner = error.message ?: "Could not start the phone server.") }
            }
    }

    fun stopPhoneServer() {
        runCatching { PhoneServerService.stop(app) }
            .onSuccess {
                _uiState.update {
                    it.copy(
                        phoneServerRunning = false,
                        phoneServerAddresses = emptyList(),
                        statusBanner = "Nexora phone server stopped."
                    )
                }
            }
            .onFailure { error ->
                _uiState.update { it.copy(errorBanner = error.message ?: "Could not stop the phone server.") }
            }
    }

    fun clearBanners() {
        _uiState.update { it.copy(statusBanner = null, errorBanner = null) }
    }

    fun consumeExternalUrl() {
        _uiState.update { it.copy(externalUrlToOpen = null) }
    }

    fun consumePrefillChatPrompt() {
        _uiState.update { it.copy(prefillChatPrompt = null) }
    }

    fun selectTab(tab: NexoraTab) {
        _uiState.update { it.copy(currentTab = tab) }
    }

    fun selectWorkbenchSection(section: WorkbenchSection) {
        _uiState.update { it.copy(workbenchSection = section) }
    }

    fun continueOfflineMode() {
        _uiState.update { it.copy(offlineBypassSetup = true) }
    }

    // Security / PIN / Backend Configuration
    fun saveBackendUrl(rawUrl: String, testFirst: Boolean = true, apiToken: String? = null) {
        val valid = SecurityStore.validateBackendUrl(rawUrl)
        if (valid.isFailure) {
            _uiState.update { it.copy(errorBanner = valid.exceptionOrNull()?.message) }
            return
        }
        val cleanUrl = valid.getOrThrow()
        if (apiToken != null) {
            store.setApiToken(apiToken)
        }
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Testing HTTPS backend...", errorBanner = null) }
            try {
                val health = if (testFirst) {
                    val h = api.checkHealth(overrideBaseUrl = cleanUrl)
                    if (!h.ok) {
                        _uiState.update {
                            it.copy(busyAction = null, errorBanner = "Server responded without healthy status.")
                        }
                        return@launch
                    }
                    h
                } else {
                    null
                }
                store.setBackendUrl(cleanUrl)
                _uiState.update {
                    it.copy(
                        backendUrl = cleanUrl,
                        apiTokenConfigured = store.getApiToken().isNotBlank(),
                        serverHealthy = true,
                        healthInfo = health ?: it.healthInfo,
                        offlineBypassSetup = false,
                        busyAction = null,
                        statusBanner = "Connected to Nexora HTTPS backend."
                    )
                }
                refreshAll()
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        serverHealthy = false,
                        errorBanner = SecurityStore.redactSecrets(
                            e.message ?: "Unable to connect to HTTPS backend."
                        )
                    )
                }
            }
        }
    }

    fun resetBackendToDefaultCloudRun() {
        store.resetBackendUrlToDefault()
        val defaultUrl = store.getDefaultCloudRunUrl()
        _uiState.update {
            it.copy(
                backendUrl = defaultUrl,
                offlineBypassSetup = false,
                statusBanner = "Switched to default Google Cloud Run server."
            )
        }
        if (defaultUrl.isNotBlank() && _uiState.value.isOnline) {
            refreshAll()
        }
    }

    fun saveApiToken(token: String) {
        store.setApiToken(token)
        _uiState.update {
            it.copy(
                apiTokenConfigured = store.getApiToken().isNotBlank(),
                statusBanner = if (token.isBlank()) "Backend API token cleared." else "Backend API token saved."
            )
        }
        if (_uiState.value.backendUrl.isNotBlank() && _uiState.value.isOnline) {
            refreshAll()
        }
    }

    fun verifyPin(input: String): Boolean {
        val ok = store.verifyLocalPin(input)
        if (ok) {
            _uiState.update { it.copy(pinLocked = false, errorBanner = null) }
        } else {
            _uiState.update { it.copy(errorBanner = "Incorrect PIN. Try again.") }
        }
        return ok
    }

    fun enableLocalPin(pin: String) {
        val res = store.setLocalPin(pin)
        if (res.isSuccess) {
            _uiState.update {
                it.copy(
                    pinEnabled = true,
                    pinLocked = false,
                    statusBanner = "Local app PIN enabled and encrypted on device."
                )
            }
        } else {
            _uiState.update { it.copy(errorBanner = res.exceptionOrNull()?.message) }
        }
    }

    fun disableLocalPin() {
        store.disableLocalPin()
        _uiState.update {
            it.copy(pinEnabled = false, pinLocked = false, statusBanner = "Local app PIN disabled.")
        }
    }

    // Voice TTS Controls
    fun setAutoSpeak(enabled: Boolean) {
        store.setAutoSpeakEnabled(enabled)
        _uiState.update { it.copy(autoSpeak = enabled) }
    }

    fun setSpeechRate(rate: Float) {
        store.setSpeechRate(rate)
        _uiState.update { it.copy(speechRate = rate.coerceIn(0.7f, 1.4f)) }
    }

    fun toggleSpeakMessage(messageId: String, text: String) {
        if (_uiState.value.activeSpeechId == messageId) {
            stopSpeaking()
            return
        }
        speakText(messageId, text)
    }

    fun speakText(utteranceId: String, rawText: String) {
        if (!ttsReady) return
        val clean = rawText
            .replace(Regex("```[\\s\\S]*?```"), " Code block omitted. ")
            .replace(Regex("[*_`#>-]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
        if (clean.isEmpty()) return

        val hasDevanagari = clean.any { it in '\u0900'..'\u097F' }
        val langTag = if (hasDevanagari) "hi-IN" else "en-IN"
        tts?.language = Locale.forLanguageTag(langTag)
        tts?.setSpeechRate(_uiState.value.speechRate)
        _uiState.update { it.copy(activeSpeechId = utteranceId) }
        tts?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
    }

    fun stopSpeaking() {
        tts?.stop()
        _uiState.update { it.copy(activeSpeechId = null) }
    }

    // Full Sync
    fun refreshAll() {
        val url = store.getBackendUrl()
        if (url.isBlank()) {
            _uiState.update { it.copy(errorBanner = "Configure your HTTPS backend URL first.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true, errorBanner = null) }
            try {
                val health = api.checkHealth()
                val providers = api.getProviders().providers
                val assistants = api.getAssistants().assistants
                val teams = api.getTeams().teams
                val convs = api.getConversations().conversations
                val filesResp = api.getFilesAndPatches()
                val memory = api.getMemory().entries
                val tasks = api.getTasks().tasks
                val support = api.getSupportTasks().tasks
                val gh = api.getGitHubStatus()
                val audit = api.getAuditTrail().entries

                val activeConv = _uiState.value.activeConversationId
                    ?.takeIf { id -> convs.any { it.id == id } }
                    ?: convs.firstOrNull()?.id

                val msgs = if (activeConv != null) {
                    api.getMessages(activeConv).messages
                } else {
                    emptyList()
                }

                db.saveAssistants(assistants)
                db.saveTeams(teams)
                db.saveConversations(convs)
                if (activeConv != null) db.saveMessages(activeConv, msgs)
                db.saveFiles(filesResp.files)
                db.saveMemory(memory)
                db.saveTasks(tasks)
                db.saveSupportTasks(support)

                val selectedAssist = _uiState.value.selectedAssistantId
                    ?.takeIf { id -> assistants.any { it.id == id } }
                    ?: assistants.firstOrNull()?.id

                val selectedMulti = _uiState.value.selectedMultiIds.ifEmpty {
                    assistants.take(2).map { it.id }.toSet()
                }

                _uiState.update {
                    it.copy(
                        isLoading = false,
                        serverHealthy = health.ok,
                        healthInfo = health,
                        lastSyncedAt = db.getLastSyncedAt(),
                        providers = providers,
                        assistants = assistants,
                        selectedAssistantId = selectedAssist,
                        selectedMultiIds = selectedMulti,
                        teams = teams,
                        selectedTeamId = it.selectedTeamId ?: teams.firstOrNull()?.id,
                        conversations = convs,
                        activeConversationId = activeConv,
                        messages = msgs,
                        files = filesResp.files,
                        patches = filesResp.patches,
                        selectedFileId = it.selectedFileId ?: filesResp.files.firstOrNull()?.id,
                        memoryEntries = memory,
                        tasks = tasks,
                        selectedTaskId = it.selectedTaskId ?: tasks.firstOrNull()?.id,
                        supportTasks = support,
                        selectedSupportTaskId = it.selectedSupportTaskId ?: support.firstOrNull()?.id,
                        githubStatus = gh,
                        auditEntries = audit
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isLoading = false,
                        serverHealthy = false,
                        errorBanner = SecurityStore.redactSecrets(
                            e.message ?: "Failed to sync with backend. Showing cached offline data."
                        )
                    )
                }
            }
        }
    }

    // Chat Controls
    fun setChatMode(mode: ChatMode) {
        store.setJarvisBridgeEnabled(mode == ChatMode.JARVIS)
        _uiState.update { it.copy(chatMode = mode) }
    }

    fun setSelectedAssistantId(id: String) {
        _uiState.update { it.copy(selectedAssistantId = id) }
    }

    fun setSelectedTeamId(id: String) {
        _uiState.update { it.copy(selectedTeamId = id) }
    }

    fun toggleMultiAssistant(id: String) {
        _uiState.update { state ->
            val next = if (id in state.selectedMultiIds) {
                state.selectedMultiIds - id
            } else {
                state.selectedMultiIds + id
            }
            state.copy(selectedMultiIds = next)
        }
    }

    fun addPendingAttachments(attachments: List<MessageAttachment>) {
        _uiState.update { it.copy(pendingAttachments = (it.pendingAttachments + attachments).take(8)) }
    }

    fun removePendingAttachment(id: String) {
        _uiState.update { state ->
            state.copy(pendingAttachments = state.pendingAttachments.filterNot { it.id == id })
        }
    }

    fun selectConversation(conversationId: String) {
        _uiState.update {
            it.copy(
                activeConversationId = conversationId,
                messages = db.loadMessages(conversationId)
            )
        }
        viewModelScope.launch {
            runCatching {
                val msgs = api.getMessages(conversationId).messages
                db.saveMessages(conversationId, msgs)
                _uiState.update { it.copy(messages = msgs) }
            }.onFailure { err ->
                _uiState.update {
                    it.copy(errorBanner = SecurityStore.redactSecrets(err.message ?: "Offline: showing cached messages."))
                }
            }
        }
    }

    fun createNewConversation(title: String = "New Chat") {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Creating conversation...") }
            try {
                val state = _uiState.value
                val modeApi = if (state.chatMode == ChatMode.JARVIS) "multi" else state.chatMode.apiValue
                val resp = api.createConversation(
                    title = title,
                    mode = modeApi,
                    assistantId = state.selectedAssistantId,
                    assistantIds = state.selectedMultiIds.toList(),
                    teamId = state.selectedTeamId
                )
                val conv = resp.conversation
                val updated = resp.conversations
                db.saveConversations(updated)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        conversations = updated,
                        activeConversationId = conv?.id ?: updated.firstOrNull()?.id,
                        messages = emptyList()
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Failed to create chat."))
                }
            }
        }
    }

    fun deleteConversation(id: String) {
        viewModelScope.launch {
            try {
                val resp = api.deleteConversation(id)
                val remaining = resp.conversations
                db.saveConversations(remaining)
                val nextActive = if (_uiState.value.activeConversationId == id) {
                    remaining.firstOrNull()?.id
                } else {
                    _uiState.value.activeConversationId
                }
                val nextMsgs = nextActive?.let { nextId -> runCatching { api.getMessages(nextId).messages }.getOrElse { db.loadMessages(nextId) } }.orEmpty()
                _uiState.update {
                    it.copy(
                        conversations = remaining,
                        activeConversationId = nextActive,
                        messages = nextMsgs,
                        statusBanner = "Conversation deleted."
                    )
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Failed to delete conversation.")) }
            }
        }
    }

    fun clearActiveConversation() {
        val convId = _uiState.value.activeConversationId ?: return
        viewModelScope.launch {
            try {
                api.clearConversation(convId)
                db.saveMessages(convId, emptyList())
                _uiState.update { it.copy(messages = emptyList(), statusBanner = "Chat history cleared.") }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Failed to clear chat.")) }
            }
        }
    }

    fun deleteMessage(messageId: String) {
        val convId = _uiState.value.activeConversationId ?: return
        viewModelScope.launch {
            try {
                val msgs = api.deleteMessage(messageId).messages
                db.saveMessages(convId, msgs)
                _uiState.update { it.copy(messages = msgs) }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Failed to delete message.")) }
            }
        }
    }

    fun summarizeConversationToMemory() {
        val convId = _uiState.value.activeConversationId ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Summarizing conversation...") }
            try {
                val resp = api.summarizeConversation(convId, saveToMemory = true)
                val updatedMsgs = resp.message?.let { _uiState.value.messages + it } ?: _uiState.value.messages
                val mem = api.getMemory().entries
                db.saveMessages(convId, updatedMsgs)
                db.saveMemory(mem)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        messages = updatedMsgs,
                        memoryEntries = mem,
                        statusBanner = "Summary generated and saved to Memory Vault."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Summarize failed."))
                }
            }
        }
    }

    fun sendChatMessage(rawText: String) {
        val text = rawText.trim()
        if (text.isEmpty() || _uiState.value.isStreaming) return
        if (!_uiState.value.isOnline) {
            _uiState.update { it.copy(errorBanner = "You are offline. Connect to the internet to stream AI replies.") }
            return
        }

        val state = _uiState.value
        val attachments = state.pendingAttachments

        streamJob?.cancel()
        streamJob = viewModelScope.launch {
            var convId = state.activeConversationId
            if (convId == null) {
                try {
                    val created = api.createConversation(
                        title = text.take(40),
                        mode = if (state.chatMode == ChatMode.JARVIS) "multi" else state.chatMode.apiValue,
                        assistantId = state.selectedAssistantId,
                        assistantIds = state.selectedMultiIds.toList(),
                        teamId = state.selectedTeamId
                    )
                    convId = created.conversation?.id ?: created.conversations.firstOrNull()?.id
                    _uiState.update {
                        it.copy(conversations = created.conversations, activeConversationId = convId)
                    }
                } catch (e: Exception) {
                    _uiState.update {
                        it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Failed to initialize chat."))
                    }
                    return@launch
                }
            }
            if (convId == null) return@launch

            val optimisticUser = ChatMessage(
                id = "temp_${UUID.randomUUID()}",
                conversationId = convId,
                senderType = "user",
                assistantName = "You",
                content = text,
                attachments = attachments
            )

            _uiState.update {
                it.copy(
                    isStreaming = true,
                    errorBanner = null,
                    pendingAttachments = emptyList(),
                    messages = it.messages + optimisticUser,
                    streamingSlots = emptyList()
                )
            }

            val assistantList = state.assistants
            val jarvisIds = assistantList
                .filter {
                    it.name.contains("nexora", ignoreCase = true) ||
                        it.name.contains("jarvis", ignoreCase = true)
                }
                .map { it.id }

            val effectiveMode = when (state.chatMode) {
                ChatMode.SINGLE -> "single"
                ChatMode.JARVIS -> if (jarvisIds.size >= 2) "multi" else "single"
                ChatMode.MULTI -> "multi"
                ChatMode.TASK -> "task"
            }

            val effectiveAssistantIds = when (state.chatMode) {
                ChatMode.JARVIS -> jarvisIds.ifEmpty { state.selectedMultiIds.toList() }
                ChatMode.MULTI -> state.selectedMultiIds.toList().ifEmpty {
                    assistantList.take(2).map { it.id }
                }
                else -> state.selectedMultiIds.toList()
            }

            val promptText = if (state.chatMode == ChatMode.JARVIS) {
                "[JARVIS Ultra Pro Max Bridge Active — collaborate transparently with Nexora AI]\n$text"
            } else {
                text
            }

            var lastCompletedMessage: ChatMessage? = null

            api.streamConversationTurn(
                conversationId = convId,
                message = promptText,
                mode = effectiveMode,
                assistantId = state.selectedAssistantId ?: assistantList.firstOrNull()?.id,
                assistantIds = effectiveAssistantIds,
                teamId = state.selectedTeamId,
                attachments = attachments
            ).catch { err ->
                _uiState.update {
                    it.copy(
                        isStreaming = false,
                        streamingSlots = emptyList(),
                        errorBanner = SecurityStore.redactSecrets(err.message ?: "Stream interrupted.")
                    )
                }
            }.collect { event ->
                when (event) {
                    is StreamEvent.UserMessage -> {
                        _uiState.update { cur ->
                            val replaced = cur.messages.filterNot { it.id.startsWith("temp_") } + event.message
                            cur.copy(messages = replaced)
                        }
                    }
                    is StreamEvent.ConversationUpdated -> {
                        _uiState.update { cur ->
                            cur.copy(
                                conversations = cur.conversations.map {
                                    if (it.id == event.id) it.copy(title = event.title) else it
                                }
                            )
                        }
                    }
                    is StreamEvent.AssistantStart -> {
                        _uiState.update { cur ->
                            val newSlot = StreamingSlot(
                                assistantId = event.assistantId,
                                assistantName = event.assistantName,
                                roleLabel = event.roleLabel,
                                roundNumber = event.roundNumber,
                                content = ""
                            )
                            cur.copy(
                                streamingSlots = cur.streamingSlots.filterNot {
                                    it.assistantId == event.assistantId
                                } + newSlot
                            )
                        }
                    }
                    is StreamEvent.AssistantDelta -> {
                        _uiState.update { cur ->
                            cur.copy(
                                streamingSlots = cur.streamingSlots.map { slot ->
                                    if (slot.assistantId == event.assistantId) {
                                        slot.copy(content = slot.content + event.delta)
                                    } else {
                                        slot
                                    }
                                }
                            )
                        }
                    }
                    is StreamEvent.ToolEvent -> {
                        _uiState.update { cur ->
                            cur.copy(
                                streamingSlots = cur.streamingSlots.map { slot ->
                                    if (slot.assistantId == event.assistantId) {
                                        slot.copy(toolInvocations = slot.toolInvocations + event.record)
                                    } else {
                                        slot
                                    }
                                }
                            )
                        }
                    }
                    is StreamEvent.AssistantDone -> {
                        lastCompletedMessage = event.message
                        _uiState.update { cur ->
                            cur.copy(
                                messages = cur.messages + event.message,
                                streamingSlots = cur.streamingSlots.filterNot {
                                    it.assistantId == event.message.assistantId
                                }
                            )
                        }
                    }
                    is StreamEvent.TaskCompleted -> {
                        _uiState.update { cur -> cur.copy(tasks = cur.tasks.map { task -> if (task.id == event.task.id) event.task else task }) }
                    }
                    is StreamEvent.AssistantError -> {
                        _uiState.update { cur ->
                            cur.copy(errorBanner = "${event.assistantName}: ${event.error}")
                        }
                    }
                    is StreamEvent.Error -> {
                        _uiState.update { cur ->
                            cur.copy(errorBanner = event.message)
                        }
                    }
                    is StreamEvent.Done -> {
                        _uiState.update { cur ->
                            cur.copy(isStreaming = false, streamingSlots = emptyList())
                        }
                        // Refresh patches/files in case coding tools proposed edits during chat
                        runCatching {
                            val msgs = api.getMessages(convId).messages
                            val filesResp = api.getFilesAndPatches()
                            db.saveMessages(convId, msgs)
                            db.saveFiles(filesResp.files)
                            _uiState.update {
                                it.copy(
                                    messages = msgs,
                                    files = filesResp.files,
                                    patches = filesResp.patches
                                )
                            }
                        }
                        if (_uiState.value.autoSpeak && lastCompletedMessage != null) {
                            lastCompletedMessage?.let { msg ->
                                speakText(msg.id, msg.content)
                            }
                        }
                    }
                }
            }
        }
    }

    fun stopStreaming() {
        streamJob?.cancel()
        streamJob = null
        _uiState.update { it.copy(isStreaming = false, streamingSlots = emptyList()) }
    }

    // JARVIS AI Support Coding Agent
    fun selectSupportTask(id: String) {
        _uiState.update { it.copy(selectedSupportTaskId = id) }
    }

    fun createSupportTask(instruction: String, featureBranch: String) {
        val cleanInst = instruction.trim()
        val branch = featureBranch.trim()
        if (cleanInst.isEmpty()) return
        if (branch.equals("main", ignoreCase = true) || branch.equals("master", ignoreCase = true)) {
            _uiState.update {
                it.copy(errorBanner = "Direct changes to main/master are blocked. Specify a feature branch.")
            }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Inspecting repository & planning...", errorBanner = null) }
            try {
                val gh = _uiState.value.githubStatus
                val resp = api.createSupportTask(
                    instruction = cleanInst,
                    repo = gh.selectedRepo,
                    baseBranch = gh.selectedBranch,
                    featureBranch = branch.ifBlank { "feature/nexora-support-task" }
                )
                db.saveSupportTasks(resp.tasks)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        supportTasks = resp.tasks,
                        selectedSupportTaskId = resp.task?.id ?: resp.tasks.firstOrNull()?.id,
                        patches = resp.patches.ifEmpty { it.patches },
                        statusBanner = "Coding plan ready for review."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Planning failed."))
                }
            }
        }
    }

    fun clarifySupportTask(taskId: String, answer: String) {
        if (answer.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Updating plan with clarification...") }
            try {
                val resp = api.clarifySupportTask(taskId, answer.trim())
                db.saveSupportTasks(resp.tasks)
                _uiState.update {
                    it.copy(busyAction = null, supportTasks = resp.tasks, statusBanner = "Plan updated.")
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Clarification failed."))
                }
            }
        }
    }

    fun approveSupportPlan(taskId: String, securityApproved: Boolean) {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Generating diffs & running diagnostics...") }
            try {
                val resp = api.approveSupportPlan(taskId, securityApproved)
                val filesResp = runCatching { api.getFilesAndPatches() }.getOrNull()
                db.saveSupportTasks(resp.tasks)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        supportTasks = resp.tasks,
                        patches = filesResp?.patches ?: resp.patches.ifEmpty { it.patches },
                        statusBanner = "Diff patches generated and checked."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Code generation failed."))
                }
            }
        }
    }

    fun commitSupportTask(taskId: String, commitMessage: String, createPr: Boolean) {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Committing changes to feature branch...") }
            try {
                val resp = api.commitSupportTask(
                    taskId = taskId,
                    explicitApproveCommit = true,
                    commitMessage = commitMessage.trim().ifBlank { "feat: implement approved Nexora coding task" },
                    createPr = createPr
                )
                db.saveSupportTasks(resp.tasks)
                val pr = resp.task?.prUrl
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        supportTasks = resp.tasks,
                        statusBanner = if (!pr.isNullOrBlank()) "Committed & PR created: $pr" else "Committed to feature branch."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Commit failed."))
                }
            }
        }
    }

    fun deleteSupportTask(taskId: String) {
        viewModelScope.launch {
            runCatching { api.deleteSupportTask(taskId) }
                .onSuccess { resp ->
                    db.saveSupportTasks(resp.tasks)
                    _uiState.update {
                        it.copy(
                            supportTasks = resp.tasks,
                            selectedSupportTaskId = resp.tasks.firstOrNull()?.id
                        )
                    }
                }
                .onFailure { e ->
                    _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Delete failed.")) }
                }
        }
    }

    // Files, Patches & Audits
    fun selectFile(id: String) {
        _uiState.update { it.copy(selectedFileId = id) }
    }

    fun uploadTextFiles(items: List<Triple<String, String, String>>) {
        if (items.isEmpty()) return
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Uploading files...") }
            try {
                val resp = api.uploadFiles(items)
                db.saveFiles(resp.files)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        files = resp.files,
                        patches = resp.patches,
                        selectedFileId = resp.files.firstOrNull { f -> f.path == items.first().first }?.id
                            ?: it.selectedFileId,
                        statusBanner = "${items.size} file(s) added to workspace."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Upload failed."))
                }
            }
        }
    }

    fun saveFileDirectly(path: String, content: String) {
        uploadTextFiles(listOf(Triple(path, content, "editor")))
    }

    fun proposeManualPatch(filePath: String, proposedContent: String, summary: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Staging diff patch...") }
            try {
                val resp = api.proposeManualPatch(filePath, proposedContent, summary)
                db.saveFiles(resp.files)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        files = resp.files,
                        patches = resp.patches,
                        statusBanner = "Diff patch staged for approval."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Patch failed."))
                }
            }
        }
    }

    fun approvePatch(patchId: String) {
        viewModelScope.launch {
            try {
                val resp = api.approvePatch(patchId)
                db.saveFiles(resp.files)
                _uiState.update {
                    it.copy(files = resp.files, patches = resp.patches, statusBanner = "Patch approved and applied.")
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Approve failed.")) }
            }
        }
    }

    fun rejectPatch(patchId: String) {
        viewModelScope.launch {
            try {
                val resp = api.rejectPatch(patchId)
                _uiState.update {
                    it.copy(files = resp.files, patches = resp.patches, statusBanner = "Patch rejected.")
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Reject failed.")) }
            }
        }
    }

    fun deleteFile(fileId: String) {
        viewModelScope.launch {
            try {
                val resp = api.deleteFile(fileId)
                db.saveFiles(resp.files)
                _uiState.update {
                    it.copy(
                        files = resp.files,
                        patches = resp.patches,
                        selectedFileId = resp.files.firstOrNull()?.id,
                        statusBanner = "File removed."
                    )
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Delete file failed.")) }
            }
        }
    }

    fun runStaticDiagnostics() {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Scanning workspace files...") }
            try {
                val res = api.runStaticDiagnostics()
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        staticDiagnostics = res,
                        statusBanner = "Scanned ${res.scannedFiles} file(s): ${res.findings.size} finding(s)."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Scan failed."))
                }
            }
        }
    }

    fun runAndroidAudit() {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Running Android APK audit...") }
            try {
                val report = api.runAndroidAudit()
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        androidAudit = report,
                        statusBanner = "Android audit complete (${report.findings.size} finding(s))."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Android audit failed."))
                }
            }
        }
    }

    fun askNexoraToFixAudit(report: AndroidAuditReport) {
        val summary = buildString {
            append("Analyze this Android APK audit report and propose safe fixes without touching main:\n")
            append("minSdk=${report.minSdk ?: "?"}, targetSdk=${report.targetSdk ?: "?"}, ")
            append("compileSdk=${report.compileSdk ?: "?"}, apkCiReady=${report.apkCiReady}\n")
            report.findings.take(8).forEachIndexed { idx, f ->
                append("${idx + 1}. [${f.severity}] ${f.file}:${f.line} - ${f.title} (${f.recommendation})\n")
            }
        }
        _uiState.update {
            it.copy(
                currentTab = NexoraTab.CHAT,
                prefillChatPrompt = summary
            )
        }
    }

    suspend fun getExportBundleJson(): String = api.exportFilesBundleRaw()

    // GitHub Integration
    fun connectGitHubOAuth() {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Preparing GitHub OAuth...") }
            try {
                val res = api.getGitHubAuthUrl()
                if (!res.configured || res.url.isNullOrBlank()) {
                    _uiState.update {
                        it.copy(
                            busyAction = null,
                            errorBanner = res.message
                                ?: "GitHub OAuth is not configured on your backend server."
                        )
                    }
                } else {
                    _uiState.update { it.copy(busyAction = null, externalUrlToOpen = res.url) }
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "OAuth failed."))
                }
            }
        }
    }

    fun disconnectGitHub() {
        viewModelScope.launch {
            try {
                val gh = api.disconnectGitHub()
                _uiState.update {
                    it.copy(
                        githubStatus = gh,
                        githubRepos = emptyList(),
                        githubBranches = emptyList(),
                        githubTreeEntries = emptyList(),
                        statusBanner = "GitHub disconnected and session cleared."
                    )
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Disconnect failed.")) }
            }
        }
    }

    fun loadGitHubMetadata() {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Loading GitHub repos & branches...") }
            try {
                val gh = api.getGitHubStatus()
                val repos = api.getGitHubRepos().repos
                val branches = if (gh.selectedRepo.isNotBlank()) {
                    api.getGitHubBranches(gh.selectedRepo).branches
                } else {
                    emptyList()
                }
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        githubStatus = gh,
                        githubRepos = repos,
                        githubBranches = branches
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "GitHub metadata failed."))
                }
            }
        }
    }

    fun saveGitHubConfig(repo: String, baseBranch: String, workingBranch: String, projectDir: String) {
        if (workingBranch.equals("main", ignoreCase = true) || workingBranch.equals("master", ignoreCase = true)) {
            _uiState.update { it.copy(errorBanner = "Working branch cannot be main or master.") }
            return
        }
        viewModelScope.launch {
            try {
                val gh = api.updateGitHubConfig(repo.trim(), baseBranch.trim(), workingBranch.trim(), projectDir.trim())
                val branches = if (gh.selectedRepo.isNotBlank()) {
                    runCatching { api.getGitHubBranches(gh.selectedRepo).branches }.getOrElse { emptyList() }
                } else {
                    emptyList()
                }
                _uiState.update {
                    it.copy(
                        githubStatus = gh,
                        githubBranches = branches,
                        statusBanner = "GitHub target repository & feature branch saved."
                    )
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Save config failed.")) }
            }
        }
    }

    fun syncGitHubRepo() {
        val gh = _uiState.value.githubStatus
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Syncing files from GitHub...") }
            try {
                val res = api.importGitHubFiles(gh.selectedRepo, gh.selectedBranch, gh.projectDir)
                val filesResp = api.getFilesAndPatches()
                db.saveFiles(filesResp.files)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        files = filesResp.files,
                        patches = filesResp.patches,
                        selectedFileId = filesResp.files.firstOrNull()?.id,
                        statusBanner = "Synced ${res.importedCount} file(s) from ${res.repo}@${res.branch}."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "GitHub sync failed."))
                }
            }
        }
    }

    fun browseGitHubTree(path: String) {
        val gh = _uiState.value.githubStatus
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Loading GitHub folder...") }
            try {
                val tree = api.browseGitHubTree(gh.selectedRepo, gh.selectedBranch, path)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        githubTreePath = tree.path,
                        githubTreeEntries = tree.entries
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Browse failed."))
                }
            }
        }
    }

    fun importSingleGitHubFile(path: String) {
        val gh = _uiState.value.githubStatus
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Importing $path...") }
            try {
                val resp = api.importSingleGitHubFile(gh.selectedRepo, gh.selectedBranch, path)
                db.saveFiles(resp.files)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        files = resp.files,
                        patches = resp.patches,
                        selectedFileId = resp.files.firstOrNull { it.path == path }?.id ?: it.selectedFileId,
                        statusBanner = "Imported $path"
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Import failed."))
                }
            }
        }
    }

    fun commitApprovedPatches(workingBranch: String, commitMessage: String, createPr: Boolean) {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Committing approved patches...") }
            try {
                val res = api.prepareGitHubCommit(workingBranch, commitMessage, createPr)
                val filesResp = api.getFilesAndPatches()
                val audit = api.getAuditTrail().entries
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        files = filesResp.files,
                        patches = filesResp.patches,
                        auditEntries = audit,
                        statusBanner = if (!res.prUrl.isNullOrBlank()) {
                            "Committed ${res.committedFiles.size} file(s). PR: ${res.prUrl}"
                        } else {
                            "Committed ${res.committedFiles.size} file(s) to ${res.workingBranch}."
                        }
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Commit failed."))
                }
            }
        }
    }

    fun checkGitHubBuilds() {
        val gh = _uiState.value.githubStatus
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Checking GitHub Actions APK builds...") }
            try {
                val info = api.getGitHubBuilds(gh.selectedRepo, gh.workingBranch.ifBlank { gh.selectedBranch })
                _uiState.update { it.copy(busyAction = null, githubBuilds = info) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Build check failed."))
                }
            }
        }
    }

    fun dispatchGitHubBuild(workflowId: String) {
        val gh = _uiState.value.githubStatus
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Triggering GitHub Actions workflow...") }
            try {
                val branch = gh.workingBranch.ifBlank { gh.selectedBranch }
                api.dispatchGitHubBuild(gh.selectedRepo, branch, workflowId, userApproved = true)
                delay(1500)
                val info = api.getGitHubBuilds(gh.selectedRepo, branch)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        githubBuilds = info,
                        statusBanner = "Workflow dispatch triggered on $branch."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Dispatch failed."))
                }
            }
        }
    }

    // Assistants & Teams CRUD
    fun saveAssistant(assistant: Assistant, isNew: Boolean) {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Saving assistant...") }
            try {
                val resp = if (isNew) {
                    api.createAssistant(assistant)
                } else {
                    api.updateAssistant(assistant.id, assistant)
                }
                db.saveAssistants(resp.assistants)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        assistants = resp.assistants,
                        selectedAssistantId = resp.assistant?.id ?: it.selectedAssistantId,
                        statusBanner = "Assistant saved."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Save failed."))
                }
            }
        }
    }

    fun duplicateAssistant(id: String) {
        viewModelScope.launch {
            runCatching { api.duplicateAssistant(id) }
                .onSuccess { resp ->
                    db.saveAssistants(resp.assistants)
                    _uiState.update { it.copy(assistants = resp.assistants, statusBanner = "Assistant duplicated.") }
                }
                .onFailure { e ->
                    _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Duplicate failed.")) }
                }
        }
    }

    fun deleteAssistant(id: String) {
        viewModelScope.launch {
            runCatching { api.deleteAssistant(id) }
                .onSuccess { resp ->
                    db.saveAssistants(resp.assistants)
                    _uiState.update {
                        it.copy(
                            assistants = resp.assistants,
                            selectedAssistantId = resp.assistants.firstOrNull()?.id,
                            statusBanner = "Assistant deleted."
                        )
                    }
                }
                .onFailure { e ->
                    _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Delete failed.")) }
                }
        }
    }

    fun createTeam(name: String, description: String, memberIds: List<String>, sharedInstructions: String) {
        if (name.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Creating team...") }
            try {
                val resp = api.createTeam(
                    name = name.trim(),
                    description = description.trim(),
                    coordinatorId = memberIds.firstOrNull(),
                    sharedInstructions = sharedInstructions.trim(),
                    sharedMemory = "",
                    members = memberIds.map { it to "Specialist" }
                )
                db.saveTeams(resp.teams)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        teams = resp.teams,
                        selectedTeamId = resp.team?.id ?: it.selectedTeamId,
                        statusBanner = "Team created."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Create team failed."))
                }
            }
        }
    }

    fun deleteTeam(id: String) {
        viewModelScope.launch {
            runCatching { api.deleteTeam(id) }
                .onSuccess { resp ->
                    db.saveTeams(resp.teams)
                    _uiState.update { it.copy(teams = resp.teams, statusBanner = "Team deleted.") }
                }
                .onFailure { e ->
                    _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Delete team failed.")) }
                }
        }
    }

    // Studio Tasks Execution & Polling
    fun selectTask(id: String) {
        _uiState.update { it.copy(selectedTaskId = id) }
    }

    fun createTask(title: String, description: String, assistantId: String?, teamId: String?) {
        if (title.isBlank() || description.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Creating task...") }
            try {
                val resp = api.createTask(title.trim(), description.trim(), assistantId, teamId)
                db.saveTasks(resp.tasks)
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        tasks = resp.tasks,
                        selectedTaskId = resp.task?.id ?: resp.tasks.firstOrNull()?.id,
                        statusBanner = "Task created."
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Create task failed."))
                }
            }
        }
    }

    fun executeTask(id: String) {
        viewModelScope.launch {
            try {
                api.executeTask(id)
                _uiState.update { it.copy(statusBanner = "Task execution started.") }
                startTaskPolling(id)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Execute failed.")) }
            }
        }
    }

    private fun startTaskPolling(taskId: String) {
        taskPollJob?.cancel()
        taskPollJob = viewModelScope.launch {
            var attempts = 0
            while (isActive && attempts < 60) {
                attempts++
                delay(1500)
                val tasks = runCatching { api.getTasks().tasks }.getOrNull() ?: break
                db.saveTasks(tasks)
                _uiState.update { it.copy(tasks = tasks) }
                val target = tasks.firstOrNull { it.id == taskId }
                if (target == null || target.status in setOf("Completed", "Failed", "Paused", "Stopped")) {
                    break
                }
            }
        }
    }

    fun stopTask(id: String) {
        viewModelScope.launch {
            runCatching { api.stopTask(id) }
                .onSuccess { resp ->
                    db.saveTasks(resp.tasks)
                    _uiState.update { it.copy(tasks = resp.tasks, statusBanner = "Task stopped.") }
                }
                .onFailure { e ->
                    _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Stop failed.")) }
                }
        }
    }

    fun deleteTask(id: String) {
        viewModelScope.launch {
            runCatching { api.deleteTask(id) }
                .onSuccess { resp ->
                    db.saveTasks(resp.tasks)
                    _uiState.update {
                        it.copy(tasks = resp.tasks, selectedTaskId = resp.tasks.firstOrNull()?.id)
                    }
                }
                .onFailure { e ->
                    _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Delete task failed.")) }
                }
        }
    }

    // Memory Vault + Offline SQLite Notes & Local Tasks
    fun createMemory(category: String, title: String, content: String) {
        if (title.isBlank() || content.isBlank()) return
        viewModelScope.launch {
            runCatching { api.createMemory(category, title.trim(), content.trim()) }
                .onSuccess { resp ->
                    db.saveMemory(resp.entries)
                    _uiState.update { it.copy(memoryEntries = resp.entries, statusBanner = "Memory saved.") }
                }
                .onFailure { e ->
                    _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Memory save failed.")) }
                }
        }
    }

    fun deleteMemory(id: String) {
        viewModelScope.launch {
            runCatching { api.deleteMemory(id) }
                .onSuccess { resp ->
                    db.saveMemory(resp.entries)
                    _uiState.update { it.copy(memoryEntries = resp.entries) }
                }
                .onFailure { e ->
                    _uiState.update { it.copy(errorBanner = SecurityStore.redactSecrets(e.message ?: "Delete memory failed.")) }
                }
        }
    }

    fun addOfflineNote(title: String, content: String) {
        if (title.isBlank() || content.isBlank()) return
        _uiState.update { it.copy(offlineNotes = db.addOfflineNote(title, content), statusBanner = "Offline note saved to SQLite.") }
    }

    fun deleteOfflineNote(id: String) {
        _uiState.update { it.copy(offlineNotes = db.deleteOfflineNote(id)) }
    }

    fun addOfflineTask(title: String) {
        if (title.isBlank()) return
        _uiState.update { it.copy(offlineTasks = db.addOfflineTask(title)) }
    }

    fun toggleOfflineTask(id: String) {
        _uiState.update { it.copy(offlineTasks = db.toggleOfflineTask(id)) }
    }

    fun deleteOfflineTask(id: String) {
        _uiState.update { it.copy(offlineTasks = db.deleteOfflineTask(id)) }
    }

    // Providers & Quick Search (Settings)
    fun saveProviderKey(provider: ProviderConfig, apiKey: String, model: String, endpoint: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Saving & testing ${provider.name}...") }
            try {
                api.saveProvider(
                    id = provider.id,
                    name = provider.name,
                    type = provider.type,
                    endpoint = endpoint.trim(),
                    defaultModel = model.trim(),
                    apiKey = apiKey.trim().ifBlank { null }
                )
                val test = api.testProvider(
                    providerId = provider.id,
                    type = provider.type,
                    endpoint = endpoint.trim(),
                    model = model.trim(),
                    apiKey = apiKey.trim().ifBlank { null }
                )
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        providers = test.providers,
                        statusBanner = if (test.ok) "${provider.name}: ${test.message}" else null,
                        errorBanner = if (!test.ok) "${provider.name}: ${test.message}" else null
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Provider save failed."))
                }
            }
        }
    }

    fun testProvider(provider: ProviderConfig) {
        viewModelScope.launch {
            _uiState.update { it.copy(busyAction = "Testing ${provider.name}...") }
            try {
                val res = api.testProvider(
                    providerId = provider.id,
                    type = provider.type,
                    endpoint = provider.endpoint,
                    model = provider.defaultModel
                )
                _uiState.update {
                    it.copy(
                        busyAction = null,
                        providers = res.providers,
                        statusBanner = if (res.ok) res.message else null,
                        errorBanner = if (!res.ok) res.message else null
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(busyAction = null, errorBanner = SecurityStore.redactSecrets(e.message ?: "Provider test failed."))
                }
            }
        }
    }

    fun runQuickSearch(mode: String, query: String, language: String) {
        if (query.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(quickSearchLoading = true, errorBanner = null) }
            try {
                val res = api.quickSearch(mode, query.trim(), language)
                _uiState.update { it.copy(quickSearchLoading = false, quickSearchResponse = res) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        quickSearchLoading = false,
                        errorBanner = SecurityStore.redactSecrets(e.message ?: "Search failed.")
                    )
                }
            }
        }
    }

    override fun onCleared() {
        super.onCleared()
        streamJob?.cancel()
        taskPollJob?.cancel()
        tts?.shutdown()
        runCatching { connectivityManager.unregisterNetworkCallback(networkCallback) }
        runCatching { app.unregisterReceiver(phoneServerReceiver) }
    }
}
