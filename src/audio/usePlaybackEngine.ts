import { useCallback, useEffect, useRef, useState } from 'react';
import type { EQPreset, IPodSettings, PlaybackState, Track } from '../types/music';

interface YTPlayer {
  loadVideoById: (id: string) => void;
  cueVideoById: (id: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (vol: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        elementId: string,
        config: {
          height: string | number;
          width: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: () => void;
            onStateChange?: (e: { data: number }) => void;
            onError?: (e: { data: number }) => void;
          };
        },
      ) => YTPlayer;
      PlayerState: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const EQ_GAINS: Record<EQPreset, [number, number, number]> = {
  flat: [0, 0, 0],
  bass: [7, -1, 1],
  acoustic: [3, 2, 4],
  electronic: [6, -2, 5],
  'late-night': [-4, 2, -3],
};

function ensureYouTubeApi(): Promise<void> {
  return new Promise((resolve) => {
    if (window.YT && window.YT.Player) {
      resolve();
      return;
    }
    const existing = document.getElementById('yt-iframe-api-script');
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevCallback === 'function') prevCallback();
      resolve();
    };
    if (!existing) {
      const script = document.createElement('script');
      script.id = 'yt-iframe-api-script';
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });
}

interface UsePlaybackEngineOptions {
  settings: IPodSettings;
  backendOnline?: boolean;
  onTrackBridged?: (trackId: string, bridgedVideoId: string) => void;
}

