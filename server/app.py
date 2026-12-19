from __future__ import annotations

import json
import os
import re
import threading
import time
from typing import Any
from urllib.parse import parse_qs, quote, unquote, urlparse

import requests
import yt_dlp
from flask import Flask, Response, jsonify, request, send_from_directory

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(BASE_DIR, "dist")

app = Flask(__name__, static_folder=DIST_DIR, static_url_path="")

PORT = int(os.environ.get("IPOD_PORT", "5185"))
CACHE_TTL_SECONDS = 30 * 60
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

_stream_cache: dict[tuple[str, str], dict[str, Any]] = {}
_cache_lock = threading.Lock()

CURATED_RADIO = [
    {
        "id": "radio_somafm_groovesalad",
        "service": "radio",
        "title": "Groove Salad",
        "artist": "SomaFM",
        "album": "Ambient / Downtempo Live",
        "duration": 0,
        "artwork": "https://api.somafm.com/img/groovesalad120.png",
        "sourceId": "groovesalad",
        "sourceUrl": "https://somafm.com/groovesalad/",
        "streamUrl": "https://ice2.somafm.com/groovesalad-128-mp3",
    },
    {
        "id": "radio_somafm_lush",
        "service": "radio",
        "title": "Lush",
        "artist": "SomaFM",
        "album": "Sensuous & Mellow Vocals",
        "duration": 0,
        "artwork": "https://api.somafm.com/img/lush120.png",
        "sourceId": "lush",
        "sourceUrl": "https://somafm.com/lush/",
        "streamUrl": "https://ice2.somafm.com/lush-128-mp3",
    },
    {
        "id": "radio_somafm_dronezone",
        "service": "radio",
        "title": "Drone Zone",
        "artist": "SomaFM",
        "album": "Atmospheric Ambient Space",
        "duration": 0,
        "artwork": "https://api.somafm.com/img/dronezone120.png",
        "sourceId": "dronezone",
        "sourceUrl": "https://somafm.com/dronezone/",
        "streamUrl": "https://ice2.somafm.com/dronezone-128-mp3",
    },
    {
        "id": "radio_somafm_beatblender",
        "service": "radio",
        "title": "Beat Blender",
        "artist": "SomaFM",
        "album": "Deep House & Downtempo",
        "duration": 0,
        "artwork": "https://api.somafm.com/img/beatblender120.png",
        "sourceId": "beatblender",
        "sourceUrl": "https://somafm.com/beatblender/",
        "streamUrl": "https://ice2.somafm.com/beatblender-128-mp3",
    },
    {
        "id": "radio_somafm_secretagent",
        "service": "radio",
        "title": "Secret Agent",
        "artist": "SomaFM",
        "album": "Lounge & Spy Beats",
        "duration": 0,
        "artwork": "https://api.somafm.com/img/secretagent120.png",
        "sourceId": "secretagent",
        "sourceUrl": "https://somafm.com/secretagent/",
        "streamUrl": "https://ice2.somafm.com/secretagent-128-mp3",
    },
    {
        "id": "radio_somafm_indiepop",
        "service": "radio",
        "title": "Indie Pop Rocks!",
        "artist": "SomaFM",
        "album": "Indie Pop & Classics",
        "duration": 0,
        "artwork": "https://api.somafm.com/img/indiepop120.png",
        "sourceId": "indiepop",
        "sourceUrl": "https://somafm.com/indiepop/",
        "streamUrl": "https://ice2.somafm.com/indiepop-128-mp3",
    },
]


@app.after_request
def add_cors_headers(response: Response) -> Response:
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Range, Authorization"
    response.headers["Access-Control-Expose-Headers"] = "Content-Range, Content-Length, Accept-Ranges"
    return response


@app.route("/api/<path:_any>", methods=["OPTIONS"])
def handle_options(_any: str) -> Response:
    return Response(status=204)


def _best_thumbnail(entry: dict[str, Any], fallback_yt_id: str | None = None) -> str:
    thumb = entry.get("thumbnail")
    if isinstance(thumb, str) and thumb.startswith("http"):
        return thumb
    thumbnails = entry.get("thumbnails")
    if isinstance(thumbnails, list) and thumbnails:
        for item in reversed(thumbnails):
            url = item.get("url") if isinstance(item, dict) else None
            if isinstance(url, str) and url.startswith("http"):
                return url
    if fallback_yt_id:
        return f"https://i.ytimg.com/vi/{fallback_yt_id}/hqdefault.jpg"
    return ""


