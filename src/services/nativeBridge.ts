import type { HapticLevel } from '../types/music';
import type { HapticKind } from '../audio/haptics';

export type NativePlatform = 'ios' | 'android' | 'web';

export interface ExternalMediaState {
  active: boolean;
  playing: boolean;
  title: string;
  artist: string;
  album: string;
  artwork: string;
  position: number;
  duration: number;
  sourceApp: string;
  packageName: string;
}

export interface ExternalQueueItem {
  id: number;
  title: string;
  artist: string;
}

export interface ExternalQueueState {
  title: string;
  activeQueueId: number;
  items: ExternalQueueItem[];
}

export interface DevicePhotoItem {
  id: string;
  name: string;
  album: string;
  thumbUrl: string;
  url: string;
}

export interface DevicePhotoAlbum {
  name: string;
  count: number;
  coverUrl: string;
}

export interface DeviceVideoItem {
  id: string;
  name: string;
  album: string;
  duration: number;
  thumbUrl: string;
  url: string;
}

export interface DeviceMediaPayload {
  granted: boolean;
  photoAlbums: DevicePhotoAlbum[];
  photos: DevicePhotoItem[];
  videos: DeviceVideoItem[];
}

export type NativeEvent =
  | { type: 'volume'; level: number }
  | { type: 'battery'; level: number; charging: boolean }
  | { type: 'mediaAction'; action: 'toggle' | 'play' | 'pause' | 'next' | 'prev' }
  | ({ type: 'externalMedia' } & ExternalMediaState)
  | ({ type: 'externalQueue' } & ExternalQueueState)
  | { type: 'externalMediaAccess'; granted: boolean }
  | ({ type: 'deviceMedia' } & DeviceMediaPayload)
  | { type: 'mediaPermission'; granted: boolean };

interface AndroidBridge {
  setSystemVolume: (level: number) => void;
  triggerHaptic: (level: string, kind: string) => void;
  setThemeColor: (hex: string, isLight: boolean) => void;
  requestSync: () => void;
  openSiteSwitcher?: () => void;
  setPlaybackState?: (isPlaying: boolean, title: string, artist: string, album: string) => void;
  externalMediaControl?: (action: string, seekMs: number) => void;
  hasNotificationListenerAccess?: () => boolean;
  openNotificationListenerSettings?: () => void;
  launchMusicApp?: (pkg: string) => void;
  getInstalledMusicApps?: () => string;
  skipToQueueItem?: (queueId: number) => void;
  openExternalUrl?: (url: string) => void;
  openDeviceGallery?: (kind: string) => void;
  hasMediaAccess?: () => boolean;
  requestMediaAccess?: () => void;
  refreshDeviceMedia?: () => void;
}

declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        ipodNative?: {
          postMessage: (message: Record<string, unknown>) => void;
        };
      };
    };
    IPodAndroidBridge?: AndroidBridge;
    __IPOD_NATIVE_EVENT__?: (event: NativeEvent) => void;
  }
}

type Listener = (event: NativeEvent) => void;
const listeners = new Set<Listener>();

function ensureGlobalReceiver() {
  if (typeof window === 'undefined') return;
  if (!window.__IPOD_NATIVE_EVENT__) {
    window.__IPOD_NATIVE_EVENT__ = (event: NativeEvent) => {
      if (!event || typeof event !== 'object') return;
      listeners.forEach((fn) => {
        try {
          fn(event);
        } catch {
          // ignore listener errors
        }
      });
    };
  }
}

ensureGlobalReceiver();

function getPlatform(): NativePlatform {
  if (typeof window === 'undefined') return 'web';
  if (window.webkit?.messageHandlers?.ipodNative) return 'ios';
  if (window.IPodAndroidBridge) return 'android';
  return 'web';
}

