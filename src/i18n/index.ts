import React, {createContext, type ReactNode, useCallback, useContext, useMemo, useState} from 'react';

import en from './en';
import ja from './ja';
import type {Locale, Messages} from './types';
import zhCN from './zh-CN';
import zhTW from './zh-TW';

/* ── locale dictionaries ── */
const dictionaries: Record<Locale, Messages> = {
    'zh-CN': zhCN,
    'zh-TW': zhTW,
    en,
    ja
};

/* ── localStorage key ── */
const STORAGE_KEY = 'dailytodo-locale';

/* ── helpers ── */
function loadLocale(): Locale {
    try {
        const v = localStorage.getItem(STORAGE_KEY);
        if (v && v in dictionaries) return v as Locale;
    } catch { /* ignore */
    }
    return 'zh-CN';
}

function saveLocale(l: Locale) {
    try {
        localStorage.setItem(STORAGE_KEY, l);
    } catch { /* ignore */
    }
}

/** The `t()` translation function type. */
export type TFunction = (key: string, params?: Record<string, string|number>) => string;

/* ── context ── */
interface I18nContextValue {
    locale: Locale;
    setLocale: (l: Locale) => void;
    t: TFunction;
}

const I18nContext = createContext<I18nContextValue|null>(null);

/* ── provider ── */
export function I18nProvider({children}: {children: ReactNode}) {
    const [locale, setLocaleState] = useState<Locale>(loadLocale);

    const setLocale = useCallback((l: Locale) => {
        saveLocale(l);
        setLocaleState(l);
    }, []);

    const t: TFunction = useCallback((key, params) => {
        const dict = dictionaries[locale] ?? dictionaries['zh-CN'];
        let   text = dict[key] ?? dictionaries['zh-CN'][key] ?? key;
        if (params) {
            for (const [k, v] of Object.entries(params)) {
                text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
            }
        }
        return text;
    }, [locale]);

    const value = useMemo(() => ({locale, setLocale, t}), [locale, setLocale, t]);

    return React.createElement(I18nContext.Provider, {value}, children);
}

/* ── hook ── */
export function useI18n(): I18nContextValue {
    const ctx = useContext(I18nContext);
    if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>');
    return ctx;
}

/* Re‐export types for convenience */
export type {Locale, Messages} from './types';

/** Available locale labels for the settings UI. */
export const localeLabels: Record<Locale, string> = {
    'zh-CN': '简体中文',
    'zh-TW': '繁體中文',
    en: 'English',
    ja: '日本語',
};

/** Ordered list of locales for iteration. */
export const localeList: Locale[] = ['zh-CN', 'zh-TW', 'en', 'ja'];
