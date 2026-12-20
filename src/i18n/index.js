import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { translations } from './translations.js';

export const LANGUAGES = [
  { code: 'fr', label: 'Français' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'zh', label: '中文' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ar', label: 'العربية', dir: 'rtl' },
  { code: 'bn', label: 'বাংলা' },
  { code: 'pt', label: 'Português' },
  { code: 'ru', label: 'Русский' },
  { code: 'ur', label: 'اردو', dir: 'rtl' },
];

const PACKS = { zh: () => import('./packs/zh.js'), hi: () => import('./packs/hi.js'), ar: () => import('./packs/ar.js'), bn: () => import('./packs/bn.js'), pt: () => import('./packs/pt.js'), ru: () => import('./packs/ru.js'), ur: () => import('./packs/ur.js') };

export async function loadLanguage(lang) {
  if (PACKS[lang] && !translations[lang]) {
    translations[lang] = (await PACKS[lang]()).default;
  }
}

const STORAGE_KEY = 'lifys.lang';
const CODES = LANGUAGES.map((item) => item.code);

export function detectLanguage() {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (CODES.includes(stored)) {
      return stored;
    }
  } catch {
    // stockage indisponible : on retombe sur la langue du navigateur
  }

  const browser = (navigator.language || 'fr').slice(0, 2).toLowerCase();
  return CODES.includes(browser) ? browser : 'fr';
}

export function translate(lang, key, vars) {
  const text = lang === 'fr' ? key : translations[lang]?.[key] ?? translations.en?.[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (_match, name) => `${vars[name] ?? ''}`) : text;
}

const I18nContext = createContext({ lang: 'fr', setLang: () => {}, t: (key, vars) => translate('fr', key, vars) });

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(detectLanguage);
  const [, setLoaded] = useState(0);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = LANGUAGES.find((item) => item.code === lang)?.dir || 'ltr';
    loadLanguage(lang).then(() => setLoaded((n) => n + 1)).catch(() => {});
  }, [lang]);

  const setLang = useCallback((next) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignoré
    }
  }, []);

  const value = useMemo(() => ({ lang, setLang, t: (key, vars) => translate(lang, key, vars) }), [lang, setLang]);
  return createElement(I18nContext.Provider, { value }, children);
}

export function useI18n() {
  return useContext(I18nContext);
}

