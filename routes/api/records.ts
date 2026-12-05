import { defineHandler } from 'void';
import { db, desc, eq, and } from 'void/db';
import { changes, entries, links, playlists } from '@schema';
import { doneStates, fields, newEntry, reviewable, statuses, videoLink } from '../../src/model';
import { requestMessages } from '../../src/requestLocale';
import type { Entry, Field, Snapshot } from '../../src/model';

async function find(id: string) {
  return (await db.select().from(entries).where(eq(entries.id, id)))[0];
}

export const GET = defineHandler(async (c) => {
  c.header('Cache-Control', 'no-store');
  const [records, history, lists, pairs] = await db.batch([
    db.select().from(entries).orderBy(desc(entries.updatedAt)),
    db.select().from(changes).orderBy(desc(changes.id)),
    db.select().from(playlists).orderBy(playlists.createdAt),
    db.select().from(links).orderBy(links.createdAt),
  ]);
  const snapshot: Snapshot = {entries: records, changes: history, playlists: lists, links: pairs};
  return snapshot;
});

export const POST = defineHandler(async (c) => {
  const t = requestMessages(c);
  if (c.req.header('sec-fetch-site') === 'cross-site' || !c.req.header('content-type')?.startsWith('application/json')) {
    return c.json({error:t.server.rejected}, 415);
  }
  const body = await c.req.json().catch(() => null);
  const invalid = (error = t.server.invalidInput) => c.json({error}, 400);
  if (!body) return invalid();
  let input = body.entry;
  if (body.fromNext) {
    if (typeof body.fromNext !== 'string') return invalid();
    const note = await find(body.fromNext);
    const next = note?.data.next?.trim();
    if (note?.kind !== 'note' || !next) return invalid(t.server.needNext);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([note.id, next])));
    const id = 'next-' + Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2,'0')).join('');
    const existing = await find(id);
    if (existing) return existing;
    input = {...newEntry('task', {title:next.split('\n')[0].slice(0,200), body:next, noteId:note.id}), id};
  }
  const kind = input?.kind as Entry['kind'];
  if (!Object.hasOwn(fields, kind) || typeof input.id !== 'string' || !/^[a-z\d-]{20,80}$/.test(input.id)
      || !Number.isSafeInteger(input.revision) || input.revision < 0 || !input.data || !Array.isArray(input.review)) return invalid();
  const data: Entry['data'] = {};
  for (const field of fields[kind]) {
    const value = input.data[field];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > 30000) return invalid();
    data[field] = value;
  }
  data.title = data.title?.trim();
  if (!data.title || data.title.length > 200) return invalid(t.server.titleLength);
  const review = [...new Set<Field>(input.review)];
  if (review.some(field => !reviewable[kind].includes(field))) return invalid();
  const before = await find(input.id);
  const conflict = () => c.json({error:t.server.conflict}, 409);
  if ((before?.revision ?? 0) !== input.revision || (before && before.kind !== kind)) return conflict();
  if (kind === 'note') {
    if (!statuses.some(value => value === data.status)) return invalid();
    if (data.url && !videoLink({data} as Entry)) return invalid(t.server.urlScheme);
    if (data.time && !/^\d+(?::[0-5]\d){0,2}$/.test(data.time.trim())) return invalid(t.server.timeFormat);
    // 再開タイムスタンプを新しく入れた「未着手」の動画は、見始めたものとして「視聴中」にする。
    if (data.playlist && !(await db.select({id:playlists.id}).from(playlists).where(eq(playlists.id, data.playlist))).length) {
      return invalid(t.server.pickPlaylist);
    }
    if (!data.playlist) delete data.playlist;
    if (data.status === statuses[0] && data.time?.trim() && data.time !== (before?.data.time ?? '') && Number(data.time.replace(/:/g, '')) > 0) data.status = statuses[1];
  }
  if (kind === 'task' && !doneStates.some(value => value === data.done)) return invalid();
  if (data.noteId && (await find(data.noteId))?.kind !== 'note') return invalid(t.server.pickNote);
  const manualPosition = kind === 'note' && body.resetPlayback === true;
  if (before && !manualPosition && fields[kind].every(field => (data[field] ?? '') === (before.data[field] ?? '')) &&
      review.length === before.review.length && review.every(field => before.review.includes(field))) return before;
  const after: Entry = {id:input.id, kind, data, review, revision:input.revision+1, updatedAt:new Date().toISOString()};
  const resetPosition = before && (manualPosition || (before.data.url ?? '') !== (data.url ?? '') || (before.data.time ?? '') !== (data.time ?? ''));
  const positionReset = resetPosition ? {resumeSeconds:null, resumeAt:0, resumeGeneration:after.revision} : {};
  const audit = {recordId:after.id, kind, at:after.updatedAt, revision:after.revision, before:before ?? null, after};
  try {
    if (before) {
      await db.batch([
        db.update(entries).set({...after, ...positionReset}).where(and(eq(entries.id,after.id),eq(entries.revision,before.revision))),
        db.insert(changes).values(audit),
      ]);
    } else {
      await db.batch([db.insert(entries).values(after), db.insert(changes).values(audit)]);
    }
    return {...after, resumeSeconds:before?.resumeSeconds ?? null, resumeAt:before?.resumeAt ?? 0, resumeGeneration:before?.resumeGeneration ?? 0, ...positionReset};
  } catch (error) {
    const current = await find(after.id);
    if (body.fromNext && current) return current;
    if (current && current.revision !== input.revision) return conflict();
    throw error;
  }
});
