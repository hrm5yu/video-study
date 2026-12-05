import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { youtubePlayerApi } from './youtubePlayer';
import type { Player } from './youtubePlayer';
import { maxImport, maxPlaylistVideos, youtubePlaylistId, youtubeVideoId, youtubeWatchUrl } from './model';
import type { Entry, Playlist } from './model';

type Video = { id: string; title: string; available: boolean; known: boolean; checked: boolean };
export type ImportResult = { title: string; created: Entry[]; assigned: number; skipped: number };
type Props = {
  entries: Entry[]; playlists: Playlist[]; initial?: Playlist;
  close: () => void; imported: (result: ImportResult) => Promise<void>;
};

/** YouTube の埋め込みプレーヤーに再生リストを読み込ませ、動画IDを並び順どおりに取り出す（API キー不要。最大200本程度）。 */
async function playlistIds(list: string, host: HTMLElement) {
  const api = await youtubePlayerApi();
  return new Promise<string[]>((resolve, reject) => {
    const frame = document.createElement('iframe');
    const url = new URL('https://www.youtube-nocookie.com/embed/videoseries');
    url.searchParams.set('list', list);
    url.searchParams.set('enablejsapi', '1');
    url.searchParams.set('origin', window.location.origin);
    frame.title = '再生リストの読み込み';
    frame.src = url.href;
    host.appendChild(frame);
    let player: Player | undefined;
    let poll = 0;
    let timeout = window.setTimeout(() => finish(), 20000);
    function finish(ids?: string[]) {
      clearTimeout(timeout);
      clearInterval(poll);
      player?.destroy();
      frame.remove();
      if (ids?.length) resolve(ids);
      else reject(new Error('再生リストを読み込めませんでした。公開（または限定公開）の再生リストか確認してください。'));
    }
    player = new api.Player(frame, {events: {
      onReady(event) {
        poll = window.setInterval(() => {
          const ids = event.target.getPlaylist?.();
          if (ids?.length) finish(ids.filter(id => /^[\w-]{11}$/.test(id)));
        }, 250);
      },
      // 先頭の動画だけが埋め込み不可のこともあるので、すぐには諦めず少し待つ。
      onError() {
        clearTimeout(timeout);
        timeout = window.setTimeout(() => finish(), 4000);
      },
    }});
  });
}


/** oEmbed から動画または再生リストのタイトルを取得する。取得できなければ null。 */
async function oembedTitle(link: string) {
  try {
    const response = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(link));
    if (!response.ok) return null;
    const data = await response.json() as {title?: unknown};
    return typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null;
  } catch { return null; }
}
const playlistUrl = (id: string) => 'https://www.youtube.com/playlist?list=' + id;

