import React, { useRef, useState } from 'react';
import {
  Check,
  CloudArrowUp,
  Link as LinkIcon,
  MagnifyingGlass,
  MusicNotes,
  Play,
  Plus,
  Queue,
  Radio,
  SquaresFour,
  Trash,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type {
  IPodSettings,
  ServiceConnectionState,
  StreamingService,
  Track,
} from '../../types/music';
import { SERVICE_META } from '../../data/starterLibrary';
import type { I18nStrings } from '../../i18n/strings';
import {
  getRedirectUri,
  saveSpotifyClientId,
  startSpotifyPkceLogin,
} from '../../services/spotifyAuth';
import {
  getYouTubeRedirectUri,
  saveYouTubeClientId,
  startYouTubeOAuthLogin,
} from '../../services/youtubeAuth';
import { getThemeTokens } from '../../theme/themeTokens';

export type HubTab = 'search' | 'connect' | 'queue';

interface ServiceHubProps {
  activeTab: HubTab;
  onTabChange: (tab: HubTab) => void;
  searchService: 'youtube' | 'soundcloud' | 'apple' | 'radio';
  onSearchServiceChange: (svc: 'youtube' | 'soundcloud' | 'apple' | 'radio') => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  searchResults: Track[];
  isSearching: boolean;
  searchError: string | null;
  onRunSearch: (overrideQuery?: string, overrideService?: 'youtube' | 'soundcloud' | 'apple' | 'radio') => void;
  onPlayTrack: (track: Track, contextQueue?: Track[]) => void;
  onAddTrack: (track: Track) => void;
  libraryIds: Set<string>;
  onImportUrl: (url: string) => Promise<{ count: number; name: string }>;
  onAddLocalFiles: (files: FileList | File[]) => void;
  queue: Track[];
  currentTrackId: string | null;
  onRemoveFromQueue: (trackId: string) => void;
  onClearImported: () => void;
  connection: ServiceConnectionState;
  settings: IPodSettings;
  onUpdateSettings: (patch: Partial<IPodSettings>) => void;
  onSyncSpotify: () => Promise<void>;
  onDisconnectSpotify: () => void;
  onSyncYouTube?: () => Promise<{ tracks: number; playlists: number }>;
  onDisconnectYouTube?: () => void;
  strings: I18nStrings;
  isMobileSheet?: boolean;
  onClose?: () => void;
  onOpenSearchCoverFlow?: () => void;
  youtubeApiKey?: string;
  onSaveYouTubeApiKey?: (key: string) => void;
}

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return 'LIVE';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

const TrackArtwork: React.FC<{
  src: string;
  alt: string;
  iconSize: number;
  isLight: boolean;
}> = ({ src, alt, iconSize, isLight }) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        className={`flex h-full w-full items-center justify-center ${
          isLight ? 'bg-zinc-200 text-zinc-500' : 'bg-zinc-800 text-zinc-300'
        }`}
      >
        <MusicNotes size={iconSize} weight="fill" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      className="h-full w-full object-cover"
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
};

