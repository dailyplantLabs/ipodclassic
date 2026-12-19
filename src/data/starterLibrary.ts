import type { Playlist, Track } from '../types/music';

function makeRadioArt(title: string, c1: string, c2: string): string {
  const safe = title.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
    </defs>
    <rect width="300" height="300" fill="url(#g)"/>
    <circle cx="150" cy="135" r="78" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2"/>
    <circle cx="150" cy="135" r="52" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="2"/>
    <circle cx="150" cy="135" r="18" fill="rgba(255,255,255,0.85)"/>
    <text x="150" y="252" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="22" font-weight="700" letter-spacing="-0.5">${safe}</text>
    <text x="150" y="274" text-anchor="middle" fill="rgba(255,255,255,0.72)" font-family="system-ui, sans-serif" font-size="11" font-weight="600" letter-spacing="2">LIVE RADIO</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const STARTER_TRACKS: Track[] = [
  {
    id: 'yt_rFZHOHl-L8A',
    service: 'youtube',
    title: 'lofi hip hop radio - beats to relax/study to',
    artist: 'Lofi Girl',
    album: 'YouTube Music Mix',
    duration: 0,
    artwork: 'https://i.ytimg.com/vi/rFZHOHl-L8A/hqdefault.jpg',
    sourceId: 'rFZHOHl-L8A',
    sourceUrl: 'https://music.youtube.com/watch?v=rFZHOHl-L8A',
  },
  {
    id: 'yt_4xDzrJKXOOY',
    service: 'youtube',
    title: 'synthwave radio - beats to chill/game to',
    artist: 'Lofi Girl',
    album: 'Midnight Synthwave',
    duration: 0,
    artwork: 'https://i.ytimg.com/vi/4xDzrJKXOOY/hqdefault.jpg',
    sourceId: '4xDzrJKXOOY',
    sourceUrl: 'https://music.youtube.com/watch?v=4xDzrJKXOOY',
  },
  {
    id: 'yt_fJ9rUzIMcZQ',
    service: 'youtube',
    title: 'Bohemian Rhapsody',
    artist: 'Queen',
    album: 'A Night at the Opera',
    duration: 355,
    artwork: 'https://i.ytimg.com/vi/fJ9rUzIMcZQ/hqdefault.jpg',
    sourceId: 'fJ9rUzIMcZQ',
    sourceUrl: 'https://music.youtube.com/watch?v=fJ9rUzIMcZQ',
  },
  {
    id: 'yt_5qap5aO4i9A',
    service: 'youtube',
    title: 'Plastic Love (City Pop Classic)',
    artist: 'Mariya Takeuchi',
    album: 'Variety (City Pop)',
    duration: 295,
    artwork: 'https://i.ytimg.com/vi/T_lC2O1oIew/hqdefault.jpg',
    sourceId: 'T_lC2O1oIew',
    sourceUrl: 'https://music.youtube.com/watch?v=T_lC2O1oIew',
  },
  {
    id: 'yt_FGBhQbmPwH8',
    service: 'youtube',
    title: 'One More Time',
    artist: 'Daft Punk',
    album: 'Discovery',
    duration: 320,
    artwork: 'https://i.ytimg.com/vi/FGBhQbmPwH8/hqdefault.jpg',
    sourceId: 'FGBhQbmPwH8',
    sourceUrl: 'https://music.youtube.com/watch?v=FGBhQbmPwH8',
  },
  {
    id: 'yt_FTQbiNvZqaY',
    service: 'youtube',
    title: 'Africa',
    artist: 'Toto',
    album: 'Toto IV',
    duration: 295,
    artwork: 'https://i.ytimg.com/vi/FTQbiNvZqaY/hqdefault.jpg',
    sourceId: 'FTQbiNvZqaY',
    sourceUrl: 'https://music.youtube.com/watch?v=FTQbiNvZqaY',
  },
  {
    id: 'yt_hTWKbfoikeg',
    service: 'youtube',
    title: 'Smells Like Teen Spirit',
    artist: 'Nirvana',
    album: 'Nevermind',
    duration: 301,
    artwork: 'https://i.ytimg.com/vi/hTWKbfoikeg/hqdefault.jpg',
    sourceId: 'hTWKbfoikeg',
    sourceUrl: 'https://music.youtube.com/watch?v=hTWKbfoikeg',
  },
  {
    id: 'yt_09R8_2nJtjg',
    service: 'youtube',
    title: 'Sugar',
    artist: 'Maroon 5',
    album: 'V',
    duration: 235,
    artwork: 'https://i.ytimg.com/vi/09R8_2nJtjg/hqdefault.jpg',
    sourceId: '09R8_2nJtjg',
    sourceUrl: 'https://music.youtube.com/watch?v=09R8_2nJtjg',
  },
  {
    id: 'radio_somafm_groovesalad',
    service: 'radio',
    title: 'Groove Salad',
    artist: 'SomaFM',
    album: 'Live Ambient & Downtempo',
    duration: 0,
    artwork: makeRadioArt('Groove Salad', '#0f766e', '#1e3a5f'),
    sourceId: 'groovesalad',
    sourceUrl: 'https://somafm.com/groovesalad/',
    streamUrl: 'https://ice2.somafm.com/groovesalad-128-mp3',
  },
  {
    id: 'radio_somafm_lush',
    service: 'radio',
    title: 'Lush',
    artist: 'SomaFM',
    album: 'Mellow Vocals & Chill',
    duration: 0,
    artwork: makeRadioArt('Lush', '#3b2e5a', '#7c3a67'),
    sourceId: 'lush',
    sourceUrl: 'https://somafm.com/lush/',
    streamUrl: 'https://ice2.somafm.com/lush-128-mp3',
  },
  {
    id: 'radio_somafm_dronezone',
    service: 'radio',
    title: 'Drone Zone',
    artist: 'SomaFM',
    album: 'Atmospheric Space Music',
    duration: 0,
    artwork: makeRadioArt('Drone Zone', '#111827', '#1e40af'),
    sourceId: 'dronezone',
    sourceUrl: 'https://somafm.com/dronezone/',
    streamUrl: 'https://ice2.somafm.com/dronezone-128-mp3',
  },
  {
    id: 'radio_somafm_beatblender',
    service: 'radio',
    title: 'Beat Blender',
    artist: 'SomaFM',
    album: 'Deep House & Beats',
    duration: 0,
    artwork: makeRadioArt('Beat Blender', '#1e293b', '#0ea5e9'),
    sourceId: 'beatblender',
    sourceUrl: 'https://somafm.com/beatblender/',
    streamUrl: 'https://ice2.somafm.com/beatblender-128-mp3',
  },
  {
    id: 'radio_somafm_secretagent',
    service: 'radio',
    title: 'Secret Agent',
    artist: 'SomaFM',
    album: 'Lounge & Spy Jazz',
    duration: 0,
    artwork: makeRadioArt('Secret Agent', '#18181b', '#b91c1c'),
    sourceId: 'secretagent',
    sourceUrl: 'https://somafm.com/secretagent/',
    streamUrl: 'https://ice2.somafm.com/secretagent-128-mp3',
  },
];

export const STARTER_PLAYLISTS: Playlist[] = [
  {
    id: 'pl_yt_mix',
    name: 'YouTube Music Mix',
    service: 'youtube',
    trackIds: [
      'yt_fJ9rUzIMcZQ',
      'yt_5qap5aO4i9A',
      'yt_FGBhQbmPwH8',
      'yt_FTQbiNvZqaY',
      'yt_hTWKbfoikeg',
      'yt_09R8_2nJtjg',
    ],
  },
  {
    id: 'pl_lofi_radio',
    name: 'Late Night Lo-Fi & Radio',
    service: 'mixed',
    trackIds: [
      'yt_rFZHOHl-L8A',
      'yt_4xDzrJKXOOY',
      'radio_somafm_groovesalad',
      'radio_somafm_lush',
      'radio_somafm_dronezone',
      'radio_somafm_beatblender',
      'radio_somafm_secretagent',
    ],
  },
  {
    id: 'pl_all_classics',
    name: 'All Classics',
    service: 'mixed',
    trackIds: STARTER_TRACKS.map((t) => t.id),
  },
];

export const SERVICE_META: Record<
  Track['service'],
  { label: string; shortLabel: string; color: string; badgeBg: string; badgeText: string }
> = {
  youtube: {
    label: 'YouTube Music',
    shortLabel: 'YT',
    color: '#ff2b2b',
    badgeBg: 'rgba(239, 68, 68, 0.16)',
    badgeText: '#fca5a5',
  },
  spotify: {
    label: 'Spotify',
    shortLabel: 'SP',
    color: '#1db954',
    badgeBg: 'rgba(29, 185, 84, 0.16)',
    badgeText: '#86efac',
  },
  soundcloud: {
    label: 'SoundCloud',
    shortLabel: 'SC',
    color: '#ff6a00',
    badgeBg: 'rgba(249, 115, 22, 0.16)',
    badgeText: '#fdba74',
  },
  apple: {
    label: 'Apple Music',
    shortLabel: 'AM',
    color: '#fa2d48',
    badgeBg: 'rgba(244, 63, 94, 0.16)',
    badgeText: '#fda4af',
  },
  radio: {
    label: 'Live Radio',
    shortLabel: 'LIVE',
    color: '#0ea5e9',
    badgeBg: 'rgba(14, 165, 233, 0.18)',
    badgeText: '#7dd3fc',
  },
  local: {
    label: 'Local File',
    shortLabel: 'LOC',
    color: '#a1a1aa',
    badgeBg: 'rgba(161, 161, 170, 0.16)',
    badgeText: '#e4e4e7',
  },
};