export function PlaylistImport({ entries, playlists, initial, close, imported }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  const [source, setSource] = useState(initial ? playlistUrl(initial.id) : '');
  const [loadedList, setLoadedList] = useState<{id: string; videoIds: string[]} | null>(null);
  const [name, setName] = useState('');
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    cancelled.current = false;
    dialog.current?.showModal();
    if (initial) void load(initial.id);
    return () => { cancelled.current = true; };
  }, []);

  const notes = new Map(entries.filter(entry => entry.kind === 'note').map(entry => [youtubeVideoId(entry.data.url ?? ''), entry] as const));
  const playlistTitle = (id: string) => playlists.find(playlist => playlist.id === id)?.title;
  const selected = videos?.filter(video => video.checked) ?? [];
  // 登録済みでまだどのカテゴリにも入っていない動画は、保存するとこのカテゴリに振り分けられる。
  const unassigned = videos?.filter(video => video.known && !notes.get(video.id)?.data.playlist) ?? [];
  const saved = loadedList ? playlists.find(playlist => playlist.id === loadedList.id) : undefined;

  async function load(list: string) {
    if (!probe.current) return;
    setBusy(true); setError(''); setVideos(null); setLoadedList(null); setProgress('再生リストを読み込み中…');
    try {
      const [ids, title] = await Promise.all([
        playlistIds(list, probe.current).then(found => [...new Set(found)].slice(0, maxPlaylistVideos)),
        oembedTitle(playlistUrl(list)),
      ]);
      const found: Video[] = ids.map(id => ({id, title: '', available: true, known: notes.has(id), checked: false}));
      let done = 0;
      setProgress(`動画のタイトルを取得中… 0 / ${ids.length}`);
      // タイトルは公開の oEmbed から、同時に6件ずつ取得する。登録済みの動画はノートのタイトルを使う。
      let next = 0;
      await Promise.all(Array.from({length: Math.min(6, ids.length)}, async () => {
        while (next < found.length && !cancelled.current) {
          const video = found[next++];
          const title = notes.get(video.id)?.data.title ?? await oembedTitle(youtubeWatchUrl(video.id));
          video.title = title ?? '';
          video.available = title !== null;
          video.checked = video.available && !video.known;
          setProgress(`動画のタイトルを取得中… ${++done} / ${ids.length}`);
        }
      }));
      if (cancelled.current) return;
      setVideos(found);
      setLoadedList({id: list, videoIds: ids});
      setName(playlistTitle(list) ?? title ?? '');
      setProgress(ids.length >= 200 ? '先頭から200本まで読み込みました。' : '');
    } catch (failure) {
      setError((failure as Error).message);
      setProgress('');
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const list = youtubePlaylistId(source);
    if (!list) { setError('再生リストのURL（list= を含むURL）を入力してください。'); return; }
    void load(list);
  }

  async function save() {
    if (!loadedList) return;
    const title = name.trim();
    if (!title) { setError('カテゴリ名を入力してください。'); return; }
    setBusy(true); setError('');
    const created: Entry[] = [];
    let skipped = 0;
    let assigned = 0;
    try {
      // 動画を選んでいなくても、カテゴリの保存と登録済み動画の振り分けのために1回は送る。
      for (let index = 0; index === 0 || index < selected.length; index += maxImport) {
        setProgress(`保存中… ${index} / ${selected.length}`);
        const batch = selected.slice(index, index + maxImport).map(video => ({id: video.id, title: video.title || video.id}));
        const response = await fetch('/api/import', {method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({playlist: {id: loadedList.id, title, videoIds: loadedList.videoIds}, videos: batch})});
        if (response.status === 401) throw new Error('ログインの有効期限が切れました。ページを再読み込みしてください。');
        if (!response.ok) {
          const failure = await response.json().catch(() => null) as {error?: string} | null;
          throw new Error(failure?.error ?? '保存できませんでした。');
        }
        const result = await response.json() as {created: Entry[]; assigned: number; skipped: number};
        created.push(...result.created);
        skipped += result.skipped;
        assigned += result.assigned;
      }
      await imported({title, created, assigned, skipped});
    } catch (failure) {
      // 登録済みの動画はサーバーが飛ばすので、もう一度押せば残りだけが登録される。
      setError((failure as Error).message + (created.length ? `${created.length} 本は登録できました。もう一度押すと残りを登録します。` : ''));
      setProgress('');
    } finally { setBusy(false); }
  }

  function toggleAll(checked: boolean) {
    setVideos(current => current?.map(video => video.known ? video : {...video, checked}) ?? null);
  }

  const selectable = videos?.filter(video => !video.known) ?? [];
  const action = selected.length ? `${selected.length} 本を登録して保存` : unassigned.length ? `${unassigned.length} 本を振り分けて保存` : saved ? 'カテゴリを更新' : 'カテゴリとして保存';
  return <dialog ref={dialog} className="editor playlist-import" aria-labelledby="playlist-title" onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <div className="editor-head">
      <div><span className="pill">動画ノート</span><h2 id="playlist-title">再生リストをカテゴリとして登録</h2></div>
      <button type="button" className="secondary close" disabled={busy} aria-label="閉じる" onClick={close}>×</button>
    </div>
    <div className="editor-body">
      <form className="playlist-source" onSubmit={submit}>
        <label htmlFor="playlist-url">YouTube の再生リストのURL</label>
        <div className="playlist-row">
          <input id="playlist-url" type="url" inputMode="url" autoFocus={!initial} required value={source} disabled={busy}
            placeholder="https://www.youtube.com/playlist?list=…" onChange={event => setSource(event.target.value)}/>
          <button className="secondary" type="submit" disabled={busy}>読み込む</button>
        </div>
        <p className="hint">再生リストを1つのカテゴリとして保存し、動画を並び順どおり「未着手」のノートとして登録します。「次の動画へ」は同じカテゴリの中をこの順に進みます。</p>
      </form>
      {playlists.length > 0 && !videos && !busy && <div className="saved-playlists">
        <h3>保存したカテゴリ</h3>
        <p className="hint">読み込み直すと、再生リストに増えた動画を追加できます。</p>
        <ul>{playlists.map(playlist => <li key={playlist.id}>
          <span>{playlist.title}<small>{playlist.videoIds.length} 本</small></span>
          <button type="button" className="text-button" onClick={() => { setSource(playlistUrl(playlist.id)); void load(playlist.id); }}>読み込み直す</button>
        </li>)}</ul>
      </div>}
      <div ref={probe} className="playlist-probe" aria-hidden="true"/>
      {progress && <p className="activity-caption" role="status">{progress}</p>}
      {videos && <>
        <div className="field playlist-name">
          <div className="field-label"><label htmlFor="playlist-name">カテゴリ名<span className="required"> 必須</span></label></div>
          <input id="playlist-name" type="text" required maxLength={100} value={name} disabled={busy} placeholder="例 英語、統計学"
            onChange={event => setName(event.target.value)}/>
        </div>
        <div className="section-heading playlist-heading">
          <h3>{videos.length} 本の動画</h3>
          {selectable.length > 0 && <span>
            <button type="button" className="text-button" disabled={busy} onClick={() => toggleAll(true)}>すべて選択</button>
            {' · '}
            <button type="button" className="text-button" disabled={busy} onClick={() => toggleAll(false)}>選択を解除</button>
          </span>}
        </div>
        <ol className="playlist-items">
          {videos.map((video, index) => {
            const other = notes.get(video.id)?.data.playlist;
            return <li key={video.id} className={video.known ? 'is-known' : undefined}>
              <label>
                <input type="checkbox" checked={video.checked} disabled={busy || video.known}
                  onChange={event => setVideos(current => current?.map(item => item.id === video.id ? {...item, checked: event.target.checked} : item) ?? null)}/>
                <span className="playlist-index">{index + 1}</span>
                <span className="playlist-title">{video.title || video.id}</span>
                {video.known ? <span className="pill soft">{!other ? '登録済み · このカテゴリに追加' : other === loadedList?.id ? '登録済み' : `登録済み · ${playlistTitle(other) ?? '別のカテゴリ'}`}</span>
                  : !video.available && <span className="pill soft">非公開・削除済み?</span>}
              </label>
            </li>;
          })}
        </ol>
      </>}
    </div>
    {error && <p className="message error editor-error" role="alert">{error}</p>}
    <div className="editor-foot">
      <button type="button" className="secondary" onClick={close} disabled={busy}>キャンセル</button>
      <button type="button" className="primary" disabled={busy || !videos || !name.trim()} onClick={() => void save()}>
        {busy && videos ? '保存中…' : videos ? action : '再生リストを読み込む'}
      </button>
    </div>
  </dialog>;
}