def _normalize_yt_entry(entry: dict[str, Any], album_name: str = "YouTube Music") -> dict[str, Any] | None:
    video_id = entry.get("id")
    if not video_id or not isinstance(video_id, str):
        url = entry.get("url") or ""
        m = re.search(r"(?:v=|youtu\.be/|shorts/)([A-Za-z0-9_-]{11})", url)
        if m:
            video_id = m.group(1)
    if not video_id or len(video_id) < 6:
        return None
    title = (entry.get("title") or "Untitled Track").strip()
    if title in ("[Deleted video]", "[Private video]"):
        return None
    artist = (
        entry.get("artist")
        or entry.get("uploader")
        or entry.get("channel")
        or "YouTube Music"
    ).strip()
    duration = int(entry.get("duration") or 0)
    artwork = _best_thumbnail(entry, fallback_yt_id=video_id)
    return {
        "id": f"yt_{video_id}",
        "service": "youtube",
        "title": title,
        "artist": artist,
        "album": album_name,
        "duration": duration,
        "artwork": artwork,
        "sourceId": video_id,
        "sourceUrl": f"https://music.youtube.com/watch?v={video_id}",
    }


def _normalize_sc_entry(entry: dict[str, Any], album_name: str = "SoundCloud") -> dict[str, Any] | None:
    url = entry.get("webpage_url") or entry.get("url") or ""
    if not url or not isinstance(url, str):
        return None
    if not url.startswith("http"):
        return None
    track_id = str(entry.get("id") or abs(hash(url)))
    title = (entry.get("title") or "Untitled Track").strip()
    artist = (entry.get("uploader") or entry.get("channel") or "SoundCloud").strip()
    duration = int(entry.get("duration") or 0)
    artwork = _best_thumbnail(entry)
    return {
        "id": f"sc_{track_id}",
        "service": "soundcloud",
        "title": title,
        "artist": artist,
        "album": album_name,
        "duration": duration,
        "artwork": artwork,
        "sourceId": track_id,
        "sourceUrl": url,
    }


def _search_youtube(query: str, limit: int) -> list[dict[str, Any]]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(f"ytsearch{limit}:{query}", download=False)
    entries = (info or {}).get("entries") or []
    tracks: list[dict[str, Any]] = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        norm = _normalize_yt_entry(entry, album_name="YouTube Music")
        if norm:
            tracks.append(norm)
    return tracks


def _search_soundcloud(query: str, limit: int) -> list[dict[str, Any]]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "skip_download": True,
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(f"scsearch{limit}:{query}", download=False)
    entries = (info or {}).get("entries") or []
    tracks: list[dict[str, Any]] = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        norm = _normalize_sc_entry(entry, album_name="SoundCloud")
        if norm:
            tracks.append(norm)
    return tracks


def _search_apple(query: str, limit: int) -> list[dict[str, Any]]:
    data: dict[str, Any] = {}
    for country in ("KR", "US"):
        resp = requests.get(
            "https://itunes.apple.com/search",
            params={
                "term": query,
                "media": "music",
                "entity": "song",
                "limit": limit,
                "country": country,
            },
            timeout=8,
            headers={"User-Agent": USER_AGENT},
        )
        resp.raise_for_status()
        data = resp.json()
        if data.get("results"):
            break
    tracks: list[dict[str, Any]] = []
    for item in data.get("results") or []:
        track_id = str(item.get("trackId") or "")
        if not track_id:
            continue
        art = item.get("artworkUrl100") or ""
        if art:
            art = art.replace("100x100bb", "600x600bb")
        tracks.append(
            {
                "id": f"apple_{track_id}",
                "service": "apple",
                "title": item.get("trackName") or "Untitled",
                "artist": item.get("artistName") or "Apple Music",
                "album": item.get("collectionName") or "Apple Music",
                "duration": int((item.get("trackTimeMillis") or 0) / 1000),
                "artwork": art,
                "sourceId": track_id,
                "sourceUrl": item.get("trackViewUrl") or "",
                "previewUrl": item.get("previewUrl") or "",
            }
        )
    return tracks


