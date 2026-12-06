package com.jishantgoswami.nexoraai.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object NexoraColors {
    val Canvas = Color(0xFF060911)
    val Surface = Color(0xFF0B111E)
    val Elevated = Color(0xFF101829)
    val Border = Color(0xFF1E2D45)
    val Neon = Color(0xFF10F5A0)
    val JarvisBlue = Color(0xFF38BDF8)
    val TextPrimary = Color(0xFFF1F5F9)
    val TextMuted = Color(0xFF94A3B8)
    val Amber = Color(0xFFFBBF24)
    val Danger = Color(0xFFF87171)
}

private val NexoraDarkScheme = darkColorScheme(
    primary = NexoraColors.Neon,
    onPrimary = NexoraColors.Canvas,
    secondary = NexoraColors.JarvisBlue,
    onSecondary = NexoraColors.Canvas,
    background = NexoraColors.Canvas,
    onBackground = NexoraColors.TextPrimary,
    surface = NexoraColors.Surface,
    onSurface = NexoraColors.TextPrimary,
    surfaceVariant = NexoraColors.Elevated,
    onSurfaceVariant = NexoraColors.TextMuted,
    outline = NexoraColors.Border,
    error = NexoraColors.Danger,
    onError = NexoraColors.Canvas
)

@Composable
fun NexoraTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = NexoraDarkScheme,
        content = content
    )
}
