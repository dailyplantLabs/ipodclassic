# iPod Classic 네이티브 WebView 껍데기 앱 (`iOS` / `Android`)

웹 버전(`https://dailyplantlabs.github.io/ipodclassic/`)을 전체화면으로 감싸는 **초경량 네이티브 껍데기 앱**입니다.
한 번만 설치해 두면 이후 **웹(`gh-pages`)만 업데이트해도 앱 재빌드 없이 즉시 최신 화면이 반영**되며, 네이티브 브릿지를 통해 다음 기능들이 **실제 OS 하드웨어 수준**으로 동작합니다:

| 기능 | iOS (`WKWebView` + Swift) | Android (`WebView` + Kotlin) |
|---|---|---|
| **실제 OS 메인 볼륨** | `MPVolumeView` 슬라이더 직접 제어 + 측면 버튼 KVO 동기화 | `AudioManager.setStreamVolume(STREAM_MUSIC)` + 물리 버튼 동기화 |
| **실제 하드웨어 햅틱** | `UIImpactFeedbackGenerator` / `UINotificationFeedbackGenerator` | `VibrationEffect` 진폭 제어 |
| **실제 배터리 잔량** | `UIDevice.batteryLevel` + 충전 상태 알림 | `ACTION_BATTERY_CHANGED` 실시간 수신 |
| **상태 바 색상 동기화** | `preferredStatusBarStyle` + 배경색 | `WindowInsetsControllerCompat` + 배경색 |
| **백그라운드 오디오** | `AVAudioSession (.playback)` | WebView 미디어 재생 유지 |

---

## 1. Android APK 빌드 & 설치

1. **Android Studio**에서 `native-shell/android` 폴더를 엽니다.
2. Gradle 동기화가 끝나면 상단 메뉴 **`Build → Build Bundle(s) / APK(s) → Build APK(s)`**를 클릭합니다.
3. 생성된 `app/build/outputs/apk/debug/app-debug.apk` 파일을 안드로이드 폰으로 옮겨 설치하면 끝! (7일 만료 없음, 영구 사용)

---

## 2. iPhone (`.ipa`) 빌드 & 앱스토어 없이 설치

### 방법 A: Mac + Xcode가 있는 경우
```bash
brew install xcodegen
cd native-shell/ios
xcodegen generate
open IPodClassicShell.xcodeproj
```
Xcode에서 본인 Apple ID로 Signing 팀을 선택한 뒤 아이폰을 USB로 연결해 **`Run (▶)`**하면 바로 설치됩니다.

### 방법 B: Windows 사용자 (GitHub Actions 무료 macOS 빌드 → AltStore / SideStore)
현재 GitHub CLI 토큰에 `workflow` 권한이 없어 워크플로 파일을 자동 푸시하지 않았습니다.
GitHub 저장소 웹 페이지에서 **`Add file → Create new file`** → 파일명에 **`.github/workflows/build-ios-ipa.yml`** 입력 후 아래 내용을 붙여넣어 커밋하세요:

```yaml
name: Build iOS Unsigned IPA

on:
  workflow_dispatch:

jobs:
  build-ios:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4

      - name: Install XcodeGen
        run: brew install xcodegen

      - name: Generate Xcode project
        working-directory: native-shell/ios
        run: xcodegen generate

      - name: Build unsigned IPA
        working-directory: native-shell/ios
        run: |
          xcodebuild -project IPodClassicShell.xcodeproj \
            -scheme IPodClassicShell \
            -configuration Release \
            -destination 'generic/platform=iOS' \
            -archivePath build/IPodClassicShell.xcarchive \
            CODE_SIGNING_ALLOWED=NO \
            archive
          mkdir -p build/Payload
          cp -R build/IPodClassicShell.xcarchive/Products/Applications/*.app build/Payload/
          cd build && zip -r IPodClassicShell-unsigned.ipa Payload

      - name: Upload IPA Artifact
        uses: actions/upload-artifact@v4
        with:
          name: IPodClassicShell-unsigned-ipa
          path: native-shell/ios/build/IPodClassicShell-unsigned.ipa
```

1. GitHub 저장소 **`Actions → Build iOS Unsigned IPA → Run workflow`** 실행
2. 완료 후 **`Artifacts`**에서 **`IPodClassicShell-unsigned.ipa`** 다운로드
3. 아이폰에 **AltStore** 또는 **SideStore**로 설치하면 **실제 아이폰 메인 볼륨·Taptic 햅틱·배터리 잔량**이 모두 동작합니다! *(무료 Apple ID는 7일마다 갱신, SideStore는 폰 안에서 자동 갱신 가능)*
