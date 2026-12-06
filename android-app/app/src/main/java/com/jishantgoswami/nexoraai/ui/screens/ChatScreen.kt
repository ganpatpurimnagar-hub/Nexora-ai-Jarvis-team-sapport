package com.jishantgoswami.nexoraai.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.automirrored.filled.VolumeUp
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
import com.jishantgoswami.nexoraai.data.model.ChatMessage
import com.jishantgoswami.nexoraai.ui.components.EmptyStateCard
import com.jishantgoswami.nexoraai.ui.components.MessageMarkdownContent
import com.jishantgoswami.nexoraai.ui.components.PatchReviewCard
import com.jishantgoswami.nexoraai.ui.components.StatusTag
import com.jishantgoswami.nexoraai.ui.theme.NexoraColors
import com.jishantgoswami.nexoraai.ui.viewmodel.ChatMode
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraUiState
import com.jishantgoswami.nexoraai.ui.viewmodel.NexoraViewModel

@Composable
fun ChatScreen(
    state: NexoraUiState,
    viewModel: NexoraViewModel,
    onPickFiles: () -> Unit,
    onOpenUrl: (String) -> Unit
) {
    var inputText by remember { mutableStateOf("") }
    var showConversationsDialog by remember { mutableStateOf(false) }
    var showPendingPatches by remember { mutableStateOf(false) }
    val listState = rememberLazyListState()

    LaunchedEffect(state.prefillChatPrompt) {
        val prefill = state.prefillChatPrompt
        if (!prefill.isNullOrBlank()) {
            inputText = prefill
            viewModel.consumePrefillChatPrompt()
        }
    }

    LaunchedEffect(state.messages.size, state.streamingSlots.size) {
        val total = state.messages.size + state.streamingSlots.size
        if (total > 0) {
            listState.animateScrollToItem(total - 1)
        }
    }

    val pendingPatches = remember(state.patches) { state.patches.filter { it.status == "pending" } }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        // Conversation Header Bar
        Surface(
            color = NexoraColors.Surface,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, NexoraColors.Border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier.padding(10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    val activeTitle = state.conversations.firstOrNull {
                        it.id == state.activeConversationId
                    }?.title ?: "Nexora AI Studio"

                    TextButton(
                        onClick = { showConversationsDialog = true },
                        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 2.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(
                            Icons.Filled.History,
                            contentDescription = "Conversations",
                            tint = NexoraColors.Neon,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = activeTitle,
                            color = NexoraColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                        IconButton(onClick = { viewModel.createNewConversation() }) {
                            Icon(Icons.Filled.Add, contentDescription = "New chat", tint = NexoraColors.Neon)
                        }
                        IconButton(
                            onClick = { viewModel.summarizeConversationToMemory() },
                            enabled = state.activeConversationId != null && state.messages.isNotEmpty()
                        ) {
                            Icon(Icons.Filled.BookmarkAdd, contentDescription = "Summarize to memory", tint = NexoraColors.JarvisBlue)
                        }
                        IconButton(
                            onClick = { viewModel.clearActiveConversation() },
                            enabled = state.activeConversationId != null && state.messages.isNotEmpty()
                        ) {
                            Icon(Icons.Filled.DeleteSweep, contentDescription = "Clear chat", tint = NexoraColors.TextMuted)
                        }
                    }
                }

                // Mode Switcher Row
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    ChatMode.entries.forEach { mode ->
                        val selected = state.chatMode == mode
                        FilterChip(
                            selected = selected,
                            onClick = { viewModel.setChatMode(mode) },
                            label = {
                                Text(
                                    mode.label,
                                    fontSize = 12.sp,
                                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal
                                )
                            },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = NexoraColors.Neon.copy(alpha = 0.2f),
                                selectedLabelColor = NexoraColors.Neon
                            )
                        )
                    }
                }

                // Assistant or Team Context Strip
                if (state.assistants.isNotEmpty()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        when (state.chatMode) {
                            ChatMode.MULTI -> {
                                state.assistants.forEach { a ->
                                    val active = a.id in state.selectedMultiIds
                                    FilterChip(
                                        selected = active,
                                        onClick = { viewModel.toggleMultiAssistant(a.id) },
                                        label = { Text(a.name, fontSize = 11.sp) }
                                    )
                                }
                            }

                            ChatMode.TASK -> {
                                if (state.teams.isEmpty()) {
                                    Text(
                                        "No teams yet — create one in Workbench",
                                        color = NexoraColors.TextMuted,
                                        fontSize = 11.sp
                                    )
                                } else {
                                    state.teams.forEach { t ->
                                        FilterChip(
                                            selected = t.id == state.selectedTeamId,
                                            onClick = { viewModel.setSelectedTeamId(t.id) },
                                            label = { Text(t.name, fontSize = 11.sp) }
                                        )
                                    }
                                }
                            }

                            else -> {
                                state.assistants.forEach { a ->
                                    FilterChip(
                                        selected = a.id == state.selectedAssistantId,
                                        onClick = { viewModel.setSelectedAssistantId(a.id) },
                                        label = { Text(a.name, fontSize = 11.sp) }
                                    )
                                }
                            }
                        }
                    }
                }

                if (pendingPatches.isNotEmpty()) {
                    OutlinedButton(
                        onClick = { showPendingPatches = !showPendingPatches },
                        border = BorderStroke(1.dp, NexoraColors.Amber.copy(alpha = 0.6f)),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = NexoraColors.Amber),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                        modifier = Modifier.height(32.dp)
                    ) {
                        Icon(Icons.Filled.Difference, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            "${pendingPatches.size} Pending Code Diff(s) — Tap to Review",
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }

        if (showPendingPatches && pendingPatches.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                pendingPatches.take(3).forEach { patch ->
                    PatchReviewCard(
                        patch = patch,
                        onApprove = { viewModel.approvePatch(patch.id) },
                        onReject = { viewModel.rejectPatch(patch.id) }
                    )
                }
            }
        }

        // Messages List
        Box(modifier = Modifier.weight(1f)) {
            if (state.messages.isEmpty() && state.streamingSlots.isEmpty()) {
                EmptyStateCard(
                    title = "Nexora AI Ready",
                    subtitle = if (state.backendUrl.isBlank()) {
                        "Connect your HTTPS Nexora backend in Settings to stream responses, or open Workbench to browse offline cached notes and files."
                    } else {
                        "Ask in Hindi, Hinglish, or English. Switch modes above to collaborate with JARVIS Ultra Pro Max, Multi-AI, or Teams."
                    }
                )
            } else {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    contentPadding = PaddingValues(vertical = 4.dp)
                ) {
                    items(state.messages, key = { it.id }) { msg ->
                        ChatMessageBubble(
                            msg = msg,
                            isSpeaking = state.activeSpeechId == msg.id,
                            onToggleSpeak = { viewModel.toggleSpeakMessage(msg.id, msg.content) },
                            onDelete = { viewModel.deleteMessage(msg.id) },
                            onOpenUrl = onOpenUrl
                        )
                    }
                    items(state.streamingSlots, key = { "stream_${it.assistantId}" }) { slot ->
                        Surface(
                            color = NexoraColors.Surface,
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, NexoraColors.Neon.copy(alpha = 0.5f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        slot.assistantName,
                                        color = NexoraColors.Neon,
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 13.sp
                                    )
                                    StatusTag("Streaming...", NexoraColors.JarvisBlue)
                                }
                                slot.toolInvocations.forEach { t ->
                                    Text(
                                        text = "Tool: ${t.tool} -> ${t.summary}",
                                        color = NexoraColors.TextMuted,
                                        fontSize = 11.sp,
                                        fontFamily = FontFamily.Monospace
                                    )
                                }
                                MessageMarkdownContent(
                                    content = slot.content.ifBlank { "Thinking..." }
                                )
                            }
                        }
                    }
                }
            }
        }

        // Attached Files Strip
        if (state.pendingAttachments.isNotEmpty()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                state.pendingAttachments.forEach { att ->
                    InputChip(
                        selected = true,
                        onClick = { viewModel.removePendingAttachment(att.id) },
                        label = { Text(att.name, fontSize = 11.sp) },
                        trailingIcon = {
                            Icon(Icons.Filled.Close, contentDescription = "Remove", modifier = Modifier.size(14.dp))
                        }
                    )
                }
            }
        }

        // Composer Row
        Surface(
            color = NexoraColors.Surface,
            shape = RoundedCornerShape(14.dp),
            border = BorderStroke(1.dp, NexoraColors.Border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 6.dp, vertical = 4.dp),
                verticalAlignment = Alignment.Bottom
            ) {
                IconButton(onClick = onPickFiles) {
                    Icon(
                        Icons.Filled.AttachFile,
                        contentDescription = "Attach code or text files",
                        tint = NexoraColors.TextMuted
                    )
                }
                OutlinedTextField(
                    value = inputText,
                    onValueChange = { inputText = it },
                    placeholder = {
                        Text(
                            "Hindi, Hinglish, or English...",
                            color = NexoraColors.TextMuted,
                            fontSize = 14.sp
                        )
                    },
                    maxLines = 4,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = NexoraColors.Border,
                        unfocusedBorderColor = NexoraColors.Canvas,
                        focusedTextColor = NexoraColors.TextPrimary,
                        unfocusedTextColor = NexoraColors.TextPrimary
                    ),
                    modifier = Modifier.weight(1f)
                )
                Spacer(Modifier.width(4.dp))
                if (state.isStreaming) {
                    IconButton(onClick = { viewModel.stopStreaming() }) {
                        Icon(Icons.Filled.Stop, contentDescription = "Stop stream", tint = NexoraColors.Danger)
                    }
                } else {
                    FilledIconButton(
                        onClick = {
                            val toSend = inputText
                            inputText = ""
                            viewModel.sendChatMessage(toSend)
                        },
                        enabled = inputText.isNotBlank() && state.backendUrl.isNotBlank(),
                        colors = IconButtonDefaults.filledIconButtonColors(
                            containerColor = NexoraColors.Neon,
                            contentColor = NexoraColors.Canvas
                        )
                    ) {
                        Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send")
                    }
                }
            }
        }
    }

    if (showConversationsDialog) {
        AlertDialog(
            onDismissRequest = { showConversationsDialog = false },
            containerColor = NexoraColors.Surface,
            title = { Text("Conversation History", color = NexoraColors.TextPrimary) },
            text = {
                if (state.conversations.isEmpty()) {
                    Text("No saved conversations yet.", color = NexoraColors.TextMuted)
                } else {
                    LazyColumn(
                        modifier = Modifier.heightIn(max = 320.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        items(state.conversations, key = { it.id }) { conv ->
                            val active = conv.id == state.activeConversationId
                            Surface(
                                color = if (active) NexoraColors.Elevated else NexoraColors.Canvas,
                                shape = RoundedCornerShape(10.dp),
                                border = BorderStroke(
                                    1.dp,
                                    if (active) NexoraColors.Neon else NexoraColors.Border
                                ),
                                onClick = {
                                    viewModel.selectConversation(conv.id)
                                    showConversationsDialog = false
                                }
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 10.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            conv.title,
                                            color = NexoraColors.TextPrimary,
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.Medium,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            conv.mode.uppercase(),
                                            color = NexoraColors.TextMuted,
                                            fontSize = 11.sp
                                        )
                                    }
                                    IconButton(onClick = { viewModel.deleteConversation(conv.id) }) {
                                        Icon(
                                            Icons.Filled.Delete,
                                            contentDescription = "Delete conversation",
                                            tint = NexoraColors.Danger,
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    showConversationsDialog = false
                    viewModel.createNewConversation()
                }) {
                    Text("New Chat", color = NexoraColors.Neon)
                }
            },
            dismissButton = {
                TextButton(onClick = { showConversationsDialog = false }) {
                    Text("Close", color = NexoraColors.TextMuted)
                }
            }
        )
    }
}

@Composable
private fun ChatMessageBubble(
    msg: ChatMessage,
    isSpeaking: Boolean,
    onToggleSpeak: () -> Unit,
    onDelete: () -> Unit,
    onOpenUrl: (String) -> Unit
) {
    val isUser = msg.senderType == "user"
    val borderColor = when {
        isUser -> NexoraColors.JarvisBlue.copy(alpha = 0.5f)
        msg.assistantName.contains("jarvis", ignoreCase = true) -> NexoraColors.JarvisBlue.copy(alpha = 0.5f)
        else -> NexoraColors.Border
    }

    Surface(
        color = if (isUser) NexoraColors.Elevated else NexoraColors.Surface,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, borderColor),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f)
                ) {
                    Text(
                        text = if (isUser) "You" else msg.assistantName.ifBlank { "Nexora AI" },
                        color = if (isUser) NexoraColors.JarvisBlue else NexoraColors.Neon,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 13.sp
                    )
                    if (msg.modelUsed.isNotBlank() && !isUser) {
                        StatusTag(msg.modelUsed, NexoraColors.TextMuted)
                    }
                }
                Row {
                    if (!isUser) {
                        IconButton(
                            onClick = onToggleSpeak,
                            modifier = Modifier.size(28.dp)
                        ) {
                            Icon(
                                imageVector = if (isSpeaking) Icons.Filled.Stop else Icons.AutoMirrored.Filled.VolumeUp,
                                contentDescription = if (isSpeaking) "Stop speech" else "Listen",
                                tint = if (isSpeaking) NexoraColors.Amber else NexoraColors.TextMuted,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                    IconButton(
                        onClick = onDelete,
                        modifier = Modifier.size(28.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.DeleteOutline,
                            contentDescription = "Delete message",
                            tint = NexoraColors.TextMuted,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }

            if (msg.attachments.isNotEmpty()) {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    msg.attachments.forEach { att ->
                        StatusTag(att.name, NexoraColors.JarvisBlue)
                    }
                }
            }

            if (msg.toolInvocations.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    msg.toolInvocations.forEach { tool ->
                        val color = if (tool.success) NexoraColors.Neon else NexoraColors.Amber
                        Text(
                            text = "• ${tool.tool}: ${tool.summary}",
                            color = color,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }

            MessageMarkdownContent(content = msg.content)

            if (msg.sources.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        "Sources",
                        color = NexoraColors.TextMuted,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    msg.sources.filter { it.uri.startsWith("https://") }.forEach { src ->
                        TextButton(
                            onClick = { onOpenUrl(src.uri) },
                            contentPadding = PaddingValues(0.dp),
                            modifier = Modifier.height(24.dp)
                        ) {
                            Text(
                                text = src.title.ifBlank { src.uri },
                                color = NexoraColors.JarvisBlue,
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }
    }
}
