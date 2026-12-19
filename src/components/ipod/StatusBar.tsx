import React from 'react';
import { Lightning, Pause, Play } from '@phosphor-icons/react';
import type { StreamingService } from '../../types/music';
import { SERVICE_META } from '../../data/starterLibrary';

interface StatusBarProps {
  title: string;
  isPlaying: boolean;
  hasTrack: boolean;
  activeService?: StreamingService | null;
  batteryLevel?: number;
  batteryCharging?: boolean;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  title,
  isPlaying,
  hasTrack,
  activeService,
  batteryLevel = 0.85,
  batteryCharging = false,
}) => {
  const pct = Math.max(0, Math.min(100, Math.round(batteryLevel * 100)));
  const fillWidth = Math.max(8, pct);
  const isLow = pct <= 20 && !batteryCharging;

  return (
    <div className="ipod-statusbar lcd-font flex h-[24px] shrink-0 items-center justify-between px-2 text-[11px] font-bold text-zinc-900 select-none">
      {/* Left: Screen Title */}
      <div className="flex min-w-0 items-center">
        <span className="truncate leading-none">{title}</span>
      </div>

      {/* Right: Mini service pill + play/pause + real battery gauge */}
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
        {/* Glossy Classic Battery Gauge synced to device battery */}
        <div
          className="relative flex h-[11px] w-[22px] items-center rounded-[2px] border border-zinc-600 bg-zinc-200 p-[1px]"
          title={`${pct}%${batteryCharging ? ' (충전 중)' : ''}`}
          aria-label={`Battery ${pct}%${batteryCharging ? ' charging' : ''}`}
        >
          <div
            className="h-full rounded-[1px] transition-[width] duration-300"
            style={{
              width: `${fillWidth}%`,
              background: isLow
                ? 'linear-gradient(180deg, #fca5a5 0%, #ef4444 50%, #b91c1c 100%)'
                : 'linear-gradient(180deg, #9cf07c 0%, #3fb932 50%, #2b8f20 100%)',
            }}
          />
          {batteryCharging && (
            <Lightning
              size={9}
              weight="fill"
              className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-zinc-900 drop-shadow-[0_0_1px_rgba(255,255,255,0.9)]"
            />
          )}
          <div className="absolute -right-[3px] top-1/2 h-[4px] w-[2px] -translate-y-1/2 rounded-r-[1px] bg-zinc-600" />
        </div>
      </div>
    </div>
  );
};
