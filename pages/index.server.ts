import { defineHandler, defineHead } from 'void';
import type { InferProps } from 'void';
import { localeFontHref } from '../src/i18n';
import { messages } from '../src/messages';
import { requestLocale } from '../src/requestLocale';

export type Props = InferProps<typeof loader>;

export const loader = defineHandler((c) => {
  // 言語は Cookie と Accept-Language で決まるので、共有キャッシュには載せない。
  c.header('Vary', 'Cookie, Accept-Language');
  return {locale: requestLocale(c)};
});

export const head = defineHead<Props>((c, {locale}) => {
  const t = messages[locale];
  const font = localeFontHref[locale];
  return {
    title: t.app.name,
    htmlAttrs: {lang: locale},
    meta: [
      {name:'description',content:t.app.description},
      {name:'viewport',content:'width=device-width, initial-scale=1, viewport-fit=cover'},
      {name:'theme-color',content:'#ecebe6'},
      {name:'apple-mobile-web-app-capable',content:'yes'},
      {name:'mobile-web-app-capable',content:'yes'},
      {name:'apple-mobile-web-app-status-bar-style',content:'default'},
      {name:'apple-mobile-web-app-title',content:t.app.shortName},
    ],
    link: [
      {rel:'preconnect',href:'https://fonts.googleapis.com'},
      {rel:'preconnect',href:'https://fonts.gstatic.com',crossorigin:''},
      {rel:'stylesheet',href:'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Noto+Sans+JP:wght@400;700&display=swap'},
      ...(font ? [{rel:'stylesheet',href:font}] : []),
      {rel:'manifest',href:'/manifest.webmanifest'},
      {rel:'icon',href:'/favicon.svg?v=3',type:'image/svg+xml'},
      {rel:'icon',href:'/icon-192.png?v=3',type:'image/png'},
      {rel:'apple-touch-icon',href:'/apple-touch-icon.png?v=3'},
    ],
  };
});
