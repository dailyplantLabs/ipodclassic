package com.dailyplantlabs.ipodclassic

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.graphics.Bitmap
import android.graphics.Color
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
import android.util.Base64
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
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
    companion object {
        private val HOME_URL: String get() = BuildConfig.DEFAULT_START_URL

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

        private fun parseAllowedHosts(): Set<String> {
            return BuildConfig.DEFAULT_ALLOWED_HOSTS
                .split(",")
                .map { it.trim().lowercase() }
                .filter { it.isNotEmpty() }
                .toSet()
        }
    }

    private val allowedHosts: Set<String> by lazy { parseAllowedHosts() }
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
    private var batteryReceiverRegistered = false
    private var volumeObserverRegistered = false
    private var mediaReceiverRegistered = false
    private val mainHandler = Handler(Looper.getMainLooper())
    private var suppressNextVolumeEcho = false
    private var lastVolumeSent = -1f
    private var currentMainUrl: String = BuildConfig.DEFAULT_START_URL

    private var lastPlaybackPlaying = false
    private var lastPlaybackTitle = ""
    private var lastPlaybackArtist = ""
    private var lastPlaybackAlbum = ""

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null

    private val mediaIoExecutor = Executors.newSingleThreadExecutor()
    private var localMediaServer: LocalMediaServer? = null

    private val mediaPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        if (!BuildConfig.FEAT_DEVICE_ALBUM) return@registerForActivityResult
        pushMediaPermissionEvent()
        if (hasMediaPermissions()) {
            pushDeviceMediaLibrary()
        }
    }

    private val cameraMicPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ ->
        val req = pendingPermissionRequest
        pendingPermissionRequest = null
        if (req == null) return@registerForActivityResult
        val grantList = mutableListOf<String>()
        for (res in req.resources) {
            when (res) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                        == PackageManager.PERMISSION_GRANTED
                    ) {
                        grantList.add(res)
                    }
                }
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                        == PackageManager.PERMISSION_GRANTED
                    ) {
                        grantList.add(res)
                    }
                }
            }
        }
        mainHandler.post {
            try {
                if (grantList.isNotEmpty()) {
                    req.grant(grantList.toTypedArray())
                } else {
                    req.deny()
                }
            } catch (_: Exception) {
            }
        }
    }

    private val locationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val origin = pendingGeoOrigin
        val cb = pendingGeoCallback
        pendingGeoOrigin = null
        pendingGeoCallback = null
        if (cb == null || origin == null) return@registerForActivityResult
        val granted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            results[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        mainHandler.post {
            try {
                cb.invoke(origin, granted, false)
            } catch (_: Exception) {
            }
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
            if (!BuildConfig.FEAT_EXTERNAL_REMOTE || activityDestroyed || !isUiInForeground()) return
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

        // Start URL is strictly locked to the value baked in by the APK Builder
        currentMainUrl = HOME_URL

        if (BuildConfig.FEAT_KEEP_SCREEN_ON) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }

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

        if (BuildConfig.FEAT_DEVICE_ALBUM) {
            localMediaServer = LocalMediaServer(applicationContext).also { it.start() }
        }

        webView = createWebView(HOME_URL)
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

        if (BuildConfig.FEAT_SYSTEM_BRIDGE) {
            registerReceiver(batteryReceiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            batteryReceiverRegistered = true
            contentResolver.registerContentObserver(
                Settings.System.CONTENT_URI,
                true,
                volumeObserver
            )
            volumeObserverRegistered = true
        }

        if (BuildConfig.FEAT_BACKGROUND_AUDIO) {
            ContextCompat.registerReceiver(
                this,
                mediaActionReceiver,
                IntentFilter(MediaPlaybackService.broadcastAction(this)),
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            mediaReceiverRegistered = true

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
        }

        if (BuildConfig.FEAT_EXTERNAL_REMOTE) {
            ContextCompat.registerReceiver(
                this,
                externalListenerChangedReceiver,
                IntentFilter(ExternalMediaListenerService.listenerChangedAction(this)),
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            externalListenerReceiverRegistered = true
            startExternalMediaMonitoring()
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
                allowFileAccess = false
                allowContentAccess = false
                @Suppress("DEPRECATION")
                allowFileAccessFromFileURLs = false
                @Suppress("DEPRECATION")
                allowUniversalAccessFromFileURLs = false
                mixedContentMode = if (BuildConfig.FEAT_DEVICE_ALBUM) {
                    WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                } else {
                    WebSettings.MIXED_CONTENT_NEVER_ALLOW
                }
                setGeolocationEnabled(BuildConfig.FEAT_GEOLOCATION)
            }
            // Persist first- and third-party cookies for embedded web sessions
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
                    if (!BuildConfig.FEAT_FILE_PICKER) {
                        filePathCallback?.onReceiveValue(null)
                        return false
                    }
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
                        webFileChooserLauncher.launch(Intent.createChooser(intent, "파일 선택"))
                        true
                    } catch (_: Exception) {
                        this@MainActivity.filePathCallback?.onReceiveValue(null)
                        this@MainActivity.filePathCallback = null
                        false
                    }
                }

                override fun onPermissionRequest(request: PermissionRequest?) {
                    if (request == null) return
                    if (!BuildConfig.FEAT_CAMERA_MIC) {
                        mainHandler.post {
                            try {
                                request.deny()
                            } catch (_: Exception) {
                            }
                        }
                        return
                    }
                    val neededPerms = mutableListOf<String>()
                    val supportedResources = mutableListOf<String>()
                    for (res in request.resources) {
                        when (res) {
                            PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                                supportedResources.add(res)
                                if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA)
                                    != PackageManager.PERMISSION_GRANTED
                                ) {
                                    neededPerms.add(Manifest.permission.CAMERA)
                                }
                            }
                            PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                                supportedResources.add(res)
                                if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO)
                                    != PackageManager.PERMISSION_GRANTED
                                ) {
                                    neededPerms.add(Manifest.permission.RECORD_AUDIO)
                                }
                            }
                        }
                    }
                    if (supportedResources.isEmpty()) {
                        mainHandler.post {
                            try {
                                request.deny()
                            } catch (_: Exception) {
                            }
                        }
                        return
                    }
                    if (neededPerms.isEmpty()) {
                        mainHandler.post {
                            try {
                                request.grant(supportedResources.toTypedArray())
                            } catch (_: Exception) {
                            }
                        }
                    } else {
                        pendingPermissionRequest?.let { old ->
                            try {
                                old.deny()
                            } catch (_: Exception) {
                            }
                        }
                        pendingPermissionRequest = request
                        mainHandler.post {
                            cameraMicPermissionLauncher.launch(neededPerms.distinct().toTypedArray())
                        }
                    }
                }

                override fun onGeolocationPermissionsShowPrompt(
                    origin: String?,
                    callback: GeolocationPermissions.Callback?
                ) {
                    if (origin == null || callback == null) return
                    if (!BuildConfig.FEAT_GEOLOCATION) {
                        callback.invoke(origin, false, false)
                        return
                    }
                    val hasFine = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.ACCESS_FINE_LOCATION
                    ) == PackageManager.PERMISSION_GRANTED
                    val hasCoarse = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                    ) == PackageManager.PERMISSION_GRANTED
                    if (hasFine || hasCoarse) {
                        callback.invoke(origin, true, false)
                    } else {
                        pendingGeoCallback?.let { old ->
                            try {
                                old.invoke(pendingGeoOrigin, false, false)
                            } catch (_: Exception) {
                            }
                        }
                        pendingGeoOrigin = origin
                        pendingGeoCallback = callback
                        locationPermissionLauncher.launch(
                            arrayOf(
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                            )
                        )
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
                    }
                    if (isBridgeAllowed(currentMainUrl)) {
                        syncAllEnabledFeatures()
                    }
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    val scheme = uri.scheme?.lowercase() ?: return false
                    if (scheme == "file" || scheme == "content" || scheme == "javascript" || scheme == "data" || scheme == "vbscript") {
                        return true
                    }
                    if (scheme == "http" || scheme == "https" || scheme == "about" || scheme == "blob") {
                        return false
                    }
                    if (!BuildConfig.FEAT_EXTERNAL_LINKS) {
                        return true
                    }
                    return try {
                        val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                            addCategory(Intent.CATEGORY_BROWSABLE)
                        }
                        startActivity(intent)
                        true
                    } catch (_: Exception) {
                        true
                    }
                }

                // Without this override, a crashed/killed WebView renderer terminates the WHOLE app process.
                override fun onRenderProcessGone(
                    view: WebView?,
                    detail: RenderProcessGoneDetail?
                ): Boolean {
                    val crashed = detail?.didCrash() ?: false
                    val safeUrl = currentMainUrl.substringBefore("?").substringBefore("#")
                    CrashLogger.write(
                        this@MainActivity,
                        "WebView renderer gone (didCrash=$crashed, priority=${detail?.rendererPriorityAtExit()}) url=$safeUrl"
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

    private fun syncAllEnabledFeatures() {
        if (BuildConfig.FEAT_SYSTEM_BRIDGE) {
            pushVolumeEvent()
            pushBatteryEvent(null)
        }
        if (BuildConfig.FEAT_EXTERNAL_REMOTE) {
            pushExternalMediaAccessEvent()
            pushExternalMediaState(force = true)
            pushExternalQueueState(force = true)
        }
        if (BuildConfig.FEAT_DEVICE_ALBUM) {
            pushMediaPermissionEvent()
            if (hasMediaPermissions()) {
                pushDeviceMediaLibrary()
            }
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
        webView = createWebView(HOME_URL)
        rootLayout.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        Toast.makeText(
            this,
            if (tooFrequent) "엔진이 반복 종료되어 다시 시작했습니다" else "엔진을 다시 시작했습니다",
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
        if (!BuildConfig.FEAT_BACKGROUND_AUDIO || activityDestroyed) return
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
        if (BuildConfig.FEAT_EXTERNAL_REMOTE) {
            startExternalMediaMonitoring()
            pushExternalMediaState(force = true)
            pushExternalQueueState(force = true)
        }
        if (BuildConfig.FEAT_DEVICE_ALBUM) {
            pushMediaPermissionEvent()
            if (hasMediaPermissions()) {
                pushDeviceMediaLibrary()
            }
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
        pendingPermissionRequest?.let { req ->
            try {
                req.deny()
            } catch (_: Exception) {
            }
        }
        pendingPermissionRequest = null
        pendingGeoCallback?.let { cb ->
            try {
                cb.invoke(pendingGeoOrigin, false, false)
            } catch (_: Exception) {
            }
        }
        pendingGeoCallback = null
        pendingGeoOrigin = null

        mainHandler.removeCallbacks(playbackApplyRunnable)
        stopExternalMediaMonitoring()
        if (BuildConfig.FEAT_BACKGROUND_AUDIO) {
            abandonAudioFocus()
            MediaPlaybackService.stop(this)
        }
        if (batteryReceiverRegistered) {
            try {
                unregisterReceiver(batteryReceiver)
            } catch (_: IllegalArgumentException) {
            }
            batteryReceiverRegistered = false
        }
        if (volumeObserverRegistered) {
            try {
                contentResolver.unregisterContentObserver(volumeObserver)
            } catch (_: Exception) {
            }
            volumeObserverRegistered = false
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
        mediaIoExecutor.shutdownNow()
        localMediaServer?.stop()
        localMediaServer = null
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
        if (!BuildConfig.FEAT_BACKGROUND_AUDIO || !isBridgeAllowed(currentMainUrl)) return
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

    private fun isBridgeAllowed(url: String?): Boolean {
        val host = extractHost(url) ?: return false
        return allowedHosts.any { it.equals(host, ignoreCase = true) }
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    private fun isStatusBarHidden(): Boolean {
        return BuildConfig.HIDE_STATUS_BAR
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
        if (!BuildConfig.FEAT_SYSTEM_BRIDGE || !isBridgeAllowed(currentMainUrl)) return
        val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
        val level = (cur.toFloat() / max.toFloat()).coerceIn(0f, 1f)
        if (kotlin.math.abs(level - lastVolumeSent) < 0.01f) return
        lastVolumeSent = level
        val js = String.format(Locale.US, "window.__IPOD_NATIVE_EVENT__?.({type:'volume',level:%.3f});", level)
        safeEvalJs(js)
    }

    private fun pushBatteryEvent(intentArg: Intent?) {
        if (!BuildConfig.FEAT_SYSTEM_BRIDGE || !isBridgeAllowed(currentMainUrl)) return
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
        if (!BuildConfig.FEAT_EXTERNAL_REMOTE) return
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
        if (!BuildConfig.FEAT_EXTERNAL_REMOTE || !ExternalMediaListenerService.isPermissionGranted(this)) return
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
        if (!BuildConfig.FEAT_EXTERNAL_REMOTE || !isBridgeAllowed(currentMainUrl)) return
        val granted = ExternalMediaListenerService.isPermissionGranted(this)
        safeEvalJs("window.__IPOD_NATIVE_EVENT__?.({type:'externalMediaAccess',granted:$granted});")
    }

    private fun pushExternalMediaState(force: Boolean) {
        if (!BuildConfig.FEAT_EXTERNAL_REMOTE || activityDestroyed || !isBridgeAllowed(currentMainUrl)) return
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
        if (!BuildConfig.FEAT_EXTERNAL_REMOTE || activityDestroyed || !isBridgeAllowed(currentMainUrl)) return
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
        fun getEnabledFeatures(): String {
            if (!isBridgeAllowed(currentMainUrl)) return "{}"
            return JSONObject()
                .put("systemBridge", BuildConfig.FEAT_SYSTEM_BRIDGE)
                .put("backgroundAudio", BuildConfig.FEAT_BACKGROUND_AUDIO)
                .put("externalRemote", BuildConfig.FEAT_EXTERNAL_REMOTE)
                .put("deviceAlbum", BuildConfig.FEAT_DEVICE_ALBUM)
                .put("filePicker", BuildConfig.FEAT_FILE_PICKER)
                .put("cameraMic", BuildConfig.FEAT_CAMERA_MIC)
                .put("geolocation", BuildConfig.FEAT_GEOLOCATION)
                .put("keepScreenOn", BuildConfig.FEAT_KEEP_SCREEN_ON)
                .put("externalLinks", BuildConfig.FEAT_EXTERNAL_LINKS)
                .put("hideStatusBar", BuildConfig.HIDE_STATUS_BAR)
                .toString()
        }

        @JavascriptInterface
        fun setSystemVolume(level: Float) {
            if (!BuildConfig.FEAT_SYSTEM_BRIDGE || !isBridgeAllowed(currentMainUrl)) return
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
            if (!BuildConfig.FEAT_SYSTEM_BRIDGE || !isBridgeAllowed(currentMainUrl)) return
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
            if (!BuildConfig.FEAT_SYSTEM_BRIDGE || !isBridgeAllowed(currentMainUrl)) return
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
            syncAllEnabledFeatures()
        }

        @JavascriptInterface
        fun externalMediaControl(action: String, seekMs: Long) {
            if (!BuildConfig.FEAT_EXTERNAL_REMOTE || !isBridgeAllowed(currentMainUrl)) return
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
            if (!BuildConfig.FEAT_EXTERNAL_REMOTE || !isBridgeAllowed(currentMainUrl)) return false
            return ExternalMediaListenerService.isPermissionGranted(this@MainActivity)
        }

        @JavascriptInterface
        fun openNotificationListenerSettings() {
            if (!BuildConfig.FEAT_EXTERNAL_REMOTE || !isBridgeAllowed(currentMainUrl)) return
            mainHandler.post { openNotificationListenerSettingsInternal() }
        }

        @JavascriptInterface
        fun launchMusicApp(pkg: String) {
            if (!BuildConfig.FEAT_EXTERNAL_REMOTE || !isBridgeAllowed(currentMainUrl)) return
            mainHandler.post { launchMusicAppInternal(pkg) }
        }

        @JavascriptInterface
        fun getInstalledMusicApps(): String {
            if (!BuildConfig.FEAT_EXTERNAL_REMOTE || !isBridgeAllowed(currentMainUrl)) return "[]"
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
            if (!BuildConfig.FEAT_EXTERNAL_REMOTE || !isBridgeAllowed(currentMainUrl)) return
            mainHandler.post {
                try {
                    activeExternalController?.transportControls?.skipToQueueItem(queueId)
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String) {
            if (!BuildConfig.FEAT_EXTERNAL_LINKS || !isBridgeAllowed(currentMainUrl)) return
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
            if (!BuildConfig.FEAT_DEVICE_ALBUM || !isBridgeAllowed(currentMainUrl)) return
            mainHandler.post { openDeviceGalleryInternal(kind) }
        }

        @JavascriptInterface
        fun hasMediaAccess(): Boolean {
            if (!BuildConfig.FEAT_DEVICE_ALBUM || !isBridgeAllowed(currentMainUrl)) return false
            return hasMediaPermissions()
        }

        @JavascriptInterface
        fun requestMediaAccess() {
            if (!BuildConfig.FEAT_DEVICE_ALBUM || !isBridgeAllowed(currentMainUrl)) return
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
            if (!BuildConfig.FEAT_DEVICE_ALBUM || !isBridgeAllowed(currentMainUrl)) return
            if (hasMediaPermissions()) {
                pushDeviceMediaLibrary()
            } else {
                pushMediaPermissionEvent()
            }
        }

        @JavascriptInterface
        fun setPlaybackState(isPlaying: Boolean, title: String, artist: String, album: String) {
            if (!BuildConfig.FEAT_BACKGROUND_AUDIO || !isBridgeAllowed(currentMainUrl)) return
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
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
            )
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO
            )
        } else {
            arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }

    private fun hasMediaPermissions(): Boolean {
        if (!BuildConfig.FEAT_DEVICE_ALBUM) return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED ||
                ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_VIDEO) == PackageManager.PERMISSION_GRANTED ||
                ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) == PackageManager.PERMISSION_GRANTED
        } else {
            requiredMediaPermissions().all { perm ->
                ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED
            }
        }
    }

    private fun pushMediaPermissionEvent() {
        if (!BuildConfig.FEAT_DEVICE_ALBUM || activityDestroyed || !isBridgeAllowed(currentMainUrl)) return
        val granted = hasMediaPermissions()
        safeEvalJs("window.__IPOD_NATIVE_EVENT__?.({type:'mediaPermission',granted:$granted});")
    }

    private fun pushDeviceMediaLibrary() {
        if (!BuildConfig.FEAT_DEVICE_ALBUM || activityDestroyed || !isBridgeAllowed(currentMainUrl)) return
        val base = localMediaServer?.baseUrl?.takeIf { it.isNotBlank() } ?: return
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
                        val thumbUrl = "$base/thumb/photo/$id"
                        val fullUrl = "$base/photo/$id"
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
                                .put("thumbUrl", "$base/thumb/video/$id")
                                .put("url", "$base/video/$id")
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
