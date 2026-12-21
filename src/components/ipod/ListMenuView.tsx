import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CaretRight, MusicNotes, SpeakerHigh } from '@phosphor-icons/react';

export interface ListMenuRow {
  id: string;
  label: string;
  subtitle?: string;
  artwork?: string;
  subValue?: string;
  badgeText?: string;
  badgeColor?: string;
  hasArrow?: boolean;
  isNowPlaying?: boolean;
}

interface ListMenuViewProps {
  rows: ListMenuRow[];
  selectedIndex: number;
  emptyText: string;
  quickScrollLetter?: string | null;
  blinkingRowId?: string | null;
  onRowClick: (index: number) => void;
}

export const ListMenuView: React.FC<ListMenuViewProps> = ({
  rows,
  selectedIndex,
  emptyText,
  quickScrollLetter,
  blinkingRowId,
  onRowClick,
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const lastScrollAtRef = useRef(0);
  const prevRowsLenRef = useRef(rows.length);
  const hasMeasuredRef = useRef(false);
  const [barRect, setBarRect] = useState({ top: 0, height: 24, ready: false, animate: false });
  const [brokenArts, setBrokenArts] = useState<Record<string, boolean>>({});
  const [scrollState, setScrollState] = useState({ visible: false, thumbPct: 100, topPct: 0 });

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

  useLayoutEffect(() => {
    const el = activeRef.current;
    if (!el) {
      setBarRect((prev) => (prev.ready ? { ...prev, ready: false, animate: false } : prev));
      hasMeasuredRef.current = false;
      prevRowsLenRef.current = rows.length;
      return;
    }
    const rowsReset = prevRowsLenRef.current !== rows.length;
    prevRowsLenRef.current = rows.length;
    const shouldAnimate = hasMeasuredRef.current && !rowsReset;
    hasMeasuredRef.current = true;
    setBarRect({
      top: el.offsetTop,
      height: el.offsetHeight,
      ready: true,
      animate: shouldAnimate,
    });
  }, [selectedIndex, rows.length]);

  useEffect(() => {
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
  }, [selectedIndex, rows.length, syncScrollbar]);

  if (rows.length === 0) {
    return (
      <div className="flex h-full items-center justify-center bg-white px-4 text-center text-[12px] font-semibold text-[#666d78]">
        {emptyText}
      </div>
    );
  }

  const selectedRowId = rows[selectedIndex]?.id;
  const isBarBlinking = Boolean(blinkingRowId && selectedRowId === blinkingRowId);

  return (
    <div className="relative h-full w-full bg-white text-[#111111]">
      <div
        ref={listRef}
        onScroll={syncScrollbar}
        className={`ipod-scroll h-full w-full overflow-x-hidden overflow-y-auto ${
          scrollState.visible ? 'pr-[7px]' : ''
        }`}
      >
        <div className="relative">
          {barRect.ready && (
            <div
              aria-hidden="true"
              className={`ipod-aqua-selected ipod-aqua-slider pointer-events-none absolute right-0 left-0 top-0 z-0 ${
                barRect.animate ? '' : 'ipod-aqua-slider-instant'
              } ${isBarBlinking ? 'ipod-blink' : ''}`}
              style={{
                height: `${barRect.height}px`,
                transform: `translate3d(0, ${barRect.top}px, 0)`,
              }}
            />
          )}
          {rows.map((row, idx) => {
            const isSelected = idx === selectedIndex;
            const isBlinking = blinkingRowId === row.id;
            const hasJacket = row.artwork !== undefined || row.subtitle !== undefined;

            if (hasJacket) {
              return (
                <button
                  key={row.id}
                  ref={isSelected ? activeRef : null}
                  type="button"
                  onClick={() => onRowClick(idx)}
                  className={`relative z-10 flex h-[40px] w-full cursor-pointer items-center justify-between gap-2 bg-transparent px-2 text-left transition-colors duration-200 ease-out ${
                    isSelected
                      ? 'text-white [text-shadow:0_-1px_0_rgba(0,0,0,0.32)]'
                      : 'text-[#111111] hover:bg-zinc-50/80'
                  } ${isBlinking ? 'ipod-blink' : ''}`}
                >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <div className="h-[30px] w-[30px] shrink-0 overflow-hidden border border-zinc-300 bg-zinc-800">
                    {row.artwork && !brokenArts[row.artwork] ? (
                      <img
                        src={row.artwork}
                        alt={row.label}
                        className="h-full w-full object-cover"
                        loading="lazy"
                        onError={() =>
                          setBrokenArts((prev) => ({ ...prev, [row.artwork!]: true }))
                        }
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-zinc-300">
                        <MusicNotes size={13} weight="fill" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11.5px] font-bold leading-tight">{row.label}</p>
                    {row.subtitle && (
                      <p
                        className={`mt-0.5 truncate text-[9.5px] font-medium leading-tight ${
                          isSelected ? 'text-sky-100' : 'text-[#666d78]'
                        }`}
                      >
                        {row.subtitle}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {row.isNowPlaying && (
                    <SpeakerHigh
                      size={11}
                      weight="fill"
                      className={isSelected ? 'text-white' : 'text-[#1d6fe0]'}
                    />
                  )}
                  {row.subValue && (
                    <span
                      className={`max-w-[68px] truncate text-[9.5px] font-semibold tabular-nums ${
                        isSelected ? 'text-sky-100' : 'text-[#666d78]'
                      }`}
                    >
                      {row.subValue}
                    </span>
                  )}
                  {row.badgeText && (
                    <span
                      className="rounded-[2px] px-1 py-[0.5px] text-[8px] font-extrabold text-white"
                      style={{
                        backgroundColor: isSelected
                          ? 'rgba(255,255,255,0.28)'
                          : row.badgeColor || '#52525b',
                      }}
                    >
                      {row.badgeText}
                    </span>
                  )}
                  {row.hasArrow && (
                    <CaretRight
                      size={11}
                      weight="bold"
                      className={isSelected ? 'text-white' : 'text-[#888e96]'}
                    />
                  )}
                </div>
              </button>
            );
          }

          return (
            <button
              key={row.id}
              ref={isSelected ? activeRef : null}
              type="button"
              onClick={() => onRowClick(idx)}
              className={`relative z-10 flex h-[24px] w-full cursor-pointer items-center justify-between gap-1.5 bg-transparent px-2.5 text-left text-[12px] font-bold transition-colors duration-200 ease-out ${
                isSelected
                  ? 'text-white [text-shadow:0_-1px_0_rgba(0,0,0,0.32)]'
                  : 'text-[#111111] hover:bg-zinc-50/80'
              } ${isBlinking ? 'ipod-blink' : ''}`}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {row.badgeText && (
                  <span
                    className="shrink-0 rounded-[2px] px-1 py-[0.5px] text-[8px] font-extrabold text-white"
                    style={{
                      backgroundColor: isSelected
                        ? 'rgba(255,255,255,0.28)'
                        : row.badgeColor || '#52525b',
                    }}
                  >
                    {row.badgeText}
                  </span>
                )}
                <span className="truncate">{row.label}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {row.isNowPlaying && (
                  <SpeakerHigh
                    size={11}
                    weight="fill"
                    className={isSelected ? 'text-white' : 'text-[#1d6fe0]'}
                  />
                )}
                {row.subValue && (
                  <span
                    className={`max-w-[124px] truncate text-[10.5px] font-semibold ${
                      isSelected ? 'text-sky-100' : 'text-[#666d78]'
                    }`}
                  >
                    {row.subValue}
                  </span>
                )}
                {row.hasArrow && (
                  <CaretRight
                    size={11}
                    weight="bold"
                    className={isSelected ? 'text-white' : 'text-[#888e96]'}
                  />
                )}
              </div>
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

      {/* Authentic Quick-Scroll Initial Letter Overlay */}
      {quickScrollLetter && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-white/20 bg-black/75 text-2xl font-extrabold text-white shadow-xl backdrop-blur-xs">
            {quickScrollLetter}
          </div>
        </div>
      )}
    </div>
  );
};
