package com.dailyplantlabs.ipodclassic

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.database.ContentObserver
import android.graphics.Color
import android.media.AudioManager
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {
    private val targetUrl = "https://dailyplantlabs.github.io/ipodclassic/"
    private lateinit var webView: WebView
    private lateinit var audioManager: AudioManager
    private lateinit var vibrator: Vibrator
    private val mainHandler = Handler(Looper.getMainLooper())
    private var suppressNextVolumeEcho = false
    private var lastVolumeSent = -1f

    private val batteryReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            pushBatteryEvent(intent)
        }
    }

    private val volumeObserver = object : ContentObserver(mainHandler) {
        override fun onChange(selfChange: Boolean) {
            super.onChange(selfChange)
            if (suppressNextVolumeEcho) {
                suppressNextVolumeEcho = false
                return
            }
            pushVolumeEvent()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.decorView.setBackgroundColor(Color.parseColor("#d4d7dc"))
        applySystemBarAppearance(isLight = true)

        audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
            vm.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        }

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#d4d7dc"))
            overScrollMode = WebView.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                userAgentString = "$userAgentString IPodClassicShell/1.0"
            }
            addJavascriptInterface(AndroidBridge(), "IPodAndroidBridge")
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    pushVolumeEvent()
                    pushBatteryEvent(null)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    return false
                }
            }
            loadUrl(targetUrl)
        }

        setContentView(webView)

        registerReceiver(batteryReceiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        contentResolver.registerContentObserver(
            Settings.System.CONTENT_URI,
            true,
            volumeObserver
        )

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(batteryReceiver)
        } catch (_: IllegalArgumentException) {
        }
        contentResolver.unregisterContentObserver(volumeObserver)
        webView.removeJavascriptInterface("IPodAndroidBridge")
        webView.destroy()
        super.onDestroy()
    }

    private fun applySystemBarAppearance(isLight: Boolean) {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = isLight
        controller.isAppearanceLightNavigationBars = isLight
    }

    private fun pushVolumeEvent() {
        val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
        val level = (cur.toFloat() / max.toFloat()).coerceIn(0f, 1f)
        if (kotlin.math.abs(level - lastVolumeSent) < 0.01f) return
        lastVolumeSent = level
        val js = String.format("window.__IPOD_NATIVE_EVENT__?.({type:'volume',level:%.3f});", level)
        mainHandler.post { webView.evaluateJavascript(js, null) }
    }

    private fun pushBatteryEvent(intentArg: Intent?) {
        val intent = intentArg ?: registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        if (intent == null) return
        val lvl = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1)
        val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL
        val pct = if (lvl >= 0) (lvl.toFloat() / scale.toFloat()).coerceIn(0f, 1f) else 0.85f
        val js = String.format(
            "window.__IPOD_NATIVE_EVENT__?.({type:'battery',level:%.3f,charging:%s});",
            pct,
            if (charging) "true" else "false"
        )
        mainHandler.post { webView.evaluateJavascript(js, null) }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun setSystemVolume(level: Float) {
            val clamped = level.coerceIn(0f, 1f)
            val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
            val targetIdx = (clamped * max).roundToInt().coerceIn(0, max)
            lastVolumeSent = clamped
            suppressNextVolumeEcho = true
            mainHandler.post {
                audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, targetIdx, 0)
            }
        }

        @JavascriptInterface
        fun triggerHaptic(level: String, kind: String) {
            if (!vibrator.hasVibrator()) return
            val amplitude = when (level) {
                "light" -> 90
                "strong" -> 255
                else -> 180
            }
            val durationMs = when (kind) {
                "tap" -> 26L
                "confirm" -> 42L
                else -> 14L
            }
            mainHandler.post {
                if (kind == "confirm") {
                    val timings = longArrayOf(0, 22, 32, 36)
                    val amps = intArrayOf(0, amplitude, 0, amplitude)
                    vibrator.vibrate(VibrationEffect.createWaveform(timings, amps, -1))
                } else {
                    vibrator.vibrate(VibrationEffect.createOneShot(durationMs, amplitude))
                }
            }
        }

        @JavascriptInterface
        fun setThemeColor(hex: String, isLight: Boolean) {
            mainHandler.post {
                try {
                    val parsed = Color.parseColor(hex)
                    window.decorView.setBackgroundColor(parsed)
                    webView.setBackgroundColor(parsed)
                    applySystemBarAppearance(isLight)
                } catch (_: IllegalArgumentException) {
                }
            }
        }

        @JavascriptInterface
        fun requestSync() {
            pushVolumeEvent()
            pushBatteryEvent(null)
        }
    }
}
