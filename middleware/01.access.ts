import { defineMiddleware } from 'void';
import { requestMessages } from '../src/requestLocale';
import { credentials, hasSession, redirect } from '../src/session';

// ログイン画面とホーム画面追加用のアイコンは、ログイン前でも取得できるようにする。
const open = new Set(['/login', '/logout', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png', '/favicon.svg']);

export default defineMiddleware(async (c, next) => {
  const path = c.req.path;
  if (path === '/__void' || path.startsWith('/__void/') || open.has(path)) return next();
  if (!credentials()) {
    if (import.meta.env.DEV) return next();
    return c.text(requestMessages(c).server.credentialsMissing, 503);
  }
  c.header('Cache-Control', 'private, no-store');
  if (await hasSession(c)) return next();
  if (path.startsWith('/api/')) return c.json({error:requestMessages(c).server.sessionExpired}, 401);
  const url = new URL(c.req.url);
  const target = url.pathname + url.search;
  return redirect(c, target === '/' ? '/login' : `/login?next=${encodeURIComponent(target)}`);
});
