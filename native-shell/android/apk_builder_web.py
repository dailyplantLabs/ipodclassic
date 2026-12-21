from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from flask import Flask, Response, jsonify, request, send_file
from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = 25_000_000

HOST = "127.0.0.1"
PORT = 5190
BASE_DIR = Path(__file__).resolve().parent
RES_DIR = BASE_DIR / "app" / "src" / "main" / "res"
UI_FILE = BASE_DIR / "builder_ui.html"
CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024 * 1024


def _is_loopback_host(host_header: str) -> bool:
    h = (host_header or "").split(":", 1)[0].strip().lower()
    return h in ("127.0.0.1", "localhost")


def _origin_matches_host(raw_url: str) -> bool:
    parsed = urlparse(raw_url)
    return bool(parsed.netloc) and parsed.netloc.lower() == request.host.lower()


@app.before_request
def _local_security_guard():
    if not _is_loopback_host(request.host):
        return jsonify({"error": "허용되지 않은 Host 헤더입니다."}), 403
    if request.method in ("POST", "PUT", "DELETE", "PATCH"):
        origin = request.headers.get("Origin", "").strip()
        referer = request.headers.get("Referer", "").strip()
        if origin:
            if not _origin_matches_host(origin):
                return jsonify({"error": "Cross-origin 요청이 차단되었습니다."}), 403
        elif referer:
            if not _origin_matches_host(referer):
                return jsonify({"error": "Cross-origin 요청이 차단되었습니다."}), 403
    return None


@app.after_request
def _security_headers(resp: Response) -> Response:
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "no-referrer")
    return resp

_state_lock = threading.Lock()
_build_state: dict[str, Any] = {
    "running": False,
    "phase": "빌드 대기 중",
    "progress": 0,
    "logs": [],
    "error": None,
    "outputPath": None,
    "outputSizeBytes": 0,
    "appId": "",
    "appName": "",
}


def find_java_home() -> str | None:
    studio_jbr = Path(r"C:\Program Files\Android\Android Studio\jbr")
    if (studio_jbr / "bin" / "java.exe").exists():
        return str(studio_jbr)
    env_java = os.environ.get("JAVA_HOME")
    if env_java and (Path(env_java) / "bin" / "java.exe").exists():
        return env_java
    return None


def find_android_sdk() -> str | None:
    local_app = os.environ.get("LOCALAPPDATA", "")
    if local_app:
        default_sdk = Path(local_app) / "Android" / "Sdk"
        if default_sdk.exists():
            return str(default_sdk)
    for var in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        val = os.environ.get(var)
        if val and Path(val).exists():
            return val
    return None


def find_gradle_bat() -> str | None:
    user_profile = os.environ.get("USERPROFILE", "")
    if user_profile:
        dists = Path(user_profile) / ".gradle" / "wrapper" / "dists"
        if dists.exists():
            preferred = list(dists.rglob("gradle.bat"))
            for p in preferred:
                if "gradle-8.9" in str(p):
                    return str(p)
            if preferred:
                return str(preferred[0])
    which = shutil.which("gradle.bat") or shutil.which("gradle")
    return which


def desktop_dir() -> str:
    home = Path.home()
    desk = home / "Desktop"
    return str(desk if desk.exists() else home)


def append_log(line: str, phase: str | None = None, progress: int | None = None) -> None:
    with _state_lock:
        if phase is not None:
            _build_state["phase"] = phase
        if progress is not None:
            _build_state["progress"] = progress
        if line:
            _build_state["logs"].append(line)
            if len(_build_state["logs"]) > 200:
                _build_state["logs"] = _build_state["logs"][-200:]


def _crop_square(img: Image.Image, size: int) -> Image.Image:
    rgba = img.convert("RGBA")
    w, h = rgba.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    cropped = rgba.crop((left, top, left + side, top + side))
    return cropped.resize((size, size), Image.Resampling.LANCZOS)


