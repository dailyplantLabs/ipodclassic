import type { Playlist, Track } from '../types/music';

const STORAGE_YT_CLIENT_ID = 'ipod_yt_oauth_client_id';
const STORAGE_YT_TOKEN = 'ipod_yt_oauth_token';
const STORAGE_YT_STATE = 'ipod_yt_oauth_state';
const DEFAULT_YT_CLIENT_ID = (import.meta.env.VITE_YOUTUBE_CLIENT_ID || '').trim();

export interface StoredYouTubeAuth {
  accessToken: string;
  expiresAt: number;
  user: string | null;
}

export function getSavedYouTubeClientId(): string {
  try {
    return localStorage.getItem(STORAGE_YT_CLIENT_ID) || DEFAULT_YT_CLIENT_ID;
  } catch {
    return DEFAULT_YT_CLIENT_ID;
  }
}

export function saveYouTubeClientId(clientId: string): void {
  try {
    localStorage.setItem(STORAGE_YT_CLIENT_ID, clientId.trim());
  } catch {
    // ignore
  }
}

export function getSavedYouTubeAuth(): StoredYouTubeAuth | null {
  try {
    const raw = localStorage.getItem(STORAGE_YT_TOKEN);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredYouTubeAuth;
    if (!parsed.accessToken || parsed.expiresAt < Date.now() + 60_000) {
      localStorage.removeItem(STORAGE_YT_TOKEN);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearYouTubeAuth(): void {
  try {
    localStorage.removeItem(STORAGE_YT_TOKEN);
    sessionStorage.removeItem(STORAGE_YT_STATE);
  } catch {
    // ignore
  }
}

export function getYouTubeRedirectUri(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

function generateState(): string {
  const arr = new Uint8Array(12);
  crypto.getRandomValues(arr);
  const hex = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  return `yt_oauth_${hex}`;
}

function decodeHtmlEntities(str: string): string {
  const txt = document.createElement('textarea');
  txt.innerHTML = str;
  return txt.value;
}

export function startYouTubeOAuthLogin(clientId: string): void {
  const cleanId = clientId.trim();
  if (!cleanId) {
    throw new Error('Google OAuth Client ID를 입력해주세요.');
  }
  saveYouTubeClientId(cleanId);

  const state = generateState();
  try {
    sessionStorage.setItem(STORAGE_YT_STATE, state);
  } catch {
    // ignore
  }

  const params = new URLSearchParams({
    client_id: cleanId,
    redirect_uri: getYouTubeRedirectUri(),
    response_type: 'token',
    scope: 'https://www.googleapis.com/auth/youtube.readonly',
    include_granted_scopes: 'true',
    prompt: 'consent',
    state,
  });
  window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function handleYouTubeCallbackIfPresent(): Promise<StoredYouTubeAuth | null> {
  const hash = window.location.hash;
  if (!hash || hash.length < 2) return null;

  const params = new URLSearchParams(hash.slice(1));
  const state = params.get('state') || '';
  if (!state.startsWith('yt_oauth_')) return null;

  const accessToken = params.get('access_token');
  const error = params.get('error');
  const expiresIn = Number(params.get('expires_in') || '3600');

  // Clean OAuth fragment from URL bar immediately
  const cleanUrl = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  window.history.replaceState({}, '', cleanUrl);

  let savedState: string | null = null;
  try {
    savedState = sessionStorage.getItem(STORAGE_YT_STATE);
    sessionStorage.removeItem(STORAGE_YT_STATE);
  } catch {
    // ignore
  }

  if (error || !accessToken) {
    return null;
  }
  if (savedState && savedState !== state) {
    return null;
  }

  let user: string | null = null;
  try {
    const chResp = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (chResp.ok) {
      const chData = (await chResp.json()) as {
        items?: Array<{ snippet?: { title?: string } }>;
      };
      user = chData.items?.[0]?.snippet?.title || null;
    }
  } catch {
    // ignore optional profile fetch error
  }

  const stored: StoredYouTubeAuth = {
    accessToken,
    expiresAt: Date.now() + Math.max(300, expiresIn) * 1000,
    user,
  };
  try {
    localStorage.setItem(STORAGE_YT_TOKEN, JSON.stringify(stored));
  } catch {
    // ignore
  }
  return stored;
}

interface YouTubeSearchItem {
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

export async function searchYouTubeWithAccessToken(
  query: string,
  accessToken: string,
  limit = 15,
): Promise<Track[]> {
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoCategoryId: '10',
    maxResults: String(Math.min(25, Math.max(1, limit))),
    q: query.trim(),
  });
  const resp = await fetch(
    `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (resp.status === 401) {
    throw new Error('YT_AUTH_EXPIRED');
  }
  const data = (await resp.json()) as {
    items?: YouTubeSearchItem[];
    error?: { message?: string };
  };
  if (!resp.ok) {
    throw new Error(data.error?.message || 'YouTube OAuth 검색에 실패했습니다.');
  }
  const tracks: Track[] = [];
  for (const item of data.items || []) {
    const vid = item.id?.videoId;
    if (!vid || !/^[A-Za-z0-9_-]{11}$/.test(vid)) continue;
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

interface YouTubePlaylistItem {
  snippet?: {
    title?: string;
    videoOwnerChannelTitle?: string;
    channelTitle?: string;
    resourceId?: { videoId?: string };
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
}

async function fetchPlaylistTracks(
  accessToken: string,
  playlistId: string,
  albumName: string,
  maxResults: number,
): Promise<Track[]> {
  const params = new URLSearchParams({
    part: 'snippet',
    playlistId,
    maxResults: String(Math.min(50, maxResults)),
  });
  const resp = await fetch(
    `https://www.googleapis.com/youtube/v3/playlistItems?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (resp.status === 401) {
    throw new Error('YT_AUTH_EXPIRED');
  }
  if (!resp.ok) return [];
  const data = (await resp.json()) as { items?: YouTubePlaylistItem[] };
  const tracks: Track[] = [];
  for (const item of data.items || []) {
    const snip = item.snippet;
    const vid = snip?.resourceId?.videoId;
    const title = (snip?.title || '').trim();
    if (!vid || !/^[A-Za-z0-9_-]{11}$/.test(vid)) continue;
    if (title === 'Deleted video' || title === 'Private video' || !title) continue;
    tracks.push({
      id: `yt_${vid}`,
      service: 'youtube',
      title: decodeHtmlEntities(title),
      artist: decodeHtmlEntities(
        snip?.videoOwnerChannelTitle || snip?.channelTitle || 'YouTube Music',
      ),
      album: albumName,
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

export async function fetchYouTubeLibrary(
  accessToken: string,
): Promise<{ tracks: Track[]; playlists: Playlist[] }> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const trackMap = new Map<string, Track>();
  const playlists: Playlist[] = [];

  // 1. Liked Music / Videos ('LL')
  const likedTracks = await fetchPlaylistTracks(accessToken, 'LL', 'YouTube Liked Music', 40);
  if (likedTracks.length > 0) {
    for (const tr of likedTracks) {
      if (!trackMap.has(tr.id)) trackMap.set(tr.id, tr);
    }
    playlists.push({
      id: 'pl_yt_liked',
      name: 'YouTube Liked Music',
      service: 'youtube',
      trackIds: likedTracks.map((tr) => tr.id),
      createdAt: Date.now(),
    });
  }

  // 2. User's playlists (up to 15 playlists, 25 items each)
  const plResp = await fetch(
    'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=15',
    { headers },
  );
  if (plResp.status === 401) {
    throw new Error('YT_AUTH_EXPIRED');
  }
  if (plResp.ok) {
    const plData = (await plResp.json()) as {
      items?: Array<{ id?: string; snippet?: { title?: string } }>;
    };
    for (const pl of plData.items || []) {
      const pid = pl.id;
      const pname = decodeHtmlEntities(pl.snippet?.title || 'YouTube Playlist');
      if (!pid) continue;
      const items = await fetchPlaylistTracks(accessToken, pid, pname, 25);
      if (items.length === 0) continue;
      for (const tr of items) {
        if (!trackMap.has(tr.id)) trackMap.set(tr.id, tr);
      }
      playlists.push({
        id: `pl_yt_${pid}`,
        name: pname,
        service: 'youtube',
        trackIds: items.map((tr) => tr.id),
        createdAt: Date.now(),
      });
    }
  }

  return { tracks: Array.from(trackMap.values()), playlists };
}
