import React, { useEffect, useState } from 'react';
import { SpeakerHigh, SpeakerLow, SpeakerX } from '@phosphor-icons/react';

export interface VideoPlayerItem {
  id: string;
  name: string;
  url: string;
  duration?: number;
}

interface VideoPlayerViewProps {
  video: VideoPlayerItem | null;
  index: number;
  total: number;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  hudMode: 'scrub' | 'volume';
  hudVisible: boolean;
  volume: number;
  emptyText: string;
  onEnded: () => void;
  onTimeSync?: (current: number, duration: number, playing: boolean) => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const VideoPlayerView: React.FC<VideoPlayerViewProps> = ({
  video,
  index,
  total,
  videoRef,
  hudMode,
  hudVisible,
  volume,
  emptyText,
  onEnded,
  onTimeSync,
}) => {
  const [curTime, setCurTime] = useState(0);
  const [dur, setDur] = useState(video?.duration || 0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    setCurTime(0);
    setDur(video?.duration || 0);
    setPlaying(true);
  }, [video?.id, video?.duration]);

  if (!video) {
    return (
      <div className="flex h-full items-center justify-center bg-black px-4 text-center text-[11.5px] font-semibold text-zinc-400">
        {emptyText}
      </div>
    );
  }

  const pct = dur > 0 ? Math.min(100, Math.max(0, (curTime / dur) * 100)) : 0;
  const remaining = dur > 0 ? Math.max(0, dur - curTime) : 0;

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black select-none">
      <video
        ref={videoRef}
        src={video.url}
        autoPlay
        playsInline
        className="h-full w-full object-contain"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration) && v.duration > 0) setDur(v.duration);
          v.volume = volume;
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setCurTime(v.currentTime);
          const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : dur;
          if (d !== dur && d > 0) setDur(d);
          onTimeSync?.(v.currentTime, d, !v.paused);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={onEnded}
      />

      {/* Authentic iPod Classic Translucent Top Bar HUD */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-black/65 px-2.5 py-1 text-[10px] font-bold text-white transition-opacity duration-200 ${
          hudVisible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <span className="truncate">{video.name}</span>
        <span className="shrink-0 tabular-nums text-zinc-300">
          {index + 1} / {total}
        </span>
      </div>

      {/* Authentic iPod Classic Translucent Bottom Scrubber / Volume HUD */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 bg-black/70 px-2.5 py-2 text-white transition-opacity duration-200 ${
          hudVisible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {hudMode === 'volume' ? (
          <div className="flex items-center gap-1.5">
            {volume <= 0.001 ? (
              <SpeakerX size={12} weight="fill" className="shrink-0 text-rose-400" />
            ) : (
              <SpeakerLow size={12} weight="fill" className="shrink-0 text-zinc-200" />
            )}
            <div className="ipod-progress-track relative h-[9px] flex-1 overflow-hidden rounded-[2px]">
              <div
                className="ipod-progress-fill h-full transition-all duration-75"
                style={{ width: `${Math.round(volume * 100)}%` }}
              />
            </div>
            <SpeakerHigh size={12} weight="fill" className="shrink-0 text-zinc-200" />
            <span className="w-[28px] shrink-0 text-right text-[9.5px] font-bold tabular-nums text-zinc-100">
              {Math.round(volume * 100)}%
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className="flex shrink-0 items-center text-white" aria-hidden="true">
              {playing ? (
                <svg width="8" height="9" viewBox="0 0 8 9" fill="currentColor">
                  <polygon points="0,0 8,4.5 0,9" />
                </svg>
              ) : (
                <svg width="7" height="9" viewBox="0 0 7 9" fill="currentColor">
                  <rect x="0" y="0" width="2.4" height="9" />
                  <rect x="4.6" y="0" width="2.4" height="9" />
                </svg>
              )}
            </span>
            <span className="w-[30px] shrink-0 text-[9.5px] font-bold tabular-nums text-zinc-200">
              {formatTime(curTime)}
            </span>
            <div className="ipod-progress-track relative h-[9px] flex-1 overflow-hidden rounded-[2px]">
              <div
                className="ipod-progress-fill h-full transition-[width] duration-100"
                style={{ width: `${pct}%` }}
              />
              <div
                className="absolute top-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 rotate-45 border border-white bg-[#1d70e0]"
                style={{ left: `${pct}%` }}
              />
            </div>
            <span className="w-[36px] shrink-0 text-right text-[9.5px] font-bold tabular-nums text-zinc-200">
              -{formatTime(remaining)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
