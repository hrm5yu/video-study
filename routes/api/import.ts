import { defineHandler } from 'void';
import { and, db, eq, inArray, sql } from 'void/db';
import { changes, entries, playlists } from '@schema';
import { maxImport, maxPlaylistVideos, newEntry, youtubePlaylistId, youtubeVideoId, youtubeWatchUrl } from '../../src/model';
import type { Entry } from '../../src/model';
import { requestMessages } from '../../src/requestLocale';

// D1 は1つのクエリに渡せる値が100個までなので、複数行の INSERT を小分けにする。
const chunk = <T>(items: T[], size: number) =>
  Array.from({length: Math.ceil(items.length / size)}, (_, index) => items.slice(index * size, (index + 1) * size));
const videoId = (value: unknown) => typeof value === 'string' && /^[\w-]{11}$/.test(value);

/**
 * 再生リストをカテゴリとして保存し、選んだ動画を並び順どおりの登録時刻で「未着手」の動画ノートとしてまとめて登録する。
 * 登録済みの動画は飛ばし、まだどの再生リストにも入っていなければこの再生リストに振り分ける。
 */
export const POST = defineHandler(async c => {
  const t = requestMessages(c);
  if (c.req.header('sec-fetch-site') === 'cross-site' || !c.req.header('content-type')?.startsWith('application/json')) {
    return c.json({error:t.server.rejected}, 415);
  }
  const body = await c.req.json().catch(() => null);
  const videos: unknown = body?.videos;
  const list: unknown = body?.playlist;
  if (!Array.isArray(videos) || videos.length > maxImport ||
      videos.some(video => !videoId(video?.id) || typeof video.title !== 'string')) {
    return c.json({error:t.server.checkVideos}, 400);
  }
  if (!list || typeof list !== 'object') return c.json({error:t.server.reloadPlaylist}, 400);
  const {id: playlistId, title: rawTitle, videoIds} = list as Record<string, unknown>;
  const playlistTitle = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  if (typeof playlistId !== 'string' || youtubePlaylistId(playlistId) !== playlistId || !Array.isArray(videoIds) ||
      !videoIds.length || videoIds.length > maxPlaylistVideos || !videoIds.every(videoId)) {
    return c.json({error:t.server.reloadPlaylist}, 400);
  }
  if (!playlistTitle || playlistTitle.length > 100) return c.json({error:t.server.categoryName}, 400);
  const order = [...new Set(videoIds as string[])];
  const now = new Date().toISOString();
  await db.insert(playlists).values({id:playlistId, title:playlistTitle, videoIds:order, createdAt:now, updatedAt:now})
    .onConflictDoUpdate({target:playlists.id, set:{title:playlistTitle, videoIds:order, updatedAt:now}});

  const notes = await db.select().from(entries).where(eq(entries.kind, 'note'));
  const known = new Map<string, Entry>(notes.map(note => [youtubeVideoId(note.data.url ?? ''), note] as const).filter(([id]) => id));
  const start = Date.now();
  const created: Entry[] = [];
  for (const video of videos as {id: string; title: string}[]) {
    if (known.has(video.id)) continue;
    const title = video.title.trim().slice(0, 200) || video.id;
    // 同じミリ秒にならないよう1件ずつずらし、登録順（＝次の動画の順）を再生リストの並びにそろえる。
    const updatedAt = new Date(start + created.length).toISOString();
    const entry: Entry = {...newEntry('note', {title, url:youtubeWatchUrl(video.id), playlist:playlistId}), revision:1, updatedAt};
    known.set(video.id, entry);
    created.push(entry);
  }
  // 以前に登録した動画のうち、まだ再生リストに入っていないものをこの再生リストに振り分ける（変更履歴にも残す）。
  const assigned = order.flatMap(id => {
    const note = known.get(id);
    return note && !note.data.playlist ? [note] : [];
  });
  const assignments = assigned.map(before => ({before, after: {
    id:before.id, kind:before.kind, data:{...before.data, playlist:playlistId}, review:before.review,
    revision:before.revision + 1, updatedAt:now,
  } satisfies Entry}));

  const statements = [
    ...chunk(created, 10).map(rows => db.insert(entries).values(rows)),
    ...chunk(assigned, 90).map(rows => db.update(entries).set({
      data: sql`json_set(${entries.data}, '$.playlist', ${playlistId})`,
      revision: sql`${entries.revision} + 1`,
      updatedAt: now,
    }).where(and(inArray(entries.id, rows.map(row => row.id)), sql`json_extract(${entries.data}, '$.playlist') is null`))),
    ...chunk([
      ...created.map(after => ({recordId:after.id, kind:after.kind, revision:1, at:after.updatedAt, before:null, after})),
      ...assignments.map(({before, after}) => ({recordId:after.id, kind:after.kind, revision:after.revision, at:now, before, after})),
    ], 12).map(rows => db.insert(changes).values(rows)),
  ];
  if (statements.length) await db.batch(statements as [typeof statements[number], ...typeof statements]);
  return {created, assigned: assigned.length, skipped: videos.length - created.length};
});
