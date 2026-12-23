import type { ColorMode, ResolvedColorMode, ShellSkin, ThemeSettings } from '../types/mail';

declare function GM_getValue<T>(key: string, defaultValue?: T): T;
declare function GM_setValue(key: string, value: unknown): void;

const STORAGE_KEY = 'seek_mail_site_theme_v3';
const VALID_SKINS: ReadonlySet<ShellSkin> = new Set(['apple-ui', 'modern-board', 'tg', 'claude-code']);
const VALID_MODES: ReadonlySet<ColorMode> = new Set(['auto', 'light', 'dark']);

export const DEFAULT_SETTINGS: ThemeSettings = {
  enabled: true,
  skin: 'apple-ui',
  colorMode: 'auto',
};

function readRaw(): string | null {
  try {
    if (typeof GM_getValue === 'function') {
      const stored = GM_getValue<string | null>(STORAGE_KEY, null);
      if (typeof stored === 'string' && stored) return stored;
    }
  } catch {
    // fall through to localStorage
  }
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeRaw(serialized: string): void {
  try {
    if (typeof GM_setValue === 'function') {
      GM_setValue(STORAGE_KEY, serialized);
    }
  } catch {
    // ignore outside userscript manager
  }
  try {
    localStorage.setItem(STORAGE_KEY, serialized);
  } catch {
    // ignore storage quota errors
  }
}

export function loadSettings(): ThemeSettings {
  const raw = readRaw();
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<ThemeSettings>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_SETTINGS.enabled,
      skin: parsed.skin && VALID_SKINS.has(parsed.skin) ? parsed.skin : DEFAULT_SETTINGS.skin,
      colorMode:
        parsed.colorMode && VALID_MODES.has(parsed.colorMode)
          ? parsed.colorMode
          : DEFAULT_SETTINGS.colorMode,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(next: ThemeSettings): void {
  writeRaw(JSON.stringify(next));
}

export function resolveColorMode(mode: ColorMode): ResolvedColorMode {
  if (mode === 'light' || mode === 'dark') return mode;
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}
