import React from 'react';
import { ClickWheel } from './ClickWheel';
import { StatusBar } from './StatusBar';
import type { BrightnessLevel, HapticLevel, IPodTheme, StreamingService } from '../../types/music';
import { SERVICE_META } from '../../data/starterLibrary';

interface IPodHardwareProps {
  theme: IPodTheme;
  clickerEnabled: boolean;
  hapticLevel: HapticLevel;
  brightness?: BrightnessLevel;
  batteryLevel?: number;
  batteryCharging?: boolean;
  statusTitle: string;
  isPlaying: boolean;
  hasTrack: boolean;
  activeService?: StreamingService | null;
  isSleeping?: boolean;
  isBacklightDimmed?: boolean;
  showMobileHubButton?: boolean;
  hubButtonLabel?: string;
  lcdToast?: string | null;
  onScroll: (dir: 1 | -1) => void;
  onMenu: () => void;
  onMenuLongPress?: () => void;
  onSelect: () => void;
  onSelectLongPress?: () => void;
  onPlayPause: () => void;
  onPlayPauseLongPress?: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekHold?: (dir: 1 | -1) => void;
  onAnyInteraction?: () => boolean;
  onOpenMobileHub?: () => void;
  children: React.ReactNode;
}

export const IPodHardware: React.FC<IPodHardwareProps> = ({
  theme,
  clickerEnabled,
  hapticLevel,
  brightness = 100,
  batteryLevel = 0.85,
  batteryCharging = false,
  statusTitle,
  isPlaying,
  hasTrack,
  activeService,
  isSleeping = false,
  isBacklightDimmed = false,
  showMobileHubButton = false,
  hubButtonLabel = 'Service Hub',
  lcdToast = null,
  onScroll,
  onMenu,
  onMenuLongPress,
  onSelect,
  onSelectLongPress,
  onPlayPause,
  onPlayPauseLongPress,
  onNext,
  onPrev,
  onSeekHold,
  onAnyInteraction,
  onOpenMobileHub,
  children,
}) => {
  const isDarkBody = theme === 'black' || theme === 'u2';

  return (
    <div className="relative flex h-[100dvh] w-full flex-col items-center md:h-auto md:w-auto">
      {/* Main iPod Classic Chassis — Clean solid matte finish (no HOLD, no engraving, no gradients) */}
      <div
        className={`ipod-chassis-${theme} relative flex h-[100dvh] w-full flex-col rounded-none px-4 pt-[max(26px,env(safe-area-inset-top))] pb-[max(16px,env(safe-area-inset-bottom))] md:h-[600px] md:w-[364px] md:rounded-[36px] md:px-[18px] md:pt-[20px] md:pb-[20px] md:transition-colors md:duration-200`}
      >
        {/* Recessed Black LCD Bezel (4:3, crisp & centered) */}
        <div className="relative mx-auto flex aspect-[4/3] max-h-[44dvh] w-full max-w-[420px] shrink-0 flex-col overflow-hidden rounded-[14px] border-[4px] border-zinc-950 bg-black p-[4px] md:aspect-auto md:h-[268px] md:max-h-none md:max-w-none md:rounded-[12px] md:border-[3px]">
          {/* Crisp 4:3 LCD Screen — Wheel-only operation (non-touchable), with Backlight Dim, Brightness & Sleep */}
          <div
            className="lcd-font pointer-events-none relative flex h-full w-full flex-col overflow-hidden rounded-[7px] bg-white select-none transition-[filter] duration-500 md:rounded-[6px]"
            style={{
              filter:
                isBacklightDimmed && !isSleeping
                  ? 'brightness(0.36) saturate(0.28) contrast(0.92)'
                  : `brightness(${brightness / 100})`,
            }}
          >
            <StatusBar
              title={statusTitle}
              isPlaying={isPlaying}
              hasTrack={hasTrack}
              activeService={activeService}
              batteryLevel={batteryLevel}
              batteryCharging={batteryCharging}
            />
            <div className="relative min-h-0 flex-1 overflow-clip">{children}</div>

            {/* Transient LCD confirmation toast (always anchored inside LCD bounds) */}
            {lcdToast && (
              <div className="pointer-events-none absolute inset-x-3 bottom-3 z-25 flex justify-center">
                <div className="rounded-md border border-white/20 bg-black/85 px-3 py-1.5 text-center text-[10.5px] font-bold text-white shadow-lg">
                  {lcdToast}
                </div>
              </div>
            )}

            {/* Unlit transreflective backlight-off tint overlay */}
            <div
              className={`pointer-events-none absolute inset-0 z-20 bg-slate-950/35 transition-opacity duration-500 ${
                isBacklightDimmed && !isSleeping ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {/* Sleep Mode unlit LCD overlay */}
            <div
              className={`pointer-events-none absolute inset-0 z-30 bg-[#0c0e12] transition-opacity duration-500 ${
                isSleeping ? 'opacity-[0.96]' : 'opacity-0'
              }`}
            />
          </div>
        </div>

        {/* Click Wheel Area */}
        <ClickWheel
          theme={theme}
          clickerEnabled={clickerEnabled}
          hapticLevel={hapticLevel}
          onScroll={onScroll}
          onMenu={onMenu}
          onMenuLongPress={onMenuLongPress}
          onSelect={onSelect}
          onSelectLongPress={onSelectLongPress}
          onPlayPause={onPlayPause}
          onPlayPauseLongPress={onPlayPauseLongPress}
          onNext={onNext}
          onPrev={onPrev}
          onSeekHold={onSeekHold}
          onAnyInteraction={onAnyInteraction}
        />

        {/* Optional Mobile Quick Hub Pill (OFF by default — controlled in Settings) */}
        {showMobileHubButton && onOpenMobileHub && (
          <div className="flex justify-center pt-1 pb-1 md:hidden">
            <button
              type="button"
              onClick={onOpenMobileHub}
              className={`flex cursor-pointer items-center gap-2 rounded-full border px-4 py-1.5 text-[10.5px] font-bold tracking-[0.04em] transition-transform active:scale-95 ${
                isDarkBody
                  ? 'border-white/15 bg-black/40 text-zinc-200'
                  : 'border-zinc-500/30 bg-white/45 text-zinc-800'
              }`}
              aria-label="Open Streaming Service Hub"
            >
              <span className="flex items-center gap-1">
                {(['youtube', 'spotify', 'soundcloud', 'apple'] as const).map((svc) => (
                  <span
                    key={svc}
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: SERVICE_META[svc].color }}
                  />
                ))}
              </span>
              <span>{hubButtonLabel}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
