import React, { useEffect, useRef } from 'react';
import type { HapticLevel, IPodTheme } from '../../types/music';
import { playButtonTick, playWheelClick } from '../../audio/clickerSound';
import { triggerHaptic } from '../../audio/haptics';

interface ClickWheelProps {
  theme: IPodTheme;
  clickerEnabled: boolean;
  hapticLevel: HapticLevel;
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
  onAnyInteraction?: () => boolean; // returns true if the press only woke the device
}

const WHEEL_STYLE: Record<
  IPodTheme,
  { ring: string; label: string; center: string; border: string }
> = {
  silver: {
    ring: '#f3f4f6',
    label: '#848994',
    center: '#d4d7dc',
    border: 'rgba(120, 126, 138, 0.32)',
  },
  black: {
    ring: '#1b1d21',
    label: '#b5bac4',
    center: '#24262b',
    border: 'rgba(255, 255, 255, 0.14)',
  },
  u2: {
    ring: '#c81424',
    label: '#fff5f5',
    center: '#151619',
    border: 'rgba(0, 0, 0, 0.32)',
  },
  white: {
    ring: '#dfe2e7',
    label: '#767b85',
    center: '#f4f5f7',
    border: 'rgba(120, 126, 138, 0.28)',
  },
};

const STEP_ANGLE_DEG = 22;

