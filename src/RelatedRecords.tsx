import { useEffect, useState } from 'react';
import { useI18n } from './I18nContext';
import type { Entry, Link, Related } from './model';

/**
 * 編集中の記録に関連付けた記録と、関連候補（本文の意味が近い・タイトルが本文に出てくる）を表示する。
 * 候補は欄を開いたときに読み込み、記録を保存し直すと読み込み直す。
 */
export function RelatedRecords({entry, entries, links, open, relate}: {
  entry: Entry; entries: Entry[]; links: Link[];
  open: (entry: Entry) => void; relate: (otherId: string, linked: boolean) => Promise<void>;
}) {
  const { t } = useI18n();
  // コサイン類似度の目安。話題の違う文章でも 0.4 前後になるので、絶対値ではなく段階で表す。
  const closeness = (score: number) => score >= 0.6 ? t.related.closeVery : score >= 0.5 ? t.related.close : t.related.closeSlightly;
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
        if (response.status === 401) throw new Error(t.errors.sessionExpiredReload);
        if (!response.ok) throw new Error((await response.json().catch(() => null) as {error?: string} | null)?.error ?? t.related.loadFailed);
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
    <span className="pill soft">{t.kinds[item.kind]}</span>
    <button type="button" className="record-title" onClick={() => open(item)}>{item.data.title}</button>
  </>;

  return <details className="note-fold related-records" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{t.related.summary}{linked.length > 0 && ` · ${linked.length}`}</summary>
    {linked.length > 0 && <ul className="relation-list">{linked.map(item => <li key={item.id}>
      {title(item)}
      <button type="button" className="text-button" disabled={!!working} onClick={() => void toggle(item.id, false)}>{t.related.detach}</button>
    </li>)}</ul>}
    <h4 className="relation-heading">{t.related.heading}</h4>
    {loading && !related ? <p className="hint" role="status">{t.related.searching}</p>
      : suggestions.length ? <ul className="relation-list">{suggestions.map(item => {
        const other = byId.get(item.id)!;
        return <li key={item.id}>
          {title(other)}
          <span className="relation-reason">{item.reason === 'mention' ? t.related.mention : closeness(item.score ?? 0)}{item.score != null && ` · ${item.score.toFixed(2)}`}</span>
          <button type="button" className="secondary relation-add" disabled={!!working} onClick={() => void toggle(item.id, true)}>{working === item.id ? t.related.attaching : t.related.attach}</button>
        </li>;
      })}</ul>
      : related && <p className="hint">{entries.length > 1 ? t.related.none : t.related.noOthers}</p>}
    {related?.aiError && <p className="hint">{related.aiError}</p>}
    {related && related.pending > 0 && <p className="hint">{t.related.pending(related.pending)}
      <button type="button" className="text-button" disabled={loading} onClick={() => setAttempt(attempt + 1)}>{t.related.analyzeMore}</button></p>}
    {error && <p className="message error" role="alert">{error}</p>}
  </details>;
}
