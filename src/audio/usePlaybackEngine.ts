import { useCallback, useEffect, useRef, useState } from 'react';
import type { EQPreset, IPodSettings, PlaybackState, Track } from '../types/music';
import { nativeBridge } from '../services/nativeBridge';

interface YTPlayer {
  loadVideoById: (arg: string | { videoId: string; startSeconds?: number }) => void;
  cueVideoById: (id: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState?: () => number;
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
          videoId?: string;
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
  const ytCreatingRef = useRef(false);
  const ytReadyRef = useRef(false);
  const pendingYtIdRef = useRef<string | null>(null);
  const activeYtIdRef = useRef<string | null>(null);

  // Dual audio elements:
  // - corsAudioRef: permanently wired to Web Audio 3-band EQ + GainNode (real volume on iOS Safari!)
  // - plainAudioRef: fallback for external radio stations lacking CORS headers
  const corsAudioRef = useRef<HTMLAudioElement | null>(null);
  const plainAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioElRef = useRef<HTMLAudioElement | null>(null);
  const corsFallbackUsedRef = useRef(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const eqFiltersRef = useRef<{
    low: BiquadFilterNode;
    mid: BiquadFilterNode;
    high: BiquadFilterNode;
    gain: GainNode;
  } | null>(null);
  const audioSourceConnectedRef = useRef(false);
  const activePlayTokenRef = useRef(0);
  const userPausedRef = useRef(false);
  const resumeWatchdogRef = useRef<number | null>(null);
  const bgResumeTimerRef = useRef<number | null>(null);

  const clearResumeWatchdog = useCallback(() => {
    if (resumeWatchdogRef.current !== null) {
      window.clearTimeout(resumeWatchdogRef.current);
      resumeWatchdogRef.current = null;
    }
    if (bgResumeTimerRef.current !== null) {
      window.clearTimeout(bgResumeTimerRef.current);
      bgResumeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended' && stateRef.current.isPlaying) {
          audioCtxRef.current.resume().catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearResumeWatchdog();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clearResumeWatchdog]);

  const playNextRef = useRef<() => void>(() => {});
  const lastSystemVolumeRef = useRef<number>(-1);

  // Perceptual volume curve + smooth GainNode ramp (and real OS main volume inside native shell!)
  const applyVolume = useCallback((vol: number) => {
    const v = Math.max(0, Math.min(1, vol));
    const isMuted = v <= 0.001;

    if (nativeBridge.isNative()) {
      // Delegate master volume to iOS MPVolumeView / Android AudioManager only when it actually
      // changes (avoids re-forcing the OS volume on every track start and native echo loops)
      if (Math.abs(v - lastSystemVolumeRef.current) > 0.005) {
        lastSystemVolumeRef.current = v;
        nativeBridge.setSystemVolume(v);
      }
      if (eqFiltersRef.current && audioCtxRef.current) {
        if (audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        eqFiltersRef.current.gain.gain.value = isMuted ? 0 : 1;
      }
      if (corsAudioRef.current) {
        corsAudioRef.current.volume = 1;
        corsAudioRef.current.muted = isMuted;
      }
      if (plainAudioRef.current) {
        plainAudioRef.current.volume = 1;
        plainAudioRef.current.muted = isMuted;
      }
      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          if (isMuted) {
            ytPlayerRef.current.mute();
          } else {
            ytPlayerRef.current.unMute();
            ytPlayerRef.current.setVolume(100);
          }
        } catch {
          // ignore
        }
      }
      return;
    }

    const gainVal = isMuted ? 0 : Math.pow(v, 1.5);

    if (eqFiltersRef.current && audioCtxRef.current) {
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      try {
        eqFiltersRef.current.gain.gain.setTargetAtTime(
          gainVal,
          audioCtxRef.current.currentTime,
          0.015,
        );
      } catch {
        eqFiltersRef.current.gain.gain.value = gainVal;
      }
      if (corsAudioRef.current) {
        corsAudioRef.current.volume = 1;
        corsAudioRef.current.muted = isMuted;
      }
    } else if (corsAudioRef.current) {
      corsAudioRef.current.volume = v;
      corsAudioRef.current.muted = isMuted;
    }

    if (plainAudioRef.current) {
      plainAudioRef.current.volume = v;
      plainAudioRef.current.muted = isMuted;
    }

    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        if (isMuted) {
          ytPlayerRef.current.mute();
          ytPlayerRef.current.setVolume(0);
        } else {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(Math.round(v * 100));
        }
      } catch {
        // ignore
      }
    }
  }, []);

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
    applyVolume(settings.volume);
  }, [applyVolume, settings.volume]);

  const stopAllEngines = useCallback(() => {
    for (const el of [corsAudioRef.current, plainAudioRef.current]) {
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
    }
    activeAudioElRef.current = null;
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.stopVideo();
      } catch {
        // ignore
      }
    }
  }, []);

  const ensureCorsAudioGraph = useCallback((el: HTMLAudioElement) => {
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
      const v = Math.max(0, Math.min(1, settingsRef.current.volume));
      gain.gain.value = v <= 0.001 ? 0 : Math.pow(v, 1.5);

      source.connect(low);
      low.connect(mid);
      mid.connect(high);
      high.connect(gain);
      gain.connect(ctx.destination);

      audioCtxRef.current = ctx;
      eqFiltersRef.current = { low, mid, high, gain };
      audioSourceConnectedRef.current = true;
      el.volume = 1;
    } catch {
      // Fallback: plain element volume control still works on Android/Desktop
    }
  }, []);

  const startHtmlAudio = useCallback(
    async (
      src: string,
      useCorsEq: boolean,
      token: number,
      fallbackLabel?: string,
      isRetryPlain = false,
      isYtAudioFallback = false,
    ) => {
      if (token !== activePlayTokenRef.current) return;
      const targetEl = useCorsEq ? corsAudioRef.current : plainAudioRef.current;
      const otherEl = useCorsEq ? plainAudioRef.current : corsAudioRef.current;
      if (!targetEl) return;

      if (otherEl) {
        otherEl.pause();
        otherEl.removeAttribute('src');
        otherEl.load();
      }
      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          ytPlayerRef.current.stopVideo();
        } catch {
          // ignore
        }
      }

      if (useCorsEq) {
        ensureCorsAudioGraph(targetEl);
      }
      corsFallbackUsedRef.current = isRetryPlain;
      activeAudioElRef.current = targetEl;
      targetEl.src = src;
      targetEl.currentTime = 0;
      applyVolume(settingsRef.current.volume);

      setState((prev) => ({
        ...prev,
        activeEngine: 'html-audio',
        isBuffering: true,
        isBridging: false,
        usingFallbackAudio: isYtAudioFallback,
        bridgeLabel: fallbackLabel ?? prev.bridgeLabel,
        error: null,
      }));

      try {
        await targetEl.play();
        if (token !== activePlayTokenRef.current) return;
        applyVolume(settingsRef.current.volume);
        setState((prev) => ({
          ...prev,
          isPlaying: true,
          isBuffering: false,
        }));
      } catch (err) {
        if (token !== activePlayTokenRef.current) return;
        // If CORS-enabled radio play fails immediately, retry once on plain non-CORS element
        if (useCorsEq && !isRetryPlain && stateRef.current.currentTrack?.service === 'radio') {
          startHtmlAudio(src, false, token, fallbackLabel, true, false);
          return;
        }
        const msg = err instanceof Error ? err.message : '오디오 재생에 실패했습니다.';
        setState((prev) => ({
          ...prev,
          isPlaying: false,
          isBuffering: false,
          error: msg.includes('interact') ? '클릭 휠의 재생 버튼을 한 번 더 눌러주세요.' : msg,
        }));
      }
    },
    [applyVolume, ensureCorsAudioGraph],
  );

  // Create hidden dual HTML5 audio elements once
  useEffect(() => {
    const corsEl = new Audio();
    corsEl.preload = 'auto';
    corsEl.crossOrigin = 'anonymous';
    const plainEl = new Audio();
    plainEl.preload = 'auto';

    corsAudioRef.current = corsEl;
    plainAudioRef.current = plainEl;

    const makeHandlers = (el: HTMLAudioElement, isCors: boolean) => {
      const onTimeUpdate = () => {
        if (stateRef.current.activeEngine !== 'html-audio' || activeAudioElRef.current !== el) {
          return;
        }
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
        if (stateRef.current.activeEngine !== 'html-audio' || activeAudioElRef.current !== el) {
          return;
        }
        setState((prev) => ({ ...prev, isBuffering: true }));
      };
      const onPlaying = () => {
        if (stateRef.current.activeEngine !== 'html-audio' || activeAudioElRef.current !== el) {
          return;
        }
        setState((prev) => ({ ...prev, isPlaying: true, isBuffering: false, error: null }));
      };
      const onPause = () => {
        if (stateRef.current.activeEngine !== 'html-audio' || activeAudioElRef.current !== el) {
          return;
        }
        setState((prev) => ({ ...prev, isPlaying: false }));
      };
      const onEnded = () => {
        if (stateRef.current.activeEngine !== 'html-audio' || activeAudioElRef.current !== el) {
          return;
        }
        if (settingsRef.current.repeat === 'one') {
          el.currentTime = 0;
          el.play().catch(() => {});
        } else {
          playNextRef.current();
        }
      };
      const onError = () => {
        if (stateRef.current.activeEngine !== 'html-audio' || activeAudioElRef.current !== el) {
          return;
        }
        const track = stateRef.current.currentTrack;
        if (!track) return;
        // Auto-retry external non-CORS radio streams on plain element
        if (
          isCors &&
          !corsFallbackUsedRef.current &&
          track.service === 'radio' &&
          track.streamUrl
        ) {
          corsFallbackUsedRef.current = true;
          const token = activePlayTokenRef.current;
          startHtmlAudio(track.streamUrl, false, token, undefined, true);
          return;
        }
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
    };

    const cleanupCors = makeHandlers(corsEl, true);
    const cleanupPlain = makeHandlers(plainEl, false);

    return () => {
      cleanupCors();
      cleanupPlain();
    };
  }, [startHtmlAudio]);

  // Lazily initialize YouTube IFrame Player only when the first YouTube track is played
  const ensureYtPlayer = useCallback(
    (initialVideoId: string) => {
      if (ytPlayerRef.current || ytCreatingRef.current) return;
      ytCreatingRef.current = true;
      pendingYtIdRef.current = initialVideoId;

      ensureYouTubeApi()
        .then(() => {
          if (ytPlayerRef.current || !window.YT) {
            ytCreatingRef.current = false;
            return;
          }
          const hostEl = document.getElementById('yt-ipod-player');
          if (!hostEl) {
            ytCreatingRef.current = false;
            return;
          }

          ytPlayerRef.current = new window.YT.Player('yt-ipod-player', {
            height: 180,
            width: 320,
            videoId: initialVideoId,
            playerVars: {
              autoplay: 1,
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
                ytCreatingRef.current = false;
                ytReadyRef.current = true;
                applyVolume(settingsRef.current.volume);
                const targetId = pendingYtIdRef.current;
                pendingYtIdRef.current = null;
                if (targetId && stateRef.current.activeEngine === 'youtube-iframe') {
                  activeYtIdRef.current = targetId;
                  if (targetId === initialVideoId) {
                    ytPlayerRef.current?.playVideo();
                  } else {
                    ytPlayerRef.current?.loadVideoById(targetId);
                  }
                }
              },
              onStateChange: (event) => {
                if (stateRef.current.activeEngine !== 'youtube-iframe') return;
                const PS = window.YT?.PlayerState;
                if (!PS) return;
                if (event.data === PS.PLAYING) {
                  // Guard against delayed PLAYING events arriving right after an explicit user pause
                  if (userPausedRef.current) {
                    try {
                      ytPlayerRef.current?.pauseVideo();
                    } catch {
                      // ignore
                    }
                    setState((prev) => ({ ...prev, isPlaying: false, isBuffering: false }));
                    return;
                  }
                  clearResumeWatchdog();
                  applyVolume(settingsRef.current.volume);
                  setState((prev) => ({
                    ...prev,
                    isPlaying: true,
                    isBuffering: false,
                    isBridging: false,
                    error: null,
                  }));
                } else if (event.data === PS.PAUSED) {
                  // Auto-resume if Android WebView / browser force-paused on screen-off or backgrounding
                  if (!userPausedRef.current && document.visibilityState === 'hidden') {
                    if (bgResumeTimerRef.current !== null) {
                      window.clearTimeout(bgResumeTimerRef.current);
                    }
                    bgResumeTimerRef.current = window.setTimeout(() => {
                      bgResumeTimerRef.current = null;
                      if (!userPausedRef.current && stateRef.current.activeEngine === 'youtube-iframe') {
                        try {
                          ytPlayerRef.current?.playVideo();
                        } catch {
                          // ignore
                        }
                      }
                    }, 180);
                    return;
                  }
                  setState((prev) => ({ ...prev, isPlaying: false, isBuffering: false }));
                } else if (event.data === PS.BUFFERING) {
                  if (userPausedRef.current) return;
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
                  const label =
                    settingsRef.current.language === 'ko' ? 'YT 오디오 폴백' : 'YT Audio Fallback';
                  startHtmlAudio(`/api/yt-audio/${fallbackId}`, true, token, label, false, true);
                } else {
                  setState((prev) => ({
                    ...prev,
                    isPlaying: false,
                    isBuffering: false,
                    error:
                      settingsRef.current.language === 'ko'
                        ? '이 영상은 외부 재생이 제한된 트랙입니다. 다른 곡을 선택해 주세요.'
                        : 'This video is restricted from embedded playback. Please pick another track.',
                  }));
                }
              },
            },
          });
        })
        .catch(() => {
          ytCreatingRef.current = false;
        });
    },
    [applyVolume, clearResumeWatchdog, startHtmlAudio],
  );

  // Poll YouTube IFrame time while active (handles 24/7 live streams & clears stuck buffering)
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (stateRef.current.activeEngine !== 'youtube-iframe' || userPausedRef.current) return;
      const p = ytPlayerRef.current;
      if (!p || !ytReadyRef.current || !stateRef.current.isPlaying) return;
      try {
        const cur = p.getCurrentTime() || 0;
        const dur = p.getDuration() || 0;
        const pState = p.getPlayerState?.();
        setState((prev) => {
          const isLive =
            prev.currentTrack?.service === 'youtube' &&
            (prev.currentTrack.duration === 0 || dur > 43200 || cur > 43200);
          const nextTime = isLive ? 0 : cur;
          const nextDur = isLive ? 0 : dur > 0 ? dur : prev.currentTrack?.duration || 0;
          const shouldClearBuf =
            prev.isBuffering && (pState === 1 || (!isLive && cur > prev.currentTime + 0.05) || cur > 0);
          if (
            !shouldClearBuf &&
            Math.abs(nextTime - prev.currentTime) < 0.05 &&
            nextDur === prev.duration
          ) {
            return prev;
          }
          return {
            ...prev,
            currentTime: nextTime,
            duration: nextDur,
            isBuffering: shouldClearBuf ? false : prev.isBuffering,
          };
        });
      } catch {
        // ignore
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  const playYouTubeId = useCallback(
    (videoId: string, token: number, bridgeLabel: string | null = null) => {
      if (token !== activePlayTokenRef.current) return;
      // Guard: channel/playlist IDs are not playable videos — skip instead of breaking the player
      if (!/^[A-Za-z0-9_-]{11}$/.test(videoId || '')) {
        setState((prev) => ({
          ...prev,
          isPlaying: false,
          isBuffering: false,
          error:
            settingsRef.current.language === 'ko'
              ? '재생할 수 없는 항목(채널/재생목록)이라 다음 곡으로 넘어갑니다.'
              : 'Not a playable video (channel/playlist). Skipping to next track.',
        }));
        window.setTimeout(() => {
          if (token === activePlayTokenRef.current) playNextRef.current();
        }, 900);
        return;
      }
      if (corsAudioRef.current) corsAudioRef.current.pause();
      if (plainAudioRef.current) plainAudioRef.current.pause();
      activeAudioElRef.current = null;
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
          applyVolume(settingsRef.current.volume);
          ytPlayerRef.current.loadVideoById(videoId);
        } catch {
          if (backendOnlineRef.current) {
            const label =
              settingsRef.current.language === 'ko' ? 'YT 오디오 폴백' : 'YT Audio Fallback';
            startHtmlAudio(`/api/yt-audio/${videoId}`, true, token, label, false, true);
          }
        }
      } else {
        pendingYtIdRef.current = videoId;
        ensureYtPlayer(videoId);
      }
    },
    [applyVolume, ensureYtPlayer, startHtmlAudio],
  );

  const playTrackInternal = useCallback(
    async (track: Track, newQueue?: Track[], newIndex?: number) => {
      const token = ++activePlayTokenRef.current;
      userPausedRef.current = false;
      clearResumeWatchdog();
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

      // Local file (CORS-safe GainNode volume!)
      if (track.service === 'local' && track.streamUrl) {
        await startHtmlAudio(track.streamUrl, true, token);
        return;
      }

      // Live Radio (try CORS GainNode first for iOS volume control; auto-fallback to plain if blocked)
      if (track.service === 'radio' && track.streamUrl) {
        await startHtmlAudio(track.streamUrl, true, token);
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
            const label = settingsRef.current.language === 'ko' ? '30초 미리듣기' : '30s Preview';
            await startHtmlAudio(track.previewUrl, true, token, label, false, false);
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

      // Apple Music / Spotify 30s official preview (verified ACAO: * — real GainNode volume on iOS!)
      if (track.previewUrl) {
        const label = settingsRef.current.language === 'ko' ? '30초 미리듣기' : '30s Preview';
        await startHtmlAudio(track.previewUrl, true, token, label, false, false);
        return;
      }

      setState((prev) => ({
        ...prev,
        isBuffering: false,
        error: '재생 가능한 오디오 소스가 없습니다.',
      }));
    },
    [clearResumeWatchdog, playYouTubeId, startHtmlAudio, stopAllEngines],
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
      const p = ytPlayerRef.current;
      const pState = p.getPlayerState?.();
      const explicitlyStopped = pState === 2 || pState === 0 || pState === 5;
      const shouldPause = pState === 1 || pState === 3 || (s.isPlaying && !explicitlyStopped);
      if (shouldPause) {
        userPausedRef.current = true;
        clearResumeWatchdog();
        try {
          p.pauseVideo();
        } catch {
          // ignore
        }
        setState((prev) => ({ ...prev, isPlaying: false, isBuffering: false }));
      } else {
        userPausedRef.current = false;
        clearResumeWatchdog();
        applyVolume(settingsRef.current.volume);
        setState((prev) => ({ ...prev, isPlaying: true, isBuffering: true, error: null }));
        try {
          p.playVideo();
        } catch {
          // fallback handled by watchdog below
        }
        // Watchdog: if YouTube IFrame fails to resume after pause/background, reload at saved timestamp
        const expectedVideoId = activeYtIdRef.current || s.currentTrack.bridgedVideoId || s.currentTrack.sourceId;
        const resumeAt = s.currentTrack.duration > 0 ? Math.floor(s.currentTime || 0) : 0;
        resumeWatchdogRef.current = window.setTimeout(() => {
          resumeWatchdogRef.current = null;
          if (userPausedRef.current || stateRef.current.activeEngine !== 'youtube-iframe') return;
          const nextState = ytPlayerRef.current?.getPlayerState?.();
          if (nextState !== 1 && nextState !== 3 && expectedVideoId) {
            try {
              applyVolume(settingsRef.current.volume);
              ytPlayerRef.current?.loadVideoById(
                resumeAt > 0
                  ? { videoId: expectedVideoId, startSeconds: resumeAt }
                  : expectedVideoId,
              );
            } catch {
              if (stateRef.current.currentTrack) {
                playTrackInternal(
                  stateRef.current.currentTrack,
                  stateRef.current.queue,
                  stateRef.current.queueIndex,
                );
              }
            }
          }
        }, 1400);
      }
    } else if (s.activeEngine === 'html-audio' && activeAudioElRef.current) {
      const el = activeAudioElRef.current;
      const actuallyPlaying = !el.paused && !el.ended;
      if (actuallyPlaying) {
        userPausedRef.current = true;
        clearResumeWatchdog();
        el.pause();
        setState((prev) => ({ ...prev, isPlaying: false, isBuffering: false }));
      } else {
        userPausedRef.current = false;
        clearResumeWatchdog();
        // Live radio streams drop TCP connections while paused — reconnect fresh so resume never stalls
        if (s.currentTrack.service === 'radio') {
          playTrackInternal(s.currentTrack, s.queue, s.queueIndex);
          return;
        }
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        if (el.ended) {
          el.currentTime = 0;
        }
        applyVolume(settingsRef.current.volume);
        setState((prev) => ({ ...prev, isPlaying: true, isBuffering: true, error: null }));
        el.play()
          .then(() => {
            setState((prev) => ({ ...prev, isPlaying: true, isBuffering: false, error: null }));
          })
          .catch(() => {
            // Recover seamlessly if element src or buffer was evicted in background
            playTrackInternal(s.currentTrack!, s.queue, s.queueIndex);
          });
      }
    } else {
      playTrackInternal(s.currentTrack, s.queue, s.queueIndex);
    }
  }, [applyVolume, clearResumeWatchdog, playTrackInternal]);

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
      } else if (activeAudioElRef.current) {
        activeAudioElRef.current.currentTime = 0;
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
    } else if (activeAudioElRef.current) {
      activeAudioElRef.current.currentTime = clamped;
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
