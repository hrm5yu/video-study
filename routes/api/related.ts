import { defineHandler } from 'void';
import { ai } from 'void/ai';
import { UsageLimit } from 'void/limits';
import { db, eq, or, sql } from 'void/db';
import { embeddings, entries, links } from '@schema';
import { embeddingText, fieldRelations, recordText } from '../../src/model';
import type { Entry, Related, Suggestion } from '../../src/model';

/** 日本語を含む多言語に対応した、Workers AI の埋め込みモデル（1024次元）。 */
const model = '@cf/baai/bge-m3';
/** 1回の AI 呼び出しで送る記録の数。 */
const aiBatch = 32;
/** 1回のリクエストで作り直す上限。残りは次に候補を開いたときに作る。 */
const perRequest = 96;
/** D1 は1つのクエリに渡せる値が100個までなので、4列 × 20行ずつ書き込む。 */
const writeBatch = 20;
const maxSimilar = 5;
/**
 * これより意味の近さが低い記録は候補に出さない（コサイン類似度）。
 * bge-m3 では、話題の違う日本語の文章どうしでも 0.35〜0.45 程度になる。実際の記録を見ながら調整する。
 */
const minScore = 0.45;

const chunk = <T>(items: T[], size: number) =>
  Array.from({length: Math.ceil(items.length / size)}, (_, index) => items.slice(index * size, (index + 1) * size));
async function sha256(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
}
// 長さ1に正規化してから保存するので、内積がそのままコサイン類似度になる。
function encode(vector: number[]) {
  const length = Math.hypot(...vector) || 1;
  const bytes = new Uint8Array(Float32Array.from(vector, value => value / length).buffer);
  let binary = '';
  for (const part of chunk([...bytes], 4096)) binary += String.fromCharCode(...part);
  return btoa(binary);
}
const decode = (text: string) => new Float32Array(Uint8Array.from(atob(text), char => char.charCodeAt(0)).buffer);
function dot(a: Float32Array, b: Float32Array) {
  let total = 0;
  for (let index = 0; index < a.length; index++) total += a[index] * b[index];
  return total;
}
const normalize = (text: string) => text.normalize('NFKC').toLocaleLowerCase('ja');

/**
 * 記録の関連候補を返す。本文の意味が近い記録（Workers AI の埋め込み）と、タイトルが本文に出てくる記録。
 * 関連付け済み・元の動画ノートの欄でつながっている記録は除く。
 * 埋め込みがない記録・本文が変わった記録は、ここでまとめて作り直す。
 */
export const GET = defineHandler(async c => {
  c.header('Cache-Control', 'no-store');
  const id = c.req.query('id') ?? '';
  const [all, stored, pairs] = await db.batch([
    db.select().from(entries),
    db.select().from(embeddings),
    db.select().from(links).where(or(eq(links.aId, id), eq(links.bId, id))),
  ]);
  const target = all.find(entry => entry.id === id);
  if (!target) return c.json({error:'記録が見つかりません。ページを再読み込みしてください。'}, 404);
  const excluded = fieldRelations(target, all);
  excluded.add(id);
  for (const pair of pairs) excluded.add(pair.aId).add(pair.bId);
  const candidates = all.filter(entry => !excluded.has(entry.id));

  // 埋め込みを最新にする。開いている記録を先に作る。
  const vectors = new Map(stored.map(row => [row.recordId, {hash:row.hash, vector:decode(row.vector)}]));
  const wanted = await Promise.all(all.map(async entry => {
    const text = embeddingText(entry);
    return {entry, text, hash:await sha256(model + '\n' + text)};
  }));
  const stale = wanted.filter(item => vectors.get(item.entry.id)?.hash !== item.hash)
    .sort((a, b) => Number(b.entry.id === id) - Number(a.entry.id === id));
  let done = 0;
  let aiError: string | undefined;
  try {
    for (const group of chunk(stale.slice(0, perRequest), aiBatch)) {
      const result = await ai.run(model, {text:group.map(item => item.text), truncate_inputs:true});
      const data = 'data' in result ? result.data : undefined;
      if (!data || data.length !== group.length) throw new Error('Unexpected embedding response');
      const updatedAt = new Date().toISOString();
      const rows = group.map((item, index) => ({recordId:item.entry.id, hash:item.hash, vector:encode(data[index]), updatedAt}));
      const writes = chunk(rows, writeBatch).map(part => db.insert(embeddings).values(part).onConflictDoUpdate({
        target: embeddings.recordId,
        set: {hash:sql`excluded.hash`, vector:sql`excluded.vector`, updatedAt:sql`excluded.updated_at`},
      }));
      await db.batch(writes as [typeof writes[number], ...typeof writes]);
      for (const row of rows) vectors.set(row.recordId, {hash:row.hash, vector:decode(row.vector)});
      done += group.length;
    }
  } catch (error) {
    if (error instanceof UsageLimit) aiError = 'Workers AI の利用上限に達しました。意味の近い候補は、時間をおいて開き直すと表示されます。';
    else {
      console.error('関連候補の埋め込みを作れませんでした', error);
      aiError = '意味の近い候補を作れませんでした。意味にもとづく候補には Workers AI が必要です。ローカルで試すときは「npx void cloudflare login」で Cloudflare にログインし、そうでなければ Cloudflare にデプロイしたアプリで開いてください。いまはタイトルが本文に出てくる記録だけを表示しています。';
    }
  }

  // タイトルが相手の本文に出てくる記録（2文字以上のタイトルだけ）。
  const mentions = (text: string, entry: Entry) => {
    const title = normalize(entry.data.title?.trim() ?? '');
    return title.length >= 2 && text.includes(title);
  };
  const ownText = normalize(recordText(target, false));
  const suggestions: Suggestion[] = candidates
    .filter(other => mentions(ownText, other) || mentions(normalize(recordText(other, false)), target))
    .map(other => ({id:other.id, reason:'mention'}));

  const own = vectors.get(id)?.vector;
  if (own) {
    const mentioned = new Map(suggestions.map(item => [item.id, item]));
    const similar = candidates.flatMap(other => {
      const vector = vectors.get(other.id)?.vector;
      return vector ? [{id:other.id, score:dot(own, vector)}] : [];
    }).filter(item => item.score >= minScore).sort((a, b) => b.score - a.score);
    for (const item of similar) {
      const score = Math.round(item.score * 100) / 100;
      const existing = mentioned.get(item.id);
      if (existing) existing.score = score;
      else if (suggestions.length - mentioned.size < maxSimilar) suggestions.push({id:item.id, reason:'similar', score});
    }
  }
  const related: Related = {suggestions, pending:stale.length - done, ...(aiError ? {aiError} : {})};
  return related;
});
