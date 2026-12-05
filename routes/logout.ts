import { defineHandler } from 'void';
import { requestMessages } from '../src/requestLocale';
import { endSession, redirect } from '../src/session';

export const POST = defineHandler((c) => {
  if (c.req.header('sec-fetch-site') === 'cross-site') return c.text(requestMessages(c).server.rejected, 403);
  endSession(c);
  return redirect(c, '/login', 303);
});
