import React, { useEffect, useRef, useState } from 'react';
import {
  CaretRight,
  Clock,
  FilmSlate,
  Images,
  MicrophoneStage,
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
    | 'podcasts'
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

export const MainMenuView: React.FC<MainMenuViewProps> = ({
  items,
  selectedIndex,
  currentTrack,
  theme,
  externalSourceApp,
  lang = 'ko',
  onItemClick,
}) => {
  const menuListRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const [artFailed, setArtFailed] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const activeItem = items[selectedIndex] || items[0];
  const isExtras = activeItem?.preview === 'extras';

  useEffect(() => {
    setArtFailed(false);
  }, [currentTrack?.id, currentTrack?.artwork]);

  // Live ticking clock while Extras is highlighted (classic 6th Gen iPod signature)
  useEffect(() => {
    if (!isExtras) return;
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [isExtras]);

  useEffect(() => {
    const container = menuListRef.current;
    const el = activeRef.current;
    if (!container || !el) return;
    const elTop = el.offsetTop;
    const elBottom = elTop + el.offsetHeight;
    if (elTop < container.scrollTop) {
      container.scrollTop = elTop;
    } else if (elBottom > container.scrollTop + container.clientHeight) {
      container.scrollTop = elBottom - container.clientHeight;
    }
  }, [selectedIndex, items.length]);

  const renderPreview = () => {
    const mode = activeItem?.preview;

    if (mode === 'music' || mode === 'now-playing') {
      if (currentTrack) {
        return (
          <div className="flex h-full flex-col items-center justify-center p-2.5 text-center">
            <div className="relative mb-2 h-[104px] w-[104px] overflow-hidden rounded-[4px] border border-zinc-300 shadow-md">
              {currentTrack.artwork && !artFailed ? (
                <img
                  src={currentTrack.artwork}
                  alt={currentTrack.title}
                  className="h-full w-full object-cover"
                  onError={() => setArtFailed(true)}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-zinc-800 text-zinc-300">
                  <MusicNotes size={28} weight="fill" />
                </div>
              )}
            </div>
            <p className="w-full truncate text-[11px] font-bold text-zinc-900">
              {currentTrack.title}
            </p>
            <p className="w-full truncate text-[10px] text-zinc-500">{currentTrack.artist}</p>
            {externalSourceApp && (
              <span className="mt-1 max-w-full truncate rounded-full bg-emerald-600 px-2 py-[1px] text-[8.5px] font-bold text-white">
                {externalSourceApp}
              </span>
            )}
          </div>
        );
      }

      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-zinc-100 px-3 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-zinc-300 bg-white text-zinc-500 shadow-xs">
            <MusicNotes size={26} weight="duotone" />
          </div>
          <p className="text-[10.5px] font-bold leading-snug text-zinc-700">
            {lang === 'ko' ? '외부 앱 재생 대기 중' : 'Waiting for Music App'}
          </p>
          <p className="text-[9px] leading-snug text-zinc-500">
            {lang === 'ko'
              ? '음악 앱에서 곡을 재생하세요'
              : 'Play a track in any music app'}
          </p>
        </div>
      );
    }

    if (mode === 'videos') {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-zinc-100 px-3 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-zinc-300 bg-white text-zinc-700 shadow-xs">
            <FilmSlate size={34} weight="duotone" />
          </div>
          <p className="text-[11px] font-bold text-zinc-700">
            {lang === 'ko' ? '동영상' : 'Videos'}
          </p>
        </div>
      );
    }

    if (mode === 'photos') {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-zinc-100 px-3 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-zinc-300 bg-white text-zinc-700 shadow-xs">
            <Images size={34} weight="duotone" />
          </div>
          <p className="text-[11px] font-bold text-zinc-700">
            {lang === 'ko' ? '사진' : 'Photos'}
          </p>
        </div>
      );
    }

    if (mode === 'podcasts') {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-zinc-100 px-3 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-zinc-300 bg-white text-zinc-700 shadow-xs">
            <MicrophoneStage size={34} weight="duotone" />
          </div>
          <p className="text-[11px] font-bold text-zinc-700">
            {lang === 'ko' ? '팟캐스트' : 'Podcasts'}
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
        <div className="flex h-full flex-col items-center justify-center gap-1.5 bg-zinc-900 px-3 text-center text-white">
          <Clock size={26} weight="duotone" className="text-sky-400" />
          <p className="text-[20px] font-extrabold tracking-tight tabular-nums leading-none">
            {formatClockTime(now)}
          </p>
          <p className="text-[10px] font-semibold text-zinc-300">{dateStr}</p>
        </div>
      );
    }

    if (mode === 'shuffle') {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-zinc-100 px-3 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-zinc-300 bg-white text-sky-600 shadow-xs">
            <Shuffle size={34} weight="bold" />
          </div>
          <p className="text-[11px] font-bold text-zinc-700">
            {lang === 'ko' ? '노래 임의 재생' : 'Shuffle Songs'}
          </p>
        </div>
      );
    }

    // Settings preview
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-zinc-100 p-3">
        <div
          className="h-[112px] w-[72px] rounded-[10px] border border-zinc-400/60 p-1.5 shadow-md"
          style={{ backgroundColor: THEME_PREVIEW_COLOR[theme] }}
        >
          <div className="mb-2 h-[42px] w-full rounded-[3px] border border-zinc-700 bg-zinc-900" />
          <div className="mx-auto h-[38px] w-[38px] rounded-full border border-zinc-500/40 bg-white/80" />
        </div>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-600">
          {theme}
        </span>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full bg-white text-zinc-900">
      {/* Left 50%: Scrollable classic iPod menu */}
      <div
        ref={menuListRef}
        className="ipod-scroll h-full w-1/2 overflow-x-hidden overflow-y-auto border-r border-zinc-300 bg-white"
      >
        {items.map((item, idx) => {
          const isSelected = idx === selectedIndex;
          return (
            <button
              key={item.id}
              ref={isSelected ? activeRef : null}
              type="button"
              onClick={() => onItemClick(idx)}
              className={`flex h-[26px] w-full cursor-pointer items-center justify-between px-2 text-left text-[12px] font-bold transition-colors ${
                isSelected ? 'ipod-aqua-selected' : 'text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              <span className="truncate">{item.label}</span>
              <CaretRight
                size={11}
                weight="bold"
                className={isSelected ? 'shrink-0 text-white' : 'shrink-0 text-zinc-400'}
              />
            </button>
          );
        })}
      </div>

      {/* Right 50%: Dynamic classic preview */}
      <div className="h-full w-1/2 overflow-hidden">{renderPreview()}</div>
    </div>
  );
};