def save_square_icon(src_path: Path, dest_path: Path, size: int, round_mask: bool) -> None:
    with Image.open(src_path) as raw:
        square = _crop_square(raw, size)
        if round_mask:
            mask = Image.new("L", (size, size), 0)
            draw = ImageDraw.Draw(mask)
            draw.ellipse((0, 0, size - 1, size - 1), fill=255)
            out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
            out.paste(square, (0, 0), mask)
            out.save(dest_path, "PNG")
        else:
            square.save(dest_path, "PNG")


def save_white_notif_icon(src_path: Path, dest_path: Path, size: int = 96) -> None:
    with Image.open(src_path) as raw:
        sq = _crop_square(raw, size)
        pixels = sq.load()
        has_alpha = any(pixels[x, y][3] < 200 for y in range(0, size, 2) for x in range(0, size, 2))

        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        out_px = out.load()

        if has_alpha:
            for y in range(size):
                for x in range(size):
                    _, _, _, a = pixels[x, y]
                    if a > 12:
                        out_px[x, y] = (255, 255, 255, a)
        else:
            margin = int(size * 0.08)
            radius = int(size * 0.22)
            mask = Image.new("L", (size, size), 0)
            draw = ImageDraw.Draw(mask)
            draw.rounded_rectangle(
                (margin, margin, size - margin - 1, size - margin - 1),
                radius=radius,
                fill=255,
            )
            m_px = mask.load()
            for y in range(size):
                for x in range(size):
                    if m_px[x, y] > 0:
                        r, g, b, _ = pixels[x, y]
                        luma = int(0.299 * r + 0.587 * g + 0.114 * b)
                        alpha = max(95, min(255, 255 - int(luma * 0.45)))
                        out_px[x, y] = (255, 255, 255, alpha)

        out.save(dest_path, "PNG")


