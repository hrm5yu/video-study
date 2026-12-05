import { defineHead } from 'void';

export const head = defineHead(() => ({
  title: '動画学習ノート',
  htmlAttrs: {lang: 'ja'},
  meta: [
    {name:'description',content:'動画を見ながら学びを記録し、小さな実践につなげるノート。'},
    {name:'viewport',content:'width=device-width, initial-scale=1, viewport-fit=cover'},
    {name:'theme-color',content:'#ecebe6'},
    {name:'apple-mobile-web-app-capable',content:'yes'},
    {name:'mobile-web-app-capable',content:'yes'},
    {name:'apple-mobile-web-app-status-bar-style',content:'default'},
    {name:'apple-mobile-web-app-title',content:'学習ノート'},
  ],
  link: [
    {rel:'preconnect',href:'https://fonts.googleapis.com'},
    {rel:'preconnect',href:'https://fonts.gstatic.com',crossorigin:''},
    {rel:'stylesheet',href:'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Noto+Sans+JP:wght@400;700&display=swap'},
    {rel:'manifest',href:'/manifest.webmanifest'},
    {rel:'icon',href:'/favicon.svg?v=3',type:'image/svg+xml'},
    {rel:'icon',href:'/icon-192.png?v=3',type:'image/png'},
    {rel:'apple-touch-icon',href:'/apple-touch-icon.png?v=3'},
  ],
}));
