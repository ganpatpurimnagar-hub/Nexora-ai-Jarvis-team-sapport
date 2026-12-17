package com.jishantgoswami.nexoraai.server

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.jishantgoswami.nexoraai.NexoraApp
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
    private var startupError: String? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                startupError = null
                stopLocalServer()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START -> startLocalServer()
            ACTION_QUERY_STATUS -> {
                val running = httpServer?.isAlive == true
                sendStatus(running = running)
                if (!running) stopSelf(startId)
            }
            null -> return START_NOT_STICKY
            else -> return START_NOT_STICKY
        }
        return START_NOT_STICKY
    }

    private fun startLocalServer() {
        if (httpServer?.isAlive == true) {
            sendStatus(running = true)
            return
        }
        startupError = null
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification())
        runCatching {
            val securityStore = (application as NexoraApp).securityStore
            // Create a random per-install credential before accepting any LAN requests.
            securityStore.getOrCreatePhoneServerToken()
            LocalHealthServer(PORT, securityStore).also {
                it.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
                httpServer = it
            }
            sendStatus(running = true)
        }.onFailure {
            httpServer?.stop()
            httpServer = null
            startupError = "Could not start the local server. Check whether port $PORT is already in use."
            sendStatus(running = false, error = startupError)
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    private fun stopLocalServer() {
        httpServer?.stop()
        httpServer = null
        sendStatus(running = false)
    }

    private fun sendStatus(running: Boolean, error: String? = null) {
        sendBroadcast(
            Intent(ACTION_STATUS)
                .setPackage(packageName)
                .putExtra(EXTRA_RUNNING, running)
                .putExtra(EXTRA_ERROR, error.orEmpty())
        )
    }

    override fun onDestroy() {
        httpServer?.stop()
        httpServer = null
        sendStatus(running = false, error = startupError)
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

    private fun buildNotification(): Notification {
        val stopIntent = Intent(this, PhoneServerService::class.java).setAction(ACTION_STOP)
        val stopPendingIntent = PendingIntent.getService(
            this,
            NOTIFICATION_ID,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle("Nexora local server is running")
            .setContentText("Only the health endpoint is enabled during setup.")
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .addAction(android.R.drawable.ic_media_pause, "Stop server", stopPendingIntent)
            .build()
    }

    private class LocalHealthServer(
        port: Int,
        private val securityStore: SecurityStore
    ) : NanoHTTPD(port) {
        override fun serve(session: IHTTPSession): Response {
            if (session.method != Method.GET || session.uri != "/api/phone/health") {
                return newFixedLengthResponse(
                    Response.Status.NOT_FOUND,
                    MIME_PLAINTEXT,
                    "Not found"
                )
            }
            val authorization = session.headers["authorization"].orEmpty()
            val bearerToken = authorization
                .takeIf { it.startsWith("Bearer ", ignoreCase = true) }
                ?.substringAfter(' ')
                ?.trim()
                .orEmpty()
            if (bearerToken.isBlank() || !securityStore.verifyPhoneServerToken(bearerToken)) {
                return newFixedLengthResponse(
                    Response.Status.UNAUTHORIZED,
                    MIME_PLAINTEXT,
                    "Unauthorized"
                ).apply {
                    addHeader("WWW-Authenticate", "Bearer")
                    addHeader("Cache-Control", "no-store")
                }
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
            ).apply {
                addHeader("Cache-Control", "no-store")
            }
        }

    }

    companion object {
        const val ACTION_START = "com.jishantgoswami.nexoraai.server.START"
        const val ACTION_STOP = "com.jishantgoswami.nexoraai.server.STOP"
        const val ACTION_QUERY_STATUS = "com.jishantgoswami.nexoraai.server.QUERY_STATUS"
        const val ACTION_STATUS = "com.jishantgoswami.nexoraai.server.STATUS"
        const val EXTRA_RUNNING = "running"
        const val EXTRA_ERROR = "error"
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

        fun queryStatus(context: Context) {
            context.startService(
                Intent(context, PhoneServerService::class.java).setAction(ACTION_QUERY_STATUS)
            )
        }

        fun stop(context: Context) {
            // Route every user-initiated stop through the service's explicit STOP
            // command so foreground state and socket shutdown follow one lifecycle path.
            context.startService(
                Intent(context, PhoneServerService::class.java).setAction(ACTION_STOP)
            )
        }
    }
}
