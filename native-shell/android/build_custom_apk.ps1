param(
    [switch]$Silent,
    [string]$AppName = "Classic Player",
    [string]$AppId = "com.dailyplantlabs.ipodclassic",
    [string]$StartUrl = "https://dailyplantlabs.github.io/ipodclassic/",
    [string]$IconPath = "",
    [string]$NotifIconPath = "",
    [string]$OutputDir = "",
    [bool]$AllowBridgeForStartUrl = $true,
    [bool]$HideStatusBar = $true,
    [bool]$FeatSystemBridge = $true,
    [bool]$FeatBgAudio = $true,
    [bool]$FeatExternalRemote = $true,
    [bool]$FeatDeviceAlbum = $true,
    [bool]$FeatFilePicker = $true,
    [bool]$FeatCameraMic = $false,
    [bool]$FeatGeolocation = $false,
    [bool]$FeatKeepScreenOn = $false,
    [bool]$FeatExternalLinks = $true
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ResDir = Join-Path $ScriptDir "app\src\main\res"
$DesktopDir = [Environment]::GetFolderPath('Desktop')
if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    $OutputDir = $DesktopDir
}

function Find-GradleBat {
    $distsDir = Join-Path $env:USERPROFILE ".gradle\wrapper\dists"
    if (Test-Path $distsDir) {
        $match = Get-ChildItem -Path $distsDir -Recurse -Filter "gradle.bat" -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -match 'gradle-8\.9' } |
            Select-Object -First 1
        if ($match) { return $match.FullName }
        $any = Get-ChildItem -Path $distsDir -Recurse -Filter "gradle.bat" -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($any) { return $any.FullName }
    }
    $cmd = Get-Command gradle -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return $null
}

function Find-JavaHome {
    $studioJbr = "C:\Program Files\Android\Android Studio\jbr"
    if (Test-Path (Join-Path $studioJbr "bin\java.exe")) { return $studioJbr }
    if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) { return $env:JAVA_HOME }
    return $null
}

function Find-AndroidSdk {
    $defaultSdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
    if (Test-Path $defaultSdk) { return $defaultSdk }
    if ($env:ANDROID_HOME -and (Test-Path $env:ANDROID_HOME)) { return $env:ANDROID_HOME }
    if ($env:ANDROID_SDK_ROOT -and (Test-Path $env:ANDROID_SDK_ROOT)) { return $env:ANDROID_SDK_ROOT }
    return $null
}

function Save-SquareIcon([string]$sourcePath, [string]$destPath, [int]$size, [bool]$roundMask) {
    $src = [System.Drawing.Image]::FromFile($sourcePath)
    try {
        $crop = [Math]::Min($src.Width, $src.Height)
        $sx = [int](($src.Width - $crop) / 2)
        $sy = [int](($src.Height - $crop) / 2)
        $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.Clear([System.Drawing.Color]::Transparent)
        if ($roundMask) {
            $path = New-Object System.Drawing.Drawing2D.GraphicsPath
            $path.AddEllipse(0, 0, $size, $size)
            $g.SetClip($path)
        }
        $destRect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
        $g.DrawImage($src, $destRect, $sx, $sy, $crop, $crop, [System.Drawing.GraphicsUnit]::Pixel)
        $g.Dispose()
        $bmp.Save($destPath, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
    } finally {
        $src.Dispose()
    }
}

function Save-WhiteNotificationIcon([string]$sourcePath, [string]$destPath, [int]$size) {
    $src = [System.Drawing.Image]::FromFile($sourcePath)
    try {
        $crop = [Math]::Min($src.Width, $src.Height)
        $sx = [int](($src.Width - $crop) / 2)
        $sy = [int](($src.Height - $crop) / 2)
        $tmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $g = [System.Drawing.Graphics]::FromImage($tmp)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.Clear([System.Drawing.Color]::Transparent)
        $destRect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
        $g.DrawImage($src, $destRect, $sx, $sy, $crop, $crop, [System.Drawing.GraphicsUnit]::Pixel)
        $g.Dispose()

        $hasTransparency = $false
        for ($y = 0; $y -lt $size; $y += 2) {
            for ($x = 0; $x -lt $size; $x += 2) {
                if ($tmp.GetPixel($x, $y).A -lt 200) {
                    $hasTransparency = $true
                    break
                }
            }
            if ($hasTransparency) { break }
        }

        $out = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $margin = [int]($size * 0.08)
        $radius = [int]($size * 0.22)

        for ($y = 0; $y -lt $size; $y++) {
            for ($x = 0; $x -lt $size; $x++) {
                $px = $tmp.GetPixel($x, $y)
                if ($hasTransparency) {
                    if ($px.A -gt 12) {
                        $out.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($px.A, 255, 255, 255))
                    } else {
                        $out.SetPixel($x, $y, [System.Drawing.Color]::Transparent)
                    }
                } else {
                    # Rounded white silhouette with subtle luminance cutoff so opaque JPGs never look like ugly blocks
                    $dx = 0; $dy = 0
                    if ($x -lt ($margin + $radius)) { $dx = ($margin + $radius) - $x }
                    elseif ($x -gt ($size - $margin - $radius - 1)) { $dx = $x - ($size - $margin - $radius - 1) }
                    if ($y -lt ($margin + $radius)) { $dy = ($margin + $radius) - $y }
                    elseif ($y -gt ($size - $margin - $radius - 1)) { $dy = $y - ($size - $margin - $radius - 1) }
                    $insideRounded = ($x -ge $margin) -and ($x -le ($size - $margin - 1)) -and
                                     ($y -ge $margin) -and ($y -le ($size - $margin - 1)) -and
                                     (($dx * $dx + $dy * $dy) -le ($radius * $radius))
                    if ($insideRounded) {
                        $luma = [int](0.299 * $px.R + 0.587 * $px.G + 0.114 * $px.B)
                        $alpha = [Math]::Max(90, [Math]::Min(255, 255 - [int]($luma * 0.45)))
                        $out.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($alpha, 255, 255, 255))
                    } else {
                        $out.SetPixel($x, $y, [System.Drawing.Color]::Transparent)
                    }
                }
            }
        }
        $out.Save($destPath, [System.Drawing.Imaging.ImageFormat]::Png)
        $out.Dispose()
        $tmp.Dispose()
    } finally {
        $src.Dispose()
    }
}

