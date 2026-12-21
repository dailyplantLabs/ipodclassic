import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CaretRight, FilmSlate, Images } from '@phosphor-icons/react';
import type { ListMenuRow } from './ListMenuView';

interface MediaSplitMenuViewProps {
  kind: 'photo' | 'video';
  rows: ListMenuRow[];
  selectedIndex: number;
  emptyText: string;
  onRowClick: (index: number) => void;
}

export const MediaSplitMenuView: React.FC<MediaSplitMenuViewProps> = ({
  kind,
  rows,
  selectedIndex,
  emptyText,
  onRowClick,
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const lastScrollAtRef = useRef(0);
  const mountedRef = useRef(false);
  const [animateBar, setAnimateBar] = useState(false);
  const [brokenArts, setBrokenArts] = useState<Record<string, boolean>>({});
  const [scrollState, setScrollState] = useState({ visible: false, thumbPct: 100, topPct: 0 });

  const safeIndex = Math.max(0, Math.min(Math.max(0, rows.length - 1), selectedIndex));
  const activeRow = rows[safeIndex];

  const syncScrollbar = useCallback(() => {
    const el = listRef.current;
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
    if (!mountedRef.current) {
      mountedRef.current = true;
    } else {
      setAnimateBar(true);
    }
    const container = listRef.current;
    const el = activeRef.current;
    if (container && el) {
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
    }
    syncScrollbar();
  }, [safeIndex, rows.length, syncScrollbar]);

  if (rows.length === 0) {
    return (
      <div className="flex h-full items-center justify-center bg-white px-4 text-center text-[12px] font-semibold text-[#666d78]">
        {emptyText}
      </div>
    );
  }

  const renderPreview = () => {
    if (!activeRow) return null;
    const hasArt = Boolean(activeRow.artwork && !brokenArts[activeRow.artwork]);

    if (hasArt) {
      if (kind === 'video') {
        return (
          <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#f4f6f9] to-[#d6dce6] px-2.5 py-2 text-center">
            <div className="relative aspect-[4/3] w-full max-w-[132px] overflow-hidden rounded-[2px] border border-zinc-500/70 bg-black shadow-md">
              <img
                src={activeRow.artwork}
                alt={activeRow.label}
                className="h-full w-full object-cover"
                onError={() =>
                  setBrokenArts((prev) => ({ ...prev, [activeRow.artwork!]: true }))
                }
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                <div className="flex h-7 w-7 items-center justify-center rounded-full border border-white/80 bg-black/55 text-white">
                  <svg width="10" height="11" viewBox="0 0 10 11" fill="currentColor" aria-hidden="true">
                    <polygon points="1.5,0.5 9.5,5.5 1.5,10.5" />
                  </svg>
                </div>
              </div>
              {activeRow.subValue && (
                <span className="absolute right-1 bottom-1 rounded-[2px] bg-black/75 px-1 py-[0.5px] text-[8.5px] font-bold text-white tabular-nums">
                  {activeRow.subValue}
                </span>
              )}
            </div>
            <div className="w-full min-w-0">
              <p className="truncate text-[10.5px] font-bold leading-tight text-[#111111]">
                {activeRow.label}
              </p>
              {activeRow.subtitle && (
                <p className="mt-0.5 truncate text-[9px] font-medium text-[#5a606a]">
                  {activeRow.subtitle}
                </p>
              )}
              <p className="mt-1 text-[8.5px] font-bold tabular-nums text-[#1d6fe0]">
                {safeIndex + 1} / {rows.length}
              </p>
            </div>
          </div>
        );
      }

      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#fbfcfd] via-[#f1f4f8] to-[#dfe4ec] px-2.5 py-2 text-center">
          <div className="h-[96px] w-[96px] overflow-hidden rounded-[2px] border border-zinc-400/80 bg-zinc-900 shadow-lg">
            <img
              src={activeRow.artwork}
              alt={activeRow.label}
              className="h-full w-full object-cover"
              onError={() =>
                setBrokenArts((prev) => ({ ...prev, [activeRow.artwork!]: true }))
              }
            />
          </div>
          <div className="w-full min-w-0">
            <p className="truncate text-[11px] font-bold leading-tight text-[#111111]">
              {activeRow.label}
            </p>
            {activeRow.subValue && (
              <p className="mt-0.5 truncate text-[9.5px] font-medium text-[#5a606a]">
                {activeRow.subValue}
              </p>
            )}
            <p className="mt-1 text-[8.5px] font-bold tabular-nums text-[#1d6fe0]">
              {safeIndex + 1} / {rows.length}
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-[#fbfcfd] to-[#dce2ea] px-3 text-center">
        {kind === 'video' ? (
          <FilmSlate size={48} weight="fill" className="text-[#4f5866] drop-shadow-[0_2px_3px_rgba(0,0,0,0.16)]" />
        ) : (
          <Images size={48} weight="fill" className="text-[#4f5866] drop-shadow-[0_2px_3px_rgba(0,0,0,0.16)]" />
        )}
        <div className="w-full min-w-0">
          <p className="truncate text-[10.5px] font-bold text-[#2b313b]">{activeRow.label}</p>
          {activeRow.subValue && (
            <p className="mt-0.5 truncate text-[9px] font-semibold text-[#5a606a]">
              {activeRow.subValue}
            </p>
          )}
          <p className="mt-1 text-[8.5px] font-bold tabular-nums text-[#1d6fe0]">
            {safeIndex + 1} / {rows.length}
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full bg-white text-[#111111]">
      {/* Left 50%: Crisp white iPod Classic selectable list with Aqua bar */}
      <div className="relative h-full w-1/2 border-r border-[#c8ced6] bg-white">
        <div
          ref={listRef}
          onScroll={syncScrollbar}
          className={`ipod-scroll h-full w-full overflow-x-hidden overflow-y-auto ${
            scrollState.visible ? 'pr-[7px]' : ''
          }`}
        >
          <div className="relative">
            {rows.length > 0 && (
              <div
                aria-hidden="true"
                className={`ipod-aqua-selected ipod-aqua-slider pointer-events-none absolute right-0 left-0 top-0 z-0 h-[26px] ${
                  animateBar ? '' : 'ipod-aqua-slider-instant'
                }`}
                style={{ transform: `translate3d(0, ${safeIndex * 26}px, 0)` }}
              />
            )}
            {rows.map((row, idx) => {
              const isSelected = idx === safeIndex;
              return (
                <button
                  key={row.id}
                  ref={isSelected ? activeRef : null}
                  type="button"
                  onClick={() => onRowClick(idx)}
                  className={`relative z-10 flex h-[26px] w-full cursor-pointer items-center justify-between gap-1 bg-transparent px-2 text-left text-[11px] font-bold transition-colors duration-200 ease-out ${
                    isSelected
                      ? 'text-white [text-shadow:0_-1px_0_rgba(0,0,0,0.32)]'
                      : 'text-[#111111] hover:bg-zinc-100/80'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{row.label}</span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {row.subValue && (
                      <span
                        className={`max-w-[44px] truncate text-[9px] font-semibold tabular-nums transition-colors duration-200 ease-out ${
                          isSelected ? 'text-sky-100' : 'text-[#666d78]'
                        }`}
                      >
                        {row.subValue}
                      </span>
                    )}
                    {row.hasArrow && (
                      <CaretRight
                        size={10}
                        weight="bold"
                        className={
                          isSelected
                            ? 'text-white transition-colors duration-200 ease-out'
                            : 'text-[#888e96] transition-colors duration-200 ease-out'
                        }
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {scrollState.visible && (
          <div
            className="pointer-events-none absolute top-[2px] right-[2px] bottom-[2px] w-[4px] rounded-full border border-[#c3c9d1] bg-[#edf0f4]"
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

      {/* Right 50%: Live preview of the wheel-highlighted photo album or video */}
      <div className="ipod-right-pane-shadow h-full w-1/2 overflow-hidden">
        <div key={activeRow?.id || 'none'} className="ipod-preview-fade h-full w-full">
          {renderPreview()}
        </div>
      </div>
    </div>
  );
};
