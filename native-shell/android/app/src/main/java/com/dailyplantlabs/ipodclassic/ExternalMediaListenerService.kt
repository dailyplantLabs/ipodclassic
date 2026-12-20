package com.dailyplantlabs.ipodclassic

import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.service.notification.NotificationListenerService
import androidx.core.app.NotificationManagerCompat

/**
 * NotificationListenerService used purely to obtain permission for reading
 * active MediaSession controllers (YouTube Music, Spotify, Melon, etc.)
 * via MediaSessionManager so iPod Classic can act as a live LCD remote.
 */
class ExternalMediaListenerService : NotificationListenerService() {
    companion object {
        @Volatile
        var isConnected: Boolean = false

        fun listenerChangedAction(context: Context): String {
            return "${context.packageName}.EXTERNAL_MEDIA_LISTENER_CHANGED"
        }

        fun isPermissionGranted(context: Context): Boolean {
            return try {
                if (NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)) {
                    true
                } else {
                    val flat = Settings.Secure.getString(
                        context.contentResolver,
                        "enabled_notification_listeners"
                    )
                    flat?.contains(context.packageName) == true
                }
            } catch (_: Exception) {
                false
            }
        }
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        isConnected = true
        sendBroadcast(Intent(listenerChangedAction(this)).setPackage(packageName))
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        isConnected = false
        sendBroadcast(Intent(listenerChangedAction(this)).setPackage(packageName))
    }
}
