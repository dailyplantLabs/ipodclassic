plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun propString(name: String, default: String): String {
    val raw = project.findProperty(name)?.toString()?.trim()
    return if (raw.isNullOrEmpty()) default else raw
}

fun propBool(name: String, default: Boolean): Boolean {
    val raw = project.findProperty(name)?.toString()?.trim()
    return if (raw.isNullOrEmpty()) default else raw.equals("true", ignoreCase = true)
}

fun escapeBuildConfigString(value: String): String {
    val escaped = value
        .replace("\\", "\\\\")
        .replace("\"", "\\\"")
        .replace("\n", "")
        .replace("\r", "")
    return "\"$escaped\""
}

val customAppId = propString("customAppId", "com.dailyplantlabs.ipodclassic")
val customAppName = propString("customAppName", "Classic Player")
val customStartUrl = propString("customStartUrl", "https://dailyplantlabs.github.io/ipodclassic/")
val customAllowedHosts = propString(
    "customAllowedHosts",
    "dailyplantlabs.github.io,localhost,127.0.0.1"
)
val customHideStatusBar = propBool("customHideStatusBar", true)

// Modular native feature flags baked at build time
val customFeatSystemBridge = propBool("customFeatSystemBridge", true)
val customFeatBgAudio = propBool("customFeatBgAudio", true)
val customFeatExternalRemote = propBool("customFeatExternalRemote", true)
val customFeatDeviceAlbum = propBool("customFeatDeviceAlbum", true)
val customFeatFilePicker = propBool("customFeatFilePicker", true)
val customFeatCameraMic = propBool("customFeatCameraMic", false)
val customFeatGeolocation = propBool("customFeatGeolocation", false)
val customFeatKeepScreenOn = propBool("customFeatKeepScreenOn", false)
val customFeatExternalLinks = propBool("customFeatExternalLinks", true)

android {
    namespace = "com.dailyplantlabs.ipodclassic"
    compileSdk = 35

    buildFeatures {
        buildConfig = true
    }

    defaultConfig {
        applicationId = customAppId
        minSdk = 26
        targetSdk = 35
        versionCode = 4
        versionName = "1.2.1"

        manifestPlaceholders["appName"] = customAppName
        buildConfigField("String", "DEFAULT_APP_NAME", escapeBuildConfigString(customAppName))
        buildConfigField("String", "DEFAULT_START_URL", escapeBuildConfigString(customStartUrl))
        buildConfigField("String", "DEFAULT_ALLOWED_HOSTS", escapeBuildConfigString(customAllowedHosts))
        buildConfigField("boolean", "HIDE_STATUS_BAR", customHideStatusBar.toString())

        buildConfigField("boolean", "FEAT_SYSTEM_BRIDGE", customFeatSystemBridge.toString())
        buildConfigField("boolean", "FEAT_BACKGROUND_AUDIO", customFeatBgAudio.toString())
        buildConfigField("boolean", "FEAT_EXTERNAL_REMOTE", customFeatExternalRemote.toString())
        buildConfigField("boolean", "FEAT_DEVICE_ALBUM", customFeatDeviceAlbum.toString())
        buildConfigField("boolean", "FEAT_FILE_PICKER", customFeatFilePicker.toString())
        buildConfigField("boolean", "FEAT_CAMERA_MIC", customFeatCameraMic.toString())
        buildConfigField("boolean", "FEAT_GEOLOCATION", customFeatGeolocation.toString())
        buildConfigField("boolean", "FEAT_KEEP_SCREEN_ON", customFeatKeepScreenOn.toString())
        buildConfigField("boolean", "FEAT_EXTERNAL_LINKS", customFeatExternalLinks.toString())
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
}
