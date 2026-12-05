import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { env } from 'void/env';

const COOKIE = 'study_session';
const DAY = 24 * 60 * 60;
// ブラウザが受け付ける Cookie の最長期限（約400日）。使うたびに延長する。
const LIFETIME = 400 * DAY;
const RENEW_AFTER = 30 * DAY;
const encoder = new TextEncoder();

export function credentials() {
  const username = env.APP_USERNAME ?? '';
  const password = env.APP_PASSWORD ?? '';
  return username && password ? {username, password} : null;
}

function base64url(bytes: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}

// パスワードを変えると署名鍵も変わり、発行済みのログイン状態はすべて無効になる。
async function sign(value: string, secret: {username:string;password:string}) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(`${secret.username}\0${secret.password}`), {name:'HMAC',hash:'SHA-256'}, false, ['sign']);
  return base64url(await crypto.subtle.sign('HMAC', key, encoder.encode(value)));
}

export async function sameText(a: string, b: string) {
  const [x, y] = await Promise.all([a, b].map(text => crypto.subtle.digest('SHA-256', encoder.encode(text))));
  const left = new Uint8Array(x), right = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

function secure(c: Context) {
  return new URL(c.req.url).protocol === 'https:';
}

export async function startSession(c: Context) {
  const secret = credentials();
  if (!secret) return;
  const expires = Math.floor(Date.now() / 1000) + LIFETIME;
  const payload = `v1.${expires}`;
  setCookie(c, COOKIE, `${payload}.${await sign(payload, secret)}`, {
    path: '/', httpOnly: true, secure: secure(c), sameSite: 'Lax', maxAge: LIFETIME,
  });
}

export function endSession(c: Context) {
  deleteCookie(c, COOKIE, {path:'/', secure: secure(c)});
}

/** 有効なログイン状態なら true。期限が近ければ延長する。 */
export async function hasSession(c: Context) {
  const secret = credentials();
  const cookie = getCookie(c, COOKIE);
  if (!secret || !cookie) return false;
  const [version, expires, signature] = cookie.split('.');
  const payload = `${version}.${expires}`;
  if (version !== 'v1' || !signature || !await sameText(signature, await sign(payload, secret))) return false;
  const remaining = Number(expires) - Math.floor(Date.now() / 1000);
  if (!(remaining > 0)) return false;
  if (remaining < LIFETIME - RENEW_AFTER) await startSession(c);
  return true;
}

/** ログイン後の戻り先。外部サイトへは飛ばさない。 */
export function safeNext(value: string | undefined | null) {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') && !value.startsWith('/login') ? value : '/';
}

/** 型付きルートに縛られないリダイレクト（戻り先は動的な値になるため）。 */
export function redirect(c: Context, to: string, status: 302 | 303 = 302) {
  c.header('Location', to);
  return c.body(null, status);
}