def _search_radio(query: str, limit: int) -> list[dict[str, Any]]:
    q_low = query.lower().strip()
    try:
        resp = requests.get(
            "https://de1.api.radio-browser.info/json/stations/search",
            params={
                "name": query,
                "limit": limit,
                "hidebroken": "true",
                "order": "clickcount",
                "reverse": "true",
            },
            timeout=6,
            headers={"User-Agent": "iPodClassicWeb/1.0"},
        )
        resp.raise_for_status()
        rows = resp.json()
        tracks: list[dict[str, Any]] = []
        for st in rows:
            stream_url = st.get("url_resolved") or st.get("url") or ""
            if not stream_url.startswith("http"):
                continue
            uid = st.get("stationuuid") or str(abs(hash(stream_url)))
            tags = (st.get("tags") or "").split(",")
            tag_label = ", ".join(t.strip().title() for t in tags[:2] if t.strip()) or "Live Radio"
            tracks.append(
                {
                    "id": f"radio_{uid[:16]}",
                    "service": "radio",
                    "title": (st.get("name") or "Radio Station").strip(),
                    "artist": st.get("country") or "Live Stream",
                    "album": tag_label,
                    "duration": 0,
                    "artwork": st.get("favicon") or "",
                    "sourceId": uid,
                    "sourceUrl": st.get("homepage") or stream_url,
                    "streamUrl": stream_url,
                }
            )
        if tracks:
            return tracks
    except Exception:
        pass

    matched = [
        st
        for st in CURATED_RADIO
        if not q_low
        or q_low in st["title"].lower()
        or q_low in st["artist"].lower()
        or q_low in st["album"].lower()
    ]
    return (matched or CURATED_RADIO)[:limit]


def _resolve_audio_url(service: str, key: str, force_refresh: bool = False) -> dict[str, Any]:
    cache_key = (service, key)
    now = time.time()
    if not force_refresh:
        with _cache_lock:
            cached = _stream_cache.get(cache_key)
            if cached and cached["expires_at"] > now:
                return cached

    target_url = f"https://www.youtube.com/watch?v={key}" if service == "youtube" else key
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "format": "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best",
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(target_url, download=False)

    stream_url = info.get("url")
    ext = info.get("ext") or "m4a"
    http_headers = info.get("http_headers") or {}
    if not stream_url:
        formats = info.get("formats") or []
        audio_only = [f for f in formats if f.get("acodec") != "none" and f.get("vcodec") == "none" and f.get("url")]
        if audio_only:
            chosen = audio_only[-1]
            stream_url = chosen["url"]
            ext = chosen.get("ext") or ext
            http_headers = chosen.get("http_headers") or http_headers
    if not stream_url:
        raise RuntimeError("오디오 스트림 URL을 찾을 수 없습니다.")

    mime_map = {
        "m4a": "audio/mp4",
        "mp4": "audio/mp4",
        "mp3": "audio/mpeg",
        "webm": "audio/webm",
        "opus": "audio/ogg",
        "ogg": "audio/ogg",
    }
    entry = {
        "url": stream_url,
        "mime": mime_map.get(ext, "audio/mpeg"),
        "headers": http_headers,
        "expires_at": now + CACHE_TTL_SECONDS,
    }
    with _cache_lock:
        _stream_cache[cache_key] = entry
    return entry


