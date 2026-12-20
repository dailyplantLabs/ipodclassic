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
    id: 'radio_nightride_main',
    service: 'radio',
    title: 'Nightride FM',
    artist: 'Nightride FM',
    album: 'Synthwave & Outrun Live',
    duration: 0,
    artwork: makeRadioArt('Nightride FM', '#1e1b4b', '#be185d'),
    sourceId: 'nightride',
    sourceUrl: 'https://nightride.fm/',
    streamUrl: 'https://stream.nightride.fm/nightride.mp3',
  },
  {
    id: 'radio_nightride_chill',
    service: 'radio',
    title: 'Chillsynth FM',
    artist: 'Nightride FM',
    album: 'Chillwave & Lo-Fi Synth',
    duration: 0,
    artwork: makeRadioArt('Chillsynth FM', '#0f172a', '#0284c7'),
    sourceId: 'chillsynth',
    sourceUrl: 'https://nightride.fm/',
    streamUrl: 'https://stream.nightride.fm/chillsynth.mp3',
  },
  {
    id: 'radio_fip_main',
    service: 'radio',
    title: 'FIP Radio',
    artist: 'Radio France',
    album: 'Eclectic World & Indie',
    duration: 0,
    artwork: makeRadioArt('FIP Radio', '#3b2e5a', '#e11d48'),
    sourceId: 'fip',
    sourceUrl: 'https://www.radiofrance.fr/fip',
    streamUrl: 'https://icecast.radiofrance.fr/fip-midfi.mp3',
  },
  {
    id: 'radio_fip_jazz',
    service: 'radio',
    title: 'FIP Jazz',
    artist: 'Radio France',
    album: 'Smooth & Classic Jazz',
    duration: 0,
    artwork: makeRadioArt('FIP Jazz', '#111827', '#b45309'),
    sourceId: 'fipjazz',
    sourceUrl: 'https://www.radiofrance.fr/fip/radio-jazz',
    streamUrl: 'https://icecast.radiofrance.fr/fipjazz-midfi.mp3',
  },
  {
    id: 'radio_rp_mellow',
    service: 'radio',
    title: 'Radio Paradise Mellow',
    artist: 'Radio Paradise',
    album: 'Mellow Mix · Listener Supported',
    duration: 0,
    artwork: makeRadioArt('RP Mellow', '#0f766e', '#1e3a5f'),
    sourceId: 'rp_mellow',
    sourceUrl: 'https://radioparadise.com/',
    streamUrl: 'https://stream.radioparadise.com/mellow-128',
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
      'radio_nightride_main',
      'radio_nightride_chill',
      'radio_fip_main',
      'radio_fip_jazz',
      'radio_rp_mellow',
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
