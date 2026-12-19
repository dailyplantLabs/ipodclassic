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
  Trash,
  WarningCircle,
  X,
  SquaresFour,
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
  const fileInputRef = useRef<HTMLInputElement>(null);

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
        text: `"${res.name}" (${res.count} ${strings.tracks}) 가져오기 완료`,
      });
    } catch (err) {
      setImportFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '가져오기에 실패했습니다.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleSpotifyConnect = async () => {
    setSpotifyMsg(null);
    try {
      saveSpotifyClientId(spotifyClientId);
      await startSpotifyPkceLogin(spotifyClientId);
    } catch (err) {
      setSpotifyMsg(err instanceof Error ? err.message : 'Spotify 연결 오류');
    }
  };

  const handleSpotifySync = async () => {
    setSpotifyBusy(true);
    setSpotifyMsg(null);
    try {
      await onSyncSpotify();
      setSpotifyMsg('플레이리스트 동기화 완료');
    } catch (err) {
      setSpotifyMsg(err instanceof Error ? err.message : '동기화 실패');
    } finally {
      setSpotifyBusy(false);
    }
  };

  const searchTabs: Array<{
    id: 'youtube' | 'soundcloud' | 'apple' | 'radio';
    label: string;
    color: string;
  }> = [
    { id: 'youtube', label: 'YouTube Music', color: SERVICE_META.youtube.color },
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
      status: connection.backendOnline
        ? strings.ready
        : youtubeApiKey
          ? 'API 키 연결됨'
          : 'URL · IFrame',
      ok: true,
      note: connection.backendOnline
        ? '검색 · URL 플레이리스트 · IFrame 재생 + 오디오 폴백'
        : '개별 곡 URL 가져오기 & 기본 곡 전곡 재생 (API 키 입력 시 키워드 검색 지원)',
    },
    {
      service: 'spotify',
      status: connection.spotifyAccessToken ? strings.connected : strings.ready,
      ok: true,
      note: connection.spotifyAccessToken
        ? `${connection.spotifyUser || 'Spotify'} 계정 연동됨`
        : connection.backendOnline
          ? '공개 URL 가져오기 + YouTube Music 전곡 브릿지'
          : '공개 URL 메타데이터 가져오기 + PKCE 계정 연동',
    },
    {
      service: 'soundcloud',
      status: connection.backendOnline ? strings.ready : '로컬 서버 필요',
      ok: connection.backendOnline,
      note: connection.backendOnline
        ? '트랙 검색 · URL 가져오기 · 프록시 스트리밍'
        : '프록시 스트리밍을 위해 start_ipod.bat 실행 시 활성화',
    },
    {
      service: 'apple',
      status: strings.ready,
      ok: true,
      note:
        connection.backendOnline && settings.appleFullTrackBridge
          ? 'iTunes 검색 · YouTube Music 전곡 브릿지 활성'
          : 'iTunes 실시간 검색 · 30초 공식 미리듣기 바로 재생',
    },
    {
      service: 'radio',
      status: strings.ready,
      ok: true,
      note: 'SomaFM 기본 5채널 + Radio Browser 전 세계 라이브 검색',
    },
  ];

  return (
    <aside
      className={
        isMobileSheet
          ? 'mobile-sheet-enter flex h-[84dvh] w-full max-w-none flex-col overflow-hidden rounded-t-3xl border-t border-white/15 bg-[#12151d]/96 shadow-2xl backdrop-blur-2xl'
          : 'flex h-[620px] w-full max-w-[460px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14171f]/85 shadow-2xl backdrop-blur-xl'
      }
    >
      {isMobileSheet && (
        <div className="flex shrink-0 justify-center pt-2.5 pb-1">
          <div className="h-1 w-10 rounded-full bg-white/25" />
        </div>
      )}
      {/* Top Tabs */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <MusicNotes size={18} weight="fill" className="text-sky-400" />
          <h2 className="text-sm font-bold tracking-tight text-white">{strings.hubTitle}</h2>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              connection.backendOnline
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-sky-500/15 text-sky-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                connection.backendOnline ? 'bg-emerald-400' : 'bg-sky-400'
              }`}
            />
            {connection.backendOnline ? 'API Connected' : 'Web Mode'}
          </span>
          {isMobileSheet && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-full bg-white/10 p-1.5 text-zinc-200 hover:bg-white/20"
              aria-label="Close Service Hub"
            >
              <X size={15} weight="bold" />
            </button>
          )}
        </div>
      </div>

      {/* Tab Switcher */}
      <div className="grid grid-cols-3 gap-1 border-b border-white/10 bg-black/20 p-1.5">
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
              className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/35'
                  : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
              }`}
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
            <div className="flex flex-wrap gap-1.5">
              {searchTabs.map((st) => {
                const active = searchService === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onSearchServiceChange(st.id)}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all ${
                      active
                        ? 'bg-white/15 text-white ring-1 ring-white/25'
                        : 'bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-zinc-200'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: st.color }}
                    />
                    {st.label}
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
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                placeholder={strings.searchPlaceholder}
                className="flex-1 rounded-lg border border-white/12 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-sky-400/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isSearching}
                className="shrink-0 cursor-pointer rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-400 disabled:opacity-50"
              >
                {isSearching ? strings.searching : strings.searchBtn}
              </button>
            </form>

            {searchError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                <WarningCircle size={15} className="mt-0.5 shrink-0" />
                <span>{searchError}</span>
              </div>
            )}

            {searchResults.length > 0 && onOpenSearchCoverFlow && (
              <button
                type="button"
                onClick={onOpenSearchCoverFlow}
                className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 transition-colors hover:bg-sky-500/25"
              >
                <SquaresFour size={14} weight="fill" />
                Cover Flow로 자켓 보기 ({searchResults.length})
              </button>
            )}

            {/* Results */}
            <div className="flex flex-col gap-2">
              {isSearching ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.02] p-2.5"
                  >
                    <div className="skeleton-shimmer h-11 w-11 shrink-0 rounded-lg" />
                    <div className="flex-1 space-y-2">
                      <div className="skeleton-shimmer h-3 w-3/4 rounded" />
                      <div className="skeleton-shimmer h-2.5 w-1/2 rounded" />
                    </div>
                  </div>
                ))
              ) : searchResults.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 py-10 text-center">
                  <Radio size={26} className="mb-2 text-zinc-600" />
                  <p className="text-xs text-zinc-400">{strings.noResults}</p>
                  <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                    {['NewJeans', 'City Pop', 'Lo-Fi Beats', 'Jazz Piano'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          onSearchQueryChange(preset);
                          onRunSearch(preset);
                        }}
                        className="cursor-pointer rounded-full bg-white/8 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:bg-white/15"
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
                      className={`group flex items-center gap-3 rounded-xl border p-2 transition-colors ${
                        isCurrent
                          ? 'border-sky-400/40 bg-sky-500/10'
                          : 'border-white/8 bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track, searchResults)}
                        className="relative h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-lg bg-zinc-900"
                        title={strings.playNow}
                      >
                        {track.artwork ? (
                          <img
                            src={track.artwork}
                            alt={track.title}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-500">
                            <MusicNotes size={18} />
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                          <Play size={16} weight="fill" className="text-white" />
                        </div>
                      </button>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-white">{track.title}</p>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-400">
                          <span
                            className="rounded px-1 py-[0.5px] text-[9px] font-bold"
                            style={{
                              backgroundColor: SERVICE_META[track.service].badgeBg,
                              color: SERVICE_META[track.service].badgeText,
                            }}
                          >
                            {SERVICE_META[track.service].shortLabel}
                          </span>
                          <span className="truncate">{track.artist}</span>
                          <span className="shrink-0 text-zinc-500">
                            · {formatDuration(track.duration)}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onPlayTrack(track, searchResults)}
                          className="cursor-pointer rounded-md bg-sky-500/20 p-1.5 text-sky-300 transition-colors hover:bg-sky-500 hover:text-white"
                          title={strings.playNow}
                        >
                          <Play size={13} weight="fill" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddTrack(track)}
                          className={`cursor-pointer rounded-md p-1.5 transition-colors ${
                            isAdded
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-white/8 text-zinc-300 hover:bg-white/15 hover:text-white'
                          }`}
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
            {/* URL Importer */}
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
              <h3 className="text-xs font-bold text-white">{strings.importTitle}</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                {strings.importDesc}
              </p>
              <form onSubmit={handleImportSubmit} className="mt-2.5 flex gap-2">
                <input
                  type="url"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  placeholder={strings.importPlaceholder}
                  className="flex-1 rounded-lg border border-white/12 bg-black/35 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-sky-400/60 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isImporting}
                  className="shrink-0 cursor-pointer rounded-lg bg-sky-500 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-400 disabled:opacity-50"
                >
                  {isImporting ? strings.importing : strings.importBtn}
                </button>
              </form>
              {importFeedback && (
                <p
                  className={`mt-2 text-[11px] font-medium ${
                    importFeedback.type === 'ok' ? 'text-emerald-300' : 'text-rose-300'
                  }`}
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
                  className="rounded-xl border border-white/8 bg-white/[0.03] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: SERVICE_META[card.service].color }}
                      />
                      <span className="text-xs font-bold text-white">
                        {SERVICE_META[card.service].label}
                      </span>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        card.ok
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-zinc-500/20 text-zinc-300'
                      }`}
                    >
                      {card.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-400">{card.note}</p>

                  {card.service === 'youtube' && !connection.backendOnline && onSaveYouTubeApiKey && (
                    <div className="mt-2 border-t border-white/8 pt-2">
                      <div className="flex gap-1.5">
                        <input
                          type="password"
                          value={ytKeyDraft}
                          onChange={(e) => setYtKeyDraft(e.target.value)}
                          placeholder="YouTube Data API v3 Key (선택)"
                          className="flex-1 rounded-md border border-white/12 bg-black/35 px-2.5 py-1.5 text-[11px] text-white placeholder:text-zinc-500 focus:border-sky-400/60 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onSaveYouTubeApiKey(ytKeyDraft);
                            setYtKeySavedMsg(ytKeyDraft.trim() ? '저장됨' : '해제됨');
                            window.setTimeout(() => setYtKeySavedMsg(null), 1800);
                          }}
                          className="shrink-0 cursor-pointer rounded-md bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/20"
                        >
                          저장
                        </button>
                      </div>
                      {ytKeySavedMsg && (
                        <p className="mt-1 text-[10px] text-emerald-300">{ytKeySavedMsg}</p>
                      )}
                    </div>
                  )}

                  {card.service === 'apple' && connection.backendOnline && (
                    <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
                      <input
                        type="checkbox"
                        checked={settings.appleFullTrackBridge}
                        onChange={(e) =>
                          onUpdateSettings({ appleFullTrackBridge: e.target.checked })
                        }
                        className="accent-sky-500"
                      />
                      YouTube Music 전곡 브릿지 사용 (끄면 30초 공식 미리듣기)
                    </label>
                  )}

                  {card.service === 'spotify' && (
                    <div className="mt-2 border-t border-white/8 pt-2">
                      {connection.spotifyAccessToken ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleSpotifySync}
                            disabled={spotifyBusy}
                            className="cursor-pointer rounded-md bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
                          >
                            {spotifyBusy ? '...' : strings.syncSpotify}
                          </button>
                          <button
                            type="button"
                            onClick={onDisconnectSpotify}
                            className="cursor-pointer rounded-md bg-white/8 px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-white/15"
                          >
                            {strings.disconnectSpotify}
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setSpotifyExpanded((v) => !v)}
                            className="cursor-pointer text-[11px] font-semibold text-emerald-300 hover:underline"
                          >
                            {spotifyExpanded ? '계정 연동 닫기' : '내 Spotify 계정 연동 (선택 · PKCE)'}
                          </button>
                          {spotifyExpanded && (
                            <div className="mt-2 flex flex-col gap-2">
                              <input
                                type="text"
                                value={spotifyClientId}
                                onChange={(e) => setSpotifyClientId(e.target.value)}
                                placeholder={strings.spotifyClientId}
                                className="rounded-md border border-white/12 bg-black/35 px-2.5 py-1.5 text-[11px] text-white placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                              />
                              <p className="text-[10px] text-zinc-500 break-all">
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
                        <p className="mt-1.5 text-[10.5px] text-emerald-300">{spotifyMsg}</p>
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
              className={`flex flex-col items-center rounded-xl border border-dashed p-4 text-center transition-colors ${
                isDragOver
                  ? 'border-sky-400 bg-sky-500/10'
                  : 'border-white/15 bg-white/[0.02]'
              }`}
            >
              <CloudArrowUp size={24} className="mb-1.5 text-zinc-400" />
              <p className="text-xs font-bold text-white">{strings.localFilesTitle}</p>
              <p className="mt-0.5 text-[11px] text-zinc-400">{strings.localFilesDesc}</p>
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
                className="mt-2.5 cursor-pointer rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
              >
                {strings.localFilesBtn}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'queue' && (
          <div className="flex flex-col gap-2">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-zinc-400">
                {queue.length} {strings.tracks}
              </span>
              <button
                type="button"
                onClick={onClearImported}
                className="flex cursor-pointer items-center gap-1 rounded-md bg-white/8 px-2 py-1 text-[10.5px] font-semibold text-zinc-300 hover:bg-rose-500/20 hover:text-rose-200"
              >
                <Trash size={12} />
                {strings.clearQueue}
              </button>
            </div>

            {queue.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 py-10 text-center text-xs text-zinc-400">
                {strings.queueEmpty}
              </div>
            ) : (
              queue.map((track) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <div
                    key={track.id}
                    className={`flex items-center gap-2.5 rounded-xl border p-2 transition-colors ${
                      isCurrent
                        ? 'border-sky-400/40 bg-sky-500/12'
                        : 'border-white/8 bg-white/[0.03] hover:bg-white/[0.06]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, queue)}
                      className="h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded-md bg-zinc-900"
                    >
                      {track.artwork ? (
                        <img
                          src={track.artwork}
                          alt={track.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-500">
                          <MusicNotes size={15} />
                        </div>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, queue)}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <p className="truncate text-xs font-semibold text-white">{track.title}</p>
                      <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-400">
                        <span
                          className="rounded px-1 text-[8.5px] font-bold"
                          style={{
                            backgroundColor: SERVICE_META[track.service].badgeBg,
                            color: SERVICE_META[track.service].badgeText,
                          }}
                        >
                          {SERVICE_META[track.service].shortLabel}
                        </span>
                        <span className="truncate">{track.artist}</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveFromQueue(track.id)}
                      className="cursor-pointer rounded p-1 text-zinc-500 hover:bg-white/10 hover:text-rose-300"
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
