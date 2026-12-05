import type { Context } from 'hono';
import { defineHandler } from 'void';
import { credentials, hasSession, redirect, safeNext, sameText, startSession } from '../src/session';

const escape = (text: string) => text.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);

function page(next: string, error = '') {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#ecebe6">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="学習ノート">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/icon-192.png" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<title>ログイン | 動画学習ノート</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Noto+Sans+JP:wght@400;700&display=swap">
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px max(16px,env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));
  font-family:"Noto Sans JP","Yu Gothic UI",Meiryo,sans-serif;color:#282828;background:#ecebe6}
main{width:min(calc(100% - 10px),380px);background:#fbfbf9;border:1px solid #282828;padding:28px 22px 24px;box-shadow:10px 10px 0 #8fb0d4,10px 10px 0 1px #282828}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:24px}
.brand-icon{width:40px;height:40px;display:grid;place-items:center;border:1px solid #282828;font-family:"JetBrains Mono",monospace;box-shadow:4px 4px 0 #8fb0d4}
h1{margin:0;font-size:1.2rem}
.brand p{margin:2px 0 0;color:#66655f;font-family:"JetBrains Mono",monospace;font-size:.76rem}
.brand p::after{content:"_";animation:blink 1s steps(1) infinite}
@keyframes blink{50%{opacity:0}}
@media (prefers-reduced-motion:reduce){.brand p::after{animation:none}}
label{display:block;font-family:"JetBrains Mono","Noto Sans JP",monospace;font-size:.8rem;color:#66655f;margin:16px 0 6px}
input{width:100%;font:inherit;font-size:16px;min-height:46px;padding:10px 12px;border:1px solid #282828;border-radius:0;color:inherit;background:#fff}
input:focus{outline:2px solid #282828;outline-offset:2px}
button{width:100%;margin-top:24px;min-height:48px;font:inherit;font-weight:700;color:#fbfbf9;background:#282828;border:1px solid #282828;border-radius:0;cursor:pointer}
button:hover{box-shadow:3px 3px 0 #8fb0d4}
button:active{box-shadow:none;transform:translate(1px,1px)}
.error{margin:0 0 6px;padding:9px 12px;border:1px solid #a3332b;color:#8a2a23;font-size:.9rem}
.error::before{content:"[err] ";font-family:"JetBrains Mono",monospace}
.note{margin:18px 0 0;color:#66655f;font-size:.8rem;line-height:1.7}
.note::before{content:"// ";font-family:"JetBrains Mono",monospace}
</style>
</head>
<body>
<main>
  <div class="brand"><span class="brand-icon" aria-hidden="true">&gt;_</span><div><h1>動画学習ノート</h1><p>/login</p></div></div>
  ${error ? `<p class="error" role="alert">${escape(error)}</p>` : ''}
  <form method="post" action="/login">
    <input type="hidden" name="next" value="${escape(next)}">
    <label for="username">ユーザー名</label>
    <input id="username" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required>
    <label for="password">パスワード</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required>
    <button type="submit">ログイン</button>
  </form>
  <p class="note">一度ログインすると、この端末ではしばらく入力不要です。</p>
</main>
</body>
</html>`;
}

function html(c: Context, body: string, status: 200 | 401 = 200) {
  c.header('Cache-Control', 'no-store');
  c.header('X-Frame-Options', 'DENY');
  return c.html(body, status);
}

export const GET = defineHandler(async (c) => {
  const next = safeNext(c.req.query('next'));
  if (await hasSession(c)) return redirect(c, next);
  return html(c, page(next));
});

export const POST = defineHandler(async (c) => {
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  const text = (key: string) => typeof form[key] === 'string' ? form[key] as string : '';
  const next = safeNext(text('next'));
  const secret = credentials();
  if (!secret) return c.text('アクセス用の認証情報を設定してください。', 503);
  const [userOk, passOk] = await Promise.all([sameText(text('username').trim(), secret.username), sameText(text('password'), secret.password)]);
  if (!userOk || !passOk) {
    await new Promise(resolve => setTimeout(resolve, 800));
    return html(c, page(next, 'ユーザー名またはパスワードが違います。'), 401);
  }
  await startSession(c);
  return redirect(c, next, 303);
});
