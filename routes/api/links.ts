import { defineHandler } from 'void';
import { and, db, eq, inArray } from 'void/db';
import { entries, links } from '@schema';
import { linkPair } from '../../src/model';

// 関連付けは記録の本文とは別に保存するので、編集中の記録の版（revision）には影響しない。
async function pair(req: {header(name: string): string | undefined; json(): Promise<any>}) {
  if (req.header('sec-fetch-site') === 'cross-site' || !req.header('content-type')?.startsWith('application/json')) return null;
  const body = await req.json().catch(() => null);
  const valid = (value: unknown): value is string => typeof value === 'string' && /^[a-z\d-]{20,80}$/.test(value);
  if (!body || !valid(body.a) || !valid(body.b) || body.a === body.b) return null;
  return linkPair(body.a, body.b);
}

export const POST = defineHandler(async c => {
  const ids = await pair(c.req);
  if (!ids) return c.json({error:'関連付けできませんでした。'}, 400);
  const found = await db.select({id:entries.id}).from(entries).where(inArray(entries.id, [ids.aId, ids.bId]));
  if (found.length !== 2) return c.json({error:'記録が見つかりません。ページを再読み込みしてください。'}, 404);
  await db.insert(links).values({...ids, createdAt:new Date().toISOString()}).onConflictDoNothing();
  return c.body(null, 204);
});

export const DELETE = defineHandler(async c => {
  const ids = await pair(c.req);
  if (!ids) return c.json({error:'関連付けを外せませんでした。'}, 400);
  await db.delete(links).where(and(eq(links.aId, ids.aId), eq(links.bId, ids.bId)));
  return c.body(null, 204);
});
