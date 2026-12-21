import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, MusicNotes, X } from '@phosphor-icons/react';
import type {
  BacklightTimer,
  BrightnessLevel,
  HapticLevel,
  IPodSettings,
  IPodTheme,
  MenuScreen,
  PlaybackState,
  StreamingService,
  Track,
} from './types/music';
import {
  EXTERNAL_MUSIC_APPS,
  findExternalAppByPackage,
  mapPackageToColor,
} from './data/externalApps';
import {
  BACKLIGHT_LABELS,
  HAPTIC_LABELS,
  THEME_LABELS,
  t,
  type I18nStrings,
} from './i18n/strings';
import { triggerHaptic } from './audio/haptics';
import { useBatteryStatus } from './hooks/useBatteryStatus';
import {
  nativeBridge,
  type DevicePhotoAlbum,
  type DevicePhotoItem,
  type DeviceVideoItem,
  type ExternalMediaState,
  type ExternalQueueState,
} from './services/nativeBridge';
import { IPodHardware } from './components/ipod/IPodHardware';
import { AnalogClockFace, MainMenuView, type MainMenuItem } from './components/ipod/MainMenuView';
import { ListMenuView, type ListMenuRow } from './components/ipod/ListMenuView';
import { MediaSplitMenuView } from './components/ipod/MediaSplitMenuView';
import { PhotoGridView } from './components/ipod/PhotoGridView';
import { VideoPlayerView } from './components/ipod/VideoPlayerView';
import {
  NowPlayingView,
  type NowPlayingOverlayMode,
} from './components/ipod/NowPlayingView';
import { getThemeTokens } from './theme/themeTokens';

const STORAGE_SETTINGS = 'ipod_classic_settings_v1';
const STORAGE_EXTERNAL_PLAYLISTS = 'ipod_external_playlists_v1';
const LEGACY_DEMO_KEYS = [
  'ipod_classic_custom_tracks_v1',
  'ipod_classic_custom_playlists_v1',
  'ipod_classic_ratings_v1',
  'ipod_classic_onthego_v1',
  'ipod_spotify_auth_v1',
  'ipod_spotify_client_id',
  'ipod_youtube_auth_v1',
  'ipod_youtube_client_id',
  'ipod_yt_api_key_v1',
];

interface SavedPlaylistLink {
  id: string;
  name: string;
  url: string;
  badgeText: string;
  badgeColor: string;
}

function detectPlaylistBadge(rawUrl: string): { badgeText: string; badgeColor: string } {
  const lower = rawUrl.toLowerCase();
  if (lower.includes('music.youtube.com') || lower.includes('youtube.com') || lower.includes('youtu.be')) {
    return { badgeText: 'YT', badgeColor: '#e11d48' };
  }
  if (lower.includes('spotify.com')) return { badgeText: 'SP', badgeColor: '#16a34a' };
  if (lower.includes('melon.com')) return { badgeText: 'ML', badgeColor: '#00cd3c' };
  if (lower.includes('genie.co.kr')) return { badgeText: 'GN', badgeColor: '#0ea5e9' };
  if (lower.includes('music-flo.com')) return { badgeText: 'FL', badgeColor: '#4f46e5' };
  if (lower.includes('vibe.naver.com')) return { badgeText: 'VB', badgeColor: '#ec4899' };
  if (lower.includes('bugs.co.kr')) return { badgeText: 'BG', badgeColor: '#f97316' };
  if (lower.includes('music.apple.com')) return { badgeText: 'AM', badgeColor: '#f43f5e' };
  if (lower.includes('soundcloud.com')) return { badgeText: 'SC', badgeColor: '#ea580c' };
  return { badgeText: 'PL', badgeColor: '#52525b' };
}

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
const BACKLIGHT_ORDER: BacklightTimer[] = ['always', '5s', '10s', '20s', 'off'];
const BRIGHTNESS_ORDER: BrightnessLevel[] = [100, 75, 50, 25];
const HAPTIC_ORDER: HapticLevel[] = ['off', 'light', 'medium', 'strong'];

