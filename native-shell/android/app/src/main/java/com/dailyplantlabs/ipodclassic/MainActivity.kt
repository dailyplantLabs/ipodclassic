package com.dailyplantlabs.ipodclassic

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSession
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.MediaStore
import android.provider.Settings
import android.text.InputType
import android.util.Base64
import android.util.Size
import android.util.TypedValue
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.util.Locale
import java.util.concurrent.Executors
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
        private val HOME_URL: String get() = BuildConfig.DEFAULT_START_URL
        private const val PREFS_NAME = "ipod_universal_shell"
        private const val KEY_BOOKMARKS = "bookmarks"
        private const val KEY_ALLOWED_HOSTS = "allowed_bridge_hosts"
        private const val KEY_LAST_URL = "last_url"
        private const val KEY_HIDE_STATUS_BAR = "hide_status_bar"
        private const val EXTRA_SHORTCUT_URL = "shortcut_url"

        private val NOTIF_PRESETS = listOf(
            "custom" to "기본/커스텀",
            "music" to "음표",
            "play" to "재생 버튼",
            "headphones" to "헤드폰",
            "radio" to "라디오",
            "star" to "별"
        )

        private val KNOWN_MUSIC_APPS = listOf(
            "YouTube Music" to "com.google.android.apps.youtube.music",
            "Spotify" to "com.spotify.music",
            "멜론" to "com.iloen.melon",
            "지니" to "com.ktmusic.geniemusic",
            "FLO" to "skplanet.musicmate",
            "VIBE" to "com.naver.vibe",
            "벅스" to "com.neowiz.android.bugs",
            "Apple Music" to "com.apple.android.music",
            "SoundCloud" to "com.soundcloud.android"
        )

        private fun defaultAllowedHosts(): Set<String> {
            return BuildConfig.DEFAULT_ALLOWED_HOSTS
                .split(",")
                .map { it.trim().lowercase() }
                .filter { it.isNotEmpty() }
                .toSet()
        }
    }

    private lateinit var prefs: SharedPreferences
    private lateinit var rootLayout: FrameLayout
    private lateinit var webView: BackgroundWebView
    @Volatile
    private var activityDestroyed = false
    private var appliedPlaybackKey = ""
    private val playbackApplyRunnable = Runnable { applyPlaybackState() }
    private var lastRendererRecoveryAt = 0L
    private lateinit var audioManager: AudioManager
    private lateinit var vibrator: Vibrator
    private var audioFocusRequest: AudioFocusRequest? = null
    private var mediaReceiverRegistered = false
    private val mainHandler = Handler(Looper.getMainLooper())
    private var suppressNextVolumeEcho = false
    private var lastVolumeSent = -1f
    private var currentMainUrl: String = BuildConfig.DEFAULT_START_URL
    private var lastThreeFingerAt = 0L
    private var switcherDialog: AlertDialog? = null

    private var lastPlaybackPlaying = false
    private var lastPlaybackTitle = ""
    private var lastPlaybackArtist = ""
    private var lastPlaybackAlbum = ""

    private var pendingShortcutName: String = ""
    private var pendingShortcutUrl: String = ""
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private val mediaIoExecutor = Executors.newSingleThreadExecutor()

    private val mediaPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        pushMediaPermissionEvent()
        if (hasMediaPermissions()) {
            pushDeviceMediaLibrary()
        }
    }

    private val webFileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = filePathCallback
        filePathCallback = null
        if (cb == null) return@registerForActivityResult
        if (result.resultCode != RESULT_OK || result.data == null) {
            cb.onReceiveValue(null)
            return@registerForActivityResult
        }
        val data = result.data!!
        val uris = mutableListOf<Uri>()
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i).uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }
        cb.onReceiveValue(if (uris.isNotEmpty()) uris.toTypedArray() else null)
    }

    private var mediaSessionManager: MediaSessionManager? = null
    private var sessionsListenerRegistered = false
    private var externalListenerReceiverRegistered = false
    private var activeExternalController: MediaController? = null
    private var lastArtCacheKey = ""
    private var lastArtBase64 = ""
    private var lastExternalPayload = ""
    private var lastExternalQueuePayload = ""

    private val externalProgressRunnable = object : Runnable {
        override fun run() {
            if (activityDestroyed || !isUiInForeground()) return
            val ctrl = activeExternalController
            val state = ctrl?.playbackState?.state
            if (ctrl != null && (state == PlaybackState.STATE_PLAYING || state == PlaybackState.STATE_BUFFERING)) {
                pushExternalMediaState(force = false)
                mainHandler.postDelayed(this, 1000L)
            }
        }
    }

    private val externalControllerCallback = object : MediaController.Callback() {
        override fun onMetadataChanged(metadata: MediaMetadata?) {
            pushExternalMediaState(force = true)
        }

        override fun onPlaybackStateChanged(state: PlaybackState?) {
            pushExternalMediaState(force = true)
            pushExternalQueueState(force = false)
        }

        override fun onQueueChanged(queue: MutableList<MediaSession.QueueItem>?) {
            pushExternalQueueState(force = true)
        }

        override fun onQueueTitleChanged(title: CharSequence?) {
            pushExternalQueueState(force = true)
        }

        override fun onSessionDestroyed() {
            refreshExternalSessions()
        }
    }

    private val activeSessionsListener =
        MediaSessionManager.OnActiveSessionsChangedListener { controllers ->
            handleActiveSessionsChanged(controllers)
        }

    private val externalListenerChangedReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            startExternalMediaMonitoring()
        }
    }

    private val pickNotifImageLauncher = registerForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        try {
            val scaled = decodeScaledBitmap(uri, 256)
            if (scaled != null) {
                val outFile = File(filesDir, MediaPlaybackService.NOTIF_LARGE_FILE)
                FileOutputStream(outFile).use { fos ->
                    scaled.compress(Bitmap.CompressFormat.PNG, 95, fos)
                }
                scaled.recycle()
                refreshActiveNotification()
                Toast.makeText(this, "알림창 이미지가 변경되었습니다", Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(this, "이미지를 불러올 수 없습니다", Toast.LENGTH_SHORT).show()
            }
        } catch (_: Exception) {
            Toast.makeText(this, "이미지 저장에 실패했습니다", Toast.LENGTH_SHORT).show()
        }
    }

    private val pickShortcutImageLauncher = registerForActivityResult(
        ActivityResultContracts.GetContent()
    ) { uri: Uri? ->
        val name = pendingShortcutName.ifBlank { BuildConfig.DEFAULT_APP_NAME }
        val url = pendingShortcutUrl.ifBlank { currentMainUrl }
        val iconBmp = if (uri != null) decodeScaledBitmap(uri, 256) else null
        pinCustomShortcut(name, url, iconBmp)
    }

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
        CrashLogger.install(this)
        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.contains(KEY_ALLOWED_HOSTS)) {
            prefs.edit().putStringSet(KEY_ALLOWED_HOSTS, defaultAllowedHosts()).apply()
        }

        val shortcutUrl = intent?.getStringExtra(EXTRA_SHORTCUT_URL)?.takeIf { it.isNotBlank() }
        val initialUrl = shortcutUrl
            ?: prefs.getString(KEY_LAST_URL, HOME_URL)?.takeIf { it.isNotBlank() }
            ?: HOME_URL
        currentMainUrl = initialUrl

        WindowCompat.setDecorFitsSystemWindows(window, !isStatusBarHidden())
        window.decorView.setBackgroundColor(Color.parseColor("#d4d7dc"))
        applyImmersiveMode()
        applySystemBarAppearance(isLight = true)

        audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
            vm.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        }

        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#d4d7dc"))
        }
        webView = createWebView(initialUrl)
        rootLayout.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootLayout)
        applyImmersiveMode()

        // Show what went wrong last time instead of silently closing again
        CrashLogger.consume(this)?.let { log ->
            mainHandler.postDelayed({ showCrashReportDialog(log) }, 600)
        }

        registerReceiver(batteryReceiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        ContextCompat.registerReceiver(
            this,
            mediaActionReceiver,
            IntentFilter(MediaPlaybackService.broadcastAction(this)),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        mediaReceiverRegistered = true
        ContextCompat.registerReceiver(
            this,
            externalListenerChangedReceiver,
            IntentFilter(ExternalMediaListenerService.listenerChangedAction(this)),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        externalListenerReceiverRegistered = true
        contentResolver.registerContentObserver(
            Settings.System.CONTENT_URI,
            true,
            volumeObserver
        )
        startExternalMediaMonitoring()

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

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(startUrl: String): BackgroundWebView {
        return BackgroundWebView(this).apply {
            setBackgroundColor(Color.parseColor("#d4d7dc"))
            overScrollMode = WebView.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                @Suppress("DEPRECATION")
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            }
            // Persist first- and third-party cookies so YouTube Premium session cookies work inside IFrame embeds
            val cookieManager = CookieManager.getInstance()
            cookieManager.setAcceptCookie(true)
            cookieManager.setAcceptThirdPartyCookies(this, true)
            addJavascriptInterface(AndroidBridge(), "IPodAndroidBridge")
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = filePathCallback
                    val accept = fileChooserParams?.acceptTypes
                        ?.firstOrNull { it.isNotBlank() }
                        ?.trim()
                        ?: "*/*"
                    val mimeType = when {
                        accept.startsWith("image/") -> "image/*"
                        accept.startsWith("video/") -> "video/*"
                        else -> "*/*"
                    }
                    val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = mimeType
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                    return try {
                        webFileChooserLauncher.launch(Intent.createChooser(intent, "앨범에서 선택"))
                        true
                    } catch (_: Exception) {
                        this@MainActivity.filePathCallback?.onReceiveValue(null)
                        this@MainActivity.filePathCallback = null
                        false
                    }
                }
            }
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                    super.onPageStarted(view, url, favicon)
                    if (!url.isNullOrBlank()) {
                        currentMainUrl = url
                    }
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    try {
                        CookieManager.getInstance().flush()
                    } catch (_: Exception) {
                    }
                    if (!url.isNullOrBlank()) {
                        currentMainUrl = url
                        prefs.edit().putString(KEY_LAST_URL, url).apply()
                    }
                    if (isBridgeAllowed(currentMainUrl)) {
                        pushVolumeEvent()
                        pushBatteryEvent(null)
                        pushExternalMediaAccessEvent()
                        pushExternalMediaState(force = true)
                        pushExternalQueueState(force = true)
                        pushMediaPermissionEvent()
                        if (hasMediaPermissions()) {
                            pushDeviceMediaLibrary()
                        }
                    }
                }

                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?
                ): WebResourceResponse? {
                    val uri = request?.url ?: return null
                    val path = uri.path ?: return null
                    if (path.startsWith("/__ipod_media__/")) {
                        return handleLocalMediaRequest(path, request.requestHeaders)
                    }
                    return null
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

                // Without this override, a crashed/killed WebView renderer (e.g. media decoder
                // crash or low-memory kill while streaming) terminates the WHOLE app process.
                override fun onRenderProcessGone(
                    view: WebView?,
                    detail: RenderProcessGoneDetail?
                ): Boolean {
                    val crashed = detail?.didCrash() ?: false
                    CrashLogger.write(
                        this@MainActivity,
                        "WebView renderer gone (didCrash=$crashed, priority=${detail?.rendererPriorityAtExit()}) url=$currentMainUrl"
                    )
                    if (view === webView) {
                        mainHandler.post { recoverFromRendererCrash() }
                    }
                    return true
                }
            }
            loadUrl(startUrl)
        }
    }

    private fun recoverFromRendererCrash() {
        if (activityDestroyed) return
        val now = System.currentTimeMillis()
        val tooFrequent = now - lastRendererRecoveryAt < 5_000
        lastRendererRecoveryAt = now
        val old = webView
        try {
            rootLayout.removeView(old)
        } catch (_: Exception) {
        }
        try {
            old.keepAliveInBackground = false
            old.removeJavascriptInterface("IPodAndroidBridge")
            old.destroy()
        } catch (_: Exception) {
        }
        appliedPlaybackKey = ""
        webView = createWebView(currentMainUrl)
        rootLayout.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        Toast.makeText(
            this,
            if (tooFrequent) "재생 엔진이 반복 종료되어 다시 시작했습니다" else "재생 엔진을 다시 시작했습니다",
            Toast.LENGTH_SHORT
        ).show()
    }

    private fun showCrashReportDialog(log: String) {
        if (activityDestroyed || isFinishing) return
        val tv = TextView(this).apply {
            text = log.take(6000)
            textSize = 11f
            setTextIsSelectable(true)
            setPadding(dp(18), dp(10), dp(18), dp(10))
        }
        val scroll = ScrollView(this).apply { addView(tv) }
        AlertDialog.Builder(this)
            .setTitle("이전 실행에서 앱이 비정상 종료되었습니다")
            .setView(scroll)
            .setPositiveButton("로그 복사") { _, _ ->
                try {
                    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                    cm.setPrimaryClip(android.content.ClipData.newPlainText("crash", log))
                    Toast.makeText(this, "오류 로그가 복사되었습니다", Toast.LENGTH_SHORT).show()
                } catch (_: Exception) {
                }
            }
            .setNegativeButton("닫기", null)
            .show()
    }

    private fun safeEvalJs(js: String) {
        if (activityDestroyed) return
        mainHandler.post {
            if (activityDestroyed) return@post
            try {
                webView.evaluateJavascript(js, null)
            } catch (_: Exception) {
            }
        }
    }

    private fun isUiInForeground(): Boolean {
        return lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
    }

    private fun applyPlaybackState() {
        if (activityDestroyed) return
        val hasTrack = lastPlaybackTitle.isNotBlank()
        webView.keepAliveInBackground = lastPlaybackPlaying || hasTrack
        val key = "$lastPlaybackPlaying|$lastPlaybackTitle|$lastPlaybackArtist|$lastPlaybackAlbum"
        if (key == appliedPlaybackKey && MediaPlaybackService.isRunning == hasTrack) return
        appliedPlaybackKey = key
        try {
            if (hasTrack) {
                if (lastPlaybackPlaying) requestAudioFocus()
                MediaPlaybackService.update(
                    this,
                    appInForeground = isUiInForeground(),
                    isPlaying = lastPlaybackPlaying,
                    title = lastPlaybackTitle,
                    artist = lastPlaybackArtist,
                    album = lastPlaybackAlbum
                )
            } else {
                abandonAudioFocus()
                MediaPlaybackService.stop(this)
            }
        } catch (e: Exception) {
            CrashLogger.write(this, "applyPlaybackState failed: ${android.util.Log.getStackTraceString(e)}")
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val shortcutUrl = intent.getStringExtra(EXTRA_SHORTCUT_URL)?.takeIf { it.isNotBlank() }
        if (shortcutUrl != null) {
            loadSite(shortcutUrl)
        }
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

    override fun onPause() {
        mainHandler.removeCallbacks(externalProgressRunnable)
        try {
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
        }
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        applyImmersiveMode()
        webView.onResume()
        webView.resumeTimers()
        startExternalMediaMonitoring()
        pushExternalMediaState(force = true)
        pushExternalQueueState(force = true)
        pushMediaPermissionEvent()
        if (hasMediaPermissions()) {
            pushDeviceMediaLibrary()
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applyImmersiveMode()
        }
    }

    override fun onDestroy() {
        activityDestroyed = true
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        mainHandler.removeCallbacks(playbackApplyRunnable)
        stopExternalMediaMonitoring()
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
        if (externalListenerReceiverRegistered) {
            try {
                unregisterReceiver(externalListenerChangedReceiver)
            } catch (_: IllegalArgumentException) {
            }
            externalListenerReceiverRegistered = false
        }
        contentResolver.unregisterContentObserver(volumeObserver)
        mediaIoExecutor.shutdownNow()
        webView.keepAliveInBackground = false
        webView.removeJavascriptInterface("IPodAndroidBridge")
        webView.destroy()
        super.onDestroy()
    }

    private fun decodeScaledBitmap(uri: Uri, targetSize: Int): Bitmap? {
        val raw = contentResolver.openInputStream(uri)?.use { stream ->
            BitmapFactory.decodeStream(stream)
        } ?: return null
        val size = minOf(raw.width, raw.height).coerceAtLeast(1)
        val left = (raw.width - size) / 2
        val top = (raw.height - size) / 2
        val square = Bitmap.createBitmap(raw, left, top, size, size)
        val scaled = Bitmap.createScaledBitmap(square, targetSize, targetSize, true)
        if (square != raw && square != scaled) square.recycle()
        if (raw != scaled) raw.recycle()
        return scaled
    }

    private fun pinCustomShortcut(name: String, url: String, customBmp: Bitmap?) {
        if (!ShortcutManagerCompat.isRequestPinShortcutSupported(this)) {
            Toast.makeText(this, "이 런처는 홈 화면 바로가기 추가를 지원하지 않습니다", Toast.LENGTH_SHORT).show()
            return
        }
        val launchIntent = Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            putExtra(EXTRA_SHORTCUT_URL, url)
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val icon = if (customBmp != null) {
            IconCompat.createWithBitmap(customBmp)
        } else {
            IconCompat.createWithResource(this, R.mipmap.ic_launcher)
        }
        val shortcutId = "shortcut_${url.hashCode()}_${System.currentTimeMillis()}"
        val info = ShortcutInfoCompat.Builder(this, shortcutId)
            .setShortLabel(name.take(24))
            .setLongLabel(name.take(48))
            .setIcon(icon)
            .setIntent(launchIntent)
            .build()
        ShortcutManagerCompat.requestPinShortcut(this, info, null)
        Toast.makeText(this, "홈 화면 추가 요청을 보냈습니다: $name", Toast.LENGTH_SHORT).show()
    }

    private fun refreshActiveNotification() {
        if (lastPlaybackTitle.isNotBlank()) {
            appliedPlaybackKey = ""
            applyPlaybackState()
        }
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
            try {
                audioFocusRequest?.let { audioManager.requestAudioFocus(it) }
            } catch (_: Exception) {
            }
        }
    }

    private fun abandonAudioFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
            } catch (_: Exception) {
            }
        }
    }

    private fun pushMediaActionEvent(action: String) {
        if (!isBridgeAllowed(currentMainUrl)) return
        val safe = when (action) {
            "toggle", "play", "pause", "next", "prev" -> action
            else -> return
        }
        val js = "window.__IPOD_NATIVE_EVENT__?.({type:'mediaAction',action:'$safe'});"
        safeEvalJs(js)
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
        return prefs.getStringSet(KEY_ALLOWED_HOSTS, defaultAllowedHosts()) ?: defaultAllowedHosts()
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
            pushExternalMediaAccessEvent()
            pushExternalMediaState(force = true)
            pushExternalQueueState(force = true)
            pushMediaPermissionEvent()
            if (hasMediaPermissions()) {
                pushDeviceMediaLibrary()
            }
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
            list.add(SiteBookmark(BuildConfig.DEFAULT_APP_NAME, HOME_URL))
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

    private fun showAddShortcutDialog() {
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(12), dp(20), dp(4))
        }
        val nameInput = EditText(this).apply {
            hint = "아이콘 이름"
            setText(webView.title?.trim()?.take(24)?.ifEmpty { BuildConfig.DEFAULT_APP_NAME } ?: BuildConfig.DEFAULT_APP_NAME)
            isSingleLine = true
        }
        val urlInput = EditText(this).apply {
            hint = "https://..."
            setText(currentMainUrl)
            isSingleLine = true
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        }
        layout.addView(TextView(this).apply { text = "홈 화면 이름"; textSize = 12f })
        layout.addView(nameInput)
        layout.addView(TextView(this).apply { text = "열릴 URL"; textSize = 12f; setPadding(0, dp(8), 0, 0) })
        layout.addView(urlInput)

        AlertDialog.Builder(this)
            .setTitle("홈 화면 커스텀 아이콘 추가")
            .setView(layout)
            .setPositiveButton("갤러리 아이콘 선택") { _, _ ->
                pendingShortcutName = nameInput.text.toString().trim().ifEmpty { BuildConfig.DEFAULT_APP_NAME }
                pendingShortcutUrl = normalizeUrl(urlInput.text.toString())
                pickShortcutImageLauncher.launch("image/*")
            }
            .setNeutralButton("기본 아이콘으로 추가") { _, _ ->
                val name = nameInput.text.toString().trim().ifEmpty { BuildConfig.DEFAULT_APP_NAME }
                val url = normalizeUrl(urlInput.text.toString())
                pinCustomShortcut(name, url, null)
            }
            .setNegativeButton("취소", null)
            .show()
    }

    private fun showSiteSwitcherDialog() {
        switcherDialog?.dismiss()
        val currentHost = extractHost(currentMainUrl)
        val rootScroll = ScrollView(this)
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(14), dp(18), dp(10))
        }
        rootScroll.addView(container)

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
                textSize = 11f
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
        navRow.addView(navButton("홈") { loadSite(HOME_URL) })
        container.addView(navRow)

        // Security allowlist toggle for current domain
        if (currentHost != null) {
            val bridgeSwitch = Switch(this).apply {
                text = "네이티브 브릿지 허용 ($currentHost)"
                textSize = 13f
                isChecked = isBridgeAllowed(currentMainUrl)
                setPadding(0, dp(4), 0, dp(8))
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

        // App & Notification Customization section
        container.addView(TextView(this).apply {
            text = "앱 · 알림창 꾸미기"
            typeface = Typeface.DEFAULT_BOLD
            textSize = 13f
            setPadding(0, dp(10), 0, dp(4))
        })

        val statusBarSwitch = Switch(this).apply {
            text = "상단 상태바 숨기기 (전체화면)"
            textSize = 13f
            isChecked = isStatusBarHidden()
            setPadding(0, dp(2), 0, dp(6))
            setOnCheckedChangeListener { _, checked ->
                prefs.edit().putBoolean(KEY_HIDE_STATUS_BAR, checked).apply()
                applyImmersiveMode()
                Toast.makeText(
                    this@MainActivity,
                    if (checked) "상단 상태바를 숨겼습니다" else "상단 상태바를 표시합니다",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
        container.addView(statusBarSwitch)

        val notifNameRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        val currentNotifName = prefs.getString(MediaPlaybackService.KEY_NOTIF_NAME, null)
            ?.takeIf { it.isNotBlank() } ?: BuildConfig.DEFAULT_APP_NAME
        val notifNameInput = EditText(this).apply {
            hint = "알림창 표시 이름"
            setText(currentNotifName)
            isSingleLine = true
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val saveNotifNameBtn = Button(this).apply {
            text = "적용"
            textSize = 12f
            setOnClickListener {
                val entered = notifNameInput.text.toString().trim()
                prefs.edit().putString(
                    MediaPlaybackService.KEY_NOTIF_NAME,
                    entered.ifEmpty { BuildConfig.DEFAULT_APP_NAME }
                ).apply()
                refreshActiveNotification()
                Toast.makeText(this@MainActivity, "알림창 이름이 적용되었습니다", Toast.LENGTH_SHORT).show()
            }
        }
        notifNameRow.addView(notifNameInput)
        notifNameRow.addView(saveNotifNameBtn)
        container.addView(notifNameRow)

        val currentPreset = prefs.getString(MediaPlaybackService.KEY_NOTIF_ICON_PRESET, "custom")
        val presetLabel = NOTIF_PRESETS.firstOrNull { it.first == currentPreset }?.second ?: "기본/커스텀"
        val presetBtn = Button(this).apply {
            text = "알림 작은 아이콘 변경 (현재: $presetLabel)"
            textSize = 12f
            isAllCaps = false
            setOnClickListener {
                val idx = NOTIF_PRESETS.indexOfFirst { it.first == prefs.getString(MediaPlaybackService.KEY_NOTIF_ICON_PRESET, "custom") }
                val next = NOTIF_PRESETS[(idx + 1) % NOTIF_PRESETS.size]
                prefs.edit().putString(MediaPlaybackService.KEY_NOTIF_ICON_PRESET, next.first).apply()
                text = "알림 작은 아이콘 변경 (현재: ${next.second})"
                refreshActiveNotification()
                Toast.makeText(this@MainActivity, "알림 아이콘: ${next.second}", Toast.LENGTH_SHORT).show()
            }
        }
        container.addView(presetBtn)

        val notifImgRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        val pickNotifBtn = Button(this).apply {
            text = "알림 큰 아이콘 (갤러리)"
            textSize = 11f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            setOnClickListener { pickNotifImageLauncher.launch("image/*") }
        }
        val resetNotifBtn = Button(this).apply {
            text = "이미지 초기화"
            textSize = 11f
            setOnClickListener {
                File(filesDir, MediaPlaybackService.NOTIF_LARGE_FILE).delete()
                refreshActiveNotification()
                Toast.makeText(this@MainActivity, "기본 알림 이미지로 복원됨", Toast.LENGTH_SHORT).show()
            }
        }
        notifImgRow.addView(pickNotifBtn)
        notifImgRow.addView(resetNotifBtn)
        container.addView(notifImgRow)

        val addShortcutBtn = Button(this).apply {
            text = "+ 홈 화면에 커스텀 앱 아이콘 추가"
            textSize = 12f
            setOnClickListener {
                switcherDialog?.dismiss()
                showAddShortcutDialog()
            }
        }
        container.addView(addShortcutBtn)

        // External Music App Hybrid Remote-Control section
        val extGranted = ExternalMediaListenerService.isPermissionGranted(this)
        container.addView(TextView(this).apply {
            text = "외부 음악 앱 연동 (리모컨 모드)"
            typeface = Typeface.DEFAULT_BOLD
            textSize = 13f
            setPadding(0, dp(10), 0, dp(2))
        })
        container.addView(TextView(this).apply {
            text = if (extGranted) "알림 접근 권한: 허용됨 ✅ (백그라운드 음악 앱 자동 연동)" else "알림 접근 권한: 권한 필요 (YouTube Music, Spotify, 멜론 등 제어)"
            textSize = 11f
            setTextColor(if (extGranted) Color.parseColor("#047857") else Color.parseColor("#b45309"))
            setPadding(0, 0, 0, dp(4))
        })
        val extPermBtn = Button(this).apply {
            text = if (extGranted) "알림 접근 권한 다시 보기" else "알림 접근 권한 설정"
            textSize = 12f
            setOnClickListener {
                switcherDialog?.dismiss()
                openNotificationListenerSettingsInternal()
            }
        }
        container.addView(extPermBtn)

        val quickApps = KNOWN_MUSIC_APPS
            .filter { (_, pkg) -> packageManager.getLaunchIntentForPackage(pkg) != null }
        if (quickApps.isNotEmpty()) {
            quickApps.chunked(3).forEach { chunk ->
                val quickAppRow = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                }
                for ((label, pkg) in chunk) {
                    quickAppRow.addView(Button(this).apply {
                        text = label
                        textSize = 11f
                        isAllCaps = false
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        setOnClickListener {
                            switcherDialog?.dismiss()
                            launchMusicAppInternal(pkg)
                        }
                    })
                }
                container.addView(quickAppRow)
            }
        }

        // Bookmark header & add button
        val bmHeader = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, dp(4))
        }
        val bmTitle = TextView(this).apply {
            text = "북마크 (길게 눌러 삭제)"
            typeface = Typeface.DEFAULT_BOLD
            textSize = 13f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val addBmBtn = Button(this).apply {
            text = "+ 현재 저장"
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
            container.addView(row)
        }

        val hint = TextView(this).apply {
            text = "패키지 ID: $packageName\n팁: 어느 사이트에서든 3손가락 탭으로 이 메뉴를 열 수 있습니다."
            textSize = 11f
            setTextColor(Color.GRAY)
            setPadding(0, dp(8), 0, 0)
        }
        container.addView(hint)

        switcherDialog = AlertDialog.Builder(this)
            .setTitle("${BuildConfig.DEFAULT_APP_NAME} · Shell")
            .setView(rootScroll)
            .setNegativeButton("닫기", null)
            .create()
        switcherDialog?.show()
    }

    private fun isStatusBarHidden(): Boolean {
        return prefs.getBoolean(KEY_HIDE_STATUS_BAR, BuildConfig.HIDE_STATUS_BAR)
    }

    private fun applyImmersiveMode() {
        val hide = isStatusBarHidden()
        WindowCompat.setDecorFitsSystemWindows(window, !hide)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = if (hide) {
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                } else {
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
                }
            }
        }
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        if (hide) {
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.statusBars())
        } else {
            controller.show(WindowInsetsCompat.Type.statusBars())
        }
    }

    private fun applySystemBarAppearance(isLight: Boolean) {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = isLight
        controller.isAppearanceLightNavigationBars = isLight
        applyImmersiveMode()
    }

    private fun pushVolumeEvent() {
        if (!isBridgeAllowed(currentMainUrl)) return
        val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
        val level = (cur.toFloat() / max.toFloat()).coerceIn(0f, 1f)
        if (kotlin.math.abs(level - lastVolumeSent) < 0.01f) return
        lastVolumeSent = level
        val js = String.format(Locale.US, "window.__IPOD_NATIVE_EVENT__?.({type:'volume',level:%.3f});", level)
        safeEvalJs(js)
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
            Locale.US,
            "window.__IPOD_NATIVE_EVENT__?.({type:'battery',level:%.3f,charging:%s});",
            pct,
            if (charging) "true" else "false"
        )
        safeEvalJs(js)
    }

    private fun startExternalMediaMonitoring() {
        val granted = ExternalMediaListenerService.isPermissionGranted(this)
        pushExternalMediaAccessEvent()
        if (!granted) {
            stopExternalMediaMonitoring()
            return
        }
        try {
            val msm = mediaSessionManager
                ?: (getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager).also {
                    mediaSessionManager = it
                }
            val component = ComponentName(this, ExternalMediaListenerService::class.java)
            if (!sessionsListenerRegistered) {
                msm.addOnActiveSessionsChangedListener(activeSessionsListener, component, mainHandler)
                sessionsListenerRegistered = true
            }
            handleActiveSessionsChanged(msm.getActiveSessions(component))
        } catch (_: SecurityException) {
            sessionsListenerRegistered = false
        } catch (_: Exception) {
        }
    }

    private fun refreshExternalSessions() {
        if (!ExternalMediaListenerService.isPermissionGranted(this)) return
        try {
            val msm = mediaSessionManager ?: return
            val component = ComponentName(this, ExternalMediaListenerService::class.java)
            handleActiveSessionsChanged(msm.getActiveSessions(component))
        } catch (_: SecurityException) {
        } catch (_: Exception) {
        }
    }

    private fun stopExternalMediaMonitoring() {
        mainHandler.removeCallbacks(externalProgressRunnable)
        try {
            activeExternalController?.unregisterCallback(externalControllerCallback)
        } catch (_: Exception) {
        }
        activeExternalController = null
        if (sessionsListenerRegistered) {
            try {
                mediaSessionManager?.removeOnActiveSessionsChangedListener(activeSessionsListener)
            } catch (_: Exception) {
            }
            sessionsListenerRegistered = false
        }
        lastExternalPayload = ""
        lastExternalQueuePayload = ""
    }

    private fun handleActiveSessionsChanged(controllers: List<MediaController>?) {
        val external = controllers.orEmpty().filter { it.packageName != packageName }
        val picked = external.firstOrNull { ctrl ->
            val st = ctrl.playbackState?.state
            st == PlaybackState.STATE_PLAYING || st == PlaybackState.STATE_BUFFERING
        } ?: external.firstOrNull { ctrl ->
            !ctrl.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE).isNullOrBlank()
        }

        if (picked?.sessionToken != activeExternalController?.sessionToken) {
            try {
                activeExternalController?.unregisterCallback(externalControllerCallback)
            } catch (_: Exception) {
            }
            activeExternalController = picked
            if (picked != null) {
                try {
                    picked.registerCallback(externalControllerCallback, mainHandler)
                } catch (_: Exception) {
                }
            }
        }
        pushExternalMediaState(force = true)
        pushExternalQueueState(force = true)
    }

    private fun encodeAlbumArt(meta: MediaMetadata?, cacheKey: String): String {
        if (meta == null) return ""
        if (cacheKey == lastArtCacheKey && lastArtBase64.isNotEmpty()) {
            return lastArtBase64
        }
        val bmp = try {
            meta.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
                ?: meta.getBitmap(MediaMetadata.METADATA_KEY_ART)
                ?: meta.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)
        } catch (_: Exception) {
            null
        } ?: return ""
        return try {
            val size = minOf(bmp.width, bmp.height).coerceAtLeast(1)
            val left = (bmp.width - size) / 2
            val top = (bmp.height - size) / 2
            val square = Bitmap.createBitmap(bmp, left, top, size, size)
            val scaled = Bitmap.createScaledBitmap(square, 160, 160, true)
            val baos = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 75, baos)
            if (square != bmp && square != scaled) square.recycle()
            if (scaled != bmp) scaled.recycle()
            val b64 = "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
            lastArtCacheKey = cacheKey
            lastArtBase64 = b64
            b64
        } catch (_: Exception) {
            ""
        }
    }

    private fun resolveAppLabel(pkg: String): String {
        return try {
            val info = packageManager.getApplicationInfo(pkg, 0)
            packageManager.getApplicationLabel(info).toString()
        } catch (_: Exception) {
            pkg
        }
    }

    private fun pushExternalMediaAccessEvent() {
        if (!isBridgeAllowed(currentMainUrl)) return
        val granted = ExternalMediaListenerService.isPermissionGranted(this)
        safeEvalJs("window.__IPOD_NATIVE_EVENT__?.({type:'externalMediaAccess',granted:$granted});")
    }

    private fun pushExternalMediaState(force: Boolean) {
        if (activityDestroyed || !isBridgeAllowed(currentMainUrl)) return
        val ctrl = activeExternalController
        mainHandler.removeCallbacks(externalProgressRunnable)

        val payloadObj = JSONObject()
        payloadObj.put("type", "externalMedia")

        if (ctrl == null) {
            payloadObj.put("active", false)
            payloadObj.put("playing", false)
            payloadObj.put("title", "")
            payloadObj.put("artist", "")
            payloadObj.put("album", "")
            payloadObj.put("artwork", "")
            payloadObj.put("position", 0.0)
            payloadObj.put("duration", 0.0)
            payloadObj.put("sourceApp", "")
            payloadObj.put("packageName", "")
        } else {
            val meta = ctrl.metadata
            val pb = ctrl.playbackState
            val title = meta?.getString(MediaMetadata.METADATA_KEY_TITLE)
                ?: meta?.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE)
                ?: ""
            val artist = meta?.getString(MediaMetadata.METADATA_KEY_ARTIST)
                ?: meta?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)
                ?: meta?.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE)
                ?: ""
            val album = meta?.getString(MediaMetadata.METADATA_KEY_ALBUM) ?: ""
            val durationMs = meta?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0L
            val state = pb?.state ?: PlaybackState.STATE_NONE
            val isPlaying = state == PlaybackState.STATE_PLAYING || state == PlaybackState.STATE_BUFFERING
            var posMs = pb?.position ?: 0L
            if (state == PlaybackState.STATE_PLAYING && pb != null && pb.lastPositionUpdateTime > 0L) {
                val delta = (SystemClock.elapsedRealtime() - pb.lastPositionUpdateTime).coerceAtLeast(0L)
                posMs += (delta * pb.playbackSpeed).toLong()
            }
            if (durationMs > 0L) {
                posMs = posMs.coerceIn(0L, durationMs)
            } else {
                posMs = posMs.coerceAtLeast(0L)
            }
            val pkg = ctrl.packageName ?: ""
            val active = title.isNotBlank() && state != PlaybackState.STATE_NONE && state != PlaybackState.STATE_STOPPED
            val artKey = "$pkg|$title|$artist|$album"
            val artwork = if (active) encodeAlbumArt(meta, artKey) else ""

            payloadObj.put("active", active)
            payloadObj.put("playing", isPlaying)
            payloadObj.put("title", title)
            payloadObj.put("artist", artist)
            payloadObj.put("album", album)
            payloadObj.put("artwork", artwork)
            payloadObj.put("position", posMs / 1000.0)
            payloadObj.put("duration", (durationMs.coerceAtLeast(0L)) / 1000.0)
            payloadObj.put("sourceApp", if (pkg.isNotEmpty()) resolveAppLabel(pkg) else "")
            payloadObj.put("packageName", pkg)

            if (active && isPlaying && isUiInForeground()) {
                mainHandler.postDelayed(externalProgressRunnable, 1000L)
            }
        }

        val json = payloadObj.toString()
        if (!force && json == lastExternalPayload) return
        lastExternalPayload = json
        safeEvalJs("window.__IPOD_NATIVE_EVENT__?.($json);")
    }

    private fun pushExternalQueueState(force: Boolean) {
        if (activityDestroyed || !isBridgeAllowed(currentMainUrl)) return
        val ctrl = activeExternalController
        val obj = JSONObject()
        obj.put("type", "externalQueue")
        val itemsArr = JSONArray()
        if (ctrl == null) {
            obj.put("title", "")
            obj.put("activeQueueId", -1L)
        } else {
            obj.put("title", ctrl.queueTitle?.toString() ?: "")
            obj.put("activeQueueId", ctrl.playbackState?.activeQueueItemId ?: -1L)
            val queueList = try {
                ctrl.queue
            } catch (_: Exception) {
                null
            }
            if (!queueList.isNullOrEmpty()) {
                for (qItem in queueList.take(60)) {
                    val desc = qItem.description
                    val t = desc?.title?.toString()?.trim().orEmpty()
                    if (t.isEmpty()) continue
                    val entry = JSONObject()
                    entry.put("id", qItem.queueId)
                    entry.put("title", t)
                    entry.put("artist", desc?.subtitle?.toString()?.trim().orEmpty())
                    itemsArr.put(entry)
                }
            }
        }
        obj.put("items", itemsArr)
        val json = obj.toString()
        if (!force && json == lastExternalQueuePayload) return
        lastExternalQueuePayload = json
        safeEvalJs("window.__IPOD_NATIVE_EVENT__?.($json);")
    }

    private fun openNotificationListenerSettingsInternal() {
        try {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        } catch (_: Exception) {
            Toast.makeText(this, "설정 화면을 열 수 없습니다", Toast.LENGTH_SHORT).show()
        }
    }

    private fun launchMusicAppInternal(pkg: String) {
        val label = KNOWN_MUSIC_APPS.firstOrNull { it.second == pkg }?.first ?: pkg
        try {
            val intent = packageManager.getLaunchIntentForPackage(pkg)
            if (intent != null) {
                startActivity(intent)
            } else {
                Toast.makeText(this, "$label 앱이 설치되어 있지 않습니다", Toast.LENGTH_SHORT).show()
            }
        } catch (_: Exception) {
            Toast.makeText(this, "$label 앱을 실행할 수 없습니다", Toast.LENGTH_SHORT).show()
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun setSystemVolume(level: Float) {
            if (!isBridgeAllowed(currentMainUrl)) return
            val clamped = level.coerceIn(0f, 1f)
            val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
            val targetIdx = (clamped * max).roundToInt().coerceIn(0, max)
            lastVolumeSent = clamped
            mainHandler.post {
                try {
                    val currentIdx = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
                    if (currentIdx != targetIdx) {
                        suppressNextVolumeEcho = true
                        audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, targetIdx, 0)
                    }
                } catch (_: Exception) {
                    // e.g. SecurityException under Do Not Disturb on some devices
                }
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
                try {
                    if (kind == "confirm") {
                        val timings = longArrayOf(0, 22, 32, 36)
                        val amps = intArrayOf(0, amplitude, 0, amplitude)
                        vibrator.vibrate(VibrationEffect.createWaveform(timings, amps, -1))
                    } else {
                        vibrator.vibrate(VibrationEffect.createOneShot(durationMs, amplitude))
                    }
                } catch (_: Exception) {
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
            pushExternalMediaAccessEvent()
            pushExternalMediaState(force = true)
            pushExternalQueueState(force = true)
            pushMediaPermissionEvent()
            if (hasMediaPermissions()) {
                pushDeviceMediaLibrary()
            }
        }

        @JavascriptInterface
        fun externalMediaControl(action: String, seekMs: Long) {
            if (!isBridgeAllowed(currentMainUrl)) return
            mainHandler.post {
                val ctrl = activeExternalController ?: return@post
                val controls = ctrl.transportControls ?: return@post
                try {
                    when (action) {
                        "play" -> controls.play()
                        "pause" -> controls.pause()
                        "toggle" -> {
                            if (ctrl.playbackState?.state == PlaybackState.STATE_PLAYING) {
                                controls.pause()
                            } else {
                                controls.play()
                            }
                        }
                        "next" -> controls.skipToNext()
                        "prev" -> controls.skipToPrevious()
                        "seek" -> controls.seekTo(seekMs.coerceAtLeast(0L))
                    }
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun hasNotificationListenerAccess(): Boolean {
            if (!isBridgeAllowed(currentMainUrl)) return false
            return ExternalMediaListenerService.isPermissionGranted(this@MainActivity)
        }

        @JavascriptInterface
        fun openNotificationListenerSettings() {
            if (!isBridgeAllowed(currentMainUrl)) return
            mainHandler.post { openNotificationListenerSettingsInternal() }
        }

        @JavascriptInterface
        fun launchMusicApp(pkg: String) {
            if (!isBridgeAllowed(currentMainUrl)) return
            mainHandler.post { launchMusicAppInternal(pkg) }
        }

        @JavascriptInterface
        fun getInstalledMusicApps(): String {
            if (!isBridgeAllowed(currentMainUrl)) return "[]"
            val arr = JSONArray()
            for ((_, pkg) in KNOWN_MUSIC_APPS) {
                try {
                    if (packageManager.getLaunchIntentForPackage(pkg) != null) {
                        arr.put(pkg)
                    }
                } catch (_: Exception) {
                }
            }
            return arr.toString()
        }

        @JavascriptInterface
        fun skipToQueueItem(queueId: Long) {
            if (!isBridgeAllowed(currentMainUrl)) return
            mainHandler.post {
                try {
                    activeExternalController?.transportControls?.skipToQueueItem(queueId)
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String) {
            if (!isBridgeAllowed(currentMainUrl)) return
            val trimmed = url.trim()
            if (!trimmed.startsWith("http://", ignoreCase = true) &&
                !trimmed.startsWith("https://", ignoreCase = true)
            ) {
                return
            }
            mainHandler.post {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(trimmed)))
                } catch (_: Exception) {
                    Toast.makeText(this@MainActivity, "링크를 열 수 없습니다", Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun openDeviceGallery(kind: String) {
            if (!isBridgeAllowed(currentMainUrl)) return
            mainHandler.post { openDeviceGalleryInternal(kind) }
        }

        @JavascriptInterface
        fun hasMediaAccess(): Boolean {
            if (!isBridgeAllowed(currentMainUrl)) return false
            return hasMediaPermissions()
        }

        @JavascriptInterface
        fun requestMediaAccess() {
            if (!isBridgeAllowed(currentMainUrl)) return
            mainHandler.post {
                if (hasMediaPermissions()) {
                    pushMediaPermissionEvent()
                    pushDeviceMediaLibrary()
                } else {
                    mediaPermissionLauncher.launch(requiredMediaPermissions())
                }
            }
        }

        @JavascriptInterface
        fun refreshDeviceMedia() {
            if (!isBridgeAllowed(currentMainUrl)) return
            if (hasMediaPermissions()) {
                pushDeviceMediaLibrary()
            } else {
                pushMediaPermissionEvent()
            }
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
                if (activityDestroyed) return@post
                lastPlaybackPlaying = isPlaying
                lastPlaybackTitle = title
                lastPlaybackArtist = artist
                lastPlaybackAlbum = album
                webView.keepAliveInBackground = isPlaying || title.isNotBlank()
                // Coalesce rapid play/pause/track-change bursts into one service update
                mainHandler.removeCallbacks(playbackApplyRunnable)
                mainHandler.postDelayed(playbackApplyRunnable, 180)
            }
        }
    }

    private fun requiredMediaPermissions(): Array<String> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO
            )
        } else {
            arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }

    private fun hasMediaPermissions(): Boolean {
        return requiredMediaPermissions().all { perm ->
            ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED
        }
    }

    private fun pushMediaPermissionEvent() {
        if (activityDestroyed || !isBridgeAllowed(currentMainUrl)) return
        val granted = hasMediaPermissions()
        safeEvalJs("window.__IPOD_NATIVE_EVENT__?.({type:'mediaPermission',granted:$granted});")
    }

    private fun currentOriginBase(): String {
        return try {
            val u = Uri.parse(currentMainUrl)
            val scheme = u.scheme ?: "https"
            val authority = u.authority ?: "dailyplantlabs.github.io"
            "$scheme://$authority"
        } catch (_: Exception) {
            "https://dailyplantlabs.github.io"
        }
    }

    private fun pushDeviceMediaLibrary() {
        if (activityDestroyed || !isBridgeAllowed(currentMainUrl)) return
        val base = currentOriginBase()
        mediaIoExecutor.execute {
            if (activityDestroyed) return@execute
            if (!hasMediaPermissions()) {
                safeEvalJs("window.__IPOD_NATIVE_EVENT__?.({type:'deviceMedia',granted:false,photoAlbums:[],photos:[],videos:[]});")
                return@execute
            }

            val photosArr = JSONArray()
            val albumCounts = linkedMapOf<String, Pair<Int, String>>()
            val imgProjection = arrayOf(
                MediaStore.Images.Media._ID,
                MediaStore.Images.Media.DISPLAY_NAME,
                MediaStore.Images.Media.BUCKET_DISPLAY_NAME
            )
            try {
                contentResolver.query(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    imgProjection,
                    null,
                    null,
                    "${MediaStore.Images.Media.DATE_ADDED} DESC"
                )?.use { cursor ->
                    val idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
                    val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
                    val bucketCol = cursor.getColumnIndex(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)
                    var count = 0
                    while (cursor.moveToNext() && count < 300) {
                        val id = cursor.getLong(idCol)
                        val name = cursor.getString(nameCol)?.substringBeforeLast(".") ?: "Photo $id"
                        val album = (if (bucketCol >= 0) cursor.getString(bucketCol) else null)
                            ?.takeIf { it.isNotBlank() } ?: "Camera"
                        val thumbUrl = "$base/__ipod_media__/thumb/photo/$id"
                        val fullUrl = "$base/__ipod_media__/photo/$id"
                        photosArr.put(
                            JSONObject()
                                .put("id", id.toString())
                                .put("name", name)
                                .put("album", album)
                                .put("thumbUrl", thumbUrl)
                                .put("url", fullUrl)
                        )
                        val prev = albumCounts[album]
                        albumCounts[album] = if (prev == null) {
                            1 to thumbUrl
                        } else {
                            (prev.first + 1) to prev.second
                        }
                        count++
                    }
                }
            } catch (_: Exception) {
            }

            val albumsArr = JSONArray()
            for ((albumName, pair) in albumCounts) {
                albumsArr.put(
                    JSONObject()
                        .put("name", albumName)
                        .put("count", pair.first)
                        .put("coverUrl", pair.second)
                )
            }

            val videosArr = JSONArray()
            val vidProjection = arrayOf(
                MediaStore.Video.Media._ID,
                MediaStore.Video.Media.DISPLAY_NAME,
                MediaStore.Video.Media.BUCKET_DISPLAY_NAME,
                MediaStore.Video.Media.DURATION
            )
            try {
                contentResolver.query(
                    MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                    vidProjection,
                    null,
                    null,
                    "${MediaStore.Video.Media.DATE_ADDED} DESC"
                )?.use { cursor ->
                    val idCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media._ID)
                    val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DISPLAY_NAME)
                    val bucketCol = cursor.getColumnIndex(MediaStore.Video.Media.BUCKET_DISPLAY_NAME)
                    val durCol = cursor.getColumnIndex(MediaStore.Video.Media.DURATION)
                    var count = 0
                    while (cursor.moveToNext() && count < 150) {
                        val id = cursor.getLong(idCol)
                        val name = cursor.getString(nameCol)?.substringBeforeLast(".") ?: "Video $id"
                        val album = (if (bucketCol >= 0) cursor.getString(bucketCol) else null)
                            ?.takeIf { it.isNotBlank() } ?: "Videos"
                        val durMs = if (durCol >= 0) cursor.getLong(durCol) else 0L
                        videosArr.put(
                            JSONObject()
                                .put("id", id.toString())
                                .put("name", name)
                                .put("album", album)
                                .put("duration", (durMs.coerceAtLeast(0L)) / 1000.0)
                                .put("thumbUrl", "$base/__ipod_media__/thumb/video/$id")
                                .put("url", "$base/__ipod_media__/video/$id")
                        )
                        count++
                    }
                }
            } catch (_: Exception) {
            }

            val payload = JSONObject()
                .put("type", "deviceMedia")
                .put("granted", true)
                .put("photoAlbums", albumsArr)
                .put("photos", photosArr)
                .put("videos", videosArr)
                .toString()
            safeEvalJs("window.__IPOD_NATIVE_EVENT__?.($payload);")
        }
    }

    private fun handleLocalMediaRequest(
        path: String,
        headers: Map<String, String>?
    ): WebResourceResponse? {
        if (!hasMediaPermissions()) return null
        val parts = path.removePrefix("/__ipod_media__/").split("/")
        return try {
            when {
                parts.size == 3 && parts[0] == "thumb" && (parts[1] == "photo" || parts[1] == "video") -> {
                    val id = parts[2].toLongOrNull() ?: return null
                    val isVideo = parts[1] == "video"
                    val uri = ContentUris.withAppendedId(
                        if (isVideo) MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                        else MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                        id
                    )
                    val bmp = loadMediaThumbnail(uri, id, isVideo) ?: return null
                    val baos = ByteArrayOutputStream()
                    bmp.compress(Bitmap.CompressFormat.JPEG, 80, baos)
                    bmp.recycle()
                    val respHeaders = mapOf(
                        "Cache-Control" to "private, max-age=3600",
                        "Access-Control-Allow-Origin" to "*"
                    )
                    WebResourceResponse(
                        "image/jpeg",
                        null,
                        200,
                        "OK",
                        respHeaders,
                        ByteArrayInputStream(baos.toByteArray())
                    )
                }
                parts.size == 2 && parts[0] == "photo" -> {
                    val id = parts[1].toLongOrNull() ?: return null
                    val uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
                    val bytes = decodeBoundedPhotoJpeg(uri, 1600) ?: return null
                    val respHeaders = mapOf(
                        "Cache-Control" to "private, max-age=3600",
                        "Access-Control-Allow-Origin" to "*"
                    )
                    WebResourceResponse(
                        "image/jpeg",
                        null,
                        200,
                        "OK",
                        respHeaders,
                        ByteArrayInputStream(bytes)
                    )
                }
                parts.size == 2 && parts[0] == "video" -> {
                    val id = parts[1].toLongOrNull() ?: return null
                    val uri = ContentUris.withAppendedId(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, id)
                    val afd = contentResolver.openAssetFileDescriptor(uri, "r") ?: return null
                    val totalLen = afd.length
                    val mime = contentResolver.getType(uri)?.takeIf { it.startsWith("video/") } ?: "video/mp4"
                    val rangeHeader = headers?.entries?.firstOrNull {
                        it.key.equals("range", ignoreCase = true)
                    }?.value

                    if (totalLen > 0 && !rangeHeader.isNullOrBlank() && rangeHeader.startsWith("bytes=")) {
                        val rangeSpec = rangeHeader.removePrefix("bytes=").substringBefore(",")
                        val startStr = rangeSpec.substringBefore("-").trim()
                        val endStr = rangeSpec.substringAfter("-", "").trim()
                        val start = startStr.toLongOrNull()?.coerceIn(0L, totalLen - 1) ?: 0L
                        val end = endStr.toLongOrNull()?.coerceIn(start, totalLen - 1) ?: (totalLen - 1)
                        val chunkLen = end - start + 1
                        val rawStream = afd.createInputStream()
                        var toSkip = start
                        while (toSkip > 0) {
                            val skipped = rawStream.skip(toSkip)
                            if (skipped <= 0) break
                            toSkip -= skipped
                        }
                        val bounded = object : InputStream() {
                            var remaining = chunkLen
                            override fun read(): Int {
                                if (remaining <= 0) return -1
                                val b = rawStream.read()
                                if (b >= 0) remaining--
                                return b
                            }
                            override fun read(b: ByteArray, off: Int, len: Int): Int {
                                if (remaining <= 0) return -1
                                val toRead = minOf(len.toLong(), remaining).toInt()
                                val n = rawStream.read(b, off, toRead)
                                if (n > 0) remaining -= n
                                return n
                            }
                            override fun close() {
                                try {
                                    rawStream.close()
                                } finally {
                                    afd.close()
                                }
                            }
                        }
                        val respHeaders = mapOf(
                            "Content-Range" to "bytes $start-$end/$totalLen",
                            "Accept-Ranges" to "bytes",
                            "Content-Length" to chunkLen.toString(),
                            "Access-Control-Allow-Origin" to "*"
                        )
                        WebResourceResponse(mime, null, 206, "Partial Content", respHeaders, bounded)
                    } else {
                        val rawStream = afd.createInputStream()
                        val wrapped = object : InputStream() {
                            override fun read(): Int = rawStream.read()
                            override fun read(b: ByteArray, off: Int, len: Int): Int = rawStream.read(b, off, len)
                            override fun close() {
                                try {
                                    rawStream.close()
                                } finally {
                                    afd.close()
                                }
                            }
                        }
                        val respHeaders = mutableMapOf(
                            "Accept-Ranges" to "bytes",
                            "Access-Control-Allow-Origin" to "*"
                        )
                        if (totalLen > 0) respHeaders["Content-Length"] = totalLen.toString()
                        WebResourceResponse(mime, null, 200, "OK", respHeaders, wrapped)
                    }
                }
                else -> null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun loadMediaThumbnail(uri: Uri, id: Long, isVideo: Boolean): Bitmap? {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                contentResolver.loadThumbnail(uri, Size(160, 160), null)
            } else {
                @Suppress("DEPRECATION")
                if (isVideo) {
                    MediaStore.Video.Thumbnails.getThumbnail(
                        contentResolver, id, MediaStore.Video.Thumbnails.MINI_KIND, null
                    )
                } else {
                    MediaStore.Images.Thumbnails.getThumbnail(
                        contentResolver, id, MediaStore.Images.Thumbnails.MINI_KIND, null
                    )
                }
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun decodeBoundedPhotoJpeg(uri: Uri, maxDim: Int): ByteArray? {
        val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, boundsOpts) }
        val w = boundsOpts.outWidth
        val h = boundsOpts.outHeight
        if (w <= 0 || h <= 0) return null
        var sample = 1
        while ((w / sample) > maxDim * 2 || (h / sample) > maxDim * 2) {
            sample *= 2
        }
        val opts = BitmapFactory.Options().apply { inSampleSize = sample }
        val bmp = contentResolver.openInputStream(uri)?.use {
            BitmapFactory.decodeStream(it, null, opts)
        } ?: return null
        val largest = maxOf(bmp.width, bmp.height)
        val outBmp = if (largest > maxDim) {
            val scale = maxDim.toFloat() / largest.toFloat()
            Bitmap.createScaledBitmap(
                bmp,
                (bmp.width * scale).toInt().coerceAtLeast(1),
                (bmp.height * scale).toInt().coerceAtLeast(1),
                true
            )
        } else {
            bmp
        }
        val baos = ByteArrayOutputStream()
        outBmp.compress(Bitmap.CompressFormat.JPEG, 88, baos)
        if (outBmp != bmp) outBmp.recycle()
        bmp.recycle()
        return baos.toByteArray()
    }

    private fun openDeviceGalleryInternal(kind: String) {
        val targetUri = if (kind == "video") {
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        } else {
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        }
        try {
            startActivity(Intent(Intent.ACTION_VIEW, targetUri))
        } catch (_: Exception) {
            try {
                startActivity(
                    Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_GALLERY)
                )
            } catch (_: Exception) {
                Toast.makeText(this, "갤러리 앱을 열 수 없습니다", Toast.LENGTH_SHORT).show()
            }
        }
    }
}
