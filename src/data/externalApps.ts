export interface ExternalMusicApp {
  id: string;
  label: string;
  shortLabel: string;
  packageName: string;
  webUrl: string;
  color: string;
}

export const EXTERNAL_MUSIC_APPS: ExternalMusicApp[] = [
  {
    id: 'youtube-music',
    label: 'YouTube Music',
    shortLabel: 'YT',
    packageName: 'com.google.android.apps.youtube.music',
    webUrl: 'https://music.youtube.com/',
    color: '#e11d48',
  },
  {
    id: 'spotify',
    label: 'Spotify',
    shortLabel: 'SP',
    packageName: 'com.spotify.music',
    webUrl: 'https://open.spotify.com/',
    color: '#16a34a',
  },
  {
    id: 'melon',
    label: '멜론',
    shortLabel: 'ML',
    packageName: 'com.iloen.melon',
    webUrl: 'https://www.melon.com/',
    color: '#00cd3c',
  },
  {
    id: 'genie',
    label: '지니',
    shortLabel: 'GN',
    packageName: 'com.ktmusic.geniemusic',
    webUrl: 'https://www.genie.co.kr/',
    color: '#0ea5e9',
  },
  {
    id: 'flo',
    label: 'FLO',
    shortLabel: 'FL',
    packageName: 'skplanet.musicmate',
    webUrl: 'https://www.music-flo.com/',
    color: '#4f46e5',
  },
  {
    id: 'vibe',
    label: 'VIBE',
    shortLabel: 'VB',
    packageName: 'com.naver.vibe',
    webUrl: 'https://vibe.naver.com/',
    color: '#ec4899',
  },
  {
    id: 'bugs',
    label: '벅스',
    shortLabel: 'BG',
    packageName: 'com.neowiz.android.bugs',
    webUrl: 'https://music.bugs.co.kr/',
    color: '#f97316',
  },
  {
    id: 'apple-music',
    label: 'Apple Music',
    shortLabel: 'AM',
    packageName: 'com.apple.android.music',
    webUrl: 'https://music.apple.com/',
    color: '#f43f5e',
  },
  {
    id: 'soundcloud',
    label: 'SoundCloud',
    shortLabel: 'SC',
    packageName: 'com.soundcloud.android',
    webUrl: 'https://soundcloud.com/',
    color: '#ea580c',
  },
];

export function findExternalAppByPackage(pkg: string | null | undefined): ExternalMusicApp | undefined {
  if (!pkg) return undefined;
  const lower = pkg.toLowerCase();
  return EXTERNAL_MUSIC_APPS.find((app) => app.packageName.toLowerCase() === lower);
}

export function mapPackageToColor(pkg: string | null | undefined): string {
  const found = findExternalAppByPackage(pkg);
  if (found) return found.color;
  return '#0f766e';
}
