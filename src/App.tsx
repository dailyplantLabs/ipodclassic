import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, SidebarSimple, X } from '@phosphor-icons/react';
import type {
  BacklightTimer,
  BrightnessLevel,
  EQPreset,
  HapticLevel,
  IPodSettings,
  IPodTheme,
  MenuScreen,
  PlaybackState,
  Playlist,
  RepeatMode,
  ServiceConnectionState,
  StreamingService,
  Track,
} from './types/music';
import { SERVICE_META, STARTER_PLAYLISTS, STARTER_TRACKS } from './data/starterLibrary';
import {
  BACKLIGHT_LABELS,
  EQ_LABELS,
  HAPTIC_LABELS,
  REPEAT_LABELS,
  THEME_LABELS,
  t,
  type I18nStrings,
} from './i18n/strings';
import { triggerHaptic } from './audio/haptics';
import { useBatteryStatus } from './hooks/useBatteryStatus';
import { nativeBridge, type ExternalMediaState } from './services/nativeBridge';
import { usePlaybackEngine } from './audio/usePlaybackEngine';
import { IPodHardware } from './components/ipod/IPodHardware';
import { MainMenuView, type MainMenuItem } from './components/ipod/MainMenuView';
import { ListMenuView, type ListMenuRow } from './components/ipod/ListMenuView';
import { CoverFlowView, type CoverFlowAlbum } from './components/ipod/CoverFlowView';
import {
  NowPlayingView,
  type NowPlayingOverlayMode,
} from './components/ipod/NowPlayingView';
import {
  InScreenSearchView,
  SEARCH_WHEEL_CHARS,
} from './components/ipod/InScreenSearchView';
import { ServiceHub, type HubTab } from './components/hub/ServiceHub';
import { KeyboardSearchPopup } from './components/hub/KeyboardSearchPopup';
import {
  clearSpotifyAuth,
  fetchSpotifyLibrary,
  getSavedSpotifyAuth,
  getSavedSpotifyClientId,
  handleSpotifyCallbackIfPresent,
} from './services/spotifyAuth';
import {
  clearYouTubeAuth,
  fetchYouTubeLibrary,
  getSavedYouTubeAuth,
  getSavedYouTubeClientId,
  handleYouTubeCallbackIfPresent,
  searchYouTubeWithAccessToken,
} from './services/youtubeAuth';
import {
  getSavedYouTubeApiKey,
  importUrlDirect,
  saveYouTubeApiKey,
  searchAppleDirect,
  searchRadioDirect,
  searchYouTubeWithApiKey,
} from './services/staticFallback';
import { usePwaInstall } from './hooks/usePwaInstall';
import { getThemeTokens } from './theme/themeTokens';

const STORAGE_SETTINGS = 'ipod_classic_settings_v1';
const STORAGE_TRACKS = 'ipod_classic_custom_tracks_v1';
const STORAGE_PLAYLISTS = 'ipod_classic_custom_playlists_v1';
const STORAGE_RATINGS = 'ipod_classic_ratings_v1';
const STORAGE_ONTHEGO = 'ipod_classic_onthego_v1';

const DEFAULT_SETTINGS: IPodSettings = {
  theme: 'silver',
  clickerEnabled: true,
  eqPreset: 'flat',
  shuffle: false,
  repeat: 'all',
  language: 'ko',
  appleFullTrackBridge: true,
  spotifyBridgeEnabled: true,
  volume: 0.72,
  showHubButton: false,
  backlightTimer: 'always',
  brightness: 100,
  hapticLevel: 'medium',
};

const THEME_ORDER: IPodTheme[] = ['silver', 'black', 'u2', 'white'];
const EQ_ORDER: EQPreset[] = ['flat', 'bass', 'acoustic', 'electronic', 'late-night'];
const REPEAT_ORDER: RepeatMode[] = ['off', 'all', 'one'];
const BACKLIGHT_ORDER: BacklightTimer[] = ['always', '5s', '10s', '20s', 'off'];
const BRIGHTNESS_ORDER: BrightnessLevel[] = [100, 75, 50, 25];
const HAPTIC_ORDER: HapticLevel[] = ['off', 'light', 'medium', 'strong'];

const KOREAN_INITIALS = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

function getInitialChar(text: string): string {
  const ch = (text || '').trim().charAt(0);
  if (!ch) return '#';
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    return KOREAN_INITIALS[Math.floor((code - 0xac00) / 588)] || '#';
  }
  const upper = ch.toUpperCase();
  if (/[A-Z0-9]/.test(upper)) return upper;
  return '#';
}

const GENERIC_ALBUM_NAMES = new Set([
  '',
  'youtube music',
  'youtube',
  'soundcloud',
  'imported local music',
  'live stream',
]);

function buildCoverFlowAlbums(tracks: Track[]): CoverFlowAlbum[] {
  const map = new Map<string, CoverFlowAlbum>();
  for (const tr of tracks) {
    const isGeneric = GENERIC_ALBUM_NAMES.has((tr.album || '').trim().toLowerCase());
    const key = isGeneric ? `track__${tr.id}` : `${tr.album}__${tr.artist}`;
    const existing = map.get(key);
    if (existing) {
      existing.tracks.push(tr);
      if (!existing.artwork && tr.artwork) existing.artwork = tr.artwork;
    } else {
      map.set(key, {
        key,
        album: isGeneric ? tr.title : tr.album,
        artist: tr.artist,
        artwork: tr.artwork,
        service: tr.service,
        tracks: [tr],
      });
    }
  }
  return Array.from(map.values());
}

