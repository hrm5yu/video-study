import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { localeCookie, localeFontHref } from './i18n';
import type { Locale } from './i18n';
import { messages } from './messages';
import type { Messages } from './messages';

type I18n = {locale: Locale; t: Messages; setLocale: (locale: Locale) => void};

const I18nContext = createContext<I18n | null>(null);

/** 表示中のページの言語に合わせる（title・lang・メタ情報・その言語の書体）。 */
function applyDocument(locale: Locale) {
  const t = messages[locale];
  document.documentElement.lang = locale;
  document.title = t.app.name;
  document.querySelector('meta[name="description"]')?.setAttribute('content', t.app.description);
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', t.app.shortName);
  const href = localeFontHref[locale];
  if (href && !document.querySelector(`link[href="${href}"]`)) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
  }
}

/** locale はサーバーが決めた最初の言語。切り替えは Cookie に保存し、再読み込みなしで画面を替える。 */
export function I18nProvider({locale: initial, children}: {locale: Locale; children: ReactNode}) {
  const [locale, setCurrent] = useState(initial);
  const setLocale = useCallback((next: Locale) => {
    document.cookie = `${localeCookie}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
    setCurrent(next);
    applyDocument(next);
  }, []);
  const value = useMemo(() => ({locale, t: messages[locale], setLocale}), [locale, setLocale]);
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n() {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}
