package com.jishantgoswami.nexoraai.server

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.jishantgoswami.nexoraai.data.local.SecurityStore
import fi.iki.elonen.NanoHTTPD
import org.json.JSONObject

/**
 * User-controlled local HTTP listener.
 *
 * This first increment deliberately exposes only a non-sensitive health response.
 * Application APIs must not be registered until pairing/authentication and the
 * Android persistence adapter have been implemented.
 */
class PhoneServerService : Service() {
    private var httpServer: LocalHealthServer? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopLocalServer()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START, null -> startLocalServer()
            else -> return START_NOT_STICKY
        }
        return START_STICKY
    }

    private fun startLocalServer() {
        if (httpServer?.isAlive == true) return
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification())
        runCatching {
            LocalHealthServer(PORT, SecurityStore(applicationContext).getOrCreatePhoneServerToken()).also {
                it.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
                httpServer = it
            }
        }.onFailure {
            httpServer?.stop()
            httpServer = null
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    private fun stopLocalServer() {
        httpServer?.stop()
        httpServer = null
    }

    override fun onDestroy() {
        stopLocalServer()
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Nexora phone server",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Shown only while the local Nexora server is running."
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification =
        NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle("Nexora local server is running")
            .setContentText("Only the health endpoint is enabled during setup.")
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()

    private class LocalHealthServer(port: Int, private val accessToken: String) : NanoHTTPD(port) {
        override fun serve(session: IHTTPSession): Response {
            if (session.method != Method.GET || session.uri != "/api/phone/health") {
                return newFixedLengthResponse(
                    Response.Status.NOT_FOUND,
                    MIME_PLAINTEXT,
                    "Not found"
                )
            }
            val supplied = session.headers["authorization"]
                ?.removePrefix("Bearer ")
                ?.trim()
                .orEmpty()
            if (!constantTimeEquals(accessToken, supplied)) {
                return newFixedLengthResponse(
                    Response.Status.UNAUTHORIZED,
                    "application/json; charset=utf-8",
                    JSONObject().put("ok", false).put("error", "unauthorized").toString()
                )
            }
            val body = JSONObject()
                .put("ok", true)
                .put("service", "nexora-phone-host")
                .put("apiReady", false)
                .put("message", "Local listener is running; application APIs are not enabled yet.")
                .toString()
            return newFixedLengthResponse(
                Response.Status.OK,
                "application/json; charset=utf-8",
                body
            )
        }

        private fun constantTimeEquals(expected: String, actual: String): Boolean =
            java.security.MessageDigest.isEqual(
                expected.toByteArray(Charsets.UTF_8),
                actual.toByteArray(Charsets.UTF_8)
            )
    }

    companion object {
        const val ACTION_START = "com.jishantgoswami.nexoraai.server.START"
        const val ACTION_STOP = "com.jishantgoswami.nexoraai.server.STOP"
        const val PORT = 8765
        private const val CHANNEL_ID = "nexora_phone_server"
        private const val NOTIFICATION_ID = 8765

        fun start(context: Context) {
            val intent = Intent(context, PhoneServerService::class.java).setAction(ACTION_START)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            context.startService(
                Intent(context, PhoneServerService::class.java).setAction(ACTION_STOP)
            )
        }
    }
}
