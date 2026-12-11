import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';

export const languages = [
  { locale: 'zh-CN', name: '简体中文' },
  { locale: 'en', name: 'English' },
] as const;

export type Locale = typeof languages[number]['locale'];
export type Translate = (chinese: string, english: string) => string;

export class LocalizedError extends Error {
  constructor(chinese: string, readonly english: string) {
    super(chinese);
  }
}

export function localizeError(error: unknown, t: Translate, fallback: string): string {
  if (error instanceof LocalizedError) return t(error.message, error.english);
  return error instanceof Error ? error.message : fallback;
}

const preferenceKey = 'mifipanel.interface-language';

export function translate(locale: Locale, chinese: string, english: string) {
  return locale === 'en' ? english : chinese;
}

function readLocale(): Locale {
  try {
    return localStorage.getItem(preferenceKey) === 'en' ? 'en' : 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}

const LocaleContext = createContext<{
  locale: Locale;
  t: Translate;
  setLocale: (locale: Locale) => void;
}>({
  locale: 'zh-CN',
  t: (chinese) => chinese,
  setLocale: () => {},
});

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, updateLocale] = useState(readLocale);

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  function setLocale(value: Locale) {
    updateLocale(value);
    try {
      localStorage.setItem(preferenceKey, value);
    } catch {
      // The choice still applies to this open page if storage is unavailable.
    }
  }

  return (
    <LocaleContext.Provider value={{ locale, t: (zh, en) => translate(locale, zh, en), setLocale }}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale() {
  return useContext(LocaleContext);
}
