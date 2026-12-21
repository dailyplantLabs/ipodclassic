import React, { useEffect, useRef, useState } from 'react';
import { CaretRight, MusicNotes, SpeakerHigh } from '@phosphor-icons/react';
import type { StreamingService } from '../../types/music';
import { SERVICE_META } from '../../data/starterLibrary';

export interface ListMenuRow {
  id: string;
  label: string;
  subtitle?: string;
  artwork?: string;
  subValue?: string;
  service?: StreamingService;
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
  const [brokenArts, setBrokenArts] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const container = listRef.current;
    const el = activeRef.current;
    if (!container || !el) return;
    const elTop = el.offsetTop;
    const elBottom = elTop + el.offsetHeight;
    if (elTop < container.scrollTop) {
      container.scrollTop = elTop;
    } else if (elBottom > container.scrollTop + container.clientHeight) {
      container.scrollTop = elBottom - container.clientHeight;
    }
  }, [selectedIndex, rows.length]);

  if (rows.length === 0) {
    return (
      <div className="flex h-full items-center justify-center bg-white px-4 text-center text-[11.5px] font-medium text-zinc-500">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full bg-white text-zinc-900">
      <div ref={listRef} className="ipod-scroll h-full w-full overflow-x-hidden overflow-y-auto">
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
                className={`flex h-[42px] w-full cursor-pointer items-center justify-between gap-2 border-b border-zinc-100 px-2 text-left transition-colors ${
                  isSelected
                    ? 'ipod-aqua-selected border-transparent'
                    : 'text-zinc-900 hover:bg-zinc-50'
                } ${isBlinking ? 'ipod-blink' : ''}`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <div className="h-[32px] w-[32px] shrink-0 overflow-hidden rounded-[2px] border border-zinc-300/80 bg-zinc-800 shadow-xs">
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
                        <MusicNotes size={14} weight="fill" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11.5px] font-bold leading-tight">{row.label}</p>
                    {row.subtitle && (
                      <p
                        className={`mt-0.5 truncate text-[9.5px] font-medium leading-tight ${
                          isSelected ? 'text-sky-100' : 'text-zinc-500'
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
                      className={isSelected ? 'text-white' : 'text-sky-600'}
                    />
                  )}
                  {(row.badgeText || row.service) && (
                    <span
                      className="rounded px-1 py-[0.5px] text-[8px] font-extrabold text-white"
                      style={{
                        backgroundColor: isSelected
                          ? 'rgba(255,255,255,0.28)'
                          : row.badgeColor || (row.service ? SERVICE_META[row.service].color : '#52525b'),
                      }}
                    >
                      {row.badgeText || (row.service ? SERVICE_META[row.service].shortLabel : '')}
                    </span>
                  )}
                  {row.hasArrow && (
                    <CaretRight
                      size={11}
                      weight="bold"
                      className={isSelected ? 'text-white' : 'text-zinc-400'}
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
              className={`flex h-[26px] w-full cursor-pointer items-center justify-between gap-1.5 border-b border-zinc-100 px-2.5 text-left text-[12px] font-bold transition-colors ${
                isSelected ? 'ipod-aqua-selected border-transparent' : 'text-zinc-900 hover:bg-zinc-50'
              } ${isBlinking ? 'ipod-blink' : ''}`}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {(row.badgeText || row.service) && (
                  <span
                    className="shrink-0 rounded px-1 py-[0.5px] text-[8.5px] font-extrabold text-white"
                    style={{
                      backgroundColor: isSelected
                        ? 'rgba(255,255,255,0.28)'
                        : row.badgeColor || (row.service ? SERVICE_META[row.service].color : '#52525b'),
                    }}
                  >
                    {row.badgeText || (row.service ? SERVICE_META[row.service].shortLabel : '')}
                  </span>
                )}
                <span className="truncate">{row.label}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {row.isNowPlaying && (
                  <SpeakerHigh
                    size={11}
                    weight="fill"
                    className={isSelected ? 'text-white' : 'text-sky-600'}
                  />
                )}
                {row.subValue && (
                  <span
                    className={`max-w-[124px] truncate text-[10.5px] font-semibold ${
                      isSelected ? 'text-sky-100' : 'text-zinc-500'
                    }`}
                  >
                    {row.subValue}
                  </span>
                )}
                {row.hasArrow && (
                  <CaretRight
                    size={11}
                    weight="bold"
                    className={isSelected ? 'text-white' : 'text-zinc-400'}
                  />
                )}
              </div>
            </button>
          );
        })}
      </div>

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
