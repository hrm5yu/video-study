/** 保存する学習状態。画面の表示は src/messages の status で訳す。 */
export const statuses = ['未着手','視聴中','整理中','実践中','完了','復習待ち'] as const;
export type Status = typeof statuses[number];
/** 実践課題の状態として保存する値。 */
export const doneStates = ['未完了','完了'] as const;
export type Done = typeof doneStates[number];
export type Field = 'title' | 'url' | 'status' | 'watched' | 'time' | 'learned' | 'important' | 'interpretation' |
  'result' | 'obstacle' | 'next' | 'body' | 'playlist' | 'noteId' | 'done';
export const noteFields = ['learned','important','interpretation','result','obstacle','next'] as const;
export type Kind = 'note' | 'idea' | 'task';
// 種類を先頭に付けた文章から作った埋め込みを保存済みなので、この日本語は変えない（変えると全記録を作り直すことになる）。
const embeddingKind: Record<Kind, string> = {note:'動画ノート', idea:'アイデア', task:'実践課題'};
export const fields: Record<Kind, readonly Field[]> = {
  note: ['title','url','playlist','status','watched','time',...noteFields],
  idea: ['title','body','noteId'],
  task: ['title','body','noteId','done','result'],
};
export const reviewable: Record<Kind, readonly Field[]> = {
  note: noteFields, idea: ['body'], task: ['body','result'],
};
export const reviewMarks = (entry: Entry) => entry.review.filter(field => reviewable[entry.kind].includes(field));
export type PlaybackPosition = { resumeSeconds: number | null; resumeAt: number; resumeGeneration: number };
export type Entry = Partial<PlaybackPosition> & {
  id: string; kind: Kind; data: Partial<Record<Field, string>>; review: Field[]; revision: number; updatedAt: string;
};
export type Change = {
  id: number; recordId: string; kind: Kind; at: string; before: Entry | null; after: Entry;
};
/** カテゴリとして保存した YouTube の再生リスト。videoIds は最後に読み込んだときの並び順。 */
export type Playlist = { id: string; title: string; videoIds: string[]; createdAt: string; updatedAt: string };
/** 記録どうしの関連付け（向きなし。aId < bId）。 */
export type Link = { aId: string; bId: string; createdAt: string };
export type Snapshot = { entries: Entry[]; changes: Change[]; playlists: Playlist[]; links: Link[] };
/** 関連付けを保存するときの順序に並べる。 */
export const linkPair = (x: string, y: string) => x < y ? {aId:x, bId:y} : {aId:y, bId:x};
/** 関連候補。similar は本文の意味が近いもの（score は 0〜1）、mention は一方の本文にもう一方のタイトルが出てくるもの。 */
export type Suggestion = { id: string; reason: 'similar' | 'mention'; score?: number };
export type Related = { suggestions: Suggestion[]; pending: number; aiError?: string };

const textFields: readonly Field[] = ['title', ...noteFields, 'body'];
/** タイトル（withTitle のとき）と本文系の項目をつないだ文章。 */
export function recordText(entry: Entry, withTitle = true) {
  return textFields.filter(field => fields[entry.kind].includes(field) && (withTitle || field !== 'title'))
    .map(field => entry.data[field]?.trim()).filter(Boolean).join('\n');
}
/** 意味の近さを比べるときに使う文章。種類を先頭に付ける。 */
export function embeddingText(entry: Entry) {
  return (embeddingKind[entry.kind] + '\n' + recordText(entry)).slice(0, 4000);
}
/** 元の動画ノートの欄による、既存の関連付け（両向き）。 */
export function fieldRelations(entry: Entry, entries: Entry[]) {
  const ids = new Set([entry.data.noteId].filter((id): id is string => !!id));
  for (const other of entries) if (other.data.noteId === entry.id) ids.add(other.id);
  ids.delete(entry.id);
  return ids;
}
export function newEntry(kind: Kind, data: Entry['data'] = {}): Entry {
  const defaults: Entry['data'] = {};
  if (kind === 'note') defaults.status = statuses[0];
  if (kind === 'task') defaults.done = doneStates[0];
  return {id: crypto.randomUUID(), kind, data: {...defaults,...data}, review: [], revision: 0, updatedAt:''};
}
export function videoLink(entry: Entry) {
  try {
    const url = new URL(entry.data.url ?? '');
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    const time = entry.resumeSeconds != null ? String(entry.resumeSeconds) : (entry.data.time ?? '').trim();
    if (/^\d+(?::[0-5]\d){0,2}$/.test(time) && ['youtu.be','youtube.com','www.youtube.com','m.youtube.com','www.youtube-nocookie.com'].includes(url.hostname)) {
      url.searchParams.set('t', String(time.split(':').reduce((total, part) => total * 60 + Number(part), 0)));
    }
    return url.toString();
  } catch { return ''; }
}

const youtubeHosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'];
function youtubeUrl(link: string) {
  if (!URL.canParse(link)) return null;
  const url = new URL(link);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
  return url.hostname === 'youtu.be' || youtubeHosts.includes(url.hostname) ? url : null;
}
/** YouTube の動画URLから11文字の動画IDを取り出す。YouTube 以外や不正なURLは空文字。 */
export function youtubeVideoId(link: string) {
  const url = youtubeUrl(link);
  if (!url) return '';
  const id = url.hostname === 'youtu.be' ? url.pathname.slice(1) :
    url.pathname === '/watch' ? url.searchParams.get('v') :
    /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? null;
  return id && /^[\w-]{11}$/.test(id) ? id : '';
}
/** 再生リストのURL（list= を含む動画URLも可）または再生リストIDから、再生リストIDを取り出す。 */
export function youtubePlaylistId(input: string) {
  const text = input.trim();
  const id = /^[\w-]{12,64}$/.test(text) ? text : youtubeUrl(text)?.searchParams.get('list') ?? '';
  return /^[\w-]{12,64}$/.test(id) ? id : '';
}
/** 再生リストの一括登録で、1回のリクエストに含める動画の上限。 */
export const maxImport = 50;
/** 保存する再生リストの並び順の上限（埋め込みプレーヤーが返すのは200本程度まで。D1 の1回の実行あたりのクエリ数にも収める）。 */
export const maxPlaylistVideos = 200;
export const youtubeWatchUrl = (id: string) => 'https://www.youtube.com/watch?v=' + id;

export function youtubeEmbedUrl(link: string) {
  const url = youtubeUrl(link);
  const id = youtubeVideoId(link);
  if (!url || !id) return '';
  const embed = new URL('https://www.youtube-nocookie.com/embed/' + id);
  const time = url.searchParams.get('t') ?? url.searchParams.get('start') ?? url.hash.slice(1).replace(/^t=/, '');
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time);
  const seconds = parts ? Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0) : 0;
  if (Number.isSafeInteger(seconds) && seconds > 0) embed.searchParams.set('start', String(seconds));
  embed.searchParams.set('playsinline', '1');
  return embed.toString();
}

export function formatPosition(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
