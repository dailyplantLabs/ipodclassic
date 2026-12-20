import React, { useState } from 'react';
import { Link as LinkIcon, MagnifyingGlass, X } from '@phosphor-icons/react';
import type { IPodTheme, Language } from '../../types/music';
import { getThemeTokens } from '../../theme/themeTokens';

interface KeyboardSearchPopupProps {
  open: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  theme: IPodTheme;
  lang: Language;
  query: string;
  onQueryChange: (q: string) => void;
  localMatchCount: number;
  onClose: () => void;
  onSubmitOnlineSearch: (q: string) => void;
  onSubmitLocalResults: () => void;
  onSubmitUrlImport: (url: string) => Promise<void>;
}

export const KeyboardSearchPopup: React.FC<KeyboardSearchPopupProps> = ({
  open,
  inputRef,
  theme,
  lang,
  query,
  onQueryChange,
  localMatchCount,
  onClose,
  onSubmitOnlineSearch,
  onSubmitLocalResults,
  onSubmitUrlImport,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tk = getThemeTokens(theme);
  const isKo = lang === 'ko';

  const trimmed = query.trim();
  const isUrl = /^https?:\/\//i.test(trimmed);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isUrl) {
      setBusy(true);
      try {
        await onSubmitUrlImport(trimmed);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : isKo
              ? 'URL 가져오기에 실패했습니다.'
              : 'Failed to import URL.',
        );
      } finally {
        setBusy(false);
      }
      return;
    }
    onSubmitOnlineSearch(trimmed || 'city pop');
  };

  return (
    <div
      className={
        open
          ? 'fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-12'
          : 'pointer-events-none fixed top-0 left-0 h-0 w-0 overflow-hidden opacity-0'
      }
      onClick={() => {
        if (open) onClose();
      }}
      aria-hidden={!open}
    >
      <div
        className="w-full max-w-md rounded-2xl border p-4 shadow-2xl"
        style={{
          backgroundColor: tk.hubBg,
          borderColor: tk.border,
          color: tk.text,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {isUrl ? (
              <LinkIcon size={15} weight="bold" style={{ color: tk.accent }} />
            ) : (
              <MagnifyingGlass size={15} weight="bold" style={{ color: tk.accent }} />
            )}
            <span className="text-xs font-bold" style={{ color: tk.text }}>
              {isUrl
                ? isKo
                  ? 'URL 바로 가져오기'
                  : 'Import URL'
                : isKo
                  ? '검색 및 URL 입력'
                  : 'Search or Paste URL'}
            </span>
          </div>
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={onClose}
            className="cursor-pointer rounded-full p-1 transition-opacity hover:opacity-75"
            style={{ backgroundColor: tk.pillBg, color: tk.textMuted }}
            aria-label="Close keyboard input"
          >
            <X size={14} weight="bold" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
          <div
            className="flex items-center gap-2 rounded-xl border px-3 py-2.5"
            style={{ backgroundColor: tk.inputBg, borderColor: tk.accentBorder }}
          >
            <input
              ref={inputRef}
              type="text"
              inputMode="search"
              enterKeyHint={isUrl ? 'go' : 'search'}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              tabIndex={open ? 0 : -1}
              value={query}
              onChange={(e) => {
                setError(null);
                onQueryChange(e.target.value);
              }}
              placeholder={
                isKo
                  ? '곡명, 아티스트 또는 스트리밍 URL...'
                  : 'Song, artist, or streaming URL...'
              }
              className="w-full bg-transparent text-sm focus:outline-none"
              style={{ color: tk.text }}
            />
            {query && (
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={() => {
                  onQueryChange('');
                  setError(null);
                  inputRef.current?.focus();
                }}
                className="shrink-0 cursor-pointer rounded-full p-0.5"
                style={{ backgroundColor: tk.pillBg, color: tk.textMuted }}
                aria-label="Clear search query"
              >
                <X size={12} weight="bold" />
              </button>
            )}
          </div>

          {error && (
            <p
              className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium"
              style={{
                backgroundColor: tk.isLight ? 'rgba(225,29,72,0.08)' : 'rgba(225,29,72,0.16)',
                color: tk.isLight ? '#be123c' : '#fecdd3',
              }}
            >
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              tabIndex={open ? 0 : -1}
              disabled={busy}
              className="flex-1 cursor-pointer rounded-xl py-2.5 text-xs font-bold transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: tk.buttonBg, color: tk.buttonText }}
            >
              {busy
                ? isKo
                  ? '가져오는 중...'
                  : 'Importing...'
                : isUrl
                  ? isKo
                    ? 'URL 바로 가져오기'
                    : 'Import URL'
                  : isKo
                    ? '스트리밍 검색'
                    : 'Search Streaming'}
            </button>
            {!isUrl && (
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                onClick={onSubmitLocalResults}
                className="shrink-0 cursor-pointer rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-opacity hover:opacity-85"
                style={{
                  borderColor: tk.border,
                  backgroundColor: tk.cardBg,
                  color: tk.text,
                }}
              >
                {isKo ? `iPod 보관함 (${localMatchCount})` : `iPod Library (${localMatchCount})`}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
