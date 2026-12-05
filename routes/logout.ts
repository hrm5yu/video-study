import { defineHandler } from 'void';
import { endSession, redirect } from '../src/session';

export const POST = defineHandler((c) => {
  if (c.req.header('sec-fetch-site') === 'cross-site') return c.text('このリクエストは受け付けられません。', 403);
  endSession(c);
  return redirect(c, '/login', 303);
});
