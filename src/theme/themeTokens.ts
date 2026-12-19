import type { IPodTheme } from '../types/music';

export interface ThemeTokens {
  isLight: boolean;
  deskBg: string;
  headerBg: string;
  hubBg: string;
  hubSubtleBg: string;
  cardBg: string;
  cardHoverBg: string;
  inputBg: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  accentBorder: string;
  buttonBg: string;
  buttonText: string;
  pillBg: string;
  statusOkBg: string;
  statusOkText: string;
  statusInfoBg: string;
  statusInfoText: string;
}

export const THEME_TOKENS: Record<IPodTheme, ThemeTokens> = {
  silver: {
    isLight: true,
    deskBg: '#c4c8cf',
    headerBg: '#d4d7dc',
    hubBg: '#e9ebef',
    hubSubtleBg: '#dfe2e8',
    cardBg: '#f5f6f8',
    cardHoverBg: '#ffffff',
    inputBg: '#ffffff',
    border: 'rgba(24, 26, 31, 0.12)',
    text: '#181a1f',
    textMuted: '#525763',
    accent: '#1d70e0',
    accentSoft: 'rgba(29, 112, 224, 0.12)',
    accentText: '#1453a8',
    accentBorder: 'rgba(29, 112, 224, 0.3)',
    buttonBg: '#1d70e0',
    buttonText: '#ffffff',
    pillBg: 'rgba(24, 26, 31, 0.07)',
    statusOkBg: 'rgba(22, 163, 74, 0.14)',
    statusOkText: '#166534',
    statusInfoBg: 'rgba(29, 112, 224, 0.12)',
    statusInfoText: '#1453a8',
  },
  white: {
    isLight: true,
    deskBg: '#e5e8ed',
    headerBg: '#f4f5f7',
    hubBg: '#ffffff',
    hubSubtleBg: '#f4f5f7',
    cardBg: '#f4f5f7',
    cardHoverBg: '#eceef2',
    inputBg: '#ffffff',
    border: 'rgba(24, 24, 27, 0.11)',
    text: '#18181b',
    textMuted: '#52525b',
    accent: '#2563eb',
    accentSoft: 'rgba(37, 99, 235, 0.10)',
    accentText: '#1d4ed8',
    accentBorder: 'rgba(37, 99, 235, 0.28)',
    buttonBg: '#2563eb',
    buttonText: '#ffffff',
    pillBg: 'rgba(24, 24, 27, 0.06)',
    statusOkBg: 'rgba(22, 163, 74, 0.14)',
    statusOkText: '#166534',
    statusInfoBg: 'rgba(37, 99, 235, 0.11)',
    statusInfoText: '#1d4ed8',
  },
  black: {
    isLight: false,
    deskBg: '#111216',
    headerBg: '#181a1f',
    hubBg: '#1b1d21',
    hubSubtleBg: '#15171b',
    cardBg: '#24262b',
    cardHoverBg: '#2c2f36',
    inputBg: '#141519',
    border: 'rgba(255, 255, 255, 0.10)',
    text: '#f4f4f5',
    textMuted: '#a1a1aa',
    accent: '#3b82f6',
    accentSoft: 'rgba(59, 130, 246, 0.16)',
    accentText: '#93c5fd',
    accentBorder: 'rgba(59, 130, 246, 0.34)',
    buttonBg: '#2563eb',
    buttonText: '#ffffff',
    pillBg: 'rgba(255, 255, 255, 0.08)',
    statusOkBg: 'rgba(16, 185, 129, 0.16)',
    statusOkText: '#6ee7b7',
    statusInfoBg: 'rgba(59, 130, 246, 0.16)',
    statusInfoText: '#93c5fd',
  },
  u2: {
    isLight: false,
    deskBg: '#0b0c0e',
    headerBg: '#121316',
    hubBg: '#141518',
    hubSubtleBg: '#0e0f12',
    cardBg: '#1c1d21',
    cardHoverBg: '#25262c',
    inputBg: '#0e0f12',
    border: 'rgba(200, 20, 36, 0.24)',
    text: '#fafafa',
    textMuted: '#a1a1aa',
    accent: '#c81424',
    accentSoft: 'rgba(200, 20, 36, 0.18)',
    accentText: '#fca5a5',
    accentBorder: 'rgba(200, 20, 36, 0.38)',
    buttonBg: '#c81424',
    buttonText: '#ffffff',
    pillBg: 'rgba(255, 255, 255, 0.08)',
    statusOkBg: 'rgba(16, 185, 129, 0.16)',
    statusOkText: '#6ee7b7',
    statusInfoBg: 'rgba(200, 20, 36, 0.18)',
    statusInfoText: '#fca5a5',
  },
};

export function getThemeTokens(theme: IPodTheme): ThemeTokens {
  return THEME_TOKENS[theme] ?? THEME_TOKENS.silver;
}