def _run_build_worker(
    app_name: str,
    app_id: str,
    start_url: str,
    allow_bridge: bool,
    hide_status_bar: bool,
    features: dict[str, bool],
    output_dir: str,
    app_icon_tmp: Path | None,
    notif_icon_tmp: Path | None,
) -> None:
    launcher_path = RES_DIR / "mipmap-xxxhdpi" / "ic_launcher.png"
    round_path = RES_DIR / "mipmap-xxxhdpi" / "ic_launcher_round.png"
    notif_small_path = RES_DIR / "drawable-xxxhdpi" / "ic_notif_custom.png"
    notif_large_path = RES_DIR / "drawable-xxxhdpi" / "ic_notif_large.png"
    managed = [launcher_path, round_path, notif_small_path, notif_large_path]

    backup_dir = Path(tempfile.mkdtemp(prefix="ipod_web_apk_bak_"))
    backups: list[tuple[Path, Path]] = []

    try:
        for p in managed:
            if p.exists():
                bak = backup_dir / p.name
                shutil.copy2(p, bak)
                backups.append((p, bak))

        java_home = find_java_home()
        sdk_dir = find_android_sdk()
        gradle_bat = find_gradle_bat()
        if not java_home:
            raise RuntimeError("Java / Android Studio JBR을 찾을 수 없습니다.")
        if not sdk_dir:
            raise RuntimeError("Android SDK를 찾을 수 없습니다.")
        if not gradle_bat:
            raise RuntimeError("Gradle 8.9 캐시를 찾을 수 없습니다.")

        append_log("아이콘 리소스를 변환하는 중...", "아이콘 변환 중", 15)
        if app_icon_tmp and app_icon_tmp.exists():
            save_square_icon(app_icon_tmp, launcher_path, 512, False)
            save_square_icon(app_icon_tmp, round_path, 512, True)
            append_log("앱 아이콘 (512x512 기본형 · 원형) 생성 완료")

        effective_notif = notif_icon_tmp if (notif_icon_tmp and notif_icon_tmp.exists()) else app_icon_tmp
        if effective_notif and effective_notif.exists():
            save_square_icon(effective_notif, notif_large_path, 256, False)
            save_white_notif_icon(effective_notif, notif_small_path, 96)
            append_log("알림창 아이콘 (256x256 컬러 · 96x96 흰색 실루엣) 생성 완료")

        hosts = {"dailyplantlabs.github.io", "localhost", "127.0.0.1"}
        if allow_bridge:
            parsed = urlparse(start_url)
            if parsed.hostname:
                hosts.add(parsed.hostname.lower())
        allowed_csv = ",".join(sorted(hosts))

        env = os.environ.copy()
        env["JAVA_HOME"] = java_home
        env["ANDROID_HOME"] = sdk_dir
        env["ANDROID_SDK_ROOT"] = sdk_dir

        def _bf(key: str) -> str:
            return "true" if features.get(key, False) else "false"

        cmd = [
            gradle_bat,
            "assembleDebug",
            "--no-daemon",
            f"-PcustomAppId={app_id}",
            f"-PcustomAppName={app_name}",
            f"-PcustomStartUrl={start_url}",
            f"-PcustomAllowedHosts={allowed_csv}",
            f"-PcustomHideStatusBar={'true' if hide_status_bar else 'false'}",
            f"-PcustomFeatSystemBridge={_bf('featSystemBridge')}",
            f"-PcustomFeatBgAudio={_bf('featBgAudio')}",
            f"-PcustomFeatExternalRemote={_bf('featExternalRemote')}",
            f"-PcustomFeatDeviceAlbum={_bf('featDeviceAlbum')}",
            f"-PcustomFeatFilePicker={_bf('featFilePicker')}",
            f"-PcustomFeatCameraMic={_bf('featCameraMic')}",
            f"-PcustomFeatGeolocation={_bf('featGeolocation')}",
            f"-PcustomFeatKeepScreenOn={_bf('featKeepScreenOn')}",
            f"-PcustomFeatExternalLinks={_bf('featExternalLinks')}",
        ]
        feat_labels = {
            "featSystemBridge": "볼륨·햅틱·배터리",
            "featBgAudio": "백그라운드 재생",
            "featExternalRemote": "외부 음악 리모컨",
            "featDeviceAlbum": "기기 사진·영상 앨범",
            "featFilePicker": "파일·갤러리 업로드",
            "featCameraMic": "카메라·마이크",
            "featGeolocation": "GPS 위치",
            "featKeepScreenOn": "화면 꺼짐 방지",
            "featExternalLinks": "외부 앱 링크 연동",
        }
        enabled_names = [label for k, label in feat_labels.items() if features.get(k, False)]
        sb_label = "숨김 (전체화면)" if hide_status_bar else "표시"
        append_log(f"패키지 ID: {app_id} | 앱 이름: {app_name} | 상태바: {sb_label}", "Gradle APK 빌드 중", 30)
        append_log(f"허용 브릿지 도메인: {allowed_csv}")
        append_log(f"고정 탑재 기능 ({len(enabled_names)}개): {', '.join(enabled_names) if enabled_names else '없음'}")

        proc = subprocess.Popen(
            cmd,
            cwd=str(BASE_DIR),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=CREATE_NO_WINDOW,
        )

        prog = 32
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            if line.startswith("> Task"):
                prog = min(90, prog + 3)
                append_log(line, "Gradle APK 빌드 중", prog)
            elif "BUILD SUCCESSFUL" in line or "FAILED" in line or "ERROR" in line or "w: " in line:
                append_log(line)

        proc.wait()
        if proc.returncode != 0:
            raise RuntimeError(f"Gradle 빌드가 실패했습니다 (종료 코드 {proc.returncode}). 위 로그를 확인하세요.")

        built_apk = BASE_DIR / "app" / "build" / "outputs" / "apk" / "debug" / "app-debug.apk"
        if not built_apk.exists():
            raise RuntimeError("빌드 결과 APK 파일을 찾을 수 없습니다.")

        out_dir_path = Path(output_dir or desktop_dir())
        out_dir_path.mkdir(parents=True, exist_ok=True)
        safe_name = re.sub(r'[\\/:*?"<>|]+', "_", app_name).strip() or "CustomWebApp"
        dest_apk = out_dir_path / f"{safe_name}.apk"
        shutil.copy2(built_apk, dest_apk)
        size_bytes = dest_apk.stat().st_size

        with _state_lock:
            _build_state["running"] = False
            _build_state["phase"] = "빌드 완료"
            _build_state["progress"] = 100
            _build_state["error"] = None
            _build_state["outputPath"] = str(dest_apk)
            _build_state["outputSizeBytes"] = size_bytes
        append_log(f"완료! 저장 위치: {dest_apk} ({size_bytes / (1024 * 1024):.2f} MB)")
    except Exception as exc:
        with _state_lock:
            _build_state["running"] = False
            _build_state["phase"] = "빌드 실패"
            _build_state["progress"] = 100
            _build_state["error"] = str(exc)
        append_log(f"오류: {exc}")
    finally:
        for orig, bak in backups:
            try:
                shutil.copy2(bak, orig)
            except Exception:
                pass
        shutil.rmtree(backup_dir, ignore_errors=True)
        for tmp in (app_icon_tmp, notif_icon_tmp):
            if tmp and tmp.exists():
                try:
                    tmp.unlink()
                except Exception:
                    pass


