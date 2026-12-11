import { applyTheme, defaultThemePreferences, type AccentPreset, type ThemeMode } from '@magpie-ui/react/theme';

export const appearanceModes = [
  { id: 'system', label: '跟随系统', englishLabel: 'System' },
  { id: 'light', label: '浅色', englishLabel: 'Light' },
  { id: 'dark', label: '深色', englishLabel: 'Dark' },
] as const satisfies readonly { id: ThemeMode; label: string; englishLabel: string }[];

export const appearanceAccents = [
  { id: 'green', label: '绿色（默认）', englishLabel: 'Green (default)' },
  { id: 'blue', label: '蓝色', englishLabel: 'Blue' },
  { id: 'teal', label: '青色', englishLabel: 'Teal' },
  { id: 'default', label: '靛蓝', englishLabel: 'Indigo' },
  { id: 'orange', label: '橙色', englishLabel: 'Orange' },
  { id: 'pink', label: '粉色', englishLabel: 'Pink' },
  { id: 'graphite', label: '石墨灰', englishLabel: 'Graphite' },
] as const satisfies readonly { id: AccentPreset; label: string; englishLabel: string }[];

interface AppearancePreferences {
  mode: ThemeMode;
  accent: AccentPreset;
}

const storageKeys = {
  mode: 'mifipanel.appearance.mode',
  accent: 'mifipanel.appearance.accent',
};
const color = window.matchMedia('(prefers-color-scheme: dark)');
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
const listeners = new Set<() => void>();

function readPreference<T extends string>(key: string, options: readonly { id: T }[], fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return options.find(({ id }) => id === saved)?.id ?? fallback;
  } catch {
    return fallback;
  }
}

let preferences: AppearancePreferences = {
  mode: readPreference(storageKeys.mode, appearanceModes, 'system'),
  accent: readPreference(storageKeys.accent, appearanceAccents, 'green'),
};

export function readAppearance(): Readonly<AppearancePreferences> {
  return preferences;
}

export function subscribeAppearance(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function syncAppearance() {
  const root = document.documentElement;
  applyTheme(root, { ...defaultThemePreferences, mode: preferences.mode, accent: { kind: 'preset', name: preferences.accent } }, {
    colorScheme: color.matches ? 'dark' : 'light',
    prefersReducedMotion: motion.matches,
  });
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColor) themeColor.content = getComputedStyle(root).getPropertyValue('--magpie-page-base').trim();
}

function applyPreferences(next: AppearancePreferences) {
  if (next.mode === preferences.mode && next.accent === preferences.accent) return;
  preferences = next;
  syncAppearance();
  listeners.forEach((listener) => listener());
}

export function updateAppearance<K extends keyof AppearancePreferences>(key: K, value: AppearancePreferences[K]) {
  applyPreferences({ ...preferences, [key]: value });
  try {
    localStorage.setItem(storageKeys[key], value);
  } catch {
    // Apply the choice for the current page even when storage is unavailable.
  }
}

export function initAppearance() {
  syncAppearance();
  color.addEventListener('change', syncAppearance);
  motion.addEventListener('change', syncAppearance);
  window.addEventListener('storage', (event) => {
    if (event.storageArea !== localStorage) return;
    const modeChanged = event.key === null || event.key === storageKeys.mode;
    const accentChanged = event.key === null || event.key === storageKeys.accent;
    applyPreferences({
      mode: modeChanged ? readPreference(storageKeys.mode, appearanceModes, 'system') : preferences.mode,
      accent: accentChanged ? readPreference(storageKeys.accent, appearanceAccents, 'green') : preferences.accent,
    });
  });
}
