import { useColorScheme } from 'react-native';
import { useSettings } from '../state/settings';

/**
 * "Kęs" visual identity: warm paper-white / deep graphite surfaces, a single
 * ember accent for energy, user-selectable macro colours.
 */
export interface Theme {
  dark: boolean;
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  textFaint: string;
  accent: string;
  accentText: string;
  danger: string;
  warning: string;
  warningBg: string;
  success: string;
  track: string;
  overlay: string;
}

export const light: Theme = {
  dark: false,
  bg: '#F5F4F0',
  surface: '#FFFFFF',
  surfaceAlt: '#EEEDE8',
  border: '#E3E1DA',
  text: '#15161A',
  textMuted: '#6B6E76',
  textFaint: '#A3A5AB',
  accent: '#FF5A36',
  accentText: '#FFFFFF',
  danger: '#E5484D',
  warning: '#B26B00',
  warningBg: '#FFF2D6',
  success: '#2E9E5B',
  track: '#ECEAE4',
  overlay: 'rgba(10,10,12,0.35)',
};

export const dark: Theme = {
  dark: true,
  bg: '#0C0D10',
  surface: '#17181D',
  surfaceAlt: '#202128',
  border: '#2A2B33',
  text: '#F4F4F6',
  textMuted: '#9A9CA5',
  textFaint: '#5E6069',
  accent: '#FF6A47',
  accentText: '#FFFFFF',
  danger: '#FF6369',
  warning: '#F5B544',
  warningBg: '#3A2C10',
  success: '#4CC38A',
  track: '#25262D',
  overlay: 'rgba(0,0,0,0.55)',
};

export const radius = { sm: 10, md: 16, lg: 22, xl: 28, pill: 999 };
export const space = (n: number) => n * 4;

export function useTheme(): Theme {
  const system = useColorScheme();
  const { settings } = useSettings();
  const mode = settings.theme === 'system' ? (system === 'dark' ? 'dark' : 'light') : settings.theme;
  return mode === 'dark' ? dark : light;
}
