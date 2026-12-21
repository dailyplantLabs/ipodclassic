import React, { useEffect, useState } from 'react';
import { MusicNotes, SpeakerHigh, SpeakerLow, SpeakerX, Star } from '@phosphor-icons/react';
import type { EQPreset, PlaybackState } from '../../types/music';
import { SERVICE_META } from '../../data/starterLibrary';
import { EQ_LABELS, type I18nStrings } from '../../i18n/strings';

export type NowPlayingOverlayMode = 'progress' | 'scrub' | 'rating' | 'info';

interface NowPlayingViewProps {
  playback: PlaybackState;
  mode: NowPlayingOverlayMode;
  showVolumeBar: boolean;
  volume: number;
  eqPreset: EQPreset;
  lang: 'ko' | 'en';
  strings: I18nStrings;
  rating: number;
  seekIndicator?: 'ff' | 'rw' | null;
  customBadgeColor?: string;
  externalMode?: boolean;
  waitingTitle?: string;
  waitingSubtitle?: string;
  onSeek: (seconds: number) => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const NowPlayingView: React.FC<NowPlayingViewProps> = ({
  playback,
  mode,
  showVolumeBar,
  volume,
  eqPreset,
  lang,
  strings,
  rating,
  seekIndicator,
  customBadgeColor,
  externalMode = false,
  waitingTitle,
  waitingSubtitle,
  onSeek,
}) => {
  const [artFailed, setArtFailed] = useState(false);
  const { currentTrack, queue, queueIndex, currentTime, duration, isBuffering, isBridging, bridgeLabel, error } =
    playback;

  useEffect(() => {
    setArtFailed(false);
  }, [currentTrack?.id, currentTrack?.artwork]);

  if (!currentTrack) {
    return (
      <div className="flex h-full w-full flex-col justify-between bg-white px-3 pt-2.5 pb-2 text-zinc-900 select-none">
        <div className="my-auto flex flex-col items-center justify-center gap-2 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-400">
            <MusicNotes size={28} weight="duotone" />
          </div>
          <p className="text-[12px] font-bold text-zinc-800">
            {waitingTitle || strings.queueEmpty}
          </p>
          {waitingSubtitle && (
            <p className="text-[10px] font-medium text-zinc-500">{waitingSubtitle}</p>
          )}
        </div>
        {showVolumeBar && (
          <div className="flex shrink-0 items-center gap-1.5 pt-1">
            {volume <= 0.001 ? (
              <SpeakerX size={12} weight="fill" className="shrink-0 text-rose-600" />
            ) : (
              <SpeakerLow size={12} weight="fill" className="shrink-0 text-zinc-600" />
            )}
            <div className="relative h-[10px] flex-1 overflow-hidden rounded-[2px] border border-zinc-400 bg-zinc-200 shadow-inner">
              <div
                className="h-full transition-all duration-75"
                style={{
                  width: `${Math.round(volume * 100)}%`,
                  background: 'linear-gradient(180deg, #74c1ff 0%, #2a85f0 48%, #1a67d4 100%)',
                }}
              />
            </div>
            <SpeakerHigh size={12} weight="fill" className="shrink-0 text-zinc-600" />
            <span className="w-[28px] shrink-0 text-right text-[9.5px] font-bold tabular-nums text-zinc-700">
              {Math.round(volume * 100)}%
            </span>
          </div>
        )}
      </div>
    );
  }

  const isRadio =
    currentTrack.service === 'radio' ||
    (externalMode && duration <= 0) ||
    (currentTrack.service === 'youtube' && (currentTrack.duration <= 0 || duration <= 0 || duration > 43200));
  const pct = !isRadio && duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const remaining = !isRadio && duration > 0 ? Math.max(0, duration - currentTime) : 0;
  const isLongTitle = currentTrack.title.length > 20;

  return (
    <div className="flex h-full w-full flex-col justify-between overflow-hidden bg-gradient-to-b from-white via-[#fafbfc] to-[#e9edf2] px-3 pt-2.5 pb-2 text-zinc-900 select-none">
      {/* Top Track Index */}
      <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-zinc-500">
        <span className="shrink-0 tabular-nums">
          {externalMode
            ? strings.externalModeBadge
            : queue.length > 0
              ? `${Math.max(1, queueIndex + 1)} / ${queue.length}`
              : '1 / 1'}
        </span>
        <span
          className="max-w-[68%] truncate rounded px-1.5 py-[1px] text-[8.5px] font-extrabold text-white"
          style={{ backgroundColor: customBadgeColor || SERVICE_META[currentTrack.service].color }}
        >
          {bridgeLabel || SERVICE_META[currentTrack.service].label}
        </span>
      </div>

      {/* Main Content: Tilted Album Art + Metadata */}
      {mode === 'info' ? (
        <div className="my-auto rounded-[6px] border border-zinc-200 bg-white/90 p-2.5 text-[10.5px] shadow-xs">
          <div className="mb-1 text-[11px] font-extrabold text-zinc-900">{strings.trackInfo}</div>
          <div className="grid grid-cols-[62px_1fr] gap-y-1">
            <span className="text-zinc-500">{strings.source}</span>
            <span className="truncate font-semibold">
              {externalMode ? bridgeLabel || currentTrack.artist : SERVICE_META[currentTrack.service].label}
            </span>
            <span className="text-zinc-500">{strings.engine}</span>
            <span className="truncate font-semibold">
              {externalMode
                ? lang === 'ko'
                  ? '외부 앱 리모컨'
                  : 'External Remote'
                : playback.usingFallbackAudio
                  ? 'YT Audio Proxy'
                  : playback.activeEngine === 'youtube-iframe'
                    ? 'YouTube IFrame'
                    : 'Web Audio HTML5'}
            </span>
            {!externalMode && (
              <>
                <span className="text-zinc-500">{strings.eq}</span>
                <span className="truncate font-semibold">{EQ_LABELS[eqPreset][lang]}</span>
              </>
            )}
            <span className="text-zinc-500">{strings.duration}</span>
            <span className="font-semibold">{isRadio ? strings.live : formatTime(duration)}</span>
          </div>
          {externalMode && (
            <p className="mt-1.5 truncate text-[9px] font-medium text-zinc-500">
              {strings.openExternalHint}
            </p>
          )}
        </div>
      ) : (
        <div className="my-auto flex items-center gap-3">
          {/* 3D Tilted Album Art */}
          <div className="shrink-0" style={{ perspective: '420px' }}>
            <div
              className="relative h-[106px] w-[106px] overflow-hidden rounded-[3px] border border-zinc-300 bg-zinc-900 shadow-lg"
              style={{ transform: 'rotateY(14deg)' }}
            >
              {currentTrack.artwork && !artFailed ? (
                <img
                  src={currentTrack.artwork}
                  alt={currentTrack.title}
                  className="h-full w-full object-cover"
                  onError={() => setArtFailed(true)}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[10px] font-semibold text-zinc-400">
                  No Art
                </div>
              )}
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(125deg, rgba(255,255,255,0.28) 0%, transparent 45%)',
                }}
              />
            </div>
          </div>

          {/* Metadata Column */}
          <div className="min-w-0 flex-1 overflow-hidden">
            <div className="overflow-hidden">
              <p
                className={`text-[13px] font-extrabold leading-tight text-zinc-950 ${
                  isLongTitle ? 'ipod-marquee' : 'truncate'
                }`}
              >
                {currentTrack.title}
              </p>
            </div>
            <p className="mt-1 truncate text-[11px] font-semibold text-zinc-600">
              {currentTrack.artist}
            </p>
            <p className="mt-0.5 truncate text-[10.5px] font-medium text-zinc-500">
              {currentTrack.album}
            </p>

            {/* Status / Error / Rating micro-indicator */}
            {error ? (
              <p className="mt-1.5 line-clamp-2 rounded bg-rose-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-rose-600">
                {error}
              </p>
            ) : isBridging ? (
              <p className="mt-1.5 text-[9.5px] font-semibold text-sky-700">{strings.bridging}</p>
            ) : isBuffering ? (
              <p className="mt-1.5 text-[9.5px] font-semibold text-zinc-500">{strings.buffering}</p>
            ) : rating > 0 ? (
              <div className="mt-1.5 flex items-center gap-0.5 text-amber-500">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} size={10} weight={n <= rating ? 'fill' : 'regular'} />
                ))}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Bottom Interactive Bar: Volume / Rating / Progress / Scrub */}
      <div className="shrink-0 pt-1">
        {showVolumeBar ? (
          <div className="flex items-center gap-1.5">
            {volume <= 0.001 ? (
              <SpeakerX size={12} weight="fill" className="shrink-0 text-rose-600" />
            ) : (
              <SpeakerLow size={12} weight="fill" className="shrink-0 text-zinc-600" />
            )}
            <div className="relative h-[10px] flex-1 overflow-hidden rounded-[2px] border border-zinc-400 bg-zinc-200 shadow-inner">
              <div
                className="h-full transition-all duration-75"
                style={{
                  width: `${Math.round(volume * 100)}%`,
                  background: 'linear-gradient(180deg, #74c1ff 0%, #2a85f0 48%, #1a67d4 100%)',
                }}
              />
            </div>
            <SpeakerHigh size={12} weight="fill" className="shrink-0 text-zinc-600" />
            <span className="w-[28px] shrink-0 text-right text-[9.5px] font-bold tabular-nums text-zinc-700">
              {Math.round(volume * 100)}%
            </span>
          </div>
        ) : mode === 'rating' ? (
          <div className="flex flex-col items-center gap-1">
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star
                  key={n}
                  size={15}
                  weight={n <= rating ? 'fill' : 'regular'}
                  className={n <= rating ? 'text-amber-500' : 'text-zinc-400'}
                />
              ))}
            </div>
            <span className="text-[9px] font-medium text-zinc-500">{strings.ratingHint}</span>
          </div>
        ) : (
          <div>
            {/* Progress / Scrub Bar */}
            <div
              onClick={(e) => {
                if (isRadio || duration <= 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                onSeek(ratio * duration);
              }}
              className={`relative h-[10px] w-full overflow-hidden rounded-[2px] border border-zinc-400 bg-gradient-to-b from-zinc-300 to-zinc-100 shadow-inner ${
                !isRadio && duration > 0 ? 'cursor-pointer' : ''
              }`}
            >
              {isRadio ? (
                <div
                  className="h-full w-full opacity-90"
                  style={{
                    background:
                      'repeating-linear-gradient(120deg, #0ea5e9, #0ea5e9 8px, #38bdf8 8px, #38bdf8 16px)',
                  }}
                />
              ) : (
                <>
                  <div
                    className="h-full transition-[width] duration-150"
                    style={{
                      width: `${pct}%`,
                      background: 'linear-gradient(180deg, #74c1ff 0%, #2a85f0 48%, #1a67d4 100%)',
                    }}
                  />
                  {mode === 'scrub' && (
                    <div
                      className="absolute top-1/2 h-[10px] w-[10px] -translate-x-1/2 -translate-y-1/2 rotate-45 border border-white bg-sky-600 shadow"
                      style={{ left: `${pct}%` }}
                    />
                  )}
                </>
              )}
            </div>

            <div className="mt-1 flex items-center justify-between gap-1 text-[10px] font-bold text-zinc-700">
              <span className="shrink-0 tabular-nums">{isRadio ? strings.live : formatTime(currentTime)}</span>
              <span className="min-w-0 truncate px-1 text-center text-[9px] font-bold text-sky-700">
                {seekIndicator === 'ff'
                  ? '>>'
                  : seekIndicator === 'rw'
                    ? '<<'
                    : mode === 'scrub'
                      ? strings.scrubHint
                      : mode === 'info'
                        ? strings.detailHint
                        : ''}
              </span>
              <span className="shrink-0 tabular-nums">{isRadio ? '24/7' : `-${formatTime(remaining)}`}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
