package com.dailyplantlabs.ipodclassic

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import java.io.File

class MediaPlaybackService : Service() {
    companion object {
        const val CHANNEL_ID = "ipod_media_playback"
        const val NOTIFICATION_ID = 1001
        const val ACTION_UPDATE = "ACTION_UPDATE"
        const val ACTION_STOP = "ACTION_STOP"

        const val PREFS_NAME = "ipod_universal_shell"
        const val KEY_NOTIF_NAME = "custom_notif_name"
        const val KEY_NOTIF_ICON_PRESET = "custom_notif_icon_preset"
        const val NOTIF_LARGE_FILE = "custom_notif_large.png"

        const val EXTRA_IS_PLAYING = "is_playing"
        const val EXTRA_TITLE = "title"
        const val EXTRA_ARTIST = "artist"
        const val EXTRA_ALBUM = "album"
        const val EXTRA_MEDIA_ACTION = "media_action"

        fun broadcastAction(context: Context): String = "${context.packageName}.MEDIA_ACTION"

        fun update(
            context: Context,
            isPlaying: Boolean,
            title: String,
            artist: String,
            album: String
        ) {
            val intent = Intent(context, MediaPlaybackService::class.java).apply {
                action = "${context.packageName}.$ACTION_UPDATE"
                putExtra(EXTRA_IS_PLAYING, isPlaying)
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_ARTIST, artist)
                putExtra(EXTRA_ALBUM, album)
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (_: Exception) {
                // Ignore background service start restrictions if app is already closing
            }
        }

        fun stop(context: Context) {
            try {
                context.stopService(Intent(context, MediaPlaybackService::class.java))
            } catch (_: Exception) {
            }
        }
    }

    private var wakeLock: PowerManager.WakeLock? = null

    override fun onCreate() {
        super.onCreate()
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val stopAction = "${packageName}.$ACTION_STOP"
        when (intent?.action) {
            stopAction -> {
                releaseWakeLock()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            else -> {
                val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val appDisplayName = prefs.getString(KEY_NOTIF_NAME, null)
                    ?.trim()
                    ?.takeIf { it.isNotEmpty() }
                    ?: BuildConfig.DEFAULT_APP_NAME

                val isPlaying = intent?.getBooleanExtra(EXTRA_IS_PLAYING, false) ?: false
                val title = intent?.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { appDisplayName }
                val artist = intent?.getStringExtra(EXTRA_ARTIST).orEmpty().ifBlank { appDisplayName }
                val album = intent?.getStringExtra(EXTRA_ALBUM).orEmpty()

                if (isPlaying) {
                    acquireWakeLock()
                } else {
                    releaseWakeLock()
                }

                val notification = buildNotification(isPlaying, title, artist, album, appDisplayName)
                val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                } else {
                    0
                }
                try {
                    ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, fgType)
                } catch (_: Exception) {
                    stopSelf()
                }
                return START_STICKY
            }
        }
    }

    override fun onDestroy() {
        releaseWakeLock()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val existing = nm.getNotificationChannel(CHANNEL_ID)
            if (existing == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "${BuildConfig.DEFAULT_APP_NAME} Playback",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Keeps music playing in the background"
                    setShowBadge(false)
                    enableVibration(false)
                    setSound(null, null)
                }
                nm.createNotificationChannel(channel)
            }
        }
    }

    private fun resolveSmallIcon(preset: String?): Int {
        return when (preset) {
            "music" -> R.drawable.ic_notif_music
            "play" -> R.drawable.ic_notif_play
            "headphones" -> R.drawable.ic_notif_headphones
            "radio" -> R.drawable.ic_notif_radio
            "star" -> R.drawable.ic_notif_star
            else -> R.drawable.ic_notif_custom
        }
    }

    private fun resolveLargeIcon(): Bitmap? {
        return try {
            val customFile = File(filesDir, NOTIF_LARGE_FILE)
            if (customFile.exists() && customFile.length() > 0) {
                BitmapFactory.decodeFile(customFile.absolutePath)
            } else {
                BitmapFactory.decodeResource(resources, R.drawable.ic_notif_large)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun buildNotification(
        isPlaying: Boolean,
        title: String,
        artist: String,
        album: String,
        appDisplayName: String
    ): Notification {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val iconPreset = prefs.getString(KEY_NOTIF_ICON_PRESET, "custom")

        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        fun actionPending(code: Int, mediaAction: String): PendingIntent {
            val broadcast = Intent(broadcastAction(this)).apply {
                setPackage(packageName)
                putExtra(EXTRA_MEDIA_ACTION, mediaAction)
            }
            return PendingIntent.getBroadcast(
                this,
                code,
                broadcast,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        val toggleLabel = if (isPlaying) "일시정지" else "재생"
        val toggleIcon = if (isPlaying) {
            android.R.drawable.ic_media_pause
        } else {
            android.R.drawable.ic_media_play
        }

        val statusSuffix = if (isPlaying) "재생 중" else "일시정지됨"
        val subText = if (album.isNotBlank()) "$appDisplayName · $album" else "$appDisplayName · $statusSuffix"

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(resolveSmallIcon(iconPreset))
            .setContentTitle(title)
            .setContentText(artist)
            .setSubText(subText)
            .setContentIntent(contentPending)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(android.R.drawable.ic_media_previous, "이전", actionPending(101, "prev"))
            .addAction(toggleIcon, toggleLabel, actionPending(102, "toggle"))
            .addAction(android.R.drawable.ic_media_next, "다음", actionPending(103, "next"))

        resolveLargeIcon()?.let { builder.setLargeIcon(it) }

        return builder.build()
    }

    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "${packageName}::MediaPlaybackWakeLock"
        ).apply {
            setReferenceCounted(false)
            acquire(12L * 60L * 60L * 1000L) // 12-hour safety cap
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
            }
        } catch (_: Exception) {
        }
        wakeLock = null
    }
}
