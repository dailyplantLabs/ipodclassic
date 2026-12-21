import React, { useEffect, useRef, useState } from 'react';
import { CaretRight, MusicNotes } from '@phosphor-icons/react';
import type { IPodTheme, Track } from '../../types/music';
import { EXTERNAL_MUSIC_APPS } from '../../data/externalApps';

export interface MainMenuItem {
  id: string;
  label: string;
  preview: 'now-playing' | 'playlists' | 'apps' | 'settings';
}

interface MainMenuViewProps {
  items: MainMenuItem[];
  selectedIndex: number;
  currentTrack: Track | null;
  theme: IPodTheme;
  externalSourceApp?: string | null;
  externalPackageName?: string | null;
  installedPackages?: string[];
  savedPlaylistsCount?: number;
  liveQueueCount?: number;
  lang?: 'ko' | 'en';
  onItemClick: (index: number) => void;
}

const THEME_PREVIEW_COLOR: Record<IPodTheme, string> = {
  silver: '#d4d7dc',
  black: '#24262b',
  u2: '#151619',
  white: '#f4f5f7',
};

export const MainMenuView: React.FC<MainMenuViewProps> = ({
  items,
  selectedIndex,
  currentTrack,
  theme,
  externalSourceApp,
  externalPackageName,
  installedPackages = [],
  savedPlaylistsCount = 0,
  liveQueueCount = 0,
  lang = 'ko',
  onItemClick,
}) => {
  const menuListRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const [artFailed, setArtFailed] = useState(false);

  useEffect(() => {
    setArtFailed(false);
  }, [currentTrack?.id, currentTrack?.artwork]);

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

  const activeItem = items[selectedIndex] || items[0];

  const renderPreview = () => {
    const mode = activeItem?.preview;

    if (mode === 'now-playing') {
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

    if (mode === 'playlists') {
      return (
        <div className="flex h-full flex-col justify-center gap-2 bg-zinc-100 px-3">
          <div className="rounded-[6px] border border-zinc-200 bg-white p-2.5 shadow-xs">
            <p className="text-[9.5px] font-bold text-zinc-500">
              {lang === 'ko' ? '현재 앱 대기열' : 'Current App Queue'}
            </p>
            <p className="mt-0.5 text-[16px] font-extrabold leading-tight text-zinc-900 tabular-nums">
              {liveQueueCount}
              <span className="ml-1 text-[10px] font-semibold text-zinc-500">
                {lang === 'ko' ? '곡' : 'tracks'}
              </span>
            </p>
          </div>
          <div className="rounded-[6px] border border-zinc-200 bg-white p-2.5 shadow-xs">
            <p className="text-[9.5px] font-bold text-zinc-500">
              {lang === 'ko' ? '저장된 플레이리스트' : 'Saved Playlists'}
            </p>
            <p className="mt-0.5 text-[16px] font-extrabold leading-tight text-zinc-900 tabular-nums">
              {savedPlaylistsCount}
              <span className="ml-1 text-[10px] font-semibold text-zinc-500">
                {lang === 'ko' ? '개' : 'links'}
              </span>
            </p>
          </div>
        </div>
      );
    }

    if (mode === 'apps') {
      const installedSet = new Set(installedPackages);
      const activeLower = (externalPackageName || '').toLowerCase();
      const sorted = [...EXTERNAL_MUSIC_APPS].sort((a, b) => {
        const aActive = a.packageName.toLowerCase() === activeLower ? 1 : 0;
        const bActive = b.packageName.toLowerCase() === activeLower ? 1 : 0;
        if (aActive !== bActive) return bActive - aActive;
        const aInst = installedSet.has(a.packageName) ? 1 : 0;
        const bInst = installedSet.has(b.packageName) ? 1 : 0;
        return bInst - aInst;
      });
      const topApps = sorted.slice(0, 5);

      return (
        <div className="flex h-full flex-col justify-center gap-1.5 bg-zinc-100 px-2.5">
          {topApps.map((app) => {
            const isPlayingApp = app.packageName.toLowerCase() === activeLower && Boolean(activeLower);
            const isInstalled = installedSet.has(app.packageName);
            return (
              <div
                key={app.id}
                className="flex items-center justify-between gap-1.5 rounded-[4px] border border-zinc-200 bg-white px-2 py-1 shadow-xs"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: app.color }}
                  />
                  <span className="truncate text-[9.5px] font-bold text-zinc-800">
                    {app.label}
                  </span>
                </div>
                {isPlayingApp ? (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                ) : isInstalled ? (
                  <span className="shrink-0 text-[8px] font-bold text-emerald-700">ON</span>
                ) : null}
              </div>
            );
          })}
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
      {/* Left 50%: Scrollable menu */}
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

      {/* Right 50%: Dynamic preview */}
      <div className="h-full w-1/2 overflow-hidden">{renderPreview()}</div>
    </div>
  );
};
