import React, { useEffect, useRef, useState } from 'react';
import type { StreamingService, Track } from '../../types/music';
import { SERVICE_META } from '../../data/starterLibrary';

export interface CoverFlowAlbum {
  key: string;
  album: string;
  artist: string;
  artwork: string;
  service?: StreamingService;
  tracks: Track[];
}

interface CoverFlowViewProps {
  albums: CoverFlowAlbum[];
  selectedIndex: number;
  flipped: boolean;
  flippedTrackIndex: number;
  onSelectAlbum: (idx: number) => void;
  onPlayTrack: (track: Track, albumTracks: Track[]) => void;
}

export const CoverFlowView: React.FC<CoverFlowViewProps> = ({
  albums,
  selectedIndex,
  flipped,
  flippedTrackIndex,
  onSelectAlbum,
  onPlayTrack,
}) => {
  const backListRef = useRef<HTMLDivElement>(null);
  const activeTrackRef = useRef<HTMLButtonElement>(null);
  const [brokenArts, setBrokenArts] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!flipped) return;
    const container = backListRef.current;
    const el = activeTrackRef.current;
    if (!container || !el) return;
    const elTop = el.offsetTop;
    const elBottom = elTop + el.offsetHeight;
    if (elTop < container.scrollTop) {
      container.scrollTop = elTop;
    } else if (elBottom > container.scrollTop + container.clientHeight) {
      container.scrollTop = elBottom - container.clientHeight;
    }
  }, [flipped, flippedTrackIndex, selectedIndex]);

  if (albums.length === 0) {
    return (
      <div className="flex h-full items-center justify-center bg-black text-[12px] text-zinc-400">
        No albums available
      </div>
    );
  }

  const activeAlbum = albums[Math.min(selectedIndex, albums.length - 1)];

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-[#1e1f24] via-[#070708] to-[#000000] text-white select-none">
      {/* 3D Album Carousel */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden"
        style={{ perspective: '680px' }}
      >
        {albums.map((alb, idx) => {
          const offset = idx - selectedIndex;
          if (Math.abs(offset) > 4) return null;

          const isCenter = offset === 0;
          const translateX = isCenter ? 0 : offset * 48 + (offset > 0 ? 34 : -34);
          const translateZ = isCenter ? 54 : -Math.abs(offset) * 18 - 16;
          const rotateY = isCenter ? (flipped ? 180 : 0) : offset > 0 ? -60 : 60;
          const zIndex = 40 - Math.abs(offset);

          return (
            <div
              key={alb.key}
              onClick={() => onSelectAlbum(idx)}
              className="absolute h-[116px] w-[116px] cursor-pointer transition-transform duration-300 ease-out"
              style={{
                transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg)`,
                transformStyle: 'preserve-3d',
                zIndex,
              }}
            >
              {/* Front Face (Album Art) */}
              <div
                className="coverflow-reflect absolute inset-0 overflow-hidden rounded-[2px] border border-white/25 bg-zinc-900 shadow-2xl"
                style={{ backfaceVisibility: 'hidden' }}
              >
                {alb.artwork && !brokenArts[alb.artwork] ? (
                  <img
                    src={alb.artwork}
                    alt={alb.album}
                    className="h-full w-full object-cover"
                    draggable={false}
                    onError={() =>
                      setBrokenArts((prev) => ({ ...prev, [alb.artwork]: true }))
                    }
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-700 to-zinc-900 p-2 text-center text-[10px] font-semibold">
                    {alb.album}
                  </div>
                )}
              </div>

              {/* Back Face (Tracklist Flip) */}
              {isCenter && (
                <div
                  ref={backListRef}
                  className="ipod-scroll absolute inset-0 overflow-y-auto rounded-[2px] border border-zinc-400/60 bg-white/95 text-zinc-900 shadow-2xl"
                  style={{
                    backfaceVisibility: 'hidden',
                    transform: 'rotateY(180deg)',
                  }}
                >
                  <div className="border-b border-zinc-200 bg-zinc-100 px-1.5 py-1 text-[8.5px] font-bold truncate">
                    {alb.album}
                  </div>
                  {alb.tracks.map((tr, tIdx) => (
                    <button
                      key={tr.id}
                      ref={tIdx === flippedTrackIndex ? activeTrackRef : null}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlayTrack(tr, alb.tracks);
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between px-1.5 py-1 text-left text-[9px] font-semibold ${
                        tIdx === flippedTrackIndex ? 'ipod-aqua-selected' : 'hover:bg-zinc-100'
                      }`}
                    >
                      <span className="truncate">{tr.title}</span>
                      <span
                        className="ml-1 shrink-0 rounded px-0.5 text-[7px] font-bold text-white"
                        style={{ backgroundColor: SERVICE_META[tr.service].color }}
                      >
                        {SERVICE_META[tr.service].shortLabel}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Album Metadata + Service Badge + Authentic Scroll Position Bar */}
      <div className="shrink-0 px-5 pb-2 text-center">
        <p className="truncate text-[11.5px] font-bold leading-tight text-white">
          {activeAlbum.album}
        </p>
        <div className="mt-0.5 flex items-center justify-center gap-1.5">
          {activeAlbum.service && (
            <span
              className="shrink-0 rounded px-1 py-[0.5px] text-[7.5px] font-extrabold text-white"
              style={{ backgroundColor: SERVICE_META[activeAlbum.service].color }}
            >
              {SERVICE_META[activeAlbum.service].shortLabel}
            </span>
          )}
          <p className="truncate text-[10px] font-medium text-zinc-400">
            {activeAlbum.artist}
          </p>
        </div>
        {albums.length > 1 && (
          <div className="relative mx-auto mt-1.5 h-[4px] w-[72%] overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full transition-all duration-150"
              style={{
                width: `${Math.max(14, Math.round(100 / albums.length))}%`,
                marginLeft: `${Math.round(
                  (Math.min(selectedIndex, albums.length - 1) / (albums.length - 1)) *
                    (100 - Math.max(14, Math.round(100 / albums.length))),
                )}%`,
                background: 'linear-gradient(180deg, #9ed0ff 0%, #2f85f0 100%)',
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