@app.route("/")
def index() -> Response:
    return Response(UI_FILE.read_text(encoding="utf-8"), mimetype="text/html; charset=utf-8")


@app.route("/api/info")
def api_info() -> Response:
    return jsonify(
        {
            "defaultOutputDir": desktop_dir(),
            "defaultIconUrl": "/api/default-icon",
            "javaFound": bool(find_java_home()),
            "sdkFound": bool(find_android_sdk()),
            "gradleFound": bool(find_gradle_bat()),
        }
    )


@app.route("/api/default-icon")
def api_default_icon():
    icon_path = RES_DIR / "mipmap-xxxhdpi" / "ic_launcher.png"
    if not icon_path.exists():
        return ("Not Found", 404)
    return send_file(icon_path, mimetype="image/png")


@app.route("/api/build", methods=["POST"])
def api_build() -> tuple[Response, int]:
    with _state_lock:
        if _build_state["running"]:
            return jsonify({"error": "이미 빌드가 진행 중입니다."}), 409

    app_name = (request.form.get("appName") or "").strip()
    app_id = (request.form.get("appId") or "").strip()
    start_url = (request.form.get("startUrl") or "").strip()
    allow_bridge = (request.form.get("allowBridge") or "true").lower() == "true"
    hide_status_bar = (request.form.get("hideStatusBar") or "true").lower() == "true"
    output_dir = (request.form.get("outputDir") or desktop_dir()).strip()

    def _form_bool(key: str, default: bool) -> bool:
        raw = request.form.get(key)
        if raw is None:
            return default
        return raw.strip().lower() == "true"

    features = {
        "featSystemBridge": _form_bool("featSystemBridge", True),
        "featBgAudio": _form_bool("featBgAudio", True),
        "featExternalRemote": _form_bool("featExternalRemote", True),
        "featDeviceAlbum": _form_bool("featDeviceAlbum", True),
        "featFilePicker": _form_bool("featFilePicker", True),
        "featCameraMic": _form_bool("featCameraMic", False),
        "featGeolocation": _form_bool("featGeolocation", False),
        "featKeepScreenOn": _form_bool("featKeepScreenOn", False),
        "featExternalLinks": _form_bool("featExternalLinks", True),
    }

    if not app_name:
        return jsonify({"error": "앱 이름을 입력하세요."}), 400
    if len(app_name) > 40 or re.search(r'[\r\n\x00$<>"\\]', app_name):
        return jsonify({"error": "앱 이름은 40자 이하이며 특수문자($, <, >, \", \\, 제어문자)를 포함할 수 없습니다."}), 400
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$", app_id):
        return jsonify({"error": "패키지 ID 형식이 올바르지 않습니다. (예: com.dailyplantlabs.myapp2)"}), 400
    if not start_url:
        start_url = "https://dailyplantlabs.github.io/ipodclassic/"
    else:
        if re.search(r"[\r\n\x00\s]", start_url):
            return jsonify({"error": "URL에 공백이나 제어문자를 포함할 수 없습니다."}), 400
        if re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", start_url) and not start_url.lower().startswith(("http://", "https://")):
            return jsonify({"error": "시작 URL은 http:// 또는 https:// 주소만 허용됩니다."}), 400
        if not start_url.lower().startswith(("http://", "https://")):
            start_url = f"https://{start_url}"
        parsed_url = urlparse(start_url)
        if parsed_url.scheme not in ("http", "https") or not parsed_url.hostname:
            return jsonify({"error": "유효한 시작 URL을 입력하세요."}), 400

    allowed_img_exts = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
    app_icon_tmp: Path | None = None
    notif_icon_tmp: Path | None = None

    app_file = request.files.get("appIcon")
    if app_file and app_file.filename:
        suffix = Path(app_file.filename).suffix.lower()
        if suffix not in allowed_img_exts:
            return jsonify({"error": f"지원하지 않는 앱 아이콘 형식입니다: {suffix or '(없음)'}"}), 400
        fd, p = tempfile.mkstemp(prefix="ipod_app_icon_", suffix=suffix)
        os.close(fd)
        app_file.save(p)
        app_icon_tmp = Path(p)

    notif_file = request.files.get("notifIcon")
    if notif_file and notif_file.filename:
        suffix = Path(notif_file.filename).suffix.lower()
        if suffix not in allowed_img_exts:
            return jsonify({"error": f"지원하지 않는 알림 아이콘 형식입니다: {suffix or '(없음)'}"}), 400
        fd, p = tempfile.mkstemp(prefix="ipod_notif_icon_", suffix=suffix)
        os.close(fd)
        notif_file.save(p)
        notif_icon_tmp = Path(p)

    with _state_lock:
        _build_state.update(
            {
                "running": True,
                "phase": "빌드 준비 중",
                "progress": 5,
                "logs": ["빌드를 시작합니다..."],
                "error": None,
                "outputPath": None,
                "outputSizeBytes": 0,
                "appId": app_id,
                "appName": app_name,
            }
        )

    thread = threading.Thread(
        target=_run_build_worker,
        args=(
            app_name,
            app_id,
            start_url,
            allow_bridge,
            hide_status_bar,
            features,
            output_dir,
            app_icon_tmp,
            notif_icon_tmp,
        ),
        daemon=True,
    )
    thread.start()
    return jsonify({"status": "started", "appId": app_id, "appName": app_name}), 202


