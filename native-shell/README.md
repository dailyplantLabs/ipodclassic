# Universal Native WebView Shell (`iOS` / `Android`)

iPod Classic 웹 앱(`https://dailyplantlabs.github.io/ipodclassic/`)뿐만 아니라 **어떤 웹사이트든 URL과 북마크로 전환해 사용할 수 있는 범용 네이티브 껍데기 앱**입니다.
한 번 설치해 두면 웹 코드만 업데이트해도 재빌드 없이 즉시 반영되며, 허용된 도메인(화이트리스트)에서는 **실제 OS 하드웨어 볼륨 · 햅틱 · 배터리 · 상태 바 색상**을 제어할 수 있습니다.

---

## 주요 기능

| 기능 | iOS (`WKWebView` + Swift) | Android (`WebView` + Kotlin) |
|---|---|---|
| **멀티 사이트 전환기 (Site Switcher)** | **3손가락 탭** 또는 iPod `설정 → 웹 사이트 전환` | **3손가락 탭** 또는 iPod `설정 → 웹 사이트 전환` |
| **URL 입력 · 북마크 · 탐색** | 주소 입력, 뒤로/앞으로/새로고침, 북마크 저장·삭제 (`UserDefaults`) | 주소 입력, 뒤로/앞으로/새로고침, 북마크 저장·길게 눌러 삭제 (`SharedPreferences`) |
| **도메인 화이트리스트 보안** | 허용된 도메인에서만 `ipodNative` 브릿지 활성화 (시트에서 토글) | 허용된 도메인에서만 `IPodAndroidBridge` 활성화 (다이얼로그에서 토글) |
| **실제 OS 메인 볼륨** | `MPVolumeView` 슬라이더 직접 제어 + 측면 버튼 KVO 동기화 | `AudioManager.setStreamVolume(STREAM_MUSIC)` + 물리 버튼 동기화 |
| **실제 하드웨어 햅틱** | `UIImpactFeedbackGenerator` / `UINotificationFeedbackGenerator` | `VibrationEffect` 진폭 제어 |
| **실제 배터리 잔량** | `UIDevice.batteryLevel` + 충전 상태 알림 | `ACTION_BATTERY_CHANGED` 실시간 수신 |
| **상태 바 색상 동기화** | `preferredStatusBarStyle` + 배경색 | `WindowInsetsControllerCompat` + 배경색 |
| **백그라운드 오디오** | `AVAudioSession (.playback)` | WebView 미디어 재생 유지 |

---

## 보안: 도메인 화이트리스트 (Allowlist)

아무 외부 웹사이트나 열 수 있기 때문에, 악성 페이지가 임의로 폰 볼륨을 조작하거나 진동을 울리는 것을 막기 위해 **네이티브 브릿지는 기본적으로 아래 도메인에서만 허용**됩니다:
- `dailyplantlabs.github.io`
- `localhost`
- `127.0.0.1`

직접 만든 다른 웹사이트에서도 볼륨·햅틱·배터리 브릿지를 쓰고 싶다면, 앱에서 해당 사이트를 연 뒤 **3손가락 탭 → `네이티브 브릿지 허용 (<도메인>)` 스위치**를 켜면 됩니다.

---

## 다른 내 웹사이트에서 브릿지 호출하기 (예시)

```ts
// iOS WKWebView
window.webkit?.messageHandlers?.ipodNative?.postMessage({
  action: 'setSystemVolume', // 'setSystemVolume' | 'triggerHaptic' | 'setThemeColor' | 'requestSync' | 'openSiteSwitcher'
  level: 0.5,
});

// Android WebView
window.IPodAndroidBridge?.setSystemVolume(0.5);

// 네이티브 이벤트 수신 (측면 버튼 볼륨 / 배터리 변화)
window.__IPOD_NATIVE_EVENT__ = (event) => {
  console.log(event); // { type: 'volume', level } or { type: 'battery', level, charging }
};
```

---

## 1. Android APK 빌드 & 다중 설치 / 커스텀 아이콘·이름 변경

### A. 원클릭 웹 GUI 커스텀 APK 빌더 (`앱_만들기_빌더.lnk` — CMD 창 없음!) — 추천!
바탕화면의 **`앱_만들기_빌더`** 바로가기를 더블클릭하면 **검은 CMD 창 없이** 깔끔한 웹 GUI 앱 창이 열립니다.
실시간 **홈 화면 아이콘 미리보기**와 **알림창 미리보기**를 보며 아래 항목을 바꿔 **한 핸드폰에 여러 개를 동시에 설치**할 수 있는 `.apk`를 자동 생성합니다:
- **앱 이름** (예: `iPod Classic`, `My YouTube`, `내 라디오`)
- **고유 패키지 ID** (`새 ID 자동 생성` 버튼으로 앱마다 다른 ID 부여 → 다중 설치 가능!)
- **시작 웹사이트 URL** (프리셋 지원) & 해당 도메인 네이티브 브릿지 자동 허용
- **앱 아이콘** (드래그 앤 드롭 / `PNG/JPG/WEBP` → 정사각형/원형 아이콘 자동 변환)
- **알림창 아이콘** (드래그 앤 드롭 → 큰 컬러 아이콘 + 상단 상태바용 흰색 단색 실루엣 자동 변환)
- 빌드 완료 후 **`폴더에서 보기`** 또는 **`APK 다운로드`** 버튼 바로 지원 *(종료는 우측 상단 `빌더 종료`)*

### B. 앱 안에서 바로 바꾸기 (3손가락 탭 메뉴)
설치된 앱 안에서도 화면을 **3손가락으로 탭**하면 **`앱 · 알림창 꾸미기`** 섹션에서 재빌드 없이 바로 바꿀 수 있습니다:
- **알림창 표시 이름** 변경
- **알림창 작은 아이콘** 프리셋 전환 (`기본/커스텀`, `음표`, `재생 버튼`, `헤드폰`, `라디오`, `별`)
- **알림창 큰 아이콘** 갤러리 이미지로 즉시 교체 / 초기화
- **`+ 홈 화면에 커스텀 앱 아이콘 추가`**: 원하는 이름·URL·갤러리 이미지로 홈 화면 바로가기 생성

### C. Android Studio 수동 빌드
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
3. 아이폰에 **AltStore** 또는 **SideStore**로 설치하면 범용 WebView 껍데기 앱으로 바로 사용할 수 있습니다.
