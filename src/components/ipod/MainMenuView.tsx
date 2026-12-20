import React, { useEffect, useRef, useState } from 'react';
import { CaretRight } from '@phosphor-icons/react';
import type { IPodTheme, StreamingService, Track } from '../../types/music';
import { SERVICE_META } from '../../data/starterLibrary';

export interface MainMenuItem {
  id: string;
  label: string;
  preview: 'music' | 'coverflow' | 'services' | 'search' | 'settings' | 'now-playing' | 'shuffle';
}

interface MainMenuViewProps {
  items: MainMenuItem[];
  selectedIndex: number;
  tracks: Track[];
  currentTrack: Track | null;
  theme: IPodTheme;
  youtubeUser?: string | null;
  spotifyUser?: string | null;
  externalSourceApp?: string | null;
  onItemClick: (index: number) => void;
}

const THEME_PREVIEW_GRADIENT: Record<IPodTheme, string> = {
  silver: '#d4d7dc',
  black: '#24262b',
  u2: '#151619',
  white: '#f4f5f7',
};

export const MainMenuView: React.FC<MainMenuViewProps> = ({
  items,
  selectedIndex,
  tracks,
  currentTrack,
  theme,
  youtubeUser,
  spotifyUser,
  externalSourceApp,
  onItemClick,
}) => {
  const menuListRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [brokenArts, setBrokenArts] = useState<Record<string, boolean>>({});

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
  const sampleArt = tracks.filter((tr) => tr.artwork && !brokenArts[tr.artwork]).slice(0, 8);

  // Authentic 6th-gen split-screen album slideshow
  useEffect(() => {
    if (sampleArt.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % sampleArt.length);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [sampleArt.length]);

  const renderPreview = () => {
    const mode = activeItem?.preview;
    if (mode === 'now-playing' && currentTrack) {
      return (
        <div className="flex h-full flex-col items-center justify-center p-2.5 text-center">
          <div className="relative mb-2 h-[104px] w-[104px] overflow-hidden rounded-[4px] border border-zinc-300 shadow-md">
            {currentTrack.artwork && !brokenArts[currentTrack.artwork] ? (
              <img
                src={currentTrack.artwork}
                alt={currentTrack.title}
                className="h-full w-full object-cover"
                onError={() =>
                  setBrokenArts((prev) => ({ ...prev, [currentTrack.artwork]: true }))
                }
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-zinc-800 text-[10px] text-zinc-300">
                No Art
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

    if (mode === 'coverflow') {
      return (
        <div className="flex h-full items-center justify-center overflow-hidden bg-gradient-to-b from-zinc-900 via-zinc-950 to-black px-1">
          <div className="relative flex h-[110px] w-full items-center justify-center [perspective:300px]">
            {sampleArt.slice(0, 3).map((tr, i) => {
              const offset = i - 1;
              return (
                <img
                  key={tr.id}
                  src={tr.artwork}
                  alt={tr.title}
                  className="absolute h-[66px] w-[66px] rounded-[2px] border border-white/20 object-cover shadow-lg"
                  onError={() => setBrokenArts((prev) => ({ ...prev, [tr.artwork]: true }))}
                  style={{
                    transform:
                      offset === 0
                        ? 'translateZ(20px) scale(1.06)'
                        : `translateX(${offset * 38}px) rotateY(${offset * -55}deg) scale(0.84)`,
                    zIndex: offset === 0 ? 10 : 5,
                  }}
                />
              );
            })}
          </div>
        </div>
      );
    }

    if (mode === 'services') {
      const list: StreamingService[] = ['youtube', 'spotify', 'soundcloud', 'apple', 'radio'];
      return (
        <div className="flex h-full flex-col justify-center gap-1.5 bg-gradient-to-br from-zinc-100 to-zinc-200 px-2.5">
          {list.map((svc) => {
            const count = tracks.filter((tr) => tr.service === svc).length;
            const linkedUser =
              svc === 'youtube' ? youtubeUser : svc === 'spotify' ? spotifyUser : null;
            return (
              <div
                key={svc}
                className="flex flex-col rounded-[4px] bg-white/90 px-2 py-1 shadow-xs"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[9.5px] font-bold text-zinc-800">
                    {SERVICE_META[svc].label}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="text-[8.5px] font-semibold tabular-nums text-zinc-500">
                      {count}
                    </span>
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: SERVICE_META[svc].color }}
                    />
                  </div>
                </div>
                {linkedUser && (
                  <div className="mt-0.5 flex items-center gap-1">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <span className="truncate text-[8.5px] font-semibold text-emerald-700">
                      {linkedUser}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    if (mode === 'settings') {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-100 to-zinc-200 p-3">
          <div
            className="h-[112px] w-[72px] rounded-[10px] border border-zinc-400/60 p-1.5 shadow-md"
            style={{ background: THEME_PREVIEW_GRADIENT[theme] }}
          >
            <div className="mb-2 h-[42px] w-full rounded-[3px] border border-zinc-700 bg-zinc-900" />
            <div className="mx-auto h-[38px] w-[38px] rounded-full border border-zinc-500/40 bg-white/80" />
          </div>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-600">
            {theme}
          </span>
        </div>
      );
    }

    // Default split-screen album slideshow (iconic 6th Gen iPod look)
    const activeArt = sampleArt[slideIdx % Math.max(1, sampleArt.length)]?.artwork || '';
    return (
      <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-zinc-200 to-zinc-300">
        {sampleArt.length > 0 ? (
          sampleArt.slice(0, 6).map((tr, i) => {
            const visible = i === slideIdx % Math.min(6, sampleArt.length);
            return (
              <img
                key={tr.id}
                src={tr.artwork}
                alt={visible ? 'Album preview' : ''}
                className={`absolute inset-0 h-full w-full object-cover transition-all duration-1000 ${
                  visible ? 'scale-105 opacity-100' : 'scale-115 opacity-0'
                }`}
              />
            );
          })
        ) : activeArt ? (
          <img src={activeArt} alt="Album preview" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="grid h-full w-full grid-cols-2 grid-rows-2">
            <div className="bg-sky-400" />
            <div className="bg-indigo-500" />
            <div className="bg-emerald-400" />
            <div className="bg-rose-400" />
          </div>
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(120deg, rgba(255,255,255,0.22) 0%, transparent 45%, rgba(0,0,0,0.3) 100%)',
          }}
        />
      </div>
    );
  };

  return (
    <div className="flex h-full w-full bg-white text-zinc-900">
      {/* Left 50%: Scrollable menu */}
      <div ref={menuListRef} className="ipod-scroll h-full w-1/2 overflow-x-hidden overflow-y-auto border-r border-zinc-300 bg-white">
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

      {/* Right 50%: Dynamic album / feature preview */}
      <div className="h-full w-1/2 overflow-hidden">{renderPreview()}</div>
    </div>
  );
};
