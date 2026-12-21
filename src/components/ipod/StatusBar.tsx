import React from 'react';
import { Lightning } from '@phosphor-icons/react';

interface StatusBarProps {
  title: string;
  isPlaying: boolean;
  hasTrack: boolean;
  activeBadgeText?: string | null;
  activeBadgeColor?: string | null;
  batteryLevel?: number;
  batteryCharging?: boolean;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  title,
  isPlaying,
  hasTrack,
  activeBadgeText,
  activeBadgeColor,
  batteryLevel = 0.85,
  batteryCharging = false,
}) => {
  const pct = Math.max(0, Math.min(100, Math.round(batteryLevel * 100)));
  const fillWidth = Math.max(8, pct);
  const isLow = pct <= 20 && !batteryCharging;

  return (
    <div className="ipod-statusbar lcd-font flex h-[22px] shrink-0 items-center justify-between px-2 text-[11.5px] font-bold text-[#111111] select-none">
      {/* Left: Screen Title */}
      <div className="flex min-w-0 items-center overflow-hidden">
        <span key={title} className="ipod-title-fade truncate leading-none">
          {title}
        </span>
      </div>

      {/* Right: Mini app pill + authentic Apple geometric play/pause + classic battery gauge */}
      <div className="flex shrink-0 items-center gap-1.5">
        {activeBadgeText && (
          <span
            className="rounded-[2px] px-1 py-[1px] text-[8px] font-extrabold tracking-tight text-white"
            style={{ backgroundColor: activeBadgeColor || '#0f766e', textShadow: 'none' }}
          >
            {activeBadgeText}
          </span>
        )}
        {hasTrack && (
          <span className="flex items-center text-[#1d6fe0]" aria-hidden="true">
            {isPlaying ? (
              <svg width="8" height="9" viewBox="0 0 8 9" fill="currentColor">
                <polygon points="0,0 8,4.5 0,9" />
              </svg>
            ) : (
              <svg width="7" height="9" viewBox="0 0 7 9" fill="currentColor">
                <rect x="0" y="0" width="2.5" height="9" />
                <rect x="4.5" y="0" width="2.5" height="9" />
              </svg>
            )}
          </span>
        )}
        {/* Glossy Classic iPod Battery Gauge synced to device battery */}
        <div
          className="relative flex h-[11px] w-[22px] items-center rounded-[2px] border border-[#5f6670] bg-[#e2e5ea] p-[1px]"
          title={`${pct}%${batteryCharging ? ' (충전 중)' : ''}`}
          aria-label={`Battery ${pct}%${batteryCharging ? ' charging' : ''}`}
        >
          <div
            className="h-full rounded-[1px] transition-[width] duration-300"
            style={{
              width: `${fillWidth}%`,
              background: isLow
                ? 'linear-gradient(180deg, #fca5a5 0%, #ef4444 50%, #b91c1c 100%)'
                : 'linear-gradient(180deg, #b8f59a 0%, #43c234 48%, #2c9620 52%, #39b32b 100%)',
            }}
          />
          {batteryCharging && (
            <Lightning
              size={9}
              weight="fill"
              className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-zinc-900 drop-shadow-[0_0_1px_rgba(255,255,255,0.9)]"
            />
          )}
          <div className="absolute -right-[3px] top-1/2 h-[4px] w-[2px] -translate-y-1/2 rounded-r-[1px] bg-[#5f6670]" />
        </div>
      </div>
    </div>
  );
};
