import React, { useEffect, useRef, useState } from 'react';
import {
  CaretRight,
  FilmSlate,
  Images,
  MusicNotes,
  Shuffle,
} from '@phosphor-icons/react';
import type { IPodTheme, Track } from '../../types/music';

export interface MainMenuItem {
  id: string;
  label: string;
  preview:
    | 'music'
    | 'videos'
    | 'photos'
    | 'extras'
    | 'settings'
    | 'shuffle'
    | 'now-playing';
}

interface MainMenuViewProps {
  items: MainMenuItem[];
  selectedIndex: number;
  currentTrack: Track | null;
  theme: IPodTheme;
  externalSourceApp?: string | null;
  photoUrls?: string[];
  videoCount?: number;
  lang?: 'ko' | 'en';
  onItemClick: (index: number) => void;
}

const THEME_PREVIEW_COLOR: Record<IPodTheme, string> = {
  silver: '#d4d7dc',
  black: '#24262b',
  u2: '#151619',
  white: '#f4f5f7',
};

function formatClockTime(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const AnalogClockFace: React.FC<{ date: Date; size?: number }> = ({ date, size = 92 }) => {
  const sec = date.getSeconds();
  const min = date.getMinutes() + sec / 60;
  const hr = (date.getHours() % 12) + min / 60;

  const secAngle = sec * 6;
  const minAngle = min * 6;
  const hrAngle = hr * 30;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-label={`Clock ${formatClockTime(date)}`}
    >
      <defs>
        <linearGradient id="ipodClockRim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f3f5f8" />
          <stop offset="50%" stopColor="#cfd5de" />
          <stop offset="100%" stopColor="#8c94a0" />
        </linearGradient>
        <radialGradient id="ipodClockDial" cx="50%" cy="38%" r="65%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e4e8ee" />
        </radialGradient>
      </defs>
      {/* Metallic outer bezel */}
      <circle cx="50" cy="50" r="47" fill="url(#ipodClockRim)" stroke="#6c7480" strokeWidth="1.5" />
      {/* White analog dial */}
      <circle cx="50" cy="50" r="42" fill="url(#ipodClockDial)" stroke="#b3bac4" strokeWidth="1" />
      {/* 12 hour ticks */}
      {Array.from({ length: 12 }).map((_, i) => {
        const angle = i * 30;
        const isMajor = i % 3 === 0;
        return (
          <line
            key={i}
            x1="50"
            y1={isMajor ? '11.5' : '13'}
            x2="50"
            y2={isMajor ? '19.5' : '17.5'}
            stroke="#1b1d21"
            strokeWidth={isMajor ? '2.4' : '1.4'}
            strokeLinecap="round"
            transform={`rotate(${angle} 50 50)`}
          />
        );
      })}
      {/* Hour hand */}
      <line
        x1="50"
        y1="54"
        x2="50"
        y2="27"
        stroke="#111111"
        strokeWidth="3.2"
        strokeLinecap="round"
        transform={`rotate(${hrAngle} 50 50)`}
      />
      {/* Minute hand */}
      <line
        x1="50"
        y1="55"
        x2="50"
        y2="19"
        stroke="#111111"
        strokeWidth="2.2"
        strokeLinecap="round"
        transform={`rotate(${minAngle} 50 50)`}
      />
      {/* Red second hand */}
      <line
        x1="50"
        y1="58"
        x2="50"
        y2="15"
        stroke="#d92626"
        strokeWidth="1.2"
        strokeLinecap="round"
        transform={`rotate(${secAngle} 50 50)`}
      />
      {/* Center cap */}
      <circle cx="50" cy="50" r="3" fill="#d92626" stroke="#111111" strokeWidth="1" />
    </svg>
  );
};

