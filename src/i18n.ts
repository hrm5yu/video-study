export const locales = ['ja', 'en', 'zh', 'zh-Hant', 'ko'] as const;
export type Locale = typeof locales[number];

/** 言語の切り替えに出す名前。それぞれの言語で書く。 */
export const localeNames: Record<Locale, string> = {ja: '日本語', en: 'English', zh: '简体中文', 'zh-Hant': '繁體中文', ko: '한국어'};
/** Intl（日付・数値）に渡す言語タグ。 */
export const intlTag: Record<Locale, string> = {ja: 'ja-JP', en: 'en-US', zh: 'zh-CN', 'zh-Hant': 'zh-TW', ko: 'ko-KR'};
export const defaultLocale: Locale = 'ja';
export const localeCookie = 'lang';

const googleFonts = 'https://fonts.googleapis.com/css2?family=';
/** Noto Sans JP にない文字（ハングル）や、日本語の字形になってしまう中国語のために、その言語のときだけ読み込む書体。 */
export const localeFontHref: Partial<Record<Locale, string>> = {
  zh: googleFonts + 'Noto+Sans+SC:wght@400;700&display=swap',
  'zh-Hant': googleFonts + 'Noto+Sans+TC:wght@400;700&display=swap',
  ko: googleFonts + 'Noto+Sans+KR:wght@400;700&display=swap',
};

const isLocale = (value: string | undefined): value is Locale => locales.some(locale => locale === value);

/** 言語タグの先頭の言語。中国語は、繁体字の書体（Hant）か台湾・香港・マカオなら繁体字、ほかは簡体字にする。 */
function fromTag(tag: string): Locale | undefined {
  const [primary, ...rest] = tag.trim().toLowerCase().split('-');
  if (primary === 'zh') return rest.some(part => ['hant', 'tw', 'hk', 'mo'].includes(part)) && !rest.includes('hans') ? 'zh-Hant' : 'zh';
  return isLocale(primary) ? primary : undefined;
}

/** Cookie の値を優先し、なければ Accept-Language（q の大きい順）、どちらもなければ日本語。 */
export function resolveLocale(cookieValue: string | undefined, acceptLanguage: string | undefined): Locale {
  if (isLocale(cookieValue)) return cookieValue;
  const preferred = (acceptLanguage ?? '').split(',').map((part, index) => {
    const [tag, ...params] = part.split(';');
    const q = params.map(param => /^\s*q\s*=\s*([\d.]+)\s*$/i.exec(param)?.[1]).find(Boolean);
    return {tag, q: q === undefined ? 1 : Number(q), index};
  }).filter(item => item.q > 0).sort((a, b) => b.q - a.q || a.index - b.index);
  for (const {tag} of preferred) {
    const locale = fromTag(tag);
    if (locale) return locale;
  }
  return defaultLocale;
}
