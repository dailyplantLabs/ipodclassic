export type StreamingService =
  | 'youtube'
  | 'soundcloud'
  | 'spotify'
  | 'apple'
  | 'radio'
  | 'local';

export type IPodTheme = 'silver' | 'black' | 'u2' | 'white';

export type EQPreset =
  | 'flat'
  | 'bass'
  | 'acoustic'
  | 'electronic'
  | 'late-night';

export type RepeatMode = 'off' | 'one' | 'all';

export type Language = 'ko' | 'en';

export type BacklightTimer = 'always' | '5s' | '10s' | '20s' | 'off';

export type BrightnessLevel = 100 | 75 | 50 | 25;

export type HapticLevel = 'off' | 'light' | 'medium' | 'strong';

export interface Track {
  id: string;
  service: StreamingService;
  title: string;
  artist: string;
  album: string;
  duration: number;
  artwork: string;
  sourceId: string;
  sourceUrl?: string;
  streamUrl?: string;
  previewUrl?: string;
  bridgedVideoId?: string;
  rating?: number;
}

export interface Playlist {
  id: string;
  name: string;
  service?: StreamingService | 'mixed';
  trackIds: string[];
  createdAt?: number;
}

export interface IPodSettings {
  theme: IPodTheme;
  clickerEnabled: boolean;
  eqPreset: EQPreset;
  shuffle: boolean;
  repeat: RepeatMode;
  language: Language;
  appleFullTrackBridge: boolean;
  spotifyBridgeEnabled: boolean;
  volume: number;
  showHubButton: boolean;
  backlightTimer: BacklightTimer;
  brightness: BrightnessLevel;
  hapticLevel: HapticLevel;
  ownerName?: string;
}

export type MenuScreenType =
  | 'main'
  | 'music'
  | 'playlists'
  | 'playlist-detail'
  | 'artists'
  | 'artist-detail'
  | 'albums'
  | 'album-detail'
  | 'songs'
  | 'coverflow'
  | 'services'
  | 'service-tracks'
  | 'search'
  | 'search-results'
  | 'videos'
  | 'video-viewer'
  | 'photos'
  | 'photo-grid'
  | 'photo-viewer'
  | 'extras'
  | 'clock'
  | 'stopwatch'
  | 'settings'
  | 'now-playing'
  | 'external-apps'
  | 'external-queue'
  | 'about';

export interface MenuScreen {
  id: string;
  type: MenuScreenType;
  title: string;
  selectedIndex: number;
  param?: string;
}

export interface ServiceConnectionState {
  backendOnline: boolean;
  ytdlpVersion: string | null;
  spotifyClientId: string;
  spotifyAccessToken: string | null;
  spotifyUser: string | null;
  spotifyExpiresAt: number | null;
  youtubeClientId: string;
  youtubeAccessToken: string | null;
  youtubeUser: string | null;
  youtubeExpiresAt: number | null;
}

export interface PlaybackState {
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  isBridging: boolean;
  bridgeLabel: string | null;
  currentTime: number;
  duration: number;
  error: string | null;
  activeEngine: 'youtube-iframe' | 'html-audio' | 'none';
  usingFallbackAudio: boolean;
}
