import { useEffect, useState } from 'react';
import { kinds } from './model';
import type { Entry, Link, Related } from './model';

// コサイン類似度の目安。話題の違う文章でも 0.4 前後になるので、絶対値ではなく段階で表す。
const closeness = (score: number) => score >= 0.6 ? '内容がとても近い' : score >= 0.5 ? '内容が近い' : '内容がやや近い';

/**
 * 編集中の記録に関連付けた記録と、関連候補（本文の意味が近い・タイトルが本文に出てくる）を表示する。
 * 候補は欄を開いたときに読み込み、記録を保存し直すと読み込み直す。
 */
export function RelatedRecords({entry, entries, links, open, relate}: {
  entry: Entry; entries: Entry[]; links: Link[];
  open: (entry: Entry) => void; relate: (otherId: string, linked: boolean) => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [related, setRelated] = useState<Related | null>(null);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const byId = new Map(entries.map(item => [item.id, item]));
  const linked = links.flatMap(link => link.aId === entry.id ? [link.bId] : link.bId === entry.id ? [link.aId] : [])
    .flatMap(id => byId.get(id) ?? []);
  const linkedIds = new Set(linked.map(item => item.id));
  const suggestions = (related?.suggestions ?? []).filter(item => !linkedIds.has(item.id) && byId.has(item.id));

  useEffect(() => {
    if (!expanded) return;
    const controller = new AbortController();
    setLoading(true); setError('');
    fetch('/api/related?id=' + encodeURIComponent(entry.id), {cache:'no-store', signal:controller.signal})
      .then(async response => {
        if (response.status === 401) throw new Error('ログインの有効期限が切れました。ページを再読み込みしてください。');
        if (!response.ok) throw new Error((await response.json().catch(() => null) as {error?: string} | null)?.error ?? '関連候補を読み込めませんでした。');
        setRelated(await response.json());
      })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [expanded, entry.id, entry.revision, attempt]);

  async function toggle(otherId: string, on: boolean) {
    setWorking(otherId); setError('');
    try { await relate(otherId, on); } catch (failure) { setError((failure as Error).message); } finally { setWorking(''); }
  }
  const title = (item: Entry) => <>
    <span className="pill soft">{kinds[item.kind]}</span>
    <button type="button" className="record-title" onClick={() => open(item)}>{item.data.title}</button>
  </>;

  return <details className="note-fold related-records" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>関連する記録{linked.length > 0 && ` · ${linked.length}`}</summary>
    {linked.length > 0 && <ul className="relation-list">{linked.map(item => <li key={item.id}>
      {title(item)}
      <button type="button" className="text-button" disabled={!!working} onClick={() => void toggle(item.id, false)}>外す</button>
    </li>)}</ul>}
    <h4 className="relation-heading">関連候補</h4>
    {loading && !related ? <p className="hint" role="status">候補を探しています…（初めて開いたときは、すべての記録を解析するので少し時間がかかります）</p>
      : suggestions.length ? <ul className="relation-list">{suggestions.map(item => {
        const other = byId.get(item.id)!;
        return <li key={item.id}>
          {title(other)}
          <span className="relation-reason">{item.reason === 'mention' ? 'タイトルが本文に出てくる' : closeness(item.score ?? 0)}{item.score != null && ` · ${item.score.toFixed(2)}`}</span>
          <button type="button" className="secondary relation-add" disabled={!!working} onClick={() => void toggle(item.id, true)}>{working === item.id ? '関連付け中…' : '関連付ける'}</button>
        </li>;
      })}</ul>
      : related && <p className="hint">{entries.length > 1 ? '今のところ関連候補はありません。本文を書き足して保存すると、候補が見つかりやすくなります。' : 'ほかの記録を登録すると、ここに関連候補が出ます。'}</p>}
    {related?.aiError && <p className="hint">{related.aiError}</p>}
    {related && related.pending > 0 && <p className="hint">ほかに {related.pending} 件の記録をまだ解析していません。
      <button type="button" className="text-button" disabled={loading} onClick={() => setAttempt(attempt + 1)}>続きを解析する</button></p>}
    {error && <p className="message error" role="alert">{error}</p>}
  </details>;
}
