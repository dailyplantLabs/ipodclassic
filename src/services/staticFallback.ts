import type { StreamingService, Track } from '../types/music';
import { STARTER_TRACKS } from '../data/starterLibrary';

const STORAGE_YT_API_KEY = 'ipod_youtube_api_key';

export function getSavedYouTubeApiKey(): string {
  try {
    return localStorage.getItem(STORAGE_YT_API_KEY) || '';
  } catch {
    return '';
  }
}

export function saveYouTubeApiKey(key: string): void {
  try {
    const clean = key.trim();
    if (clean) {
      localStorage.setItem(STORAGE_YT_API_KEY, clean);
    } else {
      localStorage.removeItem(STORAGE_YT_API_KEY);
    }
  } catch {
    // ignore
  }
}

interface ItunesResult {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  trackTimeMillis?: number;
  artworkUrl100?: string;
  trackViewUrl?: string;
  previewUrl?: string;
}

export async function searchAppleDirect(query: string, limit = 15): Promise<Track[]> {
  const q = query.trim();
  if (!q) return [];
  let results: ItunesResult[] = [];
  for (const country of ['KR', 'US']) {
    const params = new URLSearchParams({
      term: q,
      media: 'music',
      entity: 'song',
      limit: String(limit),
      country,
    });
    const resp = await fetch(`https://itunes.apple.com/search?${params.toString()}`);
    if (!resp.ok) continue;
    const data = (await resp.json()) as { results?: ItunesResult[] };
    if (data.results && data.results.length > 0) {
      results = data.results;
      break;
    }
  }
  return results
    .filter((item) => item.trackId)
    .map((item) => {
      const id = String(item.trackId);
      const art = (item.artworkUrl100 || '').replace('100x100bb', '600x600bb');
      return {
        id: `apple_${id}`,
        service: 'apple' as const,
        title: item.trackName || 'Untitled',
        artist: item.artistName || 'Apple Music',
        album: item.collectionName || 'Apple Music',
        duration: Math.floor((item.trackTimeMillis || 0) / 1000),
        artwork: art,
        sourceId: id,
        sourceUrl: item.trackViewUrl || '',
        previewUrl: item.previewUrl || '',
      };
    });
}

interface RadioBrowserStation {
  stationuuid?: string;
  name?: string;
  country?: string;
  tags?: string;
  favicon?: string;
  homepage?: string;
  url_resolved?: string;
  url?: string;
}

export async function searchRadioDirect(query: string, limit = 15): Promise<Track[]> {
  const q = query.trim();
  try {
    const params = new URLSearchParams({
      name: q,
      limit: String(limit),
      hidebroken: 'true',
      order: 'clickcount',
      reverse: 'true',
    });
    const resp = await fetch(
      `https://de1.api.radio-browser.info/json/stations/search?${params.toString()}`,
    );
    if (resp.ok) {
      const rows = (await resp.json()) as RadioBrowserStation[];
      const tracks: Track[] = [];
      for (const st of rows) {
        const streamUrl = st.url_resolved || st.url || '';
        if (!streamUrl.startsWith('http')) continue;
        const uid = st.stationuuid || `${Math.random().toString(36).slice(2, 10)}`;
        const tagLabel =
          (st.tags || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 2)
            .join(', ') || 'Live Radio';
        const cleanName = (st.name || 'Radio Station')
          .replace(/^[\s\-_|*•·:]+/, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 64);
        tracks.push({
          id: `radio_${uid.slice(0, 16)}`,
          service: 'radio',
          title: cleanName || 'Radio Station',
          artist: st.country || 'Live Stream',
          album: tagLabel,
          duration: 0,
          artwork: st.favicon || '',
          sourceId: uid,
          sourceUrl: st.homepage || streamUrl,
          streamUrl,
        });
      }
      if (tracks.length > 0) return tracks;
    }
  } catch {
    // Fallback to built-in SomaFM live stations
  }

  const qLow = q.toLowerCase();
  const builtIn = STARTER_TRACKS.filter((tr) => tr.service === 'radio');
  const matched = builtIn.filter(
    (st) =>
      !qLow ||
      st.title.toLowerCase().includes(qLow) ||
      st.artist.toLowerCase().includes(qLow) ||
      st.album.toLowerCase().includes(qLow),
  );
  return (matched.length > 0 ? matched : builtIn).slice(0, limit);
}

interface YouTubeApiSearchItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
}

function decodeHtmlEntities(str: string): string {
  const txt = document.createElement('textarea');
  txt.innerHTML = str;
  return txt.value;
}

export async function searchYouTubeWithApiKey(
  query: string,
  apiKey: string,
  limit = 15,
): Promise<Track[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('YouTube Data API 키를 입력해주세요.');
  }
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoCategoryId: '10',
    maxResults: String(Math.min(25, Math.max(1, limit))),
    q: query.trim(),
    key: cleanKey,
  });
  const resp = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`);
  const data = (await resp.json()) as {
    items?: YouTubeApiSearchItem[];
    error?: { message?: string };
  };
  if (!resp.ok) {
    throw new Error(data.error?.message || 'YouTube API 검색에 실패했습니다.');
  }
  const tracks: Track[] = [];
  for (const item of data.items || []) {
    const vid = item.id?.videoId;
    if (!vid) continue;
    const snip = item.snippet;
    tracks.push({
      id: `yt_${vid}`,
      service: 'youtube',
      title: decodeHtmlEntities(snip?.title || 'YouTube Track'),
      artist: decodeHtmlEntities(snip?.channelTitle || 'YouTube Music'),
      album: 'YouTube Music',
      duration: 0,
      artwork:
        snip?.thumbnails?.high?.url ||
        snip?.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
      sourceId: vid,
      sourceUrl: `https://music.youtube.com/watch?v=${vid}`,
    });
  }
  return tracks;
}