export const MainMenuView: React.FC<MainMenuViewProps> = ({
  items,
  selectedIndex,
  currentTrack,
  theme,
  externalSourceApp,
  photoUrls = [],
  videoCount = 0,
  lang = 'ko',
  onItemClick,
}) => {
  const menuListRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const lastScrollAtRef = useRef(0);
  const mountedRef = useRef(false);
  const [animateBar, setAnimateBar] = useState(false);
  const [artFailed, setArtFailed] = useState(false);
  const [photoSlideIdx, setPhotoSlideIdx] = useState(0);
  const [now, setNow] = useState(() => new Date());

  const safeIndex = Math.max(0, Math.min(Math.max(0, items.length - 1), selectedIndex));
  const activeItem = items[safeIndex] || items[0];
  const isExtras = activeItem?.preview === 'extras';
  const isPhotos = activeItem?.preview === 'photos';

  useEffect(() => {
    if (!isPhotos || photoUrls.length <= 1) return;
    const timer = window.setInterval(() => {
      setPhotoSlideIdx((prev) => (prev + 1) % photoUrls.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isPhotos, photoUrls.length]);

  useEffect(() => {
    setArtFailed(false);
  }, [currentTrack?.id, currentTrack?.artwork]);

  // Live ticking analog & digital clock while Extras is highlighted
  useEffect(() => {
    if (!isExtras) return;
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [isExtras]);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
    } else {
      setAnimateBar(true);
    }
    const container = menuListRef.current;
    const el = activeRef.current;
    if (!container || !el) return;
    const nowMs = performance.now();
    const smooth = nowMs - lastScrollAtRef.current >= 60;
    lastScrollAtRef.current = nowMs;
    const elTop = el.offsetTop;
    const elBottom = elTop + el.offsetHeight;
    if (elTop < container.scrollTop) {
      container.scrollTo({ top: elTop, behavior: smooth ? 'smooth' : 'auto' });
    } else if (elBottom > container.scrollTop + container.clientHeight) {
      container.scrollTo({
        top: elBottom - container.clientHeight,
        behavior: smooth ? 'smooth' : 'auto',
      });
    }
  }, [safeIndex, items.length]);

  const renderPreview = () => {
    const mode = activeItem?.preview;

    if (mode === 'music' || mode === 'now-playing') {
      if (currentTrack) {
        return (
          <div className="flex h-full flex-col items-center justify-center bg-gradient-to-b from-[#fbfcfd] via-[#f1f4f8] to-[#dfe4ec] px-3 py-2 text-center">
            <div className="mb-3 [perspective:360px]">
              <div
                className="coverflow-reflect h-[96px] w-[96px] overflow-hidden border border-zinc-400/70 bg-zinc-900 shadow-lg"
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
                  <div className="flex h-full w-full items-center justify-center text-zinc-300">
                    <MusicNotes size={30} weight="fill" />
                  </div>
                )}
              </div>
            </div>
            <p className="w-full truncate text-[11px] font-bold text-[#111111]">
              {currentTrack.title}
            </p>
            <p className="w-full truncate text-[9.5px] font-medium text-[#5a606a]">
              {currentTrack.artist}
            </p>
            {externalSourceApp && (
              <span className="mt-1 max-w-full truncate rounded-[2px] bg-[#1d6fe0] px-1.5 py-[1px] text-[8px] font-bold text-white">
                {externalSourceApp}
              </span>
            )}
          </div>
        );
      }

      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#fbfcfd] to-[#dce2ea] px-3 text-center">
          <MusicNotes size={54} weight="fill" className="text-[#8e97a4] drop-shadow-[0_2px_3px_rgba(0,0,0,0.16)]" />
          <p className="text-[10px] font-bold text-[#4a515c]">
            {lang === 'ko' ? '외부 앱 재생 대기 중' : 'Waiting for Music App'}
          </p>
        </div>
      );
    }

    if (mode === 'videos') {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#fbfcfd] to-[#dce2ea] px-3 text-center">
          <FilmSlate size={54} weight="fill" className="text-[#4f5866] drop-shadow-[0_2px_3px_rgba(0,0,0,0.18)]" />
          <p className="text-[11px] font-bold text-[#3f4652]">
            {lang === 'ko' ? '동영상' : 'Videos'}
          </p>
          {videoCount > 0 && (
            <span className="rounded-[2px] bg-[#1d6fe0] px-1.5 py-[1px] text-[9px] font-bold text-white tabular-nums">
              {videoCount}
            </span>
          )}
        </div>
      );
    }

    if (mode === 'photos') {
      if (photoUrls.length > 0) {
        const currentUrl = photoUrls[photoSlideIdx % photoUrls.length];
        return (
          <div className="relative h-full w-full overflow-hidden bg-black">
            <img
              key={currentUrl}
              src={currentUrl}
              alt="Album preview"
              className="ipod-photo-fade h-full w-full object-cover"
            />
            <span className="absolute right-2 bottom-2 rounded-[2px] bg-black/70 px-1.5 py-[1px] text-[9px] font-bold text-white tabular-nums">
              {photoUrls.length}
            </span>
          </div>
        );
      }
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#fbfcfd] to-[#dce2ea] px-3 text-center">
          <Images size={54} weight="fill" className="text-[#4f5866] drop-shadow-[0_2px_3px_rgba(0,0,0,0.18)]" />
          <p className="text-[11px] font-bold text-[#3f4652]">
            {lang === 'ko' ? '사진' : 'Photos'}
          </p>
        </div>
      );
    }

    if (mode === 'extras') {
      const dateStr = now.toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-US', {
        month: 'short',
        day: 'numeric',
        weekday: 'short',
      });
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#eef2f7] to-[#cfd6e0] px-2 text-center">
          <AnalogClockFace date={now} size={96} />
          <div>
            <p className="text-[13px] font-extrabold tracking-tight text-[#111111] tabular-nums leading-none">
              {formatClockTime(now)}
            </p>
            <p className="mt-0.5 text-[9.5px] font-semibold text-[#4f5662]">{dateStr}</p>
          </div>
        </div>
      );
    }

    if (mode === 'shuffle') {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#fbfcfd] to-[#dce2ea] px-3 text-center">
          <Shuffle size={52} weight="bold" className="text-[#237ae8] drop-shadow-[0_2px_3px_rgba(0,0,0,0.14)]" />
          <p className="text-[11px] font-bold text-[#3f4652]">
            {lang === 'ko' ? '노래 임의 재생' : 'Shuffle Songs'}
          </p>
        </div>
      );
    }

    // Settings preview — mini classic iPod silhouette
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#fbfcfd] to-[#dce2ea] p-3">
        <div
          className="h-[112px] w-[70px] rounded-[9px] border border-zinc-500/50 p-1.5 shadow-md"
          style={{ backgroundColor: THEME_PREVIEW_COLOR[theme] }}
        >
          <div className="mb-2 h-[42px] w-full rounded-[2px] border border-zinc-800 bg-zinc-900" />
          <div className="mx-auto h-[38px] w-[38px] rounded-full border border-zinc-500/40 bg-white/85" />
        </div>
        <span className="text-[9.5px] font-bold uppercase tracking-wide text-[#4f5662]">
          {theme}
        </span>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full bg-white text-[#111111]">
      {/* Left 50%: Pure white classic 6th Gen menu (24px rows, gliding Aqua bar) */}
      <div
        ref={menuListRef}
        className="ipod-scroll h-full w-1/2 overflow-x-hidden overflow-y-auto border-r border-[#c8ced6] bg-white"
      >
        <div className="relative">
          {items.length > 0 && (
            <div
              aria-hidden="true"
              className={`ipod-aqua-selected ipod-aqua-slider pointer-events-none absolute right-0 left-0 top-0 z-0 h-[24px] ${
                animateBar ? '' : 'ipod-aqua-slider-instant'
              }`}
              style={{ transform: `translate3d(0, ${safeIndex * 24}px, 0)` }}
            />
          )}
          {items.map((item, idx) => {
            const isSelected = idx === safeIndex;
            return (
              <button
                key={item.id}
                ref={isSelected ? activeRef : null}
                type="button"
                onClick={() => onItemClick(idx)}
                className={`relative z-10 flex h-[24px] w-full cursor-pointer items-center justify-between bg-transparent px-2 text-left text-[12px] font-bold transition-colors duration-200 ease-out ${
                  isSelected
                    ? 'text-white [text-shadow:0_-1px_0_rgba(0,0,0,0.32)]'
                    : 'text-[#111111] hover:bg-zinc-100/80'
                }`}
              >
                <span className="truncate">{item.label}</span>
                <CaretRight
                  size={11}
                  weight="bold"
                  className={
                    isSelected
                      ? 'shrink-0 text-white transition-colors duration-200 ease-out'
                      : 'shrink-0 text-[#888e96] transition-colors duration-200 ease-out'
                  }
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Right 50%: Classic split-screen preview with smooth crossfade */}
      <div className="ipod-right-pane-shadow h-full w-1/2 overflow-hidden">
        <div key={activeItem?.id || 'none'} className="ipod-preview-fade h-full w-full">
          {renderPreview()}
        </div>
      </div>
    </div>
  );
};