@app.route("/api/build-status")
def api_build_status() -> Response:
    with _state_lock:
        return jsonify(dict(_build_state))


@app.route("/api/download-last")
def api_download_last():
    with _state_lock:
        path = _build_state.get("outputPath")
    if not path or not Path(path).exists():
        return ("Not Found", 404)
    return send_file(path, as_attachment=True, download_name=Path(path).name)


@app.route("/api/open-folder", methods=["POST"])
def api_open_folder() -> Response:
    with _state_lock:
        path = _build_state.get("outputPath")
    if path and Path(path).exists() and os.name == "nt":
        subprocess.Popen(
            ["explorer", "/select,", str(path)],
            creationflags=CREATE_NO_WINDOW,
        )
    return jsonify({"ok": True})


@app.route("/api/shutdown", methods=["POST"])
def api_shutdown() -> Response:
    def _exit() -> None:
        time.sleep(0.3)
        os._exit(0)

    threading.Thread(target=_exit, daemon=True).start()
    return jsonify({"ok": True})


def open_app_window(url: str) -> None:
    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ]
    for browser_exe in candidates:
        if Path(browser_exe).exists():
            try:
                subprocess.Popen(
                    [browser_exe, f"--app={url}", "--window-size=1020,820"],
                    creationflags=CREATE_NO_WINDOW,
                )
                return
            except Exception:
                pass
    webbrowser.open(url)


def is_already_running() -> bool:
    try:
        with urllib.request.urlopen(f"http://{HOST}:{PORT}/api/info", timeout=1.0) as resp:
            return resp.status == 200
    except Exception:
        return False


def main() -> None:
    no_browser = "--no-browser" in sys.argv
    url = f"http://{HOST}:{PORT}"

    if is_already_running():
        if not no_browser:
            open_app_window(url)
        return

    if not no_browser:
        def _launch() -> None:
            time.sleep(0.8)
            open_app_window(url)

        threading.Thread(target=_launch, daemon=True).start()

    app.run(host=HOST, port=PORT, debug=False, use_reloader=False, threaded=True)


if __name__ == "__main__":
    main()