export function usePlaybackEngine({
  settings,
  backendOnline = false,
  onTrackBridged,
}: UsePlaybackEngineOptions) {
  const [state, setState] = useState<PlaybackState>({
    currentTrack: null,
    queue: [],
    queueIndex: -1,
    isPlaying: false,
    isBuffering: false,
    isBridging: false,
    bridgeLabel: null,
    currentTime: 0,
    duration: 0,
    error: null,
    activeEngine: 'none',
    usingFallbackAudio: false,
  });

  const stateRef = useRef(state);
  stateRef.current = state;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const backendOnlineRef = useRef(backendOnline);
  backendOnlineRef.current = backendOnline;

  const onTrackBridgedRef = useRef(onTrackBridged);
  onTrackBridgedRef.current = onTrackBridged;

  const ytPlayerRef = useRef<YTPlayer | null>(null);
  const ytReadyRef = useRef(false);
  const pendingYtIdRef = useRef<string | null>(null);
  const activeYtIdRef = useRef<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const eqFiltersRef = useRef<{
    low: BiquadFilterNode;
    mid: BiquadFilterNode;
    high: BiquadFilterNode;
    gain: GainNode;
  } | null>(null);
  const audioSourceConnectedRef = useRef(false);
  const activePlayTokenRef = useRef(0);

  const playNextRef = useRef<() => void>(() => {});

  // Apply EQ changes immediately to Web Audio filters
  useEffect(() => {
    const filters = eqFiltersRef.current;
    if (!filters) return;
    const [low, mid, high] = EQ_GAINS[settings.eqPreset] || [0, 0, 0];
    filters.low.gain.value = low;
    filters.mid.gain.value = mid;
    filters.high.gain.value = high;
  }, [settings.eqPreset]);

  // Apply volume changes immediately
  useEffect(() => {
    const vol = Math.max(0, Math.min(1, settings.volume));
    if (audioRef.current) {
      audioRef.current.volume = vol;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.setVolume(Math.round(vol * 100));
      } catch {
        // ignore
      }
    }
  }, [settings.volume]);

  const stopAllEngines = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.stopVideo();
      } catch {
        // ignore
      }
    }
  }, []);

  const ensureHtmlAudioEq = useCallback((el: HTMLAudioElement, allowCorsEq: boolean) => {
    if (!allowCorsEq) return;
    if (audioSourceConnectedRef.current) {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(el);
      const low = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 120;
      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1000;
      mid.Q.value = 1.0;
      const high = ctx.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 8000;
      const gain = ctx.createGain();
      const [lg, mg, hg] = EQ_GAINS[settingsRef.current.eqPreset] || [0, 0, 0];
      low.gain.value = lg;
      mid.gain.value = mg;
      high.gain.value = hg;

      source.connect(low);
      low.connect(mid);
      mid.connect(high);
      high.connect(gain);
      gain.connect(ctx.destination);

      audioCtxRef.current = ctx;
      eqFiltersRef.current = { low, mid, high, gain };
      audioSourceConnectedRef.current = true;
    } catch {
      // If browser rejects MediaElementSource, plain HTML5 audio still plays cleanly
    }
  }, []);

  const startHtmlAudio = useCallback(
    async (src: string, useCorsEq: boolean, token: number, fallbackLabel?: string) => {
      if (token !== activePlayTokenRef.current) return;
      const el = audioRef.current;
      if (!el) return;

      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          ytPlayerRef.current.stopVideo();
        } catch {
          // ignore
        }
      }

      if (useCorsEq && !audioSourceConnectedRef.current) {
        el.crossOrigin = 'anonymous';
        ensureHtmlAudioEq(el, true);
      } else if (!useCorsEq && !audioSourceConnectedRef.current) {
        el.removeAttribute('crossorigin');
      }

      el.src = src;
      el.volume = Math.max(0, Math.min(1, settingsRef.current.volume));
      el.currentTime = 0;

      setState((prev) => ({
        ...prev,
        activeEngine: 'html-audio',
        isBuffering: true,
        isBridging: false,
        usingFallbackAudio: Boolean(fallbackLabel),
        bridgeLabel: fallbackLabel ?? prev.bridgeLabel,
        error: null,
      }));

      try {
        await el.play();
        if (token !== activePlayTokenRef.current) return;
        setState((prev) => ({
          ...prev,
          isPlaying: true,
          isBuffering: false,
        }));
      } catch (err) {
        if (token !== activePlayTokenRef.current) return;
        const msg = err instanceof Error ? err.message : '오디오 재생에 실패했습니다.';
        setState((prev) => ({
          ...prev,
          isPlaying: false,
          isBuffering: false,
          error: msg.includes('interact') ? '클릭 휠의 재생 버튼을 한 번 더 눌러주세요.' : msg,
        }));
      }
    },
    [ensureHtmlAudioEq],
  );

  // Create hidden HTML5 audio element once
  useEffect(() => {
    const el = new Audio();
    el.preload = 'auto';
    audioRef.current = el;

    const onTimeUpdate = () => {
      if (stateRef.current.activeEngine !== 'html-audio') return;
      setState((prev) => ({
        ...prev,
        currentTime: el.currentTime || 0,
        duration:
          Number.isFinite(el.duration) && el.duration > 0
            ? el.duration
            : prev.currentTrack?.duration || 0,
      }));
    };
    const onWaiting = () => {
      if (stateRef.current.activeEngine !== 'html-audio') return;
      setState((prev) => ({ ...prev, isBuffering: true }));
    };
    const onPlaying = () => {
      if (stateRef.current.activeEngine !== 'html-audio') return;
      setState((prev) => ({ ...prev, isPlaying: true, isBuffering: false, error: null }));
    };
    const onPause = () => {
      if (stateRef.current.activeEngine !== 'html-audio') return;
      setState((prev) => ({ ...prev, isPlaying: false }));
    };
    const onEnded = () => {
      if (stateRef.current.activeEngine !== 'html-audio') return;
      if (settingsRef.current.repeat === 'one') {
        el.currentTime = 0;
        el.play().catch(() => {});
      } else {
        playNextRef.current();
      }
    };
    const onError = () => {
      if (stateRef.current.activeEngine !== 'html-audio') return;
      const track = stateRef.current.currentTrack;
      if (!track) return;
      setState((prev) => ({
        ...prev,
        isPlaying: false,
        isBuffering: false,
        error: '스트림을 재생할 수 없습니다. 다른 곡을 선택하거나 네트워크 상태를 확인하세요.',
      }));
    };

    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('waiting', onWaiting);
    el.addEventListener('playing', onPlaying);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onError);

    return () => {
      el.pause();
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('waiting', onWaiting);
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', onError);
    };
  }, []);

  // Initialize YouTube IFrame Player once
  useEffect(() => {
    let cancelled = false;
    ensureYouTubeApi().then(() => {
      if (cancelled || ytPlayerRef.current || !window.YT) return;
      const hostEl = document.getElementById('yt-ipod-player');
      if (!hostEl) return;

      ytPlayerRef.current = new window.YT.Player('yt-ipod-player', {
        height: 180,
        width: 320,
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            ytReadyRef.current = true;
            try {
              ytPlayerRef.current?.setVolume(Math.round(settingsRef.current.volume * 100));
            } catch {
              // ignore
            }
            if (pendingYtIdRef.current) {
              const id = pendingYtIdRef.current;
              pendingYtIdRef.current = null;
              activeYtIdRef.current = id;
              ytPlayerRef.current?.loadVideoById(id);
            }
          },
          onStateChange: (event) => {
            if (stateRef.current.activeEngine !== 'youtube-iframe') return;
            const PS = window.YT?.PlayerState;
            if (!PS) return;
            if (event.data === PS.PLAYING) {
              setState((prev) => ({
                ...prev,
                isPlaying: true,
                isBuffering: false,
                isBridging: false,
                error: null,
              }));
            } else if (event.data === PS.PAUSED) {
              setState((prev) => ({ ...prev, isPlaying: false, isBuffering: false }));
            } else if (event.data === PS.BUFFERING) {
              setState((prev) => ({ ...prev, isBuffering: true }));
            } else if (event.data === PS.ENDED) {
              if (settingsRef.current.repeat === 'one') {
                ytPlayerRef.current?.seekTo(0, true);
                ytPlayerRef.current?.playVideo();
              } else {
                playNextRef.current();
              }
            }
          },
          onError: () => {
            if (stateRef.current.activeEngine !== 'youtube-iframe') return;
            const fallbackId = activeYtIdRef.current;
            if (fallbackId && backendOnlineRef.current) {
              const token = activePlayTokenRef.current;
              startHtmlAudio(`/api/yt-audio/${fallbackId}`, true, token, 'YT 오디오 폴백');
            } else {
              setState((prev) => ({
                ...prev,
                isPlaying: false,
                isBuffering: false,
                error: '이 영상은 외부 재생이 제한된 트랙입니다. 다른 곡을 선택해 주세요.',
              }));
            }
          },
        },
      });
    });

    return () => {
      cancelled = true;
    };
  }, [startHtmlAudio]);

  // Poll YouTube IFrame time while active
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (stateRef.current.activeEngine !== 'youtube-iframe') return;
      const p = ytPlayerRef.current;
      if (!p || !ytReadyRef.current || !stateRef.current.isPlaying) return;
      try {
        const cur = p.getCurrentTime() || 0;
        const dur = p.getDuration() || 0;
        setState((prev) => ({
          ...prev,
          currentTime: cur,
          duration: dur > 0 ? dur : prev.currentTrack?.duration || 0,
        }));
      } catch {
        // ignore
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  const playYouTubeId = useCallback(
    (videoId: string, token: number, bridgeLabel: string | null = null) => {
      if (token !== activePlayTokenRef.current) return;
      if (audioRef.current) {
        audioRef.current.pause();
      }
      activeYtIdRef.current = videoId;
      setState((prev) => ({
        ...prev,
        activeEngine: 'youtube-iframe',
        isPlaying: true,
        isBuffering: true,
        isBridging: false,
        usingFallbackAudio: false,
        bridgeLabel,
        error: null,
      }));
      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          ytPlayerRef.current.setVolume(Math.round(settingsRef.current.volume * 100));
          ytPlayerRef.current.loadVideoById(videoId);
        } catch {
          startHtmlAudio(`/api/yt-audio/${videoId}`, true, token, 'YT 오디오 폴백');
        }
      } else {
        pendingYtIdRef.current = videoId;
      }
    },
    [startHtmlAudio],
  );

  const playTrackInternal = useCallback(
    async (track: Track, newQueue?: Track[], newIndex?: number) => {
      const token = ++activePlayTokenRef.current;
      stopAllEngines();

      setState((prev) => ({
        ...prev,
        currentTrack: track,
        queue: newQueue ?? prev.queue,
        queueIndex: newIndex ?? prev.queueIndex,
        currentTime: 0,
        duration: track.duration || 0,
        isPlaying: false,
        isBuffering: true,
        isBridging: false,
        bridgeLabel: null,
        usingFallbackAudio: false,
        error: null,
      }));

      // Local file
      if (track.service === 'local' && track.streamUrl) {
        await startHtmlAudio(track.streamUrl, true, token);
        return;
      }

      // Live Radio (do not force CORS so third-party streams always work)
      if (track.service === 'radio' && track.streamUrl) {
        await startHtmlAudio(track.streamUrl, false, token);
        return;
      }

      // Direct YouTube Music / YouTube
      if (track.service === 'youtube') {
        playYouTubeId(track.sourceId, token, null);
        return;
      }

      // SoundCloud via backend audio proxy
      if (track.service === 'soundcloud' && track.sourceUrl) {
        if (!backendOnlineRef.current) {
          setState((prev) => ({
            ...prev,
            isBuffering: false,
            error: 'SoundCloud 스트리밍은 로컬 서버(start_ipod.bat)에서 사용할 수 있습니다.',
          }));
          return;
        }
        await startHtmlAudio(
          `/api/sc-audio?url=${encodeURIComponent(track.sourceUrl)}`,
          true,
          token,
        );
        return;
      }

      // Spotify / Apple Music: Bridge to full YouTube Music track when local backend is online
      const shouldBridge =
        backendOnlineRef.current &&
        ((track.service === 'spotify' && settingsRef.current.spotifyBridgeEnabled) ||
          (track.service === 'apple' && settingsRef.current.appleFullTrackBridge));

      if (shouldBridge) {
        const label =
          track.service === 'spotify' ? 'Spotify → YT Bridge' : 'Apple → YT Bridge';
        if (track.bridgedVideoId) {
          playYouTubeId(track.bridgedVideoId, token, label);
          return;
        }
        setState((prev) => ({ ...prev, isBridging: true, bridgeLabel: label }));
        try {
          const resp = await fetch('/api/resolve-bridge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: track.title, artist: track.artist }),
          });
          if (token !== activePlayTokenRef.current) return;
          if (!resp.ok) throw new Error('브릿지 검색 실패');
          const data = (await resp.json()) as { videoId: string };
          if (data.videoId) {
            onTrackBridgedRef.current?.(track.id, data.videoId);
            playYouTubeId(data.videoId, token, label);
            return;
          }
        } catch {
          if (token !== activePlayTokenRef.current) return;
          if (track.previewUrl) {
            await startHtmlAudio(track.previewUrl, false, token, '30초 미리듣기');
            return;
          }
          setState((prev) => ({
            ...prev,
            isBridging: false,
            isBuffering: false,
            error: '전곡 브릿지를 연결하지 못했습니다. 백엔드 서버 상태를 확인하세요.',
          }));
          return;
        }
      }

      // Fallback preview URL (Apple Music / Spotify 30s)
      if (track.previewUrl) {
        await startHtmlAudio(track.previewUrl, false, token, '30초 미리듣기');
        return;
      }

      setState((prev) => ({
        ...prev,
        isBuffering: false,
        error: '재생 가능한 오디오 소스가 없습니다.',
      }));
    },
    [playYouTubeId, startHtmlAudio, stopAllEngines],
  );

  const playTrack = useCallback(
    (track: Track, queueList?: Track[]) => {
      const q = queueList && queueList.length > 0 ? queueList : stateRef.current.queue;
      const idx = q.findIndex((item) => item.id === track.id);
      if (idx >= 0) {
        playTrackInternal(track, q, idx);
      } else {
        const nextQueue = [track, ...q];
        playTrackInternal(track, nextQueue, 0);
      }
    },
    [playTrackInternal],
  );

  const togglePlayPause = useCallback(() => {
    const s = stateRef.current;
    if (!s.currentTrack) {
      if (s.queue.length > 0) {
        playTrackInternal(s.queue[0], s.queue, 0);
      }
      return;
    }
    if (s.activeEngine === 'youtube-iframe' && ytPlayerRef.current && ytReadyRef.current) {
      if (s.isPlaying) {
        ytPlayerRef.current.pauseVideo();
      } else {
        ytPlayerRef.current.playVideo();
      }
    } else if (s.activeEngine === 'html-audio' && audioRef.current) {
      if (s.isPlaying) {
        audioRef.current.pause();
      } else {
        audioRef.current.play().catch(() => {});
      }
    } else {
      playTrackInternal(s.currentTrack, s.queue, s.queueIndex);
    }
  }, [playTrackInternal]);

  const playNext = useCallback(() => {
    const s = stateRef.current;
    if (s.queue.length === 0) return;
    if (settingsRef.current.shuffle && s.queue.length > 1) {
      let nextIdx = s.queueIndex;
      while (nextIdx === s.queueIndex) {
        nextIdx = Math.floor(Math.random() * s.queue.length);
      }
      playTrackInternal(s.queue[nextIdx], s.queue, nextIdx);
      return;
    }
    const nextIdx = s.queueIndex + 1;
    if (nextIdx >= s.queue.length) {
      if (settingsRef.current.repeat === 'all') {
        playTrackInternal(s.queue[0], s.queue, 0);
      } else {
        stopAllEngines();
        setState((prev) => ({ ...prev, isPlaying: false, currentTime: 0 }));
      }
    } else {
      playTrackInternal(s.queue[nextIdx], s.queue, nextIdx);
    }
  }, [playTrackInternal, stopAllEngines]);

  playNextRef.current = playNext;

  const playPrev = useCallback(() => {
    const s = stateRef.current;
    if (s.queue.length === 0) return;
    if (s.currentTime > 3 && s.currentTrack?.service !== 'radio') {
      if (s.activeEngine === 'youtube-iframe' && ytPlayerRef.current && ytReadyRef.current) {
        ytPlayerRef.current.seekTo(0, true);
      } else if (audioRef.current) {
        audioRef.current.currentTime = 0;
      }
      setState((prev) => ({ ...prev, currentTime: 0 }));
      return;
    }
    const prevIdx = s.queueIndex <= 0 ? s.queue.length - 1 : s.queueIndex - 1;
    playTrackInternal(s.queue[prevIdx], s.queue, prevIdx);
  }, [playTrackInternal]);

  const seekTo = useCallback((seconds: number) => {
    const s = stateRef.current;
    if (!s.currentTrack || s.currentTrack.service === 'radio') return;
    const clamped = Math.max(0, Math.min(s.duration || seconds, seconds));
    if (s.activeEngine === 'youtube-iframe' && ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.seekTo(clamped, true);
    } else if (audioRef.current) {
      audioRef.current.currentTime = clamped;
    }
    setState((prev) => ({ ...prev, currentTime: clamped }));
  }, []);

  const setQueue = useCallback((tracks: Track[]) => {
    setState((prev) => {
      const idx = prev.currentTrack
        ? tracks.findIndex((t) => t.id === prev.currentTrack!.id)
        : -1;
      return { ...prev, queue: tracks, queueIndex: idx };
    });
  }, []);

  return {
    playback: state,
    playTrack,
    togglePlayPause,
    playNext,
    playPrev,
    seekTo,
    setQueue,
  };
}
