import { defineHandler } from 'void';
import { and, db, eq, lt } from 'void/db';
import { changes, entries } from '@schema';
import { statuses } from '../../src/model';
import type { Entry } from '../../src/model';

export const POST = defineHandler(async c => {
  if (c.req.header('sec-fetch-site') === 'cross-site' || !c.req.header('content-type')?.startsWith('application/json')) {
    return c.body(null, 415);
  }
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body.id !== 'string' || !/^[a-z\d-]{20,80}$/.test(body.id) ||
      !Number.isSafeInteger(body.seconds) || body.seconds < 0 ||
      !Number.isSafeInteger(body.generation) || body.generation < 0 ||
      !Number.isSafeInteger(body.at) || body.at <= 0 || body.at > Date.now() + 60_000) return c.body(null, 400);
  // Older requests (including a closing tab) cannot overwrite a newer checkpoint or a manual edit.
  await db.update(entries).set({resumeSeconds:body.seconds, resumeAt:body.at}).where(and(
    eq(entries.id, body.id), eq(entries.kind, 'note'),
    eq(entries.resumeGeneration, body.generation), lt(entries.resumeAt, body.at),
  ));
  if (body.seconds === 0) return c.body(null, 204);

  // 再開位置が保存された「未着手」の動画は「視聴中」に進め、変更履歴にも残す。
  const [before] = await db.select().from(entries).where(eq(entries.id, body.id));
  if (before?.kind !== 'note' || before.data.status !== statuses[0] || before.resumeAt !== body.at) return c.body(null, 204);
  const after: Entry = {
    id:before.id, kind:'note', data:{...before.data, status:statuses[1]}, review:before.review,
    revision:before.revision + 1, updatedAt:new Date().toISOString(),
  };
  try {
    // 同時にノートが保存されて版が進んでいたら、変更履歴の一意制約で全体が取り消される。
    await db.batch([
      db.update(entries).set({data:after.data, revision:after.revision, updatedAt:after.updatedAt})
        .where(and(eq(entries.id, after.id), eq(entries.revision, before.revision))),
      db.insert(changes).values({recordId:after.id, kind:'note', at:after.updatedAt, revision:after.revision, before, after}),
    ]);
  } catch {
    return c.body(null, 204);
  }
  return c.json({revision:after.revision, status:statuses[1]});
});
