import { create } from 'zustand';
import { en } from '@/i18n/locales/en';
import { fr } from '@/i18n/locales/fr';
import { ja } from '@/i18n/locales/ja';
import { zhHans } from '@/i18n/locales/zh-Hans';
import { zhHant } from '@/i18n/locales/zh-Hant';
import {
  LOCALE_OPTIONS,
  isEastAsianLocale,
  type I18nDictionary,
  type LocaleCode,
} from '@/i18n/types';
import { atmosphereBridge } from '@/lib/atmosphereBridge';

export { LOCALE_OPTIONS, isEastAsianLocale };
export type { I18nDictionary, LocaleCode };

const STORAGE_KEY = 'qiwu-locale';

export const DICTIONARIES: Record<LocaleCode, I18nDictionary> = {
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
  ja,
  en,
  fr,
};

export function normalizeLocaleTag(raw: string | null | undefined): LocaleCode | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase().replace(/_/g, '-');
  if (lower === 'zh-hans' || lower === 'zh-cn' || lower === 'zh-sg' || lower === 'zh' || lower === 'cn' || lower === 'sc') {
    return 'zh-Hans';
  }
  if (lower === 'zh-hant' || lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'tw' || lower === 'hk' || lower === 'tc') {
    return 'zh-Hant';
  }
  if (lower === 'ja' || lower.startsWith('ja-') || lower === 'jp') {
    return 'ja';
  }
  if (lower === 'fr' || lower.startsWith('fr-')) {
    return 'fr';
  }
  if (lower === 'en' || lower.startsWith('en-')) {
    return 'en';
  }
  return null;
}

export function detectInitialLocale(): LocaleCode {
  if (typeof window === 'undefined') return 'zh-Hans';

  // 1. URL query parameter (?lang=fr / ?lang=zh-Hant / ?lang=ja ...)
  try {
    const params = new URLSearchParams(window.location.search);
    const urlLocale = normalizeLocaleTag(params.get('lang'));
    if (urlLocale) return urlLocale;
  } catch {
    // ignore URL parse error
  }

  // 2. Persisted user choice in localStorage
  try {
    const stored = normalizeLocaleTag(window.localStorage.getItem(STORAGE_KEY));
    if (stored) return stored;
  } catch {
    // ignore storage restriction
  }

  // 3. Browser navigator.language smart detection
  if (typeof navigator !== 'undefined') {
    const candidates = Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
    for (const candidate of candidates) {
      const matched = normalizeLocaleTag(candidate);
      if (matched) return matched;
    }
  }

  return 'zh-Hans';
}

export function applyLocaleToDocument(locale: LocaleCode): void {
  if (typeof document === 'undefined') return;
  const dict = DICTIONARIES[locale];
  document.documentElement.lang = locale;
  document.documentElement.dataset.locale = locale;
  document.title = dict.meta.title;

  const metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (metaDesc) {
    metaDesc.content = dict.meta.description;
  }
}

interface LocaleStoreState {
  locale: LocaleCode;
  isTransitioning: boolean;
  setLocale: (next: LocaleCode) => void;
}

const initialLocale = detectInitialLocale();
atmosphereBridge.locale = initialLocale;
applyLocaleToDocument(initialLocale);

let transitionTimer: number | null = null;

export const useLocaleStore = create<LocaleStoreState>((set, get) => ({
  locale: initialLocale,
  isTransitioning: false,
  setLocale: (next) => {
    if (get().locale === next) return;

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('lang', next);
        window.history.replaceState({}, '', url.toString());
      } catch {
        // ignore history API errors
      }
    }

    atmosphereBridge.locale = next;
    applyLocaleToDocument(next);
    set({ locale: next, isTransitioning: true });

    if (typeof window !== 'undefined') {
      if (transitionTimer !== null) {
        window.clearTimeout(transitionTimer);
      }
      transitionTimer = window.setTimeout(() => {
        transitionTimer = null;
        set({ isTransitioning: false });
      }, 240);
    }
  },
}));

export function getDictionary(locale?: LocaleCode): I18nDictionary {
  const code = locale ?? useLocaleStore.getState().locale;
  return DICTIONARIES[code];
}

export function useI18n(): {
  locale: LocaleCode;
  t: I18nDictionary;
  isEastAsian: boolean;
  isTransitioning: boolean;
  setLocale: (next: LocaleCode) => void;
} {
  const locale = useLocaleStore((s) => s.locale);
  const isTransitioning = useLocaleStore((s) => s.isTransitioning);
  const setLocale = useLocaleStore((s) => s.setLocale);
  return {
    locale,
    t: DICTIONARIES[locale],
    isEastAsian: isEastAsianLocale(locale),
    isTransitioning,
    setLocale,
  };
}