export const ClickWheel: React.FC<ClickWheelProps> = ({
  theme,
  clickerEnabled,
  hapticLevel,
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
}) => {
  const wheelRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const pointerCapturedRef = useRef(false);
  const lastAngleRef = useRef(0);
  const accumulatedRef = useRef(0);
  const totalMovedRef = useRef(0);
  const wheelScrollAccumRef = useRef(0);
  const wheelLastStepTimeRef = useRef(0);
  const callbacksRef = useRef({
    onScroll,
    onAnyInteraction,
    clickerEnabled,
    hapticLevel,
  });
  callbacksRef.current = { onScroll, onAnyInteraction, clickerEnabled, hapticLevel };

  const longPressTimerRef = useRef<number | null>(null);
  const seekIntervalRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const wokeOnPressRef = useRef(false);
  const startedOnButtonRef = useRef(false);

  const style = WHEEL_STYLE[theme];

  const clearHoldTimers = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (seekIntervalRef.current !== null) {
      window.clearInterval(seekIntervalRef.current);
      seekIntervalRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearHoldTimers();
  }, []);

  const startButtonHold = (kind: 'menu' | 'play' | 'select' | 'next' | 'prev') => {
    clearHoldTimers();
    startedOnButtonRef.current = true;
    longPressFiredRef.current = false;
    wokeOnPressRef.current = Boolean(onAnyInteraction?.());
    if (wokeOnPressRef.current) return;

    if (kind === 'menu' && onMenuLongPress) {
      longPressTimerRef.current = window.setTimeout(() => {
        if (totalMovedRef.current > 10) return;
        longPressFiredRef.current = true;
        playButtonTick(clickerEnabled);
        triggerHaptic(hapticLevel, 'confirm');
        onMenuLongPress();
      }, 650);
    } else if (kind === 'play' && onPlayPauseLongPress) {
      longPressTimerRef.current = window.setTimeout(() => {
        if (totalMovedRef.current > 10) return;
        longPressFiredRef.current = true;
        playButtonTick(clickerEnabled);
        triggerHaptic(hapticLevel, 'confirm');
        onPlayPauseLongPress();
      }, 1400);
    } else if (kind === 'select' && onSelectLongPress) {
      longPressTimerRef.current = window.setTimeout(() => {
        longPressFiredRef.current = true;
        playButtonTick(clickerEnabled);
        triggerHaptic(hapticLevel, 'confirm');
        onSelectLongPress();
      }, 650);
    } else if ((kind === 'next' || kind === 'prev') && onSeekHold) {
      const dir: 1 | -1 = kind === 'next' ? 1 : -1;
      longPressTimerRef.current = window.setTimeout(() => {
        if (totalMovedRef.current > 10) return;
        longPressFiredRef.current = true;
        onSeekHold(dir);
        seekIntervalRef.current = window.setInterval(() => {
          onSeekHold(dir);
        }, 180);
      }, 420);
    }
  };

  const getAngle = (clientX: number, clientY: number): number => {
    const el = wheelRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.dataset.centerButton === 'true') return;
    if (onAnyInteraction && target === wheelRef.current) {
      onAnyInteraction();
    }
    draggingRef.current = true;
    pointerCapturedRef.current = false;
    totalMovedRef.current = 0;
    accumulatedRef.current = 0;
    lastAngleRef.current = getAngle(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const angle = getAngle(e.clientX, e.clientY);
    let delta = angle - lastAngleRef.current;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    lastAngleRef.current = angle;
    accumulatedRef.current += delta;
    totalMovedRef.current += Math.abs(delta);

    if (totalMovedRef.current > (startedOnButtonRef.current ? 24 : 10)) {
      clearHoldTimers();
      if (!pointerCapturedRef.current && wheelRef.current) {
        try {
          wheelRef.current.setPointerCapture(e.pointerId);
          pointerCapturedRef.current = true;
        } catch {
          // ignore
        }
      }
    }

    while (accumulatedRef.current >= STEP_ANGLE_DEG) {
      accumulatedRef.current -= STEP_ANGLE_DEG;
      onAnyInteraction?.();
      playWheelClick(clickerEnabled);
      triggerHaptic(hapticLevel, 'tick');
      onScroll(1);
    }
    while (accumulatedRef.current <= -STEP_ANGLE_DEG) {
      accumulatedRef.current += STEP_ANGLE_DEG;
      onAnyInteraction?.();
      playWheelClick(clickerEnabled);
      triggerHaptic(hapticLevel, 'tick');
      onScroll(-1);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    clearHoldTimers();
    if (pointerCapturedRef.current && wheelRef.current) {
      try {
        wheelRef.current.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    pointerCapturedRef.current = false;
    draggingRef.current = false;
    startedOnButtonRef.current = false;
  };

  // Native non-passive wheel listener to avoid Chrome passive listener console error
  // and keep mouse wheel notches to 1 crisp step per detent
  useEffect(() => {
    const el = wheelRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = performance.now();
      wheelScrollAccumRef.current += e.deltaY;
      const threshold = 55;
      if (Math.abs(wheelScrollAccumRef.current) >= threshold) {
        if (now - wheelLastStepTimeRef.current < 55) {
          wheelScrollAccumRef.current = 0;
          return;
        }
        wheelLastStepTimeRef.current = now;
        const dir: 1 | -1 = wheelScrollAccumRef.current > 0 ? 1 : -1;
        wheelScrollAccumRef.current = 0;
        const cb = callbacksRef.current;
        cb.onAnyInteraction?.();
        playWheelClick(cb.clickerEnabled);
        cb.onScroll(dir);
      }
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, []);

  const guardAction = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    clearHoldTimers();
    if (wokeOnPressRef.current) {
      wokeOnPressRef.current = false;
      return;
    }
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    if (totalMovedRef.current > (startedOnButtonRef.current ? 24 : 12)) {
      totalMovedRef.current = 0;
      startedOnButtonRef.current = false;
      return;
    }
    startedOnButtonRef.current = false;
    playButtonTick(clickerEnabled);
    triggerHaptic(hapticLevel, 'tap');
    fn();
  };

  return (
    <div className="flex flex-1 items-center justify-center py-2 select-none">
      <div
        ref={wheelRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative flex h-[min(284px,74vw)] w-[min(284px,74vw)] touch-none items-center justify-center rounded-full md:h-[236px] md:w-[236px]"
        style={{
          background: style.ring,
          border: `1px solid ${style.border}`,
        }}
        role="group"
        aria-label="iPod Click Wheel"
      >
        {/* Top: MENU */}
        <button
          type="button"
          onPointerDown={() => startButtonHold('menu')}
          onPointerUp={clearHoldTimers}
          onPointerLeave={clearHoldTimers}
          onPointerCancel={clearHoldTimers}
          onClick={guardAction(onMenu)}
          className="absolute top-[5%] left-1/2 flex h-[22%] w-[44%] -translate-x-1/2 cursor-pointer items-center justify-center rounded-full text-[13px] font-semibold tracking-[0.12em] transition-transform active:scale-95 md:text-[12px]"
          style={{ color: style.label }}
          aria-label="Menu"
        >
          MENU
        </button>

        {/* Right: Next / Fast-Forward (authentic Apple ▶▶| glyph) */}
        <button
          type="button"
          onPointerDown={() => startButtonHold('next')}
          onPointerUp={clearHoldTimers}
          onPointerLeave={clearHoldTimers}
          onPointerCancel={clearHoldTimers}
          onClick={guardAction(onNext)}
          className="absolute top-1/2 right-[5%] flex h-[40%] w-[22%] -translate-y-1/2 cursor-pointer items-center justify-center rounded-full transition-transform active:scale-95"
          style={{ color: style.label }}
          aria-label="Next Track"
        >
          <svg width="20" height="11" viewBox="0 0 22 11" fill="currentColor" aria-hidden="true">
            <polygon points="0,0.5 9,5.5 0,10.5" />
            <polygon points="9.5,0.5 18.5,5.5 9.5,10.5" />
            <rect x="19" y="0.5" width="2.4" height="10" />
          </svg>
        </button>

        {/* Left: Prev / Rewind (authentic Apple |◀◀ glyph) */}
        <button
          type="button"
          onPointerDown={() => startButtonHold('prev')}
          onPointerUp={clearHoldTimers}
          onPointerLeave={clearHoldTimers}
          onPointerCancel={clearHoldTimers}
          onClick={guardAction(onPrev)}
          className="absolute top-1/2 left-[5%] flex h-[40%] w-[22%] -translate-y-1/2 cursor-pointer items-center justify-center rounded-full transition-transform active:scale-95"
          style={{ color: style.label }}
          aria-label="Previous Track"
        >
          <svg width="20" height="11" viewBox="0 0 22 11" fill="currentColor" aria-hidden="true">
            <rect x="0.6" y="0.5" width="2.4" height="10" />
            <polygon points="12.5,0.5 3.5,5.5 12.5,10.5" />
            <polygon points="22,0.5 13,5.5 22,10.5" />
          </svg>
        </button>

        {/* Bottom: Play / Pause (authentic Apple ▶ ❚❚ glyph) */}
        <button
          type="button"
          onPointerDown={() => startButtonHold('play')}
          onPointerUp={clearHoldTimers}
          onPointerLeave={clearHoldTimers}
          onPointerCancel={clearHoldTimers}
          onClick={guardAction(onPlayPause)}
          className="absolute bottom-[5%] left-1/2 flex h-[22%] w-[44%] -translate-x-1/2 cursor-pointer items-center justify-center rounded-full transition-transform active:scale-95"
          style={{ color: style.label }}
          aria-label="Play or Pause"
        >
          <svg width="22" height="11" viewBox="0 0 22 11" fill="currentColor" aria-hidden="true">
            <polygon points="0,0.5 9.5,5.5 0,10.5" />
            <rect x="13" y="0.8" width="2.8" height="9.4" />
            <rect x="18" y="0.8" width="2.8" height="9.4" />
          </svg>
        </button>

        {/* Center Select Button (authentic 35% ratio flat matte) */}
        <button
          type="button"
          data-center-button="true"
          onPointerDown={(e) => {
            e.stopPropagation();
            startButtonHold('select');
          }}
          onPointerUp={clearHoldTimers}
          onPointerLeave={clearHoldTimers}
          onPointerCancel={clearHoldTimers}
          onClick={(e) => {
            e.stopPropagation();
            clearHoldTimers();
            if (wokeOnPressRef.current) {
              wokeOnPressRef.current = false;
              return;
            }
            if (longPressFiredRef.current) {
              longPressFiredRef.current = false;
              return;
            }
            playButtonTick(clickerEnabled);
            triggerHaptic(hapticLevel, 'tap');
            onSelect();
          }}
          className="relative z-10 h-[35%] w-[35%] cursor-pointer rounded-full transition-transform active:scale-[0.96]"
          style={{
            background: style.center,
            border: `1px solid ${style.border}`,
          }}
          aria-label="Select"
        />
      </div>
    </div>
  );
};