def _proxy_audio_stream(service: str, key: str) -> Response:
    range_header = request.headers.get("Range")
    for attempt in range(2):
        try:
            meta = _resolve_audio_url(service, key, force_refresh=(attempt == 1))
        except Exception as exc:
            return jsonify({"error": f"스트림 해석 실패: {exc}"}), 502

        headers = {"User-Agent": meta["headers"].get("User-Agent", USER_AGENT)}
        if range_header:
            headers["Range"] = range_header
        if "Referer" in meta["headers"]:
            headers["Referer"] = meta["headers"]["Referer"]

        try:
            upstream = requests.get(meta["url"], stream=True, headers=headers, timeout=15)
        except Exception as exc:
            if attempt == 0:
                continue
            return jsonify({"error": f"업스트림 연결 실패: {exc}"}), 502

        if upstream.status_code in (401, 403, 410) and attempt == 0:
            upstream.close()
            with _cache_lock:
                _stream_cache.pop((service, key), None)
            continue

        if upstream.status_code >= 400:
            status = upstream.status_code
            upstream.close()
            return jsonify({"error": f"오디오 서버 오류 ({status})"}), status

        content_type = upstream.headers.get("Content-Type") or meta["mime"]
        resp_headers = {
            "Content-Type": content_type,
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-store",
        }
        if "Content-Range" in upstream.headers:
            resp_headers["Content-Range"] = upstream.headers["Content-Range"]
        if "Content-Length" in upstream.headers:
            resp_headers["Content-Length"] = upstream.headers["Content-Length"]

        def generate():
            try:
                for chunk in upstream.iter_content(chunk_size=64 * 1024):
                    if chunk:
                        yield chunk
            finally:
                upstream.close()

        return Response(generate(), status=upstream.status_code, headers=resp_headers)

    return jsonify({"error": "오디오 스트림을 가져오지 못했습니다."}), 502


def _import_spotify(url: str) -> dict[str, Any]:
    m = re.search(r"open\.spotify\.com/(?:intl-[a-z-]+/)?(track|album|playlist)/([A-Za-z0-9]+)", url)
    if not m:
        raise ValueError("지원되는 Spotify 트랙/앨범/플레이리스트 URL이 아닙니다.")
    kind, sp_id = m.group(1), m.group(2)
    embed_url = f"https://open.spotify.com/embed/{kind}/{sp_id}"
    resp = requests.get(embed_url, headers={"User-Agent": USER_AGENT}, timeout=10)
    resp.raise_for_status()
    html = resp.text

    playlist_name = f"Spotify {kind.title()}"
    artwork = ""
    tracks: list[dict[str, Any]] = []

    match = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.DOTALL)
    if match:
        data = json.loads(match.group(1))
        entity = (
            data.get("props", {})
            .get("pageProps", {})
            .get("state", {})
            .get("data", {})
            .get("entity", {})
        )
        if entity:
            playlist_name = entity.get("name") or entity.get("title") or playlist_name
            cover_sources = (
                entity.get("coverArt", {}).get("sources")
                or entity.get("visualIdentity", {}).get("image")
                or []
            )
            if cover_sources and isinstance(cover_sources, list):
                artwork = cover_sources[0].get("url") or ""

            track_list = entity.get("trackList") or []
            if kind == "track" and not track_list:
                artists = entity.get("artists") or []
                artist_name = ", ".join(a.get("name", "") for a in artists if a.get("name")) or entity.get("subtitle") or "Spotify"
                tracks.append(
                    {
                        "id": f"sp_{sp_id}",
                        "service": "spotify",
                        "title": entity.get("name") or entity.get("title") or "Spotify Track",
                        "artist": artist_name,
                        "album": playlist_name,
                        "duration": int((entity.get("duration") or 0) / 1000),
                        "artwork": artwork,
                        "sourceId": sp_id,
                        "sourceUrl": f"https://open.spotify.com/track/{sp_id}",
                        "previewUrl": (entity.get("audioPreview") or {}).get("url") or "",
                    }
                )
            else:
                for idx, item in enumerate(track_list[:50]):
                    uri = item.get("uri") or ""
                    item_id = uri.split(":")[-1] if ":" in uri else f"{sp_id}_{idx}"
                    title = (item.get("title") or "Untitled").strip()
                    subtitle = (item.get("subtitle") or "Spotify").replace("\xa0", " ").strip()
                    duration = int((item.get("duration") or 0) / 1000)
                    preview_url = (item.get("audioPreview") or {}).get("url") or ""
                    tracks.append(
                        {
                            "id": f"sp_{item_id}",
                            "service": "spotify",
                            "title": title,
                            "artist": subtitle,
                            "album": playlist_name,
                            "duration": duration,
                            "artwork": artwork,
                            "sourceId": item_id,
                            "sourceUrl": f"https://open.spotify.com/track/{item_id}" if ":" in uri else url,
                            "previewUrl": preview_url,
                        }
                    )

    if not tracks:
        oembed = requests.get(
            "https://open.spotify.com/oembed",
            params={"url": url},
            timeout=8,
            headers={"User-Agent": USER_AGENT},
        )
        if oembed.ok:
            oe = oembed.json()
            title = oe.get("title") or "Spotify Track"
            tracks.append(
                {
                    "id": f"sp_{sp_id}",
                    "service": "spotify",
                    "title": title,
                    "artist": "Spotify",
                    "album": title,
                    "duration": 0,
                    "artwork": oe.get("thumbnail_url") or artwork,
                    "sourceId": sp_id,
                    "sourceUrl": url,
                }
            )
            playlist_name = title

    return {"service": "spotify", "playlistName": playlist_name, "tracks": tracks}


