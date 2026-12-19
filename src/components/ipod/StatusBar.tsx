import React from 'react';
import { Pause, Play } from '@phosphor-icons/react';
import type { StreamingService } from '../../types/music';
import { SERVICE_META } from '../../data/starterLibrary';

interface StatusBarProps {
  title: string;
  isPlaying: boolean;
  hasTrack: boolean;
  activeService?: StreamingService | null;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  title,
  isPlaying,
  hasTrack,
  activeService,
}) => {
  return (
    <div className="ipod-statusbar lcd-font flex h-[24px] shrink-0 items-center justify-between px-2 text-[11px] font-bold text-zinc-900 select-none">
      {/* Left: Screen Title */}
      <div className="flex min-w-0 items-center">
        <span className="truncate leading-none">{title}</span>
      </div>

      {/* Right: Mini service pill + play/pause + battery */}
      <div className="flex shrink-0 items-center gap-1.5">
        {activeService && (
          <span
            className="rounded px-1 py-[1px] text-[8.5px] font-extrabold tracking-tight text-white"
            style={{ backgroundColor: SERVICE_META[activeService].color }}
          >
            {SERVICE_META[activeService].shortLabel}
          </span>
        )}
        {hasTrack && (
          <span className="flex items-center text-sky-700">
            {isPlaying ? <Play size={10} weight="fill" /> : <Pause size={10} weight="fill" />}
          </span>
        )}
        {/* Glossy Classic Battery Gauge */}
        <div className="relative flex h-[10px] w-[20px] items-center rounded-[2px] border border-zinc-600 bg-zinc-200 p-[1px]">
          <div
            className="h-full w-[82%] rounded-[1px]"
            style={{
              background: 'linear-gradient(180deg, #9cf07c 0%, #3fb932 50%, #2b8f20 100%)',
            }}
          />
          <div className="absolute -right-[3px] top-1/2 h-[4px] w-[2px] -translate-y-1/2 rounded-r-[1px] bg-zinc-600" />
        </div>
      </div>
    </div>
  );
};