function formatStopwatch(ms: number): string {
  const totalCs = Math.floor(Math.max(0, ms) / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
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
          ? `${ownerLabel}의 플레이어`
          : `${ownerLabel}'s Player`
        : strings.ipod;
    case 'music':
      return strings.music;
    case 'coverflow':
      return strings.coverFlow;
    case 'playlists':
      return strings.playlists;
    case 'artists':
      return strings.artists;
    case 'artist-detail':
      return screen.title || strings.artists;
    case 'albums':
      return strings.albums;
    case 'songs':
      return strings.songs;
    case 'search':
      return strings.search;
    case 'videos':
      return strings.videos;
    case 'video-viewer':
      return screen.title || strings.videos;
    case 'photos':
      return strings.photos;
    case 'photo-grid':
      return screen.title || strings.photoLibrary;
    case 'photo-viewer':
      return screen.title || strings.photos;
    case 'extras':
      return strings.extras;
    case 'clock':
      return strings.clock;
    case 'stopwatch':
      return strings.stopwatch;
    case 'external-queue':
      return strings.liveQueue;
    case 'external-apps':
      return strings.musicApps;
    case 'now-playing':
      return strings.nowPlaying;
    case 'settings':
      return strings.settings;
    case 'about':
      return strings.about;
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

  // Authentic iPod OS hardware states
  const [isSleeping, setIsSleeping] = useState(false);
  const [isBacklightDimmed, setIsBacklightDimmed] = useState(false);
  const [lcdToast, setLcdToast] = useState<string | null>(null);
  const [seekIndicator, setSeekIndicator] = useState<'ff' | 'rw' | null>(null);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);

  // External music app controller states
  const [externalMedia, setExternalMedia] = useState<ExternalMediaState | null>(null);
  const [externalQueue, setExternalQueue] = useState<ExternalQueueState>({
    title: '',
    activeQueueId: -1,
    items: [],
  });
  const [savedPlaylists, setSavedPlaylists] = useState<SavedPlaylistLink[]>(() =>
    loadJson<SavedPlaylistLink[]>(STORAGE_EXTERNAL_PLAYLISTS, []),
  );
  const [showAddPlaylistModal, setShowAddPlaylistModal] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [newPlUrl, setNewPlUrl] = useState('');
  const [newPlError, setNewPlError] = useState<string | null>(null);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [externalMediaAccess, setExternalMediaAccess] = useState<boolean>(() =>
    nativeBridge.hasNotificationListenerAccess(),
  );
  const [installedApps, setInstalledApps] = useState<string[]>(() =>
    nativeBridge.getInstalledMusicApps(),
  );

  // Extras: Clock & Stopwatch states
  const [clockNow, setClockNow] = useState(() => new Date());
  const [swElapsedMs, setSwElapsedMs] = useState(0);
  const [swRunning, setSwRunning] = useState(false);
  const [swLaps, setSwLaps] = useState<number[]>([]);
  const swStartRef = useRef<number>(0);

  // Full device album media (Android MediaStore with runtime permission) + Web fallback picked files
  const [mediaPermissionGranted, setMediaPermissionGranted] = useState<boolean>(() =>
    nativeBridge.hasMediaAccess(),
  );
  const [devicePhotos, setDevicePhotos] = useState<DevicePhotoItem[]>([]);
  const [devicePhotoAlbums, setDevicePhotoAlbums] = useState<DevicePhotoAlbum[]>([]);
  const [deviceVideos, setDeviceVideos] = useState<DeviceVideoItem[]>([]);
  const [pickedPhotos, setPickedPhotos] = useState<DevicePhotoItem[]>([]);
  const [pickedVideos, setPickedVideos] = useState<DeviceVideoItem[]>([]);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [activePhotoAlbumKey, setActivePhotoAlbumKey] = useState('__all__');
  const [photoSlideshow, setPhotoSlideshow] = useState(false);
  const [photoHudVisible, setPhotoHudVisible] = useState(true);
  const [activeVideoIndex, setActiveVideoIndex] = useState(0);
  const [videoHudMode, setVideoHudMode] = useState<'scrub' | 'volume'>('volume');
  const [videoHudVisible, setVideoHudVisible] = useState(true);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const albumUrlsRef = useRef<string[]>([]);
  const photoHudTimerRef = useRef<number | null>(null);
  const videoHudTimerRef = useRef<number | null>(null);

  // Navigation stack
  const [stack, setStack] = useState<MenuScreen[]>([
    { id: 'main', type: 'main', title: 'Classic', selectedIndex: 0 },
  ]);
  const [navDir, setNavDir] = useState<'push' | 'pop'>('push');
  const [hasNavigated, setHasNavigated] = useState(false);
  const [exitingLayer, setExitingLayer] = useState<{
    node: ReactNode;
    dir: 'push' | 'pop';
    key: string;
  } | null>(null);
  const lastLcdNodeRef = useRef<ReactNode>(null);
  const exitTimerRef = useRef<number | null>(null);

  // Now Playing overlay state
  const [npMode, setNpMode] = useState<NowPlayingOverlayMode>('progress');
  const [showVolumeBar, setShowVolumeBar] = useState(false);

  const volTimerRef = useRef<number | null>(null);
  const backlightTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seekIndTimerRef = useRef<number | null>(null);
  const npAutoReturnTimerRef = useRef<number | null>(null);

  const battery = useBatteryStatus();
  const strings = t(settings.language);
  const tk = getThemeTokens(settings.theme);

  const currentScreen = stack[stack.length - 1];

  const showLcdToast = useCallback((msg: string, ms = 2200) => {
    setLcdToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setLcdToast(null), ms);
  }, []);

  // Persist settings
  useEffect(() => {
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
  }, [settings]);

  // Persist user-saved external playlist links (starts empty — 0 demo items)
  useEffect(() => {
    localStorage.setItem(STORAGE_EXTERNAL_PLAYLISTS, JSON.stringify(savedPlaylists));
  }, [savedPlaylists]);

  // One-time cleanup of legacy demo/streaming localStorage entries
  useEffect(() => {
    try {
      for (const key of LEGACY_DEMO_KEYS) {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore storage access errors
    }
  }, []);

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

  // Live Clock timer when Clock screen is open
  useEffect(() => {
    if (currentScreen.type !== 'clock') return;
    setClockNow(new Date());
    const id = window.setInterval(() => setClockNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [currentScreen.type]);

  // Real Stopwatch timer
  useEffect(() => {
    if (!swRunning) return;
    swStartRef.current = performance.now() - swElapsedMs;
    const id = window.setInterval(() => {
      setSwElapsedMs(performance.now() - swStartRef.current);
    }, 33);
    return () => window.clearInterval(id);
  }, [swRunning]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      for (const u of albumUrlsRef.current) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const allPhotos = useMemo(
    () => [...pickedPhotos, ...devicePhotos],
    [pickedPhotos, devicePhotos],
  );

  const allVideos = useMemo(
    () => [...pickedVideos, ...deviceVideos],
    [pickedVideos, deviceVideos],
  );

  const activeGridPhotos = useMemo(() => {
    if (activePhotoAlbumKey === '__all__') return allPhotos;
    return allPhotos.filter((p) => p.album === activePhotoAlbumKey);
  }, [activePhotoAlbumKey, allPhotos]);

  const showPhotoHudTemporarily = useCallback(() => {
    setPhotoHudVisible(true);
    if (photoHudTimerRef.current !== null) window.clearTimeout(photoHudTimerRef.current);
    photoHudTimerRef.current = window.setTimeout(() => setPhotoHudVisible(false), 2200);
  }, []);

  const showVideoHudTemporarily = useCallback(() => {
    setVideoHudVisible(true);
    if (videoHudTimerRef.current !== null) window.clearTimeout(videoHudTimerRef.current);
    videoHudTimerRef.current = window.setTimeout(() => setVideoHudVisible(false), 3000);
  }, []);

  // Auto slideshow while Photo Viewer slideshow is enabled
  useEffect(() => {
    if (currentScreen.type !== 'photo-viewer' || !photoSlideshow || activeGridPhotos.length <= 1) {
      return;
    }
    const id = window.setInterval(() => {
      setActivePhotoIndex((prev) => (prev + 1) % activeGridPhotos.length);
    }, 3500);
    return () => window.clearInterval(id);
  }, [activeGridPhotos.length, currentScreen.type, photoSlideshow]);

  const handlePickPhotos = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const added: DevicePhotoItem[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const url = URL.createObjectURL(file);
        albumUrlsRef.current.push(url);
        added.push({
          id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name.replace(/\.[^/.]+$/, ''),
          album: strings.photoLibrary,
          thumbUrl: url,
          url,
        });
      }
      if (added.length > 0) {
        setPickedPhotos((prev) => [...added, ...prev]);
        showLcdToast(`${added.length} ${strings.photosAdded}`);
      }
    },
    [showLcdToast, strings.photoLibrary, strings.photosAdded],
  );

  const handlePickVideos = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const added: DeviceVideoItem[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('video/')) continue;
        const url = URL.createObjectURL(file);
        albumUrlsRef.current.push(url);
        added.push({
          id: `vd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name.replace(/\.[^/.]+$/, ''),
          album: strings.videos,
          duration: 0,
          thumbUrl: '',
          url,
        });
      }
      if (added.length > 0) {
        setPickedVideos((prev) => [...added, ...prev]);
        showLcdToast(`${added.length} ${strings.videosAdded}`);
      }
    },
    [showLcdToast, strings.videos, strings.videosAdded],
  );

  // Subscribe to native Android/iOS events (volume, battery, external media, queue)
  useEffect(() => {
    const unsub = nativeBridge.subscribe((event) => {
      if (event.type === 'volume') {
        const clamped = Math.max(0, Math.min(1, Number(event.level.toFixed(2))));
        setSettings((prev) =>
          Math.abs(prev.volume - clamped) < 0.01 ? prev : { ...prev, volume: clamped },
        );
        setShowVolumeBar(true);
        if (volTimerRef.current) window.clearTimeout(volTimerRef.current);
        volTimerRef.current = window.setTimeout(() => setShowVolumeBar(false), 1800);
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
      } else if (event.type === 'externalQueue') {
        setExternalQueue({
          title: event.title || '',
          activeQueueId: typeof event.activeQueueId === 'number' ? event.activeQueueId : -1,
          items: Array.isArray(event.items) ? event.items : [],
        });
      } else if (event.type === 'externalMediaAccess') {
        setExternalMediaAccess(event.granted);
        setInstalledApps(nativeBridge.getInstalledMusicApps());
      } else if (event.type === 'mediaPermission') {
        setMediaPermissionGranted(event.granted);
        if (event.granted) nativeBridge.refreshDeviceMedia();
      } else if (event.type === 'deviceMedia') {
        setMediaPermissionGranted(event.granted);
        setDevicePhotoAlbums(Array.isArray(event.photoAlbums) ? event.photoAlbums : []);
        setDevicePhotos(Array.isArray(event.photos) ? event.photos : []);
        setDeviceVideos(Array.isArray(event.videos) ? event.videos : []);
      }
    });
    if (nativeBridge.isNative()) {
      nativeBridge.requestSync();
      setInstalledApps(nativeBridge.getInstalledMusicApps());
    }
    return unsub;
  }, []);

  const updateSettings = useCallback((patch: Partial<IPodSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Backlight timer management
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

  // Build playback view state strictly from live external media session
  const displayPlayback = useMemo<PlaybackState>(() => {
    if (!externalMedia?.active) {
      return {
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
      };
    }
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
    const track: Track = {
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
      currentTrack: track,
      queue: [track],
      queueIndex: 0,
      isPlaying: externalMedia.playing,
      isBuffering: false,
      isBridging: false,
      bridgeLabel: externalMedia.sourceApp || strings.externalModeBadge,
      currentTime: externalMedia.position || 0,
      duration: externalMedia.duration || 0,
      error: null,
      activeEngine: 'none',
      usingFallbackAudio: false,
    };
  }, [externalMedia, strings.externalModeBadge, strings.nowPlaying]);

  const activeBadgeColor = useMemo(
    () => mapPackageToColor(externalMedia?.packageName),
    [externalMedia?.packageName],
  );

  const activeBadgeText = useMemo(() => {
    if (!externalMedia?.active) return null;
    return findExternalAppByPackage(externalMedia.packageName)?.shortLabel || 'APP';
  }, [externalMedia?.active, externalMedia?.packageName]);

  // Unique artists extracted from live external queue + active track
  const queueArtists = useMemo(() => {
    const set = new Set<string>();
    if (externalMedia?.active && externalMedia.artist.trim()) {
      set.add(externalMedia.artist.trim());
    }
    for (const item of externalQueue.items) {
      if (item.artist.trim()) set.add(item.artist.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [externalMedia?.active, externalMedia?.artist, externalQueue.items]);

  // External transport actions (with Stopwatch / Photo / Video overrides)
  const handleTransportPlayPause = useCallback(() => {
    if (currentScreen.type === 'stopwatch') {
      setSwRunning((prev) => !prev);
      return;
    }
    if (currentScreen.type === 'photo-viewer') {
      if (activeGridPhotos.length > 1) {
        setPhotoSlideshow((prev) => {
          const next = !prev;
          showLcdToast(next ? strings.slideshowOn : strings.slideshowOff, 1400);
          return next;
        });
      }
      showPhotoHudTemporarily();
      return;
    }
    if (currentScreen.type === 'video-viewer') {
      const v = videoElRef.current;
      if (!v) return;
      if (v.paused) v.play().catch(() => {});
      else v.pause();
      showVideoHudTemporarily();
      return;
    }
    if (!nativeBridge.externalMediaControl('toggle')) {
      showLcdToast(
        settings.language === 'ko'
          ? 'Android 앱에서 외부 음악 앱을 제어할 수 있습니다'
          : 'Control active music apps inside the Android shell',
      );
    }
  }, [
    activeGridPhotos.length,
    currentScreen.type,
    settings.language,
    showLcdToast,
    showPhotoHudTemporarily,
    showVideoHudTemporarily,
    strings.slideshowOff,
    strings.slideshowOn,
  ]);

  const handleTransportNext = useCallback(() => {
    if (currentScreen.type === 'stopwatch') {
      if (swRunning) {
        setSwLaps((prev) => [swElapsedMs, ...prev].slice(0, 8));
      }
      return;
    }
    if (currentScreen.type === 'photo-viewer' && activeGridPhotos.length > 0) {
      setActivePhotoIndex((prev) => (prev + 1) % activeGridPhotos.length);
      showPhotoHudTemporarily();
      return;
    }
    if (currentScreen.type === 'video-viewer' && allVideos.length > 0) {
      setActiveVideoIndex((prev) => (prev + 1) % allVideos.length);
      showVideoHudTemporarily();
      return;
    }
    nativeBridge.externalMediaControl('next');
  }, [
    activeGridPhotos.length,
    allVideos.length,
    currentScreen.type,
    showPhotoHudTemporarily,
    showVideoHudTemporarily,
    swElapsedMs,
    swRunning,
  ]);

  const handleTransportPrev = useCallback(() => {
    if (currentScreen.type === 'stopwatch') {
      setSwRunning(false);
      setSwElapsedMs(0);
      setSwLaps([]);
      return;
    }
    if (currentScreen.type === 'photo-viewer' && activeGridPhotos.length > 0) {
      setActivePhotoIndex((prev) => (prev - 1 + activeGridPhotos.length) % activeGridPhotos.length);
      showPhotoHudTemporarily();
      return;
    }
    if (currentScreen.type === 'video-viewer' && allVideos.length > 0) {
      setActiveVideoIndex((prev) => (prev - 1 + allVideos.length) % allVideos.length);
      showVideoHudTemporarily();
      return;
    }
    nativeBridge.externalMediaControl('prev');
  }, [
    activeGridPhotos.length,
    allVideos.length,
    currentScreen.type,
    showPhotoHudTemporarily,
    showVideoHudTemporarily,
  ]);

  const handleTransportSeek = useCallback((seconds: number) => {
    nativeBridge.externalMediaControl('seek', Math.max(0, seconds) * 1000);
  }, []);

  const launchExternalApp = useCallback(
    (appLabel: string, packageName: string, webUrl: string) => {
      triggerHaptic(settings.hapticLevel, 'confirm');
      showLcdToast(`${appLabel} ${strings.launchingApp}`, 1800);
      if (nativeBridge.getPlatform() === 'android') {
        nativeBridge.launchMusicApp(packageName);
      } else {
        window.open(webUrl, '_blank', 'noopener,noreferrer');
      }
    },
    [settings.hapticLevel, showLcdToast, strings.launchingApp],
  );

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
    setIsSleeping((prev) => !prev);
  }, []);

  // Navigation helpers with authentic dual-pane slide transitions
  const triggerExitSnapshot = useCallback((dir: 'push' | 'pop') => {
    setHasNavigated(true);
    setNavDir(dir);
    if (lastLcdNodeRef.current) {
      setExitingLayer({
        node: lastLcdNodeRef.current,
        dir,
        key: `exit-${Date.now()}-${Math.random()}`,
      });
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = window.setTimeout(() => {
        setExitingLayer(null);
      }, 280);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
    };
  }, []);

  const pushScreen = useCallback(
    (screen: MenuScreen) => {
      triggerExitSnapshot('push');
      setStack((prev) => [...prev, screen]);
    },
    [triggerExitSnapshot],
  );

  const popScreen = useCallback(() => {
    if (stack.length <= 1) return;
    if (currentScreen.type === 'video-viewer' && videoElRef.current) {
      videoElRef.current.pause();
    }
    if (currentScreen.type === 'photo-viewer') {
      setPhotoSlideshow(false);
    }
    triggerExitSnapshot('pop');
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, [currentScreen.type, stack.length, triggerExitSnapshot]);

  const popToMain = useCallback(() => {
    if (stack.length <= 1) return;
    triggerExitSnapshot('pop');
    setStack((prev) => [prev[0]]);
  }, [stack.length, triggerExitSnapshot]);

  const updateCurrentIndex = useCallback((idx: number) => {
    setStack((prev) => {
      const next = [...prev];
      next[next.length - 1] = { ...next[next.length - 1], selectedIndex: idx };
      return next;
    });
  }, []);

  // Auto-return Now Playing Scrub mode to Progress Bar after 4 seconds
  const scheduleNpAutoReturn = useCallback((nextMode: NowPlayingOverlayMode) => {
    if (npAutoReturnTimerRef.current !== null) {
      window.clearTimeout(npAutoReturnTimerRef.current);
      npAutoReturnTimerRef.current = null;
    }
    if (nextMode === 'scrub') {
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

  // Authentic iPod Classic Main Menu (Podcasts removed; Photos/Videos linked to device album; Music Apps strictly inside Settings)
  const mainItems = useMemo<MainMenuItem[]>(
    () => [
      { id: 'music', label: strings.music, preview: 'music' },
      { id: 'videos', label: strings.videos, preview: 'videos' },
      { id: 'photos', label: strings.photos, preview: 'photos' },
      { id: 'extras', label: strings.extras, preview: 'extras' },
      { id: 'settings', label: strings.settings, preview: 'settings' },
      { id: 'shuffle', label: strings.shuffleSongs, preview: 'shuffle' },
      { id: 'now-playing', label: strings.nowPlaying, preview: 'now-playing' },
    ],
    [strings],
  );

  // Build ordered external music apps list (installed first on Android)
  const orderedExternalApps = useMemo(() => {
    const installedSet = new Set(installedApps);
    return [...EXTERNAL_MUSIC_APPS].sort((a, b) => {
      const aInst = installedSet.has(a.packageName) ? 1 : 0;
      const bInst = installedSet.has(b.packageName) ? 1 : 0;
      return bInst - aInst;
    });
  }, [installedApps]);

  const activeListRows = useMemo<ListMenuRow[]>(() => {
    const type = currentScreen.type;
    const plat = nativeBridge.getPlatform();

    if (type === 'music') {
      return [
        { id: 'coverflow', label: strings.coverFlow, hasArrow: true },
        { id: 'playlists', label: strings.playlists, hasArrow: true },
        { id: 'artists', label: strings.artists, hasArrow: true },
        { id: 'albums', label: strings.albums, hasArrow: true },
        { id: 'songs', label: strings.songs, hasArrow: true },
        { id: 'search', label: strings.search, hasArrow: true },
      ];
    }

    if (type === 'playlists') {
      return [
        {
          id: '__live_queue__',
          label: externalQueue.title
            ? `${strings.liveQueue} (${externalQueue.title})`
            : strings.liveQueue,
          subValue: `${externalQueue.items.length} ${strings.tracks}`,
          hasArrow: true,
        },
        {
          id: '__add_playlist__',
          label: strings.addPlaylistLink,
          hasArrow: true,
        },
        ...savedPlaylists.map((pl) => ({
          id: pl.id,
          label: pl.name,
          badgeText: pl.badgeText,
          badgeColor: pl.badgeColor,
          hasArrow: true,
        })),
      ];
    }

    if (type === 'artists') {
      return queueArtists.map((artist) => ({
        id: artist,
        label: artist,
        hasArrow: true,
      }));
    }

    if (type === 'artist-detail') {
      const targetArtist = currentScreen.param || '';
      return externalQueue.items
        .filter((it) => it.artist.trim() === targetArtist)
        .map((it) => ({
          id: String(it.id),
          label: it.title,
          subtitle: it.artist || undefined,
          isNowPlaying: it.id === externalQueue.activeQueueId,
        }));
    }

    if (type === 'albums') {
      if (externalMedia?.active && externalMedia.album.trim()) {
        return [
          {
            id: '__current_album__',
            label: externalMedia.album,
            subtitle: externalMedia.artist || externalMedia.sourceApp,
            artwork: externalMedia.artwork || undefined,
            hasArrow: true,
          },
        ];
      }
      return [];
    }

    if (type === 'songs') {
      if (externalQueue.items.length > 0) {
        return externalQueue.items.map((item) => ({
          id: String(item.id),
          label: item.title,
          subtitle: item.artist || undefined,
          isNowPlaying: item.id === externalQueue.activeQueueId,
        }));
      }
      if (displayPlayback.currentTrack) {
        return [
          {
            id: '__current_track__',
            label: displayPlayback.currentTrack.title,
            subtitle: displayPlayback.currentTrack.artist || undefined,
            artwork: displayPlayback.currentTrack.artwork || undefined,
            isNowPlaying: true,
          },
        ];
      }
      return [];
    }

    if (type === 'search') {
      const q = searchQuery.trim().toLowerCase();
      const matchedPlaylists = savedPlaylists
        .filter((pl) => !q || pl.name.toLowerCase().includes(q))
        .map((pl) => ({
          id: `pl:${pl.id}`,
          label: pl.name,
          badgeText: pl.badgeText,
          badgeColor: pl.badgeColor,
          hasArrow: true,
        }));
      const matchedQueue = externalQueue.items
        .filter(
          (it) =>
            !q ||
            it.title.toLowerCase().includes(q) ||
            it.artist.toLowerCase().includes(q),
        )
        .map((it) => ({
          id: `q:${it.id}`,
          label: it.title,
          subtitle: it.artist || undefined,
          isNowPlaying: it.id === externalQueue.activeQueueId,
        }));
      return [...matchedPlaylists, ...matchedQueue];
    }

    if (type === 'external-queue') {
      return externalQueue.items.map((item) => ({
        id: String(item.id),
        label: item.title,
        subtitle: item.artist || undefined,
        isNowPlaying: item.id === externalQueue.activeQueueId,
      }));
    }

    if (type === 'photos') {
      const rows: ListMenuRow[] = [];
      if (plat === 'android' && !mediaPermissionGranted) {
        rows.push({
          id: '__grant_media__',
          label: strings.grantAlbumAccess,
          subValue: strings.permissionNeeded,
          hasArrow: true,
        });
      }
      if (allPhotos.length > 0) {
        rows.push({
          id: '__all_photos__',
          label: strings.photoLibrary,
          artwork: allPhotos[0].thumbUrl || allPhotos[0].url,
          subValue: `${allPhotos.length}${strings.photosUnit}`,
          hasArrow: true,
        });
        const mergedAlbums = new Map<string, { count: number; coverUrl: string }>();
        for (const a of devicePhotoAlbums) {
          mergedAlbums.set(a.name, { count: a.count, coverUrl: a.coverUrl });
        }
        if (pickedPhotos.length > 0) {
          const prev = mergedAlbums.get(strings.photoLibrary);
          mergedAlbums.set(strings.photoLibrary, {
            count: (prev?.count || 0) + pickedPhotos.length,
            coverUrl: pickedPhotos[0].thumbUrl || pickedPhotos[0].url,
          });
        }
        for (const [albumName, info] of mergedAlbums.entries()) {
          rows.push({
            id: `alb:${albumName}`,
            label: albumName,
            artwork: info.coverUrl,
            subValue: `${info.count}${strings.photosUnit}`,
            hasArrow: true,
          });
        }
      }
      if (plat !== 'android') {
        rows.push({ id: '__pick_photos__', label: strings.pickPhotoFolder, hasArrow: true });
      }
      return rows;
    }

    if (type === 'videos') {
      const rows: ListMenuRow[] = [];
      if (plat === 'android' && !mediaPermissionGranted) {
        rows.push({
          id: '__grant_media__',
          label: strings.grantAlbumAccess,
          subValue: strings.permissionNeeded,
          hasArrow: true,
        });
      }
      for (const vd of allVideos) {
        rows.push({
          id: vd.id,
          label: vd.name,
          subtitle: vd.album || strings.videos,
          artwork: vd.thumbUrl || undefined,
          subValue: vd.duration > 0 ? formatDuration(vd.duration) : undefined,
          hasArrow: true,
        });
      }
      if (plat !== 'android') {
        rows.push({ id: '__pick_videos__', label: strings.pickVideoFolder, hasArrow: true });
      }
      return rows;
    }

    if (type === 'extras') {
      return [
        { id: 'clock', label: strings.clock, hasArrow: true },
        { id: 'stopwatch', label: strings.stopwatch, hasArrow: true },
      ];
    }

    if (type === 'external-apps') {
      const installedSet = new Set(installedApps);
      const activePkg = (externalMedia?.packageName || '').toLowerCase();
      const rows: ListMenuRow[] = [];

      if (plat === 'android' && !externalMediaAccess) {
        rows.push({
          id: '__grant_perm__',
          label: strings.externalMediaLink,
          subValue: strings.permissionNeeded,
          hasArrow: true,
        });
      }

      if (externalMedia?.active && externalMedia.packageName) {
        rows.push({
          id: '__open_active__',
          label: `${strings.openActiveApp}: ${externalMedia.sourceApp || externalMedia.packageName}`,
          subValue: 'LIVE',
          badgeColor: activeBadgeColor,
          hasArrow: true,
        });
      }

      for (const app of orderedExternalApps) {
        const isPlayingThis =
          Boolean(externalMedia?.playing) && app.packageName.toLowerCase() === activePkg;
        const isInstalledApp = installedSet.has(app.packageName);
        rows.push({
          id: app.id,
          label: app.label,
          badgeText: app.shortLabel,
          badgeColor: app.color,
          subValue: isPlayingThis
            ? '▶'
            : plat === 'android'
              ? isInstalledApp
                ? strings.installedBadge
                : ''
              : strings.openWeb,
          hasArrow: true,
        });
      }
      return rows;
    }

    if (type === 'settings') {
      return [
        {
          id: 'openMusicApps',
          label: strings.musicApps,
          subValue:
            externalMedia?.active && externalMedia.sourceApp
              ? externalMedia.sourceApp
              : undefined,
          hasArrow: true,
        },
        ...(plat === 'android'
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
          id: 'theme',
          label: strings.finish,
          subValue: THEME_LABELS[settings.theme][settings.language],
        },
        {
          id: 'clicker',
          label: strings.clicker,
          subValue: settings.clickerEnabled ? strings.on : strings.off,
        },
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
        {
          id: 'language',
          label: strings.language,
          subValue: settings.language === 'ko' ? '한국어' : 'English',
        },
        { id: 'about', label: strings.about, hasArrow: true },
      ];
    }

    if (type === 'about') {
      const batLabel = battery.supported
        ? `${Math.round(battery.level * 100)}%${battery.charging ? ` (${strings.charging})` : ''}`
        : settings.language === 'ko'
          ? '브라우저 제한'
          : 'Limited';
      const shellLabel =
        plat === 'ios' ? 'iOS Native' : plat === 'android' ? 'Android Native' : 'Web';
      return [
        { id: 'model', label: strings.aboutModel, subValue: 'Classic Player' },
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
      ];
    }

    return [];
  }, [
    activeBadgeColor,
    allPhotos,
    allVideos,
    battery.charging,
    battery.level,
    battery.supported,
    currentScreen.param,
    currentScreen.type,
    devicePhotoAlbums,
    displayPlayback.currentTrack,
    externalMedia?.active,
    externalMedia?.album,
    externalMedia?.artist,
    externalMedia?.artwork,
    externalMedia?.packageName,
    externalMedia?.playing,
    externalMedia?.sourceApp,
    externalMediaAccess,
    externalQueue.activeQueueId,
    externalQueue.items,
    externalQueue.title,
    installedApps,
    mediaPermissionGranted,
    orderedExternalApps,
    pickedPhotos,
    queueArtists,
    savedPlaylists,
    searchQuery,
    settings.backlightTimer,
    settings.brightness,
    settings.clickerEnabled,
    settings.hapticLevel,
    settings.language,
    settings.theme,
    strings,
  ]);

  // Hold Next / Prev -> seek ±6s (video or external audio)
  const handleSeekHold = useCallback(
    (dir: 1 | -1) => {
      if (currentScreen.type === 'video-viewer' && videoElRef.current) {
        const v = videoElRef.current;
        if (Number.isFinite(v.duration) && v.duration > 0) {
          v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + dir * 5));
        }
        return;
      }
      if (!displayPlayback.currentTrack || displayPlayback.duration <= 0) return;
      handleTransportSeek(displayPlayback.currentTime + dir * 6);
      setSeekIndicator(dir > 0 ? 'ff' : 'rw');
      if (seekIndTimerRef.current !== null) window.clearTimeout(seekIndTimerRef.current);
      seekIndTimerRef.current = window.setTimeout(() => setSeekIndicator(null), 500);
    },
    [
      currentScreen.type,
      displayPlayback.currentTime,
      displayPlayback.currentTrack,
      displayPlayback.duration,
      handleTransportSeek,
    ],
  );

  // Wheel rotation handler
  const handleScroll = useCallback(
    (dir: 1 | -1) => {
      const type = currentScreen.type;

      if (type === 'now-playing') {
        if (npMode === 'scrub' && displayPlayback.duration > 0) {
          handleTransportSeek(displayPlayback.currentTime + dir * 5);
          scheduleNpAutoReturn('scrub');
          return;
        }
        const nextVol = Math.max(0, Math.min(1, Number((settings.volume + dir * 0.04).toFixed(2))));
        updateSettings({ volume: nextVol });
        nativeBridge.setSystemVolume(nextVol);
        setShowVolumeBar(true);
        if (volTimerRef.current) window.clearTimeout(volTimerRef.current);
        volTimerRef.current = window.setTimeout(() => setShowVolumeBar(false), 1800);
        return;
      }

      if (type === 'coverflow') {
        if (dir > 0) nativeBridge.externalMediaControl('next');
        else nativeBridge.externalMediaControl('prev');
        return;
      }

      if (type === 'photo-grid') {
        if (activeGridPhotos.length === 0) return;
        const next = Math.max(0, Math.min(activeGridPhotos.length - 1, currentScreen.selectedIndex + dir));
        updateCurrentIndex(next);
        return;
      }

      if (type === 'photo-viewer') {
        if (activeGridPhotos.length > 0) {
          setActivePhotoIndex((prev) => (prev + dir + activeGridPhotos.length) % activeGridPhotos.length);
          showPhotoHudTemporarily();
        }
        return;
      }

      if (type === 'video-viewer') {
        showVideoHudTemporarily();
        if (videoHudMode === 'scrub' && videoElRef.current) {
          const v = videoElRef.current;
          if (Number.isFinite(v.duration) && v.duration > 0) {
            v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + dir * 5));
          }
          return;
        }
        const nextVol = Math.max(0, Math.min(1, Number((settings.volume + dir * 0.05).toFixed(2))));
        updateSettings({ volume: nextVol });
        nativeBridge.setSystemVolume(nextVol);
        if (videoElRef.current) videoElRef.current.volume = nextVol;
        return;
      }

      if (type === 'clock' || type === 'stopwatch') {
        return;
      }

      const len = type === 'main' ? mainItems.length : activeListRows.length;
      if (len === 0) return;
      const next = Math.max(0, Math.min(len - 1, currentScreen.selectedIndex + dir));
      updateCurrentIndex(next);
    },
    [
      activeGridPhotos.length,
      activeListRows.length,
      currentScreen.selectedIndex,
      currentScreen.type,
      displayPlayback.currentTime,
      displayPlayback.duration,
      handleTransportSeek,
      mainItems.length,
      npMode,
      scheduleNpAutoReturn,
      settings.volume,
      showPhotoHudTemporarily,
      showVideoHudTemporarily,
      updateCurrentIndex,
      updateSettings,
      videoHudMode,
    ],
  );

  // Center long-press: Now Playing opens active app; Playlists/Photos/Videos delete item
  const handleSelectLongPress = useCallback(() => {
    if (currentScreen.type === 'playlists') {
      const row = activeListRows[currentScreen.selectedIndex];
      if (!row || row.id === '__live_queue__' || row.id === '__add_playlist__') return;
      setSavedPlaylists((prev) => prev.filter((pl) => pl.id !== row.id));
      triggerHaptic(settings.hapticLevel, 'confirm');
      showLcdToast(strings.playlistDeletedToast);
      return;
    }
    if (currentScreen.type === 'photos' || currentScreen.type === 'videos') {
      return;
    }
    if (currentScreen.type === 'now-playing' && externalMedia?.packageName) {
      const matched = EXTERNAL_MUSIC_APPS.find(
        (a) => a.packageName.toLowerCase() === externalMedia.packageName.toLowerCase(),
      );
      launchExternalApp(
        matched?.label || externalMedia.sourceApp || externalMedia.packageName,
        externalMedia.packageName,
        matched?.webUrl || 'https://music.youtube.com/',
      );
    }
  }, [
    activeListRows,
    currentScreen.selectedIndex,
    currentScreen.type,
    externalMedia,
    launchExternalApp,
    settings.hapticLevel,
    showLcdToast,
    strings.playlistDeletedToast,
  ]);

  // Select handler
  const executeSelectAt = useCallback(
    (index: number) => {
      const type = currentScreen.type;

      if (type === 'now-playing') {
        const order: NowPlayingOverlayMode[] = ['progress', 'scrub', 'info'];
        const currentIdx = order.indexOf(npMode);
        const nextMode = order[((currentIdx >= 0 ? currentIdx : 0) + 1) % order.length];
        setNpMode(nextMode);
        scheduleNpAutoReturn(nextMode);
        return;
      }

      if (type === 'coverflow') {
        setNpMode('progress');
        pushScreen({
          id: `np_${Date.now()}`,
          type: 'now-playing',
          title: strings.nowPlaying,
          selectedIndex: 0,
        });
        return;
      }

      if (type === 'photo-grid') {
        const photo = activeGridPhotos[index];
        if (photo) {
          setActivePhotoIndex(index);
          setPhotoSlideshow(false);
          showPhotoHudTemporarily();
          pushScreen({
            id: `pv_${Date.now()}`,
            type: 'photo-viewer',
            title: photo.name,
            selectedIndex: 0,
          });
        }
        return;
      }

      if (type === 'photo-viewer') {
        if (activeGridPhotos.length > 1) {
          setPhotoSlideshow((prev) => {
            const next = !prev;
            showLcdToast(next ? strings.slideshowOn : strings.slideshowOff, 1400);
            return next;
          });
        }
        showPhotoHudTemporarily();
        return;
      }

      if (type === 'video-viewer') {
        setVideoHudMode((prev) => (prev === 'volume' ? 'scrub' : 'volume'));
        showVideoHudTemporarily();
        return;
      }

      if (type === 'stopwatch') {
        setSwRunning((prev) => !prev);
        return;
      }

      if (type === 'clock') {
        return;
      }

      if (type === 'main') {
        const item = mainItems[index];
        if (!item) return;
        if (item.id === 'music') {
          pushScreen({ id: 'music', type: 'music', title: strings.music, selectedIndex: 0 });
        } else if (item.id === 'videos') {
          pushScreen({ id: 'videos', type: 'videos', title: strings.videos, selectedIndex: 0 });
        } else if (item.id === 'photos') {
          pushScreen({ id: 'photos', type: 'photos', title: strings.photos, selectedIndex: 0 });
        } else if (item.id === 'extras') {
          pushScreen({ id: 'extras', type: 'extras', title: strings.extras, selectedIndex: 0 });
        } else if (item.id === 'settings') {
          pushScreen({ id: 'settings', type: 'settings', title: strings.settings, selectedIndex: 0 });
        } else if (item.id === 'shuffle') {
          if (externalQueue.items.length > 0) {
            const pick =
              externalQueue.items[Math.floor(Math.random() * externalQueue.items.length)];
            nativeBridge.skipToQueueItem(pick.id);
          } else {
            nativeBridge.externalMediaControl('next');
          }
          setNpMode('progress');
          pushScreen({
            id: `np_${Date.now()}`,
            type: 'now-playing',
            title: strings.nowPlaying,
            selectedIndex: 0,
          });
        } else if (item.id === 'now-playing') {
          setNpMode('progress');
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
          pushScreen({ id: 'coverflow', type: 'coverflow', title: strings.coverFlow, selectedIndex: 0 });
        } else if (row.id === 'playlists') {
          pushScreen({ id: 'playlists', type: 'playlists', title: strings.playlists, selectedIndex: 0 });
        } else if (row.id === 'artists') {
          pushScreen({ id: 'artists', type: 'artists', title: strings.artists, selectedIndex: 0 });
        } else if (row.id === 'albums') {
          pushScreen({ id: 'albums', type: 'albums', title: strings.albums, selectedIndex: 0 });
        } else if (row.id === 'songs') {
          pushScreen({ id: 'songs', type: 'songs', title: strings.songs, selectedIndex: 0 });
        } else if (row.id === 'search') {
          setSearchQuery('');
          pushScreen({ id: 'search', type: 'search', title: strings.search, selectedIndex: 0 });
          setShowSearchModal(true);
        }
        return;
      }

      if (type === 'playlists') {
        if (row.id === '__live_queue__') {
          pushScreen({
            id: 'external-queue',
            type: 'external-queue',
            title: externalQueue.title || strings.liveQueue,
            selectedIndex: 0,
          });
          return;
        }
        if (row.id === '__add_playlist__') {
          setNewPlName('');
          setNewPlUrl('');
          setNewPlError(null);
          setShowAddPlaylistModal(true);
          return;
        }
        const pl = savedPlaylists.find((p) => p.id === row.id);
        if (pl) {
          triggerHaptic(settings.hapticLevel, 'confirm');
          showLcdToast(`${pl.name} ${strings.launchingApp}`, 1800);
          nativeBridge.openExternalUrl(pl.url);
        }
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
        setNpMode('progress');
        pushScreen({
          id: `np_${Date.now()}`,
          type: 'now-playing',
          title: strings.nowPlaying,
          selectedIndex: 0,
        });
        return;
      }

      if (type === 'external-queue' || type === 'songs' || type === 'artist-detail') {
        if (row.id !== '__current_track__') {
          const qId = Number(row.id);
          if (Number.isFinite(qId)) {
            nativeBridge.skipToQueueItem(qId);
          }
        }
        setNpMode('progress');
        pushScreen({
          id: `np_${Date.now()}`,
          type: 'now-playing',
          title: strings.nowPlaying,
          selectedIndex: 0,
        });
        return;
      }

      if (type === 'search') {
        if (row.id.startsWith('pl:')) {
          const plId = row.id.slice(3);
          const pl = savedPlaylists.find((p) => p.id === plId);
          if (pl) {
            triggerHaptic(settings.hapticLevel, 'confirm');
            showLcdToast(`${pl.name} ${strings.launchingApp}`, 1800);
            nativeBridge.openExternalUrl(pl.url);
          }
        } else if (row.id.startsWith('q:')) {
          const qId = Number(row.id.slice(2));
          if (Number.isFinite(qId)) {
            nativeBridge.skipToQueueItem(qId);
            setNpMode('progress');
            pushScreen({
              id: `np_${Date.now()}`,
              type: 'now-playing',
              title: strings.nowPlaying,
              selectedIndex: 0,
            });
          }
        }
        return;
      }

      if (type === 'photos') {
        if (row.id === '__grant_media__') {
          nativeBridge.requestMediaAccess();
          return;
        }
        if (row.id === '__pick_photos__') {
          photoInputRef.current?.click();
          return;
        }
        if (row.id === '__all_photos__') {
          setActivePhotoAlbumKey('__all__');
          pushScreen({
            id: `pg_all_${Date.now()}`,
            type: 'photo-grid',
            title: strings.photoLibrary,
            selectedIndex: 0,
          });
          return;
        }
        if (row.id.startsWith('alb:')) {
          const albName = row.id.slice(4);
          setActivePhotoAlbumKey(albName);
          pushScreen({
            id: `pg_${Date.now()}`,
            type: 'photo-grid',
            title: albName,
            selectedIndex: 0,
          });
          return;
        }
        return;
      }

      if (type === 'videos') {
        if (row.id === '__grant_media__') {
          nativeBridge.requestMediaAccess();
          return;
        }
        if (row.id === '__pick_videos__') {
          videoInputRef.current?.click();
          return;
        }
        const vdIdx = allVideos.findIndex((v) => v.id === row.id);
        if (vdIdx >= 0) {
          setActiveVideoIndex(vdIdx);
          setVideoHudMode('volume');
          showVideoHudTemporarily();
          pushScreen({
            id: `vv_${Date.now()}`,
            type: 'video-viewer',
            title: allVideos[vdIdx].name,
            selectedIndex: 0,
          });
        }
        return;
      }

      if (type === 'extras') {
        if (row.id === 'clock') {
          pushScreen({ id: 'clock', type: 'clock', title: strings.clock, selectedIndex: 0 });
        } else if (row.id === 'stopwatch') {
          pushScreen({ id: 'stopwatch', type: 'stopwatch', title: strings.stopwatch, selectedIndex: 0 });
        }
        return;
      }

      if (type === 'external-apps') {
        if (row.id === '__grant_perm__') {
          nativeBridge.openNotificationListenerSettings();
          return;
        }
        if (row.id === '__open_active__' && externalMedia?.packageName) {
          const matched = EXTERNAL_MUSIC_APPS.find(
            (a) => a.packageName.toLowerCase() === externalMedia.packageName.toLowerCase(),
          );
          launchExternalApp(
            externalMedia.sourceApp || matched?.label || externalMedia.packageName,
            externalMedia.packageName,
            matched?.webUrl || 'https://music.youtube.com/',
          );
          return;
        }
        const app = EXTERNAL_MUSIC_APPS.find((a) => a.id === row.id);
        if (app) {
          launchExternalApp(app.label, app.packageName, app.webUrl);
        }
        return;
      }

      if (type === 'settings') {
        if (row.id === 'openMusicApps') {
          pushScreen({
            id: 'external-apps',
            type: 'external-apps',
            title: strings.musicApps,
            selectedIndex: 0,
          });
        } else if (row.id === 'externalMediaPerm') {
          nativeBridge.openNotificationListenerSettings();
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
            BACKLIGHT_ORDER[
              (BACKLIGHT_ORDER.indexOf(settings.backlightTimer) + 1) % BACKLIGHT_ORDER.length
            ];
          updateSettings({ backlightTimer: next });
        } else if (row.id === 'brightness') {
          const next =
            BRIGHTNESS_ORDER[
              (BRIGHTNESS_ORDER.indexOf(settings.brightness) + 1) % BRIGHTNESS_ORDER.length
            ];
          updateSettings({ brightness: next });
        } else if (row.id === 'language') {
          updateSettings({ language: settings.language === 'ko' ? 'en' : 'ko' });
        } else if (row.id === 'about') {
          pushScreen({ id: 'about', type: 'about', title: strings.about, selectedIndex: 0 });
        }
      }
    },
    [
      activeGridPhotos,
      activeListRows,
      allVideos,
      currentScreen.type,
      externalMedia,
      externalQueue.items,
      externalQueue.title,
      launchExternalApp,
      mainItems,
      npMode,
      pushScreen,
      savedPlaylists,
      scheduleNpAutoReturn,
      settings,
      showLcdToast,
      showPhotoHudTemporarily,
      showVideoHudTemporarily,
      strings,
      updateSettings,
    ],
  );

  const handleSavePlaylistShortcut = useCallback(() => {
    const name = newPlName.trim();
    const rawUrl = newPlUrl.trim();
    const normalizedUrl =
      rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
        ? rawUrl
        : rawUrl
          ? `https://${rawUrl}`
          : '';
    if (!name || !normalizedUrl) {
      setNewPlError(
        settings.language === 'ko'
          ? '이름과 플레이리스트 URL을 모두 입력해주세요.'
          : 'Please enter both a name and a playlist URL.',
      );
      return;
    }
    try {
      new URL(normalizedUrl);
    } catch {
      setNewPlError(
        settings.language === 'ko'
          ? '올바른 URL 형식이 아닙니다.'
          : 'Please enter a valid URL.',
      );
      return;
    }
    const { badgeText, badgeColor } = detectPlaylistBadge(normalizedUrl);
    const created: SavedPlaylistLink = {
      id: `pl_${Date.now()}`,
      name,
      url: normalizedUrl,
      badgeText,
      badgeColor,
    };
    setSavedPlaylists((prev) => [created, ...prev]);
    setShowAddPlaylistModal(false);
    setNewPlName('');
    setNewPlUrl('');
    setNewPlError(null);
    triggerHaptic(settings.hapticLevel, 'confirm');
    showLcdToast(strings.playlistAddedToast);
  }, [newPlName, newPlUrl, settings.hapticLevel, settings.language, showLcdToast, strings.playlistAddedToast]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        (showShortcutsModal || showAddPlaylistModal || showSearchModal) &&
        e.key === 'Escape'
      ) {
        e.preventDefault();
        setShowShortcutsModal(false);
        setShowAddPlaylistModal(false);
        setShowSearchModal(false);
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
        popScreen();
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
    currentScreen.selectedIndex,
    currentScreen.type,
    executeSelectAt,
    handleAnyInteraction,
    handleScroll,
    handleTransportNext,
    handleTransportPlayPause,
    handleTransportPrev,
    npMode,
    popScreen,
    showAddPlaylistModal,
    showSearchModal,
    showShortcutsModal,
  ]);

  // Render active LCD screen body (without outer transition wrapper)
  const renderLcdBody = (): ReactNode => {
    if (currentScreen.type === 'main') {
      return (
        <MainMenuView
          items={mainItems}
          selectedIndex={currentScreen.selectedIndex}
          currentTrack={displayPlayback.currentTrack}
          theme={settings.theme}
          externalSourceApp={externalMedia?.active ? externalMedia.sourceApp : null}
          photoUrls={allPhotos.map((p) => p.thumbUrl || p.url)}
          videoCount={allVideos.length}
          lang={settings.language}
          onItemClick={(idx) => {
            resetBacklightTimer();
            triggerHaptic(settings.hapticLevel, 'tap');
            updateCurrentIndex(idx);
            executeSelectAt(idx);
          }}
        />
      );
    }

    if (currentScreen.type === 'coverflow') {
      const tr = displayPlayback.currentTrack;
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-black px-4 text-center text-white">
          {tr ? (
            <div key={tr.id} className="ipod-photo-fade flex w-full flex-col items-center">
              <div className="mb-5 [perspective:420px]">
                <div className="coverflow-reflect h-[112px] w-[112px] overflow-hidden border border-white/25 bg-zinc-900 shadow-2xl">
                  {tr.artwork ? (
                    <img
                      src={tr.artwork}
                      alt={tr.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-400">
                      <MusicNotes size={36} weight="fill" />
                    </div>
                  )}
                </div>
              </div>
              <p className="w-full truncate text-[12px] font-bold text-white">{tr.title}</p>
              <p className="w-full truncate text-[10.5px] font-medium text-zinc-300">{tr.artist}</p>
              {tr.album && (
                <p className="w-full truncate text-[9.5px] text-zinc-400">{tr.album}</p>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <MusicNotes size={36} weight="duotone" className="text-zinc-500" />
              <p className="text-[11.5px] font-semibold text-zinc-300">{strings.noCoverFlow}</p>
            </div>
          )}
        </div>
      );
    }

    if (currentScreen.type === 'clock') {
      const hh = String(clockNow.getHours()).padStart(2, '0');
      const mm = String(clockNow.getMinutes()).padStart(2, '0');
      const ss = String(clockNow.getSeconds()).padStart(2, '0');
      const dateStr = clockNow.toLocaleDateString(
        settings.language === 'ko' ? 'ko-KR' : 'en-US',
        { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' },
      );
      return (
        <div className="flex h-full w-full items-center justify-center gap-4 bg-gradient-to-b from-[#f4f6f9] to-[#d6dce6] px-4 text-[#111111]">
          <AnalogClockFace date={clockNow} size={118} />
          <div className="min-w-0 text-left">
            <p className="text-[28px] font-extrabold leading-none tracking-tight tabular-nums text-[#111111]">
              {hh}:{mm}
            </p>
            <p className="mt-1 text-[16px] font-bold tabular-nums text-[#5a606a]">:{ss}</p>
            <p className="mt-2 text-[10.5px] font-semibold text-[#4f5662]">{dateStr}</p>
          </div>
        </div>
      );
    }

    if (currentScreen.type === 'stopwatch') {
      return (
        <div className="flex h-full w-full flex-col justify-between bg-white px-4 py-3 text-zinc-900">
          <div className="text-center">
            <p className="text-[32px] font-extrabold leading-tight tracking-tight tabular-nums text-zinc-950">
              {formatStopwatch(swElapsedMs)}
            </p>
            <p className="mt-0.5 text-[9.5px] font-semibold text-zinc-500">
              {strings.stopwatchStart} · {strings.stopwatchLap}
            </p>
          </div>
          <div className="mt-2 min-h-0 flex-1 overflow-y-auto border-t border-zinc-200 pt-1.5">
            {swLaps.length === 0 ? (
              <p className="pt-4 text-center text-[10px] text-zinc-400">-</p>
            ) : (
              swLaps.map((lapMs, i) => (
                <div
                  key={`${lapMs}-${i}`}
                  className="flex items-center justify-between border-b border-zinc-100 py-1 text-[11px] font-semibold tabular-nums"
                >
                  <span className="text-zinc-500">Lap {swLaps.length - i}</span>
                  <span>{formatStopwatch(lapMs)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      );
    }

    if (currentScreen.type === 'now-playing') {
      return (
        <NowPlayingView
          playback={displayPlayback}
          mode={npMode}
          showVolumeBar={showVolumeBar}
          volume={settings.volume}
          eqPreset={settings.eqPreset}
          lang={settings.language}
          strings={strings}
          rating={0}
          seekIndicator={seekIndicator}
          customBadgeColor={activeBadgeColor}
          externalMode
          waitingTitle={strings.waitingExternalTitle}
          waitingSubtitle={strings.waitingExternalSub}
          onSeek={handleTransportSeek}
        />
      );
    }

    if (currentScreen.type === 'photo-grid') {
      return (
        <PhotoGridView
          photos={activeGridPhotos}
          selectedIndex={currentScreen.selectedIndex}
          emptyText={strings.noPhotos}
          onSelectPhoto={(idx) => {
            resetBacklightTimer();
            triggerHaptic(settings.hapticLevel, 'tap');
            updateCurrentIndex(idx);
            executeSelectAt(idx);
          }}
        />
      );
    }

    if (currentScreen.type === 'photo-viewer') {
      const photo = activeGridPhotos[activePhotoIndex % Math.max(1, activeGridPhotos.length)];
      return (
        <div className="relative flex h-full w-full items-center justify-center bg-black">
          {photo ? (
            <>
              <img
                key={photo.id}
                src={photo.url}
                alt={photo.name}
                className="ipod-photo-fade h-full w-full object-contain"
              />
              <div
                className={`pointer-events-none absolute right-2 bottom-2 left-2 flex items-center justify-between rounded-[2px] bg-black/65 px-2 py-0.5 text-[9.5px] font-semibold text-white transition-opacity duration-300 ${
                  photoHudVisible ? 'opacity-100' : 'opacity-0'
                }`}
              >
                <span className="truncate">{photo.name}</span>
                <span className="ml-2 shrink-0 tabular-nums">
                  {activePhotoIndex + 1} / {activeGridPhotos.length}
                  {photoSlideshow ? ' · ▶' : ''}
                </span>
              </div>
            </>
          ) : (
            <p className="text-[11px] font-semibold text-zinc-400">{strings.noPhotos}</p>
          )}
        </div>
      );
    }

    if (currentScreen.type === 'video-viewer') {
      const video = allVideos[activeVideoIndex % Math.max(1, allVideos.length)] || null;
      return (
        <VideoPlayerView
          video={video}
          index={activeVideoIndex}
          total={allVideos.length}
          videoRef={videoElRef}
          hudMode={videoHudMode}
          hudVisible={videoHudVisible}
          volume={settings.volume}
          emptyText={strings.noVideos}
          onEnded={() => {
            if (allVideos.length > 1) {
              setActiveVideoIndex((prev) => (prev + 1) % allVideos.length);
            }
          }}
        />
      );
    }

    if (currentScreen.type === 'photos' || currentScreen.type === 'videos') {
      const isVideo = currentScreen.type === 'videos';
      return (
        <MediaSplitMenuView
          kind={isVideo ? 'video' : 'photo'}
          rows={activeListRows}
          selectedIndex={currentScreen.selectedIndex}
          emptyText={isVideo ? strings.noVideos : strings.noPhotos}
          onRowClick={(idx) => {
            resetBacklightTimer();
            triggerHaptic(settings.hapticLevel, 'tap');
            updateCurrentIndex(idx);
            executeSelectAt(idx);
          }}
        />
      );
    }

    const emptyText =
      currentScreen.type === 'external-queue'
        ? strings.queueUnsupportedHint
        : strings.emptyList;

    return (
      <ListMenuView
        rows={activeListRows}
        selectedIndex={currentScreen.selectedIndex}
        emptyText={emptyText}
        onRowClick={(idx) => {
          resetBacklightTimer();
          triggerHaptic(settings.hapticLevel, 'tap');
          updateCurrentIndex(idx);
          executeSelectAt(idx);
        }}
      />
    );
  };

  const renderLcdContent = () => {
    const body = renderLcdBody();
    lastLcdNodeRef.current = body;
    const enterClass = hasNavigated
      ? navDir === 'push'
        ? 'ipod-enter-push z-20'
        : 'ipod-enter-pop z-10'
      : 'z-10';
    const exitClass =
      exitingLayer?.dir === 'push' ? 'ipod-exit-push z-10' : 'ipod-exit-pop z-20';

    return (
      <div className="relative h-full w-full overflow-hidden bg-white">
        {exitingLayer && (
          <div
            key={exitingLayer.key}
            className={`pointer-events-none absolute inset-0 h-full w-full bg-white ${exitClass}`}
            aria-hidden="true"
          >
            {exitingLayer.node}
          </div>
        )}
        <div
          key={currentScreen.id}
          className={`absolute inset-0 h-full w-full bg-white ${enterClass}`}
        >
          {body}
        </div>
      </div>
    );
  };

  return (
    <div
      className="relative flex h-[100dvh] flex-col overflow-hidden transition-colors duration-200 md:h-auto md:min-h-[100dvh] md:overflow-visible"
      style={{ backgroundColor: tk.deskBg, color: tk.text }}
    >
      {/* Hidden native album pickers (works on Android WebView, iOS Safari, Desktop) */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handlePickPhotos(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handlePickVideos(e.target.files);
          e.target.value = '';
        }}
      />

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
            Classic Player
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
                    ? {
                        ['--tw-ring-color' as string]: tk.accent,
                        ['--tw-ring-offset-color' as string]: tk.headerBg,
                      }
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
        </div>
      </header>

      {/* Main Stage: Pure full-bleed iPod on mobile, Centered iPod on desktop */}
      <main className="m-0 flex h-[100dvh] w-full flex-1 flex-col items-center justify-center overflow-hidden p-0 md:mx-auto md:h-auto md:max-w-[960px] md:overflow-visible md:px-4 md:py-8">
        <div className="h-[100dvh] w-full shrink-0 md:h-auto md:w-auto">
          <IPodHardware
            theme={settings.theme}
            clickerEnabled={settings.clickerEnabled}
            hapticLevel={settings.hapticLevel}
            brightness={settings.brightness}
            batteryLevel={battery.level}
            batteryCharging={battery.charging}
            statusTitle={
              currentScreen.type === 'external-queue' && externalQueue.title
                ? externalQueue.title
                : resolveScreenTitle(
                    currentScreen,
                    strings,
                    settings.language,
                    (settings.ownerName || '').trim(),
                  )
            }
            isPlaying={displayPlayback.isPlaying}
            hasTrack={Boolean(displayPlayback.currentTrack)}
            activeBadgeText={activeBadgeText}
            activeBadgeColor={activeBadgeColor}
            isSleeping={isSleeping}
            isBacklightDimmed={isBacklightDimmed}
            lcdToast={lcdToast}
            onScroll={handleScroll}
            onMenu={popScreen}
            onMenuLongPress={popToMain}
            onSelect={() => executeSelectAt(currentScreen.selectedIndex)}
            onSelectLongPress={handleSelectLongPress}
            onPlayPause={handleTransportPlayPause}
            onPlayPauseLongPress={handleToggleSleep}
            onNext={handleTransportNext}
            onPrev={handleTransportPrev}
            onSeekHold={handleSeekHold}
            onAnyInteraction={handleAnyInteraction}
          >
            {renderLcdContent()}
          </IPodHardware>
        </div>
      </main>

      {/* Search Modal (Queue & Saved Playlists) */}
      {showSearchModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setShowSearchModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl"
            style={{ backgroundColor: tk.hubBg, borderColor: tk.border, color: tk.text }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold" style={{ color: tk.text }}>
                {strings.search}
              </h3>
              <button
                type="button"
                onClick={() => setShowSearchModal(false)}
                className="cursor-pointer rounded-md p-1 transition-opacity hover:opacity-75"
                style={{ color: tk.textMuted }}
                aria-label="Close search modal"
              >
                <X size={16} />
              </button>
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setShowSearchModal(false);
              }}
              placeholder={strings.searchQueuePlaceholder}
              className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
              style={{
                backgroundColor: tk.cardBg,
                borderColor: tk.border,
                color: tk.text,
              }}
              autoFocus
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setShowSearchModal(false);
                }}
                className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: tk.border, color: tk.textMuted }}
              >
                {strings.cancelBtn}
              </button>
              <button
                type="button"
                onClick={() => setShowSearchModal(false)}
                className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold text-white"
                style={{ backgroundColor: tk.accent }}
              >
                {strings.search}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Playlist Shortcut Modal */}
      {showAddPlaylistModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setShowAddPlaylistModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl"
            style={{ backgroundColor: tk.hubBg, borderColor: tk.border, color: tk.text }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold" style={{ color: tk.text }}>
                {strings.playlistModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddPlaylistModal(false)}
                className="cursor-pointer rounded-md p-1 transition-opacity hover:opacity-75"
                style={{ color: tk.textMuted }}
                aria-label="Close playlist modal"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <input
                type="text"
                value={newPlName}
                onChange={(e) => {
                  setNewPlName(e.target.value);
                  if (newPlError) setNewPlError(null);
                }}
                placeholder={strings.playlistNamePlaceholder}
                className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                style={{
                  backgroundColor: tk.cardBg,
                  borderColor: tk.border,
                  color: tk.text,
                }}
                autoFocus
              />
              <input
                type="url"
                value={newPlUrl}
                onChange={(e) => {
                  setNewPlUrl(e.target.value);
                  if (newPlError) setNewPlError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSavePlaylistShortcut();
                }}
                placeholder={strings.playlistUrlPlaceholder}
                className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                style={{
                  backgroundColor: tk.cardBg,
                  borderColor: tk.border,
                  color: tk.text,
                }}
              />
              {newPlError && <p className="text-[11px] font-medium text-rose-500">{newPlError}</p>}
              <p className="text-[10.5px]" style={{ color: tk.textMuted }}>
                {strings.playlistDeleteHint}
              </p>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddPlaylistModal(false)}
                  className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-80"
                  style={{ borderColor: tk.border, color: tk.textMuted }}
                >
                  {strings.cancelBtn}
                </button>
                <button
                  type="button"
                  onClick={handleSavePlaylistShortcut}
                  className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: tk.accent }}
                >
                  {strings.saveBtn}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Shortcuts Modal */}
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
                    ['↑ / ↓', '클릭 휠 회전 / 재생 중 OS 볼륨 조절'],
                    ['Enter / →', '중앙 선택 (재생 화면 길게: 앱 열기)'],
                    ['Esc / ←', 'MENU (길게 누르면 메인 메뉴)'],
                    ['Space', '외부 앱 재생 / 일시정지 (길게: 잠자기)'],
                    ['[ / ]', '이전 / 다음 곡 (길게 누르면 탐색)'],
                  ]
                : [
                    ['↑ / ↓', 'Rotate wheel / OS Volume up & down'],
                    ['Enter / →', 'Select (Hold on Now Playing: open app)'],
                    ['Esc / ←', 'MENU (Hold: Return to main menu)'],
                    ['Space', 'Play / Pause external app (Hold: Sleep)'],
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