def _import_apple(url: str) -> dict[str, Any]:
    parsed = urlparse(url)
    qs = parse_qs(parsed.query)
    lookup_id = None
    if "i" in qs and qs["i"]:
        lookup_id = qs["i"][0]
    else:
        nums = re.findall(r"/(\d{6,})", parsed.path)
        if nums:
            lookup_id = nums[-1]
    if not lookup_id:
        raise ValueError("Apple Music URL에서 곡/앨범 ID를 찾을 수 없습니다.")

    results: list[dict[str, Any]] = []
    for country in ("KR", "US"):
        resp = requests.get(
            "https://itunes.apple.com/lookup",
            params={"id": lookup_id, "entity": "song", "country": country},
            timeout=8,
            headers={"User-Agent": USER_AGENT},
        )
        resp.raise_for_status()
        results = resp.json().get("results") or []
        if results:
            break
    playlist_name = "Apple Music"
    tracks: list[dict[str, Any]] = []
    for item in results:
        if item.get("wrapperType") == "collection":
            playlist_name = item.get("collectionName") or playlist_name
            continue
        if item.get("wrapperType") == "track" or item.get("kind") == "song":
            track_id = str(item.get("trackId") or "")
            art = (item.get("artworkUrl100") or "").replace("100x100bb", "600x600bb")
            tracks.append(
                {
                    "id": f"apple_{track_id}",
                    "service": "apple",
                    "title": item.get("trackName") or "Untitled",
                    "artist": item.get("artistName") or "Apple Music",
                    "album": item.get("collectionName") or playlist_name,
                    "duration": int((item.get("trackTimeMillis") or 0) / 1000),
                    "artwork": art,
                    "sourceId": track_id,
                    "sourceUrl": item.get("trackViewUrl") or url,
                    "previewUrl": item.get("previewUrl") or "",
                }
            )
    if not tracks:
        raise ValueError("해당 Apple Music 항목의 트랙 정보를 찾지 못했습니다.")
    if playlist_name == "Apple Music" and len(tracks) == 1:
        playlist_name = tracks[0]["album"]
    return {"service": "apple", "playlistName": playlist_name, "tracks": tracks[:50]}


def _import_yt_or_sc(url: str, service: str) -> dict[str, Any]:
    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": "in_playlist",
        "skip_download": True,
        "playlistend": 50,
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)
    if not info:
        raise ValueError("링크에서 음악 정보를 추출할 수 없습니다.")

    playlist_name = info.get("title") or ("YouTube Music" if service == "youtube" else "SoundCloud")
    entries = info.get("entries")
    tracks: list[dict[str, Any]] = []
    if entries is not None:
        for entry in list(entries)[:50]:
            if not isinstance(entry, dict):
                continue
            norm = (
                _normalize_yt_entry(entry, album_name=playlist_name)
                if service == "youtube"
                else _normalize_sc_entry(entry, album_name=playlist_name)
            )
            if norm:
                tracks.append(norm)
    else:
        norm = (
            _normalize_yt_entry(info, album_name=playlist_name)
            if service == "youtube"
            else _normalize_sc_entry(info, album_name=playlist_name)
        )
        if norm:
            tracks.append(norm)

    if not tracks:
        raise ValueError("가져올 수 있는 트랙이 없습니다.")
    return {"service": service, "playlistName": playlist_name, "tracks": tracks}


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify(
        {
            "status": "ok",
            "ytdlp": yt_dlp.version.__version__,
            "services": ["youtube", "soundcloud", "spotify", "apple", "radio", "local"],
        }
    )


