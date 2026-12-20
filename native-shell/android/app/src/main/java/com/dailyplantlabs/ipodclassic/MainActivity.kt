package com.dailyplantlabs.ipodclassic

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.graphics.Color
import android.graphics.Typeface
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.text.InputType
import android.util.TypedValue
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

/**
 * Custom WebView that keeps Chromium media playback alive when the Activity
 * moves to the background or the screen turns off while audio is active.
 */
class BackgroundWebView(context: Context) : WebView(context) {
    @Volatile
    var keepAliveInBackground: Boolean = false

    override fun onWindowVisibilityChanged(visibility: Int) {
        if (keepAliveInBackground && visibility != View.VISIBLE) {
            super.onWindowVisibilityChanged(View.VISIBLE)
        } else {
            super.onWindowVisibilityChanged(visibility)
        }
    }
}

class MainActivity : AppCompatActivity() {
    data class SiteBookmark(val name: String, val url: String)

    companion object {
        private const val HOME_URL = "https://dailyplantlabs.github.io/ipodclassic/"
        private const val PREFS_NAME = "ipod_universal_shell"
        private const val KEY_BOOKMARKS = "bookmarks"
        private const val KEY_ALLOWED_HOSTS = "allowed_bridge_hosts"
        private const val KEY_LAST_URL = "last_url"
        private val DEFAULT_ALLOWED_HOSTS = setOf(
            "dailyplantlabs.github.io",
            "localhost",
            "127.0.0.1"
        )
    }

    private lateinit var prefs: SharedPreferences
    private lateinit var webView: BackgroundWebView
    private lateinit var audioManager: AudioManager
    private lateinit var vibrator: Vibrator
    private var audioFocusRequest: AudioFocusRequest? = null
    private var mediaReceiverRegistered = false
    private val mainHandler = Handler(Looper.getMainLooper())
    private var suppressNextVolumeEcho = false
    private var lastVolumeSent = -1f
    private var currentMainUrl: String = HOME_URL
    private var lastThreeFingerAt = 0L
    private var switcherDialog: AlertDialog? = null

