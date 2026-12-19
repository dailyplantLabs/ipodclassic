import type { Playlist, Track } from '../types/music';

const STORAGE_CLIENT_ID = 'ipod_spotify_client_id';
const STORAGE_VERIFIER = 'ipod_spotify_pkce_verifier';
const STORAGE_TOKEN = 'ipod_spotify_token';

export interface StoredSpotifyAuth {
  accessToken: string;
  expiresAt: number;
  user: string | null;
}

export function getSavedSpotifyClientId(): string {
  return localStorage.getItem(STORAGE_CLIENT_ID) || '';
}

export function saveSpotifyClientId(clientId: string): void {
  localStorage.setItem(STORAGE_CLIENT_ID, clientId.trim());
}

export function getSavedSpotifyAuth(): StoredSpotifyAuth | null {
  try {
    const raw = localStorage.getItem(STORAGE_TOKEN);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSpotifyAuth;
    if (!parsed.accessToken || parsed.expiresAt < Date.now() + 60_000) {
      localStorage.removeItem(STORAGE_TOKEN);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearSpotifyAuth(): void {
  localStorage.removeItem(STORAGE_TOKEN);
  sessionStorage.removeItem(STORAGE_VERIFIER);
}

function generateRandomString(length: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  return Array.from(array, (b) => chars[b % chars.length]).join('');
}

async function sha256Base64Url(plain: string): Promise<string> {
  const data = new TextEncoder().encode(plain);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function getRedirectUri(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

export async function startSpotifyPkceLogin(clientId: string): Promise<void> {
  const cleanId = clientId.trim();
  if (!cleanId) throw new Error('Spotify Client ID를 입력해주세요.');
  saveSpotifyClientId(cleanId);

  const verifier = generateRandomString(64);
  const challenge = await sha256Base64Url(verifier);
  sessionStorage.setItem(STORAGE_VERIFIER, verifier);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: cleanId,
    scope: 'user-read-private playlist-read-private playlist-read-collaborative',
    redirect_uri: getRedirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });
  window.location.href = `https://accounts.spotify.com/authorize?${params.toString()}`;
}

export async function handleSpotifyCallbackIfPresent(): Promise<StoredSpotifyAuth | null> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  if (error) {
    url.searchParams.delete('error');
    window.history.replaceState({}, '', url.toString());
    return null;
  }
  if (!code) return null;

  const clientId = getSavedSpotifyClientId();
  const verifier = sessionStorage.getItem(STORAGE_VERIFIER);
  if (!clientId || !verifier) return null;

  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: getRedirectUri(),
      code_verifier: verifier,
    }),
  });

  url.searchParams.delete('code');
  url.searchParams.delete('state');
  window.history.replaceState({}, '', url.toString());
  sessionStorage.removeItem(STORAGE_VERIFIER);

  if (!resp.ok) {
    throw new Error('Spotify 토큰 교환에 실패했습니다.');
  }
  const data = (await resp.json()) as { access_token: string; expires_in: number };
  let user: string | null = null;
  try {
    const meResp = await fetch('https://api.spotify.com/v1/me', {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    if (meResp.ok) {
      const me = (await meResp.json()) as { display_name?: string; id?: string };
      user = me.display_name || me.id || null;
    }
  } catch {
    // ignore
  }
  const auth: StoredSpotifyAuth = {
    accessToken: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
    user,
  };
  localStorage.setItem(STORAGE_TOKEN, JSON.stringify(auth));
  return auth;
}

export async function fetchSpotifyLibrary(
  accessToken: string,
): Promise<{ tracks: Track[]; playlists: Playlist[] }> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const plResp = await fetch('https://api.spotify.com/v1/me/playlists?limit=15', { headers });
  if (!plResp.ok) {
    throw new Error('Spotify 플레이리스트를 불러오지 못했습니다.');
  }
  const plData = (await plResp.json()) as {
    items?: Array<{ id: string; name: string; images?: Array<{ url: string }> }>;
  };

  const trackMap = new Map<string, Track>();
  const playlists: Playlist[] = [];

  for (const pl of plData.items || []) {
    const tracksResp = await fetch(
      `https://api.spotify.com/v1/playlists/${pl.id}/tracks?limit=30`,
      { headers },
    );
    if (!tracksResp.ok) continue;
    const tData = (await tracksResp.json()) as {
      items?: Array<{
        track?: {
          id: string;
          name: string;
          duration_ms: number;
          preview_url?: string | null;
          artists?: Array<{ name: string }>;
          album?: { name?: string; images?: Array<{ url: string }> };
          external_urls?: { spotify?: string };
        };
      }>;
    };
    const trackIds: string[] = [];
    for (const item of tData.items || []) {
      const tr = item.track;
      if (!tr || !tr.id) continue;
      const id = `sp_${tr.id}`;
      if (!trackMap.has(id)) {
        trackMap.set(id, {
          id,
          service: 'spotify',
          title: tr.name,
          artist: (tr.artists || []).map((a) => a.name).join(', ') || 'Spotify',
          album: tr.album?.name || pl.name,
          duration: Math.floor((tr.duration_ms || 0) / 1000),
          artwork: tr.album?.images?.[0]?.url || pl.images?.[0]?.url || '',
          sourceId: tr.id,
          sourceUrl: tr.external_urls?.spotify || `https://open.spotify.com/track/${tr.id}`,
          previewUrl: tr.preview_url || undefined,
        });
      }
      trackIds.push(id);
    }
    if (trackIds.length > 0) {
      playlists.push({
        id: `pl_sp_${pl.id}`,
        name: `Spotify · ${pl.name}`,
        service: 'spotify',
        trackIds,
        createdAt: Date.now(),
      });
    }
  }

  return { tracks: Array.from(trackMap.values()), playlists };
}
