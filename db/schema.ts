import { sqliteTable, text, integer, uniqueIndex, primaryKey, index } from 'void/schema-d1';
import type { Change, Entry, Kind, Playlist } from '../src/model';

export const entries = sqliteTable('entries', {
  id: text('id').primaryKey().notNull(),
  kind: text('kind').$type<Kind>().notNull(),
  data: text('data', {mode:'json'}).$type<Entry['data']>().notNull(),
  review: text('review', {mode:'json'}).$type<Entry['review']>().notNull(),
  revision: integer('revision').notNull(),
  updatedAt: text('updated_at').notNull(),
  resumeSeconds: integer('resume_seconds'),
  resumeAt: integer('resume_at').notNull().default(0),
  resumeGeneration: integer('resume_generation').notNull().default(0),
});

export const changes = sqliteTable('changes', {
  id: integer('id').primaryKey({autoIncrement:true}),
  recordId: text('record_id').notNull().references(() => entries.id),
  kind: text('kind').$type<Kind>().notNull(),
  revision: integer('revision').notNull(),
  at: text('at').notNull(),
  before: text('before', {mode:'json'}).$type<Change['before']>(),
  after: text('after', {mode:'json'}).$type<Entry>().notNull(),
}, table => [uniqueIndex('changes_record_revision').on(table.recordId, table.revision)]);


/** カテゴリとして保存した再生リスト。id は YouTube の再生リストID。 */
export const playlists = sqliteTable('playlists', {
  id: text('id').primaryKey().notNull(),
  title: text('title').notNull(),
  videoIds: text('video_ids', {mode:'json'}).$type<Playlist['videoIds']>().notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** 記録どうしの関連付け。向きは持たず、aId < bId の順で1組を1行に保存する。 */
export const links = sqliteTable('links', {
  aId: text('a_id').notNull().references(() => entries.id),
  bId: text('b_id').notNull().references(() => entries.id),
  createdAt: text('created_at').notNull(),
}, table => [primaryKey({columns:[table.aId, table.bId]}), index('links_b').on(table.bId)]);

/**
 * 関連候補を探すための、記録の本文の埋め込みベクトル（Workers AI）。
 * hash はモデル名と本文から作り、本文が変わった記録だけを作り直す。vector は Float32Array の base64。
 */
export const embeddings = sqliteTable('embeddings', {
  recordId: text('record_id').primaryKey().notNull().references(() => entries.id),
  hash: text('hash').notNull(),
  vector: text('vector').notNull(),
  updatedAt: text('updated_at').notNull(),
});
