package com.dailyplantlabs.ipodclassic

import android.content.Context
import android.os.Build
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Persists uncaught crashes / WebView renderer deaths to internal storage so the
 * next launch can show the user exactly what went wrong instead of silently closing.
 */
object CrashLogger {
    private const val FILE_NAME = "last_crash.txt"

    @Volatile
    private var installed = false

    fun install(context: Context) {
        if (installed) return
        installed = true
        val appCtx = context.applicationContext
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            write(appCtx, "Uncaught exception on thread '${thread.name}'\n${Log.getStackTraceString(throwable)}")
            previous?.uncaughtException(thread, throwable)
        }
    }

    fun write(context: Context, message: String) {
        try {
            val stamp = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())
            val header = "[$stamp] ${context.packageName} | Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}) | ${Build.MANUFACTURER} ${Build.MODEL}"
            File(context.filesDir, FILE_NAME).writeText("$header\n$message\n")
        } catch (_: Throwable) {
        }
    }

    fun consume(context: Context): String? {
        return try {
            val f = File(context.filesDir, FILE_NAME)
            if (!f.exists()) return null
            val text = f.readText()
            f.delete()
            text.takeIf { it.isNotBlank() }
        } catch (_: Throwable) {
            null
        }
    }
}
