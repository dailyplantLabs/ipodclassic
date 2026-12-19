import React, { useEffect, useRef } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import type { Track } from '../../types/music';
import { SERVICE_META } from '../../data/starterLibrary';

export const SEARCH_WHEEL_CHARS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  '␣', '⌫', '온라인 검색',
];

interface InScreenSearchViewProps {
  query: string;
  selectedIndex: number;
  matches: Track[];
  onPickCharIndex: (idx: number) => void;
  onPlayMatch: (track: Track, list: Track[]) => void;
}

export const InScreenSearchView: React.FC<InScreenSearchViewProps> = ({
  query,
  selectedIndex,
  matches,
  onPickCharIndex,
  onPlayMatch,
}) => {
  const activeCharRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    activeCharRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [selectedIndex]);

  return (
    <div className="flex h-full flex-col bg-white text-zinc-900">
      {/* Top classic iPod search input readout */}
      <div className="flex items-center justify-between border-b border-zinc-300 bg-gradient-to-b from-zinc-50 to-zinc-100 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-bold text-zinc-900">
          <MagnifyingGlass size={12} weight="bold" className="shrink-0 text-sky-600" />
          <span className="truncate">{query || ''}</span>
          <span className="ipod-caret inline-block h-[13px] w-[1.5px] bg-sky-600" />
        </div>
        <span className="shrink-0 pl-2 text-[10px] font-semibold text-zinc-500">
          {matches.length}
        </span>
      </div>

      {/* Live filtered library tracks */}
      <div className="ipod-scroll flex-1 overflow-y-auto bg-white">
        {matches.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-3 text-center text-[10.5px] text-zinc-500">
            <p className="font-semibold">일치하는 로컬 곡 없음</p>
            <p className="mt-0.5 text-[9.5px]">휠 끝의 &lsquo;온라인 검색&rsquo;으로 찾아보세요.</p>
          </div>
        ) : (
          matches.slice(0, 20).map((tr) => (
            <button
              key={tr.id}
              type="button"
              onClick={() => onPlayMatch(tr, matches)}
              className="flex h-[25px] w-full cursor-pointer items-center justify-between gap-1.5 border-b border-zinc-100 px-2.5 text-left text-[11px] font-bold text-zinc-800 hover:bg-sky-50"
            >
              <span className="truncate">{tr.title}</span>
              <span
                className="shrink-0 rounded px-1 py-[0.5px] text-[8px] font-extrabold text-white"
                style={{ backgroundColor: SERVICE_META[tr.service].color }}
              >
                {SERVICE_META[tr.service].shortLabel}
              </span>
            </button>
          ))
        )}
      </div>

      {/* Bottom authentic horizontal Click Wheel letter picker */}
      <div className="shrink-0 border-t border-zinc-300 bg-gradient-to-b from-zinc-200 to-zinc-300 py-1.5">
        <div className="ipod-scroll flex items-center gap-1 overflow-x-auto px-2">
          {SEARCH_WHEEL_CHARS.map((ch, idx) => {
            const isSelected = idx === selectedIndex;
            const isWide = ch.length > 2;
            return (
              <button
                key={ch}
                ref={isSelected ? activeCharRef : null}
                type="button"
                onClick={() => onPickCharIndex(idx)}
                className={`shrink-0 cursor-pointer rounded-[4px] px-2 py-1 text-[11px] font-extrabold transition-colors ${
                  isSelected
                    ? 'ipod-aqua-selected shadow-xs'
                    : isWide
                      ? 'bg-zinc-100 text-sky-700'
                      : 'text-zinc-800 hover:bg-white/70'
                }`}
              >
                {ch}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
