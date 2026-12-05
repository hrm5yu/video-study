import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { localeCookie, resolveLocale } from './i18n';
import { messages } from './messages';

export const requestLocale = (c: Context) => resolveLocale(getCookie(c, localeCookie), c.req.header('accept-language'));
/** サーバーが返す文言。リクエストの言語のカタログ。 */
export const requestMessages = (c: Context) => messages[requestLocale(c)];
