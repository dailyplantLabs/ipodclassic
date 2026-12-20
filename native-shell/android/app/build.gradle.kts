plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun propString(name: String, default: String): String {
    val raw = project.findProperty(name)?.toString()?.trim()
    return if (raw.isNullOrEmpty()) default else raw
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
val customAppName = propString("customAppName", "iPod Classic")
val customStartUrl = propString("customStartUrl", "https://dailyplantlabs.github.io/ipodclassic/")
val customAllowedHosts = propString(
    "customAllowedHosts",
    "dailyplantlabs.github.io,localhost,127.0.0.1"
)
val customHideStatusBar = propString("customHideStatusBar", "true")
    .equals("true", ignoreCase = true)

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
        versionCode = 2
        versionName = "1.1.0"

        manifestPlaceholders["appName"] = customAppName
        buildConfigField("String", "DEFAULT_APP_NAME", escapeBuildConfigString(customAppName))
        buildConfigField("String", "DEFAULT_START_URL", escapeBuildConfigString(customStartUrl))
        buildConfigField("String", "DEFAULT_ALLOWED_HOSTS", escapeBuildConfigString(customAllowedHosts))
        buildConfigField("boolean", "HIDE_STATUS_BAR", customHideStatusBar.toString())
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