function Invoke-CustomBuild {
    param(
        [string]$bName,
        [string]$bId,
        [string]$bUrl,
        [string]$bIcon,
        [string]$bNotifIcon,
        [string]$bOutDir,
        [bool]$bAllowBridge,
        [bool]$bHideStatusBar,
        [hashtable]$bFeatures,
        [scriptblock]$Log
    )

    $bName = $bName.Trim()
    $bId = $bId.Trim()
    $bUrl = $bUrl.Trim()
    if ([string]::IsNullOrWhiteSpace($bName)) { throw "App name is required." }
    if ($bId -notmatch '^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$') {
        throw "Invalid package ID format. Example: com.dailyplantlabs.myapp2"
    }
    if (-not ($bUrl.StartsWith("http://") -or $bUrl.StartsWith("https://"))) {
        $bUrl = "https://$bUrl"
    }

    $javaHome = Find-JavaHome
    $sdkDir = Find-AndroidSdk
    $gradleBat = Find-GradleBat
    if (-not $javaHome) { throw "Java/Android Studio JBR not found." }
    if (-not $sdkDir) { throw "Android SDK not found at %LOCALAPPDATA%\Android\Sdk." }
    if (-not $gradleBat) { throw "Gradle 8.9 not found in cache or PATH." }

    $hosts = New-Object System.Collections.Generic.HashSet[string]([StringComparer]::OrdinalIgnoreCase)
    [void]$hosts.Add("dailyplantlabs.github.io")
    [void]$hosts.Add("localhost")
    [void]$hosts.Add("127.0.0.1")
    if ($bAllowBridge) {
        try {
            $u = [Uri]$bUrl
            if ($u.Host) { [void]$hosts.Add($u.Host.ToLower()) }
        } catch {}
    }
    $allowedHostsCsv = ($hosts | Sort-Object) -join ","

    $launcherPath = Join-Path $ResDir "mipmap-xxxhdpi\ic_launcher.png"
    $roundPath = Join-Path $ResDir "mipmap-xxxhdpi\ic_launcher_round.png"
    $notifSmallPath = Join-Path $ResDir "drawable-xxxhdpi\ic_notif_custom.png"
    $notifLargePath = Join-Path $ResDir "drawable-xxxhdpi\ic_notif_large.png"

    $backupDir = Join-Path $env:TEMP ("ipod_apk_backup_" + [Guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

    $managedFiles = @(
        @{ Orig = $launcherPath; Bak = (Join-Path $backupDir "ic_launcher.png") },
        @{ Orig = $roundPath; Bak = (Join-Path $backupDir "ic_launcher_round.png") },
        @{ Orig = $notifSmallPath; Bak = (Join-Path $backupDir "ic_notif_custom.png") },
        @{ Orig = $notifLargePath; Bak = (Join-Path $backupDir "ic_notif_large.png") }
    )

    try {
        foreach ($mf in $managedFiles) {
            if (Test-Path $mf.Orig) { Copy-Item $mf.Orig $mf.Bak -Force }
        }

        if (-not [string]::IsNullOrWhiteSpace($bIcon) -and (Test-Path $bIcon)) {
            & $Log "Processing app icon..."
            Save-SquareIcon $bIcon $launcherPath 512 $false
            Save-SquareIcon $bIcon $roundPath 512 $true
        }

        $effectiveNotif = if (-not [string]::IsNullOrWhiteSpace($bNotifIcon) -and (Test-Path $bNotifIcon)) {
            $bNotifIcon
        } elseif (-not [string]::IsNullOrWhiteSpace($bIcon) -and (Test-Path $bIcon)) {
            $bIcon
        } else {
            ""
        }

        if (-not [string]::IsNullOrWhiteSpace($effectiveNotif)) {
            & $Log "Processing notification icon..."
            Save-SquareIcon $effectiveNotif $notifLargePath 256 $false
            Save-WhiteNotificationIcon $effectiveNotif $notifSmallPath 96
        }

        & $Log "Building APK with Gradle..."
        $env:JAVA_HOME = $javaHome
        $env:ANDROID_HOME = $sdkDir
        $env:ANDROID_SDK_ROOT = $sdkDir

        Push-Location $ScriptDir
        try {
            $args = @(
                "assembleDebug",
                "--no-daemon",
                "-PcustomAppId=$bId",
                "-PcustomAppName=$bName",
                "-PcustomStartUrl=$bUrl",
                "-PcustomAllowedHosts=$allowedHostsCsv",
                "-PcustomHideStatusBar=$($bHideStatusBar.ToString().ToLower())",
                "-PcustomFeatSystemBridge=$($bFeatures.FeatSystemBridge.ToString().ToLower())",
                "-PcustomFeatBgAudio=$($bFeatures.FeatBgAudio.ToString().ToLower())",
                "-PcustomFeatExternalRemote=$($bFeatures.FeatExternalRemote.ToString().ToLower())",
                "-PcustomFeatDeviceAlbum=$($bFeatures.FeatDeviceAlbum.ToString().ToLower())",
                "-PcustomFeatFilePicker=$($bFeatures.FeatFilePicker.ToString().ToLower())",
                "-PcustomFeatCameraMic=$($bFeatures.FeatCameraMic.ToString().ToLower())",
                "-PcustomFeatGeolocation=$($bFeatures.FeatGeolocation.ToString().ToLower())",
                "-PcustomFeatKeepScreenOn=$($bFeatures.FeatKeepScreenOn.ToString().ToLower())",
                "-PcustomFeatExternalLinks=$($bFeatures.FeatExternalLinks.ToString().ToLower())"
            )
            $out = & $gradleBat @args 2>&1
            $code = $LASTEXITCODE
            if ($code -ne 0) {
                $tail = ($out | Select-Object -Last 20) -join "`r`n"
                throw "Gradle build failed (exit $code):`r`n$tail"
            }
        } finally {
            Pop-Location
        }

        $builtApk = Join-Path $ScriptDir "app\build\outputs\apk\debug\app-debug.apk"
        if (-not (Test-Path $builtApk)) {
            throw "Built APK not found at $builtApk"
        }

        New-Item -ItemType Directory -Force -Path $bOutDir | Out-Null
        $safeFileName = ($bName -replace '[\\/:*?"<>|]+', '_').Trim()
        if ([string]::IsNullOrWhiteSpace($safeFileName)) { $safeFileName = "CustomWebApp" }
        $destApk = Join-Path $bOutDir "$safeFileName.apk"
        Copy-Item $builtApk $destApk -Force
        & $Log "SUCCESS: $destApk"
        return $destApk
    } finally {
        foreach ($mf in $managedFiles) {
            if (Test-Path $mf.Bak) { Copy-Item $mf.Bak $mf.Orig -Force }
        }
        Remove-Item -Recurse -Force $backupDir -ErrorAction SilentlyContinue
    }
}

if ($Silent) {
    $featMap = @{
        FeatSystemBridge = $FeatSystemBridge
        FeatBgAudio = $FeatBgAudio
        FeatExternalRemote = $FeatExternalRemote
        FeatDeviceAlbum = $FeatDeviceAlbum
        FeatFilePicker = $FeatFilePicker
        FeatCameraMic = $FeatCameraMic
        FeatGeolocation = $FeatGeolocation
        FeatKeepScreenOn = $FeatKeepScreenOn
        FeatExternalLinks = $FeatExternalLinks
    }
    $result = Invoke-CustomBuild -bName $AppName -bId $AppId -bUrl $StartUrl -bIcon $IconPath -bNotifIcon $NotifIconPath -bOutDir $OutputDir -bAllowBridge $AllowBridgeForStartUrl -bHideStatusBar $HideStatusBar -bFeatures $featMap -Log { param($m) Write-Host $m }
    Write-Output "APK_PATH=$result"
    exit 0
}

# Build GUI Window
$form = New-Object System.Windows.Forms.Form
$form.Text = "커스텀 안드로이드 APK 빌더 (다중 설치 지원)"
$form.Size = New-Object System.Drawing.Size(560, 520)
$form.StartPosition = "CenterScreen"
$form.FormBorderStyle = "FixedDialog"
$form.MaximizeBox = $false

$font = New-Object System.Drawing.Font("Malgun Gothic", 9.5)
$form.Font = $font

function Add-Label([string]$text, [int]$x, [int]$y, [int]$w = 150) {
    $lbl = New-Object System.Windows.Forms.Label
    $lbl.Text = $text
    $lbl.Location = New-Object System.Drawing.Point($x, $y)
    $lbl.Size = New-Object System.Drawing.Size($w, 22)
    $form.Controls.Add($lbl)
    return $lbl
}

function Add-TextBox([string]$val, [int]$x, [int]$y, [int]$w) {
    $tb = New-Object System.Windows.Forms.TextBox
    $tb.Text = $val
    $tb.Location = New-Object System.Drawing.Point($x, $y)
    $tb.Size = New-Object System.Drawing.Size($w, 25)
    $form.Controls.Add($tb)
    return $tb
}

Add-Label "1. 앱 이름" 20 20 140 | Out-Null
$tbName = Add-TextBox $AppName 170 18 350

Add-Label "2. 고유 패키지 ID" 20 58 140 | Out-Null
$tbId = Add-TextBox $AppId 170 56 235
$btnGenId = New-Object System.Windows.Forms.Button
$btnGenId.Text = "새 ID 자동 생성"
$btnGenId.Location = New-Object System.Drawing.Point(412, 55)
$btnGenId.Size = New-Object System.Drawing.Size(108, 27)
$btnGenId.Add_Click({
    $suffix = (Get-Date).ToString("MMddHHmmss")
    $tbId.Text = "com.dailyplantlabs.app_$suffix"
})
$form.Controls.Add($btnGenId)

$lblIdHint = New-Object System.Windows.Forms.Label
$lblIdHint.Text = "※ 한 폰에 여러 개 설치하려면 앱마다 패키지 ID를 다르게 입력하세요."
$lblIdHint.Location = New-Object System.Drawing.Point(170, 84)
$lblIdHint.Size = New-Object System.Drawing.Size(360, 18)
$lblIdHint.ForeColor = [System.Drawing.Color]::DimGray
$form.Controls.Add($lblIdHint)

Add-Label "3. 시작 웹사이트 URL" 20 112 140 | Out-Null
$tbUrl = Add-TextBox $StartUrl 170 110 350

$cbBridge = New-Object System.Windows.Forms.CheckBox
$cbBridge.Text = "이 사이트에 네이티브 브릿지 허용 (볼륨 · 햅틱 · 배터리)"
$cbBridge.Checked = $true
$cbBridge.Location = New-Object System.Drawing.Point(170, 138)
$cbBridge.Size = New-Object System.Drawing.Size(355, 22)
$form.Controls.Add($cbBridge)

Add-Label "4. 앱 아이콘 (PNG/JPG)" 20 174 145 | Out-Null
$tbIcon = Add-TextBox "" 170 172 260
$btnIcon = New-Object System.Windows.Forms.Button
$btnIcon.Text = "찾아보기..."
$btnIcon.Location = New-Object System.Drawing.Point(436, 171)
$btnIcon.Size = New-Object System.Drawing.Size(84, 27)
$btnIcon.Add_Click({
    $dlg = New-Object System.Windows.Forms.OpenFileDialog
    $dlg.Filter = "Images (*.png;*.jpg;*.jpeg)|*.png;*.jpg;*.jpeg"
    if ($dlg.ShowDialog() -eq "OK") { $tbIcon.Text = $dlg.FileName }
})
$form.Controls.Add($btnIcon)

Add-Label "5. 알림창 아이콘 (선택)" 20 212 145 | Out-Null
$tbNotif = Add-TextBox "" 170 210 260
$btnNotif = New-Object System.Windows.Forms.Button
$btnNotif.Text = "찾아보기..."
$btnNotif.Location = New-Object System.Drawing.Point(436, 209)
$btnNotif.Size = New-Object System.Drawing.Size(84, 27)
$btnNotif.Add_Click({
    $dlg = New-Object System.Windows.Forms.OpenFileDialog
    $dlg.Filter = "Images (*.png;*.jpg;*.jpeg)|*.png;*.jpg;*.jpeg"
    if ($dlg.ShowDialog() -eq "OK") { $tbNotif.Text = $dlg.FileName }
})
$form.Controls.Add($btnNotif)

$lblNotifHint = New-Object System.Windows.Forms.Label
$lblNotifHint.Text = "※ 비워두면 4번 앱 아이콘을 알림창 아이콘으로도 함께 사용합니다."
$lblNotifHint.Location = New-Object System.Drawing.Point(170, 238)
$lblNotifHint.Size = New-Object System.Drawing.Size(360, 18)
$lblNotifHint.ForeColor = [System.Drawing.Color]::DimGray
$form.Controls.Add($lblNotifHint)

Add-Label "6. 저장 폴더" 20 268 140 | Out-Null
$tbOut = Add-TextBox $OutputDir 170 266 260
$btnOut = New-Object System.Windows.Forms.Button
$btnOut.Text = "폴더 선택..."
$btnOut.Location = New-Object System.Drawing.Point(436, 265)
$btnOut.Size = New-Object System.Drawing.Size(84, 27)
$btnOut.Add_Click({
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.SelectedPath = $tbOut.Text
    if ($dlg.ShowDialog() -eq "OK") { $tbOut.Text = $dlg.SelectedPath }
})
$form.Controls.Add($btnOut)

$btnBuild = New-Object System.Windows.Forms.Button
$btnBuild.Text = "APK 만들기"
$btnBuild.Location = New-Object System.Drawing.Point(20, 308)
$btnBuild.Size = New-Object System.Drawing.Size(500, 38)
$btnBuild.BackColor = [System.Drawing.Color]::FromArgb(29, 112, 224)
$btnBuild.ForeColor = [System.Drawing.Color]::White
$btnBuild.FlatStyle = "Flat"
$form.Controls.Add($btnBuild)

$tbLog = New-Object System.Windows.Forms.TextBox
$tbLog.Multiline = $true
$tbLog.ReadOnly = $true
$tbLog.ScrollBars = "Vertical"
$tbLog.Location = New-Object System.Drawing.Point(20, 356)
$tbLog.Size = New-Object System.Drawing.Size(500, 110)
$tbLog.Text = "준비 완료. 정보를 입력하고 [APK 만들기]를 누르세요."
$form.Controls.Add($tbLog)

$btnBuild.Add_Click({
    $btnBuild.Enabled = $false
    $tbLog.Text = "빌드를 시작합니다..."
    $form.Refresh()
    try {
        $featMap = @{
            FeatSystemBridge = $FeatSystemBridge
            FeatBgAudio = $FeatBgAudio
            FeatExternalRemote = $FeatExternalRemote
            FeatDeviceAlbum = $FeatDeviceAlbum
            FeatFilePicker = $FeatFilePicker
            FeatCameraMic = $FeatCameraMic
            FeatGeolocation = $FeatGeolocation
            FeatKeepScreenOn = $FeatKeepScreenOn
            FeatExternalLinks = $FeatExternalLinks
        }
        $apk = Invoke-CustomBuild `
            -bName $tbName.Text `
            -bId $tbId.Text `
            -bUrl $tbUrl.Text `
            -bIcon $tbIcon.Text `
            -bNotifIcon $tbNotif.Text `
            -bOutDir $tbOut.Text `
            -bAllowBridge $cbBridge.Checked `
            -bHideStatusBar $HideStatusBar `
            -bFeatures $featMap `
            -Log {
                param($msg)
                $tbLog.AppendText("`r`n$msg")
                $form.Refresh()
            }
        [System.Windows.Forms.MessageBox]::Show("APK 생성 완료!`r`n`r`n$apk", "완료", "OK", "Information") | Out-Null
    } catch {
        $tbLog.AppendText("`r`n오류: $($_.Exception.Message)")
        [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, "빌드 실패", "OK", "Error") | Out-Null
    } finally {
        $btnBuild.Enabled = $true
    }
})

[void]$form.ShowDialog()