export async function importUrlDirect(rawUrl: string): Promise<{
  service: StreamingService;
  playlistName: string;
  tracks: Track[];
}> {
  const url = rawUrl.trim();
  const lower = url.toLowerCase();

  // YouTube / YouTube Music single video URL
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
    const match = url.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/);
    if (!match) {
      throw new Error(
        '웹 단독 모드에서는 YouTube 개별 곡 링크를 지원합니다. 플레이리스트는 로컬 서버(start_ipod.bat)에서 가져올 수 있습니다.',
      );
    }
    const videoId = match[1];
    let title = 'YouTube Music Track';
    let artist = 'YouTube Music';
    let artwork = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    try {
      const resp = await fetch(
        `https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`,
      );
      if (resp.ok) {
        const oe = (await resp.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        if (oe.title) title = oe.title;
        if (oe.author_name) artist = oe.author_name;
        if (oe.thumbnail_url) artwork = oe.thumbnail_url;
      }
    } catch {
      // Fallback to default YT thumbnail
    }
    return {
      service: 'youtube',
      playlistName: title,
      tracks: [
        {
          id: `yt_${videoId}`,
          service: 'youtube',
          title,
          artist,
          album: 'YouTube Music',
          duration: 0,
          artwork,
          sourceId: videoId,
          sourceUrl: `https://music.youtube.com/watch?v=${videoId}`,
        },
      ],
    };
  }

  // Apple Music track / album URL
  if (lower.includes('music.apple.com')) {
    let lookupId: string | null = null;
    try {
      const parsed = new URL(url);
      lookupId = parsed.searchParams.get('i');
      if (!lookupId) {
        const nums = parsed.pathname.match(/\/(\d{6,})/g);
        if (nums && nums.length > 0) {
          lookupId = nums[nums.length - 1].replace('/', '');
        }
      }
    } catch {
      // invalid url
    }
    if (!lookupId) {
      throw new Error('Apple Music URL에서 곡/앨범 ID를 찾을 수 없습니다.');
    }
    let results: ItunesResult[] = [];
    for (const country of ['KR', 'US']) {
      const resp = await fetch(
        `https://itunes.apple.com/lookup?id=${lookupId}&entity=song&country=${country}`,
      );
      if (!resp.ok) continue;
      const data = (await resp.json()) as { results?: ItunesResult[] };
      if (data.results && data.results.length > 0) {
        results = data.results;
        break;
      }
    }
    let playlistName = 'Apple Music';
    const tracks: Track[] = [];
    for (const item of results) {
      if (item.wrapperType === 'collection' && item.collectionName) {
        playlistName = item.collectionName;
        continue;
      }
      if ((item.wrapperType === 'track' || item.kind === 'song') && item.trackId) {
        const id = String(item.trackId);
        tracks.push({
          id: `apple_${id}`,
          service: 'apple',
          title: item.trackName || 'Untitled',
          artist: item.artistName || 'Apple Music',
          album: item.collectionName || playlistName,
          duration: Math.floor((item.trackTimeMillis || 0) / 1000),
          artwork: (item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
          sourceId: id,
          sourceUrl: item.trackViewUrl || url,
          previewUrl: item.previewUrl || '',
        });
      }
    }
    if (tracks.length === 0) {
      throw new Error('해당 Apple Music 항목의 트랙 정보를 찾지 못했습니다.');
    }
    if (playlistName === 'Apple Music' && tracks.length === 1) {
      playlistName = tracks[0].album;
    }
    return { service: 'apple', playlistName, tracks: tracks.slice(0, 50) };
  }

  // Spotify URL (noembed metadata import)
  if (lower.includes('spotify.com')) {
    const match = url.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist)\/([A-Za-z0-9]+)/);
    if (!match) {
      throw new Error('유효한 Spotify 트랙/앨범/플레이리스트 URL이 아닙니다.');
    }
    const spId = match[2];
    const resp = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(url)}`);
    if (!resp.ok) {
      throw new Error('Spotify 메타데이터를 가져오지 못했습니다.');
    }
    const oe = (await resp.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    const title = oe.title || 'Spotify Track';
    return {
      service: 'spotify',
      playlistName: title,
      tracks: [
        {
          id: `sp_${spId}`,
          service: 'spotify',
          title,
          artist: oe.author_name || 'Spotify',
          album: title,
          duration: 0,
          artwork: oe.thumbnail_url || '',
          sourceId: spId,
          sourceUrl: url,
        },
      ],
    };
  }

  if (lower.includes('soundcloud.com')) {
    throw new Error(
      'SoundCloud 스트리밍은 로컬 프록시 서버(start_ipod.bat)가 필요합니다.',
    );
  }

  throw new Error('YouTube Music, Apple Music, Spotify URL을 지원합니다.');
}