@app.route("/api/search", methods=["GET"])
def search():
    service = (request.args.get("service") or "youtube").lower().strip()
    query = (request.args.get("q") or "").strip()
    try:
        limit = max(1, min(30, int(request.args.get("limit") or "15")))
    except ValueError:
        limit = 15

    if not query and service != "radio":
        return jsonify({"tracks": []})

    try:
        if service == "youtube":
            tracks = _search_youtube(query, limit)
        elif service == "soundcloud":
            tracks = _search_soundcloud(query, limit)
        elif service == "apple":
            tracks = _search_apple(query, limit)
        elif service == "radio":
            tracks = _search_radio(query, limit)
        else:
            return jsonify({"error": f"지원하지 않는 검색 서비스입니다: {service}"}), 400
        return jsonify({"service": service, "query": query, "tracks": tracks})
    except Exception as exc:
        return jsonify({"error": f"검색 중 오류 발생: {exc}"}), 500


@app.route("/api/import-url", methods=["POST"])
def import_url():
    body = request.get_json(silent=True) or {}
    raw_url = (body.get("url") or "").strip()
    if not raw_url:
        return jsonify({"error": "URL을 입력해주세요."}), 400

    lower = raw_url.lower()
    try:
        if "spotify.com" in lower:
            result = _import_spotify(raw_url)
        elif "music.apple.com" in lower:
            result = _import_apple(raw_url)
        elif "soundcloud.com" in lower:
            result = _import_yt_or_sc(raw_url, "soundcloud")
        elif "youtube.com" in lower or "youtu.be" in lower:
            result = _import_yt_or_sc(raw_url, "youtube")
        else:
            return jsonify(
                {"error": "YouTube Music, YouTube, Spotify, SoundCloud, Apple Music URL을 지원합니다."}
            ), 400
        return jsonify(result)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/api/yt-audio/<video_id>", methods=["GET"])
def yt_audio(video_id: str):
    if not re.fullmatch(r"[A-Za-z0-9_-]{6,20}", video_id):
        return jsonify({"error": "유효하지 않은 YouTube Video ID"}), 400
    return _proxy_audio_stream("youtube", video_id)


@app.route("/api/sc-audio", methods=["GET"])
def sc_audio():
    encoded_url = request.args.get("url") or ""
    target_url = unquote(encoded_url).strip()
    if not target_url.startswith("http") or "soundcloud.com" not in target_url.lower():
        return jsonify({"error": "유효하지 않은 SoundCloud URL"}), 400
    return _proxy_audio_stream("soundcloud", target_url)


@app.route("/api/resolve-bridge", methods=["POST"])
def resolve_bridge():
    body = request.get_json(silent=True) or {}
    title = (body.get("title") or "").strip()
    artist = (body.get("artist") or "").strip()
    if not title:
        return jsonify({"error": "곡 제목이 필요합니다."}), 400
    query = f"{artist} {title} official audio".strip()
    try:
        tracks = _search_youtube(query, 1)
        if not tracks:
            tracks = _search_youtube(f"{artist} {title}".strip(), 1)
        if not tracks:
            return jsonify({"error": "일치하는 YouTube Music 트랙을 찾지 못했습니다."}), 404
        best = tracks[0]
        return jsonify(
            {
                "videoId": best["sourceId"],
                "sourceUrl": best["sourceUrl"],
                "duration": best["duration"],
                "artwork": best["artwork"],
            }
        )
    except Exception as exc:
        return jsonify({"error": f"브릿지 검색 실패: {exc}"}), 500


@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def serve_spa(path: str):
    if path.startswith("api/"):
        return jsonify({"error": "Not Found"}), 404
    if os.path.isdir(DIST_DIR):
        full_path = os.path.join(DIST_DIR, path)
        if path and os.path.isfile(full_path):
            return send_from_directory(DIST_DIR, path)
        index_path = os.path.join(DIST_DIR, "index.html")
        if os.path.isfile(index_path):
            return send_from_directory(DIST_DIR, "index.html")
    return Response(
        "<h1>iPod Classic Web Player</h1><p>프론트엔드 빌드가 필요합니다. <code>npm run build</code>를 실행하세요.</p>",
        status=200,
        mimetype="text/html",
    )


if __name__ == "__main__":
    print(f"iPod Classic Multi-Streaming Server running at http://127.0.0.1:{PORT}")
    app.run(host="127.0.0.1", port=PORT, threaded=True, debug=False)
