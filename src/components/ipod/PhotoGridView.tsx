import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image as ImageIcon } from '@phosphor-icons/react';

export interface PhotoGridItem {
  id: string;
  name: string;
  thumbUrl: string;
  url: string;
}

interface PhotoGridViewProps {
  photos: PhotoGridItem[];
  selectedIndex: number;
  emptyText: string;
  onSelectPhoto: (index: number) => void;
}

export const PhotoGridView: React.FC<PhotoGridViewProps> = ({
  photos,
  selectedIndex,
  emptyText,
  onSelectPhoto,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const lastScrollAtRef = useRef(0);
  const [scrollState, setScrollState] = useState({ visible: false, thumbPct: 100, topPct: 0 });
  const [broken, setBroken] = useState<Record<string, boolean>>({});

  const safeIndex = Math.max(0, Math.min(Math.max(0, photos.length - 1), selectedIndex));
  const activePhoto = photos[safeIndex];

  const syncScrollbar = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollHeight, clientHeight, scrollTop } = el;
    if (scrollHeight <= clientHeight + 2) {
      setScrollState({ visible: false, thumbPct: 100, topPct: 0 });
      return;
    }
    const thumbPct = Math.max(18, (clientHeight / scrollHeight) * 100);
    const maxScroll = Math.max(1, scrollHeight - clientHeight);
    const topPct = (scrollTop / maxScroll) * (100 - thumbPct);
    setScrollState({ visible: true, thumbPct, topPct });
  }, []);

  useEffect(() => {
    const container = scrollRef.current;
    const el = activeRef.current;
    if (container && el) {
      const nowMs = performance.now();
      const smooth = nowMs - lastScrollAtRef.current >= 60;
      lastScrollAtRef.current = nowMs;
      const margin = 6;
      const elTop = el.offsetTop;
      const elBottom = elTop + el.offsetHeight;
      if (elTop - margin < container.scrollTop) {
        container.scrollTo({
          top: Math.max(0, elTop - margin),
          behavior: smooth ? 'smooth' : 'auto',
        });
      } else if (elBottom + margin > container.scrollTop + container.clientHeight) {
        container.scrollTo({
          top: elBottom - container.clientHeight + margin,
          behavior: smooth ? 'smooth' : 'auto',
        });
      }
    }
    syncScrollbar();
  }, [safeIndex, photos.length, syncScrollbar]);

  if (photos.length === 0) {
    return (
      <div className="flex h-full items-center justify-center bg-white px-4 text-center text-[12px] font-semibold text-[#666d78]">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col bg-white">
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={syncScrollbar}
          className={`ipod-scroll relative h-full w-full overflow-x-hidden overflow-y-auto p-[5px] ${
            scrollState.visible ? 'pr-[11px]' : ''
          }`}
        >
          <div className="grid grid-cols-5 gap-[4px]">
            {photos.map((photo, idx) => {
              const isSelected = idx === safeIndex;
              const src = photo.thumbUrl || photo.url;
              return (
                <button
                  key={photo.id}
                  ref={isSelected ? activeRef : null}
                  type="button"
                  onClick={() => onSelectPhoto(idx)}
                  aria-selected={isSelected}
                  aria-label={photo.name}
                  className={`relative aspect-square w-full cursor-pointer overflow-hidden bg-zinc-200 transition-[transform,opacity,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isSelected
                      ? 'z-20 scale-[1.07] rounded-[2px] opacity-100 shadow-[0_0_0_2px_#ffffff,0_0_0_4.5px_#1d70e0,0_4px_10px_rgba(0,0,0,0.55)]'
                      : 'opacity-80'
                  }`}
                >
                  {src && !broken[photo.id] ? (
                    <img
                      src={src}
                      alt={photo.name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                      onError={() => setBroken((prev) => ({ ...prev, [photo.id]: true }))}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-400">
                      <ImageIcon size={16} weight="duotone" />
                    </div>
                  )}
                  {isSelected && (
                    <div
                      className="pointer-events-none absolute inset-0 border border-white/80"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Authentic Classic iPod Right-Edge Scrollbar */}
        {scrollState.visible && (
          <div
            className="pointer-events-none absolute top-[2px] right-[2px] bottom-[2px] w-[5px] rounded-full border border-[#c3c9d1] bg-[#edf0f4]"
            aria-hidden="true"
          >
            <div
              className="absolute right-0 left-0 rounded-full transition-[top,height] duration-300 ease-out"
              style={{
                height: `${scrollState.thumbPct}%`,
                top: `${scrollState.topPct}%`,
                background: 'linear-gradient(90deg, #5eb2ff 0%, #1d70e0 100%)',
              }}
            />
          </div>
        )}
      </div>

      {/* Classic iPod Live Selection Status Strip */}
      <div className="flex h-[20px] shrink-0 items-center justify-between gap-2 border-t border-[#4b5563] bg-[#1e232a]/92 px-2 text-[9.5px] font-bold text-white">
        <span className="truncate">{activePhoto?.name || ''}</span>
        <span className="shrink-0 tabular-nums text-[#7cc2ff]">
          {safeIndex + 1} / {photos.length}
        </span>
      </div>
    </div>
  );
};