    private val mediaActionReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val action = intent?.getStringExtra(MediaPlaybackService.EXTRA_MEDIA_ACTION) ?: return
            pushMediaActionEvent(action)
        }
    }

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
        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.contains(KEY_ALLOWED_HOSTS)) {
            prefs.edit().putStringSet(KEY_ALLOWED_HOSTS, DEFAULT_ALLOWED_HOSTS).apply()
        }
        val initialUrl = prefs.getString(KEY_LAST_URL, HOME_URL)?.takeIf { it.isNotBlank() } ?: HOME_URL
        currentMainUrl = initialUrl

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

        webView = BackgroundWebView(this).apply {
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
            }
            addJavascriptInterface(AndroidBridge(), "IPodAndroidBridge")
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    super.onPageStarted(view, url, favicon)
                    if (!url.isNullOrBlank()) {
                        currentMainUrl = url
                    }
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (!url.isNullOrBlank()) {
                        currentMainUrl = url
                        prefs.edit().putString(KEY_LAST_URL, url).apply()
                    }
                    if (isBridgeAllowed(currentMainUrl)) {
                        pushVolumeEvent()
                        pushBatteryEvent(null)
                    }
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    val scheme = uri.scheme?.lowercase() ?: return false
                    if (scheme == "http" || scheme == "https" || scheme == "about" || scheme == "data" || scheme == "blob") {
                        return false
                    }
                    return try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        true
                    } catch (_: Exception) {
                        true
                    }
                }
            }
            loadUrl(initialUrl)
        }

        setContentView(webView)

        registerReceiver(batteryReceiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        ContextCompat.registerReceiver(
            this,
            mediaActionReceiver,
            IntentFilter(MediaPlaybackService.BROADCAST_MEDIA_ACTION),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        mediaReceiverRegistered = true
        contentResolver.registerContentObserver(
            Settings.System.CONTENT_URI,
            true,
            volumeObserver
        )

        // Request notification permission once on Android 13+ so lock-screen controls appear
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                ActivityCompat.requestPermissions(
                    this,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    100
                )
            }
        }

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

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        if (ev.actionMasked == MotionEvent.ACTION_POINTER_DOWN && ev.pointerCount >= 3) {
            val now = System.currentTimeMillis()
            if (now - lastThreeFingerAt > 700) {
                lastThreeFingerAt = now
                mainHandler.post { showSiteSwitcherDialog() }
            }
        }
        return super.dispatchTouchEvent(ev)
    }

    override fun onResume() {
        super.onResume()
        // Ensure WebView timers/media stay active when returning from background
        webView.onResume()
        webView.resumeTimers()
    }

    override fun onDestroy() {
        switcherDialog?.dismiss()
        abandonAudioFocus()
        MediaPlaybackService.stop(this)
        try {
            unregisterReceiver(batteryReceiver)
        } catch (_: IllegalArgumentException) {
        }
        if (mediaReceiverRegistered) {
            try {
                unregisterReceiver(mediaActionReceiver)
            } catch (_: IllegalArgumentException) {
            }
            mediaReceiverRegistered = false
        }
        contentResolver.unregisterContentObserver(volumeObserver)
        webView.keepAliveInBackground = false
        webView.removeJavascriptInterface("IPodAndroidBridge")
        webView.destroy()
        super.onDestroy()
    }

    private fun requestAudioFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                audioFocusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    )
                    .setAcceptsDelayedFocusGain(true)
                    .setWillPauseWhenDucked(false)
                    .build()
            }
            audioFocusRequest?.let { audioManager.requestAudioFocus(it) }
        }
    }

    private fun abandonAudioFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
        }
    }

    private fun pushMediaActionEvent(action: String) {
        if (!isBridgeAllowed(currentMainUrl)) return
        val safe = when (action) {
            "toggle", "play", "pause", "next", "prev" -> action
            else -> return
        }
        val js = "window.__IPOD_NATIVE_EVENT__?.({type:'mediaAction',action:'$safe'});"
        mainHandler.post { webView.evaluateJavascript(js, null) }
    }

    private fun extractHost(url: String?): String? {
        if (url.isNullOrBlank()) return null
        return try {
            Uri.parse(url).host?.lowercase()?.takeIf { it.isNotBlank() }
        } catch (_: Exception) {
            null
        }
    }

    private fun getAllowedHosts(): Set<String> {
        return prefs.getStringSet(KEY_ALLOWED_HOSTS, DEFAULT_ALLOWED_HOSTS) ?: DEFAULT_ALLOWED_HOSTS
    }

    private fun isBridgeAllowed(url: String?): Boolean {
        val host = extractHost(url) ?: return false
        return getAllowedHosts().any { it.equals(host, ignoreCase = true) }
    }

    private fun setHostBridgeAllowed(host: String, allowed: Boolean) {
        val updated = getAllowedHosts().toMutableSet()
        val lower = host.lowercase()
        if (allowed) {
            updated.add(lower)
        } else {
            updated.removeAll { it.equals(lower, ignoreCase = true) }
        }
        prefs.edit().putStringSet(KEY_ALLOWED_HOSTS, updated).apply()
        if (allowed) {
            pushVolumeEvent()
            pushBatteryEvent(null)
        }
    }

    private fun normalizeUrl(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return HOME_URL
        return if (trimmed.startsWith("http://", true) || trimmed.startsWith("https://", true)) {
            trimmed
        } else {
            "https://$trimmed"
        }
    }

    private fun loadBookmarks(): MutableList<SiteBookmark> {
        val raw = prefs.getString(KEY_BOOKMARKS, null)
        val list = mutableListOf<SiteBookmark>()
        if (!raw.isNullOrBlank()) {
            try {
                val arr = JSONArray(raw)
                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    val name = obj.optString("name").trim()
                    val url = obj.optString("url").trim()
                    if (url.isNotEmpty()) {
                        list.add(SiteBookmark(name.ifEmpty { url }, url))
                    }
                }
            } catch (_: Exception) {
            }
        }
        if (list.isEmpty()) {
            list.add(SiteBookmark("iPod Classic", HOME_URL))
        }
        return list
    }

    private fun saveBookmarks(list: List<SiteBookmark>) {
        val arr = JSONArray()
        for (item in list) {
            val obj = JSONObject()
            obj.put("name", item.name)
            obj.put("url", item.url)
            arr.put(obj)
        }
        prefs.edit().putString(KEY_BOOKMARKS, arr.toString()).apply()
    }

    private fun loadSite(rawUrl: String) {
        val target = normalizeUrl(rawUrl)
        currentMainUrl = target
        prefs.edit().putString(KEY_LAST_URL, target).apply()
        webView.loadUrl(target)
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    private fun showSiteSwitcherDialog() {
        switcherDialog?.dismiss()
        val currentHost = extractHost(currentMainUrl)
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(14), dp(18), dp(10))
        }

        // URL input row
        val urlRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }
        val urlInput = EditText(this).apply {
            setText(currentMainUrl)
            hint = "https://example.com"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            isSingleLine = true
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val goBtn = Button(this).apply {
            text = "이동"
            setOnClickListener {
                loadSite(urlInput.text.toString())
                switcherDialog?.dismiss()
            }
        }
        urlRow.addView(urlInput)
        urlRow.addView(goBtn)
        container.addView(urlRow)

        // Navigation controls row
        val navRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(8), 0, dp(8))
        }
        fun navButton(label: String, enabled: Boolean = true, action: () -> Unit): Button {
            return Button(this).apply {
                text = label
                isEnabled = enabled
                textSize = 12f
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                setOnClickListener {
                    action()
                    switcherDialog?.dismiss()
                }
            }
        }
        navRow.addView(navButton("← 뒤로", webView.canGoBack()) { webView.goBack() })
        navRow.addView(navButton("→ 앞으로", webView.canGoForward()) { webView.goForward() })
        navRow.addView(navButton("↻ 새로고침") { webView.reload() })
        navRow.addView(navButton("iPod 홈") { loadSite(HOME_URL) })
        container.addView(navRow)

        // Security allowlist toggle for current domain
        if (currentHost != null) {
            val bridgeSwitch = Switch(this).apply {
                text = "네이티브 브릿지 허용 ($currentHost)"
                textSize = 13f
                isChecked = isBridgeAllowed(currentMainUrl)
                setPadding(0, dp(6), 0, dp(10))
                setOnCheckedChangeListener { _, checked ->
                    setHostBridgeAllowed(currentHost, checked)
                    Toast.makeText(
                        this@MainActivity,
                        if (checked) "$currentHost 브릿지 허용됨" else "$currentHost 브릿지 차단됨",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
            container.addView(bridgeSwitch)
        }

        // Bookmark header & add button
        val bmHeader = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(6), 0, dp(6))
        }
        val bmTitle = TextView(this).apply {
            text = "북마크 (길게 눌러 삭제)"
            typeface = Typeface.DEFAULT_BOLD
            textSize = 13f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val addBmBtn = Button(this).apply {
            text = "+ 현재 사이트 저장"
            textSize = 11f
            setOnClickListener {
                val list = loadBookmarks()
                val title = webView.title?.trim().takeUnless { it.isNullOrEmpty() }
                    ?: currentHost
                    ?: currentMainUrl
                if (list.none { it.url == currentMainUrl }) {
                    list.add(SiteBookmark(title.take(32), currentMainUrl))
                    saveBookmarks(list)
                    Toast.makeText(this@MainActivity, "북마크에 저장되었습니다", Toast.LENGTH_SHORT).show()
                    showSiteSwitcherDialog()
                } else {
                    Toast.makeText(this@MainActivity, "이미 저장된 URL입니다", Toast.LENGTH_SHORT).show()
                }
            }
        }
        bmHeader.addView(bmTitle)
        bmHeader.addView(addBmBtn)
        container.addView(bmHeader)

        val scroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(220)
            )
        }
        val bmListLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        val bookmarks = loadBookmarks()
        for (bm in bookmarks) {
            val row = Button(this).apply {
                text = "${bm.name}\n${bm.url}"
                isAllCaps = false
                textSize = 12f
                textAlignment = TextView.TEXT_ALIGNMENT_TEXT_START
                setOnClickListener {
                    loadSite(bm.url)
                    switcherDialog?.dismiss()
                }
                setOnLongClickListener {
                    val updated = loadBookmarks().filterNot { it.url == bm.url }
                    saveBookmarks(updated)
                    Toast.makeText(this@MainActivity, "북마크 삭제됨: ${bm.name}", Toast.LENGTH_SHORT).show()
                    showSiteSwitcherDialog()
                    true
                }
            }
            bmListLayout.addView(row)
        }
        scroll.addView(bmListLayout)
        container.addView(scroll)

        val hint = TextView(this).apply {
            text = "팁: 어느 사이트에서든 화면을 3손가락으로 탭하면 이 메뉴가 열립니다."
            textSize = 11f
            setTextColor(Color.GRAY)
            setPadding(0, dp(8), 0, 0)
        }
        container.addView(hint)

        switcherDialog = AlertDialog.Builder(this)
            .setTitle("Universal WebView Shell")
            .setView(container)
            .setNegativeButton("닫기", null)
            .create()
        switcherDialog?.show()
    }

    private fun applySystemBarAppearance(isLight: Boolean) {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = isLight
        controller.isAppearanceLightNavigationBars = isLight
    }

    private fun pushVolumeEvent() {
        if (!isBridgeAllowed(currentMainUrl)) return
        val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
        val level = (cur.toFloat() / max.toFloat()).coerceIn(0f, 1f)
        if (kotlin.math.abs(level - lastVolumeSent) < 0.01f) return
        lastVolumeSent = level
        val js = String.format("window.__IPOD_NATIVE_EVENT__?.({type:'volume',level:%.3f});", level)
        mainHandler.post { webView.evaluateJavascript(js, null) }
    }

    private fun pushBatteryEvent(intentArg: Intent?) {
        if (!isBridgeAllowed(currentMainUrl)) return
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
            if (!isBridgeAllowed(currentMainUrl)) return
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
            if (!isBridgeAllowed(currentMainUrl)) return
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
            if (!isBridgeAllowed(currentMainUrl)) return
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
            if (!isBridgeAllowed(currentMainUrl)) return
            pushVolumeEvent()
            pushBatteryEvent(null)
        }

        @JavascriptInterface
        fun openSiteSwitcher() {
            if (!isBridgeAllowed(currentMainUrl)) return
            mainHandler.post { showSiteSwitcherDialog() }
        }

        @JavascriptInterface
        fun setPlaybackState(isPlaying: Boolean, title: String, artist: String, album: String) {
            if (!isBridgeAllowed(currentMainUrl)) return
            mainHandler.post {
                val hasTrack = title.isNotBlank()
                webView.keepAliveInBackground = isPlaying || hasTrack
                if (isPlaying) {
                    requestAudioFocus()
                    MediaPlaybackService.update(
                        this@MainActivity,
                        isPlaying = true,
                        title = title,
                        artist = artist,
                        album = album
                    )
                } else if (hasTrack) {
                    MediaPlaybackService.update(
                        this@MainActivity,
                        isPlaying = false,
                        title = title,
                        artist = artist,
                        album = album
                    )
                } else {
                    abandonAudioFocus()
                    MediaPlaybackService.stop(this@MainActivity)
                }
            }
        }
    }
}