export const ServiceHub: React.FC<ServiceHubProps> = ({
  activeTab,
  onTabChange,
  searchService,
  onSearchServiceChange,
  searchQuery,
  onSearchQueryChange,
  searchResults,
  isSearching,
  searchError,
  onRunSearch,
  onPlayTrack,
  onAddTrack,
  libraryIds,
  onImportUrl,
  onAddLocalFiles,
  queue,
  currentTrackId,
  onRemoveFromQueue,
  onClearImported,
  connection,
  settings,
  onUpdateSettings,
  onSyncSpotify,
  onDisconnectSpotify,
  onSyncYouTube,
  onDisconnectYouTube,
  strings,
  isMobileSheet = false,
  onClose,
  onOpenSearchCoverFlow,
  youtubeApiKey = '',
  onSaveYouTubeApiKey,
}) => {
  const [importUrl, setImportUrl] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [spotifyClientId, setSpotifyClientId] = useState(connection.spotifyClientId);
  const [spotifyExpanded, setSpotifyExpanded] = useState(false);
  const [spotifyBusy, setSpotifyBusy] = useState(false);
  const [spotifyMsg, setSpotifyMsg] = useState<string | null>(null);
  const [ytKeyDraft, setYtKeyDraft] = useState(youtubeApiKey);
  const [ytKeySavedMsg, setYtKeySavedMsg] = useState<string | null>(null);
  const [ytClientId, setYtClientId] = useState(connection.youtubeClientId);
  const [ytOAuthExpanded, setYtOAuthExpanded] = useState(false);
  const [ytOAuthBusy, setYtOAuthBusy] = useState(false);
  const [ytOAuthMsg, setYtOAuthMsg] = useState<string | null>(null);
  const [uriCopied, setUriCopied] = useState(false);
  const ytInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const spotifyInputRef = useRef<HTMLInputElement>(null);

  const tk = getThemeTokens(settings.theme);
  const isKo = settings.language === 'ko';

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = importUrl.trim();
    if (!trimmed) return;
    setIsImporting(true);
    setImportFeedback(null);
    try {
      const res = await onImportUrl(trimmed);
      setImportUrl('');
      setImportFeedback({
        type: 'ok',
        text: isKo
          ? `"${res.name}" (${res.count} ${strings.tracks}) 가져오기 완료`
          : `Imported "${res.name}" (${res.count} ${strings.tracks})`,
      });
    } catch (err) {
      setImportFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : isKo
              ? '가져오기에 실패했습니다.'
              : 'Import failed.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleYouTubeConnect = () => {
    setYtOAuthMsg(null);
    try {
      saveYouTubeClientId(ytClientId);
      startYouTubeOAuthLogin(ytClientId);
    } catch (err) {
      setYtOAuthMsg(
        err instanceof Error
          ? err.message
          : isKo
            ? 'YouTube 연결 오류'
            : 'YouTube connection error',
      );
    }
  };

  const handleYouTubeSync = async () => {
    if (!onSyncYouTube) return;
    setYtOAuthBusy(true);
    setYtOAuthMsg(null);
    try {
      const res = await onSyncYouTube();
      setYtOAuthMsg(
        isKo
          ? `동기화 완료 (${res.playlists}개 재생목록 · ${res.tracks}곡)`
          : `Synced (${res.playlists} playlists · ${res.tracks} tracks)`,
      );
    } catch (err) {
      setYtOAuthMsg(err instanceof Error ? err.message : isKo ? '동기화 실패' : 'Sync failed');
    } finally {
      setYtOAuthBusy(false);
    }
  };

  const handleSpotifyConnect = async () => {
    setSpotifyMsg(null);
    try {
      saveSpotifyClientId(spotifyClientId);
      await startSpotifyPkceLogin(spotifyClientId);
    } catch (err) {
      setSpotifyMsg(
        err instanceof Error ? err.message : isKo ? 'Spotify 연결 오류' : 'Spotify connection error',
      );
    }
  };

  const handleSpotifySync = async () => {
    setSpotifyBusy(true);
    setSpotifyMsg(null);
    try {
      await onSyncSpotify();
      setSpotifyMsg(isKo ? '플레이리스트 동기화 완료' : 'Playlists synced');
    } catch (err) {
      setSpotifyMsg(err instanceof Error ? err.message : isKo ? '동기화 실패' : 'Sync failed');
    } finally {
      setSpotifyBusy(false);
    }
  };

  const searchTabs: Array<{
    id: 'youtube' | 'soundcloud' | 'apple' | 'radio';
    label: string;
    color: string;
  }> = [
    { id: 'youtube', label: 'YouTube', color: SERVICE_META.youtube.color },
    { id: 'soundcloud', label: 'SoundCloud', color: SERVICE_META.soundcloud.color },
    { id: 'apple', label: 'Apple Music', color: SERVICE_META.apple.color },
    { id: 'radio', label: 'Live Radio', color: SERVICE_META.radio.color },
  ];

  const statusCards: Array<{
    service: StreamingService;
    status: string;
    ok: boolean;
    note: string;
  }> = [
    {
      service: 'youtube',
      status: connection.youtubeAccessToken
        ? strings.connected
        : connection.backendOnline
          ? strings.ready
          : youtubeApiKey
            ? isKo
              ? 'API 키 연결됨'
              : 'API Key Set'
            : 'URL · IFrame',
      ok: true,
      note: connection.youtubeAccessToken
        ? isKo
          ? `${connection.youtubeUser || 'YouTube'} 계정 연동됨 · 자동 검색 & 내 재생목록 동기화`
          : `Connected as ${connection.youtubeUser || 'YouTube'} · Search & Library Sync`
        : connection.backendOnline
          ? isKo
            ? '검색 · URL 플레이리스트 · Google 계정 연동(내 재생목록)'
            : 'Search · URL playlists · Google account sync'
          : isKo
            ? 'Google 계정 연동 또는 API 키 입력 시 자동 검색 · 내 재생목록 동기화 지원'
            : 'Connect Google account or add API key for search & library sync',
    },
    {
      service: 'spotify',
      status: connection.spotifyAccessToken ? strings.connected : strings.ready,
      ok: true,
      note: connection.spotifyAccessToken
        ? isKo
          ? `${connection.spotifyUser || 'Spotify'} 계정 연동됨`
          : `Connected as ${connection.spotifyUser || 'Spotify'}`
        : connection.backendOnline
          ? isKo
            ? '공개 URL 가져오기 + YouTube Music 전곡 브릿지'
            : 'Public URL import + full YouTube Music bridge'
          : isKo
            ? '공개 URL 메타데이터 가져오기 + PKCE 계정 연동'
            : 'Public URL metadata import + optional PKCE sync',
    },
    {
      service: 'soundcloud',
      status: connection.backendOnline ? strings.ready : isKo ? '로컬 서버 필요' : 'Local Server',
      ok: connection.backendOnline,
      note: connection.backendOnline
        ? isKo
          ? '트랙 검색 · URL 가져오기 · 프록시 스트리밍'
          : 'Track search · URL import · proxy streaming'
        : isKo
          ? '프록시 스트리밍을 위해 start_ipod.bat 실행 시 활성화'
          : 'Enabled when running the local backend (start_ipod.bat)',
    },
    {
      service: 'apple',
      status: strings.ready,
      ok: true,
      note:
        connection.backendOnline && settings.appleFullTrackBridge
          ? isKo
            ? 'iTunes 검색 · YouTube Music 전곡 브릿지 활성'
            : 'iTunes search · full YouTube Music bridge active'
          : isKo
            ? 'iTunes 실시간 검색 · 30초 공식 미리듣기 바로 재생'
            : 'Live iTunes search · 30s official preview playback',
    },
    {
      service: 'radio',
      status: strings.ready,
      ok: true,
      note: isKo
        ? '검증된 기본 5채널 + Radio Browser 전 세계 라이브 검색'
        : '5 verified starter channels + global Radio Browser search',
    },
  ];

  return (
    <aside
      className={
        isMobileSheet
          ? 'mobile-sheet-enter flex h-[84dvh] w-full max-w-none flex-col overflow-hidden rounded-t-3xl border-t shadow-2xl'
          : 'flex h-[600px] w-full max-w-[460px] flex-col overflow-hidden rounded-2xl border shadow-xl'
      }
      style={{
        backgroundColor: tk.hubBg,
        borderColor: tk.border,
        color: tk.text,
      }}
    >
      {isMobileSheet && (
        <div className="flex shrink-0 justify-center pt-2.5 pb-1">
          <div
            className="h-1 w-10 rounded-full"
            style={{ backgroundColor: tk.isLight ? 'rgba(24,26,31,0.22)' : 'rgba(255,255,255,0.24)' }}
          />
        </div>
      )}

      {/* Top Header */}
      <div
        className="flex items-center justify-between border-b px-4 py-3"
        style={{ borderColor: tk.border }}
      >
        <div className="flex items-center gap-2">
          <MusicNotes size={18} weight="fill" style={{ color: tk.accent }} />
          <h2 className="text-sm font-bold tracking-tight" style={{ color: tk.text }}>
            {strings.hubTitle}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
            style={{
              backgroundColor: connection.backendOnline ? tk.statusOkBg : tk.statusInfoBg,
              color: connection.backendOnline ? tk.statusOkText : tk.statusInfoText,
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: connection.backendOnline ? tk.statusOkText : tk.accent,
              }}
            />
            {connection.backendOnline ? 'API Connected' : 'Web Mode'}
          </span>
          {isMobileSheet && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-full p-1.5 transition-opacity hover:opacity-80"
              style={{ backgroundColor: tk.pillBg, color: tk.text }}
              aria-label="Close Service Hub"
            >
              <X size={15} weight="bold" />
            </button>
          )}
        </div>
      </div>

      {/* Tab Switcher */}
      <div
        className="grid grid-cols-3 gap-1 border-b p-1.5"
        style={{ backgroundColor: tk.hubSubtleBg, borderColor: tk.border }}
      >
        {(
          [
            { id: 'search', label: strings.hubTabSearch, icon: MagnifyingGlass },
            { id: 'connect', label: strings.hubTabConnect, icon: LinkIcon },
            { id: 'queue', label: `${strings.hubTabQueue} (${queue.length})`, icon: Queue },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-semibold transition-colors"
              style={{
                backgroundColor: active ? tk.accentSoft : 'transparent',
                color: active ? tk.accentText : tk.textMuted,
                borderColor: active ? tk.accentBorder : 'transparent',
              }}
            >
              <Icon size={14} weight={active ? 'bold' : 'regular'} />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="desk-scrollbar flex-1 overflow-y-auto p-4">
        {activeTab === 'search' && (
          <div className="flex flex-col gap-3">
            {/* Service pills */}
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {searchTabs.map((st) => {
                const active = searchService === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onSearchServiceChange(st.id)}
                    className="flex cursor-pointer items-center justify-center gap-1.5 rounded-full border px-2 py-1 text-[10.5px] font-semibold whitespace-nowrap transition-colors"
                    style={{
                      backgroundColor: active ? tk.accentSoft : tk.pillBg,
                      color: active ? tk.accentText : tk.textMuted,
                      borderColor: active ? tk.accentBorder : 'transparent',
                    }}
                  >
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: st.color }}
                    />
                    <span className="truncate">{st.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Search Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onRunSearch();
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                inputMode="search"
                enterKeyHint="search"
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                placeholder={strings.searchPlaceholder}
                className="flex-1 rounded-lg border px-3 py-2 text-xs focus:outline-none"
                style={{
                  backgroundColor: tk.inputBg,
                  borderColor: tk.border,
                  color: tk.text,
                }}
              />
              <button
                type="submit"
                disabled={isSearching}
                className="shrink-0 cursor-pointer rounded-lg px-3.5 py-2 text-xs font-bold transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: tk.buttonBg, color: tk.buttonText }}
              >
                {isSearching ? strings.searching : strings.searchBtn}
              </button>
            </form>

            {searchError && (
              <div
                className="flex items-start gap-2 rounded-lg border p-2.5 text-xs"
                style={{
                  borderColor: 'rgba(225, 29, 72, 0.35)',
                  backgroundColor: tk.isLight ? 'rgba(225, 29, 72, 0.08)' : 'rgba(225, 29, 72, 0.14)',
                  color: tk.isLight ? '#be123c' : '#fecdd3',
                }}
              >
                <WarningCircle size={15} className="mt-0.5 shrink-0" />
                <span>{searchError}</span>
              </div>
            )}

            {searchResults.length > 0 && onOpenSearchCoverFlow && (
              <button
                type="button"
                onClick={onOpenSearchCoverFlow}
                className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold transition-opacity hover:opacity-90"
                style={{
                  borderColor: tk.accentBorder,
                  backgroundColor: tk.accentSoft,
                  color: tk.accentText,
                }}
              >
                <SquaresFour size={14} weight="fill" />
                {strings.openCoverFlowJackets} ({searchResults.length})
              </button>
            )}

            {/* Results */}
            <div className="flex flex-col gap-2">
              {isSearching ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 rounded-xl border p-2.5"
                    style={{ borderColor: tk.border, backgroundColor: tk.cardBg }}
                  >
                    <div className="skeleton-shimmer h-11 w-11 shrink-0 rounded-lg" />
                    <div className="flex-1 space-y-2">
                      <div className="skeleton-shimmer h-3 w-3/4 rounded" />
                      <div className="skeleton-shimmer h-2.5 w-1/2 rounded" />
                    </div>
                  </div>
                ))
              ) : searchResults.length === 0 ? (
                <div
                  className="flex flex-col items-center justify-center rounded-xl border border-dashed py-10 text-center"
                  style={{ borderColor: tk.border }}
                >
                  <Radio size={26} className="mb-2" style={{ color: tk.textMuted }} />
                  <p className="text-xs" style={{ color: tk.textMuted }}>
                    {strings.noResults}
                  </p>
                  <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                    {['NewJeans', 'City Pop', 'Lo-Fi Beats', 'Jazz Piano'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          onSearchQueryChange(preset);
                          onRunSearch(preset);
                        }}
                        className="cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-80"
                        style={{ backgroundColor: tk.pillBg, color: tk.text }}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                searchResults.map((track) => {
                  const isAdded = libraryIds.has(track.id);
                  const isCurrent = currentTrackId === track.id;
                  return (
                    <div
                      key={track.id}
                      className="group flex items-center gap-3 rounded-xl border p-2 transition-colors"
                      style={{
                        borderColor: isCurrent ? tk.accentBorder : tk.border,
                        backgroundColor: isCurrent ? tk.accentSoft : tk.cardBg,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track, searchResults)}
                        className="relative h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-lg bg-zinc-900"
                        title={strings.playNow}
                      >
                        <TrackArtwork
                          src={track.artwork}
                          alt={track.title}
                          iconSize={18}
                          isLight={tk.isLight}
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                          <Play size={16} weight="fill" className="text-white" />
                        </div>
                      </button>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold" style={{ color: tk.text }}>
                          {track.title}
                        </p>
                        <div
                          className="mt-0.5 flex items-center gap-1.5 text-[11px]"
                          style={{ color: tk.textMuted }}
                        >
                          <span
                            className="rounded px-1 py-[0.5px] text-[9px] font-bold text-white"
                            style={{ backgroundColor: SERVICE_META[track.service].color }}
                          >
                            {SERVICE_META[track.service].shortLabel}
                          </span>
                          <span className="truncate">{track.artist}</span>
                          <span className="shrink-0 opacity-75">
                            · {formatDuration(track.duration)}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onPlayTrack(track, searchResults)}
                          className="cursor-pointer rounded-md p-1.5 transition-opacity hover:opacity-85"
                          style={{ backgroundColor: tk.accentSoft, color: tk.accentText }}
                          title={strings.playNow}
                        >
                          <Play size={13} weight="fill" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddTrack(track)}
                          className="cursor-pointer rounded-md p-1.5 transition-opacity hover:opacity-85"
                          style={{
                            backgroundColor: isAdded ? tk.statusOkBg : tk.pillBg,
                            color: isAdded ? tk.statusOkText : tk.textMuted,
                          }}
                          title={isAdded ? strings.added : strings.addToIpod}
                        >
                          {isAdded ? <Check size={13} weight="bold" /> : <Plus size={13} weight="bold" />}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeTab === 'connect' && (
          <div className="flex flex-col gap-4">
            {/* Personal iPod Owner Name (appears on LCD top bar as ○○의 iPod) */}
            <div
              className="rounded-xl border p-3.5"
              style={{ borderColor: tk.border, backgroundColor: tk.cardBg }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold" style={{ color: tk.text }}>
                  {isKo ? '내 iPod 이름 (상단 표시)' : 'iPod Name (Top Bar)'}
                </h3>
                <span
                  className="truncate rounded-full px-2 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: tk.accentSoft, color: tk.accentText }}
                >
                  {(() => {
                    const effective =
                      (settings.ownerName || '').trim() ||
                      connection.youtubeUser ||
                      connection.spotifyUser ||
                      '';
                    return effective
                      ? isKo
                        ? `${effective}의 iPod`
                        : `${effective}'s iPod`
                      : 'iPod';
                  })()}
                </span>
              </div>
              <input
                type="text"
                maxLength={24}
                value={settings.ownerName || ''}
                onChange={(e) => onUpdateSettings({ ownerName: e.target.value })}
                placeholder={
                  isKo
                    ? '비워두면 연동된 YouTube/Spotify 이름 자동 표시'
                    : 'Auto-uses linked YouTube/Spotify name if blank'
                }
                className="mt-2 w-full rounded-lg border px-3 py-1.5 text-xs focus:outline-none"
                style={{
                  backgroundColor: tk.inputBg,
                  borderColor: tk.border,
                  color: tk.text,
                }}
              />
            </div>

            {/* URL Importer */}
            <div
              className="rounded-xl border p-3.5"
              style={{ borderColor: tk.border, backgroundColor: tk.cardBg }}
            >
              <h3 className="text-xs font-bold" style={{ color: tk.text }}>
                {strings.importTitle}
              </h3>
              <p className="mt-1 text-[11px] leading-relaxed" style={{ color: tk.textMuted }}>
                {strings.importDesc}
              </p>
              <form onSubmit={handleImportSubmit} className="mt-2.5 flex gap-2">
                <input
                  type="url"
                  inputMode="url"
                  enterKeyHint="go"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  placeholder={strings.importPlaceholder}
                  className="flex-1 rounded-lg border px-3 py-2 text-xs focus:outline-none"
                  style={{
                    backgroundColor: tk.inputBg,
                    borderColor: tk.border,
                    color: tk.text,
                  }}
                />
                <button
                  type="submit"
                  disabled={isImporting}
                  className="shrink-0 cursor-pointer rounded-lg px-3 py-2 text-xs font-bold transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: tk.buttonBg, color: tk.buttonText }}
                >
                  {isImporting ? strings.importing : strings.importBtn}
                </button>
              </form>
              {importFeedback && (
                <p
                  className="mt-2 text-[11px] font-medium"
                  style={{
                    color:
                      importFeedback.type === 'ok'
                        ? tk.statusOkText
                        : tk.isLight
                          ? '#be123c'
                          : '#fda4af',
                  }}
                >
                  {importFeedback.text}
                </p>
              )}
            </div>

            {/* Service Integration Cards */}
            <div className="flex flex-col gap-2">
              {statusCards.map((card) => (
                <div
                  key={card.service}
                  className="rounded-xl border p-3"
                  style={{ borderColor: tk.border, backgroundColor: tk.cardBg }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: SERVICE_META[card.service].color }}
                      />
                      <span className="text-xs font-bold" style={{ color: tk.text }}>
                        {SERVICE_META[card.service].label}
                      </span>
                    </div>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: card.ok ? tk.statusOkBg : tk.pillBg,
                        color: card.ok ? tk.statusOkText : tk.textMuted,
                      }}
                    >
                      {card.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px]" style={{ color: tk.textMuted }}>
                    {card.note}
                  </p>

                  {card.service === 'youtube' && (
                    <div className="mt-2 border-t pt-2" style={{ borderColor: tk.border }}>
                      {connection.youtubeAccessToken ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {onSyncYouTube && (
                            <button
                              type="button"
                              onClick={handleYouTubeSync}
                              disabled={ytOAuthBusy}
                              className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold"
                              style={{
                                backgroundColor: 'rgba(239, 68, 68, 0.16)',
                                color: tk.isLight ? '#b91c1c' : '#fca5a5',
                              }}
                            >
                              {ytOAuthBusy ? '...' : strings.syncYouTube}
                            </button>
                          )}
                          {onDisconnectYouTube && (
                            <button
                              type="button"
                              onClick={onDisconnectYouTube}
                              className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold"
                              style={{ backgroundColor: tk.pillBg, color: tk.textMuted }}
                            >
                              {strings.disconnectSpotify}
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          {ytClientId.trim() && !ytOAuthExpanded ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={handleYouTubeConnect}
                                className="cursor-pointer rounded-md bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-500"
                              >
                                {strings.connectYouTube}
                              </button>
                              <button
                                type="button"
                                onClick={() => setYtOAuthExpanded(true)}
                                className="cursor-pointer text-[10.5px] font-semibold hover:underline"
                                style={{ color: tk.textMuted }}
                              >
                                {isKo ? 'Client ID 변경' : 'Change Client ID'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setYtOAuthExpanded((v) => {
                                  const next = !v;
                                  if (next) {
                                    window.setTimeout(() => ytInputRef.current?.focus(), 20);
                                  }
                                  return next;
                                });
                              }}
                              className="cursor-pointer text-[11px] font-semibold hover:underline"
                              style={{ color: tk.isLight ? '#dc2626' : '#fca5a5' }}
                            >
                              {ytOAuthExpanded
                                ? isKo
                                  ? 'YouTube 계정 연동 닫기'
                                  : 'Close YouTube login'
                                : isKo
                                  ? '내 YouTube 계정 연동 (자동 검색 · 내 재생목록)'
                                  : 'Connect YouTube Account (Search & Playlists)'}
                            </button>
                          )}
                          {ytOAuthExpanded && (
                            <div className="mt-2 flex flex-col gap-2">
                              <input
                                ref={ytInputRef}
                                type="text"
                                inputMode="text"
                                enterKeyHint="done"
                                value={ytClientId}
                                onChange={(e) => setYtClientId(e.target.value)}
                                placeholder={strings.youtubeClientId}
                                className="rounded-md border px-2.5 py-1.5 text-[11px] focus:outline-none"
                                style={{
                                  backgroundColor: tk.inputBg,
                                  borderColor: tk.border,
                                  color: tk.text,
                                }}
                              />
                              <div className="flex items-center justify-between gap-2">
                                <p className="min-w-0 truncate text-[10px]" style={{ color: tk.textMuted }}>
                                  Redirect URI: {getYouTubeRedirectUri()}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard
                                      ?.writeText(getYouTubeRedirectUri())
                                      .then(() => {
                                        setUriCopied(true);
                                        window.setTimeout(() => setUriCopied(false), 1800);
                                      })
                                      .catch(() => {});
                                  }}
                                  className="shrink-0 cursor-pointer rounded px-2 py-0.5 text-[10px] font-bold"
                                  style={{ backgroundColor: tk.pillBg, color: tk.text }}
                                >
                                  {uriCopied
                                    ? isKo
                                      ? '복사됨!'
                                      : 'Copied!'
                                    : isKo
                                      ? 'URI 복사'
                                      : 'Copy URI'}
                                </button>
                              </div>
                              <p
                                className="text-[10px] leading-relaxed"
                                style={{ color: tk.textMuted }}
                              >
                                {isKo
                                  ? 'Google Cloud에서 YouTube Data API v3 사용 설정 → 웹 OAuth Client ID 발급 후 위 Redirect URI를 등록하세요. 브라우저에 YouTube Premium 계정으로 로그인되어 있으면 광고 없이 재생됩니다.'
                                  : 'Enable YouTube Data API v3 in Google Cloud, create a Web OAuth Client ID, and add the Redirect URI above. If signed in with YouTube Premium in your browser, playback is ad-free.'}
                              </p>
                              <button
                                type="button"
                                onClick={handleYouTubeConnect}
                                className="cursor-pointer rounded-md bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-500"
                              >
                                {strings.connectYouTube}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                      {ytOAuthMsg && (
                        <p
                          className="mt-1.5 text-[10.5px]"
                          style={{ color: tk.isLight ? '#b91c1c' : '#fca5a5' }}
                        >
                          {ytOAuthMsg}
                        </p>
                      )}

                      {!connection.backendOnline && onSaveYouTubeApiKey && (
                        <div className="mt-2 border-t pt-2" style={{ borderColor: tk.border }}>
                          <div className="flex gap-1.5">
                            <input
                              type="password"
                              value={ytKeyDraft}
                              onChange={(e) => setYtKeyDraft(e.target.value)}
                              placeholder={
                                isKo
                                  ? 'YouTube Data API v3 Key (선택 · 검색만)'
                                  : 'YouTube Data API v3 Key (Optional · Search only)'
                              }
                              className="flex-1 rounded-md border px-2.5 py-1.5 text-[11px] focus:outline-none"
                              style={{
                                backgroundColor: tk.inputBg,
                                borderColor: tk.border,
                                color: tk.text,
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                onSaveYouTubeApiKey(ytKeyDraft);
                                setYtKeySavedMsg(
                                  ytKeyDraft.trim()
                                    ? isKo
                                      ? '저장됨'
                                      : 'Saved'
                                    : isKo
                                      ? '해제됨'
                                      : 'Cleared',
                                );
                                window.setTimeout(() => setYtKeySavedMsg(null), 1800);
                              }}
                              className="shrink-0 cursor-pointer rounded-md px-2.5 py-1.5 text-[11px] font-semibold"
                              style={{ backgroundColor: tk.pillBg, color: tk.text }}
                            >
                              {isKo ? '저장' : 'Save'}
                            </button>
                          </div>
                          {ytKeySavedMsg && (
                            <p className="mt-1 text-[10px]" style={{ color: tk.statusOkText }}>
                              {ytKeySavedMsg}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {card.service === 'apple' && connection.backendOnline && (
                    <label
                      className="mt-2 flex cursor-pointer items-center gap-2 text-[11px]"
                      style={{ color: tk.text }}
                    >
                      <input
                        type="checkbox"
                        checked={settings.appleFullTrackBridge}
                        onChange={(e) =>
                          onUpdateSettings({ appleFullTrackBridge: e.target.checked })
                        }
                        style={{ accentColor: tk.accent }}
                      />
                      {isKo
                        ? 'YouTube Music 전곡 브릿지 사용 (끄면 30초 공식 미리듣기)'
                        : 'Use full YouTube Music bridge (off = 30s preview)'}
                    </label>
                  )}

                  {card.service === 'spotify' && (
                    <div className="mt-2 border-t pt-2" style={{ borderColor: tk.border }}>
                      {connection.spotifyAccessToken ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleSpotifySync}
                            disabled={spotifyBusy}
                            className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold"
                            style={{ backgroundColor: tk.statusOkBg, color: tk.statusOkText }}
                          >
                            {spotifyBusy ? '...' : strings.syncSpotify}
                          </button>
                          <button
                            type="button"
                            onClick={onDisconnectSpotify}
                            className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold"
                            style={{ backgroundColor: tk.pillBg, color: tk.textMuted }}
                          >
                            {strings.disconnectSpotify}
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setSpotifyExpanded((v) => {
                                const next = !v;
                                if (next) {
                                  window.setTimeout(() => spotifyInputRef.current?.focus(), 20);
                                }
                                return next;
                              });
                            }}
                            className="cursor-pointer text-[11px] font-semibold hover:underline"
                            style={{ color: tk.statusOkText }}
                          >
                            {spotifyExpanded
                              ? isKo
                                ? '계정 연동 닫기'
                                : 'Close account setup'
                              : isKo
                                ? '내 Spotify 계정 연동 (선택 · PKCE)'
                                : 'Connect Spotify account (Optional · PKCE)'}
                          </button>
                          {spotifyExpanded && (
                            <div className="mt-2 flex flex-col gap-2">
                              <input
                                ref={spotifyInputRef}
                                type="text"
                                inputMode="text"
                                enterKeyHint="done"
                                value={spotifyClientId}
                                onChange={(e) => setSpotifyClientId(e.target.value)}
                                placeholder={strings.spotifyClientId}
                                className="rounded-md border px-2.5 py-1.5 text-[11px] focus:outline-none"
                                style={{
                                  backgroundColor: tk.inputBg,
                                  borderColor: tk.border,
                                  color: tk.text,
                                }}
                              />
                              <p className="break-all text-[10px]" style={{ color: tk.textMuted }}>
                                Redirect URI: {getRedirectUri()}
                              </p>
                              <button
                                type="button"
                                onClick={handleSpotifyConnect}
                                className="cursor-pointer rounded-md bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-500"
                              >
                                {strings.connectSpotify}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                      {spotifyMsg && (
                        <p className="mt-1.5 text-[10.5px]" style={{ color: tk.statusOkText }}>
                          {spotifyMsg}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Local Audio File Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                if (e.dataTransfer.files?.length) {
                  onAddLocalFiles(e.dataTransfer.files);
                }
              }}
              className="flex flex-col items-center rounded-xl border border-dashed p-4 text-center transition-colors"
              style={{
                borderColor: isDragOver ? tk.accent : tk.border,
                backgroundColor: isDragOver ? tk.accentSoft : tk.cardBg,
              }}
            >
              <CloudArrowUp size={24} className="mb-1.5" style={{ color: tk.textMuted }} />
              <p className="text-xs font-bold" style={{ color: tk.text }}>
                {strings.localFilesTitle}
              </p>
              <p className="mt-0.5 text-[11px]" style={{ color: tk.textMuted }}>
                {strings.localFilesDesc}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    onAddLocalFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-2.5 cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-85"
                style={{ backgroundColor: tk.pillBg, color: tk.text }}
              >
                {strings.localFilesBtn}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'queue' && (
          <div className="flex flex-col gap-2">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] font-semibold" style={{ color: tk.textMuted }}>
                {queue.length} {strings.tracks}
              </span>
              <button
                type="button"
                onClick={onClearImported}
                className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-semibold transition-opacity hover:opacity-85"
                style={{ backgroundColor: tk.pillBg, color: tk.textMuted }}
              >
                <Trash size={12} />
                {strings.clearQueue}
              </button>
            </div>

            {queue.length === 0 ? (
              <div
                className="rounded-xl border border-dashed py-10 text-center text-xs"
                style={{ borderColor: tk.border, color: tk.textMuted }}
              >
                {strings.queueEmpty}
              </div>
            ) : (
              queue.map((track) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <div
                    key={track.id}
                    className="flex items-center gap-2.5 rounded-xl border p-2 transition-colors"
                    style={{
                      borderColor: isCurrent ? tk.accentBorder : tk.border,
                      backgroundColor: isCurrent ? tk.accentSoft : tk.cardBg,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, queue)}
                      className="h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded-md bg-zinc-900"
                    >
                      <TrackArtwork
                        src={track.artwork}
                        alt={track.title}
                        iconSize={15}
                        isLight={tk.isLight}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, queue)}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <p className="truncate text-xs font-semibold" style={{ color: tk.text }}>
                        {track.title}
                      </p>
                      <div
                        className="flex items-center gap-1.5 text-[10.5px]"
                        style={{ color: tk.textMuted }}
                      >
                        <span
                          className="rounded px-1 text-[8.5px] font-bold text-white"
                          style={{ backgroundColor: SERVICE_META[track.service].color }}
                        >
                          {SERVICE_META[track.service].shortLabel}
                        </span>
                        <span className="truncate">{track.artist}</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveFromQueue(track.id)}
                      className="cursor-pointer rounded p-1 transition-opacity hover:opacity-75"
                      style={{ color: tk.textMuted }}
                      aria-label="Remove from queue"
                    >
                      <Trash size={13} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
