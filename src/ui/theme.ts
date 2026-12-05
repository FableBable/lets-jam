// Light and dark themes with a choice of accent colour. Everything is plain CSS variables on <html>.
import { useEffect, useState } from 'react';

export type Mode = 'dark' | 'light' | 'system';
export type AccentId = 'mint' | 'pink' | 'blue' | 'amber' | 'violet';
export interface AppSettings { appearance: { mode: Mode; accent: AccentId } }

export const DEFAULT_SETTINGS: AppSettings = { appearance: { mode: 'dark', accent: 'mint' } };

export const ACCENTS: Record<AccentId, { name: string; dark: string; light: string }> = {
  mint: { name: 'Mint', dark: '#5fd39a', light: '#1f8a5b' },
  pink: { name: 'Pink', dark: '#f58bb8', light: '#b8336f' },
  blue: { name: 'Blue', dark: '#79b4ff', light: '#2563c9' },
  amber: { name: 'Amber', dark: '#f2b85b', light: '#9a6200' },
  violet: { name: 'Violet', dark: '#b7a1ff', light: '#6a49c8' },
};

export function normalizeSettings(saved: unknown): AppSettings {
  const a = (saved as Partial<AppSettings> | null)?.appearance;
  const mode: Mode = a?.mode === 'light' || a?.mode === 'system' ? a.mode : 'dark';
  const accent: AccentId = a?.accent && a.accent in ACCENTS ? a.accent : 'mint';
  return { appearance: { mode, accent } };
}

export function useSystemDark(): boolean {
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setDark(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return dark;
}

export function applyTheme(settings: AppSettings, systemDark: boolean): void {
  const { mode, accent } = settings.appearance;
  const dark = mode === 'system' ? systemDark : mode === 'dark';
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.setProperty('--ui-accent', ACCENTS[accent][dark ? 'dark' : 'light']);
}
