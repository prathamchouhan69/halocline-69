import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { trackEvent } from '../lib/analytics';

export type ThemeMode = 'dark' | 'light' | 'classic' | 'system';
export type ResolvedTheme = 'dark' | 'light' | 'classic';
export type AccentId = 'neel' | 'cobalt' | 'indigo' | 'amber' | 'berry';
export type AppLang = 'en' | 'hi';

export interface UserProfile {
  displayName: string;
  avatarEmoji: string;
}

export const ACCENT_OPTIONS: Array<{ id: AccentId; label: string; darkSwatch: string; lightSwatch: string }> = [
  { id: 'neel', label: 'Indigo Sky', darkSwatch: '#5eb8ff', lightSwatch: '#0b4f8c' },
  { id: 'cobalt', label: 'Cobalt', darkSwatch: '#7aa7ff', lightSwatch: '#1b45a8' },
  { id: 'indigo', label: 'Iris', darkSwatch: '#b29eff', lightSwatch: '#4d36a8' },
  { id: 'amber', label: 'Brass', darkSwatch: '#f4b457', lightSwatch: '#8a4a00' },
  { id: 'berry', label: 'Vermilion', darkSwatch: '#ff84b2', lightSwatch: '#9e1c52' },
];

export const AVATAR_CHOICES = ['₹', 'ऋ', '⚡', '✦', '◎', '△', '◇', '◈', '☾', '☼'];

const THEME_MODE_KEY = 'neel_theme_mode_v1';
const LEGACY_THEME_MODE_KEY = 'rta_theme_mode_v2';
const LEGACY_THEME_KEY = 'rta_theme';
const ACCENT_KEY = 'neel_accent_v1';
const PROFILE_KEY = 'neel_profile_v1';
const LANG_KEY = 'neel_lang_v1';

interface ThemeContextValue {
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  accent: AccentId;
  lang: AppLang;
  profile: UserProfile;
  setThemeMode: (mode: ThemeMode) => void;
  setAccent: (accent: AccentId) => void;
  setLang: (lang: AppLang) => void;
  setProfile: (profile: UserProfile) => void;
  cycleThemeMode: () => void;
}

const DEFAULT_PROFILE: UserProfile = {
  displayName: 'ṚTA by KARM',
  avatarEmoji: '',
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function loadThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_MODE_KEY) || localStorage.getItem(LEGACY_THEME_MODE_KEY);
    if (v === 'dark' || v === 'light' || v === 'classic' || v === 'system') return v;
    const legacy = localStorage.getItem(LEGACY_THEME_KEY);
    if (legacy === 'day') return 'light';
  } catch {
    // Default dark-first
  }
  return 'dark';
}

function loadAccent(): AccentId {
  try {
    const raw = localStorage.getItem(ACCENT_KEY) || localStorage.getItem('rta_accent_v1');
    if (raw === 'neel' || raw === 'cobalt' || raw === 'indigo' || raw === 'amber' || raw === 'berry') {
      return raw;
    }
    if (raw === 'lavender') return 'indigo';
  } catch {
    // Default neel (Indigo Sky)
  }
  return 'neel';
}

function loadLang(): AppLang {
  try {
    const raw = localStorage.getItem(LANG_KEY);
    if (raw === 'en' || raw === 'hi') return raw;
  } catch {
    // Default UK English
  }
  return 'en';
}

function loadProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserProfile>;
      if (typeof parsed.displayName === 'string' && parsed.displayName.trim()) {
        return {
          displayName: parsed.displayName.trim().slice(0, 40),
          avatarEmoji: typeof parsed.avatarEmoji === 'string' ? parsed.avatarEmoji.slice(0, 8) : '',
        };
      }
    }
  } catch {
    // Default profile
  }
  return DEFAULT_PROFILE;
}

function getSystemTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => loadThemeMode());
  const [systemTheme, setSystemTheme] = useState<'dark' | 'light'>(() => getSystemTheme());
  const [accent, setAccentState] = useState<AccentId>(() => loadAccent());
  const [lang, setLangState] = useState<AppLang>(() => loadLang());
  const [profile, setProfileState] = useState<UserProfile>(() => loadProfile());

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = (e: MediaQueryListEvent) => setSystemTheme(e.matches ? 'light' : 'dark');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme: ResolvedTheme = themeMode === 'system' ? systemTheme : themeMode;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.dataset.accent = accent;
    root.lang = lang;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.classList.toggle('ledger-day', resolvedTheme === 'light');
    root.classList.toggle('ledger-classic', resolvedTheme === 'classic');

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute(
        'content',
        resolvedTheme === 'classic' ? '#f4efe4' : resolvedTheme === 'light' ? '#f3f6fa' : '#060b14',
      );
    }
  }, [resolvedTheme, accent, lang]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
    try {
      localStorage.setItem(THEME_MODE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
    trackEvent('theme_changed', { mode });
  }, []);

  const setAccent = useCallback((next: AccentId) => {
    setAccentState(next);
    try {
      localStorage.setItem(ACCENT_KEY, next);
    } catch {
      // Ignore storage errors
    }
    trackEvent('theme_changed', { accent: next });
  }, []);

  const setLang = useCallback((next: AppLang) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // Ignore storage errors
    }
    trackEvent('theme_changed', { lang: next });
  }, []);

  const setProfile = useCallback((next: UserProfile) => {
    const cleaned: UserProfile = {
      displayName: (next.displayName || 'ṚTA by KARM').trim().slice(0, 40),
      avatarEmoji: (next.avatarEmoji || '').slice(0, 8),
    };
    setProfileState(cleaned);
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(cleaned));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const cycleThemeMode = useCallback(() => {
    setThemeMode(
      themeMode === 'dark'
        ? 'light'
        : themeMode === 'light'
          ? 'classic'
          : themeMode === 'classic'
            ? 'system'
            : 'dark',
    );
  }, [themeMode, setThemeMode]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeMode,
      resolvedTheme,
      accent,
      lang,
      profile,
      setThemeMode,
      setAccent,
      setLang,
      setProfile,
      cycleThemeMode,
    }),
    [themeMode, resolvedTheme, accent, lang, profile, setThemeMode, setAccent, setLang, setProfile, cycleThemeMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