export const nativeBridge = {
  getPlatform,

  isNative(): boolean {
    return getPlatform() !== 'web';
  },

  setSystemVolume(level: number): boolean {
    const clamped = Math.max(0, Math.min(1, level));
    const plat = getPlatform();
    try {
      if (plat === 'ios') {
        window.webkit!.messageHandlers!.ipodNative!.postMessage({
          action: 'setSystemVolume',
          level: clamped,
        });
        return true;
      }
      if (plat === 'android') {
        window.IPodAndroidBridge!.setSystemVolume(clamped);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  },

  triggerHaptic(level: HapticLevel, kind: HapticKind): boolean {
    if (level === 'off') return false;
    const plat = getPlatform();
    try {
      if (plat === 'ios') {
        window.webkit!.messageHandlers!.ipodNative!.postMessage({
          action: 'triggerHaptic',
          level,
          kind,
        });
        return true;
      }
      if (plat === 'android') {
        window.IPodAndroidBridge!.triggerHaptic(level, kind);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  },

  setThemeColor(hex: string, isLight: boolean): void {
    const plat = getPlatform();
    try {
      if (plat === 'ios') {
        window.webkit!.messageHandlers!.ipodNative!.postMessage({
          action: 'setThemeColor',
          hex,
          isLight,
        });
      } else if (plat === 'android') {
        window.IPodAndroidBridge!.setThemeColor(hex, isLight);
      }
    } catch {
      // ignore
    }
  },

  requestSync(): void {
    const plat = getPlatform();
    try {
      if (plat === 'ios') {
        window.webkit!.messageHandlers!.ipodNative!.postMessage({
          action: 'requestSync',
        });
      } else if (plat === 'android') {
        window.IPodAndroidBridge!.requestSync();
      }
    } catch {
      // ignore
    }
  },

  openSiteSwitcher(): void {
    const plat = getPlatform();
    try {
      if (plat === 'ios') {
        window.webkit!.messageHandlers!.ipodNative!.postMessage({
          action: 'openSiteSwitcher',
        });
      } else if (plat === 'android') {
        window.IPodAndroidBridge?.openSiteSwitcher?.();
      }
    } catch {
      // ignore
    }
  },

  setPlaybackState(info: {
    isPlaying: boolean;
    title: string;
    artist: string;
    album: string;
  }): void {
    const plat = getPlatform();
    try {
      if (plat === 'ios') {
        window.webkit!.messageHandlers!.ipodNative!.postMessage({
          action: 'setPlaybackState',
          isPlaying: info.isPlaying,
          title: info.title,
          artist: info.artist,
          album: info.album,
        });
      } else if (plat === 'android') {
        window.IPodAndroidBridge?.setPlaybackState?.(
          info.isPlaying,
          info.title,
          info.artist,
          info.album,
        );
      }
    } catch {
      // ignore
    }
  },

  externalMediaControl(
    action: 'toggle' | 'play' | 'pause' | 'next' | 'prev' | 'seek',
    seekMs = 0,
  ): boolean {
    if (getPlatform() !== 'android') return false;
    try {
      if (window.IPodAndroidBridge?.externalMediaControl) {
        window.IPodAndroidBridge.externalMediaControl(action, Math.max(0, Math.round(seekMs)));
        return true;
      }
    } catch {
      return false;
    }
    return false;
  },

  hasNotificationListenerAccess(): boolean {
    if (getPlatform() !== 'android') return false;
    try {
      return Boolean(window.IPodAndroidBridge?.hasNotificationListenerAccess?.());
    } catch {
      return false;
    }
  },

  openNotificationListenerSettings(): void {
    if (getPlatform() !== 'android') return;
    try {
      window.IPodAndroidBridge?.openNotificationListenerSettings?.();
    } catch {
      // ignore
    }
  },

  launchMusicApp(pkg: string): void {
    if (getPlatform() !== 'android') return;
    try {
      window.IPodAndroidBridge?.launchMusicApp?.(pkg);
    } catch {
      // ignore
    }
  },

  getInstalledMusicApps(): string[] {
    if (getPlatform() !== 'android') return [];
    try {
      const raw = window.IPodAndroidBridge?.getInstalledMusicApps?.();
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
    } catch {
      return [];
    }
  },

  skipToQueueItem(queueId: number): boolean {
    if (getPlatform() !== 'android') return false;
    try {
      if (window.IPodAndroidBridge?.skipToQueueItem) {
        window.IPodAndroidBridge.skipToQueueItem(queueId);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  },

  openExternalUrl(url: string): void {
    const trimmed = url.trim();
    if (!trimmed) return;
    if (getPlatform() === 'android' && window.IPodAndroidBridge?.openExternalUrl) {
      try {
        window.IPodAndroidBridge.openExternalUrl(trimmed);
        return;
      } catch {
        // fallback below
      }
    }
    window.open(trimmed, '_blank', 'noopener,noreferrer');
  },

  openDeviceGallery(kind: 'photo' | 'video'): boolean {
    if (getPlatform() !== 'android') return false;
    try {
      if (window.IPodAndroidBridge?.openDeviceGallery) {
        window.IPodAndroidBridge.openDeviceGallery(kind);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  },

  hasMediaAccess(): boolean {
    if (getPlatform() !== 'android') return false;
    try {
      return Boolean(window.IPodAndroidBridge?.hasMediaAccess?.());
    } catch {
      return false;
    }
  },

  requestMediaAccess(): boolean {
    if (getPlatform() !== 'android') return false;
    try {
      if (window.IPodAndroidBridge?.requestMediaAccess) {
        window.IPodAndroidBridge.requestMediaAccess();
        return true;
      }
    } catch {
      return false;
    }
    return false;
  },

  refreshDeviceMedia(): void {
    if (getPlatform() !== 'android') return;
    try {
      window.IPodAndroidBridge?.refreshDeviceMedia?.();
    } catch {
      // ignore
    }
  },

  subscribe(listener: Listener): () => void {
    ensureGlobalReceiver();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