function resolveScreenTitle(
  screen: MenuScreen,
  strings: I18nStrings,
  lang: 'ko' | 'en',
  ownerLabel: string,
): string {
  switch (screen.type) {
    case 'main':
      return ownerLabel
        ? lang === 'ko'
          ? `${ownerLabel}의 iPod`
          : `${ownerLabel}'s iPod`
        : strings.ipod;
    case 'music':
      return strings.music;
    case 'coverflow':
      return screen.param && screen.param !== 'search'
        ? `${SERVICE_META[screen.param as StreamingService]?.label || ''} · ${strings.coverFlow}`
        : strings.coverFlow;
    case 'playlists':
      return strings.playlists;
    case 'artists':
      return strings.artists;
    case 'albums':
      return strings.albums;
    case 'songs':
      return strings.songs;
    case 'services':
      return strings.services;
    case 'search':
      return strings.search;
    case 'settings':
      return strings.settings;
    case 'about':
      return strings.about;
    case 'now-playing':
      return strings.nowPlaying;
    default:
      return screen.title;
  }
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function App() {
  const [settings, setSettings] = useState<IPodSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...loadJson<Partial<IPodSettings>>(STORAGE_SETTINGS, {}),
  }));
  const [customTracks, setCustomTracks] = useState<Track[]>(() =>
    loadJson<Track[]>(STORAGE_TRACKS, []).filter((tr) => tr.service !== 'local'),
  );
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [customPlaylists, setCustomPlaylists] = useState<Playlist[]>(() =>
    loadJson<Playlist[]>(STORAGE_PLAYLISTS, []),
  );
  const [onTheGoIds, setOnTheGoIds] = useState<string[]>(() =>
    loadJson<string[]>(STORAGE_ONTHEGO, []),
  );
  const [ratings, setRatings] = useState<Record<string, number>>(() =>
    loadJson<Record<string, number>>(STORAGE_RATINGS, {}),
  );

  // Authentic iPod OS hardware states
  const [isSleeping, setIsSleeping] = useState(false);
  const [isBacklightDimmed, setIsBacklightDimmed] = useState(false);
  const [quickScrollLetter, setQuickScrollLetter] = useState<string | null>(null);
  const [blinkingRowId, setBlinkingRowId] = useState<string | null>(null);
  const [lcdToast, setLcdToast] = useState<string | null>(null);
  const [seekIndicator, setSeekIndicator] = useState<'ff' | 'rw' | null>(null);
  const [ipodSearchQuery, setIpodSearchQuery] = useState('');

  const [hubOpen, setHubOpen] = useState(true);
  const [mobileHubOpen, setMobileHubOpen] = useState(false);
  const [hubTab, setHubTab] = useState<HubTab>('search');
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [keyboardPopupOpen, setKeyboardPopupOpen] = useState(false);
  const keyboardInputRef = useRef<HTMLInputElement | null>(null);

  const { canPromptInstall, isInstalled, isIos, triggerInstall } = usePwaInstall();
  const battery = useBatteryStatus();

  // Timers & refs for authentic physics
  const scrollTimesRef = useRef<number[]>([]);
  const quickLetterTimerRef = useRef<number | null>(null);
  const backlightTimerRef = useRef<number | null>(null);
  const blinkTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seekIndTimerRef = useRef<number | null>(null);
  const npAutoReturnTimerRef = useRef<number | null>(null);

  const showLcdToast = useCallback((msg: string, ms = 2200) => {
    setLcdToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setLcdToast(null), ms);
  }, []);

  // Navigation stack
  const [stack, setStack] = useState<MenuScreen[]>([
    { id: 'main', type: 'main', title: 'iPod', selectedIndex: 0 },
  ]);
  const [navDir, setNavDir] = useState<'push' | 'pop'>('push');

  // Cover Flow local state
  const [cfFlipped, setCfFlipped] = useState(false);
  const [cfTrackIdx, setCfTrackIdx] = useState(0);

  // Now Playing overlay state
  const [npMode, setNpMode] = useState<NowPlayingOverlayMode>('progress');
  const [showVolumeBar, setShowVolumeBar] = useState(false);
  const volTimerRef = useRef<number | null>(null);

  // Search state (Service Hub)
  const [searchService, setSearchService] = useState<'youtube' | 'soundcloud' | 'apple' | 'radio'>(
    'youtube',
  );
  const [searchQuery, setSearchQuery] = useState('city pop');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Service connection state
  const [backendChecked, setBackendChecked] = useState(false);
  const [externalMedia, setExternalMedia] = useState<ExternalMediaState | null>(null);
  const [externalMediaAccess, setExternalMediaAccess] = useState<boolean>(() =>
    nativeBridge.hasNotificationListenerAccess(),
  );
  const [youtubeApiKey, setYoutubeApiKey] = useState<string>(() => getSavedYouTubeApiKey());
  const [connection, setConnection] = useState<ServiceConnectionState>(() => {
    const saved = getSavedSpotifyAuth();
    const savedYt = getSavedYouTubeAuth();
    return {
      backendOnline: false,
      ytdlpVersion: null,
      spotifyClientId: getSavedSpotifyClientId(),
      spotifyAccessToken: saved?.accessToken || null,
      spotifyUser: saved?.user || null,
      spotifyExpiresAt: saved?.expiresAt || null,
      youtubeClientId: getSavedYouTubeClientId(),
      youtubeAccessToken: savedYt?.accessToken || null,
      youtubeUser: savedYt?.user || null,
      youtubeExpiresAt: savedYt?.expiresAt || null,
    };
  });

  const strings = t(settings.language);
  const tk = getThemeTokens(settings.theme);

  // Persist state
  useEffect(() => {
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
  }, [settings]);

  // Keep mobile browser status bar / chrome color matched to selected iPod finish
  useEffect(() => {
    const themeColorMap: Record<IPodTheme, string> = {
      silver: '#d4d7dc',
      black: '#24262b',
      u2: '#151619',
      white: '#f4f5f7',
    };
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', themeColorMap[settings.theme] || '#d4d7dc');
    }
    document.body.style.backgroundColor = tk.deskBg;
    nativeBridge.setThemeColor(themeColorMap[settings.theme] || '#d4d7dc', tk.isLight);
  }, [settings.theme, tk.deskBg, tk.isLight]);

  // Refs so native shell mediaAction events always call the latest playback handlers
  const mediaHandlersRef = useRef<{
    isPlaying: boolean;
    togglePlayPause: () => void;
    playNext: () => void;
    playPrev: () => void;
  }>({
    isPlaying: false,
    togglePlayPause: () => {},
    playNext: () => {},
    playPrev: () => {},
  });

  // Sync volume & lock-screen media button events inside the native shell
  useEffect(() => {
    const unsub = nativeBridge.subscribe((event) => {
      if (event.type === 'volume') {
        const clamped = Math.max(0, Math.min(1, Number(event.level.toFixed(2))));
        setSettings((prev) => (Math.abs(prev.volume - clamped) < 0.01 ? prev : { ...prev, volume: clamped }));
        setShowVolumeBar(true);
        if (volTimerRef.current) window.clearTimeout(volTimerRef.current);
        volTimerRef.current = window.setTimeout(() => setShowVolumeBar(false), 1800);
      } else if (event.type === 'mediaAction') {
        const h = mediaHandlersRef.current;
        if (event.action === 'toggle') {
          h.togglePlayPause();
        } else if (event.action === 'play' && !h.isPlaying) {
          h.togglePlayPause();
        } else if (event.action === 'pause' && h.isPlaying) {
          h.togglePlayPause();
        } else if (event.action === 'next') {
          h.playNext();
        } else if (event.action === 'prev') {
          h.playPrev();
        }
      } else if (event.type === 'externalMedia') {
        setExternalMedia({
          active: event.active,
          playing: event.playing,
          title: event.title,
          artist: event.artist,
          album: event.album,
          artwork: event.artwork,
          position: event.position,
          duration: event.duration,
          sourceApp: event.sourceApp,
          packageName: event.packageName,
        });
      } else if (event.type === 'externalMediaAccess') {
        setExternalMediaAccess(event.granted);
      }
    });
    if (nativeBridge.isNative()) {
      nativeBridge.requestSync();
    }
    return unsub;
  }, []);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_TRACKS,
      JSON.stringify(customTracks.filter((tr) => tr.service !== 'local')),
    );
  }, [customTracks]);

  useEffect(() => {
    localStorage.setItem(STORAGE_PLAYLISTS, JSON.stringify(customPlaylists));
  }, [customPlaylists]);

  useEffect(() => {
    localStorage.setItem(STORAGE_ONTHEGO, JSON.stringify(onTheGoIds));
  }, [onTheGoIds]);

  useEffect(() => {
    localStorage.setItem(STORAGE_RATINGS, JSON.stringify(ratings));
  }, [ratings]);

  const updateSettings = useCallback((patch: Partial<IPodSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Backlight timer management (supports always, 5s, 10s, 20s, and off)
  const resetBacklightTimer = useCallback(() => {
    if (backlightTimerRef.current !== null) {
      window.clearTimeout(backlightTimerRef.current);
      backlightTimerRef.current = null;
    }
    if (settings.backlightTimer === 'off') {
      setIsBacklightDimmed(true);
      return;
    }
    setIsBacklightDimmed(false);
    if (settings.backlightTimer === 'always') return;
    const ms =
      settings.backlightTimer === '5s'
        ? 5_000
        : settings.backlightTimer === '10s'
          ? 10_000
          : 20_000;
    backlightTimerRef.current = window.setTimeout(() => {
      setIsBacklightDimmed(true);
    }, ms);
  }, [settings.backlightTimer]);

  useEffect(() => {
    resetBacklightTimer();
    return () => {
      if (backlightTimerRef.current !== null) window.clearTimeout(backlightTimerRef.current);
    };
  }, [resetBacklightTimer]);

  // Combined library
  const allTracks = useMemo(() => {
    const map = new Map<string, Track>();
    for (const tr of [...localTracks, ...customTracks, ...STARTER_TRACKS]) {
      if (!map.has(tr.id)) map.set(tr.id, tr);
    }
    return Array.from(map.values());
  }, [localTracks, customTracks]);

  const libraryIds = useMemo(() => new Set(allTracks.map((tr) => tr.id)), [allTracks]);

  const allPlaylists = useMemo(() => {
    const onTheGoPl: Playlist = {
      id: 'pl_onthego',
      name: strings.onTheGo,
      service: 'mixed',
      trackIds: onTheGoIds.filter((id) => libraryIds.has(id)),
    };
    const dynamicAll: Playlist = {
      id: 'pl_all_classics',
      name: 'All Classics & Imports',
      service: 'mixed',
      trackIds: allTracks.map((tr) => tr.id),
    };
    const base = STARTER_PLAYLISTS.filter((p) => p.id !== 'pl_all_classics');
    return [onTheGoPl, ...customPlaylists, ...base, dynamicAll];
  }, [customPlaylists, allTracks, onTheGoIds, libraryIds, strings.onTheGo]);

  const artists = useMemo(() => {
    const set = new Set<string>();
    for (const tr of allTracks) set.add(tr.artist);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allTracks]);

  const coverFlowAlbums = useMemo<CoverFlowAlbum[]>(
    () => buildCoverFlowAlbums(allTracks),
    [allTracks],
  );

  const searchMatches = useMemo(() => {
    const q = ipodSearchQuery.trim().toLowerCase();
    if (!q) return allTracks;
    return allTracks.filter(
      (tr) =>
        tr.title.toLowerCase().includes(q) ||
        tr.artist.toLowerCase().includes(q) ||
        tr.album.toLowerCase().includes(q),
    );
  }, [allTracks, ipodSearchQuery]);

  const handleTrackBridged = useCallback((trackId: string, bridgedVideoId: string) => {
    setCustomTracks((prev) =>
      prev.map((tr) => (tr.id === trackId ? { ...tr, bridgedVideoId } : tr)),
    );
  }, []);

  const { playback, playTrack, togglePlayPause, playNext, playPrev, seekTo, setQueue } =
    usePlaybackEngine({
      settings,
      backendOnline: connection.backendOnline,
      onTrackBridged: handleTrackBridged,
    });

  mediaHandlersRef.current = {
    isPlaying: playback.isPlaying,
    togglePlayPause,
    playNext,
    playPrev,
  };

  // Hybrid External Music App Remote Mode (Android NotificationListenerService + MediaSession)
  const useExternalMode = Boolean(externalMedia?.active && !playback.isPlaying);

  const displayPlayback = useMemo<PlaybackState>(() => {
    if (!useExternalMode || !externalMedia) return playback;
    const pkg = (externalMedia.packageName || '').toLowerCase();
    const mappedService: StreamingService = pkg.includes('youtube')
      ? 'youtube'
      : pkg.includes('spotify')
        ? 'spotify'
        : pkg.includes('apple')
          ? 'apple'
          : pkg.includes('soundcloud')
            ? 'soundcloud'
            : externalMedia.duration > 0
              ? 'local'
              : 'radio';
    const extTrack: Track = {
      id: `ext_${externalMedia.packageName || 'app'}`,
      service: mappedService,
      title: externalMedia.title || externalMedia.sourceApp || strings.nowPlaying,
      artist: externalMedia.artist || externalMedia.sourceApp || '',
      album: externalMedia.album || '',
      duration: externalMedia.duration || 0,
      artwork: externalMedia.artwork || '',
      sourceId: externalMedia.packageName || 'external',
    };
    return {
      currentTrack: extTrack,
      queue: [extTrack],
      queueIndex: 0,
      isPlaying: externalMedia.playing,
      isBuffering: false,
      isBridging: false,
      bridgeLabel: `${externalMedia.sourceApp || strings.externalModeBadge} · ${strings.externalModeBadge}`,
      currentTime: externalMedia.position || 0,
      duration: externalMedia.duration || 0,
      error: null,
      activeEngine: 'none',
      usingFallbackAudio: false,
    };
  }, [externalMedia, playback, strings.externalModeBadge, strings.nowPlaying, useExternalMode]);

  const handleTransportPlayPause = useCallback(() => {
    if (useExternalMode) {
      nativeBridge.externalMediaControl('toggle');
      return;
    }
    togglePlayPause();
  }, [togglePlayPause, useExternalMode]);

  const handleTransportNext = useCallback(() => {
    if (useExternalMode) {
      nativeBridge.externalMediaControl('next');
      return;
    }
    playNext();
  }, [playNext, useExternalMode]);

  const handleTransportPrev = useCallback(() => {
    if (useExternalMode) {
      nativeBridge.externalMediaControl('prev');
      return;
    }
    playPrev();
  }, [playPrev, useExternalMode]);

  const handleTransportSeek = useCallback(
    (seconds: number) => {
      if (useExternalMode) {
        nativeBridge.externalMediaControl('seek', seconds * 1000);
        return;
      }
      seekTo(seconds);
    },
    [seekTo, useExternalMode],
  );

  // Notify native Android/iOS shell for foreground background-audio service & lock-screen metadata
  useEffect(() => {
    const tr = playback.currentTrack;
    nativeBridge.setPlaybackState({
      isPlaying: playback.isPlaying,
      title: tr?.title || '',
      artist: tr?.artist || '',
      album: tr?.album || '',
    });
  }, [playback.currentTrack, playback.isPlaying]);

  // Media Session API for lock-screen, notification, and Bluetooth headphone controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const tr = playback.currentTrack;
    if (tr) {
      const artUrl = tr.artwork || './icons/icon-512.png';
      try {
        ms.metadata = new MediaMetadata({
          title: tr.title,
          artist: tr.artist,
          album: tr.album,
          artwork: [
            { src: artUrl, sizes: '512x512', type: artUrl.endsWith('.png') ? 'image/png' : 'image/jpeg' },
          ],
        });
      } catch {
        // ignore invalid metadata artwork urls
      }
      ms.playbackState = playback.isPlaying ? 'playing' : 'paused';
    } else {
      ms.playbackState = 'none';
    }

    try {
      ms.setActionHandler('play', () => {
        if (!playback.isPlaying) togglePlayPause();
      });
      ms.setActionHandler('pause', () => {
        if (playback.isPlaying) togglePlayPause();
      });
      ms.setActionHandler('nexttrack', () => playNext());
      ms.setActionHandler('previoustrack', () => playPrev());
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') seekTo(details.seekTime);
      });
    } catch {
      // ignore unsupported action handlers
    }
  }, [playback.currentTrack, playback.isPlaying, playNext, playPrev, seekTo, togglePlayPause]);

  // Initialize queue once with starter tracks
  const initQueueRef = useRef(false);
  useEffect(() => {
    if (!initQueueRef.current && allTracks.length > 0) {
      initQueueRef.current = true;
      setQueue(allTracks);
    }
  }, [allTracks, setQueue]);

  // Check backend health (skip on static GitHub Pages hosts to avoid 404 console noise) + Spotify OAuth callback
  useEffect(() => {
    const isStaticPages =
      typeof window !== 'undefined' &&
      (window.location.hostname.endsWith('github.io') ||
        window.location.hostname.endsWith('pages.dev'));

    if (isStaticPages) {
      setConnection((prev) => ({ ...prev, backendOnline: false }));
      setBackendChecked(true);
    } else {
      fetch('/api/health')
        .then(async (r) => {
          const ct = r.headers.get('content-type') || '';
          if (!r.ok || !ct.includes('application/json')) return null;
          return (await r.json()) as { status?: string; ytdlp?: string };
        })
        .then((data) => {
          if (data?.status === 'ok') {
            setConnection((prev) => ({
              ...prev,
              backendOnline: true,
              ytdlpVersion: data.ytdlp || null,
            }));
          } else {
            setConnection((prev) => ({ ...prev, backendOnline: false }));
          }
        })
        .catch(() => {
          setConnection((prev) => ({ ...prev, backendOnline: false }));
        })
        .finally(() => {
          setBackendChecked(true);
        });
    }

    handleSpotifyCallbackIfPresent()
      .then((auth) => {
        if (auth) {
          setConnection((prev) => ({
            ...prev,
            spotifyAccessToken: auth.accessToken,
            spotifyUser: auth.user,
            spotifyExpiresAt: auth.expiresAt,
          }));
          setHubTab('connect');
        }
      })
      .catch(() => {});

    handleYouTubeCallbackIfPresent()
      .then(async (auth) => {
        if (!auth) return;
        setConnection((prev) => ({
          ...prev,
          youtubeAccessToken: auth.accessToken,
          youtubeUser: auth.user,
          youtubeExpiresAt: auth.expiresAt,
        }));
        setHubTab('connect');
        try {
          const { tracks, playlists } = await fetchYouTubeLibrary(auth.accessToken);
          if (tracks.length > 0) {
            setCustomTracks((prev) => {
              const existing = new Set(prev.map((tr) => tr.id));
              return [...tracks.filter((tr) => !existing.has(tr.id)), ...prev];
            });
          }
          if (playlists.length > 0) {
            setCustomPlaylists((prev) => {
              const existingIds = new Set(playlists.map((p) => p.id));
              return [...playlists, ...prev.filter((p) => !existingIds.has(p.id))];
            });
          }
        } catch {
          // ignore initial auto-sync error; user can manually sync from Hub
        }
      })
      .catch(() => {});
  }, []);

  // Run initial search once backend detection finishes
  const initialSearchDoneRef = useRef(false);
  const runSearch = useCallback(
    async (
      overrideQuery?: string,
      overrideService?: 'youtube' | 'soundcloud' | 'apple' | 'radio',
      forceBackendOnline?: boolean,
    ) => {
      const q = (overrideQuery ?? searchQuery).trim();
      const svc = overrideService ?? searchService;
      if (!q && svc !== 'radio') return;
      const useBackend = forceBackendOnline ?? connection.backendOnline;
      setIsSearching(true);
      setSearchError(null);
      try {
        if (useBackend) {
          const resp = await fetch(
            `/api/search?service=${encodeURIComponent(svc)}&q=${encodeURIComponent(q)}&limit=15`,
          );
          const data = (await resp.json()) as { tracks?: Track[]; error?: string };
          if (!resp.ok) {
            throw new Error(data.error || '검색 요청에 실패했습니다.');
          }
          setSearchResults(data.tracks || []);
        } else {
          // Static Web Mode (GitHub Pages) direct CORS-enabled APIs
          if (svc === 'apple') {
            setSearchResults(await searchAppleDirect(q, 15));
          } else if (svc === 'radio') {
            setSearchResults(await searchRadioDirect(q, 15));
          } else if (svc === 'youtube') {
            if (connection.youtubeAccessToken) {
              try {
                setSearchResults(
                  await searchYouTubeWithAccessToken(q, connection.youtubeAccessToken, 15),
                );
              } catch (ytErr) {
                if (ytErr instanceof Error && ytErr.message === 'YT_AUTH_EXPIRED') {
                  clearYouTubeAuth();
                  setConnection((prev) => ({
                    ...prev,
                    youtubeAccessToken: null,
                    youtubeUser: null,
                    youtubeExpiresAt: null,
                  }));
                  throw new Error(
                    settings.language === 'ko'
                      ? 'YouTube 로그인 세션이 만료되었습니다. [연동 / 가져오기]에서 다시 연결해주세요.'
                      : 'YouTube session expired. Please reconnect in Connect.',
                  );
                }
                throw ytErr;
              }
            } else if (youtubeApiKey.trim()) {
              setSearchResults(await searchYouTubeWithApiKey(q, youtubeApiKey, 15));
            } else {
              setSearchResults([]);
              setSearchError(
                settings.language === 'ko'
                  ? '웹 모드에서 YouTube 검색을 쓰려면 [연동 / 가져오기]에서 Google YouTube 계정 연동 또는 API 키를 입력하세요.'
                  : 'Connect your YouTube account or enter an API key in Connect to search YouTube in Web Mode.',
              );
            }
          } else {
            setSearchResults([]);
            setSearchError(
              settings.language === 'ko'
                ? 'SoundCloud 검색/재생은 로컬 서버(start_ipod.bat)에서 지원됩니다.'
                : 'SoundCloud search/streaming requires the local server (start_ipod.bat).',
            );
          }
        }
      } catch (err) {
        setSearchError(
          err instanceof Error ? err.message : '검색 중 오류가 발생했습니다.',
        );
      } finally {
        setIsSearching(false);
      }
    },
    [
      connection.backendOnline,
      connection.youtubeAccessToken,
      searchQuery,
      searchService,
      settings.language,
      youtubeApiKey,
    ],
  );

  useEffect(() => {
    if (!backendChecked || initialSearchDoneRef.current) return;
    initialSearchDoneRef.current = true;
    if (connection.backendOnline) {
      runSearch('city pop', 'youtube', true);
    } else if (connection.youtubeAccessToken || youtubeApiKey.trim()) {
      setSearchService('youtube');
      runSearch('city pop', 'youtube', false);
    } else {
      setSearchService('apple');
      runSearch('city pop', 'apple', false);
    }
  }, [
    backendChecked,
    connection.backendOnline,
    connection.youtubeAccessToken,
    runSearch,
    youtubeApiKey,
  ]);

  // Wake handler for any Click Wheel touch
  const handleAnyInteraction = useCallback((): boolean => {
    resetBacklightTimer();
    if (isSleeping) {
      setIsSleeping(false);
      return true;
    }
    return false;
  }, [isSleeping, resetBacklightTimer]);

  // Long-press Play/Pause -> Authentic Sleep / Wake
  const handleToggleSleep = useCallback(() => {
    setIsSleeping((prev) => {
      const next = !prev;
      if (next && playback.isPlaying) {
        togglePlayPause();
      }
      return next;
    });
  }, [playback.isPlaying, togglePlayPause]);

  // Navigation helpers
  const currentScreen = stack[stack.length - 1];

  const pushScreen = useCallback((screen: MenuScreen) => {
    setNavDir('push');
    setCfFlipped(false);
    setCfTrackIdx(0);
    setStack((prev) => [...prev, screen]);
  }, []);

  const popScreen = useCallback(() => {
    setNavDir('pop');
    setCfFlipped(false);
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  const popToMain = useCallback(() => {
    setNavDir('pop');
    setCfFlipped(false);
    setStack((prev) => [prev[0]]);
  }, []);

  const updateCurrentIndex = useCallback((idx: number) => {
    setStack((prev) => {
      const next = [...prev];
      next[next.length - 1] = { ...next[next.length - 1], selectedIndex: idx };
      return next;
    });
  }, []);

  // Auto-return Now Playing Scrub/Rating modes to Progress Bar after 4 seconds of inactivity
  const scheduleNpAutoReturn = useCallback((nextMode: NowPlayingOverlayMode) => {
    if (npAutoReturnTimerRef.current !== null) {
      window.clearTimeout(npAutoReturnTimerRef.current);
      npAutoReturnTimerRef.current = null;
    }
    if (nextMode === 'scrub' || nextMode === 'rating') {
      npAutoReturnTimerRef.current = window.setTimeout(() => {
        setNpMode('progress');
      }, 4000);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (npAutoReturnTimerRef.current !== null) window.clearTimeout(npAutoReturnTimerRef.current);
    };
  }, []);

  // Open Streaming Hub helper (Settings / Search / Service screens)
  const openServiceHub = useCallback((tab?: HubTab) => {
    if (tab) setHubTab(tab);
    if (window.innerWidth >= 768) {
      setHubOpen(true);
    } else {
      setMobileHubOpen(true);
    }
  }, []);

  // Synchronously open & focus native virtual keyboard popup (required for iOS Safari / Android Chrome)
  const openKeyboardPopup = useCallback(() => {
    setKeyboardPopupOpen(true);
    const el = keyboardInputRef.current;
    if (el) {
      el.focus();
      try {
        el.select();
      } catch {
        // ignore
      }
    }
  }, []);

  const closeKeyboardPopup = useCallback(() => {
    keyboardInputRef.current?.blur();
    setKeyboardPopupOpen(false);
  }, []);

  // Play track and enter Now Playing screen
  const playAndOpenNowPlaying = useCallback(
    (track: Track, contextQueue?: Track[]) => {
      setNpMode('progress');
      setIsSleeping(false);
      setMobileHubOpen(false);
      resetBacklightTimer();
      // Auto-add streamed discovery tracks to library so their jackets appear in Cover Flow & Albums
      if (track.service !== 'local' && !libraryIds.has(track.id)) {
        setCustomTracks((prev) => (prev.some((t) => t.id === track.id) ? prev : [track, ...prev]));
      }
      playTrack(track, contextQueue && contextQueue.length > 0 ? contextQueue : allTracks);
      if (currentScreen.type !== 'now-playing') {
        pushScreen({
          id: `np_${Date.now()}`,
          type: 'now-playing',
          title: strings.nowPlaying,
          selectedIndex: 0,
        });
      }
    },
    [allTracks, currentScreen.type, libraryIds, playTrack, pushScreen, resetBacklightTimer, strings.nowPlaying],
  );

  const addTrackToLibrary = useCallback(
    (track: Track) => {
      if (track.service === 'local') {
        setLocalTracks((prev) => (prev.some((t) => t.id === track.id) ? prev : [track, ...prev]));
      } else {
        setCustomTracks((prev) => (prev.some((t) => t.id === track.id) ? prev : [track, ...prev]));
      }
      setQueue([track, ...allTracks.filter((t) => t.id !== track.id)]);
    },
    [allTracks, setQueue],
  );

  const handleImportUrl = useCallback(
    async (url: string) => {
      let data: {
        service?: StreamingService;
        playlistName?: string;
        tracks?: Track[];
        error?: string;
      };
      if (connection.backendOnline) {
        const resp = await fetch('/api/import-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        });
        data = (await resp.json()) as typeof data;
        if (!resp.ok || !data.tracks || data.tracks.length === 0) {
          throw new Error(data.error || '가져올 트랙을 찾지 못했습니다.');
        }
      } else {
        data = await importUrlDirect(url);
      }
      const imported = data.tracks || [];
      const name = data.playlistName || 'Imported Playlist';

      setCustomTracks((prev) => {
        const existing = new Set(prev.map((tr) => tr.id));
        const fresh = imported.filter((tr) => !existing.has(tr.id));
        return [...fresh, ...prev];
      });
      const newPl: Playlist = {
        id: `pl_imp_${Date.now()}`,
        name,
        service: data.service || 'mixed',
        trackIds: imported.map((tr) => tr.id),
        createdAt: Date.now(),
      };
      setCustomPlaylists((prev) => [newPl, ...prev]);
      const nextQueue =
        imported.length === 1
          ? [imported[0], ...playback.queue.filter((tr) => tr.id !== imported[0].id)]
          : imported;
      playAndOpenNowPlaying(imported[0], nextQueue);
      return { count: imported.length, name };
    },
    [connection.backendOnline, playAndOpenNowPlaying, playback.queue],
  );

  const handleAddLocalFiles = useCallback(
    (files: FileList | File[]) => {
      const added: Track[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|wav|flac|ogg|aac)$/i.test(file.name)) {
          continue;
        }
        const objectUrl = URL.createObjectURL(file);
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '');
        added.push({
          id: `loc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          service: 'local',
          title: cleanTitle,
          artist: 'Local File',
          album: 'Imported Local Music',
          duration: 0,
          artwork: '',
          sourceId: cleanTitle,
          streamUrl: objectUrl,
        });
      }
      if (added.length > 0) {
        setLocalTracks((prev) => [...added, ...prev]);
        playAndOpenNowPlaying(added[0], [...added, ...allTracks]);
      }
    },
    [allTracks, playAndOpenNowPlaying],
  );

  const handleSyncSpotify = useCallback(async () => {
    if (!connection.spotifyAccessToken) return;
    const { tracks, playlists } = await fetchSpotifyLibrary(connection.spotifyAccessToken);
    setCustomTracks((prev) => {
      const existing = new Set(prev.map((tr) => tr.id));
      return [...tracks.filter((tr) => !existing.has(tr.id)), ...prev];
    });
    setCustomPlaylists((prev) => {
      const existingIds = new Set(playlists.map((p) => p.id));
      return [...playlists, ...prev.filter((p) => !existingIds.has(p.id))];
    });
  }, [connection.spotifyAccessToken]);

  const handleDisconnectSpotify = useCallback(() => {
    clearSpotifyAuth();
    setConnection((prev) => ({
      ...prev,
      spotifyAccessToken: null,
      spotifyUser: null,
      spotifyExpiresAt: null,
    }));
  }, []);

  const handleSyncYouTube = useCallback(async () => {
    if (!connection.youtubeAccessToken) return { tracks: 0, playlists: 0 };
    try {
      const { tracks, playlists } = await fetchYouTubeLibrary(connection.youtubeAccessToken);
      setCustomTracks((prev) => {
        const existing = new Set(prev.map((tr) => tr.id));
        return [...tracks.filter((tr) => !existing.has(tr.id)), ...prev];
      });
      setCustomPlaylists((prev) => {
        const existingIds = new Set(playlists.map((p) => p.id));
        return [...playlists, ...prev.filter((p) => !existingIds.has(p.id))];
      });
      return { tracks: tracks.length, playlists: playlists.length };
    } catch (err) {
      if (err instanceof Error && err.message === 'YT_AUTH_EXPIRED') {
        clearYouTubeAuth();
        setConnection((prev) => ({
          ...prev,
          youtubeAccessToken: null,
          youtubeUser: null,
          youtubeExpiresAt: null,
        }));
        throw new Error(
          settings.language === 'ko'
            ? 'YouTube 로그인 세션이 만료되었습니다. 다시 연결해주세요.'
            : 'YouTube session expired. Please reconnect.',
        );
      }
      throw err;
    }
  }, [connection.youtubeAccessToken, settings.language]);

  const handleDisconnectYouTube = useCallback(() => {
    clearYouTubeAuth();
    setConnection((prev) => ({
      ...prev,
      youtubeAccessToken: null,
      youtubeUser: null,
      youtubeExpiresAt: null,
    }));
  }, []);

  // Build menus for current screen
  const mainItems = useMemo<MainMenuItem[]>(() => {
    const items: MainMenuItem[] = [
      { id: 'music', label: strings.music, preview: 'music' },
      { id: 'coverflow', label: strings.coverFlow, preview: 'coverflow' },
      { id: 'services', label: strings.services, preview: 'services' },
      { id: 'search', label: strings.search, preview: 'search' },
      { id: 'shuffle', label: strings.shuffleSongs, preview: 'shuffle' },
      { id: 'settings', label: strings.settings, preview: 'settings' },
    ];
    if (displayPlayback.currentTrack) {
      items.push({ id: 'now-playing', label: strings.nowPlaying, preview: 'now-playing' });
    }
    return items;
  }, [displayPlayback.currentTrack, strings]);

  // Dynamic Cover Flow albums depending on active screen filter (all / search / specific streaming service)
  const activeCoverFlowAlbums = useMemo<CoverFlowAlbum[]>(() => {
    const param = currentScreen.type === 'coverflow' ? currentScreen.param : undefined;
    if (param === 'search') {
      return buildCoverFlowAlbums(searchResults);
    }
    if (
      param === 'youtube' ||
      param === 'spotify' ||
      param === 'soundcloud' ||
      param === 'apple' ||
      param === 'radio' ||
      param === 'local'
    ) {
      const merged = new Map<string, Track>();
      for (const tr of [...allTracks, ...searchResults]) {
        if (tr.service === param && !merged.has(tr.id)) {
          merged.set(tr.id, tr);
        }
      }
      return buildCoverFlowAlbums(Array.from(merged.values()));
    }
    return coverFlowAlbums;
  }, [allTracks, coverFlowAlbums, currentScreen.param, currentScreen.type, searchResults]);

  const openSearchCoverFlow = useCallback(() => {
    if (searchResults.length === 0) return;
    setMobileHubOpen(false);
    setIsSleeping(false);
    resetBacklightTimer();
    const startIdx = Math.min(2, Math.max(0, buildCoverFlowAlbums(searchResults).length - 1));
    pushScreen({
      id: `cf_search_${Date.now()}`,
      type: 'coverflow',
      title: `${SERVICE_META[searchService].label} · Cover Flow`,
      selectedIndex: startIdx,
      param: 'search',
    });
  }, [pushScreen, resetBacklightTimer, searchResults, searchService]);

  const activeListRows = useMemo<ListMenuRow[]>(() => {
    const type = currentScreen.type;
    if (type === 'music') {
      return [
        { id: 'coverflow', label: strings.coverFlow, hasArrow: true },
        { id: 'playlists', label: strings.playlists, hasArrow: true },
        { id: 'artists', label: strings.artists, hasArrow: true },
        { id: 'albums', label: strings.albums, hasArrow: true },
        { id: 'songs', label: strings.songs, hasArrow: true },
      ];
    }
    if (type === 'playlists') {
      return allPlaylists.map((pl) => ({
        id: pl.id,
        label: pl.name,
        subValue: `${pl.trackIds.length}`,
        hasArrow: true,
      }));
    }
    if (type === 'playlist-detail') {
      const pl = allPlaylists.find((p) => p.id === currentScreen.param);
      const tracks = (pl?.trackIds || [])
        .map((id) => allTracks.find((tr) => tr.id === id))
        .filter((tr): tr is Track => Boolean(tr));
      return tracks.map((tr) => ({
        id: tr.id,
        label: tr.title,
        service: tr.service,
        isNowPlaying: playback.currentTrack?.id === tr.id,
      }));
    }
    if (type === 'artists') {
      return artists.map((a) => ({ id: a, label: a, hasArrow: true }));
    }
    if (type === 'artist-detail') {
      return allTracks
        .filter((tr) => tr.artist === currentScreen.param)
        .map((tr) => ({
          id: tr.id,
          label: tr.title,
          service: tr.service,
          isNowPlaying: playback.currentTrack?.id === tr.id,
        }));
    }
    if (type === 'albums') {
      return coverFlowAlbums.map((a) => ({
        id: a.key,
        label: a.album,
        subtitle: a.artist,
        artwork: a.artwork,
        service: a.service,
        hasArrow: true,
      }));
    }
    if (type === 'album-detail') {
      const alb = coverFlowAlbums.find((a) => a.key === currentScreen.param);
      return (alb?.tracks || []).map((tr) => ({
        id: tr.id,
        label: tr.title,
        service: tr.service,
        isNowPlaying: playback.currentTrack?.id === tr.id,
      }));
    }
    if (type === 'songs') {
      return allTracks.map((tr) => ({
        id: tr.id,
        label: tr.title,
        service: tr.service,
        isNowPlaying: playback.currentTrack?.id === tr.id,
      }));
    }
    if (type === 'search-results') {
      return searchMatches.map((tr) => ({
        id: tr.id,
        label: tr.title,
        subtitle: tr.artist,
        artwork: tr.artwork,
        service: tr.service,
        isNowPlaying: playback.currentTrack?.id === tr.id,
      }));
    }
    if (type === 'services') {
      const svcs: StreamingService[] = ['youtube', 'spotify', 'soundcloud', 'apple', 'radio', 'local'];
      return [
        {
          id: '__open_connect__',
          label: strings.openStreamingHub,
          hasArrow: true,
        },
        ...svcs.map((svc) => {
          const count = allTracks.filter((tr) => tr.service === svc).length;
          const linkedUser =
            svc === 'youtube'
              ? connection.youtubeUser
              : svc === 'spotify'
                ? connection.spotifyUser
                : null;
          return {
            id: svc,
            label: SERVICE_META[svc].label,
            service: svc,
            subValue: linkedUser ? `● ${linkedUser} (${count})` : `${count} ${strings.tracks}`,
            hasArrow: true,
          };
        }),
      ];
    }
    if (type === 'service-tracks') {
      const svc = currentScreen.param as StreamingService;
      const mergedMap = new Map<string, Track>();
      for (const tr of [...allTracks, ...searchResults]) {
        if (tr.service === svc && !mergedMap.has(tr.id)) {
          mergedMap.set(tr.id, tr);
        }
      }
      const list = Array.from(mergedMap.values());
      if (list.length === 0) {
        return [
          {
            id: '__open_hub__',
            label:
              settings.language === 'ko'
                ? `${SERVICE_META[svc].label} 검색/연동 열기`
                : `Open ${SERVICE_META[svc].label} Hub`,
            hasArrow: true,
          },
        ];
      }
      return [
        {
          id: '__service_coverflow__',
          label:
            settings.language === 'ko'
              ? `Cover Flow (${list.length}개 앨범 자켓)`
              : `Cover Flow (${list.length} Jackets)`,
          hasArrow: true,
        },
        ...list.map((tr) => ({
          id: tr.id,
          label: tr.title,
          subtitle: tr.artist,
          artwork: tr.artwork,
          service: tr.service,
          isNowPlaying: playback.currentTrack?.id === tr.id,
        })),
        {
          id: '__open_hub__',
          label:
            settings.language === 'ko'
              ? `${SERVICE_META[svc].label} 더 검색 / 가져오기`
              : `More ${SERVICE_META[svc].label}`,
          hasArrow: true,
        },
      ];
    }
    if (type === 'settings') {
      const items: ListMenuRow[] = [
        { id: 'openHub', label: strings.openStreamingHub, hasArrow: true },
        ...(nativeBridge.isNative()
          ? [{ id: 'switchWebsite', label: strings.switchWebsite, hasArrow: true }]
          : []),
        ...(nativeBridge.getPlatform() === 'android'
          ? [
              {
                id: 'externalMediaPerm',
                label: strings.externalMediaLink,
                subValue: externalMediaAccess ? strings.connected : strings.permissionNeeded,
                hasArrow: true,
              },
            ]
          : []),
        {
          id: 'installPwa',
          label: strings.installApp,
          subValue: isInstalled
            ? strings.installed
            : canPromptInstall
              ? 'Ready'
              : strings.installGuide,
          hasArrow: !isInstalled,
        },
        {
          id: 'showHubButton',
          label: strings.hubQuickButton,
          subValue: settings.showHubButton ? strings.on : strings.off,
        },
        { id: 'theme', label: strings.finish, subValue: THEME_LABELS[settings.theme][settings.language] },
        { id: 'clicker', label: strings.clicker, subValue: settings.clickerEnabled ? strings.on : strings.off },
        {
          id: 'haptics',
          label: strings.haptics,
          subValue: HAPTIC_LABELS[settings.hapticLevel][settings.language],
        },
        {
          id: 'backlight',
          label: strings.backlight,
          subValue: BACKLIGHT_LABELS[settings.backlightTimer][settings.language],
        },
        {
          id: 'brightness',
          label: strings.brightness,
          subValue: `${settings.brightness}%`,
        },
        { id: 'eq', label: strings.eq, subValue: EQ_LABELS[settings.eqPreset][settings.language] },
        { id: 'shuffle', label: strings.shuffle, subValue: settings.shuffle ? strings.on : strings.off },
        { id: 'repeat', label: strings.repeat, subValue: REPEAT_LABELS[settings.repeat][settings.language] },
        { id: 'language', label: strings.language, subValue: settings.language === 'ko' ? '한국어' : 'English' },
        {
          id: 'appleBridge',
          label: strings.appleBridge,
          subValue: settings.appleFullTrackBridge ? strings.on : '30s',
        },
        { id: 'about', label: strings.about, hasArrow: true },
        { id: 'reset', label: strings.resetLibrary },
      ];
      return items;
    }
    if (type === 'about') {
      const batLabel = battery.supported
        ? `${Math.round(battery.level * 100)}%${battery.charging ? ` (${strings.charging})` : ''}`
        : settings.language === 'ko'
          ? '브라우저 제한'
          : 'Limited';
      const plat = nativeBridge.getPlatform();
      const shellLabel =
        plat === 'ios' ? 'iOS Native' : plat === 'android' ? 'Android Native' : 'Web / PWA';
      return [
        { id: 'model', label: strings.aboutModel, subValue: 'iPod Classic Web' },
        ...(connection.youtubeUser
          ? [{ id: 'yt_user', label: 'YouTube', subValue: connection.youtubeUser }]
          : []),
        ...(connection.spotifyUser
          ? [{ id: 'sp_user', label: 'Spotify', subValue: connection.spotifyUser }]
          : []),
        { id: 'shell', label: strings.aboutShell, subValue: shellLabel },
        ...(plat === 'android'
          ? [
              {
                id: 'external_media',
                label: strings.externalMediaLink,
                subValue: externalMediaAccess
                  ? externalMedia?.active && externalMedia.sourceApp
                    ? externalMedia.sourceApp
                    : strings.connected
                  : strings.permissionNeeded,
              },
            ]
          : []),
        { id: 'battery', label: strings.aboutBattery, subValue: batLabel },
        { id: 'capacity', label: strings.aboutLibrary, subValue: `${allTracks.length} ${strings.tracks}` },
        {
          id: 'backend',
          label: strings.aboutApiBridge,
          subValue: connection.backendOnline ? 'Online' : 'Offline',
        },
        { id: 'ytdlp', label: 'yt-dlp', subValue: connection.ytdlpVersion || '-' },
        { id: 'services', label: strings.aboutServices, subValue: 'YT · SP · SC · AM' },
      ];
    }
    return [];
  }, [
    allPlaylists,
    allTracks,
    artists,
    battery.charging,
    battery.level,
    battery.supported,
    canPromptInstall,
    connection.backendOnline,
    connection.spotifyUser,
    connection.youtubeUser,
    connection.ytdlpVersion,
    coverFlowAlbums,
    currentScreen.param,
    currentScreen.type,
    externalMedia?.active,
    externalMedia?.sourceApp,
    externalMediaAccess,
    isInstalled,
    playback.currentTrack?.id,
    searchMatches,
    searchResults,
    settings,
    strings,
  ]);

  // Continuous Fast-Forward / Rewind when holding Next / Prev
  const handleSeekHold = useCallback(
    (dir: 1 | -1) => {
      if (!displayPlayback.currentTrack || displayPlayback.currentTrack.service === 'radio') return;
      handleTransportSeek(displayPlayback.currentTime + dir * 6);
      setSeekIndicator(dir > 0 ? 'ff' : 'rw');
      if (seekIndTimerRef.current !== null) window.clearTimeout(seekIndTimerRef.current);
      seekIndTimerRef.current = window.setTimeout(() => setSeekIndicator(null), 500);
    },
    [displayPlayback.currentTime, displayPlayback.currentTrack, handleTransportSeek],
  );

  // Wheel rotation handler with authentic Quick-Scroll acceleration & letter overlay
  const handleScroll = useCallback(
    (dir: 1 | -1) => {
      const type = currentScreen.type;

      if (type === 'now-playing') {
        if (npMode === 'scrub') {
          handleTransportSeek(displayPlayback.currentTime + dir * 5);
          scheduleNpAutoReturn('scrub');
          return;
        }
        if (npMode === 'rating' && displayPlayback.currentTrack) {
          const cur = ratings[displayPlayback.currentTrack.id] || 0;
          const next = Math.max(0, Math.min(5, cur + dir));
          setRatings((prev) => ({ ...prev, [displayPlayback.currentTrack!.id]: next }));
          scheduleNpAutoReturn('rating');
          return;
        }
        // Default: adjust volume (25 smooth steps, real GainNode volume on iOS & Android)
        updateSettings({
          volume: Math.max(0, Math.min(1, Number((settings.volume + dir * 0.04).toFixed(2)))),
        });
        setShowVolumeBar(true);
        if (volTimerRef.current) window.clearTimeout(volTimerRef.current);
        volTimerRef.current = window.setTimeout(() => setShowVolumeBar(false), 1800);
        return;
      }

      if (type === 'coverflow') {
        if (cfFlipped) {
          const alb = activeCoverFlowAlbums[currentScreen.selectedIndex];
          if (!alb) return;
          const next = Math.max(0, Math.min(alb.tracks.length - 1, cfTrackIdx + dir));
          setCfTrackIdx(next);
        } else {
          const max = Math.max(0, activeCoverFlowAlbums.length - 1);
          const next = Math.max(0, Math.min(max, currentScreen.selectedIndex + dir));
          updateCurrentIndex(next);
        }
        return;
      }

      const len =
        type === 'main'
          ? mainItems.length
          : type === 'search'
            ? SEARCH_WHEEL_CHARS.length
            : activeListRows.length;
      if (len === 0) return;

      // Measure scroll speed for authentic Quick-Scroll acceleration
      const now = performance.now();
      scrollTimesRef.current = scrollTimesRef.current.filter((ts) => now - ts < 320);
      scrollTimesRef.current.push(now);
      const speed = scrollTimesRef.current.length;
      const isListScreen = type !== 'main' && type !== 'search' && len > 8;
      const step = isListScreen ? (speed >= 7 ? 3 : speed >= 4 ? 2 : 1) : 1;

      const next = Math.max(0, Math.min(len - 1, currentScreen.selectedIndex + dir * step));
      updateCurrentIndex(next);

      if (isListScreen && speed >= 4) {
        const label = activeListRows[next]?.label || '';
        setQuickScrollLetter(getInitialChar(label));
        if (quickLetterTimerRef.current !== null) {
          window.clearTimeout(quickLetterTimerRef.current);
        }
        quickLetterTimerRef.current = window.setTimeout(() => {
          setQuickScrollLetter(null);
        }, 750);
      }
    },
    [
      activeCoverFlowAlbums,
      activeListRows,
      cfFlipped,
      cfTrackIdx,
      currentScreen.selectedIndex,
      currentScreen.type,
      mainItems.length,
      npMode,
      displayPlayback.currentTime,
      displayPlayback.currentTrack,
      handleTransportSeek,
      ratings,
      scheduleNpAutoReturn,
      settings.volume,
      updateCurrentIndex,
      updateSettings,
    ],
  );

  // Authentic long-press Center Select -> add highlighted track to On-The-Go with 3x blink
  const handleSelectLongPress = useCallback(() => {
    const type = currentScreen.type;
    if (
      type !== 'playlist-detail' &&
      type !== 'artist-detail' &&
      type !== 'album-detail' &&
      type !== 'songs' &&
      type !== 'service-tracks' &&
      type !== 'search-results'
    ) {
      return;
    }
    const row = activeListRows[currentScreen.selectedIndex];
    if (!row || row.id === '__open_hub__') return;
    const track = allTracks.find((tr) => tr.id === row.id);
    if (!track) return;

    setOnTheGoIds((prev) => (prev.includes(track.id) ? prev : [...prev, track.id]));
    setBlinkingRowId(track.id);
    if (blinkTimerRef.current !== null) window.clearTimeout(blinkTimerRef.current);
    blinkTimerRef.current = window.setTimeout(() => setBlinkingRowId(null), 600);
  }, [activeListRows, allTracks, currentScreen.selectedIndex, currentScreen.type]);

  // Handle Click Wheel character picker inside Search screen
  const handleSearchCharPick = useCallback(
    (charIdx: number) => {
      const ch = SEARCH_WHEEL_CHARS[charIdx];
      if (!ch) return;
      if (ch === '__kb__') {
        openKeyboardPopup();
      } else if (ch === '⌫') {
        setIpodSearchQuery((q) => q.slice(0, -1));
      } else if (ch === '␣') {
        setIpodSearchQuery((q) => `${q} `);
      } else if (ch === '__results__') {
        pushScreen({
          id: `search_res_${Date.now()}`,
          type: 'search-results',
          title: ipodSearchQuery.trim() || strings.search,
          selectedIndex: 0,
        });
      } else if (ch === '__online__') {
        const q = ipodSearchQuery.trim() || 'city pop';
        const targetSvc: 'youtube' | 'apple' =
          connection.backendOnline || connection.youtubeAccessToken || youtubeApiKey.trim()
            ? 'youtube'
            : 'apple';
        setSearchService(targetSvc);
        setSearchQuery(q);
        openServiceHub('search');
        runSearch(q, targetSvc);
      } else {
        setIpodSearchQuery((q) => q + ch);
      }
    },
    [
      connection.backendOnline,
      connection.youtubeAccessToken,
      ipodSearchQuery,
      openKeyboardPopup,
      openServiceHub,
      pushScreen,
      runSearch,
      strings.search,
      youtubeApiKey,
    ],
  );

  // Select handler (Center button or row click)
  const executeSelectAt = useCallback(
    (index: number) => {
      const type = currentScreen.type;

      if (type === 'now-playing') {
        const order: NowPlayingOverlayMode[] = ['progress', 'scrub', 'rating', 'info'];
        const nextMode = order[(order.indexOf(npMode) + 1) % order.length];
        setNpMode(nextMode);
        scheduleNpAutoReturn(nextMode);
        return;
      }

      if (type === 'coverflow') {
        const alb = activeCoverFlowAlbums[index];
        if (!alb) return;
        if (!cfFlipped) {
          setCfFlipped(true);
          setCfTrackIdx(0);
        } else {
          const tr = alb.tracks[cfTrackIdx] || alb.tracks[0];
          if (tr) {
            const context =
              alb.tracks.length > 1
                ? alb.tracks
                : activeCoverFlowAlbums.flatMap((a) => a.tracks);
            playAndOpenNowPlaying(tr, context);
          }
        }
        return;
      }

      if (type === 'search') {
        handleSearchCharPick(index);
        return;
      }

      if (type === 'main') {
        const item = mainItems[index];
        if (!item) return;
        if (item.id === 'music') {
          pushScreen({ id: 'music', type: 'music', title: strings.music, selectedIndex: 0 });
        } else if (item.id === 'coverflow') {
          pushScreen({
            id: 'coverflow',
            type: 'coverflow',
            title: strings.coverFlow,
            selectedIndex: Math.min(2, Math.max(0, coverFlowAlbums.length - 1)),
          });
        } else if (item.id === 'services') {
          pushScreen({
            id: 'services',
            type: 'services',
            title: strings.services,
            selectedIndex: 0,
          });
        } else if (item.id === 'search') {
          pushScreen({ id: 'search', type: 'search', title: strings.search, selectedIndex: 0 });
          openKeyboardPopup();
        } else if (item.id === 'shuffle') {
          if (allTracks.length > 0) {
            const shuffled = [...allTracks].sort(() => Math.random() - 0.5);
            updateSettings({ shuffle: true });
            playAndOpenNowPlaying(shuffled[0], shuffled);
          }
        } else if (item.id === 'settings') {
          pushScreen({
            id: 'settings',
            type: 'settings',
            title: strings.settings,
            selectedIndex: 0,
          });
        } else if (item.id === 'now-playing') {
          pushScreen({
            id: `np_${Date.now()}`,
            type: 'now-playing',
            title: strings.nowPlaying,
            selectedIndex: 0,
          });
        }
        return;
      }

      const row = activeListRows[index];
      if (!row) return;

      if (type === 'music') {
        if (row.id === 'coverflow') {
          pushScreen({
            id: 'coverflow',
            type: 'coverflow',
            title: strings.coverFlow,
            selectedIndex: Math.min(2, Math.max(0, coverFlowAlbums.length - 1)),
          });
        } else if (row.id === 'playlists') {
          pushScreen({
            id: 'playlists',
            type: 'playlists',
            title: strings.playlists,
            selectedIndex: 0,
          });
        } else if (row.id === 'artists') {
          pushScreen({ id: 'artists', type: 'artists', title: strings.artists, selectedIndex: 0 });
        } else if (row.id === 'albums') {
          pushScreen({ id: 'albums', type: 'albums', title: strings.albums, selectedIndex: 0 });
        } else if (row.id === 'songs') {
          pushScreen({ id: 'songs', type: 'songs', title: strings.songs, selectedIndex: 0 });
        }
        return;
      }

      if (type === 'playlists') {
        pushScreen({
          id: `pl_${row.id}`,
          type: 'playlist-detail',
          title: row.label,
          selectedIndex: 0,
          param: row.id,
        });
        return;
      }

      if (type === 'artists') {
        pushScreen({
          id: `art_${row.id}`,
          type: 'artist-detail',
          title: row.label,
          selectedIndex: 0,
          param: row.id,
        });
        return;
      }

      if (type === 'albums') {
        pushScreen({
          id: `alb_${row.id}`,
          type: 'album-detail',
          title: row.label,
          selectedIndex: 0,
          param: row.id,
        });
        return;
      }

      if (type === 'services') {
        if (row.id === '__open_connect__') {
          openServiceHub('connect');
          return;
        }
        const svc = row.id as StreamingService;
        pushScreen({
          id: `svc_${svc}`,
          type: 'service-tracks',
          title: SERVICE_META[svc].label,
          selectedIndex: 0,
          param: svc,
        });
        return;
      }

      if (type === 'service-tracks' && row.id === '__service_coverflow__') {
        const svc = currentScreen.param as StreamingService;
        const merged = new Map<string, Track>();
        for (const tr of [...allTracks, ...searchResults]) {
          if (tr.service === svc && !merged.has(tr.id)) merged.set(tr.id, tr);
        }
        const albumsForSvc = buildCoverFlowAlbums(Array.from(merged.values()));
        pushScreen({
          id: `cf_${svc}_${Date.now()}`,
          type: 'coverflow',
          title: `${SERVICE_META[svc].label} · Cover Flow`,
          selectedIndex: Math.min(2, Math.max(0, albumsForSvc.length - 1)),
          param: svc,
        });
        return;
      }

      if (type === 'service-tracks' && row.id === '__open_hub__') {
        const svc = currentScreen.param as StreamingService;
        if (svc === 'youtube' || svc === 'soundcloud' || svc === 'apple' || svc === 'radio') {
          setSearchService(svc);
          openServiceHub('search');
        } else {
          openServiceHub('connect');
        }
        return;
      }

      if (
        type === 'playlist-detail' ||
        type === 'artist-detail' ||
        type === 'album-detail' ||
        type === 'songs' ||
        type === 'service-tracks' ||
        type === 'search-results'
      ) {
        const pool = [...allTracks, ...searchResults];
        const findTrack = (id: string) => pool.find((tr) => tr.id === id);
        const context = activeListRows
          .map((r) => findTrack(r.id))
          .filter((tr): tr is Track => Boolean(tr));
        const track = findTrack(row.id);
        if (track) playAndOpenNowPlaying(track, context);
        return;
      }

      if (type === 'settings') {
        if (row.id === 'openHub') {
          openServiceHub('search');
        } else if (row.id === 'switchWebsite') {
          nativeBridge.openSiteSwitcher();
        } else if (row.id === 'externalMediaPerm') {
          nativeBridge.openNotificationListenerSettings();
        } else if (row.id === 'installPwa') {
          if (isInstalled) return;
          if (canPromptInstall) {
            triggerInstall().catch(() => setShowInstallModal(true));
          } else {
            setShowInstallModal(true);
          }
        } else if (row.id === 'showHubButton') {
          const next = !settings.showHubButton;
          updateSettings({ showHubButton: next });
          if (window.innerWidth >= 768) setHubOpen(next);
        } else if (row.id === 'theme') {
          const next = THEME_ORDER[(THEME_ORDER.indexOf(settings.theme) + 1) % THEME_ORDER.length];
          updateSettings({ theme: next });
        } else if (row.id === 'clicker') {
          updateSettings({ clickerEnabled: !settings.clickerEnabled });
        } else if (row.id === 'haptics') {
          const next =
            HAPTIC_ORDER[(HAPTIC_ORDER.indexOf(settings.hapticLevel) + 1) % HAPTIC_ORDER.length];
          updateSettings({ hapticLevel: next });
          triggerHaptic(next, 'confirm');
        } else if (row.id === 'backlight') {
          const next =
            BACKLIGHT_ORDER[(BACKLIGHT_ORDER.indexOf(settings.backlightTimer) + 1) % BACKLIGHT_ORDER.length];
          updateSettings({ backlightTimer: next });
        } else if (row.id === 'brightness') {
          const next =
            BRIGHTNESS_ORDER[(BRIGHTNESS_ORDER.indexOf(settings.brightness) + 1) % BRIGHTNESS_ORDER.length];
          updateSettings({ brightness: next });
        } else if (row.id === 'eq') {
          const next = EQ_ORDER[(EQ_ORDER.indexOf(settings.eqPreset) + 1) % EQ_ORDER.length];
          updateSettings({ eqPreset: next });
        } else if (row.id === 'shuffle') {
          updateSettings({ shuffle: !settings.shuffle });
        } else if (row.id === 'repeat') {
          const next =
            REPEAT_ORDER[(REPEAT_ORDER.indexOf(settings.repeat) + 1) % REPEAT_ORDER.length];
          updateSettings({ repeat: next });
        } else if (row.id === 'language') {
          updateSettings({ language: settings.language === 'ko' ? 'en' : 'ko' });
        } else if (row.id === 'appleBridge') {
          updateSettings({ appleFullTrackBridge: !settings.appleFullTrackBridge });
        } else if (row.id === 'about') {
          pushScreen({ id: 'about', type: 'about', title: strings.about, selectedIndex: 0 });
        } else if (row.id === 'reset') {
          setCustomTracks([]);
          setCustomPlaylists([]);
          setLocalTracks([]);
          setOnTheGoIds([]);
          setRatings({});
          setIpodSearchQuery('');
          setSearchError(null);
          setQueue(STARTER_TRACKS);
          localStorage.removeItem(STORAGE_TRACKS);
          localStorage.removeItem(STORAGE_PLAYLISTS);
          localStorage.removeItem(STORAGE_ONTHEGO);
          localStorage.removeItem(STORAGE_RATINGS);
          triggerHaptic(settings.hapticLevel, 'confirm');
          setBlinkingRowId('reset');
          if (blinkTimerRef.current !== null) window.clearTimeout(blinkTimerRef.current);
          blinkTimerRef.current = window.setTimeout(() => setBlinkingRowId(null), 600);
          showLcdToast(strings.libraryResetDone);
        }
      }
    },
    [
      activeCoverFlowAlbums,
      activeListRows,
      allTracks,
      canPromptInstall,
      cfFlipped,
      cfTrackIdx,
      coverFlowAlbums,
      currentScreen.param,
      currentScreen.type,
      handleSearchCharPick,
      isInstalled,
      mainItems,
      npMode,
      openKeyboardPopup,
      openServiceHub,
      playAndOpenNowPlaying,
      pushScreen,
      scheduleNpAutoReturn,
      searchResults,
      setQueue,
      settings,
      showLcdToast,
      strings,
      triggerInstall,
      updateSettings,
    ],
  );

  const handleMenu = useCallback(() => {
    if (currentScreen.type === 'coverflow' && cfFlipped) {
      setCfFlipped(false);
      return;
    }
    popScreen();
  }, [cfFlipped, currentScreen.type, popScreen]);

  // Global keyboard shortcuts (disabled when typing in inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (keyboardPopupOpen && e.key === 'Escape') {
        e.preventDefault();
        closeKeyboardPopup();
        return;
      }
      if ((showShortcutsModal || showInstallModal) && e.key === 'Escape') {
        e.preventDefault();
        setShowShortcutsModal(false);
        setShowInstallModal(false);
        return;
      }
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (handleAnyInteraction()) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const dir: 1 | -1 =
          currentScreen.type === 'now-playing' && npMode !== 'scrub' ? -1 : 1;
        handleScroll(dir);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const dir: 1 | -1 =
          currentScreen.type === 'now-playing' && npMode !== 'scrub' ? 1 : -1;
        handleScroll(dir);
      } else if (e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        executeSelectAt(currentScreen.selectedIndex);
      } else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'ArrowLeft') {
        e.preventDefault();
        handleMenu();
      } else if (e.key === ' ') {
        e.preventDefault();
        handleTransportPlayPause();
      } else if (e.key === '[') {
        e.preventDefault();
        handleTransportPrev();
      } else if (e.key === ']') {
        e.preventDefault();
        handleTransportNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    closeKeyboardPopup,
    currentScreen.selectedIndex,
    currentScreen.type,
    executeSelectAt,
    handleAnyInteraction,
    handleMenu,
    handleScroll,
    keyboardPopupOpen,
    npMode,
    handleTransportNext,
    handleTransportPlayPause,
    handleTransportPrev,
    showInstallModal,
    showShortcutsModal,
  ]);

  const handleRemoveFromQueue = useCallback(
    (trackId: string) => {
      setQueue(playback.queue.filter((tr) => tr.id !== trackId));
    },
    [playback.queue, setQueue],
  );

  const handleClearImported = useCallback(() => {
    setCustomTracks([]);
    setCustomPlaylists([]);
    setLocalTracks([]);
    setOnTheGoIds([]);
    setQueue(STARTER_TRACKS);
  }, [setQueue]);

  // Render active LCD screen
  const renderLcdContent = () => {
    const enterClass = navDir === 'push' ? 'ipod-enter-push' : 'ipod-enter-pop';
    const key = currentScreen.id;

    if (currentScreen.type === 'main') {
      return (
        <div key={key} className={`h-full w-full ${enterClass}`}>
          <MainMenuView
            items={mainItems}
            selectedIndex={currentScreen.selectedIndex}
            tracks={allTracks}
            currentTrack={displayPlayback.currentTrack}
            theme={settings.theme}
            youtubeUser={connection.youtubeUser}
            spotifyUser={connection.spotifyUser}
            externalSourceApp={useExternalMode ? externalMedia?.sourceApp : null}
            onItemClick={(idx) => {
              resetBacklightTimer();
              triggerHaptic(settings.hapticLevel, 'tap');
              updateCurrentIndex(idx);
              executeSelectAt(idx);
            }}
          />
        </div>
      );
    }

    if (currentScreen.type === 'coverflow') {
      return (
        <div key={key} className={`h-full w-full ${enterClass}`}>
          <CoverFlowView
            albums={activeCoverFlowAlbums}
            selectedIndex={Math.min(
              currentScreen.selectedIndex,
              Math.max(0, activeCoverFlowAlbums.length - 1),
            )}
            flipped={cfFlipped}
            flippedTrackIndex={cfTrackIdx}
            onSelectAlbum={(idx) => {
              if (idx === currentScreen.selectedIndex) {
                setCfFlipped((v) => !v);
                setCfTrackIdx(0);
              } else {
                updateCurrentIndex(idx);
                setCfFlipped(false);
              }
            }}
            onPlayTrack={(tr, albumTracks) =>
              playAndOpenNowPlaying(
                tr,
                albumTracks.length > 1
                  ? albumTracks
                  : activeCoverFlowAlbums.flatMap((a) => a.tracks),
              )
            }
          />
        </div>
      );
    }

    if (currentScreen.type === 'now-playing') {
      return (
        <div key={key} className={`h-full w-full ${enterClass}`}>
          <NowPlayingView
            playback={displayPlayback}
            mode={npMode}
            showVolumeBar={showVolumeBar}
            volume={settings.volume}
            eqPreset={settings.eqPreset}
            lang={settings.language}
            strings={strings}
            rating={displayPlayback.currentTrack ? ratings[displayPlayback.currentTrack.id] || 0 : 0}
            seekIndicator={seekIndicator}
            onSeek={handleTransportSeek}
          />
        </div>
      );
    }

    if (currentScreen.type === 'search') {
      return (
        <div key={key} className={`h-full w-full ${enterClass}`}>
          <InScreenSearchView
            query={ipodSearchQuery}
            selectedIndex={currentScreen.selectedIndex}
            matches={searchMatches}
            lang={settings.language}
            onPickCharIndex={(idx) => {
              updateCurrentIndex(idx);
              handleSearchCharPick(idx);
            }}
            onPlayMatch={(tr, list) => playAndOpenNowPlaying(tr, list)}
          />
        </div>
      );
    }

    return (
      <div key={key} className={`h-full w-full ${enterClass}`}>
        <ListMenuView
          rows={activeListRows}
          selectedIndex={currentScreen.selectedIndex}
          emptyText={strings.emptyList}
          quickScrollLetter={quickScrollLetter}
          blinkingRowId={blinkingRowId}
          onRowClick={(idx) => {
            resetBacklightTimer();
            triggerHaptic(settings.hapticLevel, 'tap');
            updateCurrentIndex(idx);
            executeSelectAt(idx);
          }}
        />
      </div>
    );
  };

  return (
    <div
      className="relative flex h-[100dvh] flex-col overflow-hidden transition-colors duration-200 md:h-auto md:min-h-[100dvh] md:overflow-visible"
      style={{ backgroundColor: tk.deskBg, color: tk.text }}
    >
      {/* Subtle in-viewport YouTube IFrame Player Host (prevents Chromium/WebView background throttling & resume stalls) */}
      <div
        className="pointer-events-none fixed right-0 bottom-0 -z-10 h-[2px] w-[2px] overflow-hidden opacity-[0.01]"
        aria-hidden="true"
      >
        <div id="yt-ipod-player" />
      </div>

      {/* Minimal Top Studio Strip (Desktop only — theme-synced flat matte) */}
      <header
        className="hidden h-14 shrink-0 items-center justify-between border-b px-4 transition-colors duration-200 md:flex md:px-7"
        style={{ backgroundColor: tk.headerBg, borderColor: tk.border }}
      >
        <div className="flex items-center gap-3">
          <span
            className="hidden rounded-full px-3 py-1 text-[11px] font-medium sm:inline"
            style={{ backgroundColor: tk.pillBg, color: tk.textMuted }}
          >
            YouTube Music · Spotify · SoundCloud · Apple Music · Radio
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Hardware Finish Swatches */}
          <div
            className="flex items-center gap-1.5 rounded-full border px-2 py-1"
            style={{ backgroundColor: tk.pillBg, borderColor: tk.border }}
          >
            {(
              [
                { id: 'silver', bg: '#d4d7dc' },
                { id: 'black', bg: '#24262b' },
                { id: 'u2', bg: '#c81424' },
                { id: 'white', bg: '#f4f5f7' },
              ] as const
            ).map((sw) => (
              <button
                key={sw.id}
                type="button"
                onClick={() => updateSettings({ theme: sw.id })}
                title={THEME_LABELS[sw.id][settings.language]}
                className={`h-4 w-4 cursor-pointer rounded-full border border-black/15 transition-transform hover:scale-110 ${
                  settings.theme === sw.id ? 'ring-2 ring-offset-1' : ''
                }`}
                style={{
                  background: sw.bg,
                  ...(settings.theme === sw.id
                    ? { ['--tw-ring-color' as string]: tk.accent, ['--tw-ring-offset-color' as string]: tk.headerBg }
                    : {}),
                }}
                aria-label={`Theme ${sw.id}`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowShortcutsModal(true)}
            className="hidden cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-opacity hover:opacity-85 md:flex"
            style={{
              borderColor: tk.border,
              backgroundColor: tk.pillBg,
              color: tk.text,
            }}
          >
            <Keyboard size={14} />
            {strings.shortcuts}
          </button>

          <button
            type="button"
            onClick={() => setHubOpen((v) => !v)}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-85"
            style={{
              borderColor: tk.border,
              backgroundColor: tk.cardBg,
              color: tk.text,
            }}
          >
            <SidebarSimple size={14} />
            {hubOpen ? strings.hideHub : strings.showHub}
          </button>
        </div>
      </header>

      {/* Main Stage: Pure full-bleed iPod on mobile, Desk Studio on desktop */}
      <main className="m-0 flex h-[100dvh] w-full flex-1 flex-col items-center justify-center overflow-hidden p-0 md:mx-auto md:h-auto md:max-w-[1160px] md:gap-8 md:overflow-visible md:px-4 md:py-6 lg:flex-row lg:items-center lg:gap-12">
        {/* Authentic iPod Classic Hardware */}
        <div className="h-[100dvh] w-full shrink-0 md:h-auto md:w-auto md:origin-center md:scale-95 xl:scale-100">
          <IPodHardware
            theme={settings.theme}
            clickerEnabled={settings.clickerEnabled}
            hapticLevel={settings.hapticLevel}
            brightness={settings.brightness}
            batteryLevel={battery.level}
            batteryCharging={battery.charging}
            statusTitle={resolveScreenTitle(
              currentScreen,
              strings,
              settings.language,
              (settings.ownerName || '').trim() ||
                connection.youtubeUser ||
                connection.spotifyUser ||
                '',
            )}
            isPlaying={displayPlayback.isPlaying}
            hasTrack={Boolean(displayPlayback.currentTrack)}
            activeService={displayPlayback.currentTrack?.service}
            isSleeping={isSleeping}
            isBacklightDimmed={isBacklightDimmed}
            showMobileHubButton={settings.showHubButton}
            hubButtonLabel={strings.hubTitle}
            lcdToast={lcdToast}
            onScroll={handleScroll}
            onMenu={handleMenu}
            onMenuLongPress={popToMain}
            onSelect={() => executeSelectAt(currentScreen.selectedIndex)}
            onSelectLongPress={handleSelectLongPress}
            onPlayPause={handleTransportPlayPause}
            onPlayPauseLongPress={handleToggleSleep}
            onNext={handleTransportNext}
            onPrev={handleTransportPrev}
            onSeekHold={handleSeekHold}
            onAnyInteraction={handleAnyInteraction}
            onOpenMobileHub={() => setMobileHubOpen(true)}
          >
            {renderLcdContent()}
          </IPodHardware>
        </div>

        {/* Desktop Collapsible Companion Service Hub */}
        {hubOpen && (
          <div className="hidden w-full max-w-[460px] md:block">
            <ServiceHub
              activeTab={hubTab}
              onTabChange={setHubTab}
              searchService={searchService}
              onSearchServiceChange={(svc) => {
                setSearchService(svc);
                if (svc === 'radio') runSearch(searchQuery || '', 'radio');
              }}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              searchResults={searchResults}
              isSearching={isSearching}
              searchError={searchError}
              onRunSearch={runSearch}
              onPlayTrack={playAndOpenNowPlaying}
              onAddTrack={addTrackToLibrary}
              libraryIds={libraryIds}
              onImportUrl={handleImportUrl}
              onAddLocalFiles={handleAddLocalFiles}
              queue={playback.queue}
              currentTrackId={playback.currentTrack?.id || null}
              onRemoveFromQueue={handleRemoveFromQueue}
              onClearImported={handleClearImported}
              connection={connection}
              settings={settings}
              onUpdateSettings={updateSettings}
              onSyncSpotify={handleSyncSpotify}
              onDisconnectSpotify={handleDisconnectSpotify}
              onSyncYouTube={handleSyncYouTube}
              onDisconnectYouTube={handleDisconnectYouTube}
              strings={strings}
              onOpenSearchCoverFlow={openSearchCoverFlow}
              youtubeApiKey={youtubeApiKey}
              onSaveYouTubeApiKey={(key) => {
                saveYouTubeApiKey(key);
                setYoutubeApiKey(key.trim());
              }}
            />
          </div>
        )}
      </main>

      {/* Mobile Slide-up Service Hub Bottom Sheet (opened from Settings → 스트리밍 허브 열기) */}
      {mobileHubOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-xs md:hidden"
          onClick={() => setMobileHubOpen(false)}
        >
          <div className="w-full" onClick={(e) => e.stopPropagation()}>
            <ServiceHub
              activeTab={hubTab}
              onTabChange={setHubTab}
              searchService={searchService}
              onSearchServiceChange={(svc) => {
                setSearchService(svc);
                if (svc === 'radio') runSearch(searchQuery || '', 'radio');
              }}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              searchResults={searchResults}
              isSearching={isSearching}
              searchError={searchError}
              onRunSearch={runSearch}
              onPlayTrack={playAndOpenNowPlaying}
              onAddTrack={addTrackToLibrary}
              libraryIds={libraryIds}
              onImportUrl={handleImportUrl}
              onAddLocalFiles={handleAddLocalFiles}
              queue={playback.queue}
              currentTrackId={playback.currentTrack?.id || null}
              onRemoveFromQueue={handleRemoveFromQueue}
              onClearImported={handleClearImported}
              connection={connection}
              settings={settings}
              onUpdateSettings={updateSettings}
              onSyncSpotify={handleSyncSpotify}
              onDisconnectSpotify={handleDisconnectSpotify}
              onSyncYouTube={handleSyncYouTube}
              onDisconnectYouTube={handleDisconnectYouTube}
              strings={strings}
              isMobileSheet
              onClose={() => setMobileHubOpen(false)}
              onOpenSearchCoverFlow={openSearchCoverFlow}
              youtubeApiKey={youtubeApiKey}
              onSaveYouTubeApiKey={(key) => {
                saveYouTubeApiKey(key);
                setYoutubeApiKey(key.trim());
              }}
            />
          </div>
        </div>
      )}

      {/* Always-mounted Keyboard Popup (opens native mobile virtual keyboard synchronously) */}
      <KeyboardSearchPopup
        open={keyboardPopupOpen}
        inputRef={keyboardInputRef}
        theme={settings.theme}
        lang={settings.language}
        query={ipodSearchQuery}
        onQueryChange={setIpodSearchQuery}
        localMatchCount={searchMatches.length}
        onClose={closeKeyboardPopup}
        onSubmitOnlineSearch={(q) => {
          closeKeyboardPopup();
          setSearchQuery(q);
          openServiceHub('search');
          runSearch(q);
        }}
        onSubmitLocalResults={() => {
          closeKeyboardPopup();
          pushScreen({
            id: `search_res_${Date.now()}`,
            type: 'search-results',
            title: ipodSearchQuery.trim() || strings.search,
            selectedIndex: 0,
          });
        }}
        onSubmitUrlImport={async (url) => {
          await handleImportUrl(url);
          closeKeyboardPopup();
        }}
      />

      {/* Install Guide & Shortcuts Modals (theme-synced) */}
      {showInstallModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setShowInstallModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl"
            style={{ backgroundColor: tk.hubBg, borderColor: tk.border, color: tk.text }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold" style={{ color: tk.text }}>
                {strings.installApp}
              </h3>
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="cursor-pointer rounded-md p-1 transition-opacity hover:opacity-75"
                style={{ color: tk.textMuted }}
                aria-label="Close install guide"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3 text-xs leading-relaxed" style={{ color: tk.textMuted }}>
              {isIos ? (
                <>
                  <p className="font-semibold" style={{ color: tk.text }}>
                    iPhone / iPad (Safari)
                  </p>
                  {settings.language === 'ko' ? (
                    <ol className="list-decimal space-y-1.5 pl-4">
                      <li>Safari 하단의 <strong>공유(□↑)</strong> 버튼을 누릅니다.</li>
                      <li>메뉴를 내려 <strong>홈 화면에 추가</strong>를 선택합니다.</li>
                      <li>오른쪽 상단 <strong>추가</strong>를 누르면 주소창 없는 실제 iPod Classic 앱으로 실행됩니다.</li>
                    </ol>
                  ) : (
                    <ol className="list-decimal space-y-1.5 pl-4">
                      <li>Tap the <strong>Share (□↑)</strong> button at the bottom of Safari.</li>
                      <li>Scroll down and choose <strong>Add to Home Screen</strong>.</li>
                      <li>Tap <strong>Add</strong> to launch full-screen like a native iPod Classic.</li>
                    </ol>
                  )}
                </>
              ) : (
                <>
                  <p className="font-semibold" style={{ color: tk.text }}>
                    {settings.language === 'ko'
                      ? 'Android / Desktop 설치 방법'
                      : 'Install on Android / Desktop'}
                  </p>
                  {settings.language === 'ko' ? (
                    <ol className="list-decimal space-y-1.5 pl-4">
                      <li>
                        <strong>Android (Chrome)</strong>: 우측 상단 메뉴(⋮) →{' '}
                        <strong>앱 설치</strong> 또는 <strong>홈 화면에 추가</strong>
                      </li>
                      <li>
                        <strong>PC (Chrome / Edge)</strong>: 주소창 우측{' '}
                        <strong>설치 아이콘(⊕)</strong> 클릭
                      </li>
                      <li>
                        <strong>iPhone (Safari)</strong>: 하단 <strong>공유(□↑)</strong> →{' '}
                        <strong>홈 화면에 추가</strong>
                      </li>
                    </ol>
                  ) : (
                    <ol className="list-decimal space-y-1.5 pl-4">
                      <li>
                        <strong>Android (Chrome)</strong>: Menu (⋮) →{' '}
                        <strong>Install app</strong> or <strong>Add to Home screen</strong>
                      </li>
                      <li>
                        <strong>Desktop (Chrome / Edge)</strong>: Click the{' '}
                        <strong>Install icon (⊕)</strong> in the address bar
                      </li>
                      <li>
                        <strong>iPhone (Safari)</strong>: Tap <strong>Share (□↑)</strong> →{' '}
                        <strong>Add to Home Screen</strong>
                      </li>
                    </ol>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showShortcutsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setShowShortcutsModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl"
            style={{ backgroundColor: tk.hubBg, borderColor: tk.border, color: tk.text }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold" style={{ color: tk.text }}>
                {strings.shortcuts}
              </h3>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="cursor-pointer rounded-md p-1 transition-opacity hover:opacity-75"
                style={{ color: tk.textMuted }}
                aria-label="Close shortcuts"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {(settings.language === 'ko'
                ? [
                    ['↑ / ↓', '클릭 휠 회전 / 재생 중 볼륨 조절'],
                    ['Enter / →', '중앙 선택 (길게 누르면 On-The-Go 추가)'],
                    ['Esc / ←', 'MENU (길게 누르면 최상단 메인 메뉴)'],
                    ['Space', '재생 / 일시정지 (⏯ 길게 누르면 잠자기/깨우기)'],
                    ['[ / ]', '이전 / 다음 곡 (⏮/⏭ 길게 누르면 탐색)'],
                  ]
                : [
                    ['↑ / ↓', 'Rotate wheel / Volume up & down'],
                    ['Enter / →', 'Select (Hold: Add to On-The-Go)'],
                    ['Esc / ←', 'MENU (Hold: Return to main menu)'],
                    ['Space', 'Play / Pause (Hold: Sleep / Wake)'],
                    ['[ / ]', 'Prev / Next track (Hold: Scrub)'],
                  ]
              ).map(([keyCap, desc]) => (
                <div key={keyCap} className="flex items-center justify-between gap-3">
                  <kbd
                    className="shrink-0 rounded px-2 py-0.5 font-mono text-[11px] font-semibold"
                    style={{ backgroundColor: tk.accentSoft, color: tk.accentText }}
                  >
                    {keyCap}
                  </kbd>
                  <span className="text-right" style={{ color: tk.textMuted }}>
                    {desc}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
