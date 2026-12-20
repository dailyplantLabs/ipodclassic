import React, { useEffect, useRef } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import type { Language, Track } from '../../types/music';
import { SERVICE_META } from '../../data/starterLibrary';

export const SEARCH_WHEEL_CHARS = [
  '__kb__', '__results__', '__online__',
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  '␣', '⌫',
];

function getWheelLabel(token: string, lang: Language): string {
  if (token === '__kb__') return lang === 'ko' ? '키보드 입력' : 'Keyboard';
  if (token === '__results__') return lang === 'ko' ? '결과 보기' : 'Results';
  if (token === '__online__') return lang === 'ko' ? '온라인 검색' : 'Online';
  return token;
}

interface InScreenSearchViewProps {
  query: string;
  selectedIndex: number;
  matches: Track[];
  lang: Language;
  onPickCharIndex: (idx: number) => void;
  onPlayMatch: (track: Track, list: Track[]) => void;
}

export const InScreenSearchView: React.FC<InScreenSearchViewProps> = ({
  query,
  selectedIndex,
  matches,
  lang,
}) => {
  const stripRef = useRef<HTMLDivElement>(null);
  const activeCharRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const strip = stripRef.current;
    const el = activeCharRef.current;
    if (!strip || !el) return;
    const targetLeft = el.offsetLeft - strip.clientWidth / 2 + el.offsetWidth / 2;
    strip.scrollLeft = Math.max(0, targetLeft);
  }, [selectedIndex]);

  return (
    <div className="flex h-full flex-col bg-white text-zinc-900">
      {/* Top classic iPod search input readout */}
      <div className="flex items-center justify-between border-b border-zinc-300 bg-zinc-100 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-bold text-zinc-900">
          <MagnifyingGlass size={12} weight="bold" className="shrink-0 text-sky-600" />
          <span className="truncate">{query || ''}</span>
          <span className="ipod-caret inline-block h-[13px] w-[1.5px] bg-sky-600" />
        </div>
        <span className="shrink-0 pl-2 text-[10px] font-semibold text-zinc-500">
          {matches.length}
        </span>
      </div>

      {/* Live filtered library tracks (preview — use 'Results' via wheel to enter & play) */}
      <div className="ipod-scroll flex-1 overflow-x-hidden overflow-y-auto bg-white">
        {matches.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-3 text-center text-[10.5px] text-zinc-500">
            <p className="font-semibold">
              {lang === 'ko' ? '일치하는 로컬 곡 없음' : 'No matching local tracks'}
            </p>
            <p className="mt-0.5 text-[9.5px]">
              {lang === 'ko'
                ? '휠의 ‘온라인 검색’으로 스트리밍에서 찾아보세요.'
                : 'Select ‘Online’ on the wheel to search streaming.'}
            </p>
          </div>
        ) : (
          matches.slice(0, 20).map((tr) => (
            <div
              key={tr.id}
              className="flex h-[25px] w-full items-center justify-between gap-1.5 border-b border-zinc-100 px-2.5 text-left text-[11px] font-bold text-zinc-800"
            >
              <span className="truncate">{tr.title}</span>
              <span
                className="shrink-0 rounded px-1 py-[0.5px] text-[8px] font-extrabold text-white"
                style={{ backgroundColor: SERVICE_META[tr.service].color }}
              >
                {SERVICE_META[tr.service].shortLabel}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Bottom authentic horizontal Click Wheel letter picker */}
      <div className="shrink-0 border-t border-zinc-300 bg-zinc-200 pt-1.5 pb-1">
        <div ref={stripRef} className="ipod-scroll flex items-center gap-1 overflow-x-auto px-2">
          {SEARCH_WHEEL_CHARS.map((ch, idx) => {
            const isSelected = idx === selectedIndex;
            const label = getWheelLabel(ch, lang);
            const isWide = ch.startsWith('__');
            return (
              <div
                key={ch}
                ref={isSelected ? activeCharRef : null}
                className={`shrink-0 rounded-[4px] px-2 py-1 text-[11px] font-extrabold ${
                  isSelected
                    ? 'ipod-aqua-selected'
                    : isWide
                      ? 'bg-zinc-100 text-sky-700'
                      : 'text-zinc-800'
                }`}
              >
                {label}
              </div>
            );
          })}
        </div>
        <div className="mt-1 px-2 text-center text-[8.5px] font-semibold text-zinc-600">
          {lang === 'ko'
            ? '중앙 버튼: 선택/키보드 · 휠 회전: 이동'
            : 'Center: Select/Keyboard · Wheel: Move'}
        </div>
      </div>
    </div>
  );
};
